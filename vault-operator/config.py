"""
Vault operator configuration.
"""

import os
from dataclasses import dataclass
from dotenv import load_dotenv

load_dotenv()


@dataclass
class Config:
    # RPC
    rpc_url: str = os.getenv("RPC_URL", "https://mainnet.base.org")
    chain_id: int = int(os.getenv("CHAIN_ID", "8453"))

    # Operator EOA (valuationManager role — sends NAV updates + settlements)
    operator_key: str = os.getenv("OPERATOR_PRIVATE_KEY", "")
    operator_address: str = os.getenv("OPERATOR_ADDRESS", "")

    # MPC Wallet (EOA — IS the vault treasury, EIP-7702 delegated to policy)
    mpc_wallet_address: str = os.getenv("MPC_WALLET_ADDRESS", "0x4bb727b5c7402c36f3e51640966550525d942156")
    mpc_wallet_id: str = os.getenv("MPC_WALLET_ID", "7765a600-aa94-4f4f-b177-e3363f0eab5f")

    # Lagoon Vault (ERC-7540)
    vault_address: str = os.getenv("VAULT_ADDRESS", "")

    # MPCVaultPolicy (EIP-7702 delegate on MPC wallet)
    policy_address: str = os.getenv("POLICY_ADDRESS", "")

    # NATS (MPC node communication)
    nats_url: str = os.getenv("NATS_URL", "nats://127.0.0.1:4222")
    event_initiator_key: str = os.getenv("EVENT_INITIATOR_KEY", "/home/deploy/dmpc/cluster/event_initiator.key")

    # USDC
    usdc_address: str = os.getenv("USDC_ADDRESS", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")

    # NAV
    nav_update_interval_hours: int = int(os.getenv("NAV_UPDATE_INTERVAL_HOURS", "24"))

    # Monitoring
    poll_interval_seconds: int = int(os.getenv("POLL_INTERVAL_SECONDS", "60"))

    # Telegram
    telegram_bot_token: str = os.getenv("TELEGRAM_BOT_TOKEN", "")
    telegram_chat_id: str = os.getenv("TELEGRAM_CHAT_ID", "")


# --- ABIs ---

VAULT_ABI = [
    {"inputs": [], "name": "totalAssets", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "totalSupply", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"type": "uint256"}], "name": "proposeValuation", "outputs": [], "stateMutability": "nonpayable", "type": "function"},
    {"inputs": [], "name": "settle", "outputs": [], "stateMutability": "nonpayable", "type": "function"},
    {"inputs": [], "name": "lastValuationUpdate", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "pendingDeposit", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "pendingRedeem", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "state", "outputs": [{"type": "uint8"}], "stateMutability": "view", "type": "function"},
]

ERC20_ABI = [
    {"inputs": [{"type": "address"}], "name": "balanceOf", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "decimals", "outputs": [{"type": "uint8"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "symbol", "outputs": [{"type": "string"}], "stateMutability": "view", "type": "function"},
]

POLICY_ABI = [
    # View — current state
    {"inputs": [], "name": "owner", "outputs": [{"type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "guardian", "outputs": [{"type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "vaultAddress", "outputs": [{"type": "address"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "maxTransactionValue", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "dailySpendLimit", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "dailySpent", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [], "name": "timelockDuration", "outputs": [{"type": "uint256"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"type": "address"}], "name": "approvedProtocols", "outputs": [{"type": "bool"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"type": "address"}, {"type": "bytes4"}], "name": "approvedFunctions", "outputs": [{"type": "bool"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"type": "address"}], "name": "approvedTokens", "outputs": [{"type": "bool"}], "stateMutability": "view", "type": "function"},
    {"inputs": [{"type": "address"}, {"type": "bytes"}, {"type": "uint256"}], "name": "canExecute", "outputs": [{"type": "bool"}], "stateMutability": "view", "type": "function"},
    # Pending changes
    {"inputs": [{"type": "bytes32"}], "name": "pendingChanges", "outputs": [{"type": "bytes"}, {"type": "uint256"}, {"type": "bool"}], "stateMutability": "view", "type": "function"},
    # Write — governance
    {"inputs": [{"type": "bytes32"}, {"type": "bytes"}], "name": "submitChange", "outputs": [], "stateMutability": "nonpayable", "type": "function"},
    {"inputs": [{"type": "bytes32"}], "name": "finalizeChange", "outputs": [], "stateMutability": "nonpayable", "type": "function"},
    {"inputs": [{"type": "bytes32"}], "name": "revokeChange", "outputs": [], "stateMutability": "nonpayable", "type": "function"},
]
