import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { fetchBillVersions, fetchBillMetadata } from "@/lib/congress-api"

export async function GET(request: Request) {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(request.url)
  const congress = searchParams.get("congress")
  const type = searchParams.get("type")
  const number = searchParams.get("number")

  if (!congress || !type || !number) {
    return NextResponse.json(
      { error: "congress, type, and number are required" },
      { status: 400 }
    )
  }

  try {
    const [versions, metadata] = await Promise.all([
      fetchBillVersions(congress, type, number),
      fetchBillMetadata(congress, type, number),
    ])
    return NextResponse.json({ versions, metadata })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lookup failed"
    return NextResponse.json({ error: message }, { status: 422 })
  }
}
