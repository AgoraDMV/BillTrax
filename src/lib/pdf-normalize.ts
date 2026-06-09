/**
 * PDF text normalization for GPO-formatted bill PDFs.
 *
 * Artifacts introduced by pdf-parse on GPO legislative PDFs:
 *  1. Line numbers appended at the end of each content line
 *     - Space-separated:  "enacted by the Senate 2"
 *     - Hyphen-embedded:  "Repre-1" (word continues on next line — hyphen IS the break)
 *  2. GPO print metadata footers:  "VerDate Sep 11 2014  00:08 Jan 21, 2026  Jkt 069200…"
 *  3. Document processing user ID: "kjohnson on DSK7ZCZBW3PROD with $_JOB"
 *  4. Bare page number lines:       "3 "
 *  5. Bullet bill identifiers:      "•HR  7148  IH"
 *  6. Small-caps font splits:       "M" on one line + "ILITARYPERSONNEL…" on next
 *  7. Multiple internal spaces from PDF kerning: "Be  it  enacted"
 *
 * Enrolled bills (ENR) typically have no line numbers; the detector handles both.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PdfCleanupRecord {
  lineNumbers: boolean
  gpoFooters: boolean
  spacingNormalized: boolean
  smallCapsMerges: number
  hyphenRejoinCount: number
}

export interface NormalizeResult {
  text: string
  cleanupApplied: PdfCleanupRecord
}

// ---------------------------------------------------------------------------
// Metadata line detectors
// ---------------------------------------------------------------------------

const VERDATE_RE = /^VerDate\s/
const DSK_USER_RE = /^\w+ on DSK\w+ with \$/
const PAGE_NUM_RE = /^\d{1,4}\s*$/
const BULLET_BILL_RE = /^[•·]\s*[A-Z]/

function isMetadata(line: string): boolean {
  return (
    VERDATE_RE.test(line) ||
    DSK_USER_RE.test(line) ||
    PAGE_NUM_RE.test(line) ||
    BULLET_BILL_RE.test(line)
  )
}

// ---------------------------------------------------------------------------
// Line-number format detection
// ---------------------------------------------------------------------------

// Matches either "-NN" or " NN" at end (1-2 digits, up to 25 — page line range)
const LINE_NUM_SUFFIX_RE = /[\s-]\d{1,2}$/

/**
 * Returns true if the text appears to use GPO line numbering.
 * Threshold: ≥ 3 content lines AND > 30% of them end with a line-number suffix.
 */
export function detectLineNumbered(lines: string[]): boolean {
  let contentLines = 0
  let lineNumbered = 0
  for (const line of lines) {
    const t = line.trim()
    if (!t || isMetadata(t)) continue
    contentLines++
    if (LINE_NUM_SUFFIX_RE.test(t)) lineNumbered++
  }
  return contentLines >= 3 && lineNumbered / contentLines > 0.3
}

// ---------------------------------------------------------------------------
// Main normalizer
// ---------------------------------------------------------------------------

export function normalizePdfText(raw: string): NormalizeResult {
  // Step 1: Encoding normalization
  const text = raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/ /g, " ")

  const lines = text.split("\n")
  const lineNumbered = detectLineNumbered(lines)
  let gpoFooters = false

  // Step 2 + 3: Filter metadata; strip trailing line numbers
  // Each item: { text, hyphenContinuation }
  type PLine = { text: string; hyphenContinuation: boolean }
  const processed: PLine[] = []

  for (const line of lines) {
    const t = line.trim()

    if (VERDATE_RE.test(t) || DSK_USER_RE.test(t)) {
      gpoFooters = true
      continue
    }
    if (PAGE_NUM_RE.test(t) || BULLET_BILL_RE.test(t)) continue

    if (!lineNumbered) {
      processed.push({ text: t, hyphenContinuation: false })
      continue
    }

    if (!t) {
      processed.push({ text: "", hyphenContinuation: false })
      continue
    }

    // Hyphen-embedded line number: last word ends with "-N" (no space before digit)
    // e.g. "Representa-1", "sta-18"
    const hyphenMatch = t.match(/^(.*\w)-(\d{1,2})$/)
    // Space-separated line number: " N" at end
    // e.g. "assembled, 2", "SECTION 1. SHORT TITLE. 3"
    const spaceMatch = t.match(/^(.*\S) (\d{1,2})$/)

    if (hyphenMatch) {
      // Keep the hyphen — we strip it during rejoin
      processed.push({ text: hyphenMatch[1] + "-", hyphenContinuation: true })
    } else if (spaceMatch) {
      processed.push({ text: spaceMatch[1], hyphenContinuation: false })
    } else {
      processed.push({ text: t, hyphenContinuation: false })
    }
  }

  // Step 4: Merge small-caps single-letter splits
  // A lone uppercase letter followed by a line starting with uppercase → merge
  let smallCapsMerges = 0
  const merged: PLine[] = []
  let i = 0
  while (i < processed.length) {
    const cur = processed[i]
    if (/^[A-Z]$/.test(cur.text) && i + 1 < processed.length) {
      const next = processed[i + 1]
      if (/^[A-Z]/.test(next.text)) {
        merged.push({ text: cur.text + next.text, hyphenContinuation: next.hyphenContinuation })
        i += 2
        smallCapsMerges++
        continue
      }
    }
    merged.push(cur)
    i++
  }

  // Step 5: Rejoin hyphenated word breaks
  // A line ending with "-" joins the next line — hyphen is a line-break artifact, strip it.
  let hyphenRejoinCount = 0
  for (let j = 0; j < merged.length; j++) {
    if (merged[j].hyphenContinuation && j + 1 < merged.length) {
      const base = merged[j].text.endsWith("-")
        ? merged[j].text.slice(0, -1) // strip break hyphen
        : merged[j].text
      merged[j + 1] = {
        text: base + merged[j + 1].text,
        hyphenContinuation: merged[j + 1].hyphenContinuation,
      }
      merged[j] = { text: "\x00", hyphenContinuation: false } // sentinel for removal
      hyphenRejoinCount++
    }
  }

  // Step 6: Collapse multiple spaces + reassemble
  const finalLines = merged
    .filter((l) => l.text !== "\x00")
    .map((l) => l.text.replace(/  +/g, " "))

  return {
    text: finalLines.join("\n"),
    cleanupApplied: {
      lineNumbers: lineNumbered,
      gpoFooters,
      spacingNormalized: true,
      smallCapsMerges,
      hyphenRejoinCount,
    },
  }
}
