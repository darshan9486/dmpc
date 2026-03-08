// Deployed contract addresses on Base Sepolia
export const CONTRACTS = {
  policy: '0x0fd5754a2Ea7725B3Ba9cFCfA3Fd214443545335' as `0x${string}`,
  vault: '0x552e7b6aC27f8Ae84f51BA383B638289ff02187b' as `0x${string}`,
  usdc: '0x28b45A4930a2C1510EAa7380950851AcB12c62D1' as `0x${string}`,
  mpcWallet: '0x4bb727b5c7402c36f3e51640966550525d942156' as `0x${string}`,
  governance: '0x95D6aB2E0426740f967de1E064E33D658dfaB49F' as `0x${string}`,
} as const;

export const VAULT_ABI = [
  // Views
  { type: 'function', name: 'name', inputs: [], outputs: [{ type: 'string' }], stateMutability: 'view' },
  { type: 'function', name: 'symbol', inputs: [], outputs: [{ type: 'string' }], stateMutability: 'view' },
  { type: 'function', name: 'totalAssets', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'totalShares', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'epoch', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'safe', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' },
  { type: 'function', name: 'admin', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' },
  { type: 'function', name: 'valuationManager', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' },
  { type: 'function', name: 'sharePrice', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'shares', inputs: [{ name: 'user', type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'pendingDeposits', inputs: [{ name: 'user', type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'pendingRedeems', inputs: [{ name: 'user', type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'claimableShares', inputs: [{ name: 'user', type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'claimableAssets', inputs: [{ name: 'user', type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'underlying', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' },
  // User actions
  { type: 'function', name: 'requestDeposit', inputs: [{ name: 'assets', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'requestRedeem', inputs: [{ name: '_shares', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'claimShares', inputs: [], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'claimAssets', inputs: [], outputs: [], stateMutability: 'nonpayable' },
  // Safe actions
  { type: 'function', name: 'settleDeposit', inputs: [{ name: '_newTotalAssets', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'settleRedeem', inputs: [{ name: '_newTotalAssets', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' },
  // Events
  { type: 'event', name: 'DepositRequested', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'assets', type: 'uint256' }, { name: 'epoch', type: 'uint256' }] },
  { type: 'event', name: 'RedeemRequested', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'shares', type: 'uint256' }, { name: 'epoch', type: 'uint256' }] },
  { type: 'event', name: 'DepositSettled', inputs: [{ name: 'epoch', type: 'uint256' }, { name: 'totalAssets', type: 'uint256' }, { name: 'depositorCount', type: 'uint256' }] },
  { type: 'event', name: 'RedeemSettled', inputs: [{ name: 'epoch', type: 'uint256' }, { name: 'totalAssets', type: 'uint256' }, { name: 'redeemerCount', type: 'uint256' }] },
  { type: 'event', name: 'SharesClaimed', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'shares', type: 'uint256' }] },
  { type: 'event', name: 'AssetsClaimed', inputs: [{ name: 'user', type: 'address', indexed: true }, { name: 'assets', type: 'uint256' }] },
] as const;

export const POLICY_ABI = [
  // Views
  { type: 'function', name: 'owner', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' },
  { type: 'function', name: 'guardian', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' },
  { type: 'function', name: 'vaultAddress', inputs: [], outputs: [{ type: 'address' }], stateMutability: 'view' },
  { type: 'function', name: 'initialized', inputs: [], outputs: [{ type: 'bool' }], stateMutability: 'view' },
  { type: 'function', name: 'maxTransactionValue', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'dailySpendLimit', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'dailySpent', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'lastSpendReset', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'timelockDuration', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'approvedProtocols', inputs: [{ name: 'protocol', type: 'address' }], outputs: [{ type: 'bool' }], stateMutability: 'view' },
  { type: 'function', name: 'approvedFunctions', inputs: [{ name: 'protocol', type: 'address' }, { name: 'selector', type: 'bytes4' }], outputs: [{ type: 'bool' }], stateMutability: 'view' },
  { type: 'function', name: 'approvedTokens', inputs: [{ name: 'token', type: 'address' }], outputs: [{ type: 'bool' }], stateMutability: 'view' },
  { type: 'function', name: 'canExecute', inputs: [{ name: 'target', type: 'address' }, { name: 'data', type: 'bytes' }, { name: 'value', type: 'uint256' }], outputs: [{ type: 'bool' }], stateMutability: 'view' },
  { type: 'function', name: 'pendingChanges', inputs: [{ name: 'changeId', type: 'bytes32' }], outputs: [{ name: 'data', type: 'bytes' }, { name: 'executeAfter', type: 'uint256' }, { name: 'exists', type: 'bool' }], stateMutability: 'view' },
  // Owner: submit changes (timelocked)
  { type: 'function', name: 'submitChange', inputs: [{ name: 'changeId', type: 'bytes32' }, { name: 'data', type: 'bytes' }], outputs: [], stateMutability: 'nonpayable' },
  // Anyone: finalize after timelock
  { type: 'function', name: 'finalizeChange', inputs: [{ name: 'changeId', type: 'bytes32' }], outputs: [], stateMutability: 'nonpayable' },
  // Guardian or owner: revoke pending change
  { type: 'function', name: 'revokeChange', inputs: [{ name: 'changeId', type: 'bytes32' }], outputs: [], stateMutability: 'nonpayable' },
  // Policy setters (only callable via timelock finalization)
  { type: 'function', name: 'setProtocolApproval', inputs: [{ name: 'protocol', type: 'address' }, { name: 'approved', type: 'bool' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'setFunctionApproval', inputs: [{ name: 'protocol', type: 'address' }, { name: 'selector', type: 'bytes4' }, { name: 'approved', type: 'bool' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'setTokenApproval', inputs: [{ name: 'token', type: 'address' }, { name: 'approved', type: 'bool' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'setLimits', inputs: [{ name: '_maxTxValue', type: 'uint256' }, { name: '_dailyLimit', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'setVaultAddress', inputs: [{ name: '_vault', type: 'address' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'setTimelockDuration', inputs: [{ name: '_duration', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'transferOwnership', inputs: [{ name: 'newOwner', type: 'address' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'transferGuardian', inputs: [{ name: 'newGuardian', type: 'address' }], outputs: [], stateMutability: 'nonpayable' },
  // Events
  { type: 'event', name: 'ProtocolApproved', inputs: [{ name: 'protocol', type: 'address', indexed: true }, { name: 'approved', type: 'bool' }] },
  { type: 'event', name: 'FunctionApproved', inputs: [{ name: 'protocol', type: 'address', indexed: true }, { name: 'selector', type: 'bytes4' }, { name: 'approved', type: 'bool' }] },
  { type: 'event', name: 'TokenApproved', inputs: [{ name: 'token', type: 'address', indexed: true }, { name: 'approved', type: 'bool' }] },
  { type: 'event', name: 'ChangeSubmitted', inputs: [{ name: 'changeId', type: 'bytes32', indexed: true }, { name: 'executeAfter', type: 'uint256' }, { name: 'data', type: 'bytes' }] },
  { type: 'event', name: 'ChangeFinalized', inputs: [{ name: 'changeId', type: 'bytes32', indexed: true }] },
  { type: 'event', name: 'ChangeRevoked', inputs: [{ name: 'changeId', type: 'bytes32', indexed: true }, { name: 'revokedBy', type: 'address' }] },
  { type: 'event', name: 'LimitsUpdated', inputs: [{ name: 'maxTxValue', type: 'uint256' }, { name: 'dailyLimit', type: 'uint256' }] },
  { type: 'event', name: 'OwnerTransferred', inputs: [{ name: 'oldOwner', type: 'address', indexed: true }, { name: 'newOwner', type: 'address', indexed: true }] },
  { type: 'event', name: 'GuardianTransferred', inputs: [{ name: 'oldGuardian', type: 'address', indexed: true }, { name: 'newGuardian', type: 'address', indexed: true }] },
  { type: 'event', name: 'TimelockUpdated', inputs: [{ name: 'oldDuration', type: 'uint256' }, { name: 'newDuration', type: 'uint256' }] },
  { type: 'event', name: 'Executed', inputs: [{ name: 'target', type: 'address', indexed: true }, { name: 'value', type: 'uint256' }, { name: 'selector', type: 'bytes4' }] },
] as const;

export const ERC20_ABI = [
  { type: 'function', name: 'name', inputs: [], outputs: [{ type: 'string' }], stateMutability: 'view' },
  { type: 'function', name: 'symbol', inputs: [], outputs: [{ type: 'string' }], stateMutability: 'view' },
  { type: 'function', name: 'decimals', inputs: [], outputs: [{ type: 'uint8' }], stateMutability: 'view' },
  { type: 'function', name: 'totalSupply', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'balanceOf', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'allowance', inputs: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'approve', inputs: [{ name: 'spender', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }], stateMutability: 'nonpayable' },
  { type: 'function', name: 'transfer', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }], stateMutability: 'nonpayable' },
  { type: 'function', name: 'transferFrom', inputs: [{ name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }], stateMutability: 'nonpayable' },
  { type: 'function', name: 'mint', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' },
] as const;

export const MOCK_AAVE_ABI = [
  { type: 'function', name: 'supply', inputs: [{ name: 'token', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'withdraw', inputs: [{ name: 'token', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [], stateMutability: 'nonpayable' },
  { type: 'function', name: 'balanceOf', inputs: [{ name: 'user', type: 'address' }, { name: 'token', type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'deposits', inputs: [{ name: 'user', type: 'address' }, { name: 'token', type: 'address' }], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
  { type: 'function', name: 'yieldBps', inputs: [], outputs: [{ type: 'uint256' }], stateMutability: 'view' },
] as const;

export function formatUSDC(value: bigint | undefined): string {
  if (!value) return '0.00';
  const num = Number(value) / 1e6;
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatShares(value: bigint | undefined): string {
  if (!value) return '0.00';
  const num = Number(value) / 1e6;
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export function formatSharePrice(value: bigint | undefined): string {
  if (!value) return '1.000000';
  const num = Number(value) / 1e18;
  return num.toFixed(6);
}

export function shortenAddress(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}
