/**
 * Integration tests for the subscription API routes.
 * Requires a running MySQL instance (billtrax_test database).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import { pool, ensureDb, execute } from "@/lib/db"
import { ingestCatalogBill, getSubscriptionForUser } from "@/lib/bills"
import { NextRequest } from "next/server"
import { POST } from "./route"
import { DELETE } from "./[billId]/route"

// Mock auth so we can control userId in tests
vi.mock("@/../auth", () => ({
  auth: vi.fn(),
}))
import { auth } from "@/../auth"

const TEST_PREFIX = `sub-route-test-${Date.now()}`
let userId: string
let billId: string

beforeAll(async () => {
  await ensureDb()

  userId = crypto.randomUUID()
  await execute(
    "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
    [userId, `${TEST_PREFIX}@example.com`, "Sub Test User", "hash", Date.now()]
  )

  billId = await ingestCatalogBill({
    congress: 119,
    billType: "hr",
    number: "8888",
    title: "Subscription Route Test Bill",
  })

  ;(auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: userId } })
}, 30_000)

afterAll(async () => {
  await execute("DELETE FROM user_subscriptions WHERE user_id = ?", [userId])
  await execute("DELETE FROM bills WHERE id = ?", [billId])
  await execute("DELETE FROM users WHERE id = ?", [userId])
  await pool.end()
})

describe("POST /api/subscriptions", () => {
  it("subscribes user to a bill and returns 200", async () => {
    const req = new NextRequest("http://localhost/api/subscriptions", {
      method: "POST",
      body: JSON.stringify({ billId }),
      headers: { "Content-Type": "application/json" },
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.subscription).toBeTruthy()
    expect(body.subscription.billId).toBe(billId)
  })

  it("subscribing twice returns 200 with no duplicate row", async () => {
    const req = new NextRequest("http://localhost/api/subscriptions", {
      method: "POST",
      body: JSON.stringify({ billId }),
      headers: { "Content-Type": "application/json" },
    })
    // Second call — INSERT IGNORE ensures no duplicate
    const res = await POST(req)
    expect(res.status).toBe(200)

    const rows = await import("@/lib/db").then(({ query }) =>
      query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM user_subscriptions WHERE user_id = ? AND bill_id = ?",
        [userId, billId]
      )
    )
    expect(rows[0].cnt).toBe(1)
  })

  it("returns 400 when billId is missing", async () => {
    const req = new NextRequest("http://localhost/api/subscriptions", {
      method: "POST",
      body: JSON.stringify({}),
      headers: { "Content-Type": "application/json" },
    })
    const res = await POST(req)
    expect(res.status).toBe(400)
  })

  it("returns 401 when not authenticated", async () => {
    ;(auth as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null)
    const req = new NextRequest("http://localhost/api/subscriptions", {
      method: "POST",
      body: JSON.stringify({ billId }),
      headers: { "Content-Type": "application/json" },
    })
    const res = await POST(req)
    expect(res.status).toBe(401)
  })
})

describe("DELETE /api/subscriptions/[billId]", () => {
  it("unsubscribes user and leaves catalog bill intact", async () => {
    // Ensure subscribed first
    await import("@/lib/bills").then(({ subscribeUserToBill }) =>
      subscribeUserToBill(userId, billId)
    )

    const res = await DELETE(
      new NextRequest(`http://localhost/api/subscriptions/${billId}`, { method: "DELETE" }),
      { params: Promise.resolve({ billId }) }
    )
    expect(res.status).toBe(200)

    const sub = await getSubscriptionForUser(userId, billId)
    expect(sub).toBeNull()

    // Catalog bill should still exist
    const bill = await import("@/lib/bills").then(({ getCatalogBillById }) =>
      getCatalogBillById(billId)
    )
    expect(bill).toBeTruthy()
    expect(bill!.id).toBe(billId)
  })

  it("returns 401 when not authenticated", async () => {
    ;(auth as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null)
    const res = await DELETE(
      new NextRequest(`http://localhost/api/subscriptions/${billId}`, { method: "DELETE" }),
      { params: Promise.resolve({ billId }) }
    )
    expect(res.status).toBe(401)
  })
})
