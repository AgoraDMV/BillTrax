import { NextResponse } from "next/server"
import { ensureDb, execute, queryOne } from "@/lib/db"

function randomToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

export async function POST(request: Request) {
  await ensureDb()
  const body = (await request.json()) as {
    billId?: string
    fromVersion?: string
    toVersion?: string
    viewType?: string
  }
  if (!body.billId) {
    return NextResponse.json({ error: "billId is required" }, { status: 400 })
  }

  // Return existing link for same bill + versions + viewType if one exists
  const viewType = body.viewType ?? "diff"
  const existing = await queryOne<{ token: string }>(
    `SELECT token FROM shareable_links
     WHERE bill_id = ?
       AND COALESCE(from_version,'') = COALESCE(?,'')
       AND COALESCE(to_version,'')   = COALESCE(?,'')
       AND view_type = ?`,
    [body.billId, body.fromVersion ?? null, body.toVersion ?? null, viewType]
  )
  if (existing) {
    return NextResponse.json({ token: existing.token, url: `/s/${existing.token}` })
  }

  const token = randomToken()
  await execute(
    "INSERT INTO shareable_links (id, token, bill_id, from_version, to_version, view_type, created_at) VALUES (?,?,?,?,?,?,?)",
    [
      crypto.randomUUID(),
      token,
      body.billId,
      body.fromVersion ?? null,
      body.toVersion ?? null,
      viewType,
      Date.now(),
    ]
  )
  return NextResponse.json({ token, url: `/s/${token}` }, { status: 201 })
}
