# DMPC: Plan

## What

Smart-contract-governed MPC wallets that function as vaults. Three existing open-source components, composed:

1. **Lagoon ERC-7540** — vault accounting (deposits, shares, NAV, fees)
2. **EIP-7702 policy contract** — on-chain transaction rules (whitelists, limits)
3. **mpcium** — self-hosted MPC signing (3 nodes, 2-of-3 threshold)

No new vault contracts. One thin policy contract (~200 LOC). The MPC wallet replaces the Gnosis Safe as the Lagoon vault's `safe` role.

## Why mpcium (not raw tss-lib or cb-mpc)

tss-lib is a bare cryptographic library — keygen, sign, reshare. Everything else (transport, peer auth, encrypted storage, session management) you build yourself. That's ~3,000-5,000 lines of Go and 3-4 weeks before you're at the same place mpcium already is.

mpcium is 14,000 lines of Go wrapping tss-lib with:
- NATS transport (684 lines) — broadcast + P2P messaging
- Ed25519 + ECDH message authentication/encryption (1,455 lines)
- AES-256 encrypted key storage via BadgerDB (984 lines)
- Session management with mutex protection on tss-lib's non-thread-safe internals
- Pre-param caching (keygen takes ~30s without it)

cb-mpc (Coinbase) is more powerful (Schnorr, PVE backup verification) but is C++17 with CGO bindings, requires custom OpenSSL builds, and kills Go debugging. Only justified if you need its unique protocols.

**Decision**: Use mpcium. It's MIT-licensed, the interfaces are clean enough to fork if needed, and the dependency risk is low. Spend engineering time on the policy layer (the differentiated part), not on rebuilding transport and storage.

## How (Option A: mpcium native, no Docker, no Apex)

Run mpcium as Go binaries with NATS + Consul as native services. Skip Fystack's closed-source Apex API and UI — use `mpcium-client-ts` to talk directly to NATS.

### Infrastructure per node
- **mpcium** — Go binary (`go build ./cmd/mpcium`)
- **NATS** — single binary, `apt install nats-server` or download
- **Consul** — single binary, `apt install consul` or download
- That's it. ~50MB total. No Docker, Postgres, Redis, or Mongo.

### Setup sequence
1. Install NATS + Consul on each node (or shared infra)
2. Build mpcium from source, generate node identity keys
3. Configure peers (static JSON file with node public keys)
4. Run `mpcium start -n nodeN --peers peers.json`
5. Trigger keygen via `mpcium-client-ts` → wallet address generated
6. That address becomes the Lagoon vault's `safe`

### What talks to what
```
Strategy bot / NAV oracle
        │
        ▼
mpcium-client-ts ──→ NATS ──→ mpcium node 0
                               mpcium node 1  ──→ threshold sign ──→ broadcast tx
                               mpcium node 2
```

## Phases

### Phase 1: Prove it works (days)
- 3 mpcium nodes on one VPS (dev mode, same NATS)
- Generate MPC wallet, sign a test transaction
- Deploy Lagoon vault on Sepolia with `safe = MPC address`
- Settle a deposit via MPC-signed tx

### Phase 2: Add policy enforcement (1-2 weeks)
- Write EIP-7702 policy contract (protocol whitelist, function selectors, spending limits, timelock)
- MPC wallet signs EIP-7702 authorization delegating to policy contract
- Test: MPC can call Aave `supply()` (whitelisted) but not `transferOwnership()` (blocked)
- Deploy to testnet with real DeFi protocols

### Phase 3: Production (2-4 weeks)
- Distribute nodes across independent operators (separate VPSes/orgs)
- Move to 3-of-5 threshold
- Audit the policy contract (~200 LOC)
- Deploy to mainnet with conservative limits
- Build admin UI for policy management (extend inkfi-vault-ui)

## Professionalization path

### MPC layer upgrades (when needed)
| Upgrade | When | Effort |
|---------|------|--------|
| Move to 5-of-7 threshold | When more operators join | Config change, reshare ceremony |
| HSM-backed key shares | For institutional grade | mpcium supports AWS KMS already |
| Replace mpcium with raw tss-lib | If mpcium goes unmaintained | 3-4 weeks, clean interfaces make this contained |
| Replace with cb-mpc | If need Schnorr/PVE | 4-6 weeks, C++ build complexity |
| Replace with Lit Protocol / Ika | If want decentralized network instead of self-hosted | Swap signing layer only, vault + policy unchanged |

### Policy layer upgrades
| Upgrade | When | Effort |
|---------|------|--------|
| Multi-party approval for policy changes | From day 1 | Timelock + multisig governance on policy contract |
| Per-protocol position limits | When managing multiple strategies | Add to policy contract (~50 LOC) |
| Automated strategy rebalancing | When strategies are proven | Strategy bot triggers MPC signing |
| Formal verification of policy contract | Before large AUM | Standard formal verification engagement |

### Vault layer upgrades
| Upgrade | When | Effort |
|---------|------|--------|
| Lagoon v0.5.0 → future versions | When Lagoon upgrades | Beacon proxy upgrade |
| Swap to Kiln OmniVault / Railnet | When Railnet launches | Swap accounting layer, MPC + policy unchanged |
| Multi-chain vaults | When needed | mpcium supports EdDSA (Solana), same MPC wallet signs on multiple chains |

### The key architectural property
Each layer is independently replaceable:
- Swap the MPC engine → vault and policy contract don't change
- Swap the policy contract → vault and MPC engine don't change
- Swap the vault (Lagoon → Railnet) → MPC and policy don't change

This is why we compose existing pieces rather than building a monolith.

## What we're NOT building
- No new vault smart contracts (use Lagoon)
- No new MPC cryptography (use tss-lib via mpcium)
- No centralized key custody (threshold across independent parties)
- No per-protocol adapters (MPC wallet is an EOA, interacts with anything)
- No token or staking requirement (self-hosted infrastructure)
