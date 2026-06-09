"use client"

import { useActionState } from "react"
import { AuthShell } from "@/components/auth/AuthShell"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { requestResetAction } from "./actions"
import Link from "next/link"

export default function ForgotPasswordPage() {
  const [state, action, pending] = useActionState(requestResetAction, {})

  if (state.sent) {
    return (
      <AuthShell title="Check your email" subtitle="Password reset link sent.">
        <p className="text-sm text-muted-foreground">
          If an account exists for that address, we&apos;ve sent a reset link. It expires in 60 minutes.
        </p>
        <p className="mt-6 text-sm text-muted-foreground">
          <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Back to login
          </Link>
        </p>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Forgot your password?" subtitle="Enter your email and we'll send a reset link.">
      <form action={action} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            placeholder="you@example.gov"
            required
            autoComplete="email"
          />
        </div>
        {state.error && <p className="text-sm text-destructive">{state.error}</p>}
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Sending…" : "Send reset link"}
        </Button>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Back to login
          </Link>
        </p>
      </form>
    </AuthShell>
  )
}
