import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { getUserByEmail } from "@/lib/users"
import {
  fetchBillVersions,
  fetchBillMetadata,
  downloadVersionText,
} from "@/lib/congress-api"
import {
  getBillsForUser,
  createBillWithVersion,
  addVersionToBill,
} from "@/lib/bills"

async function resolveUserId(): Promise<string | null> {
  const session = await auth()
  if (!session?.user?.email) return null
  if (session.user.id) return session.user.id
  const row = getUserByEmail(session.user.email)
  return row?.id ?? null
}

export async function GET() {
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const bills = getBillsForUser(userId)
  return NextResponse.json({ bills })
}

export async function POST(request: Request) {
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = await request.json() as {
    congress: number
    billType: string
    billNumber: number
    versionIndexes: number[]
    existingBillId?: string
    relatedBillId?: string
    prevYearBillId?: string
  }

  const { congress, billType, billNumber, versionIndexes } = body

  if (!congress || !billType || !billNumber || !versionIndexes?.length) {
    return NextResponse.json(
      { error: "congress, billType, billNumber, and versionIndexes are required" },
      { status: 400 }
    )
  }

  try {
    const [allVersions, metadata] = await Promise.all([
      fetchBillVersions(congress, billType, billNumber),
      fetchBillMetadata(congress, billType, billNumber),
    ])

    // Resolve and sort selected versions chronologically
    const sorted = versionIndexes
      .map((idx) => allVersions.find((v) => v.index === idx))
      .filter((v): v is NonNullable<typeof v> => v !== undefined)
      .sort((a, b) => a.index - b.index)

    if (sorted.length === 0) {
      return NextResponse.json({ error: "No valid versions found" }, { status: 404 })
    }

    // Download all texts in parallel
    const texts = await Promise.all(sorted.map((v) => downloadVersionText(v)))

    let billId: string

    if (body.existingBillId) {
      // Adding versions to an existing bill
      for (let i = 0; i < sorted.length; i++) {
        addVersionToBill({
          billId: body.existingBillId,
          label: sorted[i].type,
          versionCode: sorted[i].typeSlug,
          date: sorted[i].date,
          text: texts[i],
          congressUrl: sorted[i].selectedUrl,
        })
      }
      billId = body.existingBillId
    } else {
      // Create new bill with first version, add the rest
      const [firstVersion, ...rest] = sorted
      const [firstText, ...restTexts] = texts

      billId = createBillWithVersion({
        userId,
        number: metadata.displayNumber,
        title: metadata.title,
        shortTitle: metadata.shortTitle,
        congress: metadata.congress,
        chamber: metadata.chamber,
        billType: metadata.billType,
        sponsor: metadata.sponsor,
        introduced: metadata.introduced,
        status: metadata.status,
        stage: firstVersion.stage,
        summary: null,
        relatedBillId: body.relatedBillId ?? null,
        prevYearBillId: body.prevYearBillId ?? null,
        versionLabel: firstVersion.type,
        versionCode: firstVersion.typeSlug,
        versionDate: firstVersion.date,
        versionText: firstText,
        congressUrl: firstVersion.selectedUrl,
      })

      for (let i = 0; i < rest.length; i++) {
        addVersionToBill({
          billId,
          label: rest[i].type,
          versionCode: rest[i].typeSlug,
          date: rest[i].date,
          text: restTexts[i],
          congressUrl: rest[i].selectedUrl,
        })
      }
    }

    return NextResponse.json({ billId }, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Import failed"
    return NextResponse.json({ error: message }, { status: 422 })
  }
}
