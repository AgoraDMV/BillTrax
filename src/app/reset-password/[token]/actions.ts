"use server"

import { redirect } from "next/navigation"
import { ensureDb } from "@/lib/db"
import { consumeResetToken, setUserPassword } from "@/lib/password-reset"

export interface ResetState {
  error?: string
}

export async function resetPasswordAction(
  _prev: ResetState,
  formData: FormData
): Promise<ResetState> {
  const token = (formData.get("token") as string)?.trim()
  const password = formData.get("password") as string
  const confirm = formData.get("confirm") as string

  if (!token) return { error: "Invalid or missing reset token." }
  if (!password || password.length < 8) return { error: "Password must be at least 8 characters." }
  if (password !== confirm) return { error: "Passwords do not match." }

  await ensureDb()

  const userId = await consumeResetToken(token)
  if (!userId) return { error: "This reset link is expired or has already been used." }

  await setUserPassword(userId, password)
  redirect("/login?reset=ok")
}
