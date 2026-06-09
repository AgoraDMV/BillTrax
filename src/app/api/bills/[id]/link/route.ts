import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { ensureDb } from "@/lib/db"
import { setRelatedBill, setPrevYearBill } from "@/lib/bills"

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const body = (await request.json()) as {
    type?: "companion" | "prev_year"
    targetBillId?: string
  }

  if (!body.type || !body.targetBillId) {
    return NextResponse.json({ error: "type and targetBillId are required" }, { status: 400 })
  }

  if (body.type === "companion") {
    await setRelatedBill(id, body.targetBillId)
  } else {
    await setPrevYearBill(id, body.targetBillId)
  }

  return NextResponse.json({ ok: true })
}
