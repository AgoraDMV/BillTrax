import { Suspense } from "react"
import { LoginForm } from "@/components/auth/LoginForm"
import { AuthShell } from "@/components/auth/AuthShell"

export default function LoginPage() {
  return (
    <AuthShell title="Welcome back" subtitle="Log in to your Bill Trax workspace.">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthShell>
  )
}
