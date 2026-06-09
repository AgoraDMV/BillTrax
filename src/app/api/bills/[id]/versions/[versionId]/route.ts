import { NextResponse } from "next/server"
import { ensureDb } from "@/lib/db"
import { getVersionText, updateVersionLabel } from "@/lib/bills"
import { auth } from "@/../auth"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  await ensureDb()
  const { versionId } = await params
  const text = await getVersionText(versionId)
  return NextResponse.json({ text })
}

/**
 * PATCH /api/bills/[id]/versions/[versionId]
 * Body: { label: string }
 *
 * Updates the label of a bill version. Only the owner of the upload
 * (uploaded_by_user_id = session.user.id) may update it.
 * Authoritative (congress/govinfo) versions cannot be relabeled.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> }
) {
  await ensureDb()
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { versionId } = await params
  let body: { label?: string }
  try {
    body = (await request.json()) as { label?: string }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const label = body.label?.trim()
  if (!label) {
    return NextResponse.json({ error: "label is required and must be non-empty" }, { status: 400 })
  }

  const updated = await updateVersionLabel(versionId, userId, label)
  if (!updated) {
    return NextResponse.json(
      { error: "Version not found or you do not own this upload" },
      { status: 403 }
    )
  }

  return new NextResponse(null, { status: 204 })
}
