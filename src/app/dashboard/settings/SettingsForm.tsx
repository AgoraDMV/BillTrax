"use client"

import { useActionState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { updateProfileAction } from "./actions"
import type { UserRow } from "@/lib/users"

export function SettingsForm({
  user,
  emailNotifsEnabled,
}: {
  user: UserRow
  emailNotifsEnabled: boolean
}) {
  const [state, action, pending] = useActionState(updateProfileAction, {})

  return (
    <form action={action} className="space-y-5 max-w-lg">
      <div className="space-y-1.5">
        <Label htmlFor="name">Full name</Label>
        <Input id="name" name="name" defaultValue={user.name} required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="username">Username <span className="text-muted-foreground text-xs">(optional)</span></Label>
        <Input id="username" name="username" defaultValue={user.username ?? ""} placeholder="e.g. matt_policy" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" value={user.email} readOnly className="opacity-60 cursor-not-allowed" />
        <p className="text-xs text-muted-foreground">Email address cannot be changed. Use <Link href="/forgot-password" className="underline">forgot password</Link> to reset your password.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="phone">Phone <span className="text-muted-foreground text-xs">(optional)</span></Label>
        <Input id="phone" name="phone" type="tel" defaultValue={user.phone ?? ""} placeholder="+1 202-555-0100" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="organization">Organization <span className="text-muted-foreground text-xs">(optional)</span></Label>
        <Input id="organization" name="organization" defaultValue={user.organization ?? ""} placeholder="MoCoMakers, USCM, …" />
      </div>

      <div className="flex items-center gap-3 rounded-md border border-border px-4 py-3">
        <input
          id="email_notifications"
          name="email_notifications"
          type="checkbox"
          defaultChecked={emailNotifsEnabled}
          className="h-4 w-4 rounded border-border accent-primary"
        />
        <div>
          <Label htmlFor="email_notifications" className="font-medium cursor-pointer">Email me when subscribed bills get a new version</Label>
          <p className="text-xs text-muted-foreground">Applies to all your subscriptions. Requires SMTP to be configured.</p>
        </div>
      </div>

      {state.error && <p className="text-sm text-destructive">{state.error}</p>}
      {state.success && <p className="text-sm text-green-600 dark:text-green-400">Settings saved.</p>}

      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  )
}
