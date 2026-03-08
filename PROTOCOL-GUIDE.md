# DMPC Protocol Guide: For Vault Operators

## Overview

DMPC provides the custody and execution layer for ERC-7540 vaults. If you run a vault protocol (Lagoon, Kiln, Morpho, or any ERC-7540 vault), DMPC replaces the Gnosis Safe or institutional MPC provider that currently serves as the vault's `safe` role.

The vault protocol handles accounting (deposits, shares, NAV, fees, redemptions). DMPC handles everything else: holding investor capital, deploying it into yield strategies, and returning it for redemptions — all governed by an on-chain policy contract with Morpho-style guardian governance.

## Setup: From Zero to Running Vault

### Step 1: Deploy the MPC Cluster

Set up MPC nodes across independent operators. Each operator runs a single mpcium binary.

```
Operator 1 (asset manager)    -> mpcium node + NATS
Operator 2 (fund admin)       -> mpcium node + NATS
Operator 3 (independent)      -> mpcium node + NATS
```

Trigger distributed keygen — all nodes cooperate to generate key shares without the full key ever existing:

```bash
./create-wallet <wallet-id>
# Output: ECDSA public key -> derive Ethereum address
# This address becomes the vault's "safe"
```

### Step 2: Deploy the Policy Contract

Deploy MPCVaultPolicy with Morpho-style guardian governance. The initial policy is set at deployment:

```solidity
policy.initialize(InitParams({
    owner: ASSET_MANAGER,          // Proposes policy changes
    guardian: FUND_ADMIN,          // Can veto any proposed change
    vaultAddress: VAULT,           // The vault this MPC wallet serves
    maxTxValue: 10 ether,          // Maximum ETH value per transaction
    dailyLimit: 100 ether,         // Maximum daily ETH spend
    timelockDuration: 48 hours,    // Delay before changes take effect
    protocols: [AAVE_POOL],        // Initial approved protocols
    protocolSelectors: [[          // Initial approved functions per protocol
        supply.selector,
        withdraw.selector
    ]],
    tokens: [USDC]                 // Initial approved tokens
}));
```

All initial approvals (protocols, functions, tokens) are set at deployment. Any changes after initialization must go through the timelock governance flow.

### Step 3: Understand the Guardian Model

All policy changes follow a Morpho-style governance flow:

```solidity
// 1. Owner proposes a change (enters timelock queue)
policy.submitChange(changeId, encodedSetterCall);

// 2. During the timelock window:
//    - Change is visible on-chain to anyone
//    - Guardian can veto: policy.revokeChange(changeId)
//    - Owner can cancel: policy.revokeChange(changeId)

// 3. After timelock expires, anyone can finalize
policy.finalizeChange(changeId);

// No policy change can bypass this flow.
// The guardian protects investors from malicious changes.
```

### Step 4: Deploy the Vault

Deploy your ERC-7540 vault with `safe = MPC_WALLET_ADDRESS`:

```solidity
// Lagoon example
InitStruct({
    underlying: USDC,
    safe: MPC_WALLET_ADDRESS,  // <-- the MPC-controlled EOA
    admin: GOVERNANCE_MULTISIG,
    valuationManager: NAV_ORACLE,
    // ... other params
});
```

### Step 5: Start Operating

The vault is now live. Investors deposit, the MPC wallet manages capital, and the policy contract enforces rules.

---

## Operational Flows

### Deposit Processing

```
1. Investor calls vault.requestDeposit(amount)
   - USDC transfers from investor to vault contract
   - Deposit is recorded as "pending"

2. Curator triggers MPC signing for vault.settleDeposit(newTotalAssets)
   - 2-of-3 MPC nodes cooperate to sign the transaction
   - USDC moves from vault to MPC wallet
   - Shares are minted for depositors to claim

3. Investor calls vault.claimShares()
   - Shares move to investor's wallet
```

**CLI command** (until automated):
```bash
# Generate calldata
CALLDATA=$(cast calldata "settleDeposit(uint256)" <new-total-assets>)

# Sign and broadcast via MPC
./send-tx <wallet-id> <vault-address> $CALLDATA
```

### Capital Deployment (Yield Strategy)

```
1. Curator decides to deploy capital (e.g., supply USDC to Aave)

2. Step 1: Approve USDC spending
   ./send-tx <wallet-id> <usdc-address> $(cast calldata "approve(address,uint256)" <aave-pool> <amount>)

3. Step 2: Supply to Aave
   ./send-tx <wallet-id> <aave-pool> $(cast calldata "supply(address,uint256)" <usdc-address> <amount>)

4. NAV oracle updates vault.totalAssets to reflect new position value
```

The policy contract validates each step:
- Is the target contract (Aave pool) in the approved protocols list?
- Is the function (supply) in the approved functions list?
- Is the token (USDC) in the approved tokens list?
- Does the transaction value exceed spending limits?

If any check fails, the transaction reverts on-chain.

### Redemption Processing

```
1. Investor calls vault.requestRedeem(shares)
   - Shares are locked as "pending redemption"

2. If needed: Curator withdraws from DeFi to free up capital
   ./send-tx <wallet-id> <aave-pool> $(cast calldata "withdraw(address,uint256)" <usdc-address> <amount>)

3. Curator approves vault to pull USDC from MPC wallet
   ./send-tx <wallet-id> <usdc-address> $(cast calldata "approve(address,uint256)" <vault-address> <amount>)

4. Curator triggers settlement
   ./send-tx <wallet-id> <vault-address> $(cast calldata "settleRedeem(uint256)" <new-total-assets>)
   - USDC moves from MPC wallet back to vault
   - Redeemers can now claim

5. Investor calls vault.claimAssets()
```

---

## Policy Management (Morpho-Style Guardian Model)

All policy changes follow the same governance flow, inspired by Morpho's guardian model. No policy setter can be called directly — they all go through the timelock.

### Roles

| Role | Who | Can Do |
|------|-----|--------|
| **Owner** | Asset manager | Propose policy changes via `submitChange()` |
| **Guardian** | Fund admin / independent fiduciary | Veto any pending change via `revokeChange()` |
| **Anyone** | Any address | Finalize changes after timelock via `finalizeChange()` |

### The Governance Flow

```solidity
// 1. Owner proposes a change (enters timelock queue)
bytes32 changeId = keccak256("add-morpho-lending");
bytes memory data = abi.encodeCall(
    policy.setProtocolApproval, (MORPHO_POOL, true)
);
policy.submitChange(changeId, data);

// 2. Timelock window (configurable, min 1 hour)
//    - Change is visible on-chain
//    - Guardian can veto: policy.revokeChange(changeId)
//    - Owner can cancel: policy.revokeChange(changeId)

// 3. After timelock expires, anyone can finalize
policy.finalizeChange(changeId);
```

### Available Policy Setters (all timelocked)

All setters use the `onlySelf` modifier — they can only be called by the contract itself through `finalizeChange()`. Direct calls from any address (including the owner) will revert.

| Action | Setter Function |
|--------|----------------|
| Approve/revoke protocol | `setProtocolApproval(address, bool)` |
| Approve/revoke function | `setFunctionApproval(address, bytes4, bool)` |
| Approve/revoke token | `setTokenApproval(address, bool)` |
| Update spending limits | `setLimits(maxTxValue, dailyLimit)` |
| Change timelock duration | `setTimelockDuration(duration)` |
| Transfer ownership | `transferOwnership(newOwner)` |
| Transfer guardian | `transferGuardian(newGuardian)` |
| Update vault address | `setVaultAddress(vault)` |

### Adding a New Yield Source

To add a new DeFi protocol (e.g., Morpho lending), the owner submits the change:

```bash
# Owner submits protocol approval
CHANGE_ID=$(cast keccak "add-morpho-pool")
CALLDATA=$(cast calldata "setProtocolApproval(address,bool)" $MORPHO_POOL true)
cast send $POLICY "submitChange(bytes32,bytes)" $CHANGE_ID $CALLDATA --private-key $OWNER_KEY

# Wait for timelock to expire...
# Guardian monitors and can veto if suspicious

# After timelock: anyone can finalize
cast send $POLICY "finalizeChange(bytes32)" $CHANGE_ID

# Then add function approvals the same way
CHANGE_ID2=$(cast keccak "add-morpho-supply")
CALLDATA2=$(cast calldata "setFunctionApproval(address,bytes4,bool)" $MORPHO_POOL $(cast sig "supply(address,uint256,address,uint256)") true)
cast send $POLICY "submitChange(bytes32,bytes)" $CHANGE_ID2 $CALLDATA2 --private-key $OWNER_KEY
```

No adapter contracts. No audits of integration code. Just a governance proposal + timelock + optional guardian veto.

---

## Who Holds the MPC Keys

The MPC private key does not exist as a single key anywhere. It is generated and used as distributed key shares through threshold cryptography.

**But the smart contract governs the keys.** This is analogous to how Morpho works: the curator manages lending markets, but the smart contract enforces the rules and the guardian provides veto power. In DMPC, MPC key holders sign transactions, but the on-chain policy contract enforces what they can do, and an independent guardian can veto any policy change. The key holders are the hands; the smart contract is the brain.

### Key Generation

During the distributed keygen ceremony, each MPC node independently computes its key share using a multi-party protocol. The nodes exchange commitments and proofs, but no node ever sees another node's share or the complete key. The output is:

- Each node: one encrypted key share (stored in AES-256 encrypted BadgerDB)
- Collectively: a public key (from which the Ethereum address is derived)

### Key Usage (Signing)

To sign a transaction, a threshold of nodes (e.g., 2-of-3 or 3-of-5) cooperate in an interactive protocol:

1. A signing request is broadcast via NATS
2. Each participating node uses its key share to compute a partial signature
3. The partial signatures are combined into a standard ECDSA signature
4. No node reveals its key share during this process

The resulting signature is indistinguishable from a regular EOA signature on-chain.

### Key Distribution Model

| Mode | Threshold | Operators | Use Case |
|------|-----------|-----------|----------|
| Dev | 2-of-3 | Single VPS, 3 processes | Development and testing |
| Staging | 2-of-3 | 3 independent VPSes | Pre-production |
| Production | 3-of-5 | 5 independent organizations | Live vaults |

**Production operator example:**
```
Node 1: Asset manager         (holds 1 key share)
Node 2: Fund administrator    (holds 1 key share)
Node 3: Independent fiduciary (holds 1 key share)
Node 4: Technology partner    (holds 1 key share)
Node 5: Cold backup (HSM)     (holds 1 key share)

Any 3 must cooperate to sign. No single party or pair can sign alone.
But even all 5 together cannot bypass the on-chain policy —
the smart contract is the final authority.
```

### Key Properties

- **Smart contract authority**: The policy contract governs what the MPC wallet can do. Key holders sign, but the EVM enforces the rules. Like Morpho, the contract is the real custodian.
- **Guardian veto power**: An independent guardian can block any policy change during the timelock window. No change goes live without the guardian's implicit approval.
- **No reconstruction**: Unlike Fireblocks hard recovery, there is no process to reconstruct the full key. The key literally cannot be assembled.
- **Resharing**: Key shares can be rotated to new operators without changing the public key or Ethereum address.
- **Independence**: Each operator runs their own infrastructure. There is no shared provider account, no workspace owner, no centralized recovery process.

---

## Security Model

### What the Policy Contract Prevents

Even if all MPC nodes cooperated maliciously, the on-chain policy contract would block:

- Calling unapproved contracts (e.g., sending funds to an attacker's address)
- Calling unapproved functions (e.g., `transferOwnership()` on an approved protocol)
- Exceeding per-transaction spending limits
- Exceeding daily spending limits
- Transferring unapproved tokens

### What the Guardian Prevents

Even if the owner (asset manager) tried to weaken the policy:

- Any policy change enters the timelock queue, visible on-chain
- The guardian can veto any change during the timelock window
- The owner cannot bypass the timelock or the guardian's veto power
- Even changing the guardian itself goes through the timelock (so the current guardian can veto it)

### What the MPC Threshold Prevents

Even if the policy contract were somehow compromised:

- No single operator can sign transactions (requires threshold cooperation)
- No subset below threshold can sign (e.g., 2-of-5 in a 3-of-5 setup)
- Operators can independently refuse to sign transactions they consider suspicious

### Defense in Depth

```
Layer 1: Vault contract      - Only the safe can settle deposits/redeems
Layer 2: Policy contract     - Only approved protocols/functions/tokens permitted
Layer 3: MPC threshold       - Multiple independent parties must cooperate to sign
Layer 4: Guardian + timelock - Independent veto power over all policy changes (Morpho-style)
```

---

## Integration with Existing Vault Protocols

### Lagoon Finance (ERC-7540)

Direct integration. Set `safe = MPC_WALLET_ADDRESS` in the vault's `InitStruct`. The MPC wallet calls `settleDeposit()` and `settleRedeem()` exactly as a Gnosis Safe would.

### Any ERC-7540 Vault

Any vault with a `safe` or `operator` role that controls capital deployment works identically. The MPC wallet is a standard EOA — it looks like any other address to the vault contract.

### Multi-Chain

The same MPC wallet can sign transactions on any EVM chain. Deploy a policy contract per chain with chain-specific whitelists. mpcium also supports EdDSA (Ed25519) for non-EVM chains like Solana.

---

## UI Reference

The management UI at [https://dmpc.dv-coding.com](https://dmpc.dv-coding.com) provides:

### Vault Page (`/`)
- Vault stats: TVL, total shares, share price, epoch
- Investor actions: deposit, redeem, claim (via browser wallet)
- Testnet faucet: mint test USDC

### Curator Page (`/curator`)
- MPC wallet balance and asset allocation
- Calldata generator for settle and DeFi operations
- Copy-paste commands for the `send-tx` CLI tool

### Policy Page (`/policy`)
- Policy state: owner, guardian, timelock duration, limits, daily spend
- Approval checker: verify if protocols/functions/tokens are approved
- Governance actions: submit changes (owner), finalize (anyone), revoke (guardian/owner)
- Query pending changes by change ID
- Selector helper: compute function selectors from signatures

### Docs Pages
- **Overview** (`/docs`) — Full documentation: architecture, value prop, who holds the keys, guardian model, how it was built
- **Protocol Guide** (`/docs/protocol`) — Operational guide: setup, flows, guardian governance, security model

---

## File Structure

```
dmpc/
├── contracts/                      # Solidity (Foundry)
│   ├── src/
│   │   ├── MPCVaultPolicy.sol      # On-chain policy with guardian model (~400 LOC)
│   │   ├── TestVault.sol           # Minimal ERC-7540 vault for testing
│   │   ├── TestUSDC.sol            # Test ERC20 token
│   │   └── MockAavePool.sol        # Mock Aave for testing DeFi flow
│   ├── test/
│   │   └── MPCVaultPolicy.t.sol    # 31 tests (guardian model, timelock, execution)
│   └── script/
│       ├── DeployAll.s.sol         # Deploy policy
│       ├── DeployTestVault.s.sol   # Deploy vault + token
│       └── DeployMockAave.s.sol    # Deploy mock Aave
│
├── tools/                          # Go CLI tools
│   ├── create-wallet/main.go       # MPC distributed keygen
│   ├── send-tx/main.go             # MPC sign + broadcast ETH tx
│   └── sign-tx/main.go             # Raw MPC signing
│
├── ui/                             # Next.js management UI
│   └── src/app/
│       ├── page.tsx                # Investor portal
│       ├── curator/page.tsx        # Curator dashboard
│       ├── policy/page.tsx         # Policy admin (guardian model)
│       ├── docs/page.tsx           # Overview docs
│       └── docs/protocol/page.tsx  # Protocol guide docs
│
├── cluster/                        # MPC cluster config (3 nodes)
├── mpcium/                         # mpcium source (submodule)
│
├── README.md                       # Overview + value prop
├── PROTOCOL-GUIDE.md               # Operational guide (this file)
├── ARCHITECTURE.md                 # System architecture
├── OPERATIONS.md                   # Detailed operational procedures
└── PLAN.md                         # Design decisions and roadmap
```
