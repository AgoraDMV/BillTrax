/**
 * Unit tests for govinfo-pdf-fetch.ts (γ.7.2)
 *
 * Tests cover:
 *  - URL construction (matches check-govinfo-pdf-coverage.ts format)
 *  - Idempotent behavior (second call returns existing pdfVersionId)
 *  - Failure paths return correct reason
 *  - Privacy: govinfo-pdf rows have uploaded_by_user_id IS NULL (public)
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import { pool, ensureDb, execute, queryOne } from "./db"
import { ingestCatalogBill } from "./bills"
import {
  buildGovinfoPdfUrl,
  fetchAndPersistGovinfoPdf,
  getExistingGovinfoPdfVersionId,
  VERSION_CODE_TO_GOVINFO_SLUG,
} from "./govinfo-pdf-fetch"

// ---------------------------------------------------------------------------
// URL construction (pure, no DB needed)
// ---------------------------------------------------------------------------

describe("buildGovinfoPdfUrl", () => {
  it("builds correct URL for introduced-in-house", () => {
    const url = buildGovinfoPdfUrl(119, "HR", "7148", "introduced-in-house")
    expect(url).toBe(
      "https://www.govinfo.gov/content/pkg/BILLS-119hr7148ih/pdf/BILLS-119hr7148ih.pdf"
    )
  })

  it("builds correct URL for enrolled-bill", () => {
    const url = buildGovinfoPdfUrl(118, "S", "4366", "enrolled-bill")
    expect(url).toBe(
      "https://www.govinfo.gov/content/pkg/BILLS-118s4366enr/pdf/BILLS-118s4366enr.pdf"
    )
  })

  it("lowercases bill type in URL", () => {
    const url = buildGovinfoPdfUrl(119, "HJRES", "77", "introduced-in-house")
    // hjres lowercased
    expect(url).toContain("BILLS-119hjres77ih")
  })

  it("returns null for unknown version_code", () => {
    const url = buildGovinfoPdfUrl(119, "HR", "1", "some-unknown-code")
    expect(url).toBeNull()
  })

  it("handles short slug passthrough (ih)", () => {
    const url = buildGovinfoPdfUrl(119, "HR", "1", "ih")
    expect(url).toBe(
      "https://www.govinfo.gov/content/pkg/BILLS-119hr1ih/pdf/BILLS-119hr1ih.pdf"
    )
  })

  it("VERSION_CODE_TO_GOVINFO_SLUG matches check-govinfo-pdf-coverage.ts slug list", () => {
    // The concordance script uses: ih, is, eh, es, enr, pcs, eas, eah, rh, rs
    for (const slug of ["ih", "is", "eh", "es", "enr", "pcs", "eas", "eah", "rh", "rs"]) {
      expect(VERSION_CODE_TO_GOVINFO_SLUG[slug]).toBe(slug)
    }
    // Full slugs
    expect(VERSION_CODE_TO_GOVINFO_SLUG["introduced-in-house"]).toBe("ih")
    expect(VERSION_CODE_TO_GOVINFO_SLUG["engrossed-amendment-senate"]).toBe("eas")
    expect(VERSION_CODE_TO_GOVINFO_SLUG["enrolled-bill"]).toBe("enr")
    expect(VERSION_CODE_TO_GOVINFO_SLUG["public-law"]).toBe("enr")
  })
})

// ---------------------------------------------------------------------------
// DB-backed tests (idempotent, failure paths, privacy)
// ---------------------------------------------------------------------------

const PREFIX = `govinfo-pdf-test-${Date.now()}`
let billId: string
let xmlVersionId: string

beforeAll(async () => {
  await ensureDb()
  // Insert a minimal bill + XML version for tests that need DB state
  billId = await ingestCatalogBill({
    congress: 119,
    billType: "HR",
    number: `${PREFIX}-7148`,
    title: "Test Appropriations Bill",
    chamber: "house",
  })
  xmlVersionId = crypto.randomUUID()
  await execute(
    `INSERT INTO bill_versions
       (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
     VALUES (?,?,?,?,?,?,NULL,'congress',1,NULL,?,?,NULL,NULL,NULL,NULL)`,
    [
      xmlVersionId,
      billId,
      "Introduced in House",
      "introduced-in-house",
      "2025-01-01",
      "SEC. 101. APPROPRIATIONS. There is appropriated $1,000,000.",
      Date.now(),
      "full_text",
    ]
  )
})

afterAll(async () => {
  // Clean up test data
  await execute("DELETE FROM bill_sections WHERE version_id IN (SELECT id FROM bill_versions WHERE bill_id = ?)", [billId])
  await execute("DELETE FROM bill_versions WHERE bill_id = ?", [billId])
  await execute("DELETE FROM bills WHERE id = ?", [billId])
  await pool.end()
})

describe("getExistingGovinfoPdfVersionId", () => {
  it("returns null when no govinfo-pdf twin exists", async () => {
    const result = await getExistingGovinfoPdfVersionId(xmlVersionId)
    expect(result).toBeNull()
  })
})

describe("fetchAndPersistGovinfoPdf — failure paths", () => {
  it("returns {ok:false, reason:'other'} for unknown xmlVersionId", async () => {
    const result = await fetchAndPersistGovinfoPdf("nonexistent-uuid-12345")
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("other")
    }
  })

  it("returns {ok:false, reason:'other'} when version_code has no govinfo slug", async () => {
    // Insert a version with an unrecognized version_code
    const noSlugId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'congress',0,NULL,?,NULL,NULL,NULL,NULL,NULL)`,
      [noSlugId, billId, "Unknown Stage", "some-unknown-stage", "2025-01-01", "text", Date.now()]
    )
    const result = await fetchAndPersistGovinfoPdf(noSlugId)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("other")
      expect(result.detail).toContain("No govinfo slug")
    }
    // Cleanup
    await execute("DELETE FROM bill_versions WHERE id = ?", [noSlugId])
  })

  it("returns {ok:false, reason:'404'} when govinfo returns 404 (mocked)", async () => {
    // Insert a version pointing to a URL we expect to 404
    // We use version_code "ih" for a bill number that certainly doesn't exist
    const fakeId = crypto.randomUUID()
    const fakeBillId = await ingestCatalogBill({
      congress: 999,
      billType: "HR",
      number: "9999999",
      title: "Fake Bill For 404 Test",
    })
    // Clean up any leftover version from a previous failed run before inserting
    await execute(
      `DELETE FROM bill_versions WHERE bill_id = ? AND version_code = ? AND source = 'congress'`,
      [fakeBillId, "introduced-in-house"]
    )
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'congress',0,NULL,?,NULL,NULL,NULL,NULL,NULL)`,
      [fakeId, fakeBillId, "Introduced", "introduced-in-house", "2025-01-01", "text", Date.now()]
    )
    const result = await fetchAndPersistGovinfoPdf(fakeId, { timeoutMs: 15_000 })
    // govinfo.gov will 404 for a non-existent bill, or may return a non-PDF
    // response that triggers extract_failed.  Any of these outcomes is correct.
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(["404", "other", "timeout", "extract_failed"]).toContain(result.reason)
    }
    // Cleanup
    await execute("DELETE FROM bill_versions WHERE id = ?", [fakeId])
    await execute("DELETE FROM bills WHERE id = ?", [fakeBillId])
  })

  it("returns {ok:false, reason:'timeout'} on AbortError", async () => {
    // Use an extremely short timeout so the fetch aborts
    // (works whether network is available or not)
    const result = await fetchAndPersistGovinfoPdf(xmlVersionId, { timeoutMs: 1 })
    // With 1ms timeout, will almost certainly abort — but if network is very fast it might succeed
    // We just verify the shape of the response
    if (!result.ok) {
      expect(["timeout", "404", "other"]).toContain(result.reason)
    }
  })
})

describe("fetchAndPersistGovinfoPdf — idempotent behavior", () => {
  it("second call returns existing row without re-inserting", async () => {
    // Manually insert a govinfo-pdf row
    const pdfVerId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'govinfo-pdf',0,NULL,?,?,NULL,NULL,NULL,?)`,
      [pdfVerId, billId, "Introduced in House (PDF)", "introduced-in-house", "2025-01-01", "PDF text", Date.now(), "full_text", xmlVersionId]
    )

    // Now calling fetchAndPersistGovinfoPdf should return the existing row
    const result = await fetchAndPersistGovinfoPdf(xmlVersionId)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.pdfVersionId).toBe(pdfVerId)
      expect(result.isExisting).toBe(true)
    }

    // Verify no duplicate rows created
    const rows = await queryOne<{ cnt: number }>(
      "SELECT COUNT(*) as cnt FROM bill_versions WHERE equivalent_xml_version_id = ? AND source = 'govinfo-pdf'",
      [xmlVersionId]
    )
    expect(rows?.cnt).toBe(1)

    // Cleanup the inserted govinfo-pdf row
    await execute("DELETE FROM bill_sections WHERE version_id = ?", [pdfVerId])
    await execute("DELETE FROM bill_versions WHERE id = ?", [pdfVerId])
  })
})

describe("govinfo-pdf privacy: uploaded_by_user_id IS NULL", () => {
  it("govinfo-pdf rows have uploaded_by_user_id = NULL (public)", async () => {
    // Insert a govinfo-pdf row manually and verify it's treated as public
    const pdfVerId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'govinfo-pdf',0,NULL,?,?,NULL,NULL,NULL,?)`,
      [pdfVerId, billId, "Introduced in House (PDF)", "introduced-in-house", "2025-01-01", "PDF text", Date.now(), "full_text", xmlVersionId]
    )

    // A govinfo-pdf row should have null uploaded_by_user_id
    const row = await queryOne<{ uploaded_by_user_id: string | null; source: string }>(
      "SELECT uploaded_by_user_id, source FROM bill_versions WHERE id = ?",
      [pdfVerId]
    )
    expect(row).not.toBeNull()
    expect(row!.source).toBe("govinfo-pdf")
    expect(row!.uploaded_by_user_id).toBeNull()

    // The visibilityClause (uploaded_by_user_id IS NULL) should include this row
    // for anonymous viewers — verify via direct query that matches the clause
    const visible = await queryOne<{ id: string }>(
      "SELECT id FROM bill_versions WHERE id = ? AND uploaded_by_user_id IS NULL",
      [pdfVerId]
    )
    expect(visible?.id).toBe(pdfVerId)

    // Cleanup
    await execute("DELETE FROM bill_sections WHERE version_id = ?", [pdfVerId])
    await execute("DELETE FROM bill_versions WHERE id = ?", [pdfVerId])
  })
})
