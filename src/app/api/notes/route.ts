import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { getNotesForUser, createNote } from "@/lib/notes"
import { ensureDb } from "@/lib/db"

async function resolveUserId(): Promise<string | null> {
  const session = await auth()
  return session?.user?.id ?? null
}

export async function GET() {
  await ensureDb()
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const notes = await getNotesForUser(userId)
  return NextResponse.json({ notes })
}

export async function POST(request: Request) {
  await ensureDb()
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = (await request.json()) as { title?: string; body?: string; billId?: string }
  if (!body.title?.trim()) {
    return NextResponse.json({ error: "title is required" }, { status: 400 })
  }

  const id = await createNote({
    userId,
    billId: body.billId,
    title: body.title.trim(),
    body: body.body ?? "",
  })

  const notes = await getNotesForUser(userId)
  const note = notes.find((n) => n.id === id)
  return NextResponse.json({ note }, { status: 201 })
}
