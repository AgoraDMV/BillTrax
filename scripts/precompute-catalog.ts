/**
 * precompute-catalog — batch backfill of section diffs for the local catalog.
 *
 * For each bill (or a --congress slice), walks versions in DATE order and
 * computes:
 *   1. Each consecutive pair (v[i-1] → v[i])
 *   2. The base → latest pair if more than 2 versions exist
 *
 * Bypasses the queue intentionally: backfill should not compete with
 * user-triggered work. Process-local p-limit(1) keeps memory predictable.
 * Idempotent: skips pairs already in section_diffs.
 *
 * Usage:
 *   docker compose run --rm web npm run precompute:catalog
 *   docker compose run --rm web npm run precompute:catalog -- --congress 119
 *   docker compose run --rm web npm run precompute:catalog -- --bill-id <uuid>
 *   docker compose run --rm web npm run precompute:catalog -- --dry-run
 */

import { ensureDb, query, queryOne, pool } from "@/lib/db"
import { getOrComputeSectionDiff } from "@/lib/section-diff"

interface Args {
  congress: number | null
  billId: string | null
  dryRun: boolean
}

function parseArgs(argv: string[]): Args {
  let congress: number | null = null
  let billId: string | null = null
  let dryRun = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--congress") congress = Number(argv[++i])
    else if (a === "--bill-id") billId = argv[++i]
    else if (a === "--dry-run") dryRun = true
  }
  return { congress, billId, dryRun }
}

async function selectBills(args: Args): Promise<{ id: string; label: string }[]> {
  if (args.billId) {
    const r = await queryOne<{ id: string; number: string; congress: number }>(
      "SELECT id, number, congress FROM bills WHERE id = ?",
      [args.billId]
    )
    return r ? [{ id: r.id, label: `${r.congress}-${r.number}` }] : []
  }
  const params: unknown[] = []
  let sql = "SELECT id, number, congress FROM bills"
  if (args.congress) {
    sql += " WHERE congress = ?"
    params.push(args.congress)
  }
  sql += " ORDER BY congress DESC, created_at ASC"
  const rows = await query<{ id: string; number: string; congress: number }>(sql, params)
  return rows.map((r) => ({ id: r.id, label: `${r.congress}-${r.number}` }))
}

async function billVersions(
  billId: string
): Promise<{ id: string; date: string | null; sec_count: number }[]> {
  return await query<{ id: string; date: string | null; sec_count: number }>(
    `SELECT bv.id, bv.date,
            (SELECT COUNT(*) FROM bill_sections bs WHERE bs.version_id = bv.id) AS sec_count
     FROM bill_versions bv
     WHERE bv.bill_id = ?
     ORDER BY IFNULL(NULLIF(bv.date, ''), '9999') ASC, bv.version_code ASC`,
    [billId]
  )
}

async function diffAlreadyCached(from: string, to: string): Promise<boolean> {
  const r = await queryOne<{ id: string }>(
    "SELECT id FROM section_diffs WHERE from_version = ? AND to_version = ?",
    [from, to]
  )
  return !!r
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  await ensureDb()
  const bills = await selectBills(args)
  console.log(`precompute-catalog: ${bills.length} bill(s) ${args.dryRun ? "(dry-run)" : ""}`)

  let pairsComputed = 0
  let pairsSkippedCached = 0
  let pairsSkippedNoSections = 0
  let pairsErrored = 0

  for (const bill of bills) {
    const versions = await billVersions(bill.id)
    if (versions.length < 2) continue

    const candidates: { from: string; to: string }[] = []
    for (let i = 1; i < versions.length; i++) {
      candidates.push({ from: versions[i - 1].id, to: versions[i].id })
    }
    if (versions.length > 2) {
      candidates.push({ from: versions[0].id, to: versions[versions.length - 1].id })
    }

    for (const pair of candidates) {
      const fromV = versions.find((v) => v.id === pair.from)!
      const toV = versions.find((v) => v.id === pair.to)!
      if (fromV.sec_count === 0 || toV.sec_count === 0) {
        console.log(`  ${bill.label} skip (0 sections — run repair-xml): ${pair.from.slice(0, 8)}→${pair.to.slice(0, 8)}`)
        pairsSkippedNoSections++
        continue
      }
      if (await diffAlreadyCached(pair.from, pair.to)) {
        pairsSkippedCached++
        continue
      }
      if (args.dryRun) {
        console.log(`  ${bill.label} would compute ${pair.from.slice(0, 8)}→${pair.to.slice(0, 8)}`)
        continue
      }
      try {
        const t0 = Date.now()
        const diff = await getOrComputeSectionDiff(pair.from, pair.to, {
          afterSeq: null,
          limit: 1,
          filter: "all",
          includeSummary: false,
        })
        console.log(`  ${bill.label} ok ${pair.from.slice(0, 8)}→${pair.to.slice(0, 8)} diff=${diff.id.slice(0, 8)} ms=${Date.now() - t0}`)
        pairsComputed++
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 100) : String(err)
        console.warn(`  ${bill.label} ERROR ${pair.from.slice(0, 8)}→${pair.to.slice(0, 8)}: ${msg}`)
        pairsErrored++
      }
    }
  }

  console.log(`\nprecompute-catalog complete:`)
  console.log(`  computed:           ${pairsComputed}`)
  console.log(`  skipped (cached):   ${pairsSkippedCached}`)
  console.log(`  skipped (0 sec):    ${pairsSkippedNoSections}`)
  console.log(`  errored:            ${pairsErrored}`)
  await pool.end()
}

main().catch((err) => {
  console.error("precompute-catalog fatal:", err)
  process.exit(1)
})
