#!/usr/bin/env tsx
/**
 * Fetch and store bill XML for versions that have a congress_url ending in .xml
 * but no xml column content. Re-extracts sections and recomputes diffs afterward.
 *
 * Also fills in diffs for any multi-version bill that has sections but no diffs
 * (e.g. after a partial run that crashed before the diff phase).
 *
 * Usage:
 *   docker compose exec web npm run repair:xml
 *   docker compose exec web npm run repair:xml -- --bill-id <uuid>
 */

import { ensureDb, pool, query, execute } from "@/lib/db"
import { extractSectionsForVersion, persistSections } from "@/lib/section-parser"
import { getOrComputeSectionDiff } from "@/lib/section-diff"

async function fetchText(url: string, timeoutMs = 30_000): Promise<string> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return ""
    return res.text()
  } catch {
    return ""
  }
}

async function computeDiffsForBill(billId: string): Promise<number> {
  const allVersions = await query<{ id: string }>(
    "SELECT id FROM bill_versions WHERE bill_id = ? ORDER BY IFNULL(NULLIF(date, ''), '9999') ASC",
    [billId]
  )
  let diffs = 0
  for (let i = 1; i < allVersions.length; i++) {
    try {
      await execute(
        "DELETE FROM section_diffs WHERE from_version = ? AND to_version = ?",
        [allVersions[i - 1].id, allVersions[i].id]
      )
      const diff = await getOrComputeSectionDiff(allVersions[i - 1].id, allVersions[i].id)
      if (diff) diffs++
    } catch (err) {
      console.warn(`  diff failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return diffs
}

async function main(): Promise<void> {
  const billId = process.argv.find((_, i) => process.argv[i - 1] === "--bill-id")

  await ensureDb()

  const where = billId ? "AND b.id = ?" : ""
  const params = billId ? [billId] : []

  // Phase 1: fetch missing XML and re-extract sections
  const versions = await query<{ id: string; bill_id: string; version_code: string; congress_url: string }>(
    `SELECT v.id, v.bill_id, v.version_code, v.congress_url
     FROM bill_versions v
     JOIN bills b ON b.id = v.bill_id
     WHERE v.xml IS NULL
       AND v.congress_url IS NOT NULL
       AND v.congress_url LIKE '%.xml'
       ${where}
     ORDER BY v.bill_id, v.created_at ASC`,
    params
  )

  console.log(`Found ${versions.length} versions needing XML fetch`)

  let fetched = 0
  let failed = 0
  const xmlBillIds = new Set<string>()

  for (const v of versions) {
    try {
      const xml = await fetchText(v.congress_url)
      if (!xml.trim()) {
        console.warn(`  ${v.version_code} (${v.id.slice(0, 8)}): empty response from ${v.congress_url}`)
        failed++
        continue
      }

      await execute("UPDATE bill_versions SET xml = ? WHERE id = ?", [xml, v.id])
      await execute("DELETE FROM bill_sections WHERE version_id = ?", [v.id])

      const sections = await extractSectionsForVersion(v.id)
      await persistSections(v.id, sections)

      console.log(`  ${v.version_code} (${v.id.slice(0, 8)}): ${sections.length} sections`)
      fetched++
      xmlBillIds.add(v.bill_id)
    } catch (err) {
      console.warn(`  ${v.version_code} (${v.id.slice(0, 8)}): ${err instanceof Error ? err.message : String(err)}`)
      failed++
    }
  }

  // Phase 2: compute diffs for bills touched by phase 1 AND any multi-version bill missing diffs
  const missingDiffRows = await query<{ bill_id: string }>(
    `SELECT DISTINCT v.bill_id
     FROM bill_versions v
     JOIN bills b ON b.id = v.bill_id
     WHERE NOT EXISTS (
       SELECT 1 FROM section_diffs sd
       WHERE sd.from_version = v.id OR sd.to_version = v.id
     )
     AND (SELECT COUNT(*) FROM bill_versions v2 WHERE v2.bill_id = v.bill_id) > 1
     ${where}`,
    params
  )

  const allDiffBillIds = new Set<string>([...xmlBillIds, ...missingDiffRows.map((r) => r.bill_id)])

  console.log(`\nRecomputing diffs for ${allDiffBillIds.size} bills...`)
  let totalDiffs = 0

  for (const bid of allDiffBillIds) {
    totalDiffs += await computeDiffsForBill(bid)
  }

  console.log(`\nDone: ${fetched} XML fetched, ${failed} failed, ${totalDiffs} diffs recomputed`)
  await pool.end()
}

main().catch((err) => {
  console.error("Fatal:", err instanceof Error ? err.message : err)
  process.exit(1)
})
