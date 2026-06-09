import { NextResponse } from "next/server"
import { ensureDb, query } from "@/lib/db"
import { auth } from "@/../auth"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const { id } = await params
  const session = await auth()
  const userId = session?.user?.id ?? null

  // Apply visibility filter: uploaded versions are only visible to their owner.
  const visSql = userId
    ? "(bv.uploaded_by_user_id IS NULL OR bv.uploaded_by_user_id = ?)"
    : "bv.uploaded_by_user_id IS NULL"
  const visParams: unknown[] = userId ? [userId] : []

  type Row = { id: string; label: string; version_code: string | null; date: string | null; is_base: number }
  const rows = await query<Row>(
    `SELECT bv.id, bv.label, bv.version_code, bv.date, bv.is_base
     FROM bill_versions bv
     WHERE bv.bill_id = ? AND ${visSql}
     ORDER BY bv.created_at ASC`,
    [id, ...visParams]
  )

  if (rows.length === 0) {
    return NextResponse.json({ error: "Bill not found" }, { status: 404 })
  }

  return NextResponse.json(
    rows.map((r) => ({
      id: r.id,
      label: r.label,
      versionCode: r.version_code,
      date: r.date,
      isBase: r.is_base === 1,
    }))
  )
}
