/**
 * γ.6 — 5-Bill Validation Pass
 *
 * Runs a full staffer simulation for each of five representative bills:
 *  1. HR 114 IH      — small bill (easy case, single version)
 *  2. HR 4016 PCS    — regular appropriations (DoD FY26)
 *  3. HR 7148 PCS    — Consolidated Appropriations 2026 (γ driver bill)
 *  4. HR 3838 EH     — NDAA (largest in catalog, stress test)
 *  5. HR 1968 ENR    — Full-Year CR (multi-division, complex structure)
 *
 * For each bill:
 *  a. Find the XML version in the catalog
 *  b. Use fetchAndPersistGovinfoPdf to get the govinfo-pdf rendering
 *  c. Re-download the same PDF (simulating a staffer's independent upload)
 *  d. Run identifyBill on the re-downloaded PDF text
 *  e. Verify identification picks the right bill
 *  f. Measure PDF↔PDF concordance (the "upload" vs govinfo-pdf)
 *  g. Record: identify confidence, identify correct, concordance, fetch latency,
 *     section counts, elapsed time
 *
 * Success criteria (per master plan):
 *  - Identification confidence ≥ 0.85 OR (≥ 0.55 AND billNumberMatch.score = 1)
 *  - Identification correct = true
 *  - PDF↔PDF concordance ≥ 95% (self-comparison against the govinfo PDF)
 *  - govinfo fetch success (fall back to "skip + report" on 404)
 *
 * Usage:
 *   docker compose exec -T web npx tsx scripts/gamma-6-validation.ts
 *
 * Output:
 *   stdout — per-bill rows + aggregate pass/fail
 *   artifacts/gamma-6-validation-<ISO>.csv
 */

import { writeFileSync, mkdirSync } from "fs"
import { ensureDb, query, queryOne, execute } from "@/lib/db"
import { fetchAndPersistGovinfoPdf, buildGovinfoPdfUrl } from "@/lib/govinfo-pdf-fetch"
import { identifyBill } from "@/lib/bill-identify"
import { normalizePdfText } from "@/lib/pdf-normalize"

// ---------------------------------------------------------------------------
// Bill targets (congress, type, number, versionCode)
// ---------------------------------------------------------------------------

interface BillTarget {
  label: string
  congress: number
  billType: string
  number: string
  versionCode: string
  /** Why this bill was selected */
  rationale: string
}

const TARGETS: BillTarget[] = [
  {
    label: "HR 114 IH",
    congress: 119,
    billType: "HR",
    number: "114",
    versionCode: "introduced-in-house",
    rationale: "Small single-version bill (easy case)",
  },
  {
    label: "HR 4016 PCS",
    congress: 119,
    billType: "HR",
    number: "4016",
    versionCode: "placed-on-calendar-senate",
    rationale: "Regular appropriations bill (DoD FY26, canonical appropriations proxy)",
  },
  {
    label: "HR 7148 PCS",
    congress: 119,
    billType: "HR",
    number: "7148",
    versionCode: "placed-on-calendar-senate",
    rationale: "Consolidated Appropriations 2026 (Phase γ driver bill)",
  },
  {
    label: "HR 3838 EH",
    congress: 119,
    billType: "HR",
    number: "3838",
    versionCode: "engrossed-in-house",
    rationale: "NDAA — largest bill in catalog (stress test)",
  },
  {
    label: "HR 1968 ENR",
    congress: 119,
    billType: "HR",
    number: "1968",
    versionCode: "enrolled-bill",
    rationale: "Full-Year CR — multi-division complex structure (reconciliation proxy)",
  },
]

const TIMEOUT_MS = 60_000   // 60s per PDF download

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface BillResult {
  label: string
  congress: number
  billType: string
  number: string
  versionCode: string
  rationale: string

  // Outcome fields
  billFound: boolean
  billId: string | null

  govinfoPdfFetched: boolean
  govinfoReason: string | null   // "ok" | "404" | "timeout" | "other" | "extract_failed"
  pdfVersionId: string | null
  fetchLatencyMs: number

  uploadSimulatorOk: boolean     // second download succeeded
  uploadTokens: number

  identifyConfidence: number
  identifyCorrect: boolean
  identifyTopBill: string | null  // "billType number" of top candidate
  identifyBillNumberSignalScore: number  // 0 or 1

  concordancePct: number         // upload PDF vs govinfo PDF tokens
  govinfoPdfTokens: number
  govinfoPdfSectionCount: number

  elapsedMs: number
  error: string | null
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function downloadPdf(url: string, timeoutMs: number): Promise<Buffer | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    clearTimeout(timer)
    if (!res.ok) return null
    return Buffer.from(await res.arrayBuffer())
  } catch {
    clearTimeout(timer)
    return null
  }
}

async function extractAndNormalize(pdfBuffer: Buffer): Promise<{ text: string; tokens: string[] } | null> {
  try {
    const pdfParse = (await import("pdf-parse")).default
    const parsed = await pdfParse(pdfBuffer)
    const result = normalizePdfText(parsed.text.trim())
    const tokens = result.text.split(/\s+/).filter(Boolean)
    return { text: result.text, tokens }
  } catch {
    return null
  }
}

function tokenConcordance(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 && tokensB.length === 0) return 1
  const freqB = new Map<string, number>()
  for (const t of tokensB) freqB.set(t, (freqB.get(t) ?? 0) + 1)
  let matched = 0
  for (const t of tokensA) {
    const cnt = freqB.get(t) ?? 0
    if (cnt > 0) {
      matched++
      freqB.set(t, cnt - 1)
    }
  }
  return matched / Math.max(tokensA.length, tokensB.length)
}

async function getSectionCount(versionId: string): Promise<number> {
  const row = await queryOne<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM bill_sections WHERE version_id = ?",
    [versionId]
  )
  return row?.cnt ?? 0
}

// ---------------------------------------------------------------------------
// Per-bill simulation
// ---------------------------------------------------------------------------

async function runBill(target: BillTarget): Promise<BillResult> {
  const startMs = Date.now()
  const result: BillResult = {
    ...target,
    billFound: false,
    billId: null,
    govinfoPdfFetched: false,
    govinfoReason: null,
    pdfVersionId: null,
    fetchLatencyMs: 0,
    uploadSimulatorOk: false,
    uploadTokens: 0,
    identifyConfidence: 0,
    identifyCorrect: false,
    identifyTopBill: null,
    identifyBillNumberSignalScore: 0,
    concordancePct: 0,
    govinfoPdfTokens: 0,
    govinfoPdfSectionCount: 0,
    elapsedMs: 0,
    error: null,
  }

  try {
    // ── Step 1: Find bill in catalog ──────────────────────────────────────────
    const billRow = await queryOne<{ id: string }>(
      "SELECT id FROM bills WHERE congress = ? AND bill_type = ? AND number = ?",
      [target.congress, target.billType, target.number]
    )
    if (!billRow) {
      result.error = `Bill not in catalog: ${target.congress} ${target.billType} ${target.number}`
      result.elapsedMs = Date.now() - startMs
      return result
    }
    result.billFound = true
    result.billId = billRow.id

    // ── Step 2: Find the target XML version ───────────────────────────────────
    const xmlRow = await queryOne<{ id: string }>(
      `SELECT id FROM bill_versions
       WHERE bill_id = ? AND version_code = ?
         AND source IN ('congress','govinfo')
         AND uploaded_by_user_id IS NULL
       LIMIT 1`,
      [billRow.id, target.versionCode]
    )
    if (!xmlRow) {
      result.error = `XML version not found: ${target.versionCode}`
      result.elapsedMs = Date.now() - startMs
      return result
    }

    // ── Step 3: fetchAndPersistGovinfoPdf ─────────────────────────────────────
    const fetchStart = Date.now()
    const fetchRes = await fetchAndPersistGovinfoPdf(xmlRow.id, { timeoutMs: TIMEOUT_MS })
    result.fetchLatencyMs = Date.now() - fetchStart

    if (!fetchRes.ok) {
      result.govinfoReason = fetchRes.reason
      result.error = `govinfo PDF fetch failed: ${fetchRes.reason}`
      result.elapsedMs = Date.now() - startMs
      return result
    }

    result.govinfoPdfFetched = true
    result.govinfoReason = "ok"
    result.pdfVersionId = fetchRes.pdfVersionId

    // Fetch section count for the govinfo-pdf version
    result.govinfoPdfSectionCount = await getSectionCount(fetchRes.pdfVersionId)

    // ── Step 4: Simulate staffer upload (re-download the same PDF) ────────────
    const pdfUrl = buildGovinfoPdfUrl(
      target.congress,
      target.billType,
      target.number,
      target.versionCode
    )
    if (!pdfUrl) {
      result.error = "Could not build govinfo PDF URL"
      result.elapsedMs = Date.now() - startMs
      return result
    }

    const uploadBuffer = await downloadPdf(pdfUrl, TIMEOUT_MS)
    if (!uploadBuffer) {
      result.error = "Simulated upload download failed"
      result.elapsedMs = Date.now() - startMs
      return result
    }

    const uploadExtracted = await extractAndNormalize(uploadBuffer)
    if (!uploadExtracted) {
      result.error = "Simulated upload extraction failed"
      result.elapsedMs = Date.now() - startMs
      return result
    }

    result.uploadSimulatorOk = true
    result.uploadTokens = uploadExtracted.tokens.length

    // ── Step 5: identifyBill ──────────────────────────────────────────────────
    const candidates = await identifyBill(uploadExtracted.text)
    if (candidates.length > 0) {
      const top = candidates[0]
      result.identifyConfidence = top.confidence
      result.identifyTopBill = `${top.billType} ${top.number}`
      result.identifyCorrect =
        top.billType === target.billType && top.number === target.number
      result.identifyBillNumberSignalScore =
        top.signals.billNumberMatch?.score ?? 0
    }

    // ── Step 6: PDF↔PDF concordance ───────────────────────────────────────────
    // Get the govinfo-pdf text from DB (already extracted and normalized)
    const govinfoPdfRow = await queryOne<{ text: string }>(
      "SELECT text FROM bill_versions WHERE id = ?",
      [fetchRes.pdfVersionId]
    )
    if (govinfoPdfRow?.text) {
      const govinfoPdfTokens = govinfoPdfRow.text.split(/\s+/).filter(Boolean)
      result.govinfoPdfTokens = govinfoPdfTokens.length
      const c = tokenConcordance(uploadExtracted.tokens, govinfoPdfTokens)
      result.concordancePct = Math.round(c * 10000) / 100
    }

  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err)
  }

  result.elapsedMs = Date.now() - startMs
  return result
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  await ensureDb()

  const iso = new Date().toISOString().replace(/:/g, "-").slice(0, 19)
  const artifactsDir = "/app/artifacts"
  mkdirSync(artifactsDir, { recursive: true })

  const results: BillResult[] = []

  console.log("=== γ.6 — 5-Bill Validation Pass ===\n")

  for (const target of TARGETS) {
    console.log(`\n--- ${target.label} (${target.rationale}) ---`)

    const result = await runBill(target)
    results.push(result)

    // Print per-bill summary
    if (!result.billFound) {
      console.log(`  SKIP: bill not in catalog`)
    } else if (!result.govinfoPdfFetched) {
      console.log(`  SKIP: govinfo PDF unavailable (${result.govinfoReason}) — ${result.error}`)
    } else {
      const identOk = result.identifyCorrect
      const confOk = result.identifyConfidence >= 0.85 ||
        (result.identifyConfidence >= 0.55 && result.identifyBillNumberSignalScore === 1)
      const concordOk = result.concordancePct >= 95

      console.log(`  Bill found:         ${result.billFound ? "YES" : "NO"}`)
      console.log(`  govinfo PDF:        ${result.govinfoPdfFetched ? "OK" : "FAILED"} (${result.fetchLatencyMs}ms, ${result.govinfoPdfTokens} tokens, ${result.govinfoPdfSectionCount} sections)`)
      console.log(`  Upload simulation:  ${result.uploadSimulatorOk ? "OK" : "FAILED"} (${result.uploadTokens} tokens)`)
      console.log(`  Identification:     top=${result.identifyTopBill ?? "none"} conf=${result.identifyConfidence.toFixed(3)} correct=${result.identifyCorrect} ${identOk && confOk ? "PASS" : "FAIL"}`)
      console.log(`  Concordance:        ${result.concordancePct}% ${concordOk ? "PASS" : "FAIL (< 95%)"}`)
      console.log(`  Elapsed:            ${result.elapsedMs}ms`)
      if (result.error) console.log(`  Error:              ${result.error}`)
    }
  }

  // ---------------------------------------------------------------------------
  // Aggregate success criteria
  // ---------------------------------------------------------------------------
  console.log("\n\n=== Aggregate Results ===\n")

  let allIdentOk = true
  let allConfOk = true
  let allConcordOk = true
  let allFetchOk = true
  let attempted = 0

  for (const r of results) {
    if (!r.billFound) continue  // catalog miss — skip from aggregate
    attempted++

    if (!r.govinfoPdfFetched) {
      allFetchOk = false
      allIdentOk = false   // can't identify if we couldn't fetch
      allConcordOk = false
      console.log(`  [SKIP] ${r.label}: govinfo fetch failed (${r.govinfoReason})`)
      continue
    }

    const confOk = r.identifyConfidence >= 0.85 ||
      (r.identifyConfidence >= 0.55 && r.identifyBillNumberSignalScore === 1)
    const identOk = r.identifyCorrect
    const concordOk = r.concordancePct >= 95

    if (!confOk) allConfOk = false
    if (!identOk) allIdentOk = false
    if (!concordOk) allConcordOk = false

    const status = confOk && identOk && concordOk ? "PASS" : "FAIL"
    console.log(
      `  [${status}] ${r.label}: ident=${r.identifyCorrect ? "correct" : "WRONG"} conf=${r.identifyConfidence.toFixed(3)} concordance=${r.concordancePct}%`
    )
  }

  console.log(`\nBills attempted: ${attempted} / ${TARGETS.length}`)
  console.log(`Criterion 1 — identification correct:      ${allIdentOk ? "PASS" : "FAIL"}`)
  console.log(`Criterion 2 — identification confidence:   ${allConfOk ? "PASS" : "FAIL"}`)
  console.log(`Criterion 3 — PDF↔PDF concordance ≥ 95%:  ${allConcordOk ? "PASS" : "FAIL"}`)
  console.log(`Criterion 4 — govinfo fetch success:       ${allFetchOk ? "PASS" : "FAIL"}`)

  const overallPass = allIdentOk && allConfOk && allConcordOk && allFetchOk
  console.log(`\nOverall γ.6 result: ${overallPass ? "PASS" : "FAIL"}\n`)

  // ---------------------------------------------------------------------------
  // CSV output
  // ---------------------------------------------------------------------------
  const csvPath = `${artifactsDir}/gamma-6-validation-${iso}.csv`
  const header = [
    "label", "congress", "bill_type", "number", "version_code", "rationale",
    "bill_found", "govinfo_pdf_fetched", "govinfo_reason", "fetch_latency_ms",
    "upload_ok", "upload_tokens",
    "identify_confidence", "identify_correct", "identify_top_bill", "identify_bill_number_signal",
    "concordance_pct", "govinfo_pdf_tokens", "govinfo_pdf_sections",
    "elapsed_ms", "error",
  ].join(",")

  const rows = results.map((r) =>
    [
      r.label,
      r.congress,
      r.billType,
      r.number,
      r.versionCode,
      `"${r.rationale}"`,
      r.billFound,
      r.govinfoPdfFetched,
      r.govinfoReason ?? "",
      r.fetchLatencyMs,
      r.uploadSimulatorOk,
      r.uploadTokens,
      r.identifyConfidence.toFixed(4),
      r.identifyCorrect,
      r.identifyTopBill ?? "",
      r.identifyBillNumberSignalScore,
      r.concordancePct,
      r.govinfoPdfTokens,
      r.govinfoPdfSectionCount,
      r.elapsedMs,
      `"${(r.error ?? "").replace(/"/g, "'")}"`,
    ].join(",")
  )

  writeFileSync(csvPath, [header, ...rows].join("\n") + "\n")
  console.log(`CSV written to: ${csvPath}`)
}

main().catch((err) => {
  console.error("Fatal:", err)
  process.exit(1)
})
