import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pg", "snowflake-sdk"],
  poweredByHeader: false,
  devIndicators: false,
  experimental: { proxyClientMaxBodySize: "26mb" }, // the bill uploads take files up to 25 MB; Next cuts a request at 10 MB by default
  // renamed Cost Control pages: the query (site, dates, view) passes through, so old bookmarks keep their filters
  redirects: async () => [
    { source: "/functions/inward", destination: "/functions/inwards", permanent: false },
    { source: "/functions/merchandising", destination: "/functions/production", permanent: false },
  ],
};

export default nextConfig;
