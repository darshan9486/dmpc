'use client';

import { useState, useEffect } from 'react';
import { useAccount, useReadContract } from 'wagmi';
import { CONTRACTS, VAULT_ABI, ERC20_ABI, MOCK_AAVE_ABI, formatUSDC, formatShares, shortenAddress } from '@/lib/contracts';

// Note: Curator actions (settleDeposit, settleRedeem, deploy to Aave) are MPC-signed.
// The browser wallet cannot sign these — they go through the send-tx CLI tool.
// This page is read-only for MPC wallet state + provides calldata generation.

export default function CuratorPage() {
  const [mounted, setMounted] = useState(false);
  const { address } = useAccount();
  const [activeTab, setActiveTab] = useState<'overview' | 'settle' | 'deploy'>('overview');

  useEffect(() => setMounted(true), []);

  // Vault reads
  const { data: totalAssets } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'totalAssets',
    query: { refetchInterval: 10000 },
  });
  const { data: totalShares } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'totalShares',
    query: { refetchInterval: 10000 },
  });
  const { data: epoch } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'epoch',
    query: { refetchInterval: 10000 },
  });
  const { data: safe } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'safe',
  });

  // MPC wallet balances
  const { data: mpcUsdcBalance } = useReadContract({
    address: CONTRACTS.usdc, abi: ERC20_ABI, functionName: 'balanceOf',
    args: [CONTRACTS.mpcWallet],
    query: { refetchInterval: 10000 },
  });

  // Aave deposits
  const { data: aaveDeposits } = useReadContract({
    address: '0x0000000000000000000000000000000000000000' as `0x${string}`, // placeholder - update with actual MockAave address
    abi: MOCK_AAVE_ABI,
    functionName: 'deposits',
    args: [CONTRACTS.mpcWallet, CONTRACTS.usdc],
    query: { enabled: false }, // disabled until we have the real address
  });

  // Settle calldata generators
  const [newTotalAssetsDeposit, setNewTotalAssetsDeposit] = useState('');
  const [newTotalAssetsRedeem, setNewTotalAssetsRedeem] = useState('');
  const [deployAmount, setDeployAmount] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');

  if (!mounted) return null;

  // Generate calldata for MPC signing
  function generateSettleDepositCalldata(): string {
    if (!newTotalAssetsDeposit) return '';
    const amount = BigInt(Math.round(parseFloat(newTotalAssetsDeposit) * 1e6));
    // settleDeposit(uint256) selector: first 4 bytes of keccak256("settleDeposit(uint256)")
    const selector = '0x47e7ef24'; // Will need to compute this properly
    const encoded = amount.toString(16).padStart(64, '0');
    return `${selector}${encoded}`;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Curator Dashboard</h1>
        <div className="flex items-center gap-2 text-sm text-zinc-500">
          <span>MPC Wallet:</span>
          <code className="text-zinc-300 bg-zinc-800 px-2 py-0.5 rounded text-xs">
            {shortenAddress(CONTRACTS.mpcWallet)}
          </code>
        </div>
      </div>

      {/* MPC Wallet Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <StatCard label="MPC tUSDC Balance" value={formatUSDC(mpcUsdcBalance as bigint)} />
        <StatCard label="Vault Total Assets" value={`${formatUSDC(totalAssets as bigint)} tUSDC`} />
        <StatCard label="Total Shares" value={formatShares(totalShares as bigint)} />
        <StatCard label="Epoch" value={epoch?.toString() ?? '0'} />
      </div>

      {/* Safe address verification */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 flex items-center justify-between">
        <div className="text-sm">
          <span className="text-zinc-500">Vault Safe: </span>
          <code className="text-zinc-300">{safe as string ?? 'Loading...'}</code>
        </div>
        <span className={`text-xs px-2 py-1 rounded ${
          safe === CONTRACTS.mpcWallet ? 'bg-emerald-900 text-emerald-400' : 'bg-red-900 text-red-400'
        }`}>
          {safe === CONTRACTS.mpcWallet ? 'MPC Linked' : 'Mismatch'}
        </span>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-zinc-800">
        {(['overview', 'settle', 'deploy'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-blue-500 text-white'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {tab === 'overview' ? 'Overview' : tab === 'settle' ? 'Settle Requests' : 'Deploy Assets'}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6">
            <h3 className="font-semibold mb-4">How Curator Operations Work</h3>
            <div className="space-y-3 text-sm text-zinc-400">
              <p>
                The MPC wallet ({shortenAddress(CONTRACTS.mpcWallet)}) is the vault&apos;s <code className="text-zinc-300">safe</code> role.
                All curator operations require MPC threshold signatures from 2-of-3 nodes.
              </p>
              <p>
                Since MPC signing happens server-side, this dashboard provides <strong className="text-zinc-300">read-only monitoring</strong> and
                <strong className="text-zinc-300"> calldata generation</strong>. Execute via the <code className="text-zinc-300">send-tx</code> CLI tool.
              </p>
              <div className="mt-4 p-3 rounded bg-zinc-800 font-mono text-xs">
                <p className="text-zinc-500"># Example: settle deposits with new NAV of 10000 USDC</p>
                <p>./send-tx {CONTRACTS.mpcWallet.slice(0, 10)}... {shortenAddress(CONTRACTS.vault)} &lt;calldata&gt;</p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6">
            <h3 className="font-semibold mb-3">Asset Allocation</h3>
            <div className="space-y-2">
              <AllocationRow
                label="MPC Wallet (idle)"
                value={formatUSDC(mpcUsdcBalance as bigint)}
                total={totalAssets as bigint}
                amount={mpcUsdcBalance as bigint}
              />
              <AllocationRow
                label="Deployed to Aave (mock)"
                value={formatUSDC(aaveDeposits as bigint)}
                total={totalAssets as bigint}
                amount={aaveDeposits as bigint}
              />
            </div>
          </div>
        </div>
      )}

      {activeTab === 'settle' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          {/* Settle Deposits */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
            <h3 className="font-semibold">Settle Deposits</h3>
            <p className="text-sm text-zinc-500">
              Process pending deposit requests. Transfers deposited assets to the MPC wallet and mints shares.
            </p>
            <div>
              <label className="text-sm text-zinc-500">New Total Assets (tUSDC)</label>
              <input
                type="number"
                placeholder="e.g. 10000"
                value={newTotalAssetsDeposit}
                onChange={e => setNewTotalAssetsDeposit(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500"
              />
            </div>
            {newTotalAssetsDeposit && (
              <CalldataBox
                label="settleDeposit calldata"
                walletId={CONTRACTS.mpcWallet}
                target={CONTRACTS.vault}
                functionSig="settleDeposit(uint256)"
                args={[BigInt(Math.round(parseFloat(newTotalAssetsDeposit) * 1e6)).toString()]}
              />
            )}
          </div>

          {/* Settle Redeems */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
            <h3 className="font-semibold">Settle Redeems</h3>
            <p className="text-sm text-zinc-500">
              Process pending redeem requests. Pulls assets from MPC wallet back to vault and burns shares.
            </p>
            <div>
              <label className="text-sm text-zinc-500">New Total Assets (tUSDC)</label>
              <input
                type="number"
                placeholder="e.g. 9000"
                value={newTotalAssetsRedeem}
                onChange={e => setNewTotalAssetsRedeem(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500"
              />
            </div>
            {newTotalAssetsRedeem && (
              <CalldataBox
                label="settleRedeem calldata"
                walletId={CONTRACTS.mpcWallet}
                target={CONTRACTS.vault}
                functionSig="settleRedeem(uint256)"
                args={[BigInt(Math.round(parseFloat(newTotalAssetsRedeem) * 1e6)).toString()]}
              />
            )}
          </div>
        </div>
      )}

      {activeTab === 'deploy' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          {/* Deploy to Aave */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
            <h3 className="font-semibold">Supply to Aave (Mock)</h3>
            <p className="text-sm text-zinc-500">
              Deploy idle tUSDC from MPC wallet into MockAavePool for yield.
            </p>
            <div>
              <label className="text-sm text-zinc-500">Amount (tUSDC)</label>
              <input
                type="number"
                placeholder="0.00"
                value={deployAmount}
                onChange={e => setDeployAmount(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500"
              />
              <p className="text-xs text-zinc-500 mt-1">
                MPC balance: {formatUSDC(mpcUsdcBalance as bigint)} tUSDC
              </p>
            </div>
            {deployAmount && (
              <div className="space-y-3">
                <CalldataBox
                  label="Step 1: approve tUSDC"
                  walletId={CONTRACTS.mpcWallet}
                  target={CONTRACTS.usdc}
                  functionSig="approve(address,uint256)"
                  args={['<aave-address>', BigInt(Math.round(parseFloat(deployAmount) * 1e6)).toString()]}
                />
                <CalldataBox
                  label="Step 2: supply to Aave"
                  walletId={CONTRACTS.mpcWallet}
                  target="<aave-address>"
                  functionSig="supply(address,uint256)"
                  args={[CONTRACTS.usdc, BigInt(Math.round(parseFloat(deployAmount) * 1e6)).toString()]}
                />
              </div>
            )}
          </div>

          {/* Withdraw from Aave */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
            <h3 className="font-semibold">Withdraw from Aave (Mock)</h3>
            <p className="text-sm text-zinc-500">
              Pull assets back from MockAavePool to MPC wallet.
            </p>
            <div>
              <label className="text-sm text-zinc-500">Amount (tUSDC)</label>
              <input
                type="number"
                placeholder="0.00"
                value={withdrawAmount}
                onChange={e => setWithdrawAmount(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500"
              />
            </div>
            {withdrawAmount && (
              <CalldataBox
                label="withdraw from Aave"
                walletId={CONTRACTS.mpcWallet}
                target="<aave-address>"
                functionSig="withdraw(address,uint256)"
                args={[CONTRACTS.usdc, BigInt(Math.round(parseFloat(withdrawAmount) * 1e6)).toString()]}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4">
      <p className="text-sm text-zinc-500">{label}</p>
      <p className="text-xl font-mono font-semibold mt-1">{value}</p>
    </div>
  );
}

function AllocationRow({ label, value, total, amount }: {
  label: string; value: string; total: bigint | undefined; amount: bigint | undefined;
}) {
  const pct = total && amount ? Number((amount * 100n) / (total || 1n)) : 0;
  return (
    <div className="flex items-center justify-between py-2">
      <div className="flex items-center gap-3">
        <div className="w-2 h-2 rounded-full bg-blue-500" />
        <span className="text-sm">{label}</span>
      </div>
      <div className="text-right">
        <span className="font-mono text-sm">{value} tUSDC</span>
        <span className="text-zinc-500 text-xs ml-2">({pct}%)</span>
      </div>
    </div>
  );
}

function CalldataBox({ label, walletId, target, functionSig, args }: {
  label: string; walletId: string; target: string; functionSig: string; args: string[];
}) {
  const [copied, setCopied] = useState(false);

  // Generate the cast command
  const castCmd = `cast calldata "${functionSig}" ${args.join(' ')}`;
  const sendTxCmd = `# Generate calldata:\n${castCmd}\n\n# Then send via MPC:\n./send-tx <wallet-id> ${target} <calldata-hex>`;

  function copy() {
    navigator.clipboard.writeText(sendTxCmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="rounded bg-zinc-800 p-3 space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-xs text-zinc-500">{label}</span>
        <button onClick={copy} className="text-xs text-blue-400 hover:text-blue-300">
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <pre className="text-xs font-mono text-zinc-300 whitespace-pre-wrap break-all">{sendTxCmd}</pre>
    </div>
  );
}
