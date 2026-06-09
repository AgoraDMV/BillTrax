/**
 * γ.7.7 — PDF↔PDF concordance harness.
 *
 * Two scenarios per bill:
 *  1. Self-comparison: extract the same PDF twice (copy-bytes), normalize both,
 *     compare sections. Expected concordance ~100%. If < 99% there is a
 *     normalizer non-determinism bug.
 *  2. Adjacent-version comparison: download two different versions of the same
 *     bill (e.g. IH vs EH), extract both as PDFs, compare. Concordance reflects
 *     actual content diff.
 *
 * Usage: docker compose exec -T web npx tsx scripts/validate-pdf-pdf-concordance.ts
 *
 * Outputs: stdout summary + CSV to artifacts/concordance-pdf-pdf-<ISO>.csv
 */

import { writeFileSync, mkdirSync } from "fs"
import { normalizePdfText } from "@/lib/pdf-normalize"
import { buildGovinfoPdfUrl } from "@/lib/govinfo-pdf-fetch"

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const CONGRESS = 119
const BILL_TYPE = "HR"
const BILL_NUMBER = "7148"
// Two versions of the same bill
const VERSION_IH = "ih"   // Introduced in House
const VERSION_EH = "eh"   // Engrossed in House

const TIMEOUT_MS = 30_000

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function downloadPdf(url: string): Promise<Buffer | null> {
  console.log(`  Downloading: ${url}`)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    clearTimeout(timer)
    if (!res.ok) {
      console.log(`  HTTP ${res.status}`)
      return null
    }
    return Buffer.from(await res.arrayBuffer())
  } catch (err) {
    clearTimeout(timer)
    console.log(`  Fetch failed: ${err instanceof Error ? err.message : err}`)
    return null
  }
}

async function extractAndNormalize(pdfBuffer: Buffer): Promise<string | null> {
  try {
    const pdfParse = (await import("pdf-parse")).default
    const parsed = await pdfParse(pdfBuffer)
    const result = normalizePdfText(parsed.text.trim())
    return result.text
  } catch (err) {
    console.log(`  Extract failed: ${err instanceof Error ? err.message : err}`)
    return null
  }
}

function tokenize(text: string): string[] {
  // Split into non-whitespace tokens for concordance measurement
  return text.split(/\s+/).filter(Boolean)
}

/**
 * Concordance: what fraction of tokens in `a` are present in `b` (at the same
 * relative position, using Longest-Common-Subsequence alignment — simplified
 * here to a position-insensitive token-set overlap for speed).
 *
 * For self-comparison the texts should be byte-identical, giving 100%.
 * For version comparison we measure what fraction of tokens are shared.
 */
function concordance(textA: string, textB: string): number {
  const tokensA = tokenize(textA)
  const tokensB = tokenize(textB)
  if (tokensA.length === 0 && tokensB.length === 0) return 1

  // Build a frequency map for B
  const freqB = new Map<string, number>()
  for (const t of tokensB) freqB.set(t, (freqB.get(t) ?? 0) + 1)

  // Count how many A tokens appear in B (consuming from the freq map)
  let matched = 0
  for (const t of tokensA) {
    const cnt = freqB.get(t) ?? 0
    if (cnt > 0) {
      matched++
      freqB.set(t, cnt - 1)
    }
  }

  // Concordance = matches / max(|A|, |B|)
  return matched / Math.max(tokensA.length, tokensB.length)
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

interface Result {
  scenario: string
  versionA: string
  versionB: string
  tokensA: number
  tokensB: number
  concordancePct: number
  status: "ok" | "fetch_failed" | "extract_failed"
}

async function main() {
  const results: Result[] = []
  const iso = new Date().toISOString().replace(/:/g, "-").slice(0, 19)
  const artifactsDir = "/app/artifacts"
  mkdirSync(artifactsDir, { recursive: true })

  // ---------------------------------------------------------------------------
  // Download IH PDF
  // ---------------------------------------------------------------------------
  console.log(`\n=== ${BILL_TYPE} ${BILL_NUMBER} — downloading versions ===`)
  const urlIH = buildGovinfoPdfUrl(CONGRESS, BILL_TYPE, BILL_NUMBER, VERSION_IH)
  const urlEH = buildGovinfoPdfUrl(CONGRESS, BILL_TYPE, BILL_NUMBER, VERSION_EH)

  if (!urlIH || !urlEH) {
    console.error("Could not build govinfo URLs — check VERSION_CODE_TO_GOVINFO_SLUG")
    process.exit(1)
  }

  const bufIH = await downloadPdf(urlIH)
  const bufEH = await downloadPdf(urlEH)

  // ---------------------------------------------------------------------------
  // Scenario 1: Self-comparison (IH PDF vs itself)
  // ---------------------------------------------------------------------------
  console.log(`\n--- Scenario 1: Self-comparison (${VERSION_IH} vs copy) ---`)
  if (!bufIH) {
    console.log("  SKIPPED — IH download failed")
    results.push({
      scenario: "self-comparison",
      versionA: VERSION_IH, versionB: `${VERSION_IH}-copy`,
      tokensA: 0, tokensB: 0, concordancePct: 0,
      status: "fetch_failed",
    })
  } else {
    const textA = await extractAndNormalize(bufIH)
    const textB = await extractAndNormalize(Buffer.from(bufIH)) // identical bytes
    if (!textA || !textB) {
      console.log("  SKIPPED — extraction failed")
      results.push({
        scenario: "self-comparison",
        versionA: VERSION_IH, versionB: `${VERSION_IH}-copy`,
        tokensA: 0, tokensB: 0, concordancePct: 0,
        status: "extract_failed",
      })
    } else {
      const tokensA = tokenize(textA).length
      const tokensB = tokenize(textB).length
      const c = concordance(textA, textB)
      const pct = Math.round(c * 10000) / 100
      console.log(`  Concordance: ${pct}%  (${tokensA} tokens A, ${tokensB} tokens B)`)
      if (pct < 99) {
        console.log(`  WARNING: concordance < 99% — possible normalizer non-determinism bug!`)
      } else {
        console.log(`  PASS`)
      }
      results.push({
        scenario: "self-comparison",
        versionA: VERSION_IH, versionB: `${VERSION_IH}-copy`,
        tokensA, tokensB, concordancePct: pct,
        status: "ok",
      })
    }
  }

  // ---------------------------------------------------------------------------
  // Scenario 2: Adjacent-version comparison (IH vs EH)
  // ---------------------------------------------------------------------------
  console.log(`\n--- Scenario 2: Adjacent-version comparison (${VERSION_IH} vs ${VERSION_EH}) ---`)
  if (!bufIH || !bufEH) {
    console.log("  SKIPPED — one or both downloads failed")
    results.push({
      scenario: "adjacent-version",
      versionA: VERSION_IH, versionB: VERSION_EH,
      tokensA: 0, tokensB: 0, concordancePct: 0,
      status: "fetch_failed",
    })
  } else {
    const textIH = await extractAndNormalize(bufIH)
    const textEH = await extractAndNormalize(bufEH)
    if (!textIH || !textEH) {
      console.log("  SKIPPED — extraction failed")
      results.push({
        scenario: "adjacent-version",
        versionA: VERSION_IH, versionB: VERSION_EH,
        tokensA: 0, tokensB: 0, concordancePct: 0,
        status: "extract_failed",
      })
    } else {
      const tokensIH = tokenize(textIH).length
      const tokensEH = tokenize(textEH).length
      const c = concordance(textIH, textEH)
      const pct = Math.round(c * 10000) / 100
      console.log(`  Concordance: ${pct}%  (${tokensIH} tokens IH, ${tokensEH} tokens EH)`)
      console.log(`  (Expected: high but not 100% — real content diff between IH and EH)`)
      results.push({
        scenario: "adjacent-version",
        versionA: VERSION_IH, versionB: VERSION_EH,
        tokensA: tokensIH, tokensB: tokensEH, concordancePct: pct,
        status: "ok",
      })
    }
  }

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  console.log(`\n=== Summary ===`)
  for (const r of results) {
    const flag = r.status === "ok"
      ? (r.scenario === "self-comparison" && r.concordancePct < 99 ? "WARN" : "OK")
      : "SKIP"
    console.log(`  [${flag}] ${r.scenario}: ${r.versionA} vs ${r.versionB} — ${r.concordancePct}% concordance (${r.status})`)
  }

  // ---------------------------------------------------------------------------
  // CSV output
  // ---------------------------------------------------------------------------
  const csvPath = `${artifactsDir}/concordance-pdf-pdf-${iso}.csv`
  const header = "scenario,version_a,version_b,tokens_a,tokens_b,concordance_pct,status"
  const rows = results.map((r) =>
    `${r.scenario},${r.versionA},${r.versionB},${r.tokensA},${r.tokensB},${r.concordancePct},${r.status}`
  )
  writeFileSync(csvPath, [header, ...rows].join("\n") + "\n")
  console.log(`\nCSV written to: ${csvPath}`)
}

main().catch((err) => {
  console.error("Fatal:", err)
  process.exit(1)
})
