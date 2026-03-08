import { http } from 'wagmi';
import { baseSepolia } from 'wagmi/chains';
import { getDefaultConfig } from '@rainbow-me/rainbowkit';

export const config = getDefaultConfig({
  appName: 'DMPC Vault Manager',
  projectId: 'dmpc-vault-local', // WalletConnect project ID (use a real one for production)
  chains: [baseSepolia],
  transports: {
    [baseSepolia.id]: http('https://base-sepolia.infura.io/v3/fc1a97e4a1a446d595f3711f1a9679dc'),
  },
  ssr: true,
});
