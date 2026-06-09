import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { subscribeUserToBill, getSubscriptionForUser } from "@/lib/bills"
import { ensureDb } from "@/lib/db"

async function resolveUserId(): Promise<string | null> {
  const session = await auth()
  return session?.user?.id ?? null
}

export async function POST(request: Request) {
  await ensureDb()
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = (await request.json()) as { billId?: string }
  if (!body.billId) {
    return NextResponse.json({ error: "billId is required" }, { status: 400 })
  }

  await subscribeUserToBill(userId, body.billId)
  const sub = await getSubscriptionForUser(userId, body.billId)
  return NextResponse.json({ subscription: sub }, { status: 200 })
}
