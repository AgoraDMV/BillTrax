import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { ensureDb } from "@/lib/db"
import {
  getInterestAreasForUser,
  createInterestArea,
} from "@/lib/interest-areas"

async function resolveUserId(): Promise<string | null> {
  const session = await auth()
  return session?.user?.id ?? null
}

export async function GET() {
  await ensureDb()
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const areas = await getInterestAreasForUser(userId)
  return NextResponse.json({ areas })
}

export async function POST(request: Request) {
  await ensureDb()
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = (await request.json()) as { name?: string; keywords?: string[] }
  if (!body.name?.trim()) {
    return NextResponse.json({ error: "name is required" }, { status: 400 })
  }

  const area = await createInterestArea({
    userId,
    name: body.name.trim(),
    keywords: body.keywords ?? [],
  })
  return NextResponse.json({ area }, { status: 201 })
}
