#!/usr/bin/env tsx
/**
 * PDF/XML concordance harness (Phase γ.5b).
 *
 * For each specified bill, downloads the equivalent PDF from govinfo, extracts
 * and normalizes text, runs bill identification, parses sections, and compares
 * the result against the XML-derived sections already in the catalog.
 *
 * Usage (inside Docker):
 *   docker compose exec -T web npx tsx scripts/validate-pdf-xml-concordance.ts
 *   docker compose exec -T web npx tsx scripts/validate-pdf-xml-concordance.ts --bills hr-7148
 *   docker compose exec -T web npx tsx scripts/validate-pdf-xml-concordance.ts --bills hr-7148,hr-1968 --csv /tmp/out.csv
 *
 * Flags:
 *   --bills  Comma-separated bill refs: type-number (e.g. hr-7148, s-12).
 *            Defaults to all catalog bills that have at least one XML version.
 *   --csv    Override output CSV path. Default: artifacts/concordance-<ts>.csv
 *   --limit  Max bills to run (useful for quick smoke tests)
 *
 * Govinfo PDF URL pattern:
 *   https://www.govinfo.gov/content/pkg/BILLS-{congress}{type}{number}{slug}/pdf/BILLS-{congress}{type}{number}{slug}.pdf
 * e.g.:
 *   https://www.govinfo.gov/content/pkg/BILLS-119hr7148ih/pdf/BILLS-119hr7148ih.pdf
 *
 * Section concordance: for each PDF-derived section, we find the closest XML-
 * derived section by heading Jaccard ≥ 0.5, then measure body-level LCS ratio
 * (word LCS / max(pdfWords, xmlWords)).  Individual sections are capped at 50 KB.
 *
 * Retroactively validates the Phase β.5 ≥95% concordance criterion.
 */

import { mkdirSync, existsSync, writeFileSync } from "fs"
import { readFile } from "fs/promises"
import path from "path"
import { ensureDb, query, pool } from "@/lib/db"
import { normalizePdfText } from "@/lib/pdf-normalize"
import { identifyBill } from "@/lib/bill-identify"

// ---------------------------------------------------------------------------
// Version code → govinfo slug mapping
// Congress.gov uses hyphenated long names; govinfo uses short slugs.
// ---------------------------------------------------------------------------

const VERSION_CODE_TO_SLUG: Record<string, string> = {
  "introduced-in-house": "ih",
  "introduced-in-senate": "is",
  "engrossed-in-house": "eh",
  "engrossed-in-senate": "es",
  "enrolled-bill": "enr",
  "public-law": "enr",
  "placed-on-calendar-senate": "pcs",
  "placed-on-calendar-house": "pch",
  "referred-to-senate": "rds",
  "referred-to-house": "rfh",
  "held-at-desk-senate": "hds",
  "returned-to-the-house-by-unanimous-consent": "rfh",
  "engrossed-amendment-senate": "eas",
  "engrossed-amendment-house": "eah",
  "reported-in-house": "rh",
  "reported-in-senate": "rs",
  // Short codes (already slugs — used if someone passes them directly)
  ih: "ih", is: "is", eh: "eh", es: "es", enr: "enr", pcs: "pcs",
  eas: "eas", eah: "eah", rh: "rh", rs: "rs",
}

function versionCodeToSlug(code: string | null): string | null {
  if (!code) return null
  return VERSION_CODE_TO_SLUG[code] ?? null
}

// ---------------------------------------------------------------------------
// Inline LCS / Jaccard (no external dependency)
// ---------------------------------------------------------------------------

/** Token Jaccard similarity */
function tokenJaccard(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\s+/).filter(Boolean))
  const setB = new Set(b.toLowerCase().split(/\s+/).filter(Boolean))
  if (setA.size === 0 && setB.size === 0) return 1
  if (setA.size === 0 || setB.size === 0) return 0
  let inter = 0
  for (const t of setA) if (setB.has(t)) inter++
  return inter / (setA.size + setB.size - inter)
}

/**
 * Word-level LCS ratio: LCS(a, b) / max(|a|, |b|) where |x| is word count.
 * Capped at 50 KB total input to keep wall time reasonable.
 */
function wordLcsRatio(a: string, b: string): number {
  const MAX_BYTES = 50_000
  const aT = a.slice(0, MAX_BYTES)
  const bT = b.slice(0, MAX_BYTES)
  const aw = aT.toLowerCase().split(/\s+/).filter(Boolean)
  const bw = bT.toLowerCase().split(/\s+/).filter(Boolean)
  if (aw.length === 0 && bw.length === 0) return 1
  if (aw.length === 0 || bw.length === 0) return 0

  const maxLen = Math.max(aw.length, bw.length)
  // Use DP LCS. For very long sections cap both sides to 2000 words for O(N^2).
  const A = aw.slice(0, 2000)
  const B = bw.slice(0, 2000)
  const m = A.length
  const n = B.length
  // Rolling two-row DP
  let prev = new Uint16Array(n + 1)
  let curr = new Uint16Array(n + 1)
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      curr[j] = A[i - 1] === B[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1])
    }
    ;[prev, curr] = [curr, prev]
    curr.fill(0)
  }
  const lcs = prev[n]
  return lcs / Math.max(m, n, 1)
}

// ---------------------------------------------------------------------------
// DB types
// ---------------------------------------------------------------------------

interface CatalogBillRow {
  id: string
  number: string
  congress: number
  bill_type: string
  title: string
}

interface VersionRow {
  id: string
  bill_id: string
  version_code: string | null
  label: string
}

interface SectionRow {
  heading: string
  body: string
  seq: number
}

// ---------------------------------------------------------------------------
// Section extraction from plain text (mirrors section-parser fallback)
// ---------------------------------------------------------------------------

interface SimpleSection {
  heading: string
  body: string
}

/** Minimal plain-text section extractor (mirrors section-parser fallback). */
function extractSectionsFromText(text: string): SimpleSection[] {
  const SEC_RE = /^SEC(?:TION|\.)?\s*\d+[A-Z]?\s*[.—\-]\s*.+$/gim
  const lines = text.split("\n")
  const sections: SimpleSection[] = []
  let currentHeading: string | null = null
  const bodyLines: string[] = []

  const flush = () => {
    if (currentHeading !== null) {
      sections.push({ heading: currentHeading, body: bodyLines.join("\n").trim() })
    }
    bodyLines.length = 0
  }

  for (const line of lines) {
    const trimmed = line.trim()
    if (SEC_RE.test(trimmed)) {
      SEC_RE.lastIndex = 0
      flush()
      currentHeading = trimmed
    } else if (currentHeading !== null) {
      bodyLines.push(trimmed)
    }
  }
  flush()
  return sections
}

// ---------------------------------------------------------------------------
// CSV row type
// ---------------------------------------------------------------------------

interface CsvRow {
  bill: string
  congress: number
  slug: string
  pdf_size_kb: number
  identify_confidence: number
  identify_correct: boolean
  pdf_section_count: number
  xml_section_count: number
  heading_match_count: number
  avg_section_similarity: number
  total_seconds: number
}

// ---------------------------------------------------------------------------
// Download helper
// ---------------------------------------------------------------------------

async function downloadPdf(url: string, timeoutMs = 60_000): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) {
      console.warn(`  [skip] HTTP ${res.status}: ${url}`)
      return null
    }
    return Buffer.from(await res.arrayBuffer())
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(`  [skip] Download failed: ${msg}`)
    return null
  }
}

// ---------------------------------------------------------------------------
// Parse --bills flag: hr-7148 → { billType: "HR", number: "7148" }
// ---------------------------------------------------------------------------

function parseBillRef(ref: string): { billType: string; number: string } | null {
  const m = ref.trim().match(/^([a-z]+)-(\d+)$/i)
  if (!m) return null
  return { billType: m[1].toUpperCase(), number: m[2] }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  await ensureDb()

  const args = process.argv.slice(2)
  const billsArg = args.find((a) => a.startsWith("--bills"))?.split("=")[1]
    ?? args[args.indexOf("--bills") + 1]
  const csvArg = args.find((a) => a.startsWith("--csv"))?.split("=")[1]
    ?? (args.includes("--csv") ? args[args.indexOf("--csv") + 1] : undefined)
  const limitArg = args.find((a) => a.startsWith("--limit"))?.split("=")[1]
    ?? (args.includes("--limit") ? args[args.indexOf("--limit") + 1] : undefined)
  const maxBills = limitArg ? parseInt(limitArg, 10) : Infinity

  // Resolve bill list from DB
  let catalogBills: CatalogBillRow[]
  if (billsArg && billsArg !== "undefined") {
    const refs = billsArg.split(",").map((s) => s.trim()).filter(Boolean)
    const parsed = refs.map(parseBillRef).filter(Boolean) as { billType: string; number: string }[]
    if (parsed.length === 0) {
      console.error("No valid bill refs in --bills. Use format: hr-7148,s-1234")
      process.exit(1)
    }
    // Build OR query
    const clauses = parsed.map(() => "(bill_type = ? AND number = ?)").join(" OR ")
    const params = parsed.flatMap((p) => [p.billType, p.number])
    catalogBills = await query<CatalogBillRow>(
      `SELECT id, number, congress, bill_type, title FROM bills WHERE ${clauses}`,
      params
    )
  } else {
    // All bills with at least one XML version
    catalogBills = await query<CatalogBillRow>(
      `SELECT DISTINCT b.id, b.number, b.congress, b.bill_type, b.title
       FROM bills b
       JOIN bill_versions bv ON bv.bill_id = b.id
       WHERE bv.xml IS NOT NULL AND bv.uploaded_by_user_id IS NULL
       ORDER BY b.congress DESC, b.bill_type, b.number
       LIMIT 100`
    )
  }

  if (catalogBills.length === 0) {
    console.log("No catalog bills found matching criteria.")
    process.exit(0)
  }

  console.log(`\nRunning concordance for ${Math.min(catalogBills.length, maxBills)} bill(s).\n`)

  // Set up artifacts dir
  const artifactsDir = path.join(process.cwd(), "artifacts")
  if (!existsSync(artifactsDir)) mkdirSync(artifactsDir, { recursive: true })

  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const csvPath = csvArg ?? path.join(artifactsDir, `concordance-${ts}.csv`)

  const csvRows: CsvRow[] = []
  const pdfParse = (await import("pdf-parse")).default

  let billsRun = 0

  for (const bill of catalogBills) {
    if (billsRun >= maxBills) break
    billsRun++

    const billRef = `${bill.bill_type}-${bill.number} (${bill.congress}th)`
    console.log(`\n[${billsRun}/${Math.min(catalogBills.length, maxBills)}] ${billRef}`)

    const t0 = Date.now()

    // Fetch XML versions for this bill
    const xmlVersions = await query<VersionRow>(
      `SELECT id, bill_id, version_code, label FROM bill_versions
       WHERE bill_id = ? AND xml IS NOT NULL AND uploaded_by_user_id IS NULL
       ORDER BY created_at ASC`,
      [bill.id]
    )

    if (xmlVersions.length === 0) {
      console.log("  [skip] No XML versions in catalog")
      continue
    }

    // Pick the first XML version with a known govinfo slug (prefer IH/IS)
    let targetVersion: VersionRow | null = null
    let slug: string | null = null

    for (const v of xmlVersions) {
      const s = versionCodeToSlug(v.version_code)
      if (s) {
        targetVersion = v
        slug = s
        // Prefer the introduced version (IH/IS) since we often have that PDF cached
        if (s === "ih" || s === "is") break
      }
    }

    if (!targetVersion || !slug) {
      console.log(`  [skip] No known govinfo slug for any version (codes: ${xmlVersions.map(v => v.version_code).join(", ")})`)
      continue
    }

    console.log(`  Using version: ${targetVersion.version_code} → slug: ${slug}`)

    // --- Check for local cached PDF (e.g. /tmp/hr7148ih.pdf) ---
    const localPdfPath = `/tmp/${bill.bill_type.toLowerCase()}${bill.number}${slug}.pdf`
    let pdfBuffer: Buffer | null = null

    try {
      pdfBuffer = await readFile(localPdfPath)
      console.log(`  Using cached PDF: ${localPdfPath} (${(pdfBuffer.length / 1024).toFixed(0)} KB)`)
    } catch {
      // Not cached — download from govinfo
      const billTypeGovinfo = bill.bill_type.toLowerCase()
      const govUrl = `https://www.govinfo.gov/content/pkg/BILLS-${bill.congress}${billTypeGovinfo}${bill.number}${slug}/pdf/BILLS-${bill.congress}${billTypeGovinfo}${bill.number}${slug}.pdf`
      console.log(`  Downloading: ${govUrl}`)
      pdfBuffer = await downloadPdf(govUrl)
    }

    if (!pdfBuffer) {
      console.log("  [skip] PDF unavailable")
      continue
    }

    const pdfSizeKb = Math.round(pdfBuffer.length / 1024)

    // --- Parse and normalize PDF ---
    let rawText: string
    try {
      const parsed = await pdfParse(pdfBuffer)
      rawText = parsed.text
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn(`  [skip] pdf-parse failed: ${msg}`)
      continue
    }

    const { text: normalizedText } = normalizePdfText(rawText.trim())
    console.log(`  PDF normalized: ${(normalizedText.length / 1024).toFixed(0)} KB text`)

    // --- Bill identification ---
    let identifyConfidence = 0
    let identifyCorrect = false
    try {
      const candidates = await identifyBill(normalizedText)
      if (candidates.length > 0) {
        const top = candidates[0]
        identifyConfidence = top.confidence
        identifyCorrect =
          top.billType === bill.bill_type && top.number === bill.number
        console.log(
          `  Identify: confidence=${top.confidence.toFixed(3)} correct=${identifyCorrect} ` +
          `(matched ${top.billType}-${top.number})`
        )
      } else {
        console.log("  Identify: no candidates returned")
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn(`  Identify error: ${msg}`)
    }

    // --- Section extraction from PDF ---
    const pdfSections = extractSectionsFromText(normalizedText)
    const pdfSectionCount = pdfSections.length
    console.log(`  PDF sections: ${pdfSectionCount}`)

    // --- Load XML-derived sections from DB ---
    const xmlSections = await query<SectionRow>(
      `SELECT bs.heading, bs.body, bs.seq FROM bill_sections bs
       WHERE bs.version_id = ?
       ORDER BY bs.seq ASC`,
      [targetVersion.id]
    )

    // If no sections in DB yet, do a quick in-memory parse of the XML text
    let xmlSectionList: SimpleSection[]
    if (xmlSections.length > 0) {
      xmlSectionList = xmlSections.map((r) => ({ heading: r.heading, body: r.body }))
    } else {
      // Parse XML text from DB
      const versionTextRow = await query<{ text: string | null }>(
        "SELECT text FROM bill_versions WHERE id = ? LIMIT 1",
        [targetVersion.id]
      )
      const xmlText = versionTextRow[0]?.text ?? ""
      xmlSectionList = extractSectionsFromText(xmlText)
    }

    const xmlSectionCount = xmlSectionList.length
    console.log(`  XML sections: ${xmlSectionCount}`)

    // --- Heading match count ---
    let headingMatchCount = 0
    const usedXmlIdx = new Set<number>()
    for (const pdfSec of pdfSections) {
      for (let xi = 0; xi < xmlSectionList.length; xi++) {
        if (usedXmlIdx.has(xi)) continue
        const j = tokenJaccard(pdfSec.heading, xmlSectionList[xi].heading)
        if (j >= 0.5) {
          headingMatchCount++
          usedXmlIdx.add(xi)
          break
        }
      }
    }

    // --- Section-level content similarity ---
    const similarities: number[] = []
    const usedXmlIdx2 = new Set<number>()
    for (const pdfSec of pdfSections) {
      // Match each PDF section to its best XML heading counterpart
      let bestXmlIdx = -1
      let bestJaccard = -1
      for (let xi = 0; xi < xmlSectionList.length; xi++) {
        if (usedXmlIdx2.has(xi)) continue
        const j = tokenJaccard(pdfSec.heading, xmlSectionList[xi].heading)
        if (j > bestJaccard && j >= 0.3) {
          bestJaccard = j
          bestXmlIdx = xi
        }
      }
      if (bestXmlIdx >= 0) {
        usedXmlIdx2.add(bestXmlIdx)
        const sim = wordLcsRatio(pdfSec.body, xmlSectionList[bestXmlIdx].body)
        similarities.push(sim)
      }
    }

    const avgSectionSimilarity =
      similarities.length > 0
        ? similarities.reduce((a, b) => a + b, 0) / similarities.length
        : 0

    const totalSeconds = (Date.now() - t0) / 1000

    console.log(
      `  Heading matches: ${headingMatchCount}/${Math.max(pdfSectionCount, 1)} ` +
      `(${((headingMatchCount / Math.max(pdfSectionCount, 1)) * 100).toFixed(0)}%)`
    )
    console.log(
      `  Avg section similarity: ${(avgSectionSimilarity * 100).toFixed(1)}%`
    )
    console.log(`  Elapsed: ${totalSeconds.toFixed(1)}s`)

    csvRows.push({
      bill: `${bill.bill_type}-${bill.number}`,
      congress: bill.congress,
      slug,
      pdf_size_kb: pdfSizeKb,
      identify_confidence: Math.round(identifyConfidence * 1000) / 1000,
      identify_correct: identifyCorrect,
      pdf_section_count: pdfSectionCount,
      xml_section_count: xmlSectionCount,
      heading_match_count: headingMatchCount,
      avg_section_similarity: Math.round(avgSectionSimilarity * 1000) / 1000,
      total_seconds: Math.round(totalSeconds * 10) / 10,
    })
  }

  // ---------------------------------------------------------------------------
  // Summary table
  // ---------------------------------------------------------------------------

  if (csvRows.length === 0) {
    console.log("\nNo bills processed — nothing to report.")
    await pool.end()
    process.exit(0)
  }

  console.log("\n" + "=".repeat(72))
  console.log("CONCORDANCE SUMMARY")
  console.log("=".repeat(72))

  const n = csvRows.length
  const meanConfidence = csvRows.reduce((s, r) => s + r.identify_confidence, 0) / n
  const pctCorrect = csvRows.filter((r) => r.identify_correct).length / n
  const meanHeadingConcordance =
    csvRows.reduce(
      (s, r) => s + r.heading_match_count / Math.max(r.pdf_section_count, r.xml_section_count, 1),
      0
    ) / n
  const meanContentSimilarity =
    csvRows.reduce((s, r) => s + r.avg_section_similarity, 0) / n

  console.log(`Bills run:                  ${n}`)
  console.log(`Mean identify confidence:   ${(meanConfidence * 100).toFixed(1)}%`)
  console.log(`Identify correct:           ${(pctCorrect * 100).toFixed(0)}% (${csvRows.filter((r) => r.identify_correct).length}/${n})`)
  console.log(`Mean heading concordance:   ${(meanHeadingConcordance * 100).toFixed(1)}%`)
  console.log(`Mean content similarity:    ${(meanContentSimilarity * 100).toFixed(1)}%`)
  console.log(`β.5 ≥95% criterion:         ${meanHeadingConcordance >= 0.95 ? "PASS" : "BELOW THRESHOLD (see notes)"}`)

  console.log("\nPer-bill breakdown:")
  console.log(
    "  " +
    "Bill".padEnd(14) +
    "Slug".padEnd(6) +
    "Conf".padEnd(7) +
    "Ok".padEnd(4) +
    "PDF§".padEnd(6) +
    "XML§".padEnd(6) +
    "HdMt".padEnd(6) +
    "Sim%".padEnd(7) +
    "t(s)"
  )
  for (const r of csvRows) {
    console.log(
      "  " +
      `${r.bill}`.padEnd(14) +
      r.slug.padEnd(6) +
      r.identify_confidence.toFixed(3).padEnd(7) +
      (r.identify_correct ? "Y" : "N").padEnd(4) +
      String(r.pdf_section_count).padEnd(6) +
      String(r.xml_section_count).padEnd(6) +
      String(r.heading_match_count).padEnd(6) +
      `${(r.avg_section_similarity * 100).toFixed(0)}%`.padEnd(7) +
      r.total_seconds.toFixed(1)
    )
  }

  // Flag any unexpectedly low concordance bills
  const lowBills = csvRows.filter(
    (r) => r.heading_match_count / Math.max(r.pdf_section_count, r.xml_section_count, 1) < 0.7
  )
  if (lowBills.length > 0) {
    console.log(`\n[FLAG] Low heading concordance (<70%) — investigate before γ.6:`)
    for (const r of lowBills) {
      const concordance = r.heading_match_count / Math.max(r.pdf_section_count, r.xml_section_count, 1)
      console.log(
        `  ${r.bill} slug=${r.slug} pdf_secs=${r.pdf_section_count} xml_secs=${r.xml_section_count} heading_match=${r.heading_match_count} (${(concordance * 100).toFixed(0)}%)`
      )
    }
  }

  // ---------------------------------------------------------------------------
  // Write CSV
  // ---------------------------------------------------------------------------

  const header = Object.keys(csvRows[0]).join(",")
  const lines = csvRows.map((r) =>
    Object.values(r)
      .map((v) => {
        const s = String(v)
        return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s
      })
      .join(",")
  )
  writeFileSync(csvPath, [header, ...lines].join("\n"))
  console.log(`\nCSV written to: ${csvPath}`)

  await pool.end()
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
