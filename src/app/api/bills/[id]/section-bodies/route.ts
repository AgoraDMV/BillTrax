import { NextRequest, NextResponse } from "next/server"
import { query } from "@/lib/db"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  await params
  const from = req.nextUrl.searchParams.get("from")
  const to = req.nextUrl.searchParams.get("to")

  if (!from && !to) {
    return NextResponse.json({ error: "from or to required" }, { status: 400 })
  }

  const ids = [from, to].filter(Boolean) as string[]
  const rows = await query<{ id: string; body: string }>(
    `SELECT id, body FROM bill_sections WHERE id IN (${ids.map(() => "?").join(",")})`,
    ids
  )

  const map = Object.fromEntries(rows.map((r) => [r.id, r.body]))
  return NextResponse.json({
    fromBody: from ? (map[from] ?? null) : null,
    toBody: to ? (map[to] ?? null) : null,
  })
}
