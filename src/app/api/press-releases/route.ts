import { NextResponse } from "next/server"
import { ensureDb } from "@/lib/db"
import { getPressReleasesForBill, pollFeeds } from "@/lib/press-releases"

export async function GET(request: Request) {
  await ensureDb()
  const { searchParams } = new URL(request.url)
  const billId = searchParams.get("billId")
  if (!billId) return NextResponse.json({ error: "billId is required" }, { status: 400 })
  const releases = await getPressReleasesForBill(billId)
  return NextResponse.json({ releases })
}

export async function POST() {
  await ensureDb()
  const result = await pollFeeds()
  return NextResponse.json(result)
}
