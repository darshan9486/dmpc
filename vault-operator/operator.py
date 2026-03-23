"""
Vault Operator — monitors and manages the Lagoon vault + MPC wallet.

Automated:
  - NAV updates (reads all MPC wallet token balances, proposes valuation)
  - Deposit settlement
  - Redemption settlement
  - Risk monitoring (checks positions against off-chain risk policy)
  - Alerts on staleness, breaches, pending changes

NOT automated:
  - Capital deployment — operator connects MPC wallet to dApps via WalletConnect
  - Strategy decisions — human decides, MPC wallet signs, enclave validates

The MPC wallet IS the vault treasury. No Safe. EIP-7702 policy on the EOA.
"""

import asyncio
import logging
import os
import sys
import time
import requests
import threading

from web3 import Web3

from config import Config, VAULT_ABI
from vault_monitor import VaultMonitor
from nav_calculator import NAVCalculator
from policy_manager import PolicyManager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s: %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger("operator")


class VaultOperator:
    def __init__(self, config: Config):
        self.config = config
        self.w3 = Web3(Web3.HTTPProvider(config.rpc_url))

        if not self.w3.is_connected():
            raise ConnectionError(f"Cannot connect to RPC: {config.rpc_url}")

        self.monitor = VaultMonitor(self.w3, config)
        self.nav_calc = NAVCalculator(self.w3, config)
        self.policy = PolicyManager(self.w3, config)

        self.vault = self.w3.eth.contract(
            address=Web3.to_checksum_address(config.vault_address),
            abi=VAULT_ABI,
        )

        self._last_nav_update = 0

    async def start(self):
        """Main loop."""
        logger.info("Vault operator started")
        logger.info("  Vault:      %s", self.config.vault_address)
        logger.info("  MPC Wallet: %s", self.config.mpc_wallet_address)
        logger.info("  Policy:     %s", self.config.policy_address)

        # Show current state on startup
        self.print_status()

        try:
            while True:
                await self.tick()
                await asyncio.sleep(self.config.poll_interval_seconds)
        except KeyboardInterrupt:
            logger.info("Shutting down")

    async def tick(self):
        try:
            state = self.monitor.get_state()

            # NAV staleness → auto-update
            if state.is_nav_stale:
                logger.warning("NAV stale (%.1fh), updating...", state.nav_age_hours)
                self.update_nav()
                self.send_alert("NAV updated (was stale)")

            # Pending deposits → settle
            if state.has_pending_deposits:
                logger.info("Pending deposits: %.2f USDC", state.pending_deposits / 1e6)
                self.settle(state)

            # Pending redeems → settle (USDC must be in MPC wallet)
            if state.has_pending_redeems:
                logger.info("Pending redeems: %d shares", state.pending_redeems)
                self.settle(state)

            # Periodic NAV update
            hours_since = (time.time() - self._last_nav_update) / 3600
            if hours_since >= self.config.nav_update_interval_hours:
                self.update_nav()

            # Risk check
            breakdown = self.nav_calc.calculate_nav()
            breaches = self.policy.check_risk(breakdown)
            if breaches:
                for b in breaches:
                    logger.warning("RISK BREACH: %s", b)
                self.send_alert("Risk breaches:\n" + "\n".join(breaches))

        except Exception as e:
            logger.error("Tick error: %s", e, exc_info=True)
            self.send_alert(f"Operator error: {e}")

    def update_nav(self):
        """Read all positions, propose valuation."""
        breakdown = self.nav_calc.calculate_nav()

        try:
            tx = self.vault.functions.proposeValuation(
                breakdown.total_nav
            ).build_transaction({
                "from": Web3.to_checksum_address(self.config.operator_address),
                "nonce": self.w3.eth.get_transaction_count(
                    Web3.to_checksum_address(self.config.operator_address)
                ),
                "gas": 200000,
                "maxFeePerGas": self.w3.eth.gas_price * 2,
                "maxPriorityFeePerGas": self.w3.to_wei(0.001, "gwei"),
            })

            signed = self.w3.eth.account.sign_transaction(tx, self.config.operator_key)
            tx_hash = self.w3.eth.send_raw_transaction(signed.raw_transaction)
            receipt = self.w3.eth.wait_for_transaction_receipt(tx_hash, timeout=120)

            if receipt.status == 1:
                logger.info("NAV updated: %.2f USDC (tx: %s)", breakdown.total_nav_human, tx_hash.hex())
                self._last_nav_update = time.time()
            else:
                logger.error("NAV update failed: %s", tx_hash.hex())
                self.send_alert(f"NAV update failed: {tx_hash.hex()}")

        except Exception as e:
            logger.error("NAV update error: %s", e)
            self.send_alert(f"NAV update error: {e}")

    def settle(self, state=None):
        """Update NAV then settle deposits/redemptions."""
        if state is None:
            state = self.monitor.get_state()

        if state.nav_age_hours > 0.1:
            self.update_nav()

        try:
            tx = self.vault.functions.settle().build_transaction({
                "from": Web3.to_checksum_address(self.config.operator_address),
                "nonce": self.w3.eth.get_transaction_count(
                    Web3.to_checksum_address(self.config.operator_address)
                ),
                "gas": 500000,
                "maxFeePerGas": self.w3.eth.gas_price * 2,
                "maxPriorityFeePerGas": self.w3.to_wei(0.001, "gwei"),
            })

            signed = self.w3.eth.account.sign_transaction(tx, self.config.operator_key)
            tx_hash = self.w3.eth.send_raw_transaction(signed.raw_transaction)
            receipt = self.w3.eth.wait_for_transaction_receipt(tx_hash, timeout=120)

            if receipt.status == 1:
                logger.info("Settled (tx: %s)", tx_hash.hex())
                self.send_alert(f"Settlement executed")
            else:
                logger.error("Settle failed: %s", tx_hash.hex())

        except Exception as e:
            logger.error("Settle error: %s", e)

    # ─── Status / Dashboard ──────────────────────────────────────────

    def print_status(self):
        """Print current vault state, positions, policy, and risk."""
        state = self.monitor.get_state()
        breakdown = self.nav_calc.calculate_nav()
        on_chain = self.policy.get_on_chain_policy()
        risk = self.policy.get_risk_policy()
        breaches = self.policy.check_risk(breakdown)

        print("\n" + "=" * 60)
        print("  DV Structured Vault — Status")
        print("=" * 60)

        print(f"\n  Vault:          {self.config.vault_address}")
        print(f"  MPC Wallet:     {self.config.mpc_wallet_address}")
        print(f"  Vault State:    {['Open','Closing','Closed'][state.vault_state]}")
        print(f"  Share Price:    {state.share_price:.6f}")
        print(f"  Total Supply:   {state.total_supply / 1e6:.2f} shares")

        print(f"\n--- NAV ({breakdown.total_nav_human:.2f} USDC) ---")
        for pos in breakdown.positions:
            if pos.value_usdc > 0:
                pct = pos.value_usdc / breakdown.total_nav * 100 if breakdown.total_nav > 0 else 0
                print(f"  {pos.name:30s}  {pos.value_human:>12.2f} USDC  ({pct:.1f}%)")

        print(f"\n--- Pending ---")
        print(f"  Deposits:       {state.pending_deposits / 1e6:.2f} USDC")
        print(f"  Redeems:        {state.pending_redeems} shares")
        print(f"  NAV age:        {state.nav_age_hours:.1f}h {'(STALE)' if state.is_nav_stale else ''}")

        print(f"\n--- On-Chain Policy ---")
        print(f"  Owner:          {on_chain.owner}")
        print(f"  Guardian:       {on_chain.guardian}")
        print(f"  Max Tx:         {on_chain.max_tx_value / 1e18:.2f} ETH")
        print(f"  Daily Limit:    {on_chain.daily_spend_limit / 1e18:.2f} ETH")
        print(f"  Daily Spent:    {on_chain.daily_spent / 1e18:.2f} ETH")
        print(f"  Timelock:       {on_chain.timelock_duration / 3600:.0f}h")

        print(f"\n--- Off-Chain Risk Policy ---")
        print(f"  Max concentration:    {risk['max_single_protocol_pct']:.0%}")
        print(f"  Max position:         ${risk['max_single_position_usdc']:,.0f}")
        print(f"  Max drawdown:         {risk['max_drawdown_pct']:.0%}")
        print(f"  Max options delta:    {risk['max_options_delta']}")
        print(f"  Min USDC reserve:     {risk['min_usdc_reserve_pct']:.0%}")
        print(f"  Block on breach:      {risk['block_on_breach']}")

        if breaches:
            print(f"\n--- RISK BREACHES ---")
            for b in breaches:
                print(f"  !! {b}")
        else:
            print(f"\n  Risk: ALL CLEAR")

        print("=" * 60 + "\n")

    def send_alert(self, message: str):
        if not self.config.telegram_bot_token or not self.config.telegram_chat_id:
            return
        try:
            requests.post(
                f"https://api.telegram.org/bot{self.config.telegram_bot_token}/sendMessage",
                json={"chat_id": self.config.telegram_chat_id, "text": f"[Vault] {message}"},
                timeout=10,
            )
        except Exception as e:
            logger.error("Telegram alert failed: %s", e)


def start_api_server(operator, port=8420):
    """Run FastAPI server in a background thread."""
    import uvicorn
    from api import app, set_operator

    set_operator(operator)
    logger.info("Starting API server on port %d", port)
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")


async def main():
    config = Config()

    if not config.vault_address:
        logger.error("VAULT_ADDRESS not set")
        sys.exit(1)

    operator = VaultOperator(config)

    # Start API server in background thread
    api_port = int(os.environ.get("API_PORT", "8420"))
    api_thread = threading.Thread(target=start_api_server, args=(operator, api_port), daemon=True)
    api_thread.start()

    await operator.start()


if __name__ == "__main__":
    asyncio.run(main())
