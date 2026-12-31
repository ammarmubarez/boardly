import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite ships a WASM binary + data files that must not be bundled
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  poweredByHeader: false,
  // keep Next's dev-only "N" badge out of the sidebar's account block
  devIndicators: { position: "bottom-right" },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
