import { db } from "./db"
import type { Bill, BillType } from "@/types"
import type { BillStage } from "@/lib/stages"

export interface BillRow {
  id: string
  user_id: string
  number: string
  title: string
  short_title: string | null
  congress: number
  chamber: string
  bill_type: string
  sponsor: string | null
  introduced: string | null
  status: string
  stage: string
  summary: string | null
  related_bill_id: string | null
  prev_year_bill_id: string | null
  created_at: number
}

export interface VersionRow {
  id: string
  bill_id: string
  label: string
  version_code: string | null
  date: string | null
  text: string
  is_base: number
  congress_url: string | null
  created_at: number
}

function rowsToBill(row: BillRow, versions: VersionRow[]): Bill {
  const today = new Date().toISOString().slice(0, 10)
  const billVersions = versions.map((v, i) => ({
    id: v.id,
    label: v.label,
    date: v.date ?? row.introduced ?? today,
    text: v.text,
    isBase: i === 0,
    isNew: versions.length > 1 && i === versions.length - 1,
  }))

  return {
    id: row.id,
    number: row.number,
    title: row.title,
    shortTitle: row.short_title ?? row.title,
    congress: row.congress,
    chamber: row.chamber as "house" | "senate",
    billType: row.bill_type as BillType,
    sponsor: row.sponsor ?? "Unknown",
    introduced: row.introduced ?? today,
    status: row.status,
    stage: row.stage as BillStage,
    summary: row.summary ?? "",
    relatedBillId: row.related_bill_id ?? undefined,
    previousYearBillId: row.prev_year_bill_id ?? undefined,
    versions: billVersions.length > 0
      ? billVersions
      : [{ id: "placeholder", label: "Introduced", date: row.introduced ?? today, text: "", isBase: true }],
    topics: [],
    amendments: [],
  }
}

export function getBillsForUser(userId: string): Bill[] {
  const rows = db
    .prepare("SELECT * FROM bills WHERE user_id = ? ORDER BY created_at DESC")
    .all(userId) as BillRow[]

  return rows.map((row) => {
    const versions = db
      .prepare("SELECT * FROM bill_versions WHERE bill_id = ? ORDER BY created_at ASC")
      .all(row.id) as VersionRow[]
    return rowsToBill(row, versions)
  })
}

export function getBillByIdForUser(id: string, userId: string): Bill | null {
  const row = db
    .prepare("SELECT * FROM bills WHERE id = ? AND user_id = ?")
    .get(id, userId) as BillRow | undefined
  if (!row) return null

  const versions = db
    .prepare("SELECT * FROM bill_versions WHERE bill_id = ? ORDER BY created_at ASC")
    .all(row.id) as VersionRow[]

  return rowsToBill(row, versions)
}

export function createBillWithVersion(data: {
  userId: string
  number: string
  title: string
  shortTitle: string | null
  congress: number
  chamber: "house" | "senate"
  billType: string
  sponsor: string | null
  introduced: string | null
  status: string
  stage: string
  summary: string | null
  relatedBillId: string | null
  prevYearBillId: string | null
  versionLabel: string
  versionCode: string | null
  versionDate: string | null
  versionText: string
  congressUrl: string | null
}): string {
  const billId = crypto.randomUUID()
  const versionId = crypto.randomUUID()
  const now = Date.now()

  db.prepare(`
    INSERT INTO bills
      (id, user_id, number, title, short_title, congress, chamber, bill_type,
       sponsor, introduced, status, stage, summary, related_bill_id, prev_year_bill_id, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    billId, data.userId, data.number, data.title, data.shortTitle,
    data.congress, data.chamber, data.billType, data.sponsor,
    data.introduced, data.status, data.stage, data.summary,
    data.relatedBillId, data.prevYearBillId, now
  )

  db.prepare(`
    INSERT INTO bill_versions
      (id, bill_id, label, version_code, date, text, is_base, congress_url, created_at)
    VALUES (?,?,?,?,?,?,?,?,?)
  `).run(
    versionId, billId, data.versionLabel, data.versionCode,
    data.versionDate, data.versionText, 1, data.congressUrl, now
  )

  return billId
}

export function addVersionToBill(data: {
  billId: string
  label: string
  versionCode: string | null
  date: string | null
  text: string
  congressUrl: string | null
}): string {
  const versionId = crypto.randomUUID()
  db.prepare(`
    INSERT INTO bill_versions
      (id, bill_id, label, version_code, date, text, is_base, congress_url, created_at)
    VALUES (?,?,?,?,?,?,?,?,?)
  `).run(
    versionId, data.billId, data.label, data.versionCode,
    data.date, data.text, 0, data.congressUrl, Date.now()
  )
  return versionId
}
