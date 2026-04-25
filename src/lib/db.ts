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
      id            TEXT PRIMARY KEY,
      email         TEXT UNIQUE NOT NULL,
      name          TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at    INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bills (
      id                TEXT PRIMARY KEY,
      user_id           TEXT NOT NULL REFERENCES users(id),
      number            TEXT NOT NULL,
      title             TEXT NOT NULL,
      short_title       TEXT,
      congress          INTEGER NOT NULL,
      chamber           TEXT NOT NULL,
      bill_type         TEXT NOT NULL,
      sponsor           TEXT,
      introduced        TEXT,
      status            TEXT NOT NULL DEFAULT 'Introduced',
      stage             TEXT NOT NULL DEFAULT 'introduced',
      summary           TEXT,
      related_bill_id   TEXT,
      prev_year_bill_id TEXT,
      created_at        INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bill_versions (
      id           TEXT PRIMARY KEY,
      bill_id      TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
      label        TEXT NOT NULL,
      version_code TEXT,
      date         TEXT,
      text         TEXT NOT NULL DEFAULT '',
      is_base      INTEGER NOT NULL DEFAULT 0,
      congress_url TEXT,
      created_at   INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notes (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id),
      bill_id    TEXT REFERENCES bills(id) ON DELETE SET NULL,
      title      TEXT NOT NULL,
      body       TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
  `)
}

export const db = globalForDb._db
