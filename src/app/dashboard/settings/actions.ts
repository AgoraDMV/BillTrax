"use server"

import { redirect } from "next/navigation"
import { auth } from "@/../auth"
import { updateUserProfile, getUserByUsername } from "@/lib/users"
import { execute } from "@/lib/db"

export interface SettingsState {
  success?: boolean
  error?: string
}

export async function updateProfileAction(
  _prev: SettingsState,
  formData: FormData
): Promise<SettingsState> {
  const session = await auth()
  if (!session?.user?.id) redirect("/login")

  const userId       = session.user.id
  const name         = (formData.get("name")         as string)?.trim()
  const username     = (formData.get("username")     as string)?.trim() || null
  const phone        = (formData.get("phone")        as string)?.trim() || null
  const organization = (formData.get("organization") as string)?.trim() || null
  const emailNotifs  = formData.get("email_notifications") === "on"

  if (!name) return { error: "Name is required." }

  if (username) {
    const existing = await getUserByUsername(username)
    if (existing && existing.id !== userId) return { error: "That username is already taken." }
  }

  await updateUserProfile(userId, { name, username, phone, organization })
  // Bulk-update email_notifications on all subscriptions for this user
  await execute(
    "UPDATE user_subscriptions SET email_notifications = ? WHERE user_id = ?",
    [emailNotifs ? 1 : 0, userId]
  )

  return { success: true }
}
