/**
 * Bill identification — given normalized PDF text, return candidate matches
 * against the catalog with confidence scores.
 *
 * Signals (weights sum to 1.0):
 *   billNumberMatch:      0.55  (exact bill-type + number match)
 *   titleSimilarity:      0.20  (token Jaccard between extracted and DB title)
 *   congressMatch:        0.10  (exact congress number; off-by-one = 0.3)
 *   sponsorMatch:         0.10  (last-name exact match against bills.sponsor)
 *   sectionHeadingOverlap: 0.05 (fraction of first-5 headings matching catalog)
 *
 * Only the first 3 KB of text is inspected for signal extraction (bill number,
 * congress, title). Sponsor search uses first 6 KB. Section headings search
 * the full text.
 * No more than 3 section-heading DB queries per identification call.
 */

import { query } from "@/lib/db"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BillCandidate {
  billId: string
  congress: number
  billType: string
  number: string
  title: string
  confidence: number // 0..1
  signals: {
    billNumberMatch?: { found: string; weight: number; score: number }
    titleSimilarity?: { score: number; weight: number }
    congressMatch?: { score: number; weight: number }
    sponsorMatch?: { found: string; weight: number; score: number }
    sectionHeadingOverlap?: { matched: number; total: number; weight: number; score: number }
  }
}

export const IDENTIFY_CONFIDENCE_THRESHOLDS = {
  high: 0.85,
  medium: 0.55,
} as const

// ---------------------------------------------------------------------------
// Signal weights (must sum to 1.0)
// ---------------------------------------------------------------------------

const W_BILL_NUMBER = 0.55
const W_TITLE = 0.20
const W_CONGRESS = 0.10
const W_SPONSOR = 0.10
const W_SECTION_HEADINGS = 0.05

// ---------------------------------------------------------------------------
// Signal extraction helpers
// ---------------------------------------------------------------------------

/** Extracted signals from the PDF text head */
export interface ExtractedSignals {
  billType: string | null
  billNumber: string | null
  congress: number | null
  normalizedTitle: string | null
  /** How the title was extracted */
  titleSource: "may-be-cited-as" | "fallback-marker" | "fallback-position" | "none"
  sponsorLastName: string | null
  sectionHeadings: string[]
}

/** Normalize bill type abbreviation to uppercase DB form (HR, S, HJRES, etc.) */
function normalizeBillType(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/\.\s*/g, "")   // "H.R." → "HR"
    .replace(/\s+/g, "")     // "H R" → "HR"
    .trim()
}

/**
 * Extract signals from normalized PDF text.
 *
 * Bill number and congress are extracted from the first 3 KB.
 * Title extraction uses a tiered strategy (see below).
 * Sponsor search uses the first 6 KB (long-title bills push sponsor past 3 KB).
 * Section headings are searched across the full text.
 *
 * Title extraction tiers:
 *   Tier A: "may be cited as" with broad quote handling (handles ''text'', "text", 'text', `text`)
 *   Tier B: text between bill marker (A BILL / AN ACT) and first enacted clause / section heading
 *   Tier C: fallback position chars 200–600
 */
export function extractSignals(text: string): ExtractedSignals {
  const head = text.slice(0, 3000)

  // --- Bill number: prose form ---
  let billType: string | null = null
  let billNumber: string | null = null

  // Match H.R. / S. / H.J.Res. / etc. followed by a number
  const PROSE_RE =
    /\b(H\.?\s*R\.?|S\.?|H\.?\s*J\.?\s*Res\.?|S\.?\s*J\.?\s*Res\.?|H\.?\s*Con\.?\s*Res\.?|S\.?\s*Con\.?\s*Res\.?|H\.?\s*Res\.?|S\.?\s*Res\.?)\.?\s*(\d{1,5})\b/i
  const proseMatch = PROSE_RE.exec(head)

  if (proseMatch) {
    billType = normalizeBillType(proseMatch[1])
    billNumber = proseMatch[2]
  } else {
    // GPO bullet form: "•HR  7148  IH"
    const BULLET_RE = /[•·]\s*(HR|S|HJRES|SJRES|HCONRES|SCONRES|HRES|SRES)\s+(\d{1,5})\s/i
    const bulletMatch = BULLET_RE.exec(head)
    if (bulletMatch) {
      billType = bulletMatch[1].toUpperCase()
      billNumber = bulletMatch[2]
    }
  }

  // --- Congress number ---
  const CONGRESS_RE = /(\d{2,3})(?:st|nd|rd|th)?\s*Congress/i
  const congressMatch = CONGRESS_RE.exec(head)
  const congress = congressMatch ? parseInt(congressMatch[1], 10) : null

  // --- Title extraction (tiered) ---
  //
  // Tier A: "may be cited as" with broad quote handling.
  // Handles: ''text'', "text", "text", 'text', `text`
  // The ''  alternative in each non-capturing group consumes the doubled single-
  // quote as a single delimiter (GPO small-caps rendering of typographic quotes).
  const SHORT_TITLE_RE = /may be cited as (?:the\s+)?(?:''|["'`“‘]) *(.+?) *(?:''|["'`”’])/i
  const shortTitleMatch = SHORT_TITLE_RE.exec(text)

  let normalizedTitle: string | null = null
  let titleSource: ExtractedSignals["titleSource"] = "none"

  if (shortTitleMatch && shortTitleMatch[1].trim()) {
    normalizedTitle = normalizeForComparison(shortTitleMatch[1].trim())
    titleSource = "may-be-cited-as"
  }

  // Tier B: tight span between bill marker and Section 1 / enacted clause
  if (!normalizedTitle) {
    // Accept both "A BILL" and "AN ACT" — enrolled bills use AN ACT
    const BILL_MARKER_RE = /\b(?:A\s+BILL|AN\s+ACT)\b/i
    // Find ALL occurrences; take the LAST one in the first 10KB (which is the
    // substantive marker, not a quoted reference that appears later)
    const searchWindow = text.slice(0, 10000)
    let markerMatch: RegExpExecArray | null
    let lastMatch: RegExpExecArray | null = null
    const MARKER_SCAN = /\b(?:A\s+BILL|AN\s+ACT)\b/ig
    while ((markerMatch = MARKER_SCAN.exec(searchWindow)) !== null) {
      lastMatch = markerMatch
    }

    if (lastMatch) {
      const afterMarker = text.slice(lastMatch.index + lastMatch[0].length)
      // Take text up to first enacted clause, SECTION 1, SEC. 1, or 250 chars
      const STOP_RE = /Be it enacted|SECTION\s+1[\s\.—]|SEC\.\s*1[\s\.—]/i
      const stopMatch = STOP_RE.exec(afterMarker.slice(0, 250))
      const rawSlice = stopMatch
        ? afterMarker.slice(0, stopMatch.index)
        : afterMarker.slice(0, 250)
      const titleRaw = rawSlice.replace(/\s+/g, " ").trim()
      if (titleRaw.length >= 5) {
        normalizedTitle = normalizeForComparison(titleRaw)
        titleSource = "fallback-marker"
      }
    }
  }

  // Tier C: position fallback (chars 200–600)
  if (!normalizedTitle) {
    const fallback = text.slice(200, 600).replace(/\s+/g, " ").trim()
    if (fallback) {
      normalizedTitle = normalizeForComparison(fallback)
      titleSource = "fallback-position"
    }
  }

  if (!normalizedTitle) {
    titleSource = "none"
  }

  // --- Sponsor ---
  // Search the first 6 KB — long-title bills push the sponsor line past 3 KB.
  //
  // Real GPO format: "Mr. COLE introduced the following bill"
  // Small-caps split artifact: "Mr. C\nOLEintroduced" or "Mr. COLEintroduced"
  //
  // Strategy: match honorific + optional space + CAPITAL letter + optional
  // newline/space + ALL-CAPS run. Two capture groups (first letter + rest) are
  // concatenated to reconstruct the name regardless of where the line-break fell.
  //
  // Concrete cases handled:
  //   "Mr. JOHNSON of Texas"       → JOHNSON
  //   "Mr. C\nOLEintroduced"        → COLE  (first letter C + rest OLE)
  //   "Mr. COLEintroduced"          → COLE
  //   "Mr. COLE introduced"         → COLE
  const sponsorHead = text.slice(0, 6000)
  let sponsorLastName: string | null = null
  const SPONSOR_RE = /\b(?:Mr|Ms|Mrs|Mx|MR|MS|MRS|MX)\.?\s+([A-Z])\s*\n?\s*([A-Z]{2,})(?:[a-z]+|\b)/
  const sponsorMatch = SPONSOR_RE.exec(sponsorHead)
  if (sponsorMatch && sponsorMatch[2]) {
    sponsorLastName = sponsorMatch[1] + sponsorMatch[2]
  }

  // --- Section headings (first 5 matches) ---
  const SECTION_RE = /^SEC(?:TION|\.)?\s*(\d+)\.?\s*[—\-.]?\s*(.+)$/gim
  const sectionHeadings: string[] = []
  let secMatch: RegExpExecArray | null
  while ((secMatch = SECTION_RE.exec(text)) !== null && sectionHeadings.length < 5) {
    const heading = secMatch[2].replace(/\s+/g, " ").trim()
    if (heading) sectionHeadings.push(normalizeForComparison(heading))
  }

  return { billType, billNumber, congress, normalizedTitle, titleSource, sponsorLastName, sectionHeadings }
}

/** Lowercase, strip punctuation, collapse whitespace */
function normalizeForComparison(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

// ---------------------------------------------------------------------------
// Token Jaccard similarity (inline — no external dependency)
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

// ---------------------------------------------------------------------------
// DB row types
// ---------------------------------------------------------------------------

interface BillRow {
  id: string
  congress: number
  bill_type: string
  number: string
  title: string
  short_title: string | null
  sponsor: string | null
}

interface SectionHeadingRow {
  heading: string | null
}

// ---------------------------------------------------------------------------
// Main identification function
// ---------------------------------------------------------------------------

export async function identifyBill(normalizedText: string): Promise<BillCandidate[]> {
  if (!normalizedText || normalizedText.trim().length === 0) return []

  const signals = extractSignals(normalizedText)

  // --- Phase 1: fetch candidate bills from DB ---
  let candidateRows: BillRow[] = []

  if (signals.billType && signals.billNumber) {
    // Direct lookup by bill type + number (up to 10 results in case of multiple congresses)
    candidateRows = await query<BillRow>(
      `SELECT id, congress, bill_type, number, title, short_title, sponsor
       FROM bills
       WHERE bill_type = ? AND number = ?
       ORDER BY congress DESC
       LIMIT 10`,
      [signals.billType, signals.billNumber]
    )
  }

  // If no bill-number signal or no DB hits, fall back to title search
  if (candidateRows.length === 0 && signals.normalizedTitle) {
    const titleWords = signals.normalizedTitle
      .split(/\s+/)
      .filter((w) => w.length > 3)
      .slice(0, 6)

    if (titleWords.length > 0) {
      // Build a fuzzy WHERE across title columns
      const likeClauses = titleWords
        .map(() => "(LOWER(title) LIKE ? OR LOWER(short_title) LIKE ?)")
        .join(" OR ")
      const likeParams = titleWords.flatMap((w) => [`%${w}%`, `%${w}%`])

      candidateRows = await query<BillRow>(
        `SELECT id, congress, bill_type, number, title, short_title, sponsor
         FROM bills
         WHERE ${likeClauses}
         ORDER BY congress DESC
         LIMIT 10`,
        likeParams
      )
    }
  }

  if (candidateRows.length === 0) {
    // Emit structured log before returning empty
    console.log(JSON.stringify({
      source: "bill-identify",
      billNumberExtracted: signals.billType && signals.billNumber ? `${signals.billType}-${signals.billNumber}` : null,
      congressExtracted: signals.congress,
      titleSource: signals.titleSource,
      titleLength: signals.normalizedTitle?.length ?? 0,
      sponsorExtracted: signals.sponsorLastName,
      sectionHeadingsCount: signals.sectionHeadings.length,
      candidatesReturned: 0,
      topConfidence: 0,
      topBillId: null,
    }))
    return []
  }

  // --- Phase 2: score each candidate ---
  const scored: Array<{ row: BillRow; confidence: number; signals: BillCandidate["signals"] }> = []

  for (const row of candidateRows) {
    const candidateSignals: BillCandidate["signals"] = {}
    let confidence = 0

    // Bill number match
    if (signals.billType && signals.billNumber) {
      const score =
        row.bill_type === signals.billType && row.number === signals.billNumber ? 1 : 0
      candidateSignals.billNumberMatch = {
        found: `${signals.billType} ${signals.billNumber}`,
        weight: W_BILL_NUMBER,
        score,
      }
      confidence += W_BILL_NUMBER * score
    }

    // Title similarity
    if (signals.normalizedTitle) {
      const dbTitle = normalizeForComparison(row.title)
      const dbShortTitle = row.short_title ? normalizeForComparison(row.short_title) : ""
      const titleScore = Math.max(
        tokenJaccard(signals.normalizedTitle, dbTitle),
        dbShortTitle ? tokenJaccard(signals.normalizedTitle, dbShortTitle) : 0
      )
      candidateSignals.titleSimilarity = { score: titleScore, weight: W_TITLE }
      confidence += W_TITLE * titleScore
    }

    // Congress match
    if (signals.congress !== null) {
      const diff = Math.abs(signals.congress - row.congress)
      const score = diff === 0 ? 1 : diff === 1 ? 0.3 : 0
      candidateSignals.congressMatch = { score, weight: W_CONGRESS }
      confidence += W_CONGRESS * score
    }

    // Sponsor match (last-name compare)
    if (signals.sponsorLastName && row.sponsor) {
      const dbSponsorLastName = row.sponsor
        .toUpperCase()
        .split(/[\s,]+/)
        .find((t) => /^[A-Z]{2,}$/.test(t)) ?? ""
      const score = dbSponsorLastName && dbSponsorLastName === signals.sponsorLastName ? 1 : 0
      candidateSignals.sponsorMatch = {
        found: signals.sponsorLastName,
        weight: W_SPONSOR,
        score,
      }
      confidence += W_SPONSOR * score
    }

    scored.push({ row, confidence, signals: candidateSignals })
  }

  // Sort by confidence descending, take top 3 for section-heading enrichment
  scored.sort((a, b) => b.confidence - a.confidence)
  const top3 = scored.slice(0, 3)

  // --- Phase 3: section heading overlap (max 3 DB queries) ---
  let sectionQueryCount = 0

  for (const entry of top3) {
    if (signals.sectionHeadings.length === 0) break
    if (sectionQueryCount >= 3) break

    // Fetch top-5 section headings for this bill's latest version
    const headings = await query<SectionHeadingRow>(
      `SELECT bs.heading
       FROM bill_sections bs
       JOIN bill_versions bv ON bv.id = bs.version_id
       WHERE bv.bill_id = ?
       ORDER BY bv.created_at DESC, bs.seq ASC
       LIMIT 5`,
      [entry.row.id]
    )
    sectionQueryCount++

    const dbHeadings = headings
      .map((h) => (h.heading ? normalizeForComparison(h.heading) : ""))
      .filter(Boolean)

    if (dbHeadings.length === 0) continue

    let matched = 0
    for (const pdfHeading of signals.sectionHeadings) {
      for (const dbHeading of dbHeadings) {
        if (tokenJaccard(pdfHeading, dbHeading) >= 0.5) {
          matched++
          break
        }
      }
    }

    const total = signals.sectionHeadings.length
    const score = total > 0 ? matched / total : 0

    entry.signals.sectionHeadingOverlap = {
      matched,
      total,
      weight: W_SECTION_HEADINGS,
      score,
    }
    entry.confidence += W_SECTION_HEADINGS * score
  }

  // --- Phase 4: build and return results ---
  const results: BillCandidate[] = scored
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 5)
    .filter((e) => e.confidence >= 0.1)
    .map((e) => ({
      billId: e.row.id,
      congress: e.row.congress,
      billType: e.row.bill_type,
      number: e.row.number,
      title: e.row.title,
      confidence: Math.min(1, e.confidence),
      signals: e.signals,
    }))

  // --- Structured log ---
  console.log(JSON.stringify({
    source: "bill-identify",
    billNumberExtracted: signals.billType && signals.billNumber ? `${signals.billType}-${signals.billNumber}` : null,
    congressExtracted: signals.congress,
    titleSource: signals.titleSource,
    titleLength: signals.normalizedTitle?.length ?? 0,
    sponsorExtracted: signals.sponsorLastName,
    sectionHeadingsCount: signals.sectionHeadings.length,
    candidatesReturned: results.length,
    topConfidence: results[0]?.confidence ?? 0,
    topBillId: results[0]?.billId ?? null,
  }))

  return results
}
