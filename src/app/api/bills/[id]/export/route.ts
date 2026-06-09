import { NextResponse } from "next/server"
import { ensureDb, query } from "@/lib/db"

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const { id } = await params
  const { searchParams } = new URL(request.url)
  const format = searchParams.get("format") ?? "csv"
  const fromVersion = searchParams.get("from")
  const toVersion = searchParams.get("to")

  if (format === "csv") {
    // Export section financial summary
    type Row = {
      heading: string | null
      match_path: string
      from_amount: number | null
      to_amount: number | null
      delta: number | null
    }
    let rows: Row[] = []

    if (fromVersion && toVersion) {
      rows = await query<Row>(
        `SELECT bs.heading, bs.match_path, fc.from_amount, fc.to_amount, fc.delta
         FROM financial_changes fc
         JOIN section_diff_items sdi ON sdi.id = fc.diff_item_id
         JOIN section_diffs sd ON sd.id = sdi.diff_id
         LEFT JOIN bill_sections bs ON bs.id = COALESCE(sdi.to_sec_id, sdi.from_sec_id)
         WHERE sd.from_version = ? AND sd.to_version = ?
         ORDER BY ABS(COALESCE(fc.delta, 0)) DESC`,
        [fromVersion, toVersion]
      )
    } else {
      // Export all sections for the base version
      type SRow = { heading: string | null; match_path: string; body: string }
      const sections = await query<SRow>(
        `SELECT bs.heading, bs.match_path, bs.body
         FROM bill_sections bs
         JOIN bill_versions bv ON bv.id = bs.version_id
         WHERE bv.bill_id = ? AND bv.is_base = 1
         ORDER BY bs.seq ASC`,
        [id]
      )
      const csv = [
        "Section,Path,Excerpt",
        ...sections.map(
          (s) =>
            `"${(s.heading ?? "").replace(/"/g, '""')}","${s.match_path.replace(/"/g, '""')}","${s.body.slice(0, 200).replace(/"/g, '""')}"`
        ),
      ].join("\n")
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="bill-${id}-sections.csv"`,
        },
      })
    }

    const csv = [
      "Section,Path,From Amount,To Amount,Delta",
      ...rows.map(
        (r) =>
          `"${(r.heading ?? "").replace(/"/g, '""')}","${r.match_path.replace(/"/g, '""')}",${r.from_amount ?? ""},${r.to_amount ?? ""},${r.delta ?? ""}`
      ),
    ].join("\n")

    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="bill-${id}-financials.csv"`,
      },
    })
  }

  return NextResponse.json({ error: "Unsupported format" }, { status: 400 })
}
