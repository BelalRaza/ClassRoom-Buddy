import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The doubt button lives bottom-left (hosting badges take bottom-right on the live site),
  // so keep the dev-only Next.js indicator out of its way.
  devIndicators: { position: "bottom-right" },
};

export default nextConfig;
