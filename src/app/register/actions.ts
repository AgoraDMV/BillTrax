"use server"

import { signIn } from "@/../auth"
import { createUser, getUserByEmail, getUserByUsername } from "@/lib/users"
import { ensureDb } from "@/lib/db"

export interface RegisterState {
  error?: string
}

export async function registerAction(
  _prev: RegisterState,
  formData: FormData
): Promise<RegisterState> {
  const firstName    = (formData.get("firstName")    as string)?.trim()
  const lastName     = (formData.get("lastName")     as string)?.trim() ?? ""
  const email        = (formData.get("email")        as string)?.trim().toLowerCase()
  const password     = formData.get("password") as string
  const username     = (formData.get("username")     as string)?.trim() || null
  const phone        = (formData.get("phone")        as string)?.trim() || null
  const organization = (formData.get("organization") as string)?.trim() || null

  if (!firstName || !email || !password) return { error: "First name, email and password are required." }
  if (password.length < 8) return { error: "Password must be at least 8 characters." }

  await ensureDb()

  const existing = await getUserByEmail(email)
  if (existing) return { error: "An account with this email already exists." }

  if (username) {
    const takenBy = await getUserByUsername(username)
    if (takenBy) return { error: "That username is already taken." }
  }

  const name = lastName ? `${firstName} ${lastName}` : firstName
  await createUser({ name, email, password, username, phone, organization })

  await signIn("credentials", { email, password, redirectTo: "/dashboard" })
  return {}
}
