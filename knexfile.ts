import type { Knex } from "knex"
import path from "path"

// Load .env.local when running CLI outside Docker (env vars may already be set in Docker/CI)
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { config } = require("dotenv")
  config({ path: path.resolve(process.cwd(), ".env.local") })
} catch {
  // dotenv is optional
}

function connection(): Knex.MySql2ConnectionConfig {
  const url = new URL(
    process.env.DATABASE_URL ?? "mysql://billtrax:billtrax@localhost:3306/billtrax"
  )
  return {
    host: url.hostname,
    port: parseInt(url.port) || 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
  }
}

const config: Knex.Config = {
  client: "mysql2",
  connection,
  migrations: {
    directory: path.resolve(process.cwd(), "migrations"),
    tableName: "knex_migrations",
    extension: "ts",
    loadExtensions: [".ts"],
  },
}

export default config
