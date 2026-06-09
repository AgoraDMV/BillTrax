import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { ensureDb, query } from "@/lib/db"
import { getModel, generateObject } from "@/lib/ai"
import { z } from "zod"

const MatchSchema = z.object({
  matches: z.array(
    z.object({
      sectionId: z.string(),
      relevance: z.number().min(0).max(1),
      reason: z.string(),
    })
  ),
})

export async function POST(request: Request) {
  await ensureDb()
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = (await request.json()) as {
    versionId?: string
    topicName?: string
    topicDescription?: string
  }
  if (!body.versionId || !body.topicName?.trim()) {
    return NextResponse.json({ error: "versionId and topicName are required" }, { status: 400 })
  }

  // Pre-filter with FTS to avoid sending the whole bill to the model
  type SRow = { id: string; heading: string | null; body: string }
  const ftResults = await query<SRow>(
    `SELECT id, heading, body FROM bill_sections
     WHERE version_id = ?
       AND MATCH(body) AGAINST(? IN BOOLEAN MODE)
     LIMIT 25`,
    [body.versionId, body.topicName]
  )

  // If FTS returns nothing, fall back to first 20 sections
  let sections = ftResults
  if (sections.length === 0) {
    sections = await query<SRow>(
      "SELECT id, heading, body FROM bill_sections WHERE version_id = ? ORDER BY seq ASC LIMIT 20",
      [body.versionId]
    )
  }

  if (sections.length === 0) {
    return NextResponse.json({ matches: [] })
  }

  const sectionsText = sections
    .map((s) => `[${s.id}] ${s.heading ?? "(no heading)"}\n${s.body.slice(0, 600)}`)
    .join("\n\n---\n\n")

  const { object } = await generateObject({
    model: getModel(),
    schema: MatchSchema,
    prompt: `Topic: "${body.topicName}"${body.topicDescription ? `\nDescription: ${body.topicDescription}` : ""}

Rate how relevant each of the following bill sections is to the topic above. Return only sections with relevance > 0.2. For each match include a short reason (1 sentence).

Sections:
${sectionsText}`,
  })

  const enriched = object.matches.map((m) => {
    const sec = sections.find((s) => s.id === m.sectionId)
    return {
      sectionId: m.sectionId,
      heading: sec?.heading ?? null,
      excerpt: sec?.body.slice(0, 300) ?? "",
      relevance: m.relevance,
      reason: m.reason,
    }
  })

  return NextResponse.json({ matches: enriched.sort((a, b) => b.relevance - a.relevance) })
}
