import Database from "better-sqlite3"
import path from "path"

const DB_PATH = process.env.DATABASE_URL
  ? path.resolve(process.cwd(), process.env.DATABASE_URL)
  : path.resolve(process.cwd(), "billtrax.db")

// Singleton pattern to survive Next.js HMR
const globalForDb = globalThis as typeof globalThis & { _db?: InstanceType<typeof Database> }

if (!globalForDb._db) {
  globalForDb._db = new Database(DB_PATH)
  globalForDb._db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id           TEXT PRIMARY KEY,
      email        TEXT UNIQUE NOT NULL,
      name         TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at   INTEGER NOT NULL
    )
  `)
}

export const db = globalForDb._db
