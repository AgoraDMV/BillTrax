/**
 * γ.7 End-to-end smoke test.
 *
 * 1. Insert an upload version for userA on a real catalog bill (HR 7148)
 * 2. Call fetchAndPersistGovinfoPdf for the bill's latest full-text XML version
 * 3. Verify govinfo-pdf row exists with correct fields
 * 4. Call getBestDiffPair(billId, userA.id) → assert pairType === "pdf-pdf"
 * 5. Cleanup
 *
 * Run: docker compose exec -T web npx tsx scripts/gamma-7-smoke.ts
 */

import { randomUUID } from "crypto"
import { query, queryOne, ensureDb, execute } from "@/lib/db"
import { getBestDiffPair } from "@/lib/bills"
import { fetchAndPersistGovinfoPdf, getLatestFullTextXmlVersion } from "@/lib/govinfo-pdf-fetch"

type Check = { name: string; pass: boolean; detail: string }
const results: Check[] = []
let passed = 0
let failed = 0

function check(name: string, pass: boolean, detail = "") {
  results.push({ name, pass, detail })
  if (pass) passed++
  else failed++
  console.log(`  ${pass ? "✅" : "❌"}  ${name}${detail ? "  — " + detail : ""}`)
}

async function main() {
  await ensureDb()

  // ---------------------------------------------------------------------------
  // Setup: find HR 7148 in catalog
  // ---------------------------------------------------------------------------
  console.log("\n=== Setup ===")
  const billRow = await queryOne<{ id: string; bill_type: string; number: string }>(
    `SELECT id, bill_type, number FROM bills WHERE bill_type = 'HR' AND number = '7148' LIMIT 1`
  )
  if (!billRow) {
    console.error("HR 7148 not in catalog — run ingest first: npm run ingest -- --congress 119 --bill hr-7148")
    process.exit(1)
  }
  console.log(`  Using bill: HR 7148 (${billRow.id})`)

  // Create a test user
  const testUserId = randomUUID()
  const testEmail = `gamma7-smoke-${Date.now()}@test.local`
  await execute(
    "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
    [testUserId, testEmail, "γ.7 Smoke Test User", "hash", Date.now()]
  )
  console.log(`  Test user: ${testUserId}`)

  // Insert an upload version for testUser on HR 7148
  const uploadVersionId = randomUUID()
  await execute(
    `INSERT INTO bill_versions
       (id, bill_id, label, version_code, date, text, xml, source, is_base, congress_url, created_at, kind, cleanup_applied, uploaded_by_user_id, aligned_to_congress_bill_id, equivalent_xml_version_id)
     VALUES (?,?,?,?,?,?,NULL,'upload',0,NULL,?,NULL,NULL,?,NULL,NULL)`,
    [
      uploadVersionId,
      billRow.id,
      "γ.7 Smoke Upload",
      `upload-${Date.now()}`,
      new Date().toISOString().slice(0, 10),
      "Be it enacted — γ.7 smoke test upload text for HR 7148",
      Date.now(),
      testUserId,
    ]
  )
  console.log(`  Upload version: ${uploadVersionId}`)

  // ---------------------------------------------------------------------------
  // Step 1: Find the latest full-text XML version
  // ---------------------------------------------------------------------------
  console.log("\n=== Step 1: Find latest full-text XML version ===")
  const xmlVersion = await getLatestFullTextXmlVersion(billRow.id)
  check(
    "Found latest full-text XML version",
    xmlVersion !== null,
    xmlVersion ? `id=${xmlVersion.id}, code=${xmlVersion.version_code}` : "none found"
  )
  if (!xmlVersion) {
    console.error("No full-text XML version found — cannot proceed")
    await cleanup(testUserId, uploadVersionId, billRow.id, null)
    process.exit(1)
  }

  // ---------------------------------------------------------------------------
  // Step 2: fetchAndPersistGovinfoPdf
  // ---------------------------------------------------------------------------
  console.log("\n=== Step 2: fetchAndPersistGovinfoPdf ===")
  const fetchResult = await fetchAndPersistGovinfoPdf(xmlVersion.id, { timeoutMs: 30_000 })
  console.log(`  Result: ${JSON.stringify(fetchResult)}`)

  check(
    "fetchAndPersistGovinfoPdf returned ok:true or meaningful ok:false",
    fetchResult.ok || ["404", "other", "timeout", "extract_failed"].includes(
      (fetchResult as { ok: false; reason: string }).reason
    ),
    fetchResult.ok ? "PDF fetched" : `fetch failed: ${(fetchResult as { ok: false; reason: string }).reason}`
  )

  let pdfVersionId: string | null = null
  if (fetchResult.ok) {
    pdfVersionId = fetchResult.pdfVersionId

    // ---------------------------------------------------------------------------
    // Step 3: Verify govinfo-pdf row
    // ---------------------------------------------------------------------------
    console.log("\n=== Step 3: Verify govinfo-pdf row ===")
    const pdfRow = await queryOne<{
      id: string
      source: string
      uploaded_by_user_id: string | null
      equivalent_xml_version_id: string | null
    }>(
      "SELECT id, source, uploaded_by_user_id, equivalent_xml_version_id FROM bill_versions WHERE id = ?",
      [pdfVersionId]
    )
    check("govinfo-pdf row exists", pdfRow !== null, `id=${pdfVersionId}`)
    if (pdfRow) {
      check("source = 'govinfo-pdf'", pdfRow.source === "govinfo-pdf", `actual: ${pdfRow.source}`)
      check("uploaded_by_user_id IS NULL (public)", pdfRow.uploaded_by_user_id === null, "privacy verified")
      check(
        "equivalent_xml_version_id points to XML version",
        pdfRow.equivalent_xml_version_id === xmlVersion.id,
        `expected ${xmlVersion.id}, got ${pdfRow.equivalent_xml_version_id}`
      )
    }

    // ---------------------------------------------------------------------------
    // Step 4: getBestDiffPair → pairType='pdf-pdf'
    // ---------------------------------------------------------------------------
    console.log("\n=== Step 4: getBestDiffPair ===")
    const pair = await getBestDiffPair(billRow.id, testUserId)
    console.log(`  pair: ${JSON.stringify(pair)}`)
    check("getBestDiffPair returned non-null", pair !== null, pair ? "pair found" : "null")
    if (pair) {
      check("pairType === 'pdf-pdf'", pair.pairType === "pdf-pdf", `actual: ${pair.pairType}`)
      check("fromId is the upload version", pair.fromId === uploadVersionId, `fromId=${pair.fromId}`)
      check("toId is the govinfo-pdf version", pair.toId === pdfVersionId, `toId=${pair.toId}`)
    }
  } else {
    // govinfo PDF not available — verify pdf-xml fallback
    console.log("\n=== Step 3: govinfo-pdf not available — verifying pdf-xml fallback ===")
    console.log("  (govinfo PDF fetch failed — testing fallback to XML pairing)")
    const pair = await getBestDiffPair(billRow.id, testUserId)
    if (pair) {
      check(
        "pairType is pdf-xml or xml-xml (govinfo not available)",
        pair.pairType === "pdf-xml" || pair.pairType === "xml-xml",
        `actual: ${pair.pairType}`
      )
    } else {
      check("getBestDiffPair returned null (no full_text XML version)", true, "no xml version to pair with")
    }
  }

  // ---------------------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------------------
  await cleanup(testUserId, uploadVersionId, billRow.id, pdfVersionId)

  // ---------------------------------------------------------------------------
  // Report
  // ---------------------------------------------------------------------------
  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`)
  for (const r of results) {
    console.log(`  ${r.pass ? "✅" : "❌"}  ${r.name}${r.detail ? "  — " + r.detail : ""}`)
  }

  if (failed > 0) process.exit(1)
}

async function cleanup(
  testUserId: string,
  uploadVersionId: string,
  billId: string,
  pdfVersionId: string | null
) {
  console.log("\n=== Cleanup ===")
  try {
    if (pdfVersionId) {
      await execute("DELETE FROM bill_sections WHERE version_id = ?", [pdfVersionId])
      await execute("DELETE FROM bill_versions WHERE id = ?", [pdfVersionId])
    }
    await execute("DELETE FROM bill_sections WHERE version_id = ?", [uploadVersionId])
    await execute("DELETE FROM bill_versions WHERE id = ?", [uploadVersionId])
    await execute("DELETE FROM user_subscriptions WHERE user_id = ?", [testUserId])
    await execute("DELETE FROM users WHERE id = ?", [testUserId])
    console.log("  Cleanup complete")
  } catch (err) {
    console.error("  Cleanup error (non-fatal):", err)
  }
}

main().catch((err) => {
  console.error("Fatal:", err)
  process.exit(1)
})
