/**
 * Public activity events.
 *
 * Anonymized, public-readable log of events on the bill catalog: bill added,
 * version added, stage changed, summary generated. Powers the homepage
 * activity card and the RSS feed at `/api/feed.xml`.
 *
 * Distinct from `notification_log` (user-scoped, used for email-alert dedup)
 * and `activity.ts` (user-scoped, joins user_subscriptions).
 */

import { execute, query } from "./db"
import type { MoneyBillKind } from "./money-bills"

export type PublicEventType =
  | "bill_added"
  | "version_added"
  | "stage_changed"
  | "summary_generated"

export interface PublicActivityEvent {
  id: string
  billId: string
  billNumber: string
  billTitle: string
  moneyBillKind: MoneyBillKind | null
  eventType: PublicEventType
  eventData: Record<string, unknown>
  occurredAt: number
}

/**
 * Record a public activity event. Fire-and-forget: errors logged, not thrown,
 * so a failure here cannot break ingest.
 */
export async function recordEvent(
  billId: string,
  eventType: PublicEventType,
  eventData: Record<string, unknown> = {},
): Promise<void> {
  try {
    await execute(
      `INSERT INTO public_activity_events (id, bill_id, event_type, event_data, occurred_at)
       VALUES (?,?,?,?,?)`,
      [crypto.randomUUID(), billId, eventType, JSON.stringify(eventData), Date.now()],
    )
  } catch (err) {
    console.warn(
      `public-activity: failed to record ${eventType} for bill=${billId}: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

interface EventRow {
  id: string
  bill_id: string
  event_type: PublicEventType
  event_data: string
  occurred_at: number
  bill_number: string
  bill_title: string
  money_bill_kind: MoneyBillKind | null
}

/**
 * Fetch recent public activity events, joined with bill metadata for display.
 * Optional kind filter restricts to one money-bill kind.
 */
export async function getRecentPublicActivity(
  limit = 50,
  filter?: { kind?: MoneyBillKind },
): Promise<PublicActivityEvent[]> {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)))
  let sql = `
    SELECT pae.id, pae.bill_id, pae.event_type, pae.event_data, pae.occurred_at,
           b.number AS bill_number, b.title AS bill_title, b.money_bill_kind
    FROM public_activity_events pae
    JOIN bills b ON b.id = pae.bill_id
  `
  const params: unknown[] = []
  if (filter?.kind) {
    sql += " WHERE b.money_bill_kind = ?"
    params.push(filter.kind)
  }
  sql += ` ORDER BY pae.occurred_at DESC LIMIT ${safeLimit}`

  const rows = await query<EventRow>(sql, params)
  return rows.map((r) => ({
    id: r.id,
    billId: r.bill_id,
    billNumber: r.bill_number,
    billTitle: r.bill_title,
    moneyBillKind: r.money_bill_kind,
    eventType: r.event_type,
    eventData: safeParseJson(r.event_data),
    occurredAt: r.occurred_at,
  }))
}

function safeParseJson(raw: string | object | null): Record<string, unknown> {
  if (!raw) return {}
  if (typeof raw === "object") return raw as Record<string, unknown>
  try {
    return JSON.parse(raw) as Record<string, unknown>
  } catch {
    return {}
  }
}

/**
 * Human-readable label for an event. Used by both the homepage card and RSS feed.
 */
export function describeEvent(evt: PublicActivityEvent): string {
  const dn = displayBillNumber(evt.billNumber, evt.billId)
  switch (evt.eventType) {
    case "bill_added": {
      const kind = (evt.eventData.moneyBillKind as string | undefined) ?? ""
      const kindLabel = kind ? ` (${kind.replace(/_/g, " ")})` : ""
      return `New bill: ${dn}${kindLabel}`
    }
    case "version_added": {
      const label = (evt.eventData.versionLabel as string | undefined) ?? "new version"
      return `${dn}: new version — ${label}`
    }
    case "stage_changed": {
      const to = (evt.eventData.toStage as string | undefined) ?? "?"
      return `${dn}: advanced to ${to.replace(/_/g, " ")}`
    }
    case "summary_generated":
      return `${dn}: plain-language summary published`
    default:
      return `${dn}: ${String(evt.eventType)}`
  }
}

function displayBillNumber(number: string, _id: string): string {
  return number
}
