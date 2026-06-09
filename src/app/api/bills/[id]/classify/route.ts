import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { ensureDb } from "@/lib/db"
import { classifyVersion } from "@/lib/classifications"
import { queryOne } from "@/lib/db"

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params
  const body = (await request.json()) as { versionId?: string }

  let versionId = body.versionId
  if (!versionId) {
    const row = await queryOne<{ id: string }>(
      "SELECT id FROM bill_versions WHERE bill_id = ? AND is_base = 1 LIMIT 1",
      [id]
    )
    versionId = row?.id
  }
  if (!versionId) {
    return NextResponse.json({ error: "No version found" }, { status: 404 })
  }

  // TODO streaming: classifyVersion runs multiple serial generateObject batches with
  // per-batch DB writes (30 sections/batch). Streaming each batch result to the client
  // would require refactoring classifyVersion into an async generator and adding a
  // client-side accumulator. Deferred — the classify operation is user-initiated and
  // the existing spinner UX is acceptable given the structural complexity.
  const classifications = await classifyVersion(versionId)
  return NextResponse.json({ classifications, count: classifications.length })
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const { id } = await params
  const { getClassificationsForVersion } = await import("@/lib/classifications")

  const versionRow = await queryOne<{ id: string }>(
    "SELECT id FROM bill_versions WHERE bill_id = ? AND is_base = 1 LIMIT 1",
    [id]
  )
  if (!versionRow) return NextResponse.json({ classifications: [] })

  const classifications = await getClassificationsForVersion(versionRow.id)
  return NextResponse.json({ classifications })
}
