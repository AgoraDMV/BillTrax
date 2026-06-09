"use server"

import { ensureDb } from "@/lib/db"
import { getUserByEmail } from "@/lib/users"
import { createResetToken } from "@/lib/password-reset"
import { sendPasswordReset } from "@/lib/email"

export interface ForgotState {
  sent?: boolean
  error?: string
}

export async function requestResetAction(
  _prev: ForgotState,
  formData: FormData
): Promise<ForgotState> {
  const email = (formData.get("email") as string)?.trim().toLowerCase()
  if (!email) return { error: "Email is required." }

  await ensureDb()

  const user = await getUserByEmail(email)
  if (user) {
    // Only send if user exists; silently succeed on miss (prevent email enumeration)
    const token = await createResetToken(user.id)
    const appUrl = process.env.APP_URL ?? "http://localhost:3002"
    await sendPasswordReset(email, `${appUrl}/reset-password/${token}`)
  }

  return { sent: true }
}
