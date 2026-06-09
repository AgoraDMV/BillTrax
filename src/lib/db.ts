import mysql from "mysql2/promise"
import type { PoolConnection, ResultSetHeader } from "mysql2/promise"
import Knex from "knex"
import path from "path"

// ---------------------------------------------------------------------------
// MySQL connection pool — singleton across Next.js HMR cycles
// ---------------------------------------------------------------------------
const globalForDb = globalThis as typeof globalThis & {
  _pool?: mysql.Pool
  _knex?: Knex.Knex
  _dbInitialized?: boolean
  _dbInitPromise?: Promise<void>
}

function dbConfig() {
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

if (!globalForDb._pool) {
  globalForDb._pool = mysql.createPool({
    ...dbConfig(),
    waitForConnections: true,
    connectionLimit: 10,
    charset: "utf8mb4",
    // Return DATE columns as "YYYY-MM-DD" strings, not JS Date objects.
    // Congressional dates are Eastern calendar dates with no time component;
    // materialising them as UTC-midnight Date objects causes timezone drift.
    // DATETIME columns (created_at, version dates) are unaffected.
    dateStrings: ["DATE"],
    // Set DATABASE_SSL=require for managed MySQL providers that require TLS.
    // Local Docker dev leaves this unset; no code change needed when switching envs.
    ...(process.env.DATABASE_SSL === "require" && {
      ssl: { rejectUnauthorized: true },
    }),
  })
  globalForDb._dbInitialized = false
}

export const pool = globalForDb._pool!

// ---------------------------------------------------------------------------
// Knex instance — used only for running migrations
// ---------------------------------------------------------------------------
function getKnex(): Knex.Knex {
  if (!globalForDb._knex) {
    // Register ts-node so Knex's require()-based migration loader can handle .ts files.
    // Uses a dedicated tsconfig (CommonJS module, node resolution) that is compatible
    // with Knex's require() loader and avoids conflicts with Next.js's bundler settings.
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require("ts-node").register({
        transpileOnly: true,
        project: path.join(process.cwd(), "tsconfig.migrations.json"),
      })
    } catch {
      // ts-node unavailable in production builds — migrations must be pre-compiled .js
    }

    globalForDb._knex = Knex({
      client: "mysql2",
      connection: dbConfig,
      migrations: {
        directory: path.join(process.cwd(), "migrations"),
        tableName: "knex_migrations",
        loadExtensions: [".ts", ".js"],
      },
    })
  }
  return globalForDb._knex!
}

// ---------------------------------------------------------------------------
// Query helpers (raw mysql2 — no Knex query builder in hot paths)
// ---------------------------------------------------------------------------
export async function query<T = unknown>(sql: string, params?: unknown[]): Promise<T[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [rows] = await pool.execute(sql, params as any)
  return rows as T[]
}

export async function queryOne<T = unknown>(
  sql: string,
  params?: unknown[]
): Promise<T | null> {
  const rows = await query<T>(sql, params)
  return rows[0] ?? null
}

export async function execute(sql: string, params?: unknown[]): Promise<ResultSetHeader> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [result] = await pool.execute(sql, params as any)
  return result as ResultSetHeader
}

export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>
): Promise<T> {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const result = await fn(conn)
    await conn.commit()
    return result
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

// ---------------------------------------------------------------------------
// ensureDb — runs pending Knex migrations once per process, then is a no-op.
// Serialized with a MySQL advisory lock so concurrent test workers don't race.
// ---------------------------------------------------------------------------
async function runMigrations(): Promise<void> {
  // Advisory lock prevents concurrent migration runs (e.g. parallel Vitest workers).
  const conn = await pool.getConnection()
  try {
    await conn.execute("SELECT GET_LOCK('billtrax_migrations', 30)")
    try {
      await getKnex().migrate.latest()
    } finally {
      await conn.execute("SELECT RELEASE_LOCK('billtrax_migrations')")
    }
  } finally {
    conn.release()
  }
}

export async function ensureDb(): Promise<void> {
  // During `next build`, pages (incl. /_not-found) are prerendered through the
  // root layout, which awaits ensureDb(). Running migrations at build time would
  // force the build to reach a live DB and load ts-node — fragile and unnecessary.
  // Migrations run at runtime (first request) and explicitly via `npm run db:migrate`.
  if (process.env.NEXT_PHASE === "phase-production-build") return
  if (globalForDb._dbInitialized) return
  if (!globalForDb._dbInitPromise) {
    globalForDb._dbInitPromise = runMigrations()
  }
  await globalForDb._dbInitPromise
  globalForDb._dbInitialized = true
}
