"""
NAV calculator — reads all token balances in the MPC wallet to compute total value.

The MPC wallet holds whatever the operator has deployed into: USDC, aTokens,
MetaMorpho shares, PT tokens, etc. NAV = sum of all position values in USDC terms.

For ERC-4626 tokens (MetaMorpho, sDAI, sUSDe), uses convertToAssets().
For aTokens, balanceOf() is 1:1 with underlying.
For everything else, balanceOf() * price oracle.

Token list is loaded from token_registry.json.
"""

import json
import logging
import os
from dataclasses import dataclass, field

from web3 import Web3

from config import Config, ERC20_ABI

logger = logging.getLogger(__name__)

# ERC-4626 has convertToAssets
ERC4626_ABI = ERC20_ABI + [
    {"inputs": [{"type": "uint256"}], "name": "convertToAssets", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
]

REGISTRY_FILE = os.path.join(os.path.dirname(__file__), "token_registry.json")


@dataclass
class Position:
    name: str
    token: str
    balance_raw: int = 0
    value_usdc: int = 0  # 6 decimals

    @property
    def value_human(self) -> float:
        return self.value_usdc / 1e6


@dataclass
class NAVBreakdown:
    positions: list[Position] = field(default_factory=list)
    total_nav: int = 0

    @property
    def total_nav_human(self) -> float:
        return self.total_nav / 1e6


class NAVCalculator:
    def __init__(self, w3: Web3, config: Config):
        self.w3 = w3
        self.config = config
        self.wallet = Web3.to_checksum_address(config.mpc_wallet_address)
        self.registry = self._load_registry()

    def _load_registry(self) -> list[dict]:
        """Load tracked tokens from registry file."""
        if os.path.exists(REGISTRY_FILE):
            with open(REGISTRY_FILE) as f:
                return json.load(f)

        # Default: just USDC
        return [{"name": "USDC", "address": self.config.usdc_address, "type": "base", "decimals": 6}]

    def _value_token(self, entry: dict) -> int:
        """Value a single token position in USDC (6 decimals)."""
        addr = Web3.to_checksum_address(entry["address"])
        token_type = entry.get("type", "base")

        try:
            if token_type == "erc4626":
                # Vault shares → underlying via convertToAssets
                vault = self.w3.eth.contract(address=addr, abi=ERC4626_ABI)
                shares = vault.functions.balanceOf(self.wallet).call()
                if shares == 0:
                    return 0
                return vault.functions.convertToAssets(shares).call()
            else:
                # erc20 / atoken / base — balanceOf is the value
                token = self.w3.eth.contract(address=addr, abi=ERC20_ABI)
                return token.functions.balanceOf(self.wallet).call()
        except Exception as e:
            logger.error("Error reading %s (%s): %s", entry["name"], addr[:10], e)
            return 0

    def calculate_nav(self) -> NAVBreakdown:
        """Sum all tracked token values."""
        positions = []
        total = 0

        for entry in self.registry:
            value = self._value_token(entry)
            pos = Position(name=entry["name"], token=entry["address"], value_usdc=value)
            positions.append(pos)
            total += value

            if value > 0:
                logger.info("  %s: %.2f USDC", entry["name"], value / 1e6)

        breakdown = NAVBreakdown(positions=positions, total_nav=total)
        logger.info("Total NAV: %.2f USDC", breakdown.total_nav_human)
        return breakdown
