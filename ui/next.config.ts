import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/vault/:path*',
        destination: 'http://localhost:8420/api/:path*',
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Build-Time', value: new Date().toISOString() },
        ],
      },
    ];
  },
};

export default nextConfig;
