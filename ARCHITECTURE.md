# DMPC Architecture: Smart-Contract-Governed MPC Vaults

## TL;DR

Replace the Gnosis Safe in a Lagoon ERC-7540 vault with a self-hosted MPC wallet (mpcium, 3-of-5 threshold). Use EIP-7702 to delegate the MPC EOA to an on-chain policy contract that enforces protocol whitelists, spending limits, and time-locks. The Lagoon vault handles all accounting. No new vault contracts needed — only a thin policy contract (~200 lines).

```
┌──────────────────────────────────────────────────────────┐
│              LAGOON ERC-7540 VAULT (existing)             │
│  Deposits → Shares → NAV → Fees → Redemptions            │
│  safe = MPC_WALLET_ADDRESS (instead of Gnosis Safe)       │
└──────────────────────┬───────────────────────────────────┘
                       │
┌──────────────────────▼───────────────────────────────────┐
│           EIP-7702 POLICY CONTRACT (new, ~200 LOC)        │
│  MPC EOA delegates to this contract on-chain              │
│  ┌─────────────────┐ ┌──────────────┐ ┌──────────────┐   │
│  │ Protocol        │ │ Spending     │ │ Time-locked  │   │
│  │ Whitelist       │ │ Limits       │ │ Governance   │   │
│  └─────────────────┘ └──────────────┘ └──────────────┘   │
└──────────────────────┬───────────────────────────────────┘
                       │
┌──────────────────────▼───────────────────────────────────┐
│              MPC SIGNING (mpcium, self-hosted)             │
│  3-of-5 threshold across independent operators            │
│  ECDSA (secp256k1) via tss-lib                            │
│  Key never exists in one place                            │
└──────────────────────┬───────────────────────────────────┘
                       │
┌──────────────────────▼───────────────────────────────────┐
│                ANY DEFI PROTOCOL                          │
│  Aave · Morpho · Compound · Lido · Pendle · BUIDL · ...  │
│  No per-protocol adapter needed — MPC wallet is an EOA    │
└──────────────────────────────────────────────────────────┘
```

## Adding a New Yield Source

**Old way** (Kiln/Railnet): Write adapter → Audit → Deploy → Configure → Monitor

**DMPC way**: Add address + function selectors to policy whitelist (governance tx with timelock) → Done

## Full Details

See [IMPLEMENTATION.md](./IMPLEMENTATION.md) for:
- Exact mapping to Lagoon v0.5.0 contract roles
- Transaction flows (deposit, deploy, redeem)
- MPC node setup (mpcium 3-of-5)
- EIP-7702 policy contract design
- Project structure
- Deployment steps
- Design decision rationale
