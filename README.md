# DMPC: Decentralized MPC Vault Infrastructure

## The Problem

Asset managers running on-chain vaults face a fundamental tension: they need the flexibility of an EOA (externally owned account) to interact with any DeFi protocol, but they need the security guarantees of smart contract custody. Today, this is typically solved with institutional MPC providers (Fireblocks, Fordefi, Copper) — but these introduce a critical custody risk.

**The account owner problem**: Institutional MPC providers operate workspace-based models where a single entity (the asset manager) retains elevated privileges — disaster recovery, policy modification, key share rotation. Even with 2-of-3 or 3-of-3 MPC schemes, the provider's hard recovery process reconstructs the full private key in a single location. The workspace owner controls this process. This means the asset manager, potentially with provider cooperation, can gain unilateral access to investor funds.

**The flexibility problem**: Smart-contract-based vaults (Yearn, Morpho, Kiln/Railnet) enforce security through per-protocol adapters. Adding a new yield source means writing an adapter, auditing it, deploying it, and configuring the vault to use it. This is slow, expensive, and limits the manager's strategy space to whatever adapters exist.

## What DMPC Does

DMPC composes three existing open-source components to create vault infrastructure that is:

1. **Provably non-custodial** — No single party (not the asset manager, not any MPC provider, not any infrastructure operator) can unilaterally access funds. The full private key never exists in one place.

2. **Smart-contract governed with guardian protection** — An on-chain policy contract enforces protocol whitelists, function-level permissions, spending limits, and Morpho-style guardian governance. The owner (asset manager) proposes policy changes, an independent guardian can veto, and a configurable timelock prevents any change from bypassing review. Every transaction the MPC wallet executes is validated on-chain, verifiable by anyone.

3. **Universally flexible** — The MPC wallet is a standard Ethereum EOA. It can interact with any smart contract on any EVM chain — Aave, Morpho, Compound, Lido, Pendle, Uniswap, or any protocol that exists today or will exist tomorrow. No adapters needed.

```
┌──────────────────────────────────────────────────────────┐
│              ERC-7540 VAULT (accounting layer)             │
│  Deposits -> Shares -> NAV -> Fees -> Redemptions          │
│  safe = MPC_WALLET_ADDRESS                                 │
└──────────────────────┬─────────────────────────────────────┘
                       │
┌──────────────────────▼─────────────────────────────────────┐
│           ON-CHAIN POLICY CONTRACT (~400 LOC)               │
│  ┌─────────────────┐ ┌──────────────┐ ┌──────────────────┐ │
│  │ Protocol        │ │ Spending     │ │ Guardian Model   │ │
│  │ Whitelist       │ │ Limits       │ │ Owner + Timelock │ │
│  └─────────────────┘ └──────────────┘ └──────────────────┘ │
└──────────────────────┬─────────────────────────────────────┘
                       │
┌──────────────────────▼─────────────────────────────────────┐
│              SELF-HOSTED MPC (threshold signing)            │
│  2-of-3 / 3-of-5 across independent operators              │
│  ECDSA (secp256k1) via tss-lib                              │
│  Key shares never leave their host                          │
└──────────────────────┬─────────────────────────────────────┘
                       │
┌──────────────────────▼─────────────────────────────────────┐
│                ANY DEFI PROTOCOL, ANY CHAIN                 │
│  Aave · Morpho · Compound · Lido · Pendle · BUIDL · ...    │
│  No adapters — the MPC wallet is a standard EOA             │
└────────────────────────────────────────────────────────────┘
```

## Why This Matters

### 1. Defensible Non-Custody

With DMPC, the non-custodial claim is cryptographically enforced, not contractually promised:

- **No single point of key reconstruction.** Unlike Fireblocks/Fordefi where hard recovery reconstructs the full key, DMPC's threshold signature scheme means the full key literally never exists. Each MPC node holds an encrypted key share. Signing requires cooperation of a threshold (e.g., 3-of-5) of independent operators.

- **No provider with elevated privileges.** There is no "workspace owner" with disaster recovery powers. There is no centralized entity that could be coerced, subpoenaed, or compromised to gain unilateral access.

- **On-chain policy enforcement.** The smart contract policy is not application-level software that could be bypassed — it's EVM-enforced logic. Even if all MPC nodes cooperated to sign a malicious transaction, the on-chain policy contract would reject it if it violates the whitelist, exceeds spending limits, or targets an unapproved protocol.

- **Verifiable by anyone.** The policy contract's state is public on-chain. Investors, auditors, and regulators can independently verify what the MPC wallet is allowed to do, what it has done, and what governance changes are pending.

### 2. Morpho-Style Guardian Governance

Inspired by Morpho's guardian model, DMPC separates policy management into three roles:

- **Owner** (asset manager): Proposes policy changes. Changes enter a timelock queue.
- **Guardian** (independent party / fund admin): Can veto any pending change during the timelock window. Cannot propose changes.
- **Anyone**: Can finalize a change after the timelock expires. Cannot propose or veto.

No policy change can bypass the timelock. All policy setters (`setProtocolApproval`, `setFunctionApproval`, `setTokenApproval`, `setLimits`, `transferOwnership`, `transferGuardian`, `setTimelockDuration`) can only be called by the contract itself through the `finalizeChange()` function after the timelock has expired and the guardian has not vetoed.

This means the smart contract is the real custodian. The key holders sign transactions, but the EVM enforces the rules. The guardian exists to protect investors.

### 3. Universal Strategy Flexibility

**Old way** (per-protocol adapters):
```
New yield source -> Write adapter -> Audit -> Deploy -> Configure -> Monitor
Timeline: 2-6 weeks per protocol
```

**DMPC way**:
```
New yield source -> Owner submits whitelist change -> Timelock -> Finalize
Timeline: One governance proposal + timelock
```

The MPC wallet is an EOA. It can call any function on any contract. The policy contract controls *which* contracts and *which* functions are permitted, but there is no protocol-specific code needed.

### 4. Meets Asset Managers Where They Are

Asset managers already use MPC wallets. DMPC doesn't ask managers to move their execution logic into smart contracts. It gives them a better MPC wallet:

- **Same operational model**: Sign transactions to interact with DeFi protocols.
- **Better security**: Self-hosted, threshold-distributed, with on-chain policy enforcement and guardian veto.
- **No vendor lock-in**: Open source, no subscription fees, no provider dependency.
- **No smart contract development**: The policy is configured once and governs what's permitted.

---

## Who Holds the Keys

The MPC "private key" does not exist as a single key anywhere. During distributed keygen, each node independently computes its key share through a multi-party protocol. No node ever sees another node's share or the complete key.

**But the smart contract governs the keys.** This is analogous to how Morpho works: the curator (asset manager) manages lending markets, but the smart contract enforces the rules and the guardian provides veto power. In DMPC, MPC key holders sign transactions, but the on-chain policy contract enforces what they can do, and an independent guardian can veto any policy change. The key holders are the hands; the smart contract is the brain.

**Production model**: 3-of-5 threshold across independent organizations:

```
Node 1: Asset manager          (1 encrypted key share)
Node 2: Fund administrator     (1 encrypted key share)
Node 3: Independent fiduciary  (1 encrypted key share)
Node 4: Technology partner     (1 encrypted key share)
Node 5: Cold backup (HSM)      (1 encrypted key share)

Any 3 must cooperate to sign. No single party or pair can act alone.
But even all 5 together cannot bypass the on-chain policy —
the smart contract is the final authority.
```

Key properties:
- **Smart contract authority**: The policy contract governs what the MPC wallet can do. Key holders sign, but the EVM enforces the rules.
- **Guardian veto power**: An independent guardian can block any policy change during the timelock window.
- **No reconstruction**: Unlike institutional MPC providers, there is no "hard recovery" process. The full key cannot be assembled.
- **No provider dependency**: No Fireblocks workspace, no subscription, no centralized entity with elevated privileges.

---

## How It Was Built

### Open-Source Components Used (not written by us)

| Component | Source | What It Does | License |
|-----------|--------|-------------|---------|
| **tss-lib** | [bnb-chain/tss-lib](https://github.com/bnb-chain/tss-lib) | Threshold ECDSA/EdDSA signatures (the core cryptography) | MIT |
| **mpcium** | [fystack/mpcium](https://github.com/fystack/mpcium) | MPC wallet infrastructure wrapping tss-lib: NATS transport, encrypted key storage, session management, peer authentication | MIT |
| **go-ethereum** | [ethereum/go-ethereum](https://github.com/ethereum/go-ethereum) | Ethereum client library (transaction construction, ABI encoding, RPC) | LGPL-3.0 |
| **NATS** | [nats-io/nats-server](https://github.com/nats-io/nats-server) | Message broker for MPC node communication | Apache-2.0 |
| **Consul** | [hashicorp/consul](https://github.com/hashicorp/consul) | Service discovery for MPC node coordination | MPL-2.0 |
| **Foundry** | [foundry-rs/foundry](https://github.com/foundry-rs/foundry) | Solidity development framework (compile, test, deploy) | MIT/Apache-2.0 |
| **Next.js** | [vercel/next.js](https://github.com/vercel/next.js) | React framework for the management UI | MIT |
| **wagmi/viem** | [wevm/wagmi](https://github.com/wevm/wagmi) | Ethereum hooks and client for the UI | MIT |
| **RainbowKit** | [rainbow-me/rainbowkit](https://github.com/rainbow-me/rainbowkit) | Wallet connection UI | MIT |

### Code Written For This Project (~3,500 lines)

| Component | Lines | Language | What It Does |
|-----------|-------|----------|-------------|
| **MPCVaultPolicy.sol** | ~400 | Solidity | On-chain policy: whitelists, limits, Morpho-style guardian governance (owner/guardian/timelock) |
| **MPCVaultPolicy.t.sol** | ~450 | Solidity | 31 tests covering guardian model, timelock, execution validation, and spending limits |
| **TestVault.sol** | 224 | Solidity | Minimal ERC-7540 vault for testing (replicates Lagoon's key interfaces) |
| **TestUSDC.sol** | 44 | Solidity | Minimal ERC20 with public mint for testing |
| **MockAavePool.sol** | 52 | Solidity | Mock Aave lending pool for testing DeFi deployment flow |
| **Deployment scripts** | 203 | Solidity | Foundry scripts to deploy and configure all contracts |
| **send-tx** | 280 | Go | Constructs EIP-1559 transactions, gets MPC threshold signatures via NATS, broadcasts to Ethereum |
| **create-wallet** | 83 | Go | Triggers distributed keygen across MPC nodes, derives Ethereum address from ECDSA public key |
| **sign-tx** | 119 | Go | Raw MPC signing of arbitrary hashes (used for testing) |
| **Management UI** | ~1,800 | TypeScript/React | Five-page Next.js app: investor portal, curator dashboard, policy admin, docs overview, protocol guide |

### What Was NOT Written

- No new cryptographic primitives (uses audited tss-lib)
- No new transport layer (uses NATS)
- No new key storage (uses mpcium's AES-256 encrypted BadgerDB)
- No new vault accounting (uses ERC-7540 standard)
- No per-protocol adapters (the MPC wallet is an EOA)

---

## Live Demo

**Management UI**: [https://dmpc.dv-coding.com](https://dmpc.dv-coding.com)

Five sections:
- **Vault** (`/`) — Investor-facing: connect wallet, deposit/redeem tUSDC, claim shares/assets, view vault stats
- **Curator** (`/curator`) — Operator-facing: MPC wallet balance monitoring, asset allocation, calldata generation for settlements and DeFi deployment
- **Policy** (`/policy`) — Governance: owner/guardian roles, submit/finalize/revoke changes, check approvals, query pending changes
- **Overview** (`/docs`) — Full documentation: architecture, value proposition, who holds the keys, how it was built
- **Protocol Guide** (`/docs/protocol`) — Operational guide for vault protocols: setup, flows, guardian governance, security

### Deployed Contracts (Base Sepolia)

| Contract | Address |
|----------|---------|
| MPCVaultPolicy | `0x0fd5754a2Ea7725B3Ba9cFCfA3Fd214443545335` |
| TestVault | `0x552e7b6aC27f8Ae84f51BA383B638289ff02187b` |
| TestUSDC | `0x28b45A4930a2C1510EAa7380950851AcB12c62D1` |
| MockAavePool | `0xd3cA2AB77032CE8885ed6b819c47Bb00A2C46b63` |
| MPC Wallet | `0x4bb727b5c7402c36f3e51640966550525d942156` |

### Verified Flows (all executed on-chain on Base Sepolia)

1. **Full deposit cycle**: User `requestDeposit` -> MPC `settleDeposit` -> User `claimShares`
2. **DeFi deployment**: MPC `approve` USDC -> MPC `supply` to Aave -> MPC `withdraw` from Aave
3. **Full redemption cycle**: User `requestRedeem` -> MPC withdraw from DeFi -> MPC `settleRedeem` -> User `claimAssets`
4. **Policy enforcement**: Guardian governance with submit/finalize/revoke flow; protocol, function, and token whitelists; spending limits enforced

---

## Security Properties

| Property | How It's Achieved |
|----------|-------------------|
| No single point of key compromise | Threshold MPC — key shares distributed across independent nodes |
| No provider with recovery powers | Self-hosted — no centralized MPC provider account |
| On-chain transaction validation | Policy contract enforces whitelists and limits at the EVM level |
| Guardian-protected governance | Owner proposes, guardian can veto, timelock enforces delay (Morpho-style) |
| No adapter attack surface | No per-protocol smart contract adapters to exploit |
| Investor fund isolation | Assets can only flow to approved protocols or back to the vault |

**Defense in depth**:
- Layer 1: Vault contract — Only the safe can settle deposits/redeems
- Layer 2: Policy contract — Only approved protocols/functions/tokens
- Layer 3: MPC threshold — Multiple independent parties must cooperate
- Layer 4: Guardian + timelock — Independent veto power over all policy changes

---

## Production Roadmap

| Phase | Status | Description |
|-------|--------|-------------|
| Phase 1: MPC cluster + signing | Done | 3 nodes running, wallet generated, signing and broadcast verified |
| Phase 2: Policy + vault + DeFi | Done | Contracts deployed on Base Sepolia, full deposit/deploy/redeem flow tested |
| Phase 3: Production | Next | Multi-operator nodes (3-of-5), EIP-7702 delegation, policy audit, mainnet deployment |

### Phase 3 Details

- **Distribute MPC nodes** across independent operators (separate VPSes, separate organizations)
- **Move to 3-of-5 threshold** (reshare ceremony supported by mpcium)
- **EIP-7702 delegation**: MPC wallet signs authorization delegating to policy contract on-chain
- **Policy audit**: ~400 lines of Solidity, standard audit engagement
- **Mainnet deployment** with conservative limits, progressive expansion
- **Integration with Lagoon production vault** (swap TestVault for real ERC-7540)
