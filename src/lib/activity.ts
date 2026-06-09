import { query } from "./db"
import { getInterestAreasForUser } from "./interest-areas"

export interface TopicAlert {
  areaName: string
  billId: string
  billNumber: string
  billTitle: string
  sectionHeading: string | null
  excerpt: string
  versionLabel: string
  date: string
}

export interface ActivityItem {
  label: string
  billNumber: string
  billId: string
  date: string
}

export async function getActivityFeed(userId: string, limit = 10): Promise<ActivityItem[]> {
  // Run two queries separately — mysql2 prepared statements don't accept ? for
  // LIMIT inside a UNION subquery (throws "Incorrect arguments to mysqld_stmt_execute")
  type Row = { event_label: string; bill_number: string; bill_id: string; event_date: number }

  const [versions, notes] = await Promise.all([
    query<Row>(
      `SELECT CONCAT('New version: ', bv.label) AS event_label,
              b.number AS bill_number, b.id AS bill_id, bv.created_at AS event_date
       FROM bill_versions bv
       JOIN bills b ON b.id = bv.bill_id
       JOIN user_subscriptions us ON us.bill_id = b.id
       WHERE us.user_id = ?
       ORDER BY bv.created_at DESC LIMIT 20`,
      [userId]
    ),
    query<Row>(
      `SELECT CONCAT('Note added: ', n.title) AS event_label,
              b.number AS bill_number, b.id AS bill_id, n.created_at AS event_date
       FROM notes n
       JOIN bills b ON b.id = n.bill_id
       WHERE n.user_id = ? AND n.bill_id IS NOT NULL
       ORDER BY n.created_at DESC LIMIT 20`,
      [userId]
    ),
  ])

  const rows = [...versions, ...notes]
    .sort((a, b) => b.event_date - a.event_date)
    .slice(0, limit)

  return rows.map((r) => ({
    label: r.event_label,
    billNumber: r.bill_number,
    billId: r.bill_id,
    date: new Date(r.event_date).toISOString().slice(0, 10),
  }))
}

// Returns one alert per (interest area × bill) — most recent matching section per pair.
// Only looks at sections from the latest version of each subscribed bill so alerts
// reflect what's in the bill *now*, not stale content from old versions.
export async function getTopicAlerts(userId: string, limit = 15): Promise<TopicAlert[]> {
  const areas = await getInterestAreasForUser(userId)
  if (areas.length === 0) return []

  type Row = {
    bill_id: string
    bill_number: string
    bill_title: string
    section_heading: string | null
    section_body: string
    version_label: string
    version_date: number
  }

  const seen = new Set<string>() // dedupe (areaName, billId)
  const alerts: TopicAlert[] = []

  for (const area of areas) {
    if (area.keywords.length === 0) continue
    const searchTerms = area.keywords.join(" ")

    // Latest version per subscribed bill via a subquery, then FULLTEXT match on its sections
    const rows = await query<Row>(
      `SELECT b.id AS bill_id, b.number AS bill_number, b.title AS bill_title,
              bs.heading AS section_heading, bs.body AS section_body,
              bv.label AS version_label, bv.created_at AS version_date
       FROM bill_sections bs
       JOIN bill_versions bv ON bv.id = bs.version_id
       JOIN bills b ON b.id = bv.bill_id
       JOIN user_subscriptions us ON us.bill_id = b.id
       WHERE us.user_id = ?
         AND MATCH(bs.body) AGAINST(? IN BOOLEAN MODE)
         AND bv.id = (
           SELECT id FROM bill_versions
           WHERE bill_id = b.id
           ORDER BY created_at DESC LIMIT 1
         )
       ORDER BY bv.created_at DESC, MATCH(bs.body) AGAINST(? IN BOOLEAN MODE) DESC
       LIMIT 30`,
      [userId, searchTerms, searchTerms]
    )

    for (const r of rows) {
      const key = `${area.name}::${r.bill_id}`
      if (seen.has(key)) continue
      seen.add(key)
      alerts.push({
        areaName: area.name,
        billId: r.bill_id,
        billNumber: r.bill_number,
        billTitle: r.bill_title,
        sectionHeading: r.section_heading,
        excerpt: r.section_body.slice(0, 180),
        versionLabel: r.version_label,
        date: new Date(r.version_date).toISOString().slice(0, 10),
      })
      if (alerts.length >= limit) break
    }
    if (alerts.length >= limit) break
  }

  return alerts.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit)
}
