import { NextResponse } from "next/server"
import { ensureDb, query } from "@/lib/db"
import { getModel, streamObject } from "@/lib/ai"
import { z } from "zod"

interface CachedSummary {
  from_version: string
  to_version: string
  summary_json: string
  created_at: number
}

const SummarySchema = z.object({
  keyChanges: z.array(z.string()),
  sectionsAdded: z.array(z.string()),
  sectionsRemoved: z.array(z.string()),
  dollarChanges: z.array(z.string()),
  headline: z.string(),
})

export type DiffSummary = z.infer<typeof SummarySchema>

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const { id } = await params
  const { searchParams } = new URL(request.url)
  const fromVersion = searchParams.get("from")
  const toVersion = searchParams.get("to")

  if (!fromVersion || !toVersion) {
    return NextResponse.json({ error: "from and to are required" }, { status: 400 })
  }
  if (fromVersion === toVersion) {
    return NextResponse.json({ error: "Versions must differ" }, { status: 400 })
  }

  // Refuse procedural-document pairs — summarizing edit instructions as if they
  // were bill text produces confident but meaningless output.
  const kindRows = await query<{ id: string; kind: string | null }>(
    "SELECT id, kind FROM bill_versions WHERE id IN (?, ?)",
    [fromVersion, toVersion]
  )
  const kindMap = Object.fromEntries(kindRows.map((r) => [r.id, r.kind]))
  const fromKind = kindMap[fromVersion] ?? null
  const toKind   = kindMap[toVersion]   ?? null
  const PROCEDURAL = new Set(["procedural_amendments", "procedural_summary"])
  if ((fromKind && PROCEDURAL.has(fromKind)) || (toKind && PROCEDURAL.has(toKind))) {
    return NextResponse.json(
      {
        error: "procedural-document-pair",
        message:
          "AI summary unavailable — one or both selected versions are procedural amendment documents, " +
          "not full bill text. Select two full-text versions to generate a summary.",
        fromKind,
        toKind,
      },
      { status: 422 }
    )
  }

  // Check DB cache
  const cached = await query<CachedSummary>(
    "SELECT * FROM diff_summaries WHERE from_version = ? AND to_version = ?",
    [fromVersion, toVersion]
  )
  if (cached.length > 0) {
    return NextResponse.json(
      { summary: JSON.parse(cached[0].summary_json), cached: true },
      { headers: { "X-Cache": "hit" } }
    )
  }

  // Load section diff items for context
  type DiffRow = {
    op: string
    from_heading: string | null
    to_heading: string | null
    from_body: string | null
    to_body: string | null
    similarity: number | null
  }
  const diffItems = await query<DiffRow>(
    `SELECT sdi.op, sdi.similarity,
            from_sec.heading as from_heading, from_sec.body as from_body,
            to_sec.heading   as to_heading,   to_sec.body   as to_body
     FROM section_diffs sd
     JOIN section_diff_items sdi ON sdi.diff_id = sd.id
     LEFT JOIN bill_sections from_sec ON from_sec.id = sdi.from_sec_id
     LEFT JOIN bill_sections to_sec   ON to_sec.id   = sdi.to_sec_id
     WHERE sd.from_version = ? AND sd.to_version = ?
     ORDER BY sdi.seq ASC`,
    [fromVersion, toVersion]
  )

  if (diffItems.length === 0) {
    return NextResponse.json({ error: "No diff data available — run section diff first" }, { status: 404 })
  }

  const diffText = diffItems
    .filter((d) => d.op !== "unchanged")
    .slice(0, 40)
    .map((d) => {
      const heading = d.to_heading ?? d.from_heading ?? "(unnamed)"
      const excerpt = (d.to_body ?? d.from_body ?? "").slice(0, 300)
      return `[${d.op.toUpperCase()}] ${heading}: ${excerpt}`
    })
    .join("\n\n")

  // Cold miss — stream the object so the first tokens appear in <1s.
  // Cache is written in onFinish after the full object is assembled.
  // The client reads X-Cache: miss and accumulates the text stream as partial JSON,
  // rendering whatever fields are complete so far.
  const result = streamObject({
    model: getModel(),
    schema: SummarySchema,
    prompt: `Summarize the following bill version diff. The diff shows changes between two versions of an appropriations bill.

Provide:
- headline: one sentence summary of the most important change
- keyChanges: up to 5 bullet points describing the most significant changes
- sectionsAdded: list of section headings that were added
- sectionsRemoved: list of section headings that were removed
- dollarChanges: list of notable dollar amount changes (e.g. "Section X increased by $2M")

Diff:
${diffText}`,
    onFinish: async ({ object: finished }) => {
      if (!finished) return
      try {
        await query(
          `INSERT IGNORE INTO diff_summaries (id, bill_id, from_version, to_version, summary_json, created_at)
           VALUES (?,?,?,?,?,?)`,
          [crypto.randomUUID(), id, fromVersion, toVersion, JSON.stringify(finished), Date.now()]
        )
      } catch {
        // Non-fatal — DB cache miss is acceptable; summary was already streamed to client
      }
    },
  })

  return result.toTextStreamResponse({ headers: { "X-Cache": "miss" } })
}
