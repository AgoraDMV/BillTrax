import { randomBytes, createHash } from "crypto"
import bcrypt from "bcryptjs"
import { queryOne, execute } from "./db"

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex")
}

export async function createResetToken(userId: string): Promise<string> {
  const token = randomBytes(32).toString("hex")
  const tokenHash = sha256(token)
  const id = crypto.randomUUID()
  const expiresAt = Date.now() + 60 * 60 * 1000 // 60 min

  // Invalidate any prior unused tokens for this user
  await execute("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL", [userId])

  await execute(
    "INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
    [id, userId, tokenHash, expiresAt, Date.now()]
  )

  return token
}

export async function consumeResetToken(plaintext: string): Promise<string | null> {
  const tokenHash = sha256(plaintext)

  type Row = { id: string; user_id: string; expires_at: number; used_at: number | null }
  const row = await queryOne<Row>(
    "SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?",
    [tokenHash]
  )

  if (!row) return null
  if (row.used_at) return null
  if (Date.now() > row.expires_at) return null

  await execute("UPDATE password_resets SET used_at = ? WHERE id = ?", [Date.now(), row.id])
  return row.user_id
}

export async function setUserPassword(userId: string, newPassword: string): Promise<void> {
  const hash = await bcrypt.hash(newPassword, 10)
  await execute("UPDATE users SET password_hash = ? WHERE id = ?", [hash, userId])
}
