import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { upsertTopic, getTopicsForBill } from "@/lib/topics"
import { ensureDb } from "@/lib/db"

export async function POST(request: Request) {
  await ensureDb()
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = (await request.json()) as {
    billId?: string
    name?: string
    matches?: number
  }

  if (!body.billId || !body.name?.trim()) {
    return NextResponse.json({ error: "billId and name are required" }, { status: 400 })
  }

  const topic = await upsertTopic({
    userId,
    billId: body.billId,
    name: body.name.trim(),
    matches: body.matches ?? 0,
  })

  return NextResponse.json({ topic }, { status: 201 })
}

export async function GET(request: Request) {
  await ensureDb()
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(request.url)
  const billId = searchParams.get("billId")
  if (!billId) return NextResponse.json({ error: "billId is required" }, { status: 400 })

  const topics = await getTopicsForBill(billId, userId)
  return NextResponse.json({ topics })
}
