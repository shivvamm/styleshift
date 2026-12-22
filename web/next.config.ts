import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Clothsy SDK is server-only. Keep it out of the client bundle entirely.
  serverExternalPackages: ["clothsy-ai"],
  // No ESLint config in this scaffold; don't let `next build` stop to ask.
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
