/**
 * backfill-deltatrack.ts
 *
 * Re-diffs all cached section_diffs that were computed by the TypeScript fallback
 * (i.e., word_segments_json is NULL on all their items) using the DeltaTrack engine.
 *
 * Safe to run multiple times — skips pairs that already have word_segments populated.
 * Deletes the old section_diffs row and its items, then calls getOrComputeSectionDiff
 * which re-runs DeltaTrack and persists the new result.
 *
 * Usage:
 *   docker compose run --rm web tsx scripts/backfill-deltatrack.ts [--dry-run] [--limit N]
 */

import { query, execute, ensureDb } from "../src/lib/db"
import { getOrComputeSectionDiff } from "../src/lib/section-diff"

const args = process.argv.slice(2)
const dryRun = args.includes("--dry-run")
const limitArg = args.find((a) => a.startsWith("--limit="))
const limit = limitArg ? parseInt(limitArg.split("=")[1]) : Infinity

async function main() {
  await ensureDb()

  // Find all section_diffs pairs where:
  // 1. Both versions have XML (DeltaTrack-eligible)
  // 2. ALL items have word_segments_json = NULL (meaning fallback was used, or DeltaTrack skipped segs)
  //    OR the diff has 0 items (empty fallback result)
  //
  // We detect "TypeScript fallback" diffs by checking whether ANY item has word_segments_json.
  // DeltaTrack sets word_segments_json on modified/moved items; fallback never does.
  //
  // Note: some DeltaTrack diffs will also have NULL word_segments on sections that exceed BODY_CAP
  // (30KB). We skip those using the secondary check: both versions must have non-null XML.

  interface DiffRow {
    diff_id: string
    from_version: string
    to_version: string
    has_segments: number
    item_count: number
  }

  const candidates = await query<DiffRow>(`
    SELECT
      sd.id AS diff_id,
      sd.from_version,
      sd.to_version,
      MAX(sdi.word_segments_json IS NOT NULL) AS has_segments,
      COUNT(sdi.id) AS item_count
    FROM section_diffs sd
    JOIN bill_versions fv ON fv.id = sd.from_version
    JOIN bill_versions tv ON tv.id = sd.to_version
    LEFT JOIN section_diff_items sdi ON sdi.diff_id = sd.id
    WHERE fv.xml IS NOT NULL
      AND tv.xml IS NOT NULL
    GROUP BY sd.id, sd.from_version, sd.to_version
    HAVING has_segments = 0
    ORDER BY sd.created_at DESC
  `)

  const eligible = candidates.slice(0, Number.isFinite(limit) ? limit : undefined)

  console.log(`Found ${candidates.length} diffs eligible for DeltaTrack backfill.`)
  console.log(`Processing ${eligible.length}${dryRun ? " (dry run)" : ""}.`)

  let success = 0
  let failed = 0

  for (let i = 0; i < eligible.length; i++) {
    const { diff_id, from_version, to_version, item_count } = eligible[i]
    const pct = Math.round(((i + 1) / eligible.length) * 100)
    process.stdout.write(`[${i + 1}/${eligible.length}] ${pct}% re-diffing ${from_version.slice(0, 8)}→${to_version.slice(0, 8)} (was ${item_count} items)... `)

    if (dryRun) {
      console.log("skip (dry-run)")
      continue
    }

    try {
      // Delete old diff (cascade deletes items and financial_changes via FK)
      await execute(
        "DELETE FROM section_diffs WHERE id = ?",
        [diff_id]
      )

      // Re-compute via DeltaTrack — reads full item set from DB after persist
      const diff = await getOrComputeSectionDiff(from_version, to_version, {
        afterSeq: null,
        limit: 1,
        filter: "all",
        includeSummary: true,
      })

      const s = diff.summary!
      console.log(`OK — ${s.total} items (${s.modified} mod, ${s.added} add, ${s.removed} rem)`)
      success++
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 80) : String(err)
      console.log(`FAIL — ${msg}`)
      failed++
    }
  }

  console.log(`\nDone. Success: ${success}, Failed: ${failed}`)
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
