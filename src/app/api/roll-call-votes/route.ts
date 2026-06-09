import { NextResponse } from "next/server"
import { ensureDb } from "@/lib/db"
import { getVotesForBill } from "@/lib/roll-call-votes"

export async function GET(request: Request) {
  await ensureDb()
  const { searchParams } = new URL(request.url)
  const billId = searchParams.get("billId")
  if (!billId) return NextResponse.json({ error: "billId is required" }, { status: 400 })

  const votes = await getVotesForBill(billId)
  return NextResponse.json({ votes })
}
