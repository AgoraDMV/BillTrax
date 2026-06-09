import { query, execute } from "./db"
import { sendVersionAlert } from "./email"

export async function queueVersionAlerts(billId: string, versionId: string): Promise<void> {
  const appUrl = process.env.APP_URL ?? "http://localhost:3002"

  type SubRow = {
    user_id: string
    email: string
    number: string
    title: string
    label: string
  }

  const subscribers = await query<SubRow>(
    `SELECT us.user_id, u.email, b.number, b.title, bv.label
     FROM user_subscriptions us
     JOIN users u ON u.id = us.user_id
     JOIN bills b ON b.id = us.bill_id
     JOIN bill_versions bv ON bv.id = ?
     WHERE us.bill_id = ?
       AND us.email_notifications = 1`,
    [versionId, billId]
  )

  for (const sub of subscribers) {
    const notifId = crypto.randomUUID()
    // INSERT IGNORE prevents duplicate sends for the same (user, version, kind)
    const result = await execute(
      `INSERT IGNORE INTO notification_log (id, user_id, bill_version_id, kind, sent_at)
       VALUES (?, ?, ?, 'version_alert', ?)`,
      [notifId, sub.user_id, versionId, Date.now()]
    )

    // Only send if the row was actually inserted (not a duplicate)
    const affectedRows = (result as { affectedRows?: number }).affectedRows ?? 0
    if (affectedRows > 0) {
      await sendVersionAlert(sub.email, {
        billNumber: sub.number,
        billTitle: sub.title,
        versionLabel: sub.label,
        billUrl: `${appUrl}/bills/${billId}`,
      })
    }
  }
}
