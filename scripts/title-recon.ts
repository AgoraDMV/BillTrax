import { readFileSync } from "fs"
import { query, ensureDb } from "@/lib/db"
import { normalizePdfText } from "@/lib/pdf-normalize"

async function main() {
  await ensureDb()

  const buffer = readFileSync("/tmp/hr7148ih.pdf")
  const pdfParse = (await import("pdf-parse")).default
  const { text: raw } = await pdfParse(buffer)
  const { text } = normalizePdfText(raw.trim())

  console.log("=== HR 7148 IH — first 4000 chars of normalized text ===")
  console.log(text.slice(0, 4000))

  console.log("\n=== Position of key markers ===")
  for (const marker of ["A BILL", "AN ACT", "Be it enacted", "SECTION 1", "SEC. 1", "may be cited as", "introduced by"]) {
    const idx = text.toLowerCase().indexOf(marker.toLowerCase())
    console.log(`  ${JSON.stringify(marker).padEnd(20)} -> ${idx >= 0 ? `char ${idx}` : "NOT FOUND"}`)
  }

  console.log("\n=== Catalog: bill_type x short_title presence ===")
  const stats = await query<{ bill_type: string; total: number; with_short: number }>(`
    SELECT bill_type,
           COUNT(*) AS total,
           SUM(CASE WHEN short_title IS NOT NULL AND short_title != '' THEN 1 ELSE 0 END) AS with_short
    FROM bills
    GROUP BY bill_type
    ORDER BY total DESC
  `)
  for (const r of stats) {
    console.log(`  ${r.bill_type.padEnd(8)} total=${String(r.total).padEnd(5)} with_short=${r.with_short}`)
  }

  console.log("\n=== Sample across bill types: does 'may be cited as' appear in first 8KB? ===")
  const samples = await query<{ id: string; bill_type: string; number: string; congress: number; text: string; short_title: string | null }>(`
    SELECT bv.id, b.bill_type, b.number, b.congress, b.short_title, SUBSTRING(bv.text, 1, 8000) AS text
    FROM bill_versions bv
    JOIN bills b ON b.id = bv.bill_id
    WHERE bv.text IS NOT NULL AND CHAR_LENGTH(bv.text) > 500
    GROUP BY b.bill_type, b.id
    HAVING ROW_NUMBER() OVER (PARTITION BY b.bill_type ORDER BY b.congress DESC) = 1
    LIMIT 30
  `).catch(async () => {
    return await query<{ id: string; bill_type: string; number: string; congress: number; text: string; short_title: string | null }>(`
      SELECT bv.id, b.bill_type, b.number, b.congress, b.short_title, SUBSTRING(bv.text, 1, 8000) AS text
      FROM bill_versions bv
      JOIN bills b ON b.id = bv.bill_id
      WHERE bv.text IS NOT NULL AND CHAR_LENGTH(bv.text) > 500
      LIMIT 30
    `)
  })

  const byType = new Map<string, { total: number; cited: number; aBill: number; anAct: number; intro: number; extractedMatchesShortTitle: number }>()
  for (const s of samples) {
    const head = s.text.slice(0, 8000)
    const hasMayBeCited = /may be cited as/i.test(head)
    const hasABill = /\bA BILL\b/i.test(head)
    const hasAnAct = /\bAN ACT\b/i.test(head)
    const hasIntroduced = /introduced by/i.test(head)
    const titleMatch = head.match(/may be cited as (?:the\s+)?["'""]([^"'""]+)["'""]/i)

    const slot = byType.get(s.bill_type) ?? { total: 0, cited: 0, aBill: 0, anAct: 0, intro: 0, extractedMatchesShortTitle: 0 }
    slot.total++
    if (hasMayBeCited) slot.cited++
    if (hasABill) slot.aBill++
    if (hasAnAct) slot.anAct++
    if (hasIntroduced) slot.intro++
    if (titleMatch && s.short_title) {
      const extracted = titleMatch[1].toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim()
      const expected = s.short_title.toLowerCase().replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim()
      if (extracted === expected || expected.includes(extracted) || extracted.includes(expected)) {
        slot.extractedMatchesShortTitle++
      }
    }
    byType.set(s.bill_type, slot)

    console.log(`  ${s.bill_type}-${s.number} (${s.congress}) cited=${hasMayBeCited} aBill=${hasABill} anAct=${hasAnAct} intro=${hasIntroduced}` + (titleMatch ? `\n     extracted="${titleMatch[1].slice(0,80)}" db.short_title="${(s.short_title ?? '').slice(0,80)}"` : ""))
  }

  console.log("\n=== Summary by bill type ===")
  for (const [type, s] of byType) {
    console.log(`  ${type.padEnd(8)} n=${s.total} cited=${s.cited}/${s.total} (${Math.round(100*s.cited/s.total)}%) intro=${s.intro}/${s.total} aBill=${s.aBill} anAct=${s.anAct} extractedMatchesDb=${s.extractedMatchesShortTitle}/${s.cited}`)
  }

  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
