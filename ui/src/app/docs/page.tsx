import Link from 'next/link';

export default function DocsOverview() {
  return (
    <div className="max-w-4xl mx-auto space-y-10">
      {/* Hero */}
      <div className="space-y-4 border-b border-zinc-800 pb-10">
        <h1 className="text-4xl font-bold tracking-tight">DMPC: Decentralized MPC Vault Infrastructure</h1>
        <p className="text-lg text-zinc-400 leading-relaxed max-w-3xl">
          Open-source, non-custodial vault infrastructure powered by threshold MPC signing
          and on-chain policy enforcement. No single party can access funds. Any yield source,
          any chain, any strategy.
        </p>
      </div>

      {/* The Problem */}
      <Section title="The Problem">
        <p>
          Asset managers running on-chain vaults face a fundamental tension: they need the flexibility of an
          EOA (externally owned account) to interact with any DeFi protocol, but they need the security
          guarantees of smart contract custody.
        </p>
        <p>
          Today, this is typically solved with institutional MPC providers (Fireblocks, Fordefi, Copper) &mdash;
          but these introduce a critical custody risk.
        </p>
        <Callout title="The Account Owner Problem">
          Institutional MPC providers operate workspace-based models where a single entity (the asset manager)
          retains elevated privileges &mdash; disaster recovery, policy modification, key share rotation. Even
          with 2-of-3 or 3-of-3 MPC schemes, the provider&apos;s hard recovery process reconstructs the full private
          key in a single location. The workspace owner controls this process. This means the asset manager,
          potentially with provider cooperation, can gain unilateral access to investor funds.
        </Callout>
        <Callout title="The Flexibility Problem">
          Smart-contract-based vaults (Yearn, Morpho, Kiln/Railnet) enforce security through per-protocol
          adapters. Adding a new yield source means writing an adapter, auditing it, deploying it, and
          configuring the vault. This is slow, expensive, and limits the manager&apos;s strategy space
          to whatever adapters exist.
        </Callout>
      </Section>

      {/* What DMPC Does */}
      <Section title="What DMPC Does">
        <p>
          DMPC composes three existing open-source components to create vault infrastructure that solves
          both problems simultaneously:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 my-6">
          <PropCard
            number="1"
            title="Provably Non-Custodial"
            items={[
              'No single point of key reconstruction',
              'No provider with elevated privileges',
              'On-chain policy enforcement (EVM-level, not application-level)',
              'Verifiable by anyone on-chain',
            ]}
          />
          <PropCard
            number="2"
            title="Universally Flexible"
            items={[
              'MPC wallet is a standard EOA',
              'Interacts with any smart contract on any EVM chain',
              'No per-protocol adapters needed',
              'Add a new yield source with one governance tx',
            ]}
          />
          <PropCard
            number="3"
            title="Meets Managers Where They Are"
            items={[
              'Same operational model as existing MPC wallets',
              'No Solidity expertise required',
              'No vendor lock-in or subscription fees',
              'Existing strategies and workflows unchanged',
            ]}
          />
        </div>
      </Section>

      {/* Architecture */}
      <Section title="Architecture">
        <pre className="bg-zinc-900 border border-zinc-800 rounded-lg p-6 text-sm text-zinc-300 overflow-x-auto font-mono leading-relaxed">{`
  ERC-7540 VAULT (accounting layer)
  Deposits -> Shares -> NAV -> Fees -> Redemptions
  safe = MPC_WALLET_ADDRESS
          |
          v
  ON-CHAIN POLICY CONTRACT (~300 LOC)
  +------------------+ +---------------+ +------------------+
  | Protocol         | | Spending      | | Guardian Model   |
  | Whitelist        | | Limits        | | Owner + Timelock |
  +------------------+ +---------------+ +------------------+
          |
          v
  SELF-HOSTED MPC (threshold signing)
  2-of-3 / 3-of-5 across independent operators
  ECDSA (secp256k1) via tss-lib
  Key shares never leave their host
          |
          v
  ANY DEFI PROTOCOL, ANY CHAIN
  Aave - Morpho - Compound - Lido - Pendle - BUIDL - ...
  No adapters needed. The MPC wallet is a standard EOA.
        `.trim()}</pre>
      </Section>

      {/* Adding a Yield Source */}
      <Section title="Adding a New Yield Source">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="rounded-lg border border-red-900/50 bg-red-950/20 p-5 space-y-3">
            <h4 className="font-semibold text-red-400 text-sm">Old Way (per-protocol adapters)</h4>
            <ol className="text-sm text-zinc-400 space-y-1 list-decimal list-inside">
              <li>Write smart contract adapter</li>
              <li>Audit adapter</li>
              <li>Deploy adapter</li>
              <li>Configure vault to use adapter</li>
              <li>Monitor adapter</li>
            </ol>
            <p className="text-xs text-zinc-500">Timeline: 2-6 weeks per protocol</p>
          </div>
          <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/20 p-5 space-y-3">
            <h4 className="font-semibold text-emerald-400 text-sm">DMPC Way</h4>
            <ol className="text-sm text-zinc-400 space-y-1 list-decimal list-inside">
              <li>Add protocol address to whitelist (governance tx)</li>
              <li>Add approved function selectors</li>
              <li>Done</li>
            </ol>
            <p className="text-xs text-zinc-500">Timeline: Owner submits + timelock + finalize</p>
          </div>
        </div>
      </Section>

      {/* Who Holds the Keys */}
      <Section title="Who Holds the Keys">
        <p>
          The MPC &quot;private key&quot; does not exist as a single key anywhere. During distributed keygen,
          each node independently computes its key share through a multi-party protocol. No node ever
          sees another node&apos;s share or the complete key.
        </p>

        <Callout title="The Smart Contract Governs the Keys">
          Even though key shares are held by independent operators, the MPC wallet&apos;s behavior is
          governed by an on-chain policy contract. This is analogous to how <strong>Morpho</strong> works:
          the curator (asset manager) proposes actions, but the smart contract enforces the rules, and an
          independent guardian can veto any policy change. The key holders can only sign transactions that
          the policy contract will accept &mdash; attempting anything else reverts on-chain.
        </Callout>

        <div className="rounded-lg border border-blue-900/50 bg-blue-950/20 p-5 my-4 space-y-3">
          <h4 className="font-semibold text-sm text-blue-400">Morpho-Style Guardian Model</h4>
          <div className="text-sm text-zinc-300 space-y-2">
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs flex items-center justify-center font-bold flex-shrink-0 mt-0.5">1</span>
              <div><span className="text-zinc-200 font-medium">Owner</span> (asset manager) proposes policy changes &mdash; these enter a timelock queue</div>
            </div>
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-amber-600 text-white text-xs flex items-center justify-center font-bold flex-shrink-0 mt-0.5">2</span>
              <div><span className="text-zinc-200 font-medium">Guardian</span> (independent party / fund admin) can veto any change during the timelock window</div>
            </div>
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs flex items-center justify-center font-bold flex-shrink-0 mt-0.5">3</span>
              <div><span className="text-zinc-200 font-medium">Anyone</span> can finalize the change after the timelock expires (no one can bypass the delay)</div>
            </div>
          </div>
          <p className="text-xs text-zinc-500 pt-2">
            Just like Morpho&apos;s guardian model: the manager operates, the contract enforces, the guardian protects.
            No single party can unilaterally change what the MPC wallet is allowed to do.
          </p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 my-4 space-y-3">
          <h4 className="font-semibold text-sm">Production Model: 3-of-5 Threshold</h4>
          <div className="font-mono text-sm text-zinc-300 space-y-1">
            <div className="flex justify-between border-b border-zinc-800 pb-1">
              <span>Node 1: Asset manager</span>
              <span className="text-zinc-500">1 encrypted key share</span>
            </div>
            <div className="flex justify-between border-b border-zinc-800 pb-1">
              <span>Node 2: Fund administrator</span>
              <span className="text-zinc-500">1 encrypted key share</span>
            </div>
            <div className="flex justify-between border-b border-zinc-800 pb-1">
              <span>Node 3: Independent fiduciary</span>
              <span className="text-zinc-500">1 encrypted key share</span>
            </div>
            <div className="flex justify-between border-b border-zinc-800 pb-1">
              <span>Node 4: Technology partner</span>
              <span className="text-zinc-500">1 encrypted key share</span>
            </div>
            <div className="flex justify-between">
              <span>Node 5: Cold backup (HSM)</span>
              <span className="text-zinc-500">1 encrypted key share</span>
            </div>
          </div>
          <p className="text-xs text-zinc-500 pt-2">
            Any 3 must cooperate to sign. No single party or pair can act alone.
            But even all 5 together cannot bypass the on-chain policy &mdash; the smart contract is the final authority.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <KeyProp title="Smart Contract Authority" text="The policy contract governs what the MPC wallet can do. Key holders sign transactions, but the EVM enforces the rules. Like Morpho, the contract is the real custodian." />
          <KeyProp title="No Reconstruction" text="Unlike Fireblocks hard recovery, there is no process to reconstruct the full key. The key literally cannot be assembled." />
          <KeyProp title="Guardian Veto Power" text="An independent guardian can block any policy change during the timelock window. No change goes live without the guardian's implicit approval (non-veto)." />
          <KeyProp title="No Provider Dependency" text="No Fireblocks workspace, no subscription, no centralized entity with elevated privileges. Self-hosted, open-source infrastructure." />
        </div>
      </Section>

      {/* How It Was Built */}
      <Section title="How It Was Built">
        <h4 className="font-semibold text-sm mb-3">Open-Source Components (not written by us)</h4>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border border-zinc-800 rounded-lg overflow-hidden">
            <thead className="bg-zinc-900">
              <tr>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Component</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Source</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              <OSSRow name="tss-lib" source="bnb-chain/tss-lib" purpose="Threshold ECDSA/EdDSA signatures (core cryptography)" />
              <OSSRow name="mpcium" source="fystack/mpcium" purpose="MPC wallet infra: NATS transport, encrypted storage, session mgmt" />
              <OSSRow name="go-ethereum" source="ethereum/go-ethereum" purpose="Ethereum client library (tx construction, ABI, RPC)" />
              <OSSRow name="NATS" source="nats-io/nats-server" purpose="Message broker for MPC node communication" />
              <OSSRow name="Consul" source="hashicorp/consul" purpose="Service discovery for MPC node coordination" />
              <OSSRow name="Foundry" source="foundry-rs/foundry" purpose="Solidity development framework" />
            </tbody>
          </table>
        </div>

        <h4 className="font-semibold text-sm mt-6 mb-3">Custom Code (~3,000 lines)</h4>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border border-zinc-800 rounded-lg overflow-hidden">
            <thead className="bg-zinc-900">
              <tr>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Component</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Lines</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Language</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              <CustomRow name="MPCVaultPolicy.sol" lines="400" lang="Solidity" purpose="On-chain policy: whitelists, limits, Morpho-style guardian governance" />
              <CustomRow name="MPCVaultPolicy.t.sol" lines="450" lang="Solidity" purpose="31 tests covering guardian model, timelock, execution, and limits" />
              <CustomRow name="TestVault.sol" lines="224" lang="Solidity" purpose="Minimal ERC-7540 vault for testing" />
              <CustomRow name="send-tx" lines="280" lang="Go" purpose="MPC sign + broadcast ETH transactions" />
              <CustomRow name="create-wallet" lines="83" lang="Go" purpose="Distributed keygen across MPC nodes" />
              <CustomRow name="Management UI" lines="~1,800" lang="TypeScript" purpose="Investor portal, curator dashboard, policy admin, docs" />
            </tbody>
          </table>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 mt-4">
          <h4 className="font-semibold text-sm mb-2">What Was NOT Written</h4>
          <ul className="text-sm text-zinc-400 space-y-1">
            <li>&bull; No new cryptographic primitives (uses audited tss-lib)</li>
            <li>&bull; No new transport layer (uses NATS)</li>
            <li>&bull; No new key storage (uses mpcium&apos;s AES-256 encrypted BadgerDB)</li>
            <li>&bull; No new vault accounting (uses ERC-7540 standard)</li>
            <li>&bull; No per-protocol adapters (the MPC wallet is an EOA)</li>
          </ul>
        </div>
      </Section>

      {/* Security */}
      <Section title="Security Properties">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border border-zinc-800 rounded-lg overflow-hidden">
            <thead className="bg-zinc-900">
              <tr>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Property</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">How It&apos;s Achieved</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              <SecurityRow prop="No single point of key compromise" how="Threshold MPC: key shares distributed across independent nodes" />
              <SecurityRow prop="No provider with recovery powers" how="Self-hosted: no centralized MPC provider account" />
              <SecurityRow prop="On-chain transaction validation" how="Policy contract enforces whitelists and limits at the EVM level" />
              <SecurityRow prop="Guardian-protected governance" how="Owner proposes, guardian can veto, timelock enforces delay (Morpho-style)" />
              <SecurityRow prop="No adapter attack surface" how="No per-protocol smart contract adapters to exploit" />
              <SecurityRow prop="Investor fund isolation" how="Assets can only flow to approved protocols or back to the vault" />
            </tbody>
          </table>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 mt-4 space-y-2">
          <h4 className="font-semibold text-sm">Defense in Depth</h4>
          <div className="font-mono text-xs text-zinc-400 space-y-1">
            <p><span className="text-zinc-300">Layer 1:</span> Vault contract &mdash; Only the safe can settle deposits/redeems</p>
            <p><span className="text-zinc-300">Layer 2:</span> Policy contract &mdash; Only approved protocols/functions/tokens</p>
            <p><span className="text-zinc-300">Layer 3:</span> MPC threshold &mdash; Multiple independent parties must cooperate</p>
            <p><span className="text-zinc-300">Layer 4:</span> Guardian + timelock &mdash; Independent veto power over all policy changes</p>
          </div>
        </div>
      </Section>

      {/* Deployed */}
      <Section title="Live Demo">
        <p>
          All contracts deployed on Base Sepolia with verified flows: full deposit cycle,
          DeFi deployment (Aave supply/withdraw), and full redemption cycle.
        </p>
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-sm border border-zinc-800 rounded-lg overflow-hidden">
            <thead className="bg-zinc-900">
              <tr>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Contract</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800 font-mono text-xs">
              <AddressRow label="MPCVaultPolicy" addr="0x0fd5754a2Ea7725B3Ba9cFCfA3Fd214443545335" />
              <AddressRow label="TestVault" addr="0x552e7b6aC27f8Ae84f51BA383B638289ff02187b" />
              <AddressRow label="TestUSDC" addr="0x28b45A4930a2C1510EAa7380950851AcB12c62D1" />
              <AddressRow label="MockAavePool" addr="0xd3cA2AB77032CE8885ed6b819c47Bb00A2C46b63" />
              <AddressRow label="MPC Wallet" addr="0x4bb727b5c7402c36f3e51640966550525d942156" />
            </tbody>
          </table>
        </div>
        <div className="flex gap-3 mt-4">
          <Link href="/" className="text-sm text-blue-400 hover:text-blue-300 underline underline-offset-4">
            Try the vault
          </Link>
          <span className="text-zinc-700">|</span>
          <Link href="/policy" className="text-sm text-blue-400 hover:text-blue-300 underline underline-offset-4">
            Inspect the policy
          </Link>
          <span className="text-zinc-700">|</span>
          <Link href="/docs/protocol" className="text-sm text-blue-400 hover:text-blue-300 underline underline-offset-4">
            Protocol guide
          </Link>
        </div>
      </Section>

      {/* Roadmap */}
      <Section title="Production Roadmap">
        <div className="space-y-3">
          <PhaseRow phase="Phase 1" status="Done" title="MPC cluster + signing" description="3 nodes running, wallet generated, signing and broadcast verified on-chain" />
          <PhaseRow phase="Phase 2" status="Done" title="Policy + vault + DeFi" description="Contracts deployed on Base Sepolia, full deposit/deploy/redeem flow tested" />
          <PhaseRow phase="Phase 3" status="Next" title="Production" description="Multi-operator nodes (3-of-5), EIP-7702 delegation, policy audit, mainnet deployment" />
        </div>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
      <div className="text-zinc-300 text-sm leading-relaxed space-y-3">{children}</div>
    </section>
  );
}

function Callout({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-amber-900/50 bg-amber-950/20 p-4 space-y-2">
      <h4 className="font-semibold text-amber-400 text-sm">{title}</h4>
      <p className="text-sm text-zinc-400">{children}</p>
    </div>
  );
}

function PropCard({ number, title, items }: { number: string; title: string; items: string[] }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 space-y-3">
      <div className="flex items-center gap-2">
        <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs flex items-center justify-center font-bold">{number}</span>
        <h3 className="font-semibold text-sm">{title}</h3>
      </div>
      <ul className="text-xs text-zinc-400 space-y-1">
        {items.map((item, i) => <li key={i}>&bull; {item}</li>)}
      </ul>
    </div>
  );
}

function KeyProp({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 space-y-1">
      <h4 className="font-semibold text-sm">{title}</h4>
      <p className="text-xs text-zinc-400">{text}</p>
    </div>
  );
}

function OSSRow({ name, source, purpose }: { name: string; source: string; purpose: string }) {
  return (
    <tr>
      <td className="px-4 py-2 font-mono text-blue-400">{name}</td>
      <td className="px-4 py-2 text-zinc-500">{source}</td>
      <td className="px-4 py-2 text-zinc-300">{purpose}</td>
    </tr>
  );
}

function CustomRow({ name, lines, lang, purpose }: { name: string; lines: string; lang: string; purpose: string }) {
  return (
    <tr>
      <td className="px-4 py-2 font-mono text-zinc-300">{name}</td>
      <td className="px-4 py-2 text-zinc-500">{lines}</td>
      <td className="px-4 py-2 text-zinc-500">{lang}</td>
      <td className="px-4 py-2 text-zinc-300">{purpose}</td>
    </tr>
  );
}

function SecurityRow({ prop, how }: { prop: string; how: string }) {
  return (
    <tr>
      <td className="px-4 py-2 text-zinc-300 font-medium">{prop}</td>
      <td className="px-4 py-2 text-zinc-400">{how}</td>
    </tr>
  );
}

function AddressRow({ label, addr }: { label: string; addr: string }) {
  return (
    <tr>
      <td className="px-4 py-2 text-zinc-300">{label}</td>
      <td className="px-4 py-2 text-zinc-400">{addr}</td>
    </tr>
  );
}

function PhaseRow({ phase, status, title, description }: { phase: string; status: string; title: string; description: string }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-900 p-4">
      <span className={`text-xs font-medium px-2 py-0.5 rounded mt-0.5 ${
        status === 'Done' ? 'bg-emerald-900 text-emerald-400' : 'bg-blue-900 text-blue-400'
      }`}>{status}</span>
      <div>
        <p className="font-semibold text-sm">{phase}: {title}</p>
        <p className="text-xs text-zinc-400 mt-0.5">{description}</p>
      </div>
    </div>
  );
}
