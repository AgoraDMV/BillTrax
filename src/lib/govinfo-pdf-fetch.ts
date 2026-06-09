/**
 * γ.7.2 — govinfo PDF fetch + persist.
 *
 * Downloads the govinfo PDF for an XML bill version, extracts and normalizes
 * the text through the same pipeline used for staffer uploads, and persists a
 * new bill_versions row with source = 'govinfo-pdf' linked back to the XML
 * version via equivalent_xml_version_id.
 *
 * Design rules:
 *  - Idempotent: a second call for the same xmlVersionId returns the existing
 *    pdfVersionId without re-downloading.
 *  - Never throws: all error paths return {ok: false, reason}.
 *  - The XML version must have a version_code that maps to a govinfo slug.
 */

import { query, queryOne, execute } from "./db"
import { normalizePdfText } from "./pdf-normalize"
import { getOrExtractSections } from "./section-parser"
import { classifyVersionKind } from "./version-kind"

// ---------------------------------------------------------------------------
// govinfo URL construction (matches check-govinfo-pdf-coverage.ts)
// ---------------------------------------------------------------------------

/** Maps DB version_code slugs to the short govinfo URL slug. */
export const VERSION_CODE_TO_GOVINFO_SLUG: Record<string, string> = {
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
  // Passthrough for short codes already in slug form
  ih: "ih",
  is: "is",
  eh: "eh",
  es: "es",
  enr: "enr",
  pcs: "pcs",
  pch: "pch",
  rds: "rds",
  rfh: "rfh",
  hds: "hds",
  eas: "eas",
  eah: "eah",
  rh: "rh",
  rs: "rs",
}

/**
 * Build the govinfo PDF URL for a bill version.
 * Returns null if the version_code has no known govinfo slug.
 */
export function buildGovinfoPdfUrl(
  congress: number,
  billType: string,
  number: string,
  versionCode: string
): string | null {
  const slug = VERSION_CODE_TO_GOVINFO_SLUG[versionCode]
  if (!slug) return null
  const pkg = `BILLS-${congress}${billType.toLowerCase()}${number}${slug}`
  return `https://www.govinfo.gov/content/pkg/${pkg}/pdf/${pkg}.pdf`
}

// ---------------------------------------------------------------------------
// DB row types
// ---------------------------------------------------------------------------

interface XmlVersionRow {
  id: string
  bill_id: string
  version_code: string | null
  label: string
  date: string | null
  kind: string | null
  equivalent_xml_version_id: string | null
}

interface BillRow {
  congress: number
  bill_type: string
  number: string
}

interface GovinfoPdfRow {
  id: string
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export type FetchGovinfoPdfResult =
  | { ok: true; pdfVersionId: string; isExisting: boolean }
  | { ok: false; reason: "404" | "timeout" | "extract_failed" | "other"; detail?: string }

/**
 * Download the govinfo PDF twin of an XML bill version, extract+normalize it,
 * and persist it as a new bill_versions row with source = 'govinfo-pdf'.
 *
 * Idempotent: if a govinfo-pdf row already exists for this xmlVersionId,
 * returns its ID without re-downloading.
 */
export async function fetchAndPersistGovinfoPdf(
  xmlVersionId: string,
  options?: { timeoutMs?: number; userId?: string | null }
): Promise<FetchGovinfoPdfResult> {
  const timeoutMs = options?.timeoutMs ?? 30_000

  // 1. Look up XML version
  const xmlRow = await queryOne<XmlVersionRow>(
    `SELECT bv.id, bv.bill_id, bv.version_code, bv.label, bv.date, bv.kind,
            bv.equivalent_xml_version_id
     FROM bill_versions bv
     WHERE bv.id = ?`,
    [xmlVersionId]
  )
  if (!xmlRow) {
    return { ok: false, reason: "other", detail: `XML version not found: ${xmlVersionId}` }
  }

  // 2. Idempotent check: is there already a govinfo-pdf row pointing to this XML version?
  const existing = await queryOne<GovinfoPdfRow>(
    `SELECT id FROM bill_versions
     WHERE equivalent_xml_version_id = ? AND source = 'govinfo-pdf'
     LIMIT 1`,
    [xmlVersionId]
  )
  if (existing) {
    return { ok: true, pdfVersionId: existing.id, isExisting: true }
  }

  // 3. Look up bill metadata to build the URL
  const billRow = await queryOne<BillRow>(
    "SELECT congress, bill_type, number FROM bills WHERE id = ?",
    [xmlRow.bill_id]
  )
  if (!billRow) {
    return { ok: false, reason: "other", detail: `Bill not found for version: ${xmlVersionId}` }
  }

  const versionCode = xmlRow.version_code ?? ""
  const pdfUrl = buildGovinfoPdfUrl(
    billRow.congress,
    billRow.bill_type,
    billRow.number,
    versionCode
  )
  if (!pdfUrl) {
    return {
      ok: false,
      reason: "other",
      detail: `No govinfo slug for version_code: ${versionCode}`,
    }
  }

  // 4. Download PDF
  let pdfBuffer: Buffer
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    let res: Response
    try {
      res = await fetch(pdfUrl, { signal: ctrl.signal })
    } finally {
      clearTimeout(timer)
    }

    if (res.status === 404) {
      return { ok: false, reason: "404", detail: pdfUrl }
    }
    if (!res.ok) {
      return {
        ok: false,
        reason: "other",
        detail: `HTTP ${res.status} from ${pdfUrl}`,
      }
    }
    pdfBuffer = Buffer.from(await res.arrayBuffer())
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes("abort") || msg.includes("Abort") || msg.includes("timeout")) {
      return { ok: false, reason: "timeout", detail: pdfUrl }
    }
    return { ok: false, reason: "other", detail: msg }
  }

  // 5. Extract + normalize
  let normalizedText: string
  let cleanupApplied: import("./pdf-normalize").PdfCleanupRecord | null = null
  try {
    const pdfParse = (await import("pdf-parse")).default
    const parsed = await pdfParse(pdfBuffer)
    const normalizeResult = normalizePdfText(parsed.text.trim())
    normalizedText = normalizeResult.text
    cleanupApplied = normalizeResult.cleanupApplied
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, reason: "extract_failed", detail: msg }
  }

  // 6. Persist as new govinfo-pdf bill_versions row
  const pdfVersionId = crypto.randomUUID()
  const kind = classifyVersionKind({
    version_code: xmlRow.version_code ?? "",
    body_bytes: normalizedText.length,
  })

  await execute(
    `INSERT INTO bill_versions
       (id, bill_id, label, version_code, date, text, xml, source, is_base,
        congress_url, created_at, kind, cleanup_applied,
        uploaded_by_user_id, aligned_to_congress_bill_id,
        equivalent_xml_version_id)
     VALUES (?,?,?,?,?,?,NULL,'govinfo-pdf',0,NULL,?,?,?,NULL,NULL,?)`,
    [
      pdfVersionId,
      xmlRow.bill_id,
      xmlRow.label,
      xmlRow.version_code,
      xmlRow.date,
      normalizedText,
      Date.now(),
      kind,
      cleanupApplied ? JSON.stringify(cleanupApplied) : null,
      xmlVersionId,
    ]
  )

  // 7. Extract sections
  try {
    await getOrExtractSections(pdfVersionId)
  } catch {
    // Non-fatal: sections can be extracted on demand
  }

  return { ok: true, pdfVersionId, isExisting: false }
}

/**
 * Return the govinfo-pdf version ID for a given XML version, if it already exists.
 * Returns null if no govinfo-pdf twin exists yet.
 */
export async function getExistingGovinfoPdfVersionId(
  xmlVersionId: string
): Promise<string | null> {
  const row = await queryOne<{ id: string }>(
    `SELECT id FROM bill_versions
     WHERE equivalent_xml_version_id = ? AND source = 'govinfo-pdf'
     LIMIT 1`,
    [xmlVersionId]
  )
  return row?.id ?? null
}

/**
 * Return the latest full-text XML version for a bill, preferring
 * source IN ('congress', 'govinfo') and kind = 'full_text'.
 */
export async function getLatestFullTextXmlVersion(billId: string): Promise<{
  id: string
  version_code: string | null
  label: string
  date: string | null
} | null> {
  return queryOne<{ id: string; version_code: string | null; label: string; date: string | null }>(
    `SELECT id, version_code, label, date
     FROM bill_versions
     WHERE bill_id = ?
       AND source IN ('congress', 'govinfo')
       AND uploaded_by_user_id IS NULL
       AND (kind = 'full_text' OR kind IS NULL)
       AND kind NOT IN ('procedural_amendments', 'procedural_summary', 'kind_uncertain')
     ORDER BY IFNULL(NULLIF(date, ''), '0') DESC, created_at DESC
     LIMIT 1`,
    [billId]
  )
}
