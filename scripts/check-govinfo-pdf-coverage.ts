/**
 * Empirical check: for catalog bill_versions older than 7 days, does the
 * govinfo PDF actually exist alongside the XML? Run a HEAD request per
 * version (no body download) and tally hit/miss.
 *
 * Usage: docker compose exec -T web npx tsx scripts/check-govinfo-pdf-coverage.ts [--limit 50]
 */

import { query, ensureDb } from "@/lib/db"

interface VersionRow {
  id: string
  bill_id: string
  congress: number
  bill_type: string
  number: string
  version_code: string | null
  source: string
  created_at: number
}

function pdfUrl(congress: number, type: string, number: string, slug: string): string {
  const pkg = `BILLS-${congress}${type.toLowerCase()}${number}${slug.toLowerCase()}`
  return `https://www.govinfo.gov/content/pkg/${pkg}/pdf/${pkg}.pdf`
}

async function head(url: string, timeoutMs = 10000): Promise<number> {
  const ctrl = new AbortController()
  const tm = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { method: "HEAD", signal: ctrl.signal })
    return res.status
  } catch {
    return -1
  } finally {
    clearTimeout(tm)
  }
}

async function main() {
  await ensureDb()

  const limitArg = process.argv.indexOf("--limit")
  const limit = limitArg >= 0 ? parseInt(process.argv[limitArg + 1] ?? "50") : 50

  // Use the bill's publication date (`bv.date`), not the DB ingest time
  // (`created_at` is NULL on most rows). Filter to versions published ≥7 days ago.
  const cutoff = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().slice(0, 10)

  const rows = await query<VersionRow>(
    `SELECT bv.id, bv.bill_id, b.congress, b.bill_type, b.number,
            bv.version_code, bv.source, bv.created_at
       FROM bill_versions bv
       JOIN bills b ON b.id = bv.bill_id
      WHERE bv.source = 'congress'
        AND bv.version_code IS NOT NULL
        AND bv.date IS NOT NULL
        AND bv.date < ?
        AND bv.uploaded_by_user_id IS NULL
      ORDER BY RAND()
      LIMIT ${limit}`,
    [cutoff]
  )

  console.log(`Checking ${rows.length} congress-sourced versions older than 7 days...\n`)
  console.log("STATUS  CONGRESS  BILL          SLUG              URL".replace(/\s+/g, "  "))
  console.log("------  --------  ------------  ----------------  ---")

  const byStatus = new Map<string, number>()
  const byType = new Map<string, { hit: number; total: number }>()

  let i = 0
  for (const r of rows) {
    i++
    const slug = (r.version_code ?? "").toString()
    if (!slug) {
      const key = "no-slug"
      byStatus.set(key, (byStatus.get(key) ?? 0) + 1)
      continue
    }
    const url = pdfUrl(r.congress, r.bill_type, r.number, slug)
    const status = await head(url)
    const statusLabel = status === 200 ? "200✓" : status === 404 ? "404✗" : status === -1 ? "ERR" : String(status)

    const typeSlot = byType.get(r.bill_type) ?? { hit: 0, total: 0 }
    typeSlot.total++
    if (status === 200) typeSlot.hit++
    byType.set(r.bill_type, typeSlot)

    byStatus.set(statusLabel, (byStatus.get(statusLabel) ?? 0) + 1)
    console.log(`[${i.toString().padStart(2)}/${rows.length}] ${statusLabel.padEnd(6)}  ${r.congress.toString().padEnd(8)}  ${(r.bill_type + " " + r.number).padEnd(12)}  ${slug.padEnd(16)}  ${url}`)
  }

  console.log("\n=== Status distribution ===")
  for (const [s, n] of [...byStatus.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${s.padEnd(10)} ${n} (${Math.round(100 * n / rows.length)}%)`)
  }

  console.log("\n=== By bill type ===")
  for (const [t, s] of byType) {
    console.log(`  ${t.padEnd(8)} ${s.hit}/${s.total} (${Math.round(100 * s.hit / s.total)}%)`)
  }

  const totalHit = (byStatus.get("200✓") ?? 0)
  console.log(`\n=== Overall: ${totalHit}/${rows.length} = ${Math.round(100 * totalHit / rows.length)}% PDF coverage ===`)

  process.exit(0)
}

main().catch((e) => { console.error(e); process.exit(1) })
