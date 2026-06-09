import { NextResponse } from "next/server"
import { ensureDb, queryOne } from "@/lib/db"
import { auth } from "@/../auth"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const { id } = await params
  const session = await auth()
  const userId = session?.user?.id ?? null

  // Apply visibility filter: skip private uploads not owned by the viewer.
  const visSql = userId
    ? "(uploaded_by_user_id IS NULL OR uploaded_by_user_id = ?)"
    : "uploaded_by_user_id IS NULL"
  const visParams: unknown[] = userId ? [id, userId] : [id]

  const row = await queryOne<{ id: string; text: string; label: string }>(
    `SELECT id, text, label FROM bill_versions
     WHERE bill_id = ? AND ${visSql}
     ORDER BY is_base DESC, created_at ASC
     LIMIT 1`,
    visParams
  )

  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json({ versionId: row.id, label: row.label, text: row.text })
}
