import Link from 'next/link';

export default function ProtocolGuide() {
  return (
    <div className="max-w-4xl mx-auto space-y-10">
      {/* Header */}
      <div className="space-y-4 border-b border-zinc-800 pb-10">
        <Link href="/docs" className="text-sm text-blue-400 hover:text-blue-300">&larr; Back to Overview</Link>
        <h1 className="text-4xl font-bold tracking-tight">Protocol Guide</h1>
        <p className="text-lg text-zinc-400 leading-relaxed max-w-3xl">
          How to integrate DMPC as the custody and execution layer for an ERC-7540 vault.
          Step-by-step setup, operational flows, policy management, and security model.
        </p>
      </div>

      {/* Overview */}
      <Section title="Overview">
        <p>
          DMPC provides the custody and execution layer for ERC-7540 vaults. If you run a vault protocol
          (Lagoon, Kiln, Morpho, or any ERC-7540 vault), DMPC replaces the Gnosis Safe or institutional
          MPC provider that currently serves as the vault&apos;s <code>safe</code> role.
        </p>
        <p>
          The vault protocol handles accounting (deposits, shares, NAV, fees, redemptions). DMPC handles
          everything else: holding investor capital, deploying it into yield strategies, and returning it
          for redemptions &mdash; all governed by an on-chain policy contract.
        </p>
      </Section>

      {/* Setup */}
      <Section title="Setup: From Zero to Running Vault">
        <Step number={1} title="Deploy the MPC Cluster">
          <p>Set up MPC nodes across independent operators. Each operator runs a single mpcium binary.</p>
          <CodeBlock>{`Operator 1 (asset manager)    -> mpcium node + NATS
Operator 2 (fund admin)       -> mpcium node + NATS
Operator 3 (independent)      -> mpcium node + NATS`}</CodeBlock>
          <p>Trigger distributed keygen &mdash; all nodes cooperate to generate key shares without the full key ever existing:</p>
          <CodeBlock>{`./create-wallet <wallet-id>
# Output: ECDSA public key -> derive Ethereum address
# This address becomes the vault's "safe"`}</CodeBlock>
        </Step>

        <Step number={2} title="Deploy the Policy Contract">
          <p>Deploy MPCVaultPolicy with Morpho-style guardian governance. Initial policy is set at deployment:</p>
          <CodeBlock lang="solidity">{`policy.initialize(InitParams({
    owner: ASSET_MANAGER,    // Proposes policy changes
    guardian: FUND_ADMIN,    // Can veto any proposed change
    vaultAddress: VAULT,     // The vault this MPC wallet serves
    maxTxValue: 10 ether,    // Maximum ETH value per transaction
    dailyLimit: 100 ether,   // Maximum daily ETH spend
    timelockDuration: 48 hours,  // Delay before changes take effect
    protocols: [AAVE_POOL],  // Initial approved protocols
    protocolSelectors: [[supply.selector, withdraw.selector]],
    tokens: [USDC]           // Initial approved tokens
}));`}</CodeBlock>
        </Step>

        <Step number={3} title="Understand the Guardian Model">
          <p>All policy changes after initialization follow a Morpho-style governance flow:</p>
          <CodeBlock lang="solidity">{`// 1. Owner proposes a change (enters timelock queue)
policy.submitChange(changeId, encodedSetterCall);

// 2. Guardian can veto during the timelock window
policy.revokeChange(changeId);  // Guardian or owner

// 3. After timelock expires, anyone can finalize
policy.finalizeChange(changeId);

// No policy change can bypass this flow.
// The guardian protects investors from malicious changes.`}</CodeBlock>
        </Step>

        <Step number={4} title="Deploy the Vault">
          <p>Deploy your ERC-7540 vault with <code>safe = MPC_WALLET_ADDRESS</code>:</p>
          <CodeBlock lang="solidity">{`InitStruct({
    underlying: USDC,
    safe: MPC_WALLET_ADDRESS,  // <-- the MPC-controlled EOA
    admin: GOVERNANCE_MULTISIG,
    valuationManager: NAV_ORACLE,
    // ... other params
});`}</CodeBlock>
        </Step>

        <Step number={5} title="Start Operating">
          <p>
            The vault is now live. Investors deposit, the MPC wallet manages capital,
            and the policy contract enforces rules.
          </p>
        </Step>
      </Section>

      {/* Operational Flows */}
      <Section title="Operational Flows">
        <Flow title="Deposit Processing">
          <FlowStep number={1} action="Investor calls vault.requestDeposit(amount)" detail="USDC transfers from investor to vault contract. Deposit recorded as pending." />
          <FlowStep number={2} action="Curator triggers MPC signing for vault.settleDeposit(newTotalAssets)" detail="2-of-3 MPC nodes cooperate to sign. USDC moves from vault to MPC wallet. Shares minted." />
          <FlowStep number={3} action="Investor calls vault.claimShares()" detail="Shares move to investor's wallet." />
          <CodeBlock>{`# CLI command (until automated):
CALLDATA=$(cast calldata "settleDeposit(uint256)" <new-total-assets>)
./send-tx <wallet-id> <vault-address> $CALLDATA`}</CodeBlock>
        </Flow>

        <Flow title="Capital Deployment (Yield Strategy)">
          <FlowStep number={1} action="Curator decides to deploy capital" detail="e.g., supply USDC to Aave for yield" />
          <FlowStep number={2} action="Approve USDC spending" detail="" />
          <FlowStep number={3} action="Supply to protocol" detail="Policy contract validates: approved protocol? approved function? within limits?" />
          <FlowStep number={4} action="NAV oracle updates vault.totalAssets" detail="Reflects new position value" />
          <CodeBlock>{`# Step 1: Approve USDC spending
./send-tx <wallet-id> <usdc-address> \\
  $(cast calldata "approve(address,uint256)" <aave-pool> <amount>)

# Step 2: Supply to Aave
./send-tx <wallet-id> <aave-pool> \\
  $(cast calldata "supply(address,uint256)" <usdc-address> <amount>)`}</CodeBlock>
        </Flow>

        <Flow title="Redemption Processing">
          <FlowStep number={1} action="Investor calls vault.requestRedeem(shares)" detail="Shares locked as pending redemption." />
          <FlowStep number={2} action="Curator withdraws from DeFi if needed" detail="Free up capital for redemption." />
          <FlowStep number={3} action="Curator approves vault to pull USDC" detail="MPC wallet approves vault contract." />
          <FlowStep number={4} action="Curator triggers vault.settleRedeem(newTotalAssets)" detail="USDC moves from MPC wallet back to vault." />
          <FlowStep number={5} action="Investor calls vault.claimAssets()" detail="USDC received." />
        </Flow>
      </Section>

      {/* Policy Management */}
      <Section title="Policy Management (Morpho-Style Guardian Model)">
        <p>
          All policy changes follow the same governance flow, inspired by Morpho&apos;s guardian model.
          No policy setter can be called directly &mdash; they all go through the timelock.
        </p>

        <div className="rounded-lg border border-blue-900/50 bg-blue-950/20 p-5 my-4 space-y-3">
          <h4 className="font-semibold text-sm text-blue-400">Roles</h4>
          <div className="text-sm text-zinc-300 space-y-1">
            <p><span className="font-medium text-zinc-200">Owner</span> &mdash; Proposes changes (typically the asset manager). Set at initialization.</p>
            <p><span className="font-medium text-zinc-200">Guardian</span> &mdash; Can veto any pending change (typically fund admin or independent fiduciary). Cannot propose changes.</p>
            <p><span className="font-medium text-zinc-200">Anyone</span> &mdash; Can finalize a change after its timelock expires. Cannot propose or veto.</p>
          </div>
        </div>

        <h3 className="text-lg font-semibold">The Governance Flow</h3>
        <CodeBlock lang="solidity">{`// 1. Owner proposes a change (enters timelock queue)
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
policy.finalizeChange(changeId);`}</CodeBlock>

        <h3 className="text-lg font-semibold mt-6">Available Policy Setters (all timelocked)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border border-zinc-800 rounded-lg overflow-hidden">
            <thead className="bg-zinc-900">
              <tr>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Action</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Setter Function</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800 font-mono text-xs">
              <tr><td className="px-4 py-2 text-zinc-300">Approve/revoke protocol</td><td className="px-4 py-2 text-zinc-400">setProtocolApproval(address, bool)</td></tr>
              <tr><td className="px-4 py-2 text-zinc-300">Approve/revoke function</td><td className="px-4 py-2 text-zinc-400">setFunctionApproval(address, bytes4, bool)</td></tr>
              <tr><td className="px-4 py-2 text-zinc-300">Approve/revoke token</td><td className="px-4 py-2 text-zinc-400">setTokenApproval(address, bool)</td></tr>
              <tr><td className="px-4 py-2 text-zinc-300">Update spending limits</td><td className="px-4 py-2 text-zinc-400">setLimits(maxTxValue, dailyLimit)</td></tr>
              <tr><td className="px-4 py-2 text-zinc-300">Change timelock duration</td><td className="px-4 py-2 text-zinc-400">setTimelockDuration(duration)</td></tr>
              <tr><td className="px-4 py-2 text-zinc-300">Transfer ownership</td><td className="px-4 py-2 text-zinc-400">transferOwnership(newOwner)</td></tr>
              <tr><td className="px-4 py-2 text-zinc-300">Transfer guardian</td><td className="px-4 py-2 text-zinc-400">transferGuardian(newGuardian)</td></tr>
              <tr><td className="px-4 py-2 text-zinc-300">Update vault address</td><td className="px-4 py-2 text-zinc-400">setVaultAddress(vault)</td></tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-zinc-500 mt-2">
          All setters use the <code>onlySelf</code> modifier &mdash; they can only be called by the contract itself
          through <code>finalizeChange()</code>. Direct calls from any address (including the owner) will revert.
        </p>

        <h3 className="text-lg font-semibold mt-6">Adding a New Yield Source</h3>
        <p>To add a new DeFi protocol (e.g., Morpho lending), the owner submits the change:</p>
        <CodeBlock>{`# Owner submits protocol + function approvals
CHANGE_ID=$(cast keccak "add-morpho-pool")
CALLDATA=$(cast calldata "setProtocolApproval(address,bool)" $MORPHO_POOL true)
cast send $POLICY "submitChange(bytes32,bytes)" $CHANGE_ID $CALLDATA \\
  --private-key $OWNER_KEY

# Wait for timelock to expire...
# Guardian monitors and can veto if suspicious

# After timelock: anyone can finalize
cast send $POLICY "finalizeChange(bytes32)" $CHANGE_ID`}</CodeBlock>
        <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/20 p-4">
          <p className="text-sm text-emerald-400 font-medium">No adapter contracts. No audits of integration code. Just a governance proposal + timelock + optional guardian veto.</p>
        </div>
      </Section>

      {/* Who Holds the Keys */}
      <Section title="Who Holds the MPC Keys">
        <p>
          The MPC private key does not exist as a single key anywhere. It is generated and used as
          distributed key shares through threshold cryptography. But critically, <strong>the smart contract
          governs what the keys can do</strong>.
        </p>

        <div className="rounded-lg border border-blue-900/50 bg-blue-950/20 p-4 my-4">
          <h4 className="font-semibold text-sm text-blue-400 mb-2">The Morpho Analogy</h4>
          <p className="text-sm text-zinc-400">
            In Morpho, a curator manages lending markets, but the smart contract enforces the rules and a guardian
            provides veto power. DMPC works the same way: MPC key holders sign transactions (like a curator executing trades),
            but the on-chain policy contract enforces what they can do (protocol whitelists, function permissions, spending limits),
            and an independent guardian can veto any policy change. The key holders are the hands; the smart contract is the brain.
          </p>
        </div>

        <h3 className="text-lg font-semibold">Key Generation</h3>
        <p>
          During the distributed keygen ceremony, each MPC node independently computes its key share
          using a multi-party protocol. The nodes exchange commitments and proofs, but no node ever
          sees another node&apos;s share or the complete key. The output is:
        </p>
        <ul className="list-disc list-inside text-sm text-zinc-400 space-y-1">
          <li>Each node: one encrypted key share (stored in AES-256 encrypted BadgerDB)</li>
          <li>Collectively: a public key (from which the Ethereum address is derived)</li>
        </ul>

        <h3 className="text-lg font-semibold mt-4">Key Usage (Signing)</h3>
        <p>
          To sign a transaction, a threshold of nodes (e.g., 2-of-3 or 3-of-5) cooperate in an interactive protocol.
          Each participating node uses its key share to compute a partial signature. The partial signatures are
          combined into a standard ECDSA signature. No node reveals its key share during this process.
          The resulting signature is indistinguishable from a regular EOA signature on-chain.
        </p>

        <h3 className="text-lg font-semibold mt-4">Key Distribution Model</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border border-zinc-800 rounded-lg overflow-hidden">
            <thead className="bg-zinc-900">
              <tr>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Mode</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Threshold</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Operators</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Use Case</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              <tr>
                <td className="px-4 py-2 text-zinc-300">Dev</td>
                <td className="px-4 py-2 text-zinc-400">2-of-3</td>
                <td className="px-4 py-2 text-zinc-400">Single VPS, 3 processes</td>
                <td className="px-4 py-2 text-zinc-400">Development and testing</td>
              </tr>
              <tr>
                <td className="px-4 py-2 text-zinc-300">Staging</td>
                <td className="px-4 py-2 text-zinc-400">2-of-3</td>
                <td className="px-4 py-2 text-zinc-400">3 independent VPSes</td>
                <td className="px-4 py-2 text-zinc-400">Pre-production</td>
              </tr>
              <tr>
                <td className="px-4 py-2 text-zinc-300">Production</td>
                <td className="px-4 py-2 text-zinc-400">3-of-5</td>
                <td className="px-4 py-2 text-zinc-400">5 independent organizations</td>
                <td className="px-4 py-2 text-zinc-400">Live vaults</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <KeyProp title="No Reconstruction" text="Unlike Fireblocks hard recovery, there is no process to reconstruct the full key. The key literally cannot be assembled." />
          <KeyProp title="Resharing" text="Key shares can be rotated to new operators without changing the public key or Ethereum address." />
          <KeyProp title="Encryption at Rest" text="Each key share is encrypted with AES-256 in BadgerDB on the operator's infrastructure." />
          <KeyProp title="Independence" text="Each operator runs their own infra. No shared provider account, no workspace owner, no centralized recovery." />
        </div>
      </Section>

      {/* Security Model */}
      <Section title="Security Model">
        <h3 className="text-lg font-semibold">What the Policy Contract Prevents</h3>
        <p>Even if all MPC nodes cooperated maliciously, the on-chain policy contract would block:</p>
        <ul className="list-disc list-inside text-sm text-zinc-400 space-y-1">
          <li>Calling unapproved contracts (e.g., sending funds to an attacker&apos;s address)</li>
          <li>Calling unapproved functions (e.g., <code>transferOwnership()</code> on an approved protocol)</li>
          <li>Exceeding per-transaction spending limits</li>
          <li>Exceeding daily spending limits</li>
          <li>Transferring unapproved tokens</li>
        </ul>

        <h3 className="text-lg font-semibold mt-4">What the MPC Threshold Prevents</h3>
        <p>Even if the policy contract were somehow compromised:</p>
        <ul className="list-disc list-inside text-sm text-zinc-400 space-y-1">
          <li>No single operator can sign transactions (requires threshold cooperation)</li>
          <li>No subset below threshold can sign (e.g., 2-of-5 in a 3-of-5 setup)</li>
          <li>Operators can independently refuse to sign suspicious transactions</li>
        </ul>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 mt-4 space-y-2">
          <h4 className="font-semibold text-sm">Defense in Depth</h4>
          <div className="font-mono text-xs text-zinc-400 space-y-1">
            <p><span className="text-zinc-300">Layer 1:</span> Vault contract &mdash; Only the safe can settle deposits/redeems</p>
            <p><span className="text-zinc-300">Layer 2:</span> Policy contract &mdash; Only approved protocols/functions/tokens</p>
            <p><span className="text-zinc-300">Layer 3:</span> MPC threshold &mdash; Multiple independent parties must cooperate</p>
            <p><span className="text-zinc-300">Layer 4:</span> Guardian + timelock &mdash; Independent veto power over all policy changes (Morpho-style)</p>
          </div>
        </div>
      </Section>

      {/* Integration */}
      <Section title="Integration with Vault Protocols">
        <h3 className="text-lg font-semibold">Lagoon Finance (ERC-7540)</h3>
        <p>
          Direct integration. Set <code>safe = MPC_WALLET_ADDRESS</code> in the vault&apos;s InitStruct.
          The MPC wallet calls <code>settleDeposit()</code> and <code>settleRedeem()</code> exactly as a Gnosis Safe would.
        </p>

        <h3 className="text-lg font-semibold mt-4">Any ERC-7540 Vault</h3>
        <p>
          Any vault with a <code>safe</code> or <code>operator</code> role that controls capital deployment works
          identically. The MPC wallet is a standard EOA &mdash; it looks like any other address to the vault contract.
        </p>

        <h3 className="text-lg font-semibold mt-4">Multi-Chain</h3>
        <p>
          The same MPC wallet can sign transactions on any EVM chain. Deploy a policy contract per chain with
          chain-specific whitelists. mpcium also supports EdDSA (Ed25519) for non-EVM chains like Solana.
        </p>
      </Section>

      {/* Footer nav */}
      <div className="border-t border-zinc-800 pt-6 flex gap-4">
        <Link href="/docs" className="text-sm text-blue-400 hover:text-blue-300">&larr; Overview</Link>
        <Link href="/" className="text-sm text-blue-400 hover:text-blue-300">Try the vault</Link>
        <Link href="/policy" className="text-sm text-blue-400 hover:text-blue-300">Inspect the policy</Link>
      </div>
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

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 space-y-3">
      <div className="flex items-center gap-3">
        <span className="w-7 h-7 rounded-full bg-blue-600 text-white text-sm flex items-center justify-center font-bold">{number}</span>
        <h3 className="font-semibold">{title}</h3>
      </div>
      <div className="text-sm text-zinc-400 space-y-2 pl-10">{children}</div>
    </div>
  );
}

function Flow({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 mt-4">
      <h3 className="text-lg font-semibold">{title}</h3>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function FlowStep({ number, action, detail }: { number: number; action: string; detail: string }) {
  return (
    <div className="flex items-start gap-3 pl-2">
      <span className="w-5 h-5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-400 text-xs flex items-center justify-center flex-shrink-0 mt-0.5">{number}</span>
      <div>
        <p className="text-sm text-zinc-200">{action}</p>
        {detail && <p className="text-xs text-zinc-500">{detail}</p>}
      </div>
    </div>
  );
}

function CodeBlock({ children, lang }: { children: string; lang?: string }) {
  return (
    <pre className="bg-zinc-950 border border-zinc-800 rounded-lg p-4 text-xs text-zinc-300 overflow-x-auto font-mono leading-relaxed">
      {children}
    </pre>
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
