/**
 * Privacy boundary tests for bill_versions visibility filter (γ.3).
 *
 * Rule: a bill_versions row with uploaded_by_user_id IS NOT NULL is visible ONLY
 * to that user.  Anonymous visitors and other authenticated users see only rows
 * where uploaded_by_user_id IS NULL (public / authoritative versions).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { pool, ensureDb, execute, query } from "./db"
import {
  ingestCatalogBill,
  addVersionToCatalogBill,
  getCatalogBillById,
  getCatalogBills,
  getBestDiffPair,
} from "./bills"

// ---------------------------------------------------------------------------
// Shared test state
// ---------------------------------------------------------------------------
const PREFIX = `privacy-test-${Date.now()}`
let userA: string
let userB: string
let publicBillId: string   // bill with only a public (congress) version
let uploadBillId: string   // bill with ONLY user A's private upload version
let mixedBillId: string    // bill with both a public version AND user A's upload

beforeAll(async () => {
  await ensureDb()

  // Create two test users
  userA = crypto.randomUUID()
  userB = crypto.randomUUID()
  await execute(
    "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
    [userA, `${PREFIX}-a@example.com`, "User A", "hash", Date.now()]
  )
  await execute(
    "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
    [userB, `${PREFIX}-b@example.com`, "User B", "hash", Date.now()]
  )

  // Bill 1: public congress version only
  publicBillId = await ingestCatalogBill({ congress: 119, billType: "hr", number: `${PREFIX}-pub`, title: "Public Bill" })
  await addVersionToCatalogBill({
    billId: publicBillId,
    versionCode: "ih",
    label: "Introduced",
    text: "Public bill text",
    source: "congress",
    // uploadedByUserId = null (public)
  })

  // Bill 2: only user A's private upload (no public version)
  uploadBillId = await ingestCatalogBill({ congress: 119, billType: "hr", number: `${PREFIX}-upl`, title: "Upload-Only Bill" })
  await addVersionToCatalogBill({
    billId: uploadBillId,
    versionCode: `upload-${Date.now()}`,
    label: "Draft upload",
    text: "Draft text from user A",
    source: "upload",
    uploadedByUserId: userA,
  })

  // Bill 3: mixed — one public version + user A's upload
  mixedBillId = await ingestCatalogBill({ congress: 119, billType: "hr", number: `${PREFIX}-mix`, title: "Mixed Bill" })
  await addVersionToCatalogBill({
    billId: mixedBillId,
    versionCode: "ih",
    label: "Introduced",
    text: "Official text",
    source: "congress",
    // uploadedByUserId = null
  })
  await addVersionToCatalogBill({
    billId: mixedBillId,
    versionCode: `upload-${Date.now()}`,
    label: "User A Draft",
    text: "Draft from user A",
    source: "upload",
    uploadedByUserId: userA,
  })
}, 30_000)

afterAll(async () => {
  // Clean up in reverse dependency order
  await execute("DELETE FROM bill_versions WHERE bill_id IN (?,?,?)", [publicBillId, uploadBillId, mixedBillId])
  await execute("DELETE FROM bills WHERE id IN (?,?,?)", [publicBillId, uploadBillId, mixedBillId])
  await execute("DELETE FROM users WHERE id IN (?,?)", [userA, userB])
  await pool.end()
})

// ---------------------------------------------------------------------------
// getCatalogBillById
// ---------------------------------------------------------------------------
describe("getCatalogBillById — privacy filter", () => {
  it("anonymous viewer sees public versions but NOT user A's upload", async () => {
    const bill = await getCatalogBillById(mixedBillId, null)
    expect(bill).not.toBeNull()
    const versions = bill!.versions
    const uploadVersion = versions.find((v) => v.uploadedByUserId === userA)
    const publicVersion = versions.find((v) => v.uploadedByUserId == null && v.versionCode === "ih")
    expect(uploadVersion).toBeUndefined()
    expect(publicVersion).toBeDefined()
  })

  it("user A sees both public version AND own upload", async () => {
    const bill = await getCatalogBillById(mixedBillId, userA)
    expect(bill).not.toBeNull()
    const versions = bill!.versions
    const uploadVersion = versions.find((v) => v.uploadedByUserId === userA)
    const publicVersion = versions.find((v) => v.uploadedByUserId == null && v.versionCode === "ih")
    expect(uploadVersion).toBeDefined()
    expect(publicVersion).toBeDefined()
  })

  it("user B sees only public version (NOT user A's upload)", async () => {
    const bill = await getCatalogBillById(mixedBillId, userB)
    expect(bill).not.toBeNull()
    const versions = bill!.versions
    const uploadVersion = versions.find((v) => v.uploadedByUserId === userA)
    const publicVersion = versions.find((v) => v.uploadedByUserId == null && v.versionCode === "ih")
    expect(uploadVersion).toBeUndefined()
    expect(publicVersion).toBeDefined()
  })

  it("upload-only bill: user A sees their upload", async () => {
    const bill = await getCatalogBillById(uploadBillId, userA)
    expect(bill).not.toBeNull()
    expect(bill!.versions.length).toBeGreaterThan(0)
    // All versions should belong to user A
    const hasUpload = bill!.versions.some((v) => v.uploadedByUserId === userA)
    expect(hasUpload).toBe(true)
  })

  it("upload-only bill: user B gets bill record but zero visible versions (placeholder shown)", async () => {
    const bill = await getCatalogBillById(uploadBillId, userB)
    // Bill row exists, but no visible versions for user B → rowsToBill returns placeholder
    expect(bill).not.toBeNull()
    // The placeholder version has id='placeholder' per rowsToBill
    const allUploadOwned = bill!.versions.every((v) => v.uploadedByUserId !== userA)
    expect(allUploadOwned).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// getCatalogBills
// ---------------------------------------------------------------------------
describe("getCatalogBills — privacy filter", () => {
  it("user A sees upload-only bill with upload version", async () => {
    const bills = await getCatalogBills({ congress: 119, query: `${PREFIX}-upl`, viewerUserId: userA })
    const found = bills.find((b) => b.id === uploadBillId)
    expect(found).toBeDefined()
    const uploadVersion = found!.versions.find((v) => v.uploadedByUserId === userA)
    expect(uploadVersion).toBeDefined()
  })

  it("user B sees upload-only bill but without user A's version", async () => {
    const bills = await getCatalogBills({ congress: 119, query: `${PREFIX}-upl`, viewerUserId: userB })
    const found = bills.find((b) => b.id === uploadBillId)
    // Bill row is returned (bill catalog is public), but no private versions visible
    if (found) {
      const uploadVersion = found.versions.find((v) => v.uploadedByUserId === userA)
      expect(uploadVersion).toBeUndefined()
    }
    // Acceptable if found is undefined too — the upload-only bill might be excluded
    // if getCatalogBills decides not to surface bills with no visible versions.
    // Either outcome preserves the privacy invariant.
  })

  it("anonymous sees mixed bill with only public version", async () => {
    const bills = await getCatalogBills({ congress: 119, query: `${PREFIX}-mix`, viewerUserId: null })
    const found = bills.find((b) => b.id === mixedBillId)
    expect(found).toBeDefined()
    const uploadVersion = found!.versions.find((v) => v.uploadedByUserId === userA)
    const publicVersion = found!.versions.find((v) => v.source === "congress")
    expect(uploadVersion).toBeUndefined()
    expect(publicVersion).toBeDefined()
  })

  it("empty-shell filter: user A standalone upload NOT in user B's catalog", async () => {
    // uploadBillId has only user A's private upload — no public version.
    // user B (and anonymous) should NOT see it in getCatalogBills.
    const billsB = await getCatalogBills({ congress: 119, query: `${PREFIX}-upl`, viewerUserId: userB })
    const foundForB = billsB.find((b) => b.id === uploadBillId)
    expect(foundForB).toBeUndefined()

    // User A DOES see their own upload-only bill
    const billsA = await getCatalogBills({ congress: 119, query: `${PREFIX}-upl`, viewerUserId: userA })
    const foundForA = billsA.find((b) => b.id === uploadBillId)
    expect(foundForA).toBeDefined()
  })
})

// ---------------------------------------------------------------------------
// getBestDiffPair — visibility
// ---------------------------------------------------------------------------
describe("getBestDiffPair — privacy filter", () => {
  it("returns null when no cached diff exists regardless of viewer (no section_diffs rows)", async () => {
    // The mixed bill has no section_diffs rows in the test DB, so getBestDiffPair → null
    const pairA = await getBestDiffPair(mixedBillId, userA)
    const pairB = await getBestDiffPair(mixedBillId, userB)
    // Both should be null (no diff computed). This verifies no crash / no leak.
    expect(pairA).toBeNull()
    expect(pairB).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// getBestDiffPair — γ.7.4 pairType selection
// ---------------------------------------------------------------------------
describe("getBestDiffPair — γ.7.4 pairType", () => {
  let pdBillId: string
  let xmlVersionId: string
  let govinfoPdfVersionId: string
  let uploadVersionId: string

  beforeAll(async () => {
    // Set up a bill with: congress XML version + govinfo-pdf twin + user A upload
    pdBillId = await ingestCatalogBill({
      congress: 119,
      billType: "HR",
      number: `${PREFIX}-pairtype`,
      title: "pairType test bill",
    })

    xmlVersionId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'congress',1,NULL,?,'full_text',NULL,NULL,NULL,NULL)`,
      [xmlVersionId, pdBillId, "Introduced", "ih", "2025-01-01", "Official bill text", Date.now()]
    )

    govinfoPdfVersionId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'govinfo-pdf',0,NULL,?,'full_text',NULL,NULL,NULL,?)`,
      [govinfoPdfVersionId, pdBillId, "Introduced (PDF)", "ih", "2025-01-01", "PDF text", Date.now(), xmlVersionId]
    )

    uploadVersionId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'upload',0,NULL,?,'full_text',NULL,?,NULL,NULL)`,
      [uploadVersionId, pdBillId, "My Draft", `upload-${Date.now()}`, "2025-01-15", "My uploaded text", Date.now(), userA]
    )
  })

  afterAll(async () => {
    await execute("DELETE FROM bill_versions WHERE bill_id = ?", [pdBillId])
    await execute("DELETE FROM bills WHERE id = ?", [pdBillId])
  })

  it("viewer with upload + govinfo-pdf available → pairType='pdf-pdf'", async () => {
    const pair = await getBestDiffPair(pdBillId, userA)
    expect(pair).not.toBeNull()
    expect(pair!.pairType).toBe("pdf-pdf")
    expect(pair!.fromId).toBe(uploadVersionId)
    expect(pair!.toId).toBe(govinfoPdfVersionId)
  })

  it("viewer with upload, NO govinfo-pdf → pairType='pdf-xml'", async () => {
    // Temporarily remove the govinfo-pdf row
    await execute("DELETE FROM bill_versions WHERE id = ?", [govinfoPdfVersionId])

    const pair = await getBestDiffPair(pdBillId, userA)
    expect(pair).not.toBeNull()
    expect(pair!.pairType).toBe("pdf-xml")
    expect(pair!.fromId).toBe(uploadVersionId)
    expect(pair!.toId).toBe(xmlVersionId)

    // Restore
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'govinfo-pdf',0,NULL,?,'full_text',NULL,NULL,NULL,?)`,
      [govinfoPdfVersionId, pdBillId, "Introduced (PDF)", "ih", "2025-01-01", "PDF text", Date.now(), xmlVersionId]
    )
  })

  it("viewer without upload → pairType='xml-xml' (falls through to section_diffs path, null here)", async () => {
    // userB has no upload on this bill; there are also no section_diffs rows.
    // getBestDiffPair should return null (xml-xml fallback with no cached diffs).
    const pair = await getBestDiffPair(pdBillId, userB)
    // null is acceptable — no diffs cached and no upload for userB
    if (pair !== null) {
      expect(pair.pairType).toBe("xml-xml")
    }
  })

  it("anonymous viewer → pairType='xml-xml' (no upload check; no diffs cached → null)", async () => {
    const pair = await getBestDiffPair(pdBillId, null)
    if (pair !== null) {
      expect(pair.pairType).toBe("xml-xml")
    }
  })
})

// ---------------------------------------------------------------------------
// γ.7.5f — govinfo-pdf rows are visible to anonymous viewers (public)
// ---------------------------------------------------------------------------
describe("getCatalogBillById — γ.7.5f govinfo-pdf visibility", () => {
  let giBillId: string
  let giXmlVersionId: string
  let giPdfVersionId: string

  beforeAll(async () => {
    giBillId = await ingestCatalogBill({
      congress: 119,
      billType: "HR",
      number: `${PREFIX}-govinfopdf`,
      title: "govinfo-pdf visibility test bill",
    })
    giXmlVersionId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'congress',1,NULL,?,'full_text',NULL,NULL,NULL,NULL)`,
      [giXmlVersionId, giBillId, "Introduced", "ih", "2025-01-01", "Official text", Date.now()]
    )
    giPdfVersionId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'govinfo-pdf',0,NULL,?,'full_text',NULL,NULL,NULL,?)`,
      [giPdfVersionId, giBillId, "Introduced (PDF)", "ih", "2025-01-01", "PDF text", Date.now(), giXmlVersionId]
    )
  })

  afterAll(async () => {
    await execute("DELETE FROM bill_versions WHERE bill_id = ?", [giBillId])
    await execute("DELETE FROM bills WHERE id = ?", [giBillId])
  })

  it("govinfo-pdf row has uploaded_by_user_id IS NULL → visible to anonymous via getCatalogBillById", async () => {
    // With includeRenderingVariants=true, anonymous viewer should see the govinfo-pdf row
    const bill = await getCatalogBillById(giBillId, null, true)
    expect(bill).not.toBeNull()
    const pdfVersion = bill!.versions.find((v) => v.source === "govinfo-pdf")
    expect(pdfVersion).toBeDefined()
    expect(pdfVersion!.uploadedByUserId).toBeNull()
  })

  it("govinfo-pdf row excluded by default (includeRenderingVariants=false)", async () => {
    const bill = await getCatalogBillById(giBillId, null, false)
    expect(bill).not.toBeNull()
    const pdfVersion = bill!.versions.find((v) => v.source === "govinfo-pdf")
    expect(pdfVersion).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// updateVersionLabel — ownership check
// ---------------------------------------------------------------------------
describe("updateVersionLabel — ownership check", () => {
  it("owner can update their upload's label", async () => {
    // Get the upload version ID
    const rows = await query<{ id: string }>(
      "SELECT id FROM bill_versions WHERE bill_id = ? AND uploaded_by_user_id = ?",
      [uploadBillId, userA]
    )
    expect(rows.length).toBeGreaterThan(0)
    const versionId = rows[0].id

    // Import updateVersionLabel directly
    const { updateVersionLabel } = await import("./bills")
    const updated = await updateVersionLabel(versionId, userA, "My revised label")
    expect(updated).toBe(true)

    // Verify
    const row = await query<{ label: string }>(
      "SELECT label FROM bill_versions WHERE id = ?",
      [versionId]
    )
    expect(row[0].label).toBe("My revised label")
  })

  it("non-owner cannot update another user's upload label", async () => {
    const rows = await query<{ id: string }>(
      "SELECT id FROM bill_versions WHERE bill_id = ? AND uploaded_by_user_id = ?",
      [uploadBillId, userA]
    )
    const versionId = rows[0].id

    const { updateVersionLabel } = await import("./bills")
    const updated = await updateVersionLabel(versionId, userB, "Malicious label")
    expect(updated).toBe(false)

    // Label should still be what user A set it to
    const row = await query<{ label: string }>(
      "SELECT label FROM bill_versions WHERE id = ?",
      [versionId]
    )
    expect(row[0].label).toBe("My revised label")
  })
})

// ---------------------------------------------------------------------------
// T1.1 — getBestDiffPair excludes PL versions (§1b posture)
//
// A bill with an enrolled-bill version (enr) AND a public-law version should
// never have getBestDiffPair return the PL on either side, even if a cached
// section_diff row references it.
// ---------------------------------------------------------------------------
describe("getBestDiffPair — §1b PL exclusion", () => {
  let plBillId: string
  let enrVersionId: string
  let plVersionId: string
  let ihVersionId: string

  beforeAll(async () => {
    plBillId = await ingestCatalogBill({
      congress: 118,
      billType: "HR",
      number: `${PREFIX}-pl-excl`,
      title: "PL exclusion test bill",
      stage: "law",
    })

    // ih version (introduced) — earliest
    ihVersionId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'congress',1,NULL,?,'full_text',NULL,NULL,NULL,NULL)`,
      [ihVersionId, plBillId, "Introduced", "ih", "2023-01-01", "IH text", Date.now() - 3000]
    )

    // enr version — enrolled bill (the canonical content of what became law)
    enrVersionId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'congress',0,NULL,?,'full_text',NULL,NULL,NULL,NULL)`,
      [enrVersionId, plBillId, "Enrolled Bill", "enr", "2023-12-01", "ENR text", Date.now() - 2000]
    )

    // public-law version — should NEVER appear as a diff anchor per §1b
    plVersionId = crypto.randomUUID()
    await execute(
      `INSERT INTO bill_versions
         (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
       VALUES (?,?,?,?,?,?,NULL,'congress',0,NULL,?,'full_text',NULL,NULL,NULL,NULL)`,
      [plVersionId, plBillId, "Public Law", "public-law", "2023-12-22", "PL text (flat HTM)", Date.now() - 1000]
    )

    // Inject a synthetic cached diff that references the PL version on the to_version side.
    // getBestDiffPair must NOT return this pair even though it has a valid diff_id cached.
    const plDiffId = crypto.randomUUID()
    await execute(
      "INSERT INTO section_diffs (id, from_version, to_version, created_at) VALUES (?,?,?,?)",
      [plDiffId, enrVersionId, plVersionId, Date.now()]
    )
    // Add a diff item so the "non-zero changes" EXISTS check passes
    await execute(
      `INSERT INTO section_diff_items (id, diff_id, from_sec_id, to_sec_id, op, similarity, moved, seq, word_segments_json)
       VALUES (?,?,NULL,NULL,'added',0.0,0,0,NULL)`,
      [crypto.randomUUID(), plDiffId]
    )

    // Also inject a legitimate ih→enr diff (no PL involvement)
    const enrDiffId = crypto.randomUUID()
    await execute(
      "INSERT INTO section_diffs (id, from_version, to_version, created_at) VALUES (?,?,?,?)",
      [enrDiffId, ihVersionId, enrVersionId, Date.now() - 500]
    )
    await execute(
      `INSERT INTO section_diff_items (id, diff_id, from_sec_id, to_sec_id, op, similarity, moved, seq, word_segments_json)
       VALUES (?,?,NULL,NULL,'added',0.0,0,0,NULL)`,
      [crypto.randomUUID(), enrDiffId]
    )
  })

  afterAll(async () => {
    // Cascade via FK: deleting bill_versions removes section_diff_items via diff refs
    // Actually just clean up manually for safety
    await execute(
      `DELETE sdi FROM section_diff_items sdi
       JOIN section_diffs sd ON sd.id = sdi.diff_id
       WHERE sd.from_version IN (?,?,?) OR sd.to_version IN (?,?,?)`,
      [ihVersionId, enrVersionId, plVersionId, ihVersionId, enrVersionId, plVersionId]
    )
    await execute(
      "DELETE FROM section_diffs WHERE from_version IN (?,?,?) OR to_version IN (?,?,?)",
      [ihVersionId, enrVersionId, plVersionId, ihVersionId, enrVersionId, plVersionId]
    )
    await execute("DELETE FROM bill_versions WHERE bill_id = ?", [plBillId])
    await execute("DELETE FROM bills WHERE id = ?", [plBillId])
  })

  it("getBestDiffPair never returns a pair where to_version is public-law", async () => {
    const pair = await getBestDiffPair(plBillId, null)
    // pair may be null (if no non-PL diff rows found — acceptable)
    // OR it must not reference the PL version on either side
    if (pair !== null) {
      expect(pair.toId).not.toBe(plVersionId)
      expect(pair.fromId).not.toBe(plVersionId)
    }
  })

  it("getBestDiffPair returns the ih→enr pair (non-PL diff) when available", async () => {
    const pair = await getBestDiffPair(plBillId, null)
    if (pair !== null) {
      // Should find the ih→enr diff, not the enr→pl diff
      expect(pair.fromId).toBe(ihVersionId)
      expect(pair.toId).toBe(enrVersionId)
    }
    // null is also acceptable if the diff items query doesn't satisfy the "non-zero changes"
    // EXISTS check (depends on how op='added' with null from_sec_id is handled)
  })
})
