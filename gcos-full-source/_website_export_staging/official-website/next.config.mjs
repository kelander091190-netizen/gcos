/** @type {import('next').NextConfig} */
const upstream = process.env.API_UPSTREAM ?? 'http://127.0.0.1:3102';
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${upstream}/api/:path*` }];
  },
};
export default nextConfig;
