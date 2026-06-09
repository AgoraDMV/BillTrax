import { query, queryOne, execute } from "./db"

export interface NoteRow {
  id: string
  user_id: string
  bill_id: string | null
  title: string
  body: string
  created_at: number
}

export interface NoteInput {
  userId: string
  billId?: string
  title: string
  body?: string
}

function rowToNote(row: NoteRow) {
  return {
    id: row.id,
    billId: row.bill_id ?? undefined,
    title: row.title,
    excerpt: row.body.slice(0, 160).trimEnd(),
    date: new Date(row.created_at).toISOString().slice(0, 10),
    body: row.body,
  }
}

export async function getNotesForUser(userId: string) {
  const rows = await query<NoteRow>(
    "SELECT * FROM notes WHERE user_id = ? ORDER BY created_at DESC",
    [userId]
  )
  return rows.map(rowToNote)
}

export async function getNoteById(id: string, userId: string) {
  const row = await queryOne<NoteRow>(
    "SELECT * FROM notes WHERE id = ? AND user_id = ?",
    [id, userId]
  )
  return row ? rowToNote(row) : null
}

export async function createNote(input: NoteInput) {
  const id = crypto.randomUUID()
  await execute(
    "INSERT INTO notes (id, user_id, bill_id, title, body, created_at) VALUES (?,?,?,?,?,?)",
    [id, input.userId, input.billId ?? null, input.title, input.body ?? "", Date.now()]
  )
  return id
}

export async function deleteNote(id: string, userId: string) {
  const result = await execute(
    "DELETE FROM notes WHERE id = ? AND user_id = ?",
    [id, userId]
  )
  return result.affectedRows > 0
}
