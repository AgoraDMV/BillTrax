import bcrypt from "bcryptjs"
import { queryOne, execute } from "./db"

export interface UserRow {
  id: string
  email: string
  name: string
  password_hash: string
  username: string | null
  phone: string | null
  organization: string | null
  email_verified: number
  last_login: number | null
  created_at: number
}

export async function getUserByEmail(email: string): Promise<UserRow | null> {
  return queryOne<UserRow>("SELECT * FROM users WHERE email = ?", [email])
}

export async function getUserById(id: string): Promise<UserRow | null> {
  return queryOne<UserRow>("SELECT * FROM users WHERE id = ?", [id])
}

export async function getUserByUsername(username: string): Promise<UserRow | null> {
  return queryOne<UserRow>("SELECT * FROM users WHERE LOWER(username) = LOWER(?)", [username])
}

export async function createUser(data: {
  name: string
  email: string
  password: string
  username?: string | null
  phone?: string | null
  organization?: string | null
}): Promise<UserRow> {
  const id = crypto.randomUUID()
  const passwordHash = await bcrypt.hash(data.password, 10)
  const createdAt = Date.now()

  await execute(
    `INSERT INTO users (id, email, name, password_hash, username, phone, organization, email_verified, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    [
      id,
      data.email.toLowerCase(),
      data.name,
      passwordHash,
      data.username ?? null,
      data.phone ?? null,
      data.organization ?? null,
      createdAt,
    ]
  )

  return {
    id,
    email: data.email.toLowerCase(),
    name: data.name,
    password_hash: passwordHash,
    username: data.username ?? null,
    phone: data.phone ?? null,
    organization: data.organization ?? null,
    email_verified: 0,
    last_login: null,
    created_at: createdAt,
  }
}

export async function updateUserProfile(
  userId: string,
  patch: Partial<Pick<UserRow, "name" | "username" | "phone" | "organization">>
): Promise<void> {
  const sets: string[] = []
  const vals: unknown[] = []

  if (patch.name !== undefined) { sets.push("name = ?"); vals.push(patch.name) }
  if (patch.username !== undefined) { sets.push("username = ?"); vals.push(patch.username || null) }
  if (patch.phone !== undefined) { sets.push("phone = ?"); vals.push(patch.phone || null) }
  if (patch.organization !== undefined) { sets.push("organization = ?"); vals.push(patch.organization || null) }

  if (sets.length === 0) return
  vals.push(userId)
  await execute(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, vals)
}

export async function touchLastLogin(userId: string): Promise<void> {
  await execute("UPDATE users SET last_login = ? WHERE id = ?", [Date.now(), userId])
}
