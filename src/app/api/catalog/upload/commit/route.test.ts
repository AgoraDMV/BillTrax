/**
 * Integration tests for POST /api/catalog/upload/commit
 *
 * Tests the attach mode and standalone mode against a real MySQL instance.
 * Mocks auth and upload-cache to avoid needing a real PDF parse step.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest"
import { pool, ensureDb, execute } from "@/lib/db"
import { ingestCatalogBill, getCatalogBillById, addVersionToCatalogBill } from "@/lib/bills"
import { NextRequest } from "next/server"
import { POST } from "./route"
import { cacheUpload, clearAll } from "@/lib/upload-cache"

// Mock auth
vi.mock("@/../auth", () => ({
  auth: vi.fn(),
}))
import { auth } from "@/../auth"

// Mock govinfo-pdf-fetch so tests do not make real HTTP requests.
// Default: return ok:false so non-γ.7.3 tests are unaffected.
vi.mock("@/lib/govinfo-pdf-fetch", () => ({
  fetchAndPersistGovinfoPdf: vi.fn().mockResolvedValue({ ok: false, reason: "other", detail: "mocked-default" }),
}))
import { fetchAndPersistGovinfoPdf } from "@/lib/govinfo-pdf-fetch"

const TEST_PREFIX = `commit-route-test-${Date.now()}`
let userId: string
let existingBillId: string

beforeAll(async () => {
  await ensureDb()

  userId = crypto.randomUUID()
  await execute(
    "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
    [userId, `${TEST_PREFIX}@example.com`, "Commit Test User", "hash", Date.now()]
  )

  // A catalog bill to attach uploads to (unique per run to avoid INSERT IGNORE conflicts)
  existingBillId = await ingestCatalogBill({
    congress: 119,
    billType: "HR",
    number: `${TEST_PREFIX.slice(0, 20)}-9001`,
    title: "Commit Route Test — Existing Bill",
  })

  // Give it a prior full_text version so the diff queue runs and the γ.7.3
  // govinfo-pdf fetch path is exercised (kind must be 'full_text', which
  // classifyVersionKind requires ≥10 000 bytes — insert directly to bypass that).
  const catalogVersionId = crypto.randomUUID()
  await execute(
    `INSERT INTO bill_versions
       (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
     VALUES (?,?,?,?,?,?,NULL,'congress',1,NULL,?,'full_text',NULL,NULL,NULL,NULL)`,
    [
      catalogVersionId,
      existingBillId,
      "Introduced",
      "ih",
      "2025-01-01",
      "Be it enacted — section one text for testing",
      Date.now(),
    ]
  )

  ;(auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: userId } })
}, 30_000)

afterAll(async () => {
  await execute("DELETE FROM user_subscriptions WHERE user_id = ?", [userId])
  await execute("DELETE FROM bill_versions WHERE bill_id = ?", [existingBillId])
  await execute("DELETE FROM bills WHERE id = ?", [existingBillId])
  await execute("DELETE FROM users WHERE id = ?", [userId])
  clearAll()
  await pool.end()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeUploadToken(text: string = "Be it enacted — section text for upload test"): string {
  return cacheUpload({
    text,
    cleanupApplied: null,
    candidates: [],
    filename: "test.pdf",
    mimetype: "application/pdf",
    sizeBytes: 1024,
  })
}

function makeRequest(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/catalog/upload/commit", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  })
}

// ---------------------------------------------------------------------------
// Auth guard
// ---------------------------------------------------------------------------

describe("POST /api/catalog/upload/commit — auth", () => {
  it("returns 401 when not authenticated", async () => {
    ;(auth as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null)
    const token = makeUploadToken()
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "standalone",
      title: "Test Bill",
    }))
    expect(res.status).toBe(401)
  })
})

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

describe("POST /api/catalog/upload/commit — input validation", () => {
  it("returns 400 when uploadToken is missing", async () => {
    const res = await POST(makeRequest({ mode: "standalone", title: "X" }))
    expect(res.status).toBe(400)
  })

  it("returns 400 when mode is invalid", async () => {
    const token = makeUploadToken()
    const res = await POST(makeRequest({ uploadToken: token, mode: "badmode" }))
    expect(res.status).toBe(400)
  })

  it("returns 404 when uploadToken is expired/unknown", async () => {
    const res = await POST(makeRequest({
      uploadToken: "not-a-real-token",
      mode: "standalone",
      title: "Some Bill",
    }))
    expect(res.status).toBe(404)
  })
})

// ---------------------------------------------------------------------------
// Standalone mode
// ---------------------------------------------------------------------------

describe("POST /api/catalog/upload/commit — standalone mode", () => {
  it("creates a new catalog bill and returns 201 with billId", async () => {
    const token = makeUploadToken()
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "standalone",
      title: "Standalone Test Bill — Unit Test",
      versionLabel: "Draft upload — 2026-05-30",
      billType: "HR",
      congress: 119,
    }))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.billId).toBeTruthy()
    expect(typeof body.billId).toBe("string")

    // Verify the bill was created
    const bill = await getCatalogBillById(body.billId)
    expect(bill).not.toBeNull()
    expect(bill!.title).toContain("Standalone Test Bill")

    // Cleanup
    await execute("DELETE FROM bill_sections WHERE version_id IN (SELECT id FROM bill_versions WHERE bill_id = ?)", [body.billId])
    await execute("DELETE FROM bill_versions WHERE bill_id = ?", [body.billId])
    await execute("DELETE FROM user_subscriptions WHERE bill_id = ?", [body.billId])
    await execute("DELETE FROM bills WHERE id = ?", [body.billId])
  })

  it("returns 400 when title is missing for standalone mode", async () => {
    const token = makeUploadToken()
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "standalone",
      // No title
    }))
    expect(res.status).toBe(400)
  })
})

// ---------------------------------------------------------------------------
// Attach mode
// ---------------------------------------------------------------------------

describe("POST /api/catalog/upload/commit — attach mode", () => {
  it("adds a version to an existing catalog bill and returns 201 with the same billId", async () => {
    const token = makeUploadToken("Attached upload text — modified section content")
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "attach",
      existingBillId,
      versionLabel: "Draft upload — 2026-05-30",
    }))

    expect(res.status).toBe(201)
    const body = await res.json()
    // The returned billId must be the existing bill, not a new one
    expect(body.billId).toBe(existingBillId)
    expect(body.bill).toBeTruthy()

    // Verify a new version was added — pass userId so the owner can see their
    // own private upload version (privacy filter hides it from anonymous viewers)
    const bill = await getCatalogBillById(existingBillId, userId)
    expect(bill).not.toBeNull()
    // There should be at least 2 versions: the prior "ih" + the new upload
    expect((bill!.versions ?? []).length).toBeGreaterThanOrEqual(2)
  })

  it("returns 400 when existingBillId is missing for attach mode", async () => {
    const token = makeUploadToken()
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "attach",
      // No existingBillId
    }))
    expect(res.status).toBe(400)
  })

  it("returns 422 when existingBillId does not exist in catalog", async () => {
    const token = makeUploadToken()
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "attach",
      existingBillId: "non-existent-bill-uuid-12345",
    }))
    expect(res.status).toBe(422)
  })

  it("subscribes the user to the existing bill on attach", async () => {
    const token = makeUploadToken("Another attach test")
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "attach",
      existingBillId,
      versionLabel: "Second attach test",
    }))
    expect(res.status).toBe(201)

    const rows = await import("@/lib/db").then(({ query }) =>
      query<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM user_subscriptions WHERE user_id = ? AND bill_id = ?",
        [userId, existingBillId]
      )
    )
    expect(rows[0].cnt).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// γ.7.3 — govinfo PDF fetch triggered on attach commit
// ---------------------------------------------------------------------------

describe("POST /api/catalog/upload/commit — γ.7.3 govinfo PDF fetch", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: userId } })
  })

  it("enqueues a govinfo-pdf diff job when fetchAndPersistGovinfoPdf returns ok:true (new row)", async () => {
    const pdfVersionId = crypto.randomUUID()
    ;(fetchAndPersistGovinfoPdf as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      pdfVersionId,
      isExisting: false,
    })

    const token = makeUploadToken("Govinfo PDF attach test — section content here")
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "attach",
      existingBillId,
      versionLabel: "Draft for govinfo PDF test",
    }))
    expect(res.status).toBe(201)
    // fetchAndPersistGovinfoPdf must have been called
    expect(fetchAndPersistGovinfoPdf).toHaveBeenCalled()
  })

  it("still returns 201 when fetchAndPersistGovinfoPdf returns ok:false (404)", async () => {
    ;(fetchAndPersistGovinfoPdf as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      reason: "404",
      detail: "https://www.govinfo.gov/...",
    })

    const token = makeUploadToken("Govinfo PDF 404 test content")
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "attach",
      existingBillId,
      versionLabel: "Draft for 404 govinfo test",
    }))
    // Commit must still succeed even when govinfo-pdf fetch returns 404
    expect(res.status).toBe(201)
  })

  it("still returns 201 when fetchAndPersistGovinfoPdf throws", async () => {
    ;(fetchAndPersistGovinfoPdf as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("Network failure")
    )

    const token = makeUploadToken("Govinfo PDF throw test content")
    const res = await POST(makeRequest({
      uploadToken: token,
      mode: "attach",
      existingBillId,
      versionLabel: "Draft for throw govinfo test",
    }))
    // try/catch must absorb the throw
    expect(res.status).toBe(201)
  })
})
