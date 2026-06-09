import { readFileSync } from "fs"
import { extractSignals, identifyBill } from "@/lib/bill-identify"
import { normalizePdfText } from "@/lib/pdf-normalize"

async function main() {
  const path = process.argv[2]
  if (!path) { console.error("usage: tsx identify-spotcheck.ts <pdf>"); process.exit(1) }
  const buffer = readFileSync(path)
  const pdfParse = (await import("pdf-parse")).default
  const result = await pdfParse(buffer)
  const { text } = normalizePdfText(result.text.trim())

  console.log("=== SIGNALS ===")
  const sig = extractSignals(text)
  console.log(JSON.stringify(sig, null, 2))

  console.log("\n=== CANDIDATES ===")
  const candidates = await identifyBill(text)
  console.log(JSON.stringify(candidates, null, 2))

  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
