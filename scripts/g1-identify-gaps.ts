#!/usr/bin/env tsx
/**
 * G1 Gap Identifier — finds bills for the G1 launch slice that are NOT
 * yet in the BillTrax catalog.
 *
 * G1 target:
 *   - 119th Congress: all appropriations bills already in the catalog
 *     (sync-govinfo already covers these)
 *   - 113th–118th Congress: one most-recent enacted appropriations bill
 *     or NDAA per congress (for year-over-year comparison dimension)
 *
 * The "most-recent enacted" heuristic:
 *   We scan govinfo BILLSTATUS ZIP for each congress+type, filter to bills
 *   with a <laws> element (i.e. enacted), then pick the one with the
 *   highest bill number (proxy for "most recent" in that congress).
 *
 * Usage:
 *   docker compose exec -T web npx tsx scripts/g1-identify-gaps.ts
 */

import AdmZip from "adm-zip"
import { XMLParser } from "fast-xml-parser"
import { ensureDb, pool, query } from "@/lib/db"
import { extractPublicLawNumber } from "./sync-govinfo"

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const OLDER_CONGRESSES = [118, 117, 116, 115, 114, 113]
const TYPES_TO_SCAN = ["hr", "s", "hjres", "sjres"]

// For older congresses we look for either:
//   1. Consolidated/omnibus appropriations
//   2. Individual appropriations bills
//   3. NDAA (Armed Services)
//
// Committee codes in BILLSTATUS: hsap00 (House Appropriations),
// ssap00 (Senate Appropriations), hsas00 (House Armed Services)
const APPROPRIATIONS_COMMITTEE_KEYWORDS = [
  "appropriations",
  "armed services",
]

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface CandidateBill {
  congress: number
  billType: string
  number: string
  title: string
  publicLawNumber: string | null
  committeeMatched: boolean
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function zipUrl(congress: number, type: string): string {
  const t = type.toLowerCase()
  return `https://www.govinfo.gov/bulkdata/BILLSTATUS/${congress}/${t}/BILLSTATUS-${congress}-${t}.zip`
}

function textOf(val: unknown): string {
  if (val == null) return ""
  if (typeof val === "string") return val
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>
    if ("#text" in obj) return String(obj["#text"] ?? "")
  }
  return String(val)
}

function safeArr<T>(x: T[] | T | null | undefined): T[] {
  if (!x) return []
  return Array.isArray(x) ? x : [x]
}

async function fetchBuffer(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    if (!res.ok) {
      console.warn(`  HTTP ${res.status}: ${url}`)
      return null
    }
    return Buffer.from(await res.arrayBuffer())
  } catch (err) {
    console.warn(`  Fetch failed: ${url}: ${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}

// ---------------------------------------------------------------------------
// Scan one BILLSTATUS ZIP for enacted appropriations / NDAA bills
// ---------------------------------------------------------------------------
async function scanZipForEnactedAppropriation(
  congress: number,
  type: string,
  parser: XMLParser
): Promise<CandidateBill[]> {
  const url = zipUrl(congress, type)
  console.log(`  Scanning ${url}`)
  const buf = await fetchBuffer(url)
  if (!buf) return []

  const zip = new AdmZip(buf)
  const entries = zip.getEntries().filter((e) => !e.isDirectory && e.entryName.endsWith(".xml"))
  console.log(`    ${entries.length} entries`)

  const candidates: CandidateBill[] = []

  for (const entry of entries) {
    const xmlText = entry.getData().toString("utf8")
    let root: unknown
    try {
      root = parser.parse(xmlText)
    } catch {
      continue
    }
    const bill = (root as Record<string, unknown>)?.billStatus as Record<string, unknown>
    const b = bill?.bill as Record<string, unknown> | null
    if (!b) continue

    // Must have a public law entry
    const plNum = extractPublicLawNumber(b as Parameters<typeof extractPublicLawNumber>[0])
    if (!plNum) continue

    // Must be an appropriations or armed services bill
    const committees = safeArr(
      (b.committees as { item?: unknown[] } | null)?.item
    ).map((c) => {
      const comm = c as { name?: unknown; systemCode?: unknown }
      return textOf(comm.name).toLowerCase()
    })

    const titleText = textOf(b.title).toLowerCase()
    const committeeMatched = committees.some((c) =>
      APPROPRIATIONS_COMMITTEE_KEYWORDS.some((kw) => c.includes(kw))
    ) || APPROPRIATIONS_COMMITTEE_KEYWORDS.some((kw) => titleText.includes(kw))

    if (!committeeMatched) continue

    candidates.push({
      congress,
      billType: textOf(b.type ?? type).toUpperCase(),
      number: textOf(b.number),
      title: textOf(b.title),
      publicLawNumber: plNum,
      committeeMatched,
    })
  }

  console.log(`    Found ${candidates.length} enacted appropriations/NDAA bills`)
  return candidates
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  await ensureDb()

  // 1. Read existing catalog
  const existing = await query<{ congress: number; bill_type: string; number: string }>(
    "SELECT congress, bill_type, number FROM bills"
  )
  const existingSet = new Set(
    existing.map((b) => `${b.congress}-${b.bill_type}-${b.number}`)
  )
  console.log(`Catalog has ${existing.length} bills`)

  // 2. For older congresses: scan govinfo for enacted appropriations / NDAA
  const parser = new XMLParser({
    isArray: (name) => name === "item",
    ignoreDeclaration: true,
    parseTagValue: false,
  })

  const gaps: Array<{
    congress: number
    billType: string
    number: string
    title: string
    publicLawNumber: string | null
    reason: string
  }> = []

  for (const congress of OLDER_CONGRESSES) {
    console.log(`\n--- Congress ${congress} ---`)
    const allCandidates: CandidateBill[] = []

    for (const type of TYPES_TO_SCAN) {
      const candidates = await scanZipForEnactedAppropriation(congress, type, parser)
      allCandidates.push(...candidates)
    }

    if (allCandidates.length === 0) {
      console.log(`  No enacted appropriations candidates found for congress ${congress}`)
      continue
    }

    // Sort by bill number descending (largest = most recent in this congress)
    allCandidates.sort((a, b) => {
      const na = parseInt(a.number) || 0
      const nb = parseInt(b.number) || 0
      return nb - na
    })

    // Group by bill type to pick the best per type
    const byType = new Map<string, CandidateBill>()
    for (const c of allCandidates) {
      const key = c.billType
      if (!byType.has(key)) {
        byType.set(key, c)
      }
    }

    // Try to find: (1) omnibus/consolidated approps, (2) NDAA, (3) any individual approps
    // Score by preference
    type ScoredBill = CandidateBill & { score: number }
    const scored: ScoredBill[] = allCandidates.map((c) => {
      const t = c.title.toLowerCase()
      let score = 0
      if (t.includes("consolidated")) score += 10
      if (t.includes("omnibus")) score += 9
      if (t.includes("full-year")) score += 8
      if (t.includes("national defense authorization")) score += 7
      if (t.includes("appropriations")) score += 5
      return { ...c, score }
    })
    scored.sort((a, b) => b.score - a.score || parseInt(b.number) - parseInt(a.number))

    // Pick top-2: one appropriations omnibus + one NDAA
    const picked = new Set<string>()
    const toAdd: CandidateBill[] = []
    for (const c of scored) {
      const key = `${c.congress}-${c.billType}-${c.number}`
      if (picked.has(key)) continue
      if (existingSet.has(key)) {
        console.log(`  ALREADY IN CATALOG: ${key} — ${c.title.slice(0, 60)}`)
        picked.add(key)
        continue
      }
      toAdd.push(c)
      picked.add(key)
      if (toAdd.length >= 2) break // max 2 per congress for G1 (1 approps + 1 NDAA)
    }

    for (const c of toAdd) {
      const key = `${c.congress}-${c.billType}-${c.number}`
      console.log(`  GAP: ${key} PL=${c.publicLawNumber} — ${c.title.slice(0, 70)}`)
      gaps.push({
        congress: c.congress,
        billType: c.billType,
        number: c.number,
        title: c.title,
        publicLawNumber: c.publicLawNumber,
        reason: `Enacted appropriations/NDAA from congress ${c.congress}`,
      })
    }
  }

  await pool.end()

  // 3. Report
  console.log("\n=== G1 GAP LIST ===")
  console.log(`Total gaps: ${gaps.length}`)
  for (const g of gaps) {
    console.log(`  ${g.congress}-${g.billType}-${g.number}  PL=${g.publicLawNumber}  "${g.title.slice(0, 60)}"`)
  }

  // Emit machine-readable format for piping to G1 ingest script
  console.log("\n=== INGEST COMMANDS ===")
  for (const g of gaps) {
    const typeNum = `${g.billType.toLowerCase()}-${g.number}`
    console.log(`npm run ingest -- --congress ${g.congress} --bill ${typeNum} --no-summaries`)
  }
}

main().catch((err) => {
  console.error("Fatal:", err instanceof Error ? err.message : String(err))
  process.exit(1)
})
