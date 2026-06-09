import { NextResponse } from "next/server"
import { ensureDb } from "@/lib/db"
import { getSectionsForAgency, getAgencyRecurrence } from "@/lib/committee-reports"
import { query } from "@/lib/db"

export async function GET(
  request: Request,
  { params }: { params: Promise<{ billId: string }> }
) {
  await ensureDb()
  const { billId } = await params
  const { searchParams } = new URL(request.url)
  const agencyLabel = searchParams.get("agency")
  if (!agencyLabel) {
    return NextResponse.json({ error: "agency is required" }, { status: 400 })
  }

  const [reportSections, recurrence] = await Promise.all([
    getSectionsForAgency(billId, agencyLabel),
    getAgencyRecurrence(agencyLabel, billId),
  ])

  // Also fetch matching bill sections that contain the agency name
  type SRow = { id: string; heading: string | null; body: string; match_path: string }
  const billSections = await query<SRow>(
    `SELECT bs.id, bs.heading, bs.body, bs.match_path
     FROM bill_sections bs
     JOIN bill_versions bv ON bv.id = bs.version_id
     WHERE bv.bill_id = ?
       AND (MATCH(bs.body) AGAINST(? IN BOOLEAN MODE) OR bs.heading LIKE ?)
     LIMIT 10`,
    [billId, agencyLabel, `%${agencyLabel.slice(0, 40)}%`]
  )

  return NextResponse.json({ reportSections, billSections, recurrence })
}
