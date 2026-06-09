import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { setBaselineVersion, getSubscriptionForUser } from "@/lib/bills"
import { ensureDb } from "@/lib/db"

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id: billId } = await params

  // Only subscribed users can set baseline
  const sub = await getSubscriptionForUser(userId, billId)
  if (!sub) return NextResponse.json({ error: "Not subscribed to this bill" }, { status: 403 })

  const body = (await request.json()) as { versionId?: string }
  if (!body.versionId) {
    return NextResponse.json({ error: "versionId is required" }, { status: 400 })
  }

  await setBaselineVersion(billId, body.versionId)
  return NextResponse.json({ ok: true })
}
