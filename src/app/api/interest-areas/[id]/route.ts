import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { ensureDb } from "@/lib/db"
import { updateInterestArea, deleteInterestArea } from "@/lib/interest-areas"

async function resolveUserId(): Promise<string | null> {
  const session = await auth()
  return session?.user?.id ?? null
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  const body = (await request.json()) as { name?: string; keywords?: string[] }
  await updateInterestArea(id, userId, body)
  return NextResponse.json({ ok: true })
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  await ensureDb()
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  await deleteInterestArea(id, userId)
  return NextResponse.json({ ok: true })
}
