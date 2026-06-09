/**
 * Integration tests for the Knex migration runner.
 * Requires a running MySQL instance (the 'mysql' compose service).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { pool, ensureDb, query, execute } from "./db"

beforeAll(async () => {
  await ensureDb()
}, 30_000)

afterAll(async () => {
  await pool.end()
})

describe("migrations", () => {
  it("creates knex_migrations tracking table", async () => {
    const rows = await query<{ TABLE_NAME: string }>(
      `SELECT TABLE_NAME FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'knex_migrations'`
    )
    expect(rows.length).toBe(1)
  })

  it("at least 13 migration files are recorded as applied", async () => {
    const rows = await query<{ name: string }>("SELECT name FROM knex_migrations ORDER BY id")
    expect(rows.length).toBeGreaterThanOrEqual(13)
  })

  it("creates all required tables", async () => {
    const rows = await query<{ TABLE_NAME: string }>(
      `SELECT TABLE_NAME FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE()
       ORDER BY TABLE_NAME`
    )
    const names = rows.map((r) => r.TABLE_NAME)
    const required = [
      "users", "bills", "bill_versions", "user_subscriptions", "notes", "bill_topics",
      "bill_sections", "section_diffs", "section_diff_items", "financial_changes",
      "committee_reports", "report_sections", "amendments", "press_releases",
      "section_classifications", "user_interest_areas", "shareable_links",
      "hearing_transcripts", "diff_summaries",
      "password_resets", "notification_log",
      "roll_call_votes", "member_votes",
      "members",
    ]
    for (const t of required) {
      expect(names, `expected table ${t}`).toContain(t)
    }
  })

  it("bills table has shared-catalog shape (no user_id)", async () => {
    const cols = await query<{ COLUMN_NAME: string }>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bills'`
    )
    const colNames = cols.map((c) => c.COLUMN_NAME)
    expect(colNames).not.toContain("user_id")
    expect(colNames).toContain("congress")
    expect(colNames).toContain("bill_type")
  })

  it("bill_versions has source and xml columns", async () => {
    const cols = await query<{ COLUMN_NAME: string }>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'bill_versions'`
    )
    const colNames = cols.map((c) => c.COLUMN_NAME)
    expect(colNames).toContain("source")
    expect(colNames).toContain("xml")
  })

  it("ensureDb() is idempotent — calling twice does not duplicate rows", async () => {
    await expect(ensureDb()).resolves.not.toThrow()
    const rows = await query<{ n: number }>("SELECT COUNT(*) AS n FROM knex_migrations")
    await expect(ensureDb()).resolves.not.toThrow()
    const rows2 = await query<{ n: number }>("SELECT COUNT(*) AS n FROM knex_migrations")
    expect(rows2[0].n).toBe(rows[0].n)
  })
})

describe("user_subscriptions unique constraint", () => {
  it("INSERT IGNORE prevents duplicate subscriptions", async () => {
    const userId = crypto.randomUUID()
    const billId = crypto.randomUUID()
    const uniq = `dbtest-${Date.now()}`
    const now = Date.now()

    await execute(
      "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
      [userId, `sub-test-${userId}@example.com`, "Test", "hash", now]
    )
    await execute(
      "INSERT INTO bills (id, number, title, congress, bill_type, created_at) VALUES (?,?,?,?,?,?)",
      [billId, uniq, "Test Bill", 119, "hr", now]
    )

    const subId1 = crypto.randomUUID()
    const subId2 = crypto.randomUUID()
    await execute(
      "INSERT INTO user_subscriptions (id, user_id, bill_id, created_at) VALUES (?,?,?,?)",
      [subId1, userId, billId, now]
    )
    await execute(
      "INSERT IGNORE INTO user_subscriptions (id, user_id, bill_id, created_at) VALUES (?,?,?,?)",
      [subId2, userId, billId, now]
    )

    const subs = await query<{ id: string }>(
      "SELECT id FROM user_subscriptions WHERE user_id = ? AND bill_id = ?",
      [userId, billId]
    )
    expect(subs.length).toBe(1)

    await execute("DELETE FROM user_subscriptions WHERE user_id = ?", [userId])
    await execute("DELETE FROM bills WHERE id = ?", [billId])
    await execute("DELETE FROM users WHERE id = ?", [userId])
  })
})
