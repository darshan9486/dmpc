# DMPC Operations Guide

Everything below has been tested end-to-end on Base Sepolia with live MPC-signed transactions.

---

## Deployed Contracts (Base Sepolia)

| Contract | Address | Role |
|----------|---------|------|
| MPCVaultPolicy | `0x0fd5754a2Ea7725B3Ba9cFCfA3Fd214443545335` | On-chain policy enforcement |
| TestVault | `0x552e7b6aC27f8Ae84f51BA383B638289ff02187b` | ERC-7540 vault (accounting) |
| TestUSDC | `0x28b45A4930a2C1510EAa7380950851AcB12c62D1` | Test underlying asset |
| MockAavePool | `0xd3cA2AB77032CE8885ed6b819c47Bb00A2C46b63` | Mock DeFi protocol |
| MPC Wallet | `0x4Bb727B5c7402c36f3e51640966550525D942156` | Vault's `safe` (2-of-3 MPC) |
| Deployer/Gov | `0x95D6aB2E0426740f967de1E064E33D658dfaB49F` | Governance + admin |

---

## 1. How Deposits Work

### User perspective
```
User                          Vault                       MPC Wallet (safe)
  │                             │                              │
  ├── approve(vault, amount) ──→│                              │
  ├── requestDeposit(amount) ──→│                              │
  │                             │  Assets sit in vault pending │
  │                             │                              │
  │                             │←── settleDeposit(NAV) ───────┤  ← MPC-signed tx
  │                             │  Assets move to MPC wallet   │
  │                             │  Shares become claimable     │
  │                             │                              │
  ├── claimShares() ───────────→│                              │
  │  User now holds vault shares│                              │
```

### What happens on-chain
1. **User approves** the vault to spend their USDC
2. **User calls `requestDeposit(amount)`** — USDC moves from user → vault contract (pending)
3. **Curator triggers MPC signing** — the 3 MPC nodes cooperate to sign a `settleDeposit(newTotalAssets)` transaction
4. **MPC wallet broadcasts** the signed tx — vault transfers USDC to MPC wallet, mints shares
5. **User calls `claimShares()`** — shares transfer to user's balance

### Command to settle deposits
```bash
cd /home/deploy/dmpc/tools/send-tx
export RPC_URL="https://base-sepolia.infura.io/v3/fc1a97e4a1a446d595f3711f1a9679dc"
WALLET_ID="7765a600-aa94-4f4f-b177-e3363f0eab5f"
VAULT="0x552e7b6aC27f8Ae84f51BA383B638289ff02187b"

# newTotalAssets = current totalAssets + new deposits
CALLDATA=$(cast calldata "settleDeposit(uint256)" <NEW_TOTAL_ASSETS>)
./send-tx $WALLET_ID $VAULT ${CALLDATA#0x}
```

---

## 2. How the Curator Deploys and Manages Assets

The MPC wallet IS the fund. When the curator (asset manager) wants to deploy capital into DeFi protocols, the flow is:

### Deploy capital to a protocol
```
Curator Decision              MPC Cluster                    DeFi Protocol
  │                              │                              │
  ├─ "Supply 500 USDC to Aave"  │                              │
  │                              │                              │
  │  1. approve(aave, amount) ──→│──────── MPC-signed tx ──────→│
  │                              │  USDC allowance granted      │
  │                              │                              │
  │  2. supply(usdc, amount) ───→│──────── MPC-signed tx ──────→│
  │                              │  USDC moves to Aave pool     │
  │                              │  MPC wallet earns yield      │
```

### Withdraw capital from a protocol
```
  │  3. withdraw(usdc, amount) ─→│──────── MPC-signed tx ──────→│
  │                              │  USDC returns + yield        │
```

### Commands
```bash
cd /home/deploy/dmpc/tools/send-tx
export RPC_URL="..."
WALLET_ID="7765a600-aa94-4f4f-b177-e3363f0eab5f"
USDC="0x28b45A4930a2C1510EAa7380950851AcB12c62D1"
AAVE="0xd3cA2AB77032CE8885ed6b819c47Bb00A2C46b63"

# Step 1: Approve protocol to spend tokens
CALLDATA=$(cast calldata "approve(address,uint256)" $AAVE 500000000)
./send-tx $WALLET_ID $USDC ${CALLDATA#0x}

# Step 2: Supply to protocol
CALLDATA=$(cast calldata "supply(address,uint256)" $USDC 500000000)
./send-tx $WALLET_ID $AAVE ${CALLDATA#0x}

# Step 3: Withdraw from protocol
CALLDATA=$(cast calldata "withdraw(address,uint256)" $USDC 500000000)
./send-tx $WALLET_ID $AAVE ${CALLDATA#0x}
```

### NAV updates
After deploying/withdrawing capital, the vault's `totalAssets` should reflect the MPC wallet's total value across all positions:

```
totalAssets = MPC wallet USDC balance
            + Aave deposit balance
            + Compound deposit balance
            + ... (all positions)
```

The valuation manager calls `updateNewTotalAssets()` on the vault, and the MPC wallet settles with the updated NAV.

---

## 3. How Redemptions Work

### User perspective
```
User                          Vault                       MPC Wallet (safe)
  │                             │                              │
  ├── requestRedeem(shares) ───→│                              │
  │                             │  Shares locked in pending    │
  │                             │                              │
  │  (curator withdraws from DeFi if needed)                   │
  │                             │                              │
  │                             │  MPC approves vault to pull  │
  │                             │←── approve(vault, amount) ───┤  ← MPC-signed
  │                             │                              │
  │                             │←── settleRedeem(NAV) ────────┤  ← MPC-signed
  │                             │  USDC moves MPC → vault      │
  │                             │  Assets become claimable     │
  │                             │                              │
  ├── claimAssets() ───────────→│                              │
  │  User receives USDC         │                              │
```

### Commands
```bash
# Step 1: If needed, withdraw from DeFi first
CALLDATA=$(cast calldata "withdraw(address,uint256)" $USDC 300000000)
./send-tx $WALLET_ID $AAVE ${CALLDATA#0x}

# Step 2: Approve vault to pull USDC from MPC wallet
CALLDATA=$(cast calldata "approve(address,uint256)" $VAULT 300000000)
./send-tx $WALLET_ID $USDC ${CALLDATA#0x}

# Step 3: Settle the redemption
CALLDATA=$(cast calldata "settleRedeem(uint256)" <NEW_TOTAL_ASSETS>)
./send-tx $WALLET_ID $VAULT ${CALLDATA#0x}
```

---

## 4. Policy Contract — How It Works and Who Controls It

### What the policy enforces
The `MPCVaultPolicy` contract at `0x0fd5754a2Ea7725B3Ba9cFCfA3Fd214443545335` enforces five rules:

| Rule | Description | Example |
|------|-------------|---------|
| **Protocol whitelist** | Only approved contract addresses can be called | Aave ✓, Random contract ✗ |
| **Function whitelist** | Only approved function selectors per protocol | `supply()` ✓, `transferOwnership()` ✗ |
| **Token whitelist** | Only approved ERC20s can be transferred | USDC ✓, random token ✗ |
| **Tx value limit** | Max ETH value per transaction | Currently 10 ETH |
| **Daily spend limit** | Max cumulative ETH value per day | Currently 100 ETH |

### Current policy state
```
Approved protocols:
  ✓ 0x552e7b6a... (TestVault)    — settleDeposit(), settleRedeem()
  ✓ 0xd3cA2AB7... (MockAave)     — supply(), withdraw()
  ✓ 0x28b45A49... (TestUSDC)     — approve()

Approved tokens:
  ✓ 0x28b45A49... (TestUSDC)

Limits:
  Max tx value:  10 ETH
  Daily limit:   100 ETH
```

### Who controls the policy

**Governance address:** `0x95D6aB2E0426740f967de1E064E33D658dfaB49F` (currently the deployer; in production this would be a multisig)

Governance can:
- Add/remove protocols from the whitelist
- Add/remove function selectors
- Add/remove approved tokens
- Change spending limits
- Transfer governance to a new address

### Immediate changes (governance calls directly)
For development/testing, governance can modify the policy immediately:

```bash
PK="0x66f4..."
RPC="https://base-sepolia.infura.io/v3/..."
POLICY="0x0fd5754a2Ea7725B3Ba9cFCfA3Fd214443545335"

# Add a new DeFi protocol
cast send $POLICY "setProtocolApproval(address,bool)" \
  0xNEW_PROTOCOL true --private-key $PK --rpc-url $RPC

# Approve a function on that protocol
cast send $POLICY "setFunctionApproval(address,bytes4,bool)" \
  0xNEW_PROTOCOL $(cast sig "deposit(uint256)") true \
  --private-key $PK --rpc-url $RPC

# Approve a new token
cast send $POLICY "setTokenApproval(address,bool)" \
  0xNEW_TOKEN true --private-key $PK --rpc-url $RPC

# Update limits
cast send $POLICY "setLimits(uint256,uint256)" \
  20000000000000000000 200000000000000000000 \
  --private-key $PK --rpc-url $RPC
  # 20 ETH max tx, 200 ETH daily
```

### Time-locked changes (production mode)
For production, all policy changes go through a 48-hour timelock:

```bash
# Step 1: Queue a change (starts 48h timer)
CHANGE_ID=$(cast keccak "add-compound-protocol")
CHANGE_DATA=$(cast calldata "setProtocolApproval(address,bool)" 0xCOMPOUND true)
cast send $POLICY "queueChange(bytes32,bytes)" $CHANGE_ID $CHANGE_DATA \
  --private-key $PK --rpc-url $RPC

# Step 2: Wait 48 hours...
# Anyone can monitor queued changes on-chain during this window

# Step 3: Execute the change (after 48h)
cast send $POLICY "executeChange(bytes32)" $CHANGE_ID \
  --private-key $PK --rpc-url $RPC

# Or cancel if something is wrong
cast send $POLICY "cancelChange(bytes32)" $CHANGE_ID \
  --private-key $PK --rpc-url $RPC
```

### Checking policy state
```bash
# Is a protocol approved?
cast call $POLICY "approvedProtocols(address)(bool)" 0xSOME_ADDR --rpc-url $RPC

# Is a function approved on a protocol?
cast call $POLICY "approvedFunctions(address,bytes4)(bool)" \
  0xSOME_ADDR $(cast sig "someFunction()") --rpc-url $RPC

# Would a transaction be allowed?
cast call $POLICY "canExecute(address,bytes,uint256)(bool)" \
  0xTARGET $(cast calldata "supply(address,uint256)" 0xUSDC 1000) 0 \
  --rpc-url $RPC

# Current limits
cast call $POLICY "maxTransactionValue()(uint256)" --rpc-url $RPC
cast call $POLICY "dailySpendLimit()(uint256)" --rpc-url $RPC
cast call $POLICY "dailySpent()(uint256)" --rpc-url $RPC
```

---

## 5. Adding a New DeFi Protocol (Curator Workflow)

When the curator wants to deploy capital to a new protocol (e.g., Compound):

### Step 1: Governance approves the protocol
```bash
# Approve protocol address
cast send $POLICY "setProtocolApproval(address,bool)" \
  $COMPOUND_ADDR true --private-key $GOV_PK --rpc-url $RPC

# Approve specific functions (ONLY the ones needed)
cast send $POLICY "setFunctionApproval(address,bytes4,bool)" \
  $COMPOUND_ADDR $(cast sig "supply(address,uint256)") true \
  --private-key $GOV_PK --rpc-url $RPC

cast send $POLICY "setFunctionApproval(address,bytes4,bool)" \
  $COMPOUND_ADDR $(cast sig "withdraw(address,uint256)") true \
  --private-key $GOV_PK --rpc-url $RPC

# Do NOT approve dangerous functions like transferOwnership(), upgradeTo(), etc.
```

### Step 2: Curator deploys capital
```bash
# Approve + supply (same flow as Aave above)
CALLDATA=$(cast calldata "approve(address,uint256)" $COMPOUND_ADDR $AMOUNT)
./send-tx $WALLET_ID $USDC ${CALLDATA#0x}

CALLDATA=$(cast calldata "supply(address,uint256)" $USDC $AMOUNT)
./send-tx $WALLET_ID $COMPOUND_ADDR ${CALLDATA#0x}
```

### Step 3: Update NAV
After deploying, the valuation manager updates the vault's total assets to reflect the new position.

---

## 6. Complete Transaction History (Base Sepolia)

| # | Action | Tx Hash | Signer |
|---|--------|---------|--------|
| 1 | Deploy policy | `0xEBFB77...` (contract creation) | Deployer |
| 2 | Deploy vault + USDC | `0x552e7b...` (contract creation) | Deployer |
| 3 | User deposit 1000 tUSDC | requestDeposit | Deployer |
| 4 | **MPC settles deposit** | `0x64f8dd1c3a...` | MPC Wallet |
| 5 | User claims shares | claimShares | Deployer |
| 6 | Deploy MockAave | `0xd91a80...` (contract creation) | Deployer |
| 7 | Configure policy (5 txs) | setProtocol/Function/Token | Deployer |
| 8 | **MPC approves Aave** | `0xfd8eff58...` | MPC Wallet |
| 9 | **MPC supplies 500 to Aave** | `0x0e336e98...` | MPC Wallet |
| 10 | User requests redeem 300 | requestRedeem | Deployer |
| 11 | **MPC withdraws 300 from Aave** | `0xb0c263ef...` | MPC Wallet |
| 12 | **MPC approves vault** | `0x4f49b811...` | MPC Wallet |
| 13 | **MPC settles redemption** | `0xcb6e8ad2...` | MPC Wallet |

All "MPC Wallet" transactions were signed by 2-of-3 MPC nodes cooperating via threshold ECDSA.

---

## 7. System Architecture

```
                    ┌─────────────────────────────────────────────┐
                    │              Governance Multisig             │
                    │  (controls policy: whitelists, limits)       │
                    └──────────────────┬──────────────────────────┘
                                       │ setProtocolApproval()
                                       │ setFunctionApproval()
                                       │ setLimits()
                                       ▼
┌──────────┐    ┌──────────────┐    ┌──────────────────────┐
│  Users   │    │  Vault       │    │  MPCVaultPolicy      │
│          │───→│  (ERC-7540)  │    │  (on-chain rules)    │
│ deposit  │    │              │    │                      │
│ redeem   │    │ safe = MPC   │    │ approved protocols   │
│ claim    │    │ wallet addr  │    │ approved functions   │
└──────────┘    └──────┬───────┘    │ spending limits      │
                       │            │ token whitelist      │
                       │ settle*()  └──────────────────────┘
                       ▼
              ┌─────────────────┐
              │   MPC Wallet    │        ┌─────────────────┐
              │   (EOA)         │───────→│  DeFi Protocols  │
              │   0x4Bb727...   │        │  (Aave, etc.)    │
              └────────┬────────┘        └─────────────────┘
                       │
            ┌──────────┼──────────┐
            ▼          ▼          ▼
       ┌────────┐ ┌────────┐ ┌────────┐
       │ Node 0 │ │ Node 1 │ │ Node 2 │     Threshold: 2-of-3
       │ (key   │ │ (key   │ │ (key   │     Any 2 nodes must
       │ share) │ │ share) │ │ share) │     cooperate to sign
       └────┬───┘ └────┬───┘ └────┬───┘
            └──────────┼──────────┘
                       │ NATS messaging
                       ▼
              ┌─────────────────┐
              │  send-tx tool   │
              │  (constructs tx,│
              │   gets MPC sig, │
              │   broadcasts)   │
              └─────────────────┘
```

---

## 8. Key Security Properties

1. **No single party can sign** — requires 2 of 3 (or 3 of 5 in production) MPC nodes
2. **On-chain policy enforcement** — even if MPC nodes are compromised, the policy contract limits what can be done (once EIP-7702 delegation is active)
3. **Time-locked governance** — policy changes require 48h delay, giving time to detect and cancel malicious changes
4. **Function-level whitelisting** — approving a protocol doesn't approve ALL its functions, only specific selectors
5. **Spending limits** — per-transaction and daily caps prevent large unauthorized movements
6. **Full key never exists** — each MPC node holds an encrypted key share, the complete private key is never reconstructed
7. **Vault accounting is separate** — the ERC-7540 vault tracks deposits, shares, fees independently from the MPC layer
