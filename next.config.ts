import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  output: "standalone",

  // NOTE: Next 16 removed ESLint-during-build (and the `next lint` command).
  // Linting now runs as a dedicated CI job (eslint flat config + `eslint .`),
  // see .github/workflows/ci.yml — there is no eslint key in next.config.

  // knex's migration loader uses dynamic require() to load .ts migration files
  // at runtime via ts-node. Webpack can't statically analyze these requires and
  // creates empty contexts that break at runtime. Marking knex as external tells
  // Next.js to pass require('knex') through to Node.js's native module system
  // instead of bundling it, which lets ts-node's require hooks work correctly.
  serverExternalPackages: ["knex"],

  async redirects() {
    return [
      {
        source: "/appropriations",
        destination: "/money#regular-appropriations",
        permanent: true,
      },
    ]
  },

  // knex bundles optional drivers for every DB it supports.
  // Tell webpack to treat them as empty modules so the build doesn't fail
  // when they aren't installed (we only use mysql2).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  webpack(config: any) {
    config.resolve ??= {}
    config.resolve.fallback = {
      ...(config.resolve.fallback ?? {}),
      oracledb: false,
      "pg-native": false,
      "pg-query-stream": false,
      sqlite3: false,
      "better-sqlite3": false,
      tedious: false,
      mysql: false,
    }
    return config
  },
}

export default nextConfig
