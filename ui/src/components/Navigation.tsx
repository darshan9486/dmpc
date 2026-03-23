'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ConnectButton } from '@rainbow-me/rainbowkit';

const NAV_ITEMS = [
  { href: '/', label: 'Vault' },
  { href: '/curator', label: 'Curator' },
  { href: '/policy', label: 'Policy' },
  { href: '/docs', label: 'Overview' },
  { href: '/docs/protocol', label: 'Protocol Guide' },
  { href: '/v2', label: 'v2' },
];

export function Navigation() {
  const pathname = usePathname();

  return (
    <nav className="border-b border-zinc-800 bg-zinc-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <div className="flex items-center gap-8">
            <Link href="/" className="text-lg font-semibold text-white tracking-tight">
              DMPC
            </Link>
            <div className="flex gap-1">
              {NAV_ITEMS.map(item => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                    pathname === item.href
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-800/50'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-xs text-zinc-500">Base Sepolia</span>
            <ConnectButton accountStatus="address" chainStatus="none" showBalance={false} />
          </div>
        </div>
      </div>
    </nav>
  );
}
