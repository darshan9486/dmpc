'use client';

import { useState, useEffect } from 'react';
import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt } from 'wagmi';
import { formatEther, parseEther, keccak256, toBytes } from 'viem';
import { CONTRACTS, POLICY_ABI, shortenAddress } from '@/lib/contracts';

export default function PolicyPage() {
  const [mounted, setMounted] = useState(false);
  const { address, isConnected } = useAccount();

  useEffect(() => setMounted(true), []);

  // Policy state
  const { data: ownerAddr } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'owner',
  });
  const { data: guardianAddr } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'guardian',
  });
  const { data: vaultAddress } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'vaultAddress',
  });
  const { data: maxTxValue } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'maxTransactionValue',
  });
  const { data: dailyLimit } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'dailySpendLimit',
  });
  const { data: dailySpent } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'dailySpent',
    query: { refetchInterval: 10000 },
  });
  const { data: timelockDuration } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'timelockDuration',
  });
  const { data: isInitialized } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'initialized',
  });

  // Check roles
  const isOwner = address && ownerAddr && address.toLowerCase() === (ownerAddr as string).toLowerCase();
  const isGuardian = address && guardianAddr && address.toLowerCase() === (guardianAddr as string).toLowerCase();

  // Protocol approval checker
  const [checkProtocol, setCheckProtocol] = useState('');
  const { data: isProtocolApproved } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'approvedProtocols',
    args: checkProtocol ? [checkProtocol as `0x${string}`] : undefined,
    query: { enabled: !!checkProtocol && checkProtocol.length === 42 },
  });

  // Function approval checker
  const [checkFnProtocol, setCheckFnProtocol] = useState('');
  const [checkFnSelector, setCheckFnSelector] = useState('');
  const { data: isFunctionApproved } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'approvedFunctions',
    args: checkFnProtocol && checkFnSelector
      ? [checkFnProtocol as `0x${string}`, checkFnSelector as `0x${string}`]
      : undefined,
    query: { enabled: !!checkFnProtocol && !!checkFnSelector && checkFnProtocol.length === 42 },
  });

  // Token approval checker
  const [checkToken, setCheckToken] = useState('');
  const { data: isTokenApproved } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'approvedTokens',
    args: checkToken ? [checkToken as `0x${string}`] : undefined,
    query: { enabled: !!checkToken && checkToken.length === 42 },
  });

  // Write actions
  const [activeAction, setActiveAction] = useState<'submit' | 'finalize' | 'revoke' | null>(null);

  // Submit change (owner)
  const [submitChangeId, setSubmitChangeId] = useState('');
  const [submitData, setSubmitData] = useState('');
  const { writeContract: submitWrite, data: submitTxHash, isPending: submitPending } = useWriteContract();
  const { isLoading: submitConfirming } = useWaitForTransactionReceipt({ hash: submitTxHash });

  // Finalize change (anyone)
  const [finalizeChangeId, setFinalizeChangeId] = useState('');
  const { writeContract: finalizeWrite, data: finalizeTxHash, isPending: finalizePending } = useWriteContract();
  const { isLoading: finalizeConfirming } = useWaitForTransactionReceipt({ hash: finalizeTxHash });

  // Revoke change (guardian or owner)
  const [revokeChangeId, setRevokeChangeId] = useState('');
  const { writeContract: revokeWrite, data: revokeTxHash, isPending: revokePending } = useWriteContract();
  const { isLoading: revokeConfirming } = useWaitForTransactionReceipt({ hash: revokeTxHash });

  // Query pending change
  const [queryChangeId, setQueryChangeId] = useState('');
  const { data: pendingChange } = useReadContract({
    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'pendingChanges',
    args: queryChangeId ? [queryChangeId as `0x${string}`] : undefined,
    query: { enabled: !!queryChangeId && queryChangeId.length === 66 },
  });

  // Selector helper
  const [selectorInput, setSelectorInput] = useState('');
  const computedSelector = selectorInput
    ? keccak256(toBytes(selectorInput)).slice(0, 10)
    : '';

  if (!mounted) return null;

  const timelockHours = timelockDuration ? Number(timelockDuration as bigint) / 3600 : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Policy Admin</h1>
        <span className={`text-xs px-2 py-1 rounded ${
          isOwner ? 'bg-blue-900 text-blue-400'
            : isGuardian ? 'bg-amber-900 text-amber-400'
            : 'bg-zinc-800 text-zinc-500'
        }`}>
          {isOwner ? 'Owner Connected' : isGuardian ? 'Guardian Connected' : 'Read Only'}
        </span>
      </div>

      {/* Guardian Model Explainer */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 text-sm text-zinc-400 space-y-1">
        <p className="text-zinc-300 font-medium">Morpho-style Guardian Model</p>
        <p>All policy changes follow: <span className="text-zinc-200">Owner proposes</span> (timelocked) &rarr; <span className="text-zinc-200">Guardian can veto</span> &rarr; <span className="text-zinc-200">Anyone finalizes</span> after timelock.</p>
        <p>No policy change can bypass the timelock. The guardian exists to protect investors.</p>
      </div>

      {/* Policy Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <InfoCard label="Owner" value={ownerAddr ? shortenAddress(ownerAddr as string) : '...'} />
        <InfoCard label="Guardian" value={guardianAddr ? shortenAddress(guardianAddr as string) : '...'} />
        <InfoCard label="Vault" value={vaultAddress ? shortenAddress(vaultAddress as string) : '...'} />
        <InfoCard label="Timelock" value={timelockDuration ? `${timelockHours}h` : '...'} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <InfoCard label="Max Tx Value" value={maxTxValue ? `${formatEther(maxTxValue as bigint)} ETH` : '...'} />
        <InfoCard label="Daily Limit" value={dailyLimit ? `${formatEther(dailyLimit as bigint)} ETH` : '...'} />
        <InfoCard label="Daily Spent" value={dailySpent ? `${formatEther(dailySpent as bigint)} ETH` : '0'} />
        <InfoCard label="Initialized" value={isInitialized ? 'Yes' : 'No'} />
      </div>

      {/* Approval Checker */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
        <h2 className="text-lg font-semibold">Check Approvals</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-2">
            <label className="text-sm text-zinc-500">Protocol Address</label>
            <input
              value={checkProtocol}
              onChange={e => setCheckProtocol(e.target.value)}
              placeholder="0x..."
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-blue-500"
            />
            {checkProtocol.length === 42 && (
              <p className={`text-sm ${isProtocolApproved ? 'text-emerald-400' : 'text-red-400'}`}>
                {isProtocolApproved ? 'Approved' : 'Not Approved'}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm text-zinc-500">Token Address</label>
            <input
              value={checkToken}
              onChange={e => setCheckToken(e.target.value)}
              placeholder="0x..."
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-blue-500"
            />
            {checkToken.length === 42 && (
              <p className={`text-sm ${isTokenApproved ? 'text-emerald-400' : 'text-red-400'}`}>
                {isTokenApproved ? 'Approved' : 'Not Approved'}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm text-zinc-500">Function (protocol + selector)</label>
            <input
              value={checkFnProtocol}
              onChange={e => setCheckFnProtocol(e.target.value)}
              placeholder="Protocol 0x..."
              className="w-full px-3 py-1.5 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-xs focus:outline-none focus:border-blue-500"
            />
            <input
              value={checkFnSelector}
              onChange={e => setCheckFnSelector(e.target.value)}
              placeholder="Selector 0x12345678"
              className="w-full px-3 py-1.5 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-xs focus:outline-none focus:border-blue-500"
            />
            {checkFnProtocol.length === 42 && checkFnSelector.length >= 10 && (
              <p className={`text-sm ${isFunctionApproved ? 'text-emerald-400' : 'text-red-400'}`}>
                {isFunctionApproved ? 'Approved' : 'Not Approved'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Selector Helper */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 flex items-center gap-4">
        <div className="flex-1">
          <label className="text-sm text-zinc-500">Selector Helper</label>
          <input
            value={selectorInput}
            onChange={e => setSelectorInput(e.target.value)}
            placeholder='e.g. supply(address,uint256)'
            className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-blue-500"
          />
        </div>
        {computedSelector && (
          <div className="text-right">
            <p className="text-xs text-zinc-500">bytes4 selector</p>
            <code className="text-sm font-mono text-blue-400">{computedSelector}</code>
          </div>
        )}
      </div>

      {/* Query Pending Change */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
        <h2 className="text-lg font-semibold">Query Pending Change</h2>
        <input
          value={queryChangeId}
          onChange={e => setQueryChangeId(e.target.value)}
          placeholder="Change ID (bytes32) 0x..."
          className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-blue-500"
        />
        {pendingChange && (
          <div className="p-3 rounded bg-zinc-800 text-xs font-mono space-y-1">
            <p>Exists: {(pendingChange as [string, bigint, boolean])[2] ? 'Yes' : 'No'}</p>
            {(pendingChange as [string, bigint, boolean])[2] && (
              <>
                <p>Execute After: {new Date(Number((pendingChange as [string, bigint, boolean])[1]) * 1000).toLocaleString()}</p>
                <p>Data: {(pendingChange as [string, bigint, boolean])[0]}</p>
              </>
            )}
          </div>
        )}
      </div>

      {/* Governance Actions */}
      {(isOwner || isGuardian || isConnected) && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">Governance Actions</h2>

          <div className="flex gap-2 flex-wrap">
            {isOwner && (
              <button
                onClick={() => setActiveAction(activeAction === 'submit' ? null : 'submit')}
                className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                  activeAction === 'submit' ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                Submit Change (Owner)
              </button>
            )}
            <button
              onClick={() => setActiveAction(activeAction === 'finalize' ? null : 'finalize')}
              className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                activeAction === 'finalize' ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'
              }`}
            >
              Finalize Change
            </button>
            {(isOwner || isGuardian) && (
              <button
                onClick={() => setActiveAction(activeAction === 'revoke' ? null : 'revoke')}
                className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                  activeAction === 'revoke' ? 'bg-red-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                Revoke Change {isGuardian && !isOwner ? '(Guardian)' : ''}
              </button>
            )}
          </div>

          {activeAction === 'submit' && (
            <ActionCard title="Submit Change (Timelocked)">
              <p className="text-xs text-zinc-500">
                Propose a policy change. It enters the timelock queue ({timelockHours}h) and can be
                finalized after the timelock expires. The guardian can revoke it at any time.
              </p>
              <div>
                <label className="text-sm text-zinc-500">Change ID (bytes32, or plain text to hash)</label>
                <input
                  value={submitChangeId}
                  onChange={e => setSubmitChangeId(e.target.value)}
                  placeholder='e.g. "add-aave-protocol" or 0x...'
                  className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="text-sm text-zinc-500">Encoded setter calldata (hex)</label>
                <textarea
                  value={submitData}
                  onChange={e => setSubmitData(e.target.value)}
                  placeholder="0x... (e.g. abi.encodeCall(setProtocolApproval, (addr, true)))"
                  rows={3}
                  className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-blue-500 font-mono"
                />
              </div>
              <button
                onClick={() => {
                  const changeId = submitChangeId.startsWith('0x') && submitChangeId.length === 66
                    ? submitChangeId as `0x${string}`
                    : keccak256(toBytes(submitChangeId)) as `0x${string}`;
                  submitWrite({
                    address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'submitChange',
                    args: [changeId, submitData as `0x${string}`],
                  });
                }}
                disabled={!submitChangeId || !submitData || submitPending || submitConfirming}
                className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-medium text-sm"
              >
                {submitPending || submitConfirming ? 'Submitting...' : 'Submit Change'}
              </button>
            </ActionCard>
          )}

          {activeAction === 'finalize' && (
            <ActionCard title="Finalize Change">
              <p className="text-xs text-zinc-500">
                Finalize a change after its timelock has expired. Can be called by anyone.
              </p>
              <div>
                <label className="text-sm text-zinc-500">Change ID (bytes32)</label>
                <input
                  value={finalizeChangeId}
                  onChange={e => setFinalizeChangeId(e.target.value)}
                  placeholder="0x..."
                  className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                onClick={() => finalizeWrite({
                  address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'finalizeChange',
                  args: [finalizeChangeId as `0x${string}`],
                })}
                disabled={!finalizeChangeId || finalizePending || finalizeConfirming}
                className="w-full py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-medium text-sm"
              >
                {finalizePending || finalizeConfirming ? 'Finalizing...' : 'Finalize Change'}
              </button>
            </ActionCard>
          )}

          {activeAction === 'revoke' && (
            <ActionCard title="Revoke Change">
              <p className="text-xs text-zinc-500">
                Revoke a pending change. Guardian can veto any proposed change. Owner can cancel their own proposals.
              </p>
              <div>
                <label className="text-sm text-zinc-500">Change ID (bytes32)</label>
                <input
                  value={revokeChangeId}
                  onChange={e => setRevokeChangeId(e.target.value)}
                  placeholder="0x..."
                  className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                onClick={() => revokeWrite({
                  address: CONTRACTS.policy, abi: POLICY_ABI, functionName: 'revokeChange',
                  args: [revokeChangeId as `0x${string}`],
                })}
                disabled={!revokeChangeId || revokePending || revokeConfirming}
                className="w-full py-2 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50 font-medium text-sm"
              >
                {revokePending || revokeConfirming ? 'Revoking...' : 'Revoke Change'}
              </button>
            </ActionCard>
          )}
        </div>
      )}

      {/* Known Addresses Reference */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6">
        <h3 className="font-semibold mb-3">Reference: Deployed Addresses</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm font-mono">
          <RefRow label="Policy" addr={CONTRACTS.policy} />
          <RefRow label="Vault" addr={CONTRACTS.vault} />
          <RefRow label="tUSDC" addr={CONTRACTS.usdc} />
          <RefRow label="MPC Wallet" addr={CONTRACTS.mpcWallet} />
          <RefRow label="Governance" addr={CONTRACTS.governance} />
        </div>
      </div>
    </div>
  );
}

function InfoCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4">
      <p className="text-sm text-zinc-500">{label}</p>
      <p className="text-lg font-mono mt-1">{value}</p>
    </div>
  );
}

function ActionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </div>
  );
}

function RefRow({ label, addr }: { label: string; addr: string }) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-zinc-500">{label}</span>
      <code className="text-zinc-300 text-xs">{addr}</code>
    </div>
  );
}
