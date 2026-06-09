import { query } from "./db"
import { addVersionToCatalogBill } from "./bills"
import {
  fetchBillVersions,
  downloadVersionText,
  downloadVersionXml,
} from "./congress-api"
import { getOrExtractSections } from "./section-parser"
import { enqueueDiffJob } from "./diff-queue"
import { recordEvent } from "./public-activity"

export interface PollResult {
  added: number
  skipped: number
  newVersionIds: string[]
}

type BillRef = { id: string; congress: number; bill_type: string; number: string }

export async function pollBillForNewVersions(billId: string): Promise<PollResult> {
  const rows = await query<BillRef>(
    "SELECT id, congress, bill_type, number FROM bills WHERE id = ?",
    [billId]
  )
  if (rows.length === 0) throw new Error(`Bill not found: ${billId}`)
  const bill = rows[0]

  const allVersions = await fetchBillVersions(bill.congress, bill.bill_type, bill.number)

  let added = 0
  let skipped = 0
  const newVersionIds: string[] = []

  for (const version of allVersions) {
    const existing = await query<{ id: string }>(
      "SELECT id FROM bill_versions WHERE bill_id = ? AND version_code = ?",
      [billId, version.typeSlug]
    )
    if (existing.length > 0) {
      skipped++
      continue
    }

    const [xml, text] = await Promise.all([
      downloadVersionXml(version),
      downloadVersionText(version),
    ])

    const versionId = await addVersionToCatalogBill({
      billId,
      versionCode: version.typeSlug,
      label: version.type,
      date: version.date,
      text,
      xml,
      source: "congress",
      congressUrl: version.selectedUrl,
    })
    newVersionIds.push(versionId)
    added++
    await recordEvent(billId, "version_added", {
      versionId,
      versionLabel: version.type,
      versionCode: version.typeSlug,
      versionDate: version.date,
    })
  }

  // Extract sections for new versions
  for (const versionId of newVersionIds) {
    try {
      await getOrExtractSections(versionId)
    } catch (err) {
      console.warn(`  sections failed version=${versionId}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // Pre-compute section diffs between consecutive pairs (new versions only)
  if (newVersionIds.length > 0) {
    const allBillVersions = await query<{ id: string }>(
      `SELECT id FROM bill_versions WHERE bill_id = ?
       ORDER BY IFNULL(NULLIF(date, ''), '9999') ASC, version_code ASC`,
      [billId]
    )
    for (let i = 1; i < allBillVersions.length; i++) {
      const fromId = allBillVersions[i - 1].id
      const toId = allBillVersions[i].id
      if (!newVersionIds.includes(toId)) continue // only enqueue diffs involving new versions
      try {
        // Background priority — poll's diff work shouldn't compete with user requests
        await enqueueDiffJob({ fromVersion: fromId, toVersion: toId, source: "poll", priority: 200 })
      } catch (err) {
        console.warn(`  enqueue failed from=${fromId.slice(0, 8)} to=${toId.slice(0, 8)}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  return { added, skipped, newVersionIds }
}
