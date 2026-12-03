import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite ships a WASM binary + data files that must not be bundled
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  poweredByHeader: false,
  // keep Next's dev-only "N" badge out of the sidebar's account block
  devIndicators: { position: "bottom-right" },
};

export default config;
