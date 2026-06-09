import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { unsubscribeUserFromBill } from "@/lib/bills"
import { ensureDb } from "@/lib/db"

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ billId: string }> }
) {
  await ensureDb()
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { billId } = await params
  await unsubscribeUserFromBill(userId, billId)
  return NextResponse.json({ ok: true })
}
