"""
Policy manager — read and manage on-chain policy (MPCVaultPolicy) and off-chain risk params.

On-chain (MPCVaultPolicy via EIP-7702):
  - Read: whitelisted protocols, functions, tokens, spending limits, pending changes
  - Write: propose changes via timelock (submitChange), finalize, revoke

Off-chain (risk_policy.json):
  - Concentration limits (max % to any single protocol)
  - Max drawdown before governance alert
  - Options Greeks limits (delta, gamma)
  - Position size limits
  - These are enforced by the enclave before MPC signing
"""

import json
import logging
import os
import time
from dataclasses import dataclass, field
from typing import Optional

from eth_abi import encode
from web3 import Web3

from config import Config, POLICY_ABI

logger = logging.getLogger(__name__)

RISK_POLICY_FILE = os.path.join(os.path.dirname(__file__), "risk_policy.json")

# Default off-chain risk policy
DEFAULT_RISK_POLICY = {
    "max_single_protocol_pct": 0.40,      # Max 40% to any one protocol
    "max_single_position_usdc": 500000,    # Max $500k in any single position
    "max_drawdown_pct": 0.05,             # 5% drawdown triggers alert
    "max_options_delta": 0.30,            # Max absolute portfolio delta
    "max_options_notional_pct": 0.25,     # Max 25% of NAV in options notional
    "min_usdc_reserve_pct": 0.10,         # Keep 10% in USDC for redemptions
    "alert_on_breach": True,
    "block_on_breach": False,             # If true, enclave rejects tx on breach
}


@dataclass
class OnChainPolicy:
    """Current state of the on-chain MPCVaultPolicy."""
    owner: str = ""
    guardian: str = ""
    vault_address: str = ""
    max_tx_value: int = 0
    daily_spend_limit: int = 0
    daily_spent: int = 0
    timelock_duration: int = 0
    # Protocol/function/token checks are done per-address via contract calls


@dataclass
class PendingChange:
    change_id: str
    data: bytes
    execute_after: int
    time_remaining: float  # seconds until finalizable

    @property
    def ready(self) -> bool:
        return self.time_remaining <= 0


class PolicyManager:
    """Read and manage on-chain + off-chain policy."""

    def __init__(self, w3: Web3, config: Config):
        self.w3 = w3
        self.config = config
        self.policy = w3.eth.contract(
            address=Web3.to_checksum_address(config.policy_address),
            abi=POLICY_ABI,
        )
        self.risk_policy = self._load_risk_policy()

    # ─── On-Chain Policy Reads ───────────────────────────────────────

    def get_on_chain_policy(self) -> OnChainPolicy:
        """Read current on-chain policy state."""
        return OnChainPolicy(
            owner=self.policy.functions.owner().call(),
            guardian=self.policy.functions.guardian().call(),
            vault_address=self.policy.functions.vaultAddress().call(),
            max_tx_value=self.policy.functions.maxTransactionValue().call(),
            daily_spend_limit=self.policy.functions.dailySpendLimit().call(),
            daily_spent=self.policy.functions.dailySpent().call(),
            timelock_duration=self.policy.functions.timelockDuration().call(),
        )

    def is_protocol_approved(self, protocol: str) -> bool:
        return self.policy.functions.approvedProtocols(
            Web3.to_checksum_address(protocol)
        ).call()

    def is_function_approved(self, protocol: str, selector: bytes) -> bool:
        return self.policy.functions.approvedFunctions(
            Web3.to_checksum_address(protocol), selector
        ).call()

    def is_token_approved(self, token: str) -> bool:
        return self.policy.functions.approvedTokens(
            Web3.to_checksum_address(token)
        ).call()

    def can_execute(self, target: str, calldata: bytes, value: int = 0) -> bool:
        """Simulate whether a tx would pass on-chain policy."""
        return self.policy.functions.canExecute(
            Web3.to_checksum_address(target), calldata, value
        ).call()

    def get_pending_change(self, change_id: bytes) -> Optional[PendingChange]:
        """Check status of a pending timelock change."""
        data, execute_after, exists = self.policy.functions.pendingChanges(change_id).call()
        if not exists:
            return None
        return PendingChange(
            change_id=change_id.hex(),
            data=data,
            execute_after=execute_after,
            time_remaining=max(0, execute_after - time.time()),
        )

    # ─── On-Chain Policy Writes (Governance) ─────────────────────────

    def propose_protocol_approval(self, protocol: str, approved: bool) -> bytes:
        """Build submitChange calldata for protocol whitelist change."""
        inner = encode(
            ["address", "bool"],
            [Web3.to_checksum_address(protocol), approved]
        )
        # setProtocolApproval(address,bool) selector
        selector = Web3.keccak(text="setProtocolApproval(address,bool)")[:4]
        return selector + inner

    def propose_function_approval(self, protocol: str, func_selector: bytes, approved: bool) -> bytes:
        """Build submitChange calldata for function whitelist change."""
        inner = encode(
            ["address", "bytes4", "bool"],
            [Web3.to_checksum_address(protocol), func_selector, approved]
        )
        selector = Web3.keccak(text="setFunctionApproval(address,bytes4,bool)")[:4]
        return selector + inner

    def propose_limit_change(self, max_tx: int, daily_limit: int) -> bytes:
        """Build submitChange calldata for spending limit change."""
        inner = encode(["uint256", "uint256"], [max_tx, daily_limit])
        selector = Web3.keccak(text="setLimits(uint256,uint256)")[:4]
        return selector + inner

    def submit_change(self, change_id: bytes, data: bytes, sender_key: str):
        """Submit a policy change to timelock. Only callable by owner."""
        tx = self.policy.functions.submitChange(change_id, data).build_transaction({
            "from": Web3.to_checksum_address(self.config.operator_address),
            "nonce": self.w3.eth.get_transaction_count(
                Web3.to_checksum_address(self.config.operator_address)
            ),
            "gas": 200000,
            "maxFeePerGas": self.w3.eth.gas_price * 2,
            "maxPriorityFeePerGas": self.w3.to_wei(0.001, "gwei"),
        })
        signed = self.w3.eth.account.sign_transaction(tx, sender_key)
        tx_hash = self.w3.eth.send_raw_transaction(signed.raw_transaction)
        logger.info("Policy change submitted: %s (tx: %s)", change_id.hex(), tx_hash.hex())
        return tx_hash

    def finalize_change(self, change_id: bytes, sender_key: str):
        """Finalize a policy change after timelock. Callable by anyone."""
        tx = self.policy.functions.finalizeChange(change_id).build_transaction({
            "from": Web3.to_checksum_address(self.config.operator_address),
            "nonce": self.w3.eth.get_transaction_count(
                Web3.to_checksum_address(self.config.operator_address)
            ),
            "gas": 200000,
            "maxFeePerGas": self.w3.eth.gas_price * 2,
            "maxPriorityFeePerGas": self.w3.to_wei(0.001, "gwei"),
        })
        signed = self.w3.eth.account.sign_transaction(tx, sender_key)
        tx_hash = self.w3.eth.send_raw_transaction(signed.raw_transaction)
        logger.info("Policy change finalized: %s (tx: %s)", change_id.hex(), tx_hash.hex())
        return tx_hash

    def revoke_change(self, change_id: bytes, sender_key: str):
        """Revoke a pending change. Only guardian or owner."""
        tx = self.policy.functions.revokeChange(change_id).build_transaction({
            "from": Web3.to_checksum_address(self.config.operator_address),
            "nonce": self.w3.eth.get_transaction_count(
                Web3.to_checksum_address(self.config.operator_address)
            ),
            "gas": 200000,
            "maxFeePerGas": self.w3.eth.gas_price * 2,
            "maxPriorityFeePerGas": self.w3.to_wei(0.001, "gwei"),
        })
        signed = self.w3.eth.account.sign_transaction(tx, sender_key)
        tx_hash = self.w3.eth.send_raw_transaction(signed.raw_transaction)
        logger.info("Policy change revoked: %s (tx: %s)", change_id.hex(), tx_hash.hex())
        return tx_hash

    # ─── Off-Chain Risk Policy ───────────────────────────────────────

    def _load_risk_policy(self) -> dict:
        if os.path.exists(RISK_POLICY_FILE):
            with open(RISK_POLICY_FILE) as f:
                return json.load(f)
        return DEFAULT_RISK_POLICY.copy()

    def get_risk_policy(self) -> dict:
        return self.risk_policy

    def update_risk_policy(self, updates: dict):
        """Update off-chain risk params. Takes effect immediately (no timelock)."""
        self.risk_policy.update(updates)
        with open(RISK_POLICY_FILE, "w") as f:
            json.dump(self.risk_policy, f, indent=2)
        logger.info("Off-chain risk policy updated: %s", list(updates.keys()))

    def check_risk(self, nav_breakdown) -> list[str]:
        """
        Check current positions against off-chain risk limits.
        Returns list of breach descriptions (empty = all clear).
        """
        breaches = []
        total = nav_breakdown.total_nav
        if total == 0:
            return breaches

        policy = self.risk_policy

        # Check concentration
        max_pct = policy.get("max_single_protocol_pct", 1.0)
        for pos in nav_breakdown.positions:
            pct = pos.value_usdc / total
            if pct > max_pct:
                breaches.append(
                    f"Concentration breach: {pos.name} is {pct:.1%} of NAV (limit: {max_pct:.0%})"
                )

        # Check single position size
        max_pos = policy.get("max_single_position_usdc", float("inf")) * 1e6
        for pos in nav_breakdown.positions:
            if pos.value_usdc > max_pos:
                breaches.append(
                    f"Position size breach: {pos.name} is ${pos.value_usdc/1e6:.0f} (limit: ${max_pos/1e6:.0f})"
                )

        # Check USDC reserve
        min_reserve = policy.get("min_usdc_reserve_pct", 0)
        usdc_positions = [p for p in nav_breakdown.positions if p.name == "USDC"]
        usdc_value = sum(p.value_usdc for p in usdc_positions)
        if total > 0 and (usdc_value / total) < min_reserve:
            breaches.append(
                f"Reserve breach: USDC is {usdc_value/total:.1%} of NAV (min: {min_reserve:.0%})"
            )

        return breaches
