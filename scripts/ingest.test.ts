/**
 * Unit tests for the ingest CLI logic.
 * Congress.gov fetches are mocked — only DB writes are real (billtrax_test).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import { pool, ensureDb, query, execute } from "@/lib/db"

// Mock the congress-api module before importing ingest logic
vi.mock("@/lib/congress-api", () => ({
  fetchBillVersions: vi.fn().mockResolvedValue([
    {
      type: "Introduced",
      typeSlug: "ih",
      date: "2025-01-15",
      stage: "introduced",
      selectedFormat: "Formatted XML",
      selectedUrl: "https://example.com/bill.xml",
      formats: [{ type: "Formatted XML", url: "https://example.com/bill.xml" }],
      index: 1,
    },
    {
      type: "Reported",
      typeSlug: "rh",
      date: "2025-03-01",
      stage: "committee",
      selectedFormat: "Formatted XML",
      selectedUrl: "https://example.com/bill-rh.xml",
      formats: [{ type: "Formatted XML", url: "https://example.com/bill-rh.xml" }],
      index: 2,
    },
  ]),
  fetchBillMetadata: vi.fn().mockResolvedValue({
    title: "Mock Defense Bill",
    shortTitle: null,
    sponsor: "Rep. Mock",
    introduced: "2025-01-15",
    congress: 119,
    chamber: "house",
    billType: "HR",
    billNumber: 9999,
    displayNumber: "H.R. 9999",
    status: "Introduced",
  }),
  downloadVersionText: vi.fn().mockResolvedValue("Mock bill text content"),
  downloadVersionXml: vi.fn().mockResolvedValue("<bill><legis-body>mock</legis-body></bill>"),
  inferChamber: vi.fn().mockReturnValue("house"),
}))

beforeAll(async () => {
  await ensureDb()
}, 30_000)

afterAll(async () => {
  // Clean up any test bills we created
  await execute(
    "DELETE FROM bills WHERE congress = 119 AND bill_type = 'HR' AND number = '9999'"
  )
  await pool.end()
})

describe("ingest script", () => {
  it("creates catalog bill + versions on first ingest", async () => {
    // Import ingest internals (mocks are in place)
    const { ingestCatalogBill, addVersionToCatalogBill } = await import("@/lib/bills")
    const { fetchBillVersions, fetchBillMetadata, downloadVersionText, downloadVersionXml } =
      await import("@/lib/congress-api")

    const metadata = await fetchBillMetadata(119, "hr", "9999")
    const versions = await fetchBillVersions(119, "hr", "9999")

    const billId = await ingestCatalogBill({
      congress: metadata.congress,
      billType: metadata.billType,
      number: String(metadata.billNumber),
      title: metadata.title,
      shortTitle: metadata.shortTitle,
      sponsor: metadata.sponsor,
      introduced: metadata.introduced,
      status: metadata.status,
    })

    expect(typeof billId).toBe("string")

    for (const version of versions) {
      const [xml, text] = await Promise.all([
        downloadVersionXml(version),
        downloadVersionText(version),
      ])
      await addVersionToCatalogBill({
        billId,
        versionCode: version.typeSlug,
        label: version.type,
        date: version.date,
        text: text ?? "",
        xml,
        source: "congress",
      })
    }

    const dbVersions = await query<{ version_code: string; xml: string | null }>(
      "SELECT version_code, xml FROM bill_versions WHERE bill_id = ? ORDER BY created_at ASC",
      [billId]
    )
    expect(dbVersions.length).toBe(2)
    expect(dbVersions[0].version_code).toBe("ih")
    expect(dbVersions[0].xml).toContain("<bill>")
  })

  it("is idempotent — re-running does not create duplicate rows", async () => {
    const { ingestCatalogBill, addVersionToCatalogBill } = await import("@/lib/bills")
    const { fetchBillMetadata, fetchBillVersions, downloadVersionText, downloadVersionXml } =
      await import("@/lib/congress-api")

    const metadata = await fetchBillMetadata(119, "hr", "9999")
    const versions = await fetchBillVersions(119, "hr", "9999")

    const billId = await ingestCatalogBill({
      congress: metadata.congress,
      billType: metadata.billType,
      number: String(metadata.billNumber),
      title: metadata.title,
    })

    for (const version of versions) {
      const [xml, text] = await Promise.all([
        downloadVersionXml(version),
        downloadVersionText(version),
      ])
      await addVersionToCatalogBill({
        billId,
        versionCode: version.typeSlug,
        label: version.type,
        date: version.date,
        text: text ?? "",
        xml,
        source: "congress",
      })
    }

    const rows = await query<{ id: string }>(
      "SELECT id FROM bills WHERE congress = 119 AND bill_type = 'HR' AND number = '9999'"
    )
    expect(rows.length).toBe(1)

    const versionRows = await query<{ id: string }>(
      "SELECT id FROM bill_versions WHERE bill_id = ?",
      [billId]
    )
    expect(versionRows.length).toBe(2) // still just 2, not 4
  })
})
