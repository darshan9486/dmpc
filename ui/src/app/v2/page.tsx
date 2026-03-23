import Link from 'next/link';

export default function V2Architecture() {
  return (
    <div className="max-w-4xl mx-auto space-y-12">
      {/* Hero */}
      <div className="space-y-4 border-b border-zinc-800 pb-10">
        <div className="flex items-center gap-3 mb-2">
          <span className="text-xs font-medium px-2 py-0.5 rounded bg-blue-900 text-blue-400">v2 Architecture</span>
          <Link href="/docs" className="text-xs text-zinc-500 hover:text-zinc-400">
            &larr; Back to v1 docs
          </Link>
        </div>
        <h1 className="text-4xl font-bold tracking-tight">
          DMPC v2: Enclave-Enforced Non-Custodial Vaults
        </h1>
        <p className="text-lg text-zinc-400 leading-relaxed max-w-3xl">
          Threshold MPC signing inside hardware-attested enclaves, governed by immutable on-chain policy.
          No single party can access funds. No single party can change what the keys are allowed to sign.
          Publicly verifiable by anyone.
        </p>
      </div>

      {/* TL;DR */}
      <Section title="The Model">
        <p>
          A vault manager proposes transactions (deploy to Morpho, withdraw from Aave, etc.).
          MPC nodes running inside Nitro Enclaves auto-approve if the on-chain policy contract allows it.
          No human in the loop on the cosigner side for routine operations. The cosigners are
          policy enforcement machines.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 my-6">
          <PropCard
            number="1"
            color="blue"
            title="Manager Proposes"
            items={[
              'Builds transaction (e.g. supply 100k USDC to Morpho)',
              'Submits to enclave for validation',
              'No direct signing authority',
            ]}
          />
          <PropCard
            number="2"
            color="emerald"
            title="Enclaves Enforce"
            items={[
              'Verify tx routes through on-chain policy',
              'Reject direct calls or re-delegation attempts',
              'Auto-cosign if policy allows it',
            ]}
          />
          <PropCard
            number="3"
            color="amber"
            title="Chain Validates"
            items={[
              'Policy contract checks protocol whitelist',
              'Checks function selectors and spending limits',
              'Reverts if any check fails (defense in depth)',
            ]}
          />
        </div>
      </Section>

      {/* Architecture Diagram */}
      <Section title="Architecture">
        <pre className="bg-zinc-900 border border-zinc-800 rounded-lg p-6 text-sm text-zinc-300 overflow-x-auto font-mono leading-relaxed">{`
  VAULT MANAGER (proposes transactions)
         |
         v
  +-----------------------------------------+
  | NITRO ENCLAVE (per MPC node)            |
  |                                         |
  |  1. Is this a call to execute()?  ---- YES -+
  |     NO -> REJECT (never sign direct)    |   |
  |                                         |   |
  |  2. Is this EIP-7702 re-delegation? --- |   |
  |     YES -> REJECT (never re-delegate)   |   |
  |                                         |   |
  |  3. Key share sealed in enclave memory  |   |
  |     Cannot be extracted by host OS      |   |
  |                                         |   |
  |  4. Attestation (PCR values) proves     |   |
  |     what code is running                |   |
  +-----------------------------------------+   |
         |                                      |
         v                                      |
  MPC THRESHOLD SIGNING (3-of-5)  <-------------+
  Nodes verify each other's attestation
  before participating in ceremony
         |
         v
  +-----------------------------------------+
  | ON-CHAIN POLICY (MPCVaultPolicy.sol)    |
  |                                         |
  |  execute(target, calldata, value):      |
  |    - Protocol whitelist check           |
  |    - Function selector check            |
  |    - Per-tx and daily spending limits   |
  |    - Token whitelist check              |
  |    - REVERT if any check fails          |
  |                                         |
  |  Policy changes:                        |
  |    submitChange() -> 48h timelock       |
  |    Guardian can veto during window      |
  |    finalizeChange() after expiry        |
  +-----------------------------------------+
         |
         v
  TARGET PROTOCOL (Morpho, Aave, Ondo, ...)
  Standard smart contract call
        `.trim()}</pre>
      </Section>

      {/* The Custody Question */}
      <Section title="Who Controls the Keys?">
        <p>
          Five independent organizations each hold one encrypted key share inside a hardware-attested
          enclave. Any three must cooperate to sign. The enclave code constrains what they can sign.
          The on-chain policy constrains what the chain will accept.
        </p>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 my-4 space-y-3">
          <h4 className="font-semibold text-sm">3-of-5 Node Distribution</h4>
          <div className="font-mono text-sm text-zinc-300 space-y-1">
            <NodeRow node="Node 1" org="Vault operator (DV)" region="AWS us-east-1" />
            <NodeRow node="Node 2" org="Independent auditor" region="AWS eu-west-1" />
            <NodeRow node="Node 3" org="Institutional investor / LP" region="Azure East US" />
            <NodeRow node="Node 4" org="Fund administrator" region="GCP europe-west" />
            <NodeRow node="Node 5" org="Cold backup (HSM)" region="On-premise" />
          </div>
          <p className="text-xs text-zinc-500 pt-2">
            Hardware diversity eliminates single cloud provider risk. A Nitro vulnerability
            does not compromise threshold if 2+ nodes run on different TEE platforms.
          </p>
        </div>

        <Callout title="The Non-Custodial Claim" color="emerald">
          No single party &mdash; including the vault operator &mdash; can move funds. The vault operator holds
          1 of 5 key shares and cannot reach the 3-of-5 threshold alone. Each key share is sealed inside an
          attested enclave that only signs transactions routed through the on-chain policy contract.
          Enclave integrity is publicly verifiable via an on-chain attestation registry.
        </Callout>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <KeyProp
            title="Key shares never leave enclaves"
            text="Nitro Enclaves have encrypted memory isolated from the host OS, hypervisor, and cloud operator. Key material cannot be extracted."
          />
          <KeyProp
            title="Enclave code is attested"
            text="PCR values (hashes of the enclave image) are cryptographically signed by the hardware. Anyone can verify exactly what code each node runs."
          />
          <KeyProp
            title="No reconstruction path"
            text="Unlike Fireblocks hard recovery, there is no process to reassemble the full private key. The key literally never exists in one place."
          />
          <KeyProp
            title="Collusion is detectable"
            text="If colluding nodes deploy rogue enclaves, the PCR values change. The on-chain attestation registry makes this publicly visible."
          />
        </div>
      </Section>

      {/* What the Enclave Enforces */}
      <Section title="What the Enclave Enforces">
        <p>
          The enclave signing rules are deliberately minimal. All complex policy logic lives in the
          Solidity contract, not in the enclave. This keeps the trusted computing base small and auditable.
        </p>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 my-4 space-y-4">
          <div className="space-y-3">
            <EnclaveRule
              number="1"
              rule="Only sign calls to wallet.execute()"
              detail="The MPC wallet's EIP-7702 policy contract has an execute() function that validates all outbound calls. The enclave ensures every signed transaction is a call to this function. Direct protocol calls are rejected."
            />
            <EnclaveRule
              number="2"
              rule="Never sign EIP-7702 re-delegation"
              detail="Type 0x04 transactions change what code governs the wallet. The enclave blocks these unconditionally. The policy contract cannot be swapped out."
            />
            <EnclaveRule
              number="3"
              rule="Verify peer attestation before co-signing"
              detail="Before participating in a threshold signing ceremony, each node verifies that every other participant's enclave attestation matches the approved image in the on-chain registry."
            />
          </div>
        </div>
        <p>
          The on-chain policy contract handles everything else: which protocols are approved, which function
          selectors are allowed, spending limits, token whitelists, and governance (timelock + guardian veto).
          Adding a new yield source is a governance transaction, not an enclave update.
        </p>
      </Section>

      {/* On-Chain Policy */}
      <Section title="On-Chain Policy (MPCVaultPolicy.sol)">
        <p>
          The policy contract is the final authority. Even if the enclave is somehow compromised, the on-chain
          contract will revert any transaction that violates the whitelist or spending limits. This is defense
          in depth.
        </p>
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-sm border border-zinc-800 rounded-lg overflow-hidden">
            <thead className="bg-zinc-900">
              <tr>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Check</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Enforced By</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Bypass Requires</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              <tr>
                <td className="px-4 py-2 text-zinc-300">Protocol whitelist</td>
                <td className="px-4 py-2 text-zinc-400">Solidity (on-chain)</td>
                <td className="px-4 py-2 text-zinc-500">Governance tx + 48h timelock</td>
              </tr>
              <tr>
                <td className="px-4 py-2 text-zinc-300">Function selector whitelist</td>
                <td className="px-4 py-2 text-zinc-400">Solidity (on-chain)</td>
                <td className="px-4 py-2 text-zinc-500">Governance tx + 48h timelock</td>
              </tr>
              <tr>
                <td className="px-4 py-2 text-zinc-300">Per-tx spending limit</td>
                <td className="px-4 py-2 text-zinc-400">Solidity (on-chain)</td>
                <td className="px-4 py-2 text-zinc-500">Governance tx + 48h timelock</td>
              </tr>
              <tr>
                <td className="px-4 py-2 text-zinc-300">Daily spending limit</td>
                <td className="px-4 py-2 text-zinc-400">Solidity (on-chain)</td>
                <td className="px-4 py-2 text-zinc-500">Governance tx + 48h timelock</td>
              </tr>
              <tr>
                <td className="px-4 py-2 text-zinc-300">Token transfer whitelist</td>
                <td className="px-4 py-2 text-zinc-400">Solidity (on-chain)</td>
                <td className="px-4 py-2 text-zinc-500">Governance tx + 48h timelock</td>
              </tr>
              <tr>
                <td className="px-4 py-2 text-zinc-300">Tx routes through execute()</td>
                <td className="px-4 py-2 text-zinc-400">Enclave (pre-signing)</td>
                <td className="px-4 py-2 text-zinc-500">3-of-5 rogue enclaves</td>
              </tr>
              <tr>
                <td className="px-4 py-2 text-zinc-300">No EIP-7702 re-delegation</td>
                <td className="px-4 py-2 text-zinc-400">Enclave (pre-signing)</td>
                <td className="px-4 py-2 text-zinc-500">3-of-5 rogue enclaves</td>
              </tr>
              <tr>
                <td className="px-4 py-2 text-zinc-300">Enclave image integrity</td>
                <td className="px-4 py-2 text-zinc-400">On-chain registry</td>
                <td className="px-4 py-2 text-zinc-500">Governance tx + 48h timelock</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="rounded-lg border border-blue-900/50 bg-blue-950/20 p-5 my-4 space-y-3">
          <h4 className="font-semibold text-sm text-blue-400">Governance Model (Morpho-Style)</h4>
          <div className="text-sm text-zinc-300 space-y-2">
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs flex items-center justify-center font-bold flex-shrink-0 mt-0.5">1</span>
              <div><span className="text-zinc-200 font-medium">Owner</span> (vault manager) submits a policy change &mdash; enters 48h timelock queue</div>
            </div>
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-amber-600 text-white text-xs flex items-center justify-center font-bold flex-shrink-0 mt-0.5">2</span>
              <div><span className="text-zinc-200 font-medium">Guardian</span> (independent party) can veto any change during the timelock window</div>
            </div>
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs flex items-center justify-center font-bold flex-shrink-0 mt-0.5">3</span>
              <div><span className="text-zinc-200 font-medium">Anyone</span> can finalize after the timelock expires &mdash; no one can bypass the delay</div>
            </div>
          </div>
        </div>
      </Section>

      {/* Public Verifiability */}
      <Section title="Public Verifiability">
        <p>
          Two on-chain mechanisms make the system&apos;s integrity independently verifiable by investors,
          auditors, and the public.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-4">
          <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/20 p-5 space-y-3">
            <h4 className="font-semibold text-emerald-400 text-sm">Attestation Registry</h4>
            <p className="text-sm text-zinc-400">
              An on-chain contract stores the approved enclave image hashes (PCR values).
              Anyone can call <span className="font-mono text-zinc-300">verifyAttestation()</span> with
              a node&apos;s attestation document to confirm it matches the audited code. A rogue enclave
              would fail this check publicly.
            </p>
            <div className="text-xs text-zinc-500 space-y-1 font-mono">
              <p>approvedPCR0: enclave image hash</p>
              <p>approvedPCR1: kernel hash</p>
              <p>approvedPCR2: application hash</p>
              <p>imageUpdatedAt: last approved timestamp</p>
            </div>
            <p className="text-xs text-zinc-500">
              Registry updates go through the same 48h timelock + guardian veto.
            </p>
          </div>
          <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/20 p-5 space-y-3">
            <h4 className="font-semibold text-emerald-400 text-sm">Transparency Log</h4>
            <p className="text-sm text-zinc-400">
              Every <span className="font-mono text-zinc-300">execute()</span> call emits an
              on-chain event with the target, function selector, value, and calldata hash.
              Every policy change emits submission, finalization, or revocation events.
              This creates a permanent, tamper-proof audit trail on Base.
            </p>
            <div className="text-xs text-zinc-500 space-y-1 font-mono">
              <p>Executed(target, value, selector, calldataHash)</p>
              <p>ChangeSubmitted(changeId, executeAfter, data)</p>
              <p>ChangeFinalized(changeId)</p>
              <p>ChangeRevoked(changeId, revokedBy)</p>
            </div>
            <p className="text-xs text-zinc-500">
              Queryable via block explorer, subgraph, or custom indexer.
            </p>
          </div>
        </div>
      </Section>

      {/* Comparison */}
      <Section title="Comparison to Alternatives">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border border-zinc-800 rounded-lg overflow-hidden">
            <thead className="bg-zinc-900">
              <tr>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Property</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Fireblocks / Fordefi</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Gnosis Safe</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">DMPC v2</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              <CompRow
                prop="Key custody"
                fireblocks="Provider holds shares in their infra"
                safe="Signers hold keys individually"
                dmpc="Shares sealed in attested enclaves across orgs"
              />
              <CompRow
                prop="Key reconstruction"
                fireblocks="Hard recovery exists (provider + customer)"
                safe="N/A (individual keys)"
                dmpc="No reconstruction path. Key never exists whole."
              />
              <CompRow
                prop="Policy enforcement"
                fireblocks="TAP (application-level, provider-enforced)"
                safe="Guard modules (optional, per-protocol)"
                dmpc="EVM-level (on-chain contract, not bypassable)"
              />
              <CompRow
                prop="Policy verifiability"
                fireblocks="Trust the provider dashboard"
                safe="On-chain (if guard module deployed)"
                dmpc="Fully on-chain, queryable by anyone"
              />
              <CompRow
                prop="Adding a protocol"
                fireblocks="Request from provider or self-configure"
                safe="Write + audit adapter module"
                dmpc="One governance tx (whitelist address + selectors)"
              />
              <CompRow
                prop="Enclave attestation"
                fireblocks="SGX (Intel) - proprietary, not publicly verifiable"
                safe="N/A"
                dmpc="Nitro/SGX/SNP - public on-chain registry"
              />
              <CompRow
                prop="Single entity bypass"
                fireblocks="Possible (workspace owner + provider cooperation)"
                safe="Possible (if signer threshold held by one entity)"
                dmpc="Not possible (3-of-5 across independent orgs + on-chain policy)"
              />
              <CompRow
                prop="Vendor lock-in"
                fireblocks="High (proprietary infra, subscription)"
                safe="Low (open source)"
                dmpc="None (fully self-hosted, open source)"
              />
              <CompRow
                prop="Cost"
                fireblocks="$50k-500k+ / year"
                safe="Gas only"
                dmpc="Infrastructure + gas only"
              />
            </tbody>
          </table>
        </div>

        <Callout title="The TAP Comparison" color="blue">
          Fireblocks TAP (Transaction Authorization Policy) is the closest analogy. Both enforce rules about
          what a wallet can do. The difference: TAP is enforced by Fireblocks&apos; servers (trust the provider),
          while DMPC v2 policy is enforced by the EVM (trust the math). TAP rules can be changed by the workspace
          owner. DMPC policy changes require 48h timelock + independent guardian non-veto.
        </Callout>
      </Section>

      {/* Example: Simple Vault */}
      <Section title="Example: Yield Vault (Non-Trading)">
        <p>
          A vault that deploys to Ondo, Morpho, Aave, Compound, and Maple. No active trading,
          no options, no bridges. The policy whitelist is the entire security boundary.
        </p>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 my-4">
          <h4 className="font-semibold text-sm mb-3">On-Chain Policy Whitelist</h4>
          <pre className="text-xs text-zinc-400 font-mono leading-relaxed">{`
Approved Protocols:
  Morpho Blue    0xBBBB...  -> supply, withdraw
  Aave V3 Pool   0xA238...  -> supply, withdraw
  Compound V3    0x1234...  -> supply, withdraw
  Ondo OUSG      0x5678...  -> deposit, redeem
  Maple Pool     0x9abc...  -> deposit, withdraw, claim
  USDC           0x8335...  -> approve, transfer
  WETH           0x4200...  -> approve, transfer

Spending Limits:
  Per transaction:   500,000 USDC equivalent
  Daily aggregate:   2,000,000 USDC equivalent

Governance:
  Timelock:          48 hours
  Guardian:          Independent fund administrator
          `.trim()}</pre>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/20 p-4 space-y-2">
            <h4 className="font-semibold text-emerald-400 text-xs uppercase tracking-wider">What the vault CAN do</h4>
            <ul className="text-xs text-zinc-400 space-y-1">
              <li>&bull; Supply/withdraw to the 5 approved protocols</li>
              <li>&bull; Approve tokens for protocol interactions</li>
              <li>&bull; Transfer tokens back to the vault for redemptions</li>
            </ul>
          </div>
          <div className="rounded-lg border border-red-900/50 bg-red-950/20 p-4 space-y-2">
            <h4 className="font-semibold text-red-400 text-xs uppercase tracking-wider">What the vault CANNOT do</h4>
            <ul className="text-xs text-zinc-400 space-y-1">
              <li>&bull; Call any contract not in the whitelist</li>
              <li>&bull; Call any function not explicitly approved</li>
              <li>&bull; Transfer tokens to an unapproved address</li>
              <li>&bull; Exceed per-tx or daily spending limits</li>
              <li>&bull; Change the policy without 48h notice + guardian</li>
            </ul>
          </div>
        </div>
      </Section>

      {/* Attack Scenarios */}
      <Section title="Attack Scenarios">
        <div className="space-y-3">
          <AttackRow
            attack="Vault operator goes rogue"
            outcome="Blocked"
            detail="Operator holds 1 of 5 key shares. Cannot reach 3-of-5 threshold. Cannot sign anything alone."
          />
          <AttackRow
            attack="Operator deploys rogue enclave on their node"
            outcome="Detected + blocked"
            detail="Other nodes verify attestation before co-signing. Rogue PCR values don't match registry. Ceremony rejected."
          />
          <AttackRow
            attack="3 node operators collude"
            outcome="Mitigated"
            detail="They'd need to deploy identical rogue enclaves (detectable via public attestation registry). On-chain policy still enforces limits. Daily spending cap bounds damage."
          />
          <AttackRow
            attack="Someone tries to re-delegate wallet to permissive policy"
            outcome="Blocked"
            detail="Enclave rule #2: never sign EIP-7702 type 0x04 transactions. Hard-coded, no override."
          />
          <AttackRow
            attack="Policy contract is somehow upgraded maliciously"
            outcome="Blocked"
            detail="Policy contract is not upgradeable. Parameters change only through timelock. Guardian can veto any change during the 48h window."
          />
          <AttackRow
            attack="AWS compromises Nitro enclave memory"
            outcome="Mitigated"
            detail="Hardware diversity: nodes run on AWS, Azure, GCP, and on-premise. Compromising one cloud provider doesn't reach the 3-of-5 threshold."
          />
        </div>
      </Section>

      {/* Future: Risk Engine Enclave */}
      <Section title="Future: Risk Engine Enclave">
        <p>
          The signing enclave is deliberately minimal (3 rules). For more sophisticated pre-signing
          checks &mdash; concentration limits, drawdown thresholds, cross-chain exposure tracking &mdash;
          the signing enclave can delegate to a separate risk engine enclave.
        </p>
        <pre className="bg-zinc-900 border border-zinc-800 rounded-lg p-6 text-sm text-zinc-300 overflow-x-auto font-mono leading-relaxed">{`
  SIGNING ENCLAVE              RISK ENGINE ENCLAVE
  (simple, rarely changes)     (complex, updated more often)

  1. Is this execute()?        1. Decode transaction intent
  2. Block re-delegation       2. Read multi-chain portfolio state
  3. Check peer attestation    3. Simulate post-trade concentrations
  4. [NEW] Ask risk engine --> 4. Check against risk policy limits
                               5. Return APPROVE / REJECT + reason
  5. If all pass, co-sign
        `.trim()}</pre>
        <p>
          The risk engine enclave has its own attestation, its own PCR values in the registry, and its
          own governance for updates. The signing enclave verifies the risk engine&apos;s attestation before
          trusting its approval. This separation means risk policy updates don&apos;t require re-deploying
          the signing enclave.
        </p>
      </Section>

      {/* Implementation Plan */}
      <Section title="Implementation Plan">
        <div className="space-y-3">
          <PhaseRow
            phase="Phase 1"
            status="Done"
            title="MPC cluster + policy contract + vault operator"
            description="3 nodes, 2-of-3 signing, full deposit/deploy/redeem flow on Base Sepolia. On-chain policy with guardian governance. Automated NAV updates and settlement."
          />
          <PhaseRow
            phase="Phase 2"
            status="Done"
            title="Curator dashboard + API + attestation registry"
            description="FastAPI backend on vault-operator. Next.js dashboard for deploy config and vault management. AttestationRegistry.sol for public enclave verification. Enhanced transparency log events."
          />
          <PhaseRow
            phase="Phase 3"
            status="In Progress"
            title="Mainnet deployment"
            description="Deploy MPCVaultPolicy + AttestationRegistry + Lagoon vault to Base mainnet. EIP-7702 delegation. Conservative initial limits."
          />
          <PhaseRow
            phase="Phase 4"
            status="Next"
            title="Enclave signing"
            description="Build Nitro enclave image with the 3 signing rules. Migrate MPC key shares into enclaves. Wire attestation verification into mpcium co-signing. Publish PCR values to on-chain registry."
          />
          <PhaseRow
            phase="Phase 5"
            status="Next"
            title="Node distribution (3-of-5)"
            description="Reshare keys from 2-of-3 to 3-of-5. Onboard 3-4 independent organizations as node operators. NATS cluster with TLS across sites. Hardware diversity (AWS + Azure + GCP + on-premise)."
          />
          <PhaseRow
            phase="Phase 6"
            status="Future"
            title="Risk engine enclave"
            description="Separate enclave for real-time portfolio risk checks. Concentration limits, drawdown thresholds, cross-chain exposure tracking. Signing enclave delegates to risk engine before co-signing."
          />
        </div>
      </Section>

      {/* What's Built */}
      <Section title="What Exists Today">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border border-zinc-800 rounded-lg overflow-hidden">
            <thead className="bg-zinc-900">
              <tr>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Component</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Status</th>
                <th className="text-left px-4 py-2 text-zinc-400 font-medium">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              <StatusRow name="MPCVaultPolicy.sol" status="Live" detail="~400 LOC. Deployed on Base Sepolia. 13 verified transactions." />
              <StatusRow name="AttestationRegistry.sol" status="Built" detail="On-chain PCR registry. Timelocked governance. Ready to deploy." />
              <StatusRow name="MPC nodes (mpcium)" status="Live" detail="Go. 3 nodes, 2-of-3 threshold. NATS + Consul. Encrypted BadgerDB." />
              <StatusRow name="Vault operator" status="Live" detail="Python. Automated NAV, settlement, risk monitoring. FastAPI dashboard." />
              <StatusRow name="Curator dashboard" status="Live" detail="Next.js. Deploy config, vault management, risk policy, governance." />
              <StatusRow name="Mainnet deploy scripts" status="Ready" detail="Forge scripts for policy + vault + registry. .env.mainnet configured." />
              <StatusRow name="Nitro enclave" status="Planned" detail="Phase 4. Signing rules defined. Build requires AWS Nitro SDK." />
              <StatusRow name="Node distribution" status="Planned" detail="Phase 5. Resharing protocol exists in mpcium. Needs org onboarding." />
              <StatusRow name="Risk engine enclave" status="Future" detail="Phase 6. Risk checks exist in Python. Enclave port is straightforward." />
            </tbody>
          </table>
        </div>

        <div className="flex gap-3 mt-6">
          <Link href="/docs" className="text-sm text-blue-400 hover:text-blue-300 underline underline-offset-4">
            v1 Documentation
          </Link>
          <span className="text-zinc-700">|</span>
          <Link href="/" className="text-sm text-blue-400 hover:text-blue-300 underline underline-offset-4">
            Try the vault (Sepolia)
          </Link>
          <span className="text-zinc-700">|</span>
          <Link href="/policy" className="text-sm text-blue-400 hover:text-blue-300 underline underline-offset-4">
            Inspect the policy
          </Link>
        </div>
      </Section>
    </div>
  );
}

// ─── Components ──────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
      <div className="text-zinc-300 text-sm leading-relaxed space-y-3">{children}</div>
    </section>
  );
}

function Callout({ title, children, color = 'amber' }: { title: string; children: React.ReactNode; color?: string }) {
  const colors: Record<string, string> = {
    amber: 'border-amber-900/50 bg-amber-950/20 text-amber-400',
    emerald: 'border-emerald-900/50 bg-emerald-950/20 text-emerald-400',
    blue: 'border-blue-900/50 bg-blue-950/20 text-blue-400',
    red: 'border-red-900/50 bg-red-950/20 text-red-400',
  };
  const c = colors[color] || colors.amber;
  const [border, bg, text] = c.split(' ');
  return (
    <div className={`rounded-lg border ${border} ${bg} p-4 space-y-2`}>
      <h4 className={`font-semibold ${text} text-sm`}>{title}</h4>
      <p className="text-sm text-zinc-400">{children}</p>
    </div>
  );
}

function PropCard({ number, title, items, color = 'blue' }: { number: string; title: string; items: string[]; color?: string }) {
  const bg: Record<string, string> = { blue: 'bg-blue-600', emerald: 'bg-emerald-600', amber: 'bg-amber-600' };
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-5 space-y-3">
      <div className="flex items-center gap-2">
        <span className={`w-6 h-6 rounded-full ${bg[color] || bg.blue} text-white text-xs flex items-center justify-center font-bold`}>{number}</span>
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

function NodeRow({ node, org, region }: { node: string; org: string; region: string }) {
  return (
    <div className="flex justify-between border-b border-zinc-800 pb-1 text-sm">
      <span className="text-zinc-300">{node}: {org}</span>
      <span className="text-zinc-500">{region}</span>
    </div>
  );
}

function EnclaveRule({ number, rule, detail }: { number: string; rule: string; detail: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="w-6 h-6 rounded-full bg-zinc-700 text-white text-xs flex items-center justify-center font-bold flex-shrink-0 mt-0.5">{number}</span>
      <div>
        <p className="font-semibold text-sm text-zinc-200">{rule}</p>
        <p className="text-xs text-zinc-400 mt-0.5">{detail}</p>
      </div>
    </div>
  );
}

function CompRow({ prop, fireblocks, safe, dmpc }: { prop: string; fireblocks: string; safe: string; dmpc: string }) {
  return (
    <tr>
      <td className="px-4 py-2 text-zinc-300 font-medium">{prop}</td>
      <td className="px-4 py-2 text-zinc-400">{fireblocks}</td>
      <td className="px-4 py-2 text-zinc-400">{safe}</td>
      <td className="px-4 py-2 text-emerald-400">{dmpc}</td>
    </tr>
  );
}

function AttackRow({ attack, outcome, detail }: { attack: string; outcome: string; detail: string }) {
  const color = outcome === 'Blocked' ? 'bg-emerald-900 text-emerald-400' :
                outcome === 'Detected + blocked' ? 'bg-emerald-900 text-emerald-400' :
                'bg-amber-900 text-amber-400';
  return (
    <div className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-900 p-4">
      <span className={`text-xs font-medium px-2 py-0.5 rounded mt-0.5 whitespace-nowrap ${color}`}>{outcome}</span>
      <div>
        <p className="font-semibold text-sm">{attack}</p>
        <p className="text-xs text-zinc-400 mt-0.5">{detail}</p>
      </div>
    </div>
  );
}

function PhaseRow({ phase, status, title, description }: { phase: string; status: string; title: string; description: string }) {
  const color = status === 'Done' ? 'bg-emerald-900 text-emerald-400' :
                status === 'In Progress' ? 'bg-blue-900 text-blue-400' :
                status === 'Next' ? 'bg-amber-900 text-amber-400' :
                'bg-zinc-800 text-zinc-400';
  return (
    <div className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-900 p-4">
      <span className={`text-xs font-medium px-2 py-0.5 rounded mt-0.5 whitespace-nowrap ${color}`}>{status}</span>
      <div>
        <p className="font-semibold text-sm">{phase}: {title}</p>
        <p className="text-xs text-zinc-400 mt-0.5">{description}</p>
      </div>
    </div>
  );
}

function StatusRow({ name, status, detail }: { name: string; status: string; detail: string }) {
  const color = status === 'Live' ? 'text-emerald-400' :
                status === 'Built' || status === 'Ready' ? 'text-blue-400' :
                status === 'Planned' ? 'text-amber-400' :
                'text-zinc-500';
  return (
    <tr>
      <td className="px-4 py-2 font-mono text-zinc-300">{name}</td>
      <td className={`px-4 py-2 font-medium ${color}`}>{status}</td>
      <td className="px-4 py-2 text-zinc-400">{detail}</td>
    </tr>
  );
}
