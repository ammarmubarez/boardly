import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite ships a WASM binary + data files that must not be bundled
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  poweredByHeader: false,
};

export default config;
