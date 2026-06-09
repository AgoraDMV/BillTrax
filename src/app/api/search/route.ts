import { NextResponse } from "next/server"
import { query, ensureDb } from "@/lib/db"
import { getModel, generateObject } from "@/lib/ai"
import { auth } from "@/../auth"
import { z } from "zod"

// Simple in-process cache so repeated identical topic searches don't re-call Claude
const termCache = new Map<string, string[]>()

interface SearchRow {
  id: string
  heading: string | null
  body: string
  version_id: string
  bill_id: string
  number: string
  title: string
  congress: number
  chamber: string
}

async function expandTopic(topic: string): Promise<string[]> {
  const cached = termCache.get(topic.toLowerCase())
  if (cached) return cached

  try {
    const { object } = await generateObject({
      model: getModel(),
      schema: z.object({ terms: z.array(z.string()).min(3).max(10) }),
      prompt: `You are helping search U.S. appropriations bill text.
The user searched for the topic: "${topic}"
Return 5-8 specific search terms (single words or short phrases) that would find relevant sections in appropriations bill text. Include synonyms, related agency names, and program names. Exclude the original term if too generic — pick terms that will match actual bill language.
Return only the terms array, no explanation.`,
    })
    const terms = object.terms.map((t: string) => t.trim()).filter(Boolean)
    termCache.set(topic.toLowerCase(), terms)
    return terms
  } catch {
    return [topic]
  }
}

async function runFts(
  terms: string[],
  congress: number | null,
  viewerUserId: string | null
): Promise<SearchRow[]> {
  // Build a MATCH ... AGAINST string with OR across all terms
  const matchExpr = terms.map((t) => `"${t.replace(/"/g, "")}"`).join(" ")
  // Apply visibility filter: exclude private upload versions that belong to other users.
  const visSql = viewerUserId
    ? "(bv.uploaded_by_user_id IS NULL OR bv.uploaded_by_user_id = ?)"
    : "bv.uploaded_by_user_id IS NULL"
  let sql = `
    SELECT bs.id, bs.heading, bs.body, bs.version_id,
           b.id as bill_id, b.number, b.title, b.congress, b.chamber
    FROM bill_sections bs
    JOIN bill_versions bv ON bv.id = bs.version_id
    JOIN bills b ON b.id = bv.bill_id
    WHERE MATCH(bs.body) AGAINST(? IN BOOLEAN MODE)
      AND ${visSql}
      AND bv.source IN ('congress','govinfo')
  `
  // γ.7.5b: govinfo-pdf rows are excluded from FTS search — they are rendering
  // variants of the XML versions and would produce duplicate search results.
  const params: unknown[] = [matchExpr]
  if (viewerUserId) params.push(viewerUserId)

  if (congress) {
    sql += " AND b.congress = ?"
    params.push(congress)
  }

  sql += " ORDER BY b.congress DESC, b.number LIMIT 100"
  return query<SearchRow>(sql, params)
}

export async function GET(request: Request) {
  await ensureDb()
  const { searchParams } = new URL(request.url)
  const q = searchParams.get("q")?.trim()
  if (!q || q.length < 2) {
    return NextResponse.json({ results: [], expandedTerms: null })
  }

  const congress = searchParams.get("congress")
  const congressNum = congress ? Number(congress) : null
  const semantic = searchParams.get("mode") === "semantic"

  const session = await auth()
  const viewerUserId = session?.user?.id ?? null

  let expandedTerms: string[] | null = null
  let rows: SearchRow[]

  if (semantic) {
    expandedTerms = await expandTopic(q)
    rows = await runFts(expandedTerms, congressNum, viewerUserId)
  } else {
    rows = await runFts([q], congressNum, viewerUserId)
  }

  // Group by bill for semantic mode; flat list for keyword mode
  const results = rows.map((r) => ({
    sectionId: r.id,
    heading: r.heading,
    excerpt: r.body.slice(0, 300),
    versionId: r.version_id,
    billId: r.bill_id,
    billNumber: r.number,
    billTitle: r.title,
    congress: r.congress,
    chamber: r.chamber,
  }))

  return NextResponse.json({ results, expandedTerms })
}
