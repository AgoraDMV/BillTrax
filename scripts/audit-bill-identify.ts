/**
 * audit-bill-identify.ts
 *
 * For each bill in the catalog that has at least one bill_versions.text row,
 * runs extractSignals() on the first 8 KB and reports extraction quality
 * metrics. Writes a per-row CSV to artifacts/ and prints a summary table.
 *
 * Usage:
 *   docker compose exec -T web npx tsx scripts/audit-bill-identify.ts
 */

import { writeFileSync, mkdirSync, existsSync } from "fs"
import path from "path"
import { query } from "@/lib/db"
import { extractSignals } from "@/lib/bill-identify"

// ---------------------------------------------------------------------------
// Token Jaccard (duplicated here so this script is self-contained)
// ---------------------------------------------------------------------------

function tokenJaccard(a: string, b: string): number {
  const setA = new Set(a.split(/\s+/).filter(Boolean))
  const setB = new Set(b.split(/\s+/).filter(Boolean))
  if (setA.size === 0 && setB.size === 0) return 1
  if (setA.size === 0 || setB.size === 0) return 0
  let intersection = 0
  for (const token of setA) {
    if (setB.has(token)) intersection++
  }
  return intersection / (setA.size + setB.size - intersection)
}

/** Lowercase, strip punctuation, collapse whitespace */
function normalizeForComparison(s: string): string {
  return s.toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim()
}

// ---------------------------------------------------------------------------
// DB types
// ---------------------------------------------------------------------------

interface AuditRow {
  bill_id: string
  bill_type: string
  number: string
  congress: number
  short_title: string | null
  sponsor: string | null
  version_text: string
}

// ---------------------------------------------------------------------------
// CSV row
// ---------------------------------------------------------------------------

interface CsvRow {
  bill_type: string
  number: string
  congress: number
  db_short_title: string
  extracted_bill_number: string
  bill_number_matches_db: boolean
  title_source: string
  extracted_title: string
  title_jaccard: number
  db_sponsor: string
  extracted_sponsor: string
  sponsor_match: boolean
  section_headings_count: number
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  // Fetch all bills + their most-recently-created version text (first 8 KB).
  // Use a subquery to pick the latest version per bill (avoids only_full_group_by).
  const rows = await query<AuditRow>(
    `SELECT
       b.id          AS bill_id,
       b.bill_type,
       b.number,
       b.congress,
       b.short_title,
       b.sponsor,
       LEFT(bv.text, 8192) AS version_text
     FROM bills b
     JOIN bill_versions bv ON bv.id = (
       SELECT bv2.id
       FROM bill_versions bv2
       WHERE bv2.bill_id = b.id
         AND LENGTH(bv2.text) > 100
       ORDER BY bv2.created_at DESC
       LIMIT 1
     )
     ORDER BY b.bill_type, b.congress DESC, b.number`
  )

  console.log(`\nLoaded ${rows.length} bill+version rows from catalog.\n`)

  const csvRows: CsvRow[] = []
  let failures: string[] = []

  for (const row of rows) {
    const sig = extractSignals(row.version_text)

    // Bill number match
    const dbRef = `${row.bill_type}-${row.number}`
    const extractedRef =
      sig.billType && sig.billNumber ? `${sig.billType}-${sig.billNumber}` : ""
    const billNumberMatchesDb =
      sig.billType === row.bill_type && sig.billNumber === row.number

    // Title Jaccard
    let titleJaccard = 0
    if (sig.normalizedTitle && row.short_title) {
      titleJaccard = tokenJaccard(
        sig.normalizedTitle,
        normalizeForComparison(row.short_title)
      )
    }

    // Flag unexpected failures
    if (sig.titleSource === "none" && row.short_title) {
      failures.push(
        `${dbRef} (${row.congress}) — titleSource=none but DB has short_title: "${row.short_title}"`
      )
    }

    // Sponsor
    const dbSponsorLastName = row.sponsor
      ? row.sponsor
          .toUpperCase()
          .split(/[\s,]+/)
          .find((t) => /^[A-Z]{2,}$/.test(t)) ?? ""
      : ""
    const sponsorMatch = !!(
      sig.sponsorLastName &&
      dbSponsorLastName &&
      sig.sponsorLastName === dbSponsorLastName
    )

    csvRows.push({
      bill_type: row.bill_type,
      number: row.number,
      congress: row.congress,
      db_short_title: row.short_title ?? "",
      extracted_bill_number: extractedRef,
      bill_number_matches_db: billNumberMatchesDb,
      title_source: sig.titleSource,
      extracted_title: sig.normalizedTitle ?? "",
      title_jaccard: Math.round(titleJaccard * 100) / 100,
      db_sponsor: row.sponsor ?? "",
      extracted_sponsor: sig.sponsorLastName ?? "",
      sponsor_match: sponsorMatch,
      section_headings_count: sig.sectionHeadings.length,
    })
  }

  // ---------------------------------------------------------------------------
  // Aggregation
  // ---------------------------------------------------------------------------

  function aggrByType(type: string) {
    const subset = csvRows.filter((r) => r.bill_type === type)
    if (subset.length === 0) return null

    const n = subset.length
    const billNumOk = subset.filter((r) => r.bill_number_matches_db).length
    const titleExtracted = subset.filter((r) => r.extracted_title.length > 0).length

    // Title source breakdown
    const sources = ["may-be-cited-as", "fallback-marker", "fallback-position", "none"] as const
    const sourceStats = sources.map((src) => {
      const inSrc = subset.filter((r) => r.title_source === src)
      const count = inSrc.length
      // Only compute jaccard for rows that have a DB short_title to compare against
      const withShortTitle = inSrc.filter((r) => r.db_short_title.length > 0)
      const avgJaccard =
        withShortTitle.length > 0
          ? withShortTitle.reduce((sum, r) => sum + r.title_jaccard, 0) /
            withShortTitle.length
          : null
      return { src, count, avgJaccard }
    })

    const sponsorRows = subset.filter((r) => r.db_sponsor.length > 0)
    const sponsorMatched = subset.filter((r) => r.sponsor_match).length

    return { type, n, billNumOk, titleExtracted, sourceStats, sponsorMatched, sponsorTotal: n }
  }

  // ---------------------------------------------------------------------------
  // Print summary table
  // ---------------------------------------------------------------------------

  console.log("=== AUDIT SUMMARY ===\n")

  for (const type of ["HR", "S"] as const) {
    const stats = aggrByType(type)
    if (!stats) continue

    console.log(
      `${type}  n=${stats.n}  bill_number=${stats.billNumOk}/${stats.n} (${pct(stats.billNumOk, stats.n)}%)  title_extracted=${stats.titleExtracted}/${stats.n}  sponsor=${stats.sponsorMatched}/${stats.sponsorTotal}`
    )
    for (const s of stats.sourceStats) {
      if (s.count === 0) continue
      const jaccardStr =
        s.avgJaccard !== null
          ? `  avg_jaccard=${s.avgJaccard.toFixed(2)}`
          : ""
      console.log(
        `    ${s.src}=${s.count}${jaccardStr}`
      )
    }
    console.log()
  }

  // ---------------------------------------------------------------------------
  // Print unexpected failures
  // ---------------------------------------------------------------------------

  if (failures.length > 0) {
    console.log(`=== UNEXPECTED FAILURES (titleSource=none with known short_title) ===`)
    for (const f of failures) console.log(`  - ${f}`)
    console.log()
  } else {
    console.log("=== No titleSource=none failures for bills with known short_title ===\n")
  }

  // ---------------------------------------------------------------------------
  // Write CSV
  // ---------------------------------------------------------------------------

  const artifactsDir = path.join(process.cwd(), "artifacts")
  if (!existsSync(artifactsDir)) mkdirSync(artifactsDir, { recursive: true })

  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const csvPath = path.join(artifactsDir, `audit-bill-identify-${ts}.csv`)

  const header = Object.keys(csvRows[0] ?? {}).join(",")
  const lines = csvRows.map((r) =>
    Object.values(r)
      .map((v) => {
        const s = String(v)
        return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s
      })
      .join(",")
  )
  writeFileSync(csvPath, [header, ...lines].join("\n"))
  console.log(`CSV written to: ${csvPath}`)

  process.exit(0)
}

function pct(num: number, denom: number): string {
  return denom === 0 ? "0" : ((num / denom) * 100).toFixed(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
