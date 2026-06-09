import { NextResponse } from "next/server"
import { auth } from "@/../auth"
import { ensureDb } from "@/lib/db"
import { createReport, persistReportSections } from "@/lib/committee-reports"
import { parseAgencyBlocks } from "@/lib/report-parser"
import pdf from "pdf-parse"

export async function POST(request: Request) {
  await ensureDb()
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const form = await request.formData()
  const billId = form.get("billId") as string | null
  const chamber = form.get("chamber") as string | null
  const label = form.get("label") as string | null
  const date = form.get("date") as string | null
  const file = form.get("file") as File | null

  if (!billId || !chamber || !label) {
    return NextResponse.json({ error: "billId, chamber, and label are required" }, { status: 400 })
  }
  if (!["house", "senate", "conference"].includes(chamber)) {
    return NextResponse.json({ error: "chamber must be house, senate, or conference" }, { status: 400 })
  }

  let text = ""
  if (file) {
    const buffer = Buffer.from(await file.arrayBuffer())
    const parsed = await pdf(buffer)
    text = parsed.text
  } else {
    text = (form.get("text") as string | null) ?? ""
  }

  const reportId = await createReport({
    billId,
    chamber: chamber as "house" | "senate" | "conference",
    label,
    date: date ?? undefined,
    text,
    source: "upload",
  })

  const sections = parseAgencyBlocks(text)
  await persistReportSections(reportId, sections)

  return NextResponse.json({ reportId, sectionCount: sections.length }, { status: 201 })
}
