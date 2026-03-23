"""
Vault monitor — watches Lagoon vault for pending deposits/redemptions and NAV staleness.
"""

import logging
import time
from dataclasses import dataclass

from web3 import Web3

from config import Config, VAULT_ABI

logger = logging.getLogger(__name__)


@dataclass
class VaultState:
    pending_deposits: int = 0
    pending_redeems: int = 0
    total_assets: int = 0
    total_supply: int = 0
    last_valuation_update: int = 0
    vault_state: int = 0  # 0=Open, 1=Closing, 2=Closed

    @property
    def has_pending_deposits(self) -> bool:
        return self.pending_deposits > 0

    @property
    def has_pending_redeems(self) -> bool:
        return self.pending_redeems > 0

    @property
    def nav_age_hours(self) -> float:
        if self.last_valuation_update == 0:
            return float("inf")
        return (time.time() - self.last_valuation_update) / 3600

    @property
    def is_nav_stale(self) -> bool:
        return self.nav_age_hours > 25

    @property
    def share_price(self) -> float:
        if self.total_supply == 0:
            return 1.0
        return self.total_assets / self.total_supply


class VaultMonitor:
    def __init__(self, w3: Web3, config: Config):
        self.w3 = w3
        self.vault = w3.eth.contract(
            address=Web3.to_checksum_address(config.vault_address),
            abi=VAULT_ABI,
        )

    def get_state(self) -> VaultState:
        return VaultState(
            pending_deposits=self.vault.functions.pendingDeposit().call(),
            pending_redeems=self.vault.functions.pendingRedeem().call(),
            total_assets=self.vault.functions.totalAssets().call(),
            total_supply=self.vault.functions.totalSupply().call(),
            last_valuation_update=self.vault.functions.lastValuationUpdate().call(),
            vault_state=self.vault.functions.state().call(),
        )
