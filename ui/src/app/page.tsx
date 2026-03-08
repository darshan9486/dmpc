'use client';

import { useState, useEffect } from 'react';
import { useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt } from 'wagmi';
import { parseUnits } from 'viem';
import Link from 'next/link';
import { CONTRACTS, VAULT_ABI, ERC20_ABI, formatUSDC, formatShares, formatSharePrice } from '@/lib/contracts';

export default function VaultPage() {
  const [mounted, setMounted] = useState(false);
  const { address, isConnected } = useAccount();
  const [depositAmount, setDepositAmount] = useState('');
  const [redeemAmount, setRedeemAmount] = useState('');

  useEffect(() => setMounted(true), []);

  // Vault state
  const { data: totalAssets } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'totalAssets',
    query: { refetchInterval: 10000 },
  });
  const { data: totalShares } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'totalShares',
    query: { refetchInterval: 10000 },
  });
  const { data: sharePrice } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'sharePrice',
    query: { refetchInterval: 10000 },
  });
  const { data: epoch } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'epoch',
    query: { refetchInterval: 10000 },
  });

  // User state
  const { data: userShares } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'shares',
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 10000 },
  });
  const { data: pendingDeposit } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'pendingDeposits',
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 10000 },
  });
  const { data: pendingRedeem } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'pendingRedeems',
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 10000 },
  });
  const { data: claimableShares } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'claimableShares',
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 10000 },
  });
  const { data: claimableAssets } = useReadContract({
    address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'claimableAssets',
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 10000 },
  });
  const { data: usdcBalance } = useReadContract({
    address: CONTRACTS.usdc, abi: ERC20_ABI, functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 10000 },
  });
  const { data: usdcAllowance } = useReadContract({
    address: CONTRACTS.usdc, abi: ERC20_ABI, functionName: 'allowance',
    args: address ? [address, CONTRACTS.vault] : undefined,
    query: { enabled: !!address, refetchInterval: 10000 },
  });

  // Write contracts
  const { writeContract: approve, data: approveTxHash, isPending: isApproving } = useWriteContract();
  const { writeContract: deposit, data: depositTxHash, isPending: isDepositing } = useWriteContract();
  const { writeContract: redeem, data: redeemTxHash, isPending: isRedeeming } = useWriteContract();
  const { writeContract: claimSharesFn, data: claimSharesTxHash, isPending: isClaimingShares } = useWriteContract();
  const { writeContract: claimAssetsFn, data: claimAssetsTxHash, isPending: isClaimingAssets } = useWriteContract();
  const { writeContract: mint, data: mintTxHash, isPending: isMinting } = useWriteContract();

  // Wait for receipts
  const { isLoading: isApproveConfirming } = useWaitForTransactionReceipt({ hash: approveTxHash });
  const { isLoading: isDepositConfirming } = useWaitForTransactionReceipt({ hash: depositTxHash });
  const { isLoading: isRedeemConfirming } = useWaitForTransactionReceipt({ hash: redeemTxHash });
  const { isLoading: isClaimSharesConfirming } = useWaitForTransactionReceipt({ hash: claimSharesTxHash });
  const { isLoading: isClaimAssetsConfirming } = useWaitForTransactionReceipt({ hash: claimAssetsTxHash });
  const { isLoading: isMintConfirming } = useWaitForTransactionReceipt({ hash: mintTxHash });

  if (!mounted) return null;

  const depositAmountParsed = depositAmount ? parseUnits(depositAmount, 6) : 0n;
  const needsApproval = depositAmountParsed > 0n && (usdcAllowance ?? 0n) < depositAmountParsed;

  function handleDeposit() {
    if (!depositAmount) return;
    const amount = parseUnits(depositAmount, 6);
    if (needsApproval) {
      approve({
        address: CONTRACTS.usdc, abi: ERC20_ABI, functionName: 'approve',
        args: [CONTRACTS.vault, amount],
      });
    } else {
      deposit({
        address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'requestDeposit',
        args: [amount],
      });
    }
  }

  function handleRedeem() {
    if (!redeemAmount) return;
    const amount = parseUnits(redeemAmount, 6);
    redeem({
      address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'requestRedeem',
      args: [amount],
    });
  }

  function handleMintTestUSDC() {
    if (!address) return;
    mint({
      address: CONTRACTS.usdc, abi: ERC20_ABI, functionName: 'mint',
      args: [address, parseUnits('10000', 6)],
    });
  }

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div className="rounded-xl border border-zinc-800 bg-gradient-to-br from-zinc-900 via-zinc-900 to-blue-950/30 p-8 space-y-4">
        <h1 className="text-3xl font-bold tracking-tight">
          Decentralized MPC Vault Infrastructure
        </h1>
        <p className="text-zinc-400 max-w-3xl text-lg leading-relaxed">
          Non-custodial, smart-contract-governed vaults powered by threshold MPC.
          No single party can access funds. Any yield source, any chain, any strategy &mdash;
          governed by an on-chain policy contract.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <FeatureCard
            title="Provably Non-Custodial"
            description="2-of-3 threshold MPC signing. The full private key never exists anywhere. No provider with recovery powers. No single point of compromise."
          />
          <FeatureCard
            title="Any Strategy, Any Chain"
            description="The MPC wallet is a standard EOA. It can interact with any DeFi protocol without per-protocol adapters. Add a new yield source with one governance tx."
          />
          <FeatureCard
            title="On-Chain Policy Enforcement"
            description="Protocol whitelists, function-level permissions, spending limits, and 48h timelocked governance. Every transaction validated by the EVM."
          />
        </div>
        <div className="flex gap-3 pt-2">
          <Link href="/docs" className="text-sm text-blue-400 hover:text-blue-300 underline underline-offset-4">
            Read the full overview
          </Link>
          <span className="text-zinc-700">|</span>
          <Link href="/docs/protocol" className="text-sm text-blue-400 hover:text-blue-300 underline underline-offset-4">
            Protocol guide
          </Link>
        </div>
      </div>

      {/* Vault Stats */}
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">Vault</h2>
        <span className="text-sm text-zinc-500">Epoch {epoch?.toString() ?? '0'}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Total Assets" value={`${formatUSDC(totalAssets as bigint)} tUSDC`} />
        <StatCard label="Total Shares" value={formatShares(totalShares as bigint)} />
        <StatCard label="Share Price" value={formatSharePrice(sharePrice as bigint)} />
      </div>

      {!isConnected ? (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-8 text-center">
          <p className="text-zinc-400">Connect your wallet to interact with the vault.</p>
        </div>
      ) : (
        <>
          {/* User Position */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
            <h2 className="text-lg font-semibold">Your Position</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
              <div>
                <p className="text-zinc-500">tUSDC Balance</p>
                <p className="font-mono">{formatUSDC(usdcBalance as bigint)}</p>
              </div>
              <div>
                <p className="text-zinc-500">Vault Shares</p>
                <p className="font-mono">{formatShares(userShares as bigint)}</p>
              </div>
              <div>
                <p className="text-zinc-500">Pending Deposit</p>
                <p className="font-mono">{formatUSDC(pendingDeposit as bigint)}</p>
              </div>
              <div>
                <p className="text-zinc-500">Pending Redeem</p>
                <p className="font-mono">{formatShares(pendingRedeem as bigint)}</p>
              </div>
            </div>
          </div>

          {/* Claimable */}
          {((claimableShares as bigint) > 0n || (claimableAssets as bigint) > 0n) && (
            <div className="rounded-lg border border-emerald-900 bg-emerald-950/30 p-6 space-y-3">
              <h2 className="text-lg font-semibold text-emerald-400">Claimable</h2>
              <div className="flex gap-4">
                {(claimableShares as bigint) > 0n && (
                  <button
                    onClick={() => claimSharesFn({
                      address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'claimShares',
                    })}
                    disabled={isClaimingShares || isClaimSharesConfirming}
                    className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-medium"
                  >
                    {isClaimingShares || isClaimSharesConfirming ? 'Claiming...' : `Claim ${formatShares(claimableShares as bigint)} Shares`}
                  </button>
                )}
                {(claimableAssets as bigint) > 0n && (
                  <button
                    onClick={() => claimAssetsFn({
                      address: CONTRACTS.vault, abi: VAULT_ABI, functionName: 'claimAssets',
                    })}
                    disabled={isClaimingAssets || isClaimAssetsConfirming}
                    className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-medium"
                  >
                    {isClaimingAssets || isClaimAssetsConfirming ? 'Claiming...' : `Claim ${formatUSDC(claimableAssets as bigint)} tUSDC`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Deposit / Redeem */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {/* Deposit */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
              <h2 className="text-lg font-semibold">Deposit</h2>
              <div>
                <label className="text-sm text-zinc-500">Amount (tUSDC)</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={depositAmount}
                  onChange={e => setDepositAmount(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500"
                />
                <p className="text-xs text-zinc-500 mt-1">
                  Balance: {formatUSDC(usdcBalance as bigint)} tUSDC
                </p>
              </div>
              <button
                onClick={handleDeposit}
                disabled={!depositAmount || isApproving || isDepositing || isApproveConfirming || isDepositConfirming}
                className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-medium text-sm"
              >
                {isApproving || isApproveConfirming
                  ? 'Approving...'
                  : isDepositing || isDepositConfirming
                    ? 'Depositing...'
                    : needsApproval
                      ? 'Approve tUSDC'
                      : 'Request Deposit'
                }
              </button>
            </div>

            {/* Redeem */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-6 space-y-4">
              <h2 className="text-lg font-semibold">Redeem</h2>
              <div>
                <label className="text-sm text-zinc-500">Shares to Redeem</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={redeemAmount}
                  onChange={e => setRedeemAmount(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:border-blue-500"
                />
                <p className="text-xs text-zinc-500 mt-1">
                  Your shares: {formatShares(userShares as bigint)}
                </p>
              </div>
              <button
                onClick={handleRedeem}
                disabled={!redeemAmount || isRedeeming || isRedeemConfirming}
                className="w-full py-2 rounded bg-orange-600 hover:bg-orange-500 disabled:opacity-50 font-medium text-sm"
              >
                {isRedeeming || isRedeemConfirming ? 'Redeeming...' : 'Request Redeem'}
              </button>
            </div>
          </div>

          {/* Testnet Faucet */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-zinc-400">Testnet Faucet</p>
              <p className="text-xs text-zinc-500">Mint 10,000 tUSDC for testing</p>
            </div>
            <button
              onClick={handleMintTestUSDC}
              disabled={isMinting || isMintConfirming}
              className="px-4 py-2 rounded bg-zinc-700 hover:bg-zinc-600 disabled:opacity-50 text-sm"
            >
              {isMinting || isMintConfirming ? 'Minting...' : 'Mint tUSDC'}
            </button>
          </div>
        </>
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

function FeatureCard({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-lg border border-zinc-700/50 bg-zinc-800/30 p-4 space-y-2">
      <h3 className="font-semibold text-sm text-white">{title}</h3>
      <p className="text-xs text-zinc-400 leading-relaxed">{description}</p>
    </div>
  );
}
