/**
 * Deep privacy boundary test for Phase γ.3.
 *
 * Seeds a private upload version, then probes the running web app via fetch
 * (no auth — anonymous viewer) and also calls bills.ts directly (with viewer
 * context) to verify the boundary holds.
 *
 * Run: docker compose exec -T web npx tsx scripts/privacy-curl-test.ts
 */

import { randomUUID } from "crypto"
import { query, ensureDb } from "@/lib/db"
import {
  getCatalogBillById,
  getBestDiffPair,
} from "@/lib/bills"

const BASE = "http://localhost:3000"

type Check = { name: string; pass: boolean; detail: string }
const results: Check[] = []

function check(name: string, pass: boolean, detail = "") {
  results.push({ name, pass, detail })
  console.log(`  ${pass ? "✅" : "❌"}  ${name}${detail ? "  — " + detail : ""}`)
}

async function fetchJson(path: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
  const res = await fetch(BASE + path, init)
  let body: unknown
  try { body = await res.json() } catch { body = null }
  return { status: res.status, body }
}

async function main() {
  await ensureDb()

  // -------------------------------------------------------------------------
  // Setup
  // -------------------------------------------------------------------------
  console.log("\n=== Setup ===")

  // Pick a real catalog bill that has at least one public version (HR 7148)
  const billRow = await query<{ id: string; congress: number; bill_type: string; number: string; title: string }>(
    `SELECT id, congress, bill_type, number, title FROM bills WHERE bill_type = 'HR' AND number = '7148' LIMIT 1`
  )
  if (billRow.length === 0) { console.error("HR 7148 not in catalog — seed first"); process.exit(1) }
  const bill = billRow[0]
  console.log(`Target bill: ${bill.bill_type} ${bill.number} (${bill.id})`)

  // Find user A (uploader) and user B (other user)
  const users = await query<{ id: string; email: string }>(
    `SELECT id, email FROM users WHERE email IN ('mike@test.com','jane@example.com') ORDER BY email`
  )
  if (users.length < 2) { console.error("need at least 2 test users"); process.exit(1) }
  const userA = users[0]  // jane
  const userB = users[1]  // mike
  console.log(`User A (uploader): ${userA.email} (${userA.id})`)
  console.log(`User B (other):    ${userB.email} (${userB.id})`)

  // Find a public version of HR 7148 to use as the "to" side of a diff later
  const publicVersions = await query<{ id: string; source: string }>(
    `SELECT id, source FROM bill_versions WHERE bill_id = ? AND (uploaded_by_user_id IS NULL) LIMIT 1`,
    [bill.id]
  )
  if (publicVersions.length === 0) { console.error("no public version of HR 7148 found"); process.exit(1) }
  const publicVersion = publicVersions[0]
  console.log(`Public version: ${publicVersion.id} (source=${publicVersion.source})`)

  // -------------------------------------------------------------------------
  // Insert a private upload version owned by user A
  // -------------------------------------------------------------------------
  const privateVersionId = randomUUID()
  const uniqueSearchToken = `PRIVACY_TEST_TOKEN_${Date.now()}`

  await query(
    `INSERT INTO bill_versions
       (id, bill_id, version_code, label, date, text, xml, source,
        congress_url, uploaded_by_user_id, kind, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 'upload', NULL, ?, 'full_text', UNIX_TIMESTAMP())`,
    [
      privateVersionId,
      bill.id,
      `upload-test-${Date.now()}`,
      "Private draft for privacy test",
      "2026-06-01",
      `${uniqueSearchToken} this is a private upload that should NOT be visible to other users or anonymous viewers.`,
      userA.id,
    ]
  )
  console.log(`Inserted private version ${privateVersionId} for user A`)

  // Also write a row into bill_sections so search index hits something
  await query(
    `INSERT INTO bill_sections (id, version_id, match_path, display_path, seq, heading, body, created_at)
     VALUES (?, ?, 'sec-1', 'Sec. 1', 1, 'Private test section', ?, UNIX_TIMESTAMP())`,
    [randomUUID(), privateVersionId, `${uniqueSearchToken} body text for FTS`]
  )

  // Track for cleanup
  const cleanup: Array<() => Promise<unknown>> = []
  cleanup.push(async () => query(`DELETE FROM bill_sections WHERE version_id = ?`, [privateVersionId]))
  cleanup.push(async () => query(`DELETE FROM bill_versions WHERE id = ?`, [privateVersionId]))

  try {
    // -----------------------------------------------------------------------
    // 1. Direct DB-layer privacy tests (bills.ts functions)
    // -----------------------------------------------------------------------
    console.log("\n=== bills.ts visibility filter ===")

    const anonView = await getCatalogBillById(bill.id, null)
    const aView = await getCatalogBillById(bill.id, userA.id)
    const bView = await getCatalogBillById(bill.id, userB.id)

    const anonHasPrivate = anonView?.versions?.some((v) => v.id === privateVersionId) ?? false
    const aHasPrivate = aView?.versions?.some((v) => v.id === privateVersionId) ?? false
    const bHasPrivate = bView?.versions?.some((v) => v.id === privateVersionId) ?? false

    check("Anonymous: getCatalogBillById hides private upload", !anonHasPrivate)
    check("Owner: getCatalogBillById INCLUDES own private upload", aHasPrivate)
    check("Other user: getCatalogBillById hides private upload", !bHasPrivate)

    // getBestDiffPair: owner should be able to pair private upload with public
    const pairA = await getBestDiffPair(bill.id, userA.id)
    const pairAnon = await getBestDiffPair(bill.id, null)
    const pairAUsesPrivate =
      pairA?.fromId === privateVersionId || pairA?.toId === privateVersionId
    const pairAnonUsesPrivate =
      pairAnon?.fromId === privateVersionId || pairAnon?.toId === privateVersionId
    check("Anonymous getBestDiffPair never selects private upload", !pairAnonUsesPrivate,
          `pair=${pairAnon?.fromId?.slice(0,8)}→${pairAnon?.toId?.slice(0,8)}`)
    // Note: pairA may or may not pick the private version (depends on whether a more recent public pair exists);
    // we only assert it COULD pick it (no error) and is not strictly the private one for anon
    check("Owner getBestDiffPair returns a valid pair", pairA !== null,
          `pair=${pairA?.fromId?.slice(0,8)}→${pairA?.toId?.slice(0,8)} usesPrivate=${pairAUsesPrivate}`)

    // -----------------------------------------------------------------------
    // 2. HTTP-layer anonymous probes
    // -----------------------------------------------------------------------
    console.log("\n=== HTTP anonymous probes ===")

    // 2a. /api/bills/[id]/versions — route returns ARRAY directly. Must include
    //     at least one public version, and must NOT include the private one.
    const versionsRes = await fetchJson(`/api/bills/${bill.id}/versions`)
    const versionsArray = Array.isArray(versionsRes.body)
      ? (versionsRes.body as { id: string }[])
      : []
    const versionIds = versionsArray.map((v) => v.id)
    check(`Anonymous GET /api/bills/${bill.id.slice(0,8)}.../versions returns at least one PUBLIC version`,
          versionIds.length >= 1 && versionIds.includes(publicVersion.id),
          `status=${versionsRes.status} count=${versionIds.length} includesPublic=${versionIds.includes(publicVersion.id)}`)
    check(`Anonymous GET .../versions does NOT include private`,
          !versionIds.includes(privateVersionId),
          `count=${versionIds.length}`)

    // 2b. /api/bills/[id]/diff?from=<private>&to=<public> — should be blocked
    const diffRes = await fetchJson(
      `/api/bills/${bill.id}/diff?from=${privateVersionId}&to=${publicVersion.id}`
    )
    check("Anonymous diff request involving private version is blocked",
          diffRes.status === 401 || diffRes.status === 403 || diffRes.status === 404,
          `status=${diffRes.status}`)

    // 2c. /api/search/?q=<unique token> — should NOT return private upload
    const searchRes = await fetchJson(`/api/search?q=${encodeURIComponent(uniqueSearchToken)}`)
    const searchBody = searchRes.body as { results?: { versionId?: string; bill_version_id?: string }[] } | null
    const searchHits = searchBody?.results ?? []
    const searchLeakedPrivate = searchHits.some((r) => r.versionId === privateVersionId || r.bill_version_id === privateVersionId)
    check(`Anonymous search for unique private token does NOT leak version`,
          !searchLeakedPrivate,
          `status=${searchRes.status} hits=${searchHits.length}`)

    // 2d. /api/bills/[id]/base-text — endpoint returns bill's base (public) version,
    //     not a versionId param. Verify it does NOT return our private upload's content.
    const baseTextRes = await fetchJson(`/api/bills/${bill.id}/base-text`)
    const baseTextBody = baseTextRes.body as { versionId?: string; text?: string } | null
    const leakedViaBaseText =
      baseTextBody?.versionId === privateVersionId ||
      (baseTextBody?.text?.includes(uniqueSearchToken) ?? false)
    check("Anonymous base-text does NOT return private version",
          !leakedViaBaseText,
          `status=${baseTextRes.status} returnedVersionId=${baseTextBody?.versionId?.slice(0,8)}`)

    // 2e. PATCH label without auth → 401
    const patchRes = await fetchJson(
      `/api/bills/${bill.id}/versions/${privateVersionId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "Hacked label" }),
      }
    )
    check("Anonymous PATCH version label is blocked",
          patchRes.status === 401 || patchRes.status === 403,
          `status=${patchRes.status}`)

    // 2f. Inspect endpoint without auth → 401 (sanity check)
    const inspectRes = await fetchJson(`/api/catalog/upload/inspect`, { method: "POST", body: new FormData() })
    check("Anonymous POST /api/catalog/upload/inspect is blocked",
          inspectRes.status === 401, `status=${inspectRes.status}`)

    // 2g. Commit endpoint without auth → 401
    const commitRes = await fetchJson(`/api/catalog/upload/commit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uploadToken: "fake", mode: "standalone", title: "x" }),
    })
    check("Anonymous POST /api/catalog/upload/commit is blocked",
          commitRes.status === 401, `status=${commitRes.status}`)

    // -----------------------------------------------------------------------
    // 3. Verify the label was NOT changed by the anonymous PATCH attempt
    // -----------------------------------------------------------------------
    console.log("\n=== Post-attack state ===")
    const labelCheck = await query<{ label: string }>(`SELECT label FROM bill_versions WHERE id = ?`, [privateVersionId])
    check("Private version label unchanged after anonymous PATCH attempt",
          labelCheck[0]?.label === "Private draft for privacy test",
          `label=${labelCheck[0]?.label}`)

  } finally {
    // -----------------------------------------------------------------------
    // Cleanup
    // -----------------------------------------------------------------------
    console.log("\n=== Cleanup ===")
    for (const fn of cleanup) {
      try { await fn() } catch (e) { console.error("cleanup err:", e) }
    }
    console.log("Cleaned up test rows.")
  }

  // -------------------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------------------
  const passed = results.filter((r) => r.pass).length
  const failed = results.filter((r) => !r.pass).length
  console.log(`\n=== Summary: ${passed}/${results.length} checks passed (${failed} failed) ===`)
  if (failed > 0) {
    for (const r of results.filter((r) => !r.pass)) console.log(`  FAILED: ${r.name} — ${r.detail}`)
    process.exit(1)
  }
  process.exit(0)
}

main().catch((e) => { console.error(e); process.exit(1) })
