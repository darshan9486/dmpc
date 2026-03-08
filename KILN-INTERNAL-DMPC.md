# Decentralized MPC: The Only Yield Vehicle You Need to Integrate

**Internal Document | Kiln**
**March 2026**

---

## The Scalability Problem for On-Chain Vault Infrastructure

Every vault protocol that wants to operate non-custodially and across multiple yield sources faces the same compounding set of requirements:

1. **Non-custodial by design** — not by promise, not by contract, but cryptographically enforced. The vault operator cannot unilaterally access investor funds.

2. **Smart-contract-governed execution** — the vault's policy (where capital can go, what functions can be called, what limits apply) must be enforced on-chain, verifiable by anyone.

3. **Multi-chain, multi-protocol, multi-function** — asset managers need to deploy across chains (Ethereum, Base, Arbitrum, Solana), across protocols (Aave, Morpho, Lido, Pendle, Uniswap), and across functions (swap, lend, borrow, stake, LP). The strategy space is unbounded and growing.

4. **Seamless scalability** — when a new yield source emerges, the vault should be able to access it without engineering work.

No existing approach satisfies all four simultaneously. Here is why.

---

## Where Are On-Chain Managers Today?

Asset managers operating vaults on-chain are, with any degree of comfort, operating from **Fireblocks, Fordefi, and Copper**. These are the execution environments they know. Their operations teams, compliance workflows, and risk tooling are built around MPC wallet workspaces.

This is the reality we have to design for.

### The Custody Problem with Institutional MPC

Fireblocks and Fordefi operate workspace-based models. A single entity — the asset manager — retains elevated privileges: disaster recovery, policy modification, key share rotation. Even with threshold signing, the provider's hard recovery process reconstructs the full private key in a single location. The workspace owner controls this process.

**This fails the non-custodial test.** The asset manager, with provider cooperation, can gain unilateral access to investor funds. It is custodial in practice, non-custodial only in marketing.

### What Happens When We Try to Solve This On-Chain

To solve for truly non-custodial and decentralized, the instinct is to bring execution on-chain. But what does "on-chain execution" actually mean in practice?

- **Custom smart contract development** for every protocol integration (adapters, vaults, strategies)
- **Audits** on each new smart contract
- **Repeat for every new venue and every new chain**
- **Per-protocol maintenance** as upstream contracts upgrade

This is the path we are on today with adapter-based vault architectures. It works, but it does not scale. Every new yield source is an engineering project. Every new chain is a deployment. Every new function requires a new adapter, a new audit, a new integration.

### The Broader Ambitions That Compound the Problem

Beyond basic execution, there are further ambitions layered on top:

- **Synchronized NAVs** across all venues — hence STEAM, hence Railnet's state machine, hence the emerging standard for heterogeneous assets to coexist in a single accounting framework
- **Derivative instruments** around early redemption or exit for any asset or vault, powered by a state engine
- **Monetizing execution** at the infrastructure layer

These are real ambitions. The question is whether they require execution to happen at the smart contract layer, or whether they can be achieved with a different execution model.

---

## The Argument: Decentralized MPC Solves This

### 1. It Delivers Non-Custodial, Smart-Contract-Governed Execution

Decentralized MPC, combined with an on-chain policy contract, achieves the same security properties as a Morpho vault — but without per-protocol adapters.

The MPC wallet is governed by a policy contract that enforces:
- Protocol whitelists (which contracts can be called)
- Function-level permissions (which functions on those contracts)
- Token whitelists (which assets can move)
- Spending limits (per-transaction and daily)
- Morpho-style guardian governance (owner proposes, independent guardian vetoes, timelock enforces)

No transaction can bypass the on-chain policy. The smart contract is the authority. The key holders are the executors — they sign, but the EVM enforces the rules.

**This is functionally equivalent to what Morpho achieves with its curator/guardian model, but without requiring per-protocol smart contract integrations.**

### 2. It Is Uniquely Flexible

The MPC wallet is a standard Ethereum EOA. It can call any function on any contract on any EVM chain. Adding a new yield source is a governance transaction to whitelist the protocol address and function selectors — not an engineering project.

| | Adapter-Based Vault | Decentralized MPC Vault |
|---|---|---|
| New yield source | Write adapter, audit, deploy, configure | One governance tx (whitelist address + selectors) |
| New chain | Deploy adapters per chain | Deploy policy contract, same MPC wallet signs |
| New function (swap, stake, LP) | New adapter per function type | Whitelist the function selector |
| Timeline per integration | 2-6 weeks | One transaction + timelock |
| Audit requirement | Per adapter | Policy contract only (~400 LOC, audited once) |

### 3. It Meets the Asset Manager Where They Are

Here is the adoption question: can you envisage more vault adoption from asset managers if they can just click "deploy vault" from their existing MPC workspace?

Today, asking an asset manager to move to on-chain execution means asking them to abandon Fireblocks, learn a new paradigm, and trust a set of smart contracts they did not write and cannot easily verify. The adoption friction is enormous.

With decentralized MPC:
- The operational model is identical to what they already do (sign transactions to interact with DeFi)
- No Solidity expertise required
- Their existing strategies, tools, and workflows are unchanged
- The security is strictly better (on-chain policy enforcement + guardian veto)

**The vision**: an asset manager clicks "deploy vault" on their MPC workspace. The key shards generated are not stored or backed up by Fireblocks — they are distributed across independent operators and governed by our policy contracts. The manager's experience is unchanged. The custody model is transformed.

### 4. It Does Not Change the Accounting Layer

This is a critical point that must be separated cleanly: **the execution layer and the accounting layer are independent concerns.**

We are not managing state at the execution layer. We are tracking it. The execution layer moves capital between venues. The accounting layer tracks where that capital is, what it is worth, and who owns what share of it.

Executing via MPC instead of via smart contract adapters changes nothing about:

- **Deposits and redemptions** — still handled by the vault smart contract (ERC-7540)
- **Policy generation** — still on-chain, still verifiable, still timelocked with guardian protection
- **NAV synchronization** — NAVs come from external sources (on-chain positions, oracle feeds, off-chain data). Whether the capital arrived at those positions via a smart contract adapter or via an MPC-signed transaction is irrelevant to the NAV calculation. The accounting layer queries the same positions either way.

There is no genuine reason this setup cannot inherit all the properties of Railnet. NAVs are sourced from where the assets are, not from how they got there. We can still have lightweight integrations to wherever those NAVs come from — whether on-chain or off-chain sources.

### 5. It Does Not Restrict Secondary Markets or Derivatives

As an extension of the point about state: executing via MPC does not restrict our ability to create secondary markets around vault positions, tokenize redemption rights, or build derivative instruments.

The vault shares are still ERC-20 tokens. The redemption queue is still on-chain. The NAV is still published on-chain. Everything downstream of the accounting layer is unchanged. The execution layer is an implementation detail that is invisible to the financial instruments built on top.

### 6. Monetizing Execution

The concern: if we integrate natively with Fireblocks or Fordefi as the MPC layer, do we lose the ability to monetize execution?

The answer is nuanced:

- **Short-term**: integrating with existing MPC providers accelerates adoption. Asset managers can deploy vaults from their existing workspace. We capture value at the vault layer (management fees, performance fees) and at the accounting layer.

- **Medium-term**: as proven by this implementation, building a vault-specific decentralized MPC execution layer is not a multi-year engineering effort. Using open-source libraries (tss-lib, mpcium), we built a working MPC wallet governed by smart contracts in approximately 30 minutes. The cryptographic infrastructure exists. The hard part is not the MPC — it is the vault, the accounting, the NAV, the compliance, the distribution. We have those.

- **Long-term**: the more vault adoption we achieve, the more bargaining power we retain over execution layer providers. If Fireblocks charges too much, we can offer our own decentralized MPC infrastructure as an alternative — one that is vault-native, open-source at the cryptographic layer, and governed by our policy contracts. The switching cost is low because the MPC wallet address does not change (key resharing allows moving to new operators without changing the Ethereum address).

**The execution layer is a commodity. The vault infrastructure — accounting, NAV, compliance, distribution, policy — is the moat.**

---

## What We Should Remember

The goals are:

1. **Decentralized, non-custodial infrastructure** — cryptographically enforced, not contractually promised
2. **Execution across any and all yield sources on-chain** — without per-source engineering
3. **Seamless scalability** — as new sources of yield emerge, no additional development required
4. **Lower barrier to entry** — for new vault managers, for new yield sources, for new chains

Our Lagoon integration, if we are honest, fails the decentralized and non-custodial test. The MPC wallet is controlled by a workspace owner with recovery powers. However, what we have learned from the Lagoon infrastructure is that MPC does allow us to achieve the other goals — multi-chain, multi-protocol, multi-function execution without adapters.

MPC, if configured in a decentralized way — distributed key shares across independent operators, on-chain policy enforcement, guardian governance — achieves all four goals simultaneously. It makes the life of our users easier and lowers the barrier to entry for new vault managers.

The question is not whether to use MPC. We already do. The question is whether to use it properly.

---

## What We Built (Proof of Concept)

A working implementation of decentralized MPC vault infrastructure, deployed on Base Sepolia with all flows verified on-chain.

### Components

| Component | What It Does |
|-----------|-------------|
| **MPCVaultPolicy.sol** (~400 LOC) | On-chain policy contract with Morpho-style guardian governance. Protocol/function/token whitelists, spending limits, configurable timelock. |
| **Self-hosted MPC cluster** (3 nodes) | 2-of-3 threshold signing via tss-lib/mpcium. Key shares never leave their host. No provider with recovery powers. |
| **ERC-7540 vault** | Async deposit/redeem with share accounting. MPC wallet serves as the vault's `safe`. |
| **Management UI** | Investor portal, curator dashboard, policy admin with guardian model, full documentation. |

### Verified Flows (on-chain, Base Sepolia)

1. Full deposit cycle: investor deposits USDC, MPC settles, investor claims shares
2. DeFi deployment: MPC approves + supplies to Aave, MPC withdraws from Aave
3. Full redemption cycle: investor requests redeem, MPC returns capital, investor claims USDC
4. Guardian governance: owner proposes policy change, timelock enforces delay, guardian can veto

### Time to Build

The entire MPC signing infrastructure — from zero to a working wallet signing and broadcasting transactions governed by an on-chain policy contract — was built using open-source components (tss-lib, mpcium, go-ethereum) with approximately 3,500 lines of custom code.

### Where to Look

| Resource | Location |
|----------|----------|
| Live UI | [https://dmpc.dv-coding.com](https://dmpc.dv-coding.com) |
| Architecture & value proposition | [dmpc.dv-coding.com/docs](https://dmpc.dv-coding.com/docs) |
| Protocol guide (operational flows, guardian model) | [dmpc.dv-coding.com/docs/protocol](https://dmpc.dv-coding.com/docs/protocol) |
| Policy contract (on-chain, Base Sepolia) | `0x0fd5754a2Ea7725B3Ba9cFCfA3Fd214443545335` |
| Vault contract (on-chain, Base Sepolia) | `0x552e7b6aC27f8Ae84f51BA383B638289ff02187b` |
| Source code | `/home/deploy/dmpc/` |
| Full README | `/home/deploy/dmpc/README.md` |

---

*The execution layer is a solved problem. The question is whether we solve it with bespoke smart contracts for every venue, or with a universal execution layer that is already the industry standard — MPC — configured properly for the first time.*
