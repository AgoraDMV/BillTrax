import { NextResponse } from "next/server"
import { ensureDb } from "@/lib/db"
import { getReportsForBill, getAgencyLabels } from "@/lib/committee-reports"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ billId: string }> }
) {
  await ensureDb()
  const { billId } = await params
  const [reports, agencyLabels] = await Promise.all([
    getReportsForBill(billId),
    getAgencyLabels(billId),
  ])
  return NextResponse.json({ reports, agencyLabels })
}
