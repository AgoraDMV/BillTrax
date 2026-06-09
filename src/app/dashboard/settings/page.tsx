import { redirect } from "next/navigation"
import { auth } from "@/../auth"
import { getUserById } from "@/lib/users"
import { queryOne, ensureDb } from "@/lib/db"
import { AppShell } from "@/components/dashboard/AppShell"
import { SettingsForm } from "./SettingsForm"

export default async function SettingsPage() {
  const session = await auth()
  if (!session?.user?.id) redirect("/login")

  await ensureDb()
  const user = await getUserById(session.user.id)
  if (!user) redirect("/login")

  // Check if user has any subscription with email_notifications on
  type Row = { n: number }
  const row = await queryOne<Row>(
    "SELECT COUNT(*) as n FROM user_subscriptions WHERE user_id = ? AND email_notifications = 1",
    [user.id]
  )
  const emailNotifsEnabled = (row?.n ?? 0) > 0

  return (
    <AppShell userName={user.name}>
      <div className="max-w-2xl">
        <h1 className="text-2xl font-serif font-semibold mb-1">Account settings</h1>
        <p className="text-sm text-muted-foreground mb-8">Manage your profile and notification preferences.</p>
        <SettingsForm user={user} emailNotifsEnabled={emailNotifsEnabled} />
      </div>
    </AppShell>
  )
}
