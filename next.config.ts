import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The data room exports are read from disk by the seed route, so they must ship with it.
  outputFileTracingIncludes: {
    "/api/seed": ["./data/**/*"],
  },
};

export default nextConfig;
