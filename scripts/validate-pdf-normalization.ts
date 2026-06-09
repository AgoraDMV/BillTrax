#!/usr/bin/env npx tsx
/**
 * CLI tool: inspects how normalizePdfText transforms a GPO bill PDF.
 *
 * Usage (inside Docker):
 *   docker compose exec web npx ts-node scripts/validate-pdf-normalization.ts /tmp/bill.pdf
 *   docker compose exec web npx ts-node scripts/validate-pdf-normalization.ts /tmp/bill.pdf --full
 *
 * Options:
 *   --full   Print full normalized text (default: first 3000 chars of each)
 *   --raw    Also print first 3000 chars of the raw pdf-parse output
 */

import { readFile } from "fs/promises"

async function main() {
  const args = process.argv.slice(2)
  const pdfPath = args.find((a) => !a.startsWith("--"))
  const showFull = args.includes("--full")
  const showRaw = args.includes("--raw")

  if (!pdfPath) {
    console.error(
      "Usage: ts-node scripts/validate-pdf-normalization.ts <path/to/bill.pdf> [--full] [--raw]"
    )
    process.exit(1)
  }

  let buffer: Buffer
  try {
    buffer = await readFile(pdfPath)
  } catch {
    console.error(`Cannot read file: ${pdfPath}`)
    process.exit(1)
  }

  const pdfParse = (await import("pdf-parse")).default
  const result = await pdfParse(buffer)
  const rawText = result.text

  if (showRaw) {
    console.log("=".repeat(60))
    console.log("RAW pdf-parse OUTPUT" + (showFull ? "" : " (first 3000 chars)"))
    console.log("=".repeat(60))
    console.log(showFull ? rawText : rawText.slice(0, 3000))
    console.log()
  }

  const { normalizePdfText } = await import("../src/lib/pdf-normalize")
  const { text: normalized, cleanupApplied } = normalizePdfText(rawText.trim())

  console.log("=".repeat(60))
  console.log("CLEANUP APPLIED")
  console.log("=".repeat(60))
  console.log(JSON.stringify(cleanupApplied, null, 2))
  console.log()

  console.log("=".repeat(60))
  console.log("NORMALIZED TEXT" + (showFull ? "" : " (first 3000 chars)"))
  console.log("=".repeat(60))
  console.log(showFull ? normalized : normalized.slice(0, 3000))
  console.log()

  // Quick stats
  const rawLines = rawText.split("\n").length
  const normLines = normalized.split("\n").length
  const rawChars = rawText.length
  const normChars = normalized.length
  console.log("=".repeat(60))
  console.log("STATS")
  console.log("=".repeat(60))
  console.log(`Raw:        ${rawLines} lines, ${rawChars} chars`)
  console.log(`Normalized: ${normLines} lines, ${normChars} chars`)
  console.log(`Reduction:  ${(((rawChars - normChars) / rawChars) * 100).toFixed(1)}% fewer chars`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
