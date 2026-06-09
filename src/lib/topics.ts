import { query, execute } from "./db"

export interface TopicRow {
  id: string
  user_id: string
  bill_id: string
  name: string
  matches: number
  created_at: number
}

export async function getTopicsForBill(billId: string, userId: string) {
  const rows = await query<TopicRow>(
    "SELECT * FROM bill_topics WHERE bill_id = ? AND user_id = ? ORDER BY created_at ASC",
    [billId, userId]
  )
  return rows.map((r) => ({ id: r.id, name: r.name, matches: r.matches }))
}

export async function upsertTopic(input: {
  userId: string
  billId: string
  name: string
  matches: number
}) {
  const id = crypto.randomUUID()
  await execute(
    `INSERT INTO bill_topics (id, user_id, bill_id, name, matches, created_at)
     VALUES (?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE matches = VALUES(matches)`,
    [id, input.userId, input.billId, input.name, input.matches, Date.now()]
  )
  const rows = await query<TopicRow>(
    "SELECT * FROM bill_topics WHERE user_id = ? AND bill_id = ? AND name = ?",
    [input.userId, input.billId, input.name]
  )
  const row = rows[0]
  return row ? { id: row.id, name: row.name, matches: row.matches } : null
}

export async function deleteTopic(id: string, userId: string) {
  const result = await execute(
    "DELETE FROM bill_topics WHERE id = ? AND user_id = ?",
    [id, userId]
  )
  return result.affectedRows > 0
}
