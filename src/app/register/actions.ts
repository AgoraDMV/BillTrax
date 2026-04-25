"use server"

import { signIn } from "@/../auth"
import { createUser, getUserByEmail } from "@/lib/users"

export interface RegisterState {
  error?: string
}

export async function registerAction(
  _prev: RegisterState,
  formData: FormData
): Promise<RegisterState> {
  const firstName = (formData.get("firstName") as string)?.trim()
  const lastName  = (formData.get("lastName")  as string)?.trim() ?? ""
  const email     = (formData.get("email")     as string)?.trim().toLowerCase()
  const password  = formData.get("password") as string

  if (!firstName || !email || !password) return { error: "First name, email and password are required." }
  if (password.length < 8) return { error: "Password must be at least 8 characters." }

  const existing = getUserByEmail(email)
  if (existing) return { error: "An account with this email already exists." }

  const name = lastName ? `${firstName} ${lastName}` : firstName
  createUser({ name, email, password })

  await signIn("credentials", { email, password, redirectTo: "/dashboard" })
  return {}
}
