# DMPC: Decentralized MPC Vault Implementation Plan

## What We're Building

An open-source system that composes three existing pieces — no new smart contracts needed:

1. **Lagoon ERC-7540 vault** (already deployed, code at `vault-contracts-lagoon/`) — accounting layer
2. **EIP-7702 policy delegation** — on-chain transaction rule enforcement
3. **Self-hosted MPC via mpcium/tss-lib** — decentralized key management

The MPC wallet replaces the Gnosis Safe as the vault's `safe` address. The EIP-7702 delegation contract enforces what the MPC wallet can do on-chain. The Lagoon vault handles all deposit/redeem/NAV/fee accounting.

---

## How It Maps to the Existing Lagoon Code

Looking at the Lagoon v0.5.0 contracts, there are clear role assignments:

```
Vault.sol roles (from Roles.sol):
├── owner (admin)          → Governance multisig (unchanged)
├── safe                   → TODAY: Gnosis Safe  →  NEW: MPC wallet EOA (via EIP-7702)
├── valuationManager       → NAV oracle / bot (unchanged)
├── whitelistManager       → KYC manager (unchanged)
└── feeReceiver            → Fee recipient (unchanged)
```

The `safe` role is the critical one. It:
- Receives deposited assets (`settleDeposit` transfers from pendingSilo → safe)
- Provides assets for redemptions (`settleRedeem` transfers from safe → vault)
- Calls `settleDeposit()`, `settleRedeem()`, `close()`
- Is the address that holds and deploys capital into DeFi protocols

**Today**: The `safe` is a Gnosis Safe multisig. Human signers approve transactions.
**New**: The `safe` is an MPC-controlled EOA with EIP-7702 delegation to a policy contract.

---

## Architecture: Three Layers

### Layer 1: Lagoon ERC-7540 Vault (unchanged)

Use the existing Lagoon v0.5.0 contracts as-is. Deploy via the existing `BeaconProxyFactory`.

The only change: set `safe` to the MPC wallet address instead of a Gnosis Safe address.

```
InitStruct({
    underlying: USDC_ADDRESS,
    name: "DMPC Yield Vault",
    symbol: "dmpYLD",
    safe: MPC_WALLET_ADDRESS,        // <-- MPC EOA instead of Safe
    whitelistManager: WHITELIST_MGR,
    valuationManager: NAV_ORACLE,
    admin: GOVERNANCE_MULTISIG,
    feeReceiver: FEE_RECIPIENT,
    managementRate: 200,              // 2%
    performanceRate: 2000,            // 20%
    enableWhitelist: true,
    rateUpdateCooldown: 7 days
})
```

### Layer 2: EIP-7702 Policy Contract

The MPC wallet EOA delegates to a policy contract via EIP-7702. This contract enforces on-chain rules for every transaction the MPC wallet executes.

**What EIP-7702 does**: The MPC wallet sends a type-0x04 transaction with an `authorization_list` that sets the EOA's code to point at a policy contract. After delegation, the EOA executes the policy contract's logic on every call, while still being controlled by the MPC private key.

**Policy contract enforces**:
- **Protocol whitelist**: Only approved contract addresses can be called
- **Function selector whitelist**: Only approved functions on those contracts (e.g., `supply()`, `withdraw()` on Aave, but not `transferOwnership()`)
- **Spending limits**: Max single transaction size, max daily/weekly volume
- **Asset whitelist**: Only approved tokens can be transferred
- **Cooldown on policy changes**: Time-lock before whitelist modifications take effect
- **Vault-only withdrawals**: Assets can only return to the Lagoon vault address

```solidity
// Pseudocode — the policy contract the MPC EOA delegates to
contract MPCVaultPolicy {
    // Configurable at vault setup, time-locked for changes
    mapping(address => bool) public approvedProtocols;
    mapping(address => mapping(bytes4 => bool)) public approvedFunctions;
    mapping(address => bool) public approvedTokens;

    uint256 public maxTransactionSize;
    uint256 public dailySpendLimit;
    address public vaultAddress;  // The Lagoon vault this MPC serves

    // Governance (requires multi-party approval + time-lock)
    address public governanceMultisig;
    uint256 public constant TIMELOCK = 48 hours;

    // Execute a transaction — called by the MPC EOA via delegation
    function execute(address target, bytes calldata data, uint256 value) external {
        require(approvedProtocols[target], "Protocol not approved");
        require(approvedFunctions[target][bytes4(data)], "Function not approved");
        require(value <= maxTransactionSize, "Exceeds tx limit");
        require(_dailySpend + value <= dailySpendLimit, "Exceeds daily limit");

        (bool success,) = target.call{value: value}(data);
        require(success, "Execution failed");
    }
}
```

**Existing EIP-7702 implementations to use**:
- EIP-7702 is live on Ethereum mainnet since Pectra (May 2025)
- Delegate contracts can be written as standard Solidity — no special tooling
- The MPC nodes just need to produce a valid type-0x04 authorization signature

### Layer 3: Self-Hosted MPC (mpcium)

Use [mpcium](https://github.com/fystack/mpcium) as the MPC engine. It wraps Binance's `tss-lib` and provides:
- Full wallet infrastructure (not just a library)
- ECDSA (secp256k1) for EVM chains
- EdDSA (Ed25519) for Solana/Polkadot if needed later
- NATS-based node coordination
- Encrypted key share storage (AES-256 via Badger KV)
- HD wallet support via chain_code

**Node setup**: 3-of-5 threshold across independent operators. Each operator runs a mpcium node with their encrypted key share. Signing requires 3 nodes to cooperate.

```
MPC Node Distribution:
├── Node 1: Operated by asset manager
├── Node 2: Operated by fund administrator
├── Node 3: Operated by independent fiduciary
├── Node 4: Operated by technology partner
└── Node 5: Cold backup (HSM-stored key share)

Threshold: 3-of-5
- Asset manager alone cannot sign (needs 2 more)
- Any 3 parties can sign (fault tolerance)
- Full key never exists in one place
```

---

## Transaction Flow

### Deposit Flow
```
1. User calls vault.requestDeposit(assets, controller, owner)
   → Assets move to PendingSilo

2. ValuationManager calls vault.updateNewTotalAssets(nav)
   → NAV is proposed

3. MPC wallet (as safe) calls vault.settleDeposit(nav)
   → Requires 3-of-5 MPC nodes to sign
   → EIP-7702 policy verifies: caller is vault.settleDeposit (approved function)
   → Assets move from PendingSilo → MPC wallet
   → Shares minted to vault for users to claim

4. User calls vault.deposit(assets, receiver) to claim shares
```

### Capital Deployment Flow
```
1. Strategy bot proposes: "Supply 100k USDC to Aave"

2. MPC signing request created:
   - Target: Aave Pool (must be in approvedProtocols)
   - Function: supply() (must be in approvedFunctions)
   - Amount: 100k USDC (must be within spending limits)

3. 3-of-5 MPC nodes review and co-sign
   → Each node's software validates against policy rules
   → Threshold signature produced

4. Transaction broadcast to Ethereum
   → EIP-7702 policy contract validates on-chain
   → Aave supply() executes

5. ValuationManager updates NAV to reflect new position
```

### Redemption Flow
```
1. User calls vault.requestRedeem(shares, controller, owner)
   → Shares move to PendingSilo

2. MPC wallet withdraws from DeFi positions if needed
   → Same policy-enforced flow as capital deployment

3. MPC wallet (as safe) calls vault.settleRedeem(nav)
   → Assets move from MPC wallet → vault contract
   → Users can now claim

4. User calls vault.redeem(shares, receiver, controller) to claim assets
```

---

## What Already Exists vs. What Needs Building

### Already Exists (use as-is)
| Component | Source | Status |
|-----------|--------|--------|
| Lagoon ERC-7540 vault | `vault-contracts-lagoon/src/v0.5.0/` | Production, deployed |
| BeaconProxyFactory | `vault-contracts-lagoon/src/protocol-v1/` | Production, deployed |
| FeeRegistry | `vault-contracts-lagoon/src/protocol-v1/` | Production, deployed |
| mpcium MPC engine | `github.com/fystack/mpcium` | Active development |
| tss-lib (underlying crypto) | `github.com/bnb-chain/tss-lib` | Audited, production |
| EIP-7702 (Ethereum) | Pectra fork | Live on mainnet |
| InkFi vault UI | `inkfi-vault-ui/` | Working reference |

### Needs Building (integration glue)

| Component | Effort | Description |
|-----------|--------|-------------|
| **EIP-7702 Policy Contract** | Medium | Solidity contract for protocol/function whitelists, spending limits. Standard patterns, no novel crypto. |
| **MPC Signing Service** | Medium | Wrapper around mpcium that: receives signing requests, validates against policy, coordinates MPC ceremony, broadcasts transactions. |
| **Strategy Executor** | Light | Bot/service that proposes DeFi transactions (which protocol to deploy to, how much). Feeds signing requests to MPC service. |
| **NAV Oracle** | Light | Reads on-chain positions of the MPC wallet, computes total value, calls `updateNewTotalAssets()`. Similar to existing Monarq position tracking. |
| **Deployment Scripts** | Light | Foundry scripts to deploy Lagoon vault with MPC wallet as `safe`, and deploy the EIP-7702 policy contract. |
| **Admin Dashboard** | Light | Extend inkfi-vault-ui to show MPC wallet positions, policy status, signing history. |

---

## Project Structure

```
dmpc/
├── contracts/                    # EIP-7702 policy contract only
│   ├── src/
│   │   └── MPCVaultPolicy.sol    # Protocol whitelist, spending limits, timelocks
│   ├── script/
│   │   ├── DeployPolicy.s.sol    # Deploy policy contract
│   │   └── DeployVault.s.sol     # Deploy Lagoon vault with MPC safe
│   └── test/
│       └── MPCVaultPolicy.t.sol  # Policy enforcement tests
│
├── mpc-service/                  # MPC node coordination
│   ├── cmd/
│   │   └── dmpc-node/            # MPC node binary (wraps mpcium)
│   ├── internal/
│   │   ├── policy/               # Pre-signing policy validation
│   │   ├── signer/               # MPC ceremony orchestration
│   │   └── vault/                # Lagoon vault interaction (settle, NAV)
│   └── config/
│       └── node.yaml             # Node configuration
│
├── strategy/                     # Strategy execution bot
│   ├── executor.py               # Proposes DeFi transactions
│   └── nav_oracle.py             # Computes vault NAV from positions
│
├── ui/                           # Fork of inkfi-vault-ui
│   └── (Next.js app)
│
└── docs/
    ├── ARCHITECTURE.md           # This document
    └── DEPLOYMENT.md             # Step-by-step deployment guide
```

---

## Deployment Steps

### Phase 1: Testnet MVP

1. **Deploy mpcium nodes** (3-of-5) on separate VPSes
   - Generate key shares via distributed keygen
   - Record the MPC wallet address (EOA)

2. **Deploy EIP-7702 policy contract** on testnet
   - Configure approved protocols (e.g., Aave testnet, Compound testnet)
   - Configure approved functions and spending limits
   - Set governance multisig as policy admin

3. **Have MPC wallet sign EIP-7702 authorization**
   - Delegates the EOA to the policy contract
   - Requires 3-of-5 MPC signature

4. **Deploy Lagoon vault** via BeaconProxyFactory
   - Set `safe = MPC_WALLET_ADDRESS`
   - Configure fees, whitelist, valuation manager

5. **Deploy strategy executor + NAV oracle**
   - Point at MPC signing service for transaction proposals
   - Point at vault for NAV updates

6. **Test full flow**
   - Deposit → settle → deploy to Aave → accrue yield → update NAV → redeem

### Phase 2: Mainnet

7. **Audit the policy contract** (only new code, ~200 lines)
8. **Deploy MPC nodes across independent operators**
9. **Deploy to mainnet with conservative limits** (small whitelist, low spending limits)
10. **Progressively expand** approved protocols and limits

---

## Why This Is Better Than Per-Protocol Smart Contract Configs

For Kiln/Railnet, adding a new yield source currently means:
1. Write smart contract adapter
2. Audit adapter
3. Deploy adapter
4. Configure vault to use adapter
5. Monitor adapter

With DMPC, adding a new yield source means:
1. Add protocol address to whitelist in policy contract (time-locked governance tx)
2. Add approved function selectors
3. Done — the MPC wallet can now interact with it as a normal EOA

The vault accounting (deposits, shares, NAV, fees) is completely decoupled from the yield execution. The ERC-7540 vault doesn't know or care which protocols the MPC wallet uses — it only tracks total assets.

---

## Key Design Decisions

**Why mpcium over cb-mpc or raw tss-lib?**
- mpcium is a complete wallet infrastructure, not just a crypto library
- Includes NATS messaging, encrypted storage, node coordination
- cb-mpc (Coinbase) is C++ and lower-level — better for embedding in existing systems
- tss-lib is just the crypto primitives — would need to build all the infra around it

**Why EIP-7702 over a simple Gnosis Safe?**
- EIP-7702 makes the MPC wallet EOA behave like a smart account
- Policy enforcement happens on-chain, verifiable by anyone
- The MPC wallet is still an EOA (compatible with everything) but with smart contract rules
- A Safe with MPC signers would work too, but EIP-7702 is simpler (one address, not a proxy)

**Why Lagoon v0.5.0 specifically?**
- Async deposit/redeem (ERC-7540) is essential — MPC signing is inherently async
- The `safe` role maps perfectly to an MPC wallet
- Already handles fee management, whitelisting, NAV updates
- You already have it deployed and understand the code

**Why not use Lit Protocol or Ika instead?**
- Self-hosted MPC = no dependency on external network
- No token/staking requirements
- Full control over node operation and key material
- Can migrate to Lit/Ika later if decentralization is more important than sovereignty
