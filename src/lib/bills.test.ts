/**
 * Integration tests for the catalog + subscription data layer.
 * Requires a running MySQL instance (billtrax_test database).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest"
import { pool, ensureDb, execute, query } from "./db"
import {
  ingestCatalogBill,
  addVersionToCatalogBill,
  getCatalogBillById,
  getCatalogBills,
  subscribeUserToBill,
  unsubscribeUserFromBill,
  getSubscriptionForUser,
  getSubscribedBillsForUser,
  setBaselineVersion,
} from "./bills"

// Shared test state
const TEST_EMAIL_PREFIX = `bills-test-${Date.now()}`
let userId: string
let billId: string

beforeAll(async () => {
  await ensureDb()

  // Create a test user
  userId = crypto.randomUUID()
  await execute(
    "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
    [userId, `${TEST_EMAIL_PREFIX}@example.com`, "Test", "hash", Date.now()]
  )
}, 30_000)

afterAll(async () => {
  // Clean up test data
  await execute("DELETE FROM user_subscriptions WHERE user_id = ?", [userId])
  await execute("DELETE FROM users WHERE id = ?", [userId])
  await pool.end()
})

afterEach(async () => {
  // Clean up bills created during tests (cascade deletes versions + subscriptions)
  if (billId) {
    await execute("DELETE FROM bills WHERE id = ?", [billId])
    billId = ""
  }
})

describe("ingestCatalogBill", () => {
  it("creates a new catalog bill and returns its id", async () => {
    billId = await ingestCatalogBill({
      congress: 119,
      billType: "hr",
      number: "9001",
      title: "Test Bill One",
    })
    expect(typeof billId).toBe("string")

    const bill = await getCatalogBillById(billId)
    expect(bill?.title).toBe("Test Bill One")
  })

  it("is idempotent — calling twice returns the same id", async () => {
    billId = await ingestCatalogBill({
      congress: 119,
      billType: "hr",
      number: "9002",
      title: "Test Bill Two",
    })
    const billId2 = await ingestCatalogBill({
      congress: 119,
      billType: "hr",
      number: "9002",
      title: "Test Bill Two Updated",
    })
    expect(billId2).toBe(billId)
  })
})

describe("addVersionToCatalogBill", () => {
  it("adds a version and is idempotent", async () => {
    billId = await ingestCatalogBill({
      congress: 119,
      billType: "hr",
      number: "9003",
      title: "Test Bill Three",
    })

    const versionId = await addVersionToCatalogBill({
      billId,
      versionCode: "ih",
      label: "Introduced",
      text: "Some text",
    })

    const versionId2 = await addVersionToCatalogBill({
      billId,
      versionCode: "ih",
      label: "Introduced",
      text: "Different text",
    })

    expect(versionId2).toBe(versionId) // idempotent

    const versions = await query<{ version_code: string }>(
      "SELECT version_code FROM bill_versions WHERE bill_id = ?",
      [billId]
    )
    expect(versions.length).toBe(1)
  })
})

describe("getCatalogBills", () => {
  it("returns catalog bills without user context (bill must have at least one public version)", async () => {
    billId = await ingestCatalogBill({
      congress: 119,
      billType: "hr",
      number: "9004",
      title: "Anon Visible Bill",
    })
    // Add a public version so the WHERE EXISTS visibility filter allows this bill to
    // appear in the catalog (bills with no visible versions are excluded as empty shells).
    await addVersionToCatalogBill({
      billId,
      versionCode: "ih",
      label: "Introduced",
      text: "Anon visible text",
      source: "congress",
    })
    const bills = await getCatalogBills({ congress: 119, query: "9004" })
    expect(bills.some((b) => b.id === billId)).toBe(true)
  })
})

describe("subscribeUserToBill / unsubscribeUserFromBill", () => {
  it("subscribing twice is a no-op (no duplicate rows)", async () => {
    billId = await ingestCatalogBill({
      congress: 119,
      billType: "hr",
      number: "9005",
      title: "Sub Test",
    })

    await subscribeUserToBill(userId, billId)
    await subscribeUserToBill(userId, billId) // second call — should not throw

    const sub = await getSubscriptionForUser(userId, billId)
    expect(sub).not.toBeNull()
    expect(sub?.billId).toBe(billId)

    // Only 1 row
    const rows = await query<{ id: string }>(
      "SELECT id FROM user_subscriptions WHERE user_id = ? AND bill_id = ?",
      [userId, billId]
    )
    expect(rows.length).toBe(1)
  })

  it("unsubscribing removes the subscription but leaves the catalog bill", async () => {
    billId = await ingestCatalogBill({
      congress: 119,
      billType: "hr",
      number: "9006",
      title: "Unsub Test",
    })

    await subscribeUserToBill(userId, billId)
    await unsubscribeUserFromBill(userId, billId)

    const sub = await getSubscriptionForUser(userId, billId)
    expect(sub).toBeNull()

    // Bill still exists
    const bill = await getCatalogBillById(billId)
    expect(bill).not.toBeNull()
  })

  it("getSubscribedBillsForUser returns only that user's bills", async () => {
    billId = await ingestCatalogBill({
      congress: 119,
      billType: "hr",
      number: "9007",
      title: "My Bill",
    })

    const otherUserId = crypto.randomUUID()
    await execute(
      "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
      [otherUserId, `other-${Date.now()}@example.com`, "Other", "hash", Date.now()]
    )

    await subscribeUserToBill(userId, billId)

    const myBills = await getSubscribedBillsForUser(userId)
    const theirBills = await getSubscribedBillsForUser(otherUserId)

    expect(myBills.some((b) => b.id === billId)).toBe(true)
    expect(theirBills.some((b) => b.id === billId)).toBe(false)

    // Clean up other user
    await execute("DELETE FROM users WHERE id = ?", [otherUserId])
  })
})

describe("setBaselineVersion", () => {
  it("updates is_base exclusively — only one version is base after the call", async () => {
    billId = await ingestCatalogBill({
      congress: 119,
      billType: "hr",
      number: "9008",
      title: "Baseline Test",
    })
    const v1 = await addVersionToCatalogBill({ billId, versionCode: "ih", label: "Introduced" })
    const v2 = await addVersionToCatalogBill({ billId, versionCode: "rh", label: "Reported" })

    await setBaselineVersion(billId, v1)
    let bases = await query<{ id: string }>(
      "SELECT id FROM bill_versions WHERE bill_id = ? AND is_base = 1",
      [billId]
    )
    expect(bases.length).toBe(1)
    expect(bases[0].id).toBe(v1)

    await setBaselineVersion(billId, v2)
    bases = await query<{ id: string }>(
      "SELECT id FROM bill_versions WHERE bill_id = ? AND is_base = 1",
      [billId]
    )
    expect(bases.length).toBe(1)
    expect(bases[0].id).toBe(v2)
  })
})
