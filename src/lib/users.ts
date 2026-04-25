import bcrypt from "bcryptjs"
import { db } from "./db"

export interface UserRow {
  id: string
  email: string
  name: string
  password_hash: string
  created_at: number
}

export function getUserByEmail(email: string): UserRow | undefined {
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email) as UserRow | undefined
}

export function createUser(data: { name: string; email: string; password: string }): UserRow {
  const id = crypto.randomUUID()
  const passwordHash = bcrypt.hashSync(data.password, 10)
  const createdAt = Date.now()

  db.prepare(
    "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
  ).run(id, data.email.toLowerCase(), data.name, passwordHash, createdAt)

  return { id, email: data.email.toLowerCase(), name: data.name, password_hash: passwordHash, created_at: createdAt }
}
