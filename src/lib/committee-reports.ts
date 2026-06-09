import { query, queryOne, execute } from "./db"

export interface ReportRow {
  id: string
  bill_id: string
  chamber: string
  label: string
  date: string | null
  text: string
  source: string
  created_at: number
}

export interface ReportSectionRow {
  id: string
  report_id: string
  seq: number
  agency_label: string
  body: string
  created_at: number
}

export type CommitteeReport = {
  id: string
  billId: string
  chamber: "house" | "senate" | "conference"
  label: string
  date: string | null
  text: string
  source: "upload" | "api"
  sections: ReportSection[]
}

export type ReportSection = {
  id: string
  reportId: string
  seq: number
  agencyLabel: string
  body: string
}

function rowToReport(row: ReportRow, sections: ReportSectionRow[]): CommitteeReport {
  return {
    id: row.id,
    billId: row.bill_id,
    chamber: row.chamber as "house" | "senate" | "conference",
    label: row.label,
    date: row.date,
    text: row.text,
    source: row.source as "upload" | "api",
    sections: sections.map((s) => ({
      id: s.id,
      reportId: s.report_id,
      seq: s.seq,
      agencyLabel: s.agency_label,
      body: s.body,
    })),
  }
}

export async function getReportsForBill(billId: string): Promise<CommitteeReport[]> {
  const reports = await query<ReportRow>(
    "SELECT * FROM committee_reports WHERE bill_id = ? ORDER BY created_at ASC",
    [billId]
  )
  return Promise.all(
    reports.map(async (r) => {
      const sections = await query<ReportSectionRow>(
        "SELECT * FROM report_sections WHERE report_id = ? ORDER BY seq ASC",
        [r.id]
      )
      return rowToReport(r, sections)
    })
  )
}

export async function getReportById(id: string): Promise<CommitteeReport | null> {
  const row = await queryOne<ReportRow>("SELECT * FROM committee_reports WHERE id = ?", [id])
  if (!row) return null
  const sections = await query<ReportSectionRow>(
    "SELECT * FROM report_sections WHERE report_id = ? ORDER BY seq ASC",
    [row.id]
  )
  return rowToReport(row, sections)
}

export async function createReport(data: {
  billId: string
  chamber: "house" | "senate" | "conference"
  label: string
  date?: string
  text: string
  source: "upload" | "api"
}): Promise<string> {
  const id = crypto.randomUUID()
  await execute(
    `INSERT INTO committee_reports (id, bill_id, chamber, label, date, text, source, created_at)
     VALUES (?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE label=VALUES(label), date=VALUES(date), text=VALUES(text)`,
    [id, data.billId, data.chamber, data.label, data.date ?? null, data.text, data.source, Date.now()]
  )
  const row = await queryOne<ReportRow>(
    "SELECT * FROM committee_reports WHERE bill_id = ? AND chamber = ?",
    [data.billId, data.chamber]
  )
  return row?.id ?? id
}

export async function persistReportSections(
  reportId: string,
  sections: { agencyLabel: string; body: string }[]
): Promise<void> {
  await execute("DELETE FROM report_sections WHERE report_id = ?", [reportId])
  for (let i = 0; i < sections.length; i++) {
    await execute(
      "INSERT INTO report_sections (id, report_id, seq, agency_label, body, created_at) VALUES (?,?,?,?,?,?)",
      [crypto.randomUUID(), reportId, i, sections[i].agencyLabel, sections[i].body, Date.now()]
    )
  }
}

export async function getAgencyLabels(billId: string): Promise<string[]> {
  const rows = await query<{ agency_label: string }>(
    `SELECT DISTINCT rs.agency_label
     FROM report_sections rs
     JOIN committee_reports cr ON cr.id = rs.report_id
     WHERE cr.bill_id = ?
     ORDER BY rs.agency_label`,
    [billId]
  )
  return rows.map((r) => r.agency_label)
}

// Returns how many distinct congresses have report language for the given agency label,
// searching across all bills (not just the current one) with a normalized label match.
export async function getAgencyRecurrence(
  agencyLabel: string,
  _currentBillId: string
): Promise<{ count: number; congresses: { congress: number; billNumber: string; reportLabel: string; excerpt: string }[] }> {
  const normalizedLabel = agencyLabel.toUpperCase().trim()

  type Row = {
    congress: number
    bill_number: string
    report_label: string
    section_body: string
  }

  const rows = await query<Row>(
    `SELECT DISTINCT b.congress, b.number AS bill_number,
            cr.label AS report_label, rs.body AS section_body
     FROM report_sections rs
     JOIN committee_reports cr ON cr.id = rs.report_id
     JOIN bills b ON b.id = cr.bill_id
     WHERE UPPER(TRIM(rs.agency_label)) = ?
     ORDER BY b.congress DESC
     LIMIT 20`,
    [normalizedLabel]
  )

  // Dedupe by congress (keep first hit per congress)
  const seen = new Set<number>()
  const congresses: { congress: number; billNumber: string; reportLabel: string; excerpt: string }[] = []
  for (const r of rows) {
    if (seen.has(r.congress)) continue
    seen.add(r.congress)
    congresses.push({
      congress: r.congress,
      billNumber: r.bill_number,
      reportLabel: r.report_label,
      excerpt: r.section_body.slice(0, 200),
    })
  }

  return { count: congresses.length, congresses }
}

export async function getSectionsForAgency(
  billId: string,
  agencyLabel: string
): Promise<{ report: CommitteeReport; section: ReportSection }[]> {
  const rows = await query<ReportSectionRow & ReportRow & { cr_id: string; report_text: string; report_label: string }>(
    `SELECT rs.*, cr.id as cr_id, cr.bill_id, cr.chamber, cr.label as report_label,
            cr.date, cr.text as report_text, cr.source
     FROM report_sections rs
     JOIN committee_reports cr ON cr.id = rs.report_id
     WHERE cr.bill_id = ? AND rs.agency_label = ?
     ORDER BY cr.chamber`,
    [billId, agencyLabel]
  )
  return rows.map((r) => ({
    report: {
      id: r.cr_id ?? r.id,
      billId: r.bill_id,
      chamber: r.chamber as "house" | "senate" | "conference",
      label: r.report_label,
      date: r.date,
      text: r.report_text ?? r.text,
      source: r.source as "upload" | "api",
      sections: [],
    },
    section: {
      id: r.id,
      reportId: r.report_id,
      seq: r.seq,
      agencyLabel: r.agency_label,
      body: r.body,
    },
  }))
}
