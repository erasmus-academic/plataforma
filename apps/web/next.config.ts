import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  // Enables forbidden() and app/forbidden.tsx (HTTP 403).
  experimental: { authInterrupts: true },
  transpilePackages: [
    "@ea/institutions",
    "@ea/catalog",
    "@ea/sources",
    "@ea/engine",
    "@ea/memory",
    "@ea/mobility",
    "@ea/collaboration",
    "@ea/tracking",
    "@ea/services",
    "@ea/identity",
    "@ea/audit",
    "@ea/notifications",
    "@ea/ai-port",
    "@ea/files",
    "@ea/jobs",
  ],
};

export default config;
