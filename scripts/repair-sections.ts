#!/usr/bin/env tsx
/**
 * Re-extract sections and recompute diffs for bills that have text but no sections.
 * Run this after sync-govinfo to backfill the section/diff data for existing versions.
 *
 * Usage:
 *   docker compose exec web npm run repair:sections
 *   docker compose exec web npm run repair:sections -- --bill-id <uuid>
 */

import { ensureDb, pool, query } from "@/lib/db"
import { getOrExtractSections } from "@/lib/section-parser"
import { getOrComputeSectionDiff } from "@/lib/section-diff"

async function main(): Promise<void> {
  const billId = process.argv.find((_, i) => process.argv[i - 1] === "--bill-id")

  await ensureDb()

  // Find all bills that have at least one version without sections
  const where = billId ? "AND b.id = ?" : ""
  const params = billId ? [billId] : []

  const bills = await query<{ id: string; number: string; bill_type: string }>(
    `SELECT DISTINCT b.id, b.number, b.bill_type FROM bills b
     JOIN bill_versions v ON v.bill_id = b.id
     LEFT JOIN bill_sections s ON s.version_id = v.id
     WHERE s.id IS NULL ${where}`,
    params
  )

  console.log(`Found ${bills.length} bills needing section extraction`)

  let totalSections = 0
  let totalDiffs = 0

  for (const bill of bills) {
    const label = `${bill.bill_type}-${bill.number}`
    const versions = await query<{ id: string; label: string }>(
      "SELECT id, label FROM bill_versions WHERE bill_id = ? ORDER BY IFNULL(NULLIF(date, ''), '9999') ASC",
      [bill.id]
    )

    let billSections = 0
    for (const v of versions) {
      try {
        const secs = await getOrExtractSections(v.id)
        if (secs.length > 0) {
          billSections += secs.length
          totalSections += secs.length
        }
      } catch (err) {
        console.warn(`  ${label} ${v.label}: sections failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    // Compute diffs between consecutive version pairs
    let diffs = 0
    for (let i = 1; i < versions.length; i++) {
      try {
        const diff = await getOrComputeSectionDiff(versions[i - 1].id, versions[i].id)
        if (diff) {
          diffs++
          totalDiffs++
        }
      } catch (err) {
        console.warn(`  ${label} diff failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    console.log(`  ${label}: ${billSections} sections, ${diffs} diffs computed`)
  }

  console.log(`\nDone: ${totalSections} sections, ${totalDiffs} diffs across ${bills.length} bills`)
  await pool.end()
}

main().catch((err) => {
  console.error("Fatal:", err instanceof Error ? err.message : err)
  process.exit(1)
})
