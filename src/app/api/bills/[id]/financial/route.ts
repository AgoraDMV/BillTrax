import { NextResponse } from "next/server"
import { getOrComputeSectionDiff } from "@/lib/section-diff"
import { computeFinancialChange } from "@/lib/financial"
import { ensureDb, query } from "@/lib/db"

// ---------------------------------------------------------------------------
// Cached row shape from financial_changes JOIN section_diff_items
// ---------------------------------------------------------------------------
interface CachedFinancialRow {
  diff_item_id: string
  op: string
  label: string | null
  from_amount: number | null
  to_amount: number | null
  delta: number | null
  section_heading: string | null
  section_match_path: string | null
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  await params
  const { searchParams } = new URL(request.url)
  const fromVersionId = searchParams.get("from")
  const toVersionId = searchParams.get("to")

  if (!fromVersionId || !toVersionId) {
    return NextResponse.json({ error: "from and to version IDs are required" }, { status: 400 })
  }

  try {
    // --- B++.1: Try direct read from financial_changes cache first ---
    const cachedRows = await query<CachedFinancialRow>(
      `SELECT fc.diff_item_id, sdi.op,
              fc.label, fc.from_amount, fc.to_amount, fc.delta,
              COALESCE(to_sec.heading, from_sec.heading) AS section_heading,
              COALESCE(to_sec.match_path, from_sec.match_path) AS section_match_path
       FROM financial_changes fc
       JOIN section_diff_items sdi ON sdi.id = fc.diff_item_id
       JOIN section_diffs sd ON sd.id = sdi.diff_id
       LEFT JOIN bill_sections to_sec   ON to_sec.id   = sdi.to_sec_id
       LEFT JOIN bill_sections from_sec ON from_sec.id = sdi.from_sec_id
       WHERE sd.from_version = ? AND sd.to_version = ?
       ORDER BY sdi.seq ASC`,
      [fromVersionId, toVersionId]
    )

    if (cachedRows.length > 0) {
      // Group by diff_item_id to reconstruct summary objects
      const grouped = new Map<string, {
        label: string
        op: string
        pairs: { label: string; from: number | null; to: number | null; delta: number | null }[]
      }>()

      for (const row of cachedRows) {
        if (!grouped.has(row.diff_item_id)) {
          const sectionLabel =
            row.section_heading ||
            (row.section_match_path ? row.section_match_path.split(" > ").join(" › ") : null) ||
            "Section"
          grouped.set(row.diff_item_id, {
            label: sectionLabel,
            op: row.op,
            pairs: [],
          })
        }
        grouped.get(row.diff_item_id)!.pairs.push({
          label: row.label ?? "",
          from: row.from_amount,
          to: row.to_amount,
          delta: row.delta,
        })
      }

      const rows = Array.from(grouped.values()).map((g) => {
        const netDelta = g.pairs.reduce((sum, p) => sum + (p.delta ?? 0), 0)
        return {
          label: g.label,
          op: g.op,
          summary: { pairs: g.pairs, amountsChanged: true, fromAmounts: [], toAmounts: [], hasAmendmentAnnotations: false },
          netDelta,
        }
      })

      const totalNetDelta = rows.reduce((sum, r) => sum + r.netDelta, 0)
      return NextResponse.json({ rows, totalNetDelta, cached: true })
    }

    // --- Fallback: compute on the fly (cache miss — diff not yet persisted) ---
    const diff = await getOrComputeSectionDiff(fromVersionId, toVersionId, {
      afterSeq: null,
      limit: 200,
      filter: "changed",
      includeSummary: false,
    })

    const rows = diff.items
      .filter((it) => it.op !== "unchanged")
      .map((item) => {
        const fromText = item.fromSection?.body ?? null
        const toText = item.toSection?.body ?? null
        const summary = computeFinancialChange(fromText, toText)
        if (!summary) return null

        const label =
          (item.toSection ?? item.fromSection)?.heading ||
          (item.toSection ?? item.fromSection)?.matchPath.join(" › ") ||
          "Section"

        const netDelta = summary.pairs.reduce(
          (sum, p) => sum + (p.delta ?? 0),
          0
        )

        return { label, op: item.op, summary, netDelta }
      })
      .filter(Boolean)

    const totalNetDelta = rows.reduce((sum, r) => sum + (r!.netDelta ?? 0), 0)

    return NextResponse.json({ rows, totalNetDelta, cached: false })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Financial analysis failed"
    return NextResponse.json({ error: message }, { status: 422 })
  }
}
