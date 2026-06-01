/** @type {import('next').NextConfig} */
const path = require('path');

// The Next.js server proxies /api/* to the API Gateway. In local dev this is
// http://localhost:3000; in Docker/k8s/Render it's the gateway's service URL,
// set via API_GATEWAY_URL. Proxying server-side means the browser only ever
// talks to the frontend origin — no CORS, no hard-coded backend hostnames.
const API_GATEWAY_URL = process.env.API_GATEWAY_URL || 'http://localhost:3000';

const nextConfig = {
  // Emit a self-contained server bundle for a tiny production Docker image.
  output: 'standalone',
  // Pin the file-tracing root to this folder so the standalone output is
  // never nested under a detected monorepo root — server.js always lands at
  // .next/standalone/server.js, in both local and Docker builds. (Next 14.2
  // keeps this under `experimental`.)
  experimental: {
    outputFileTracingRoot: path.join(__dirname),
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${API_GATEWAY_URL}/api/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
