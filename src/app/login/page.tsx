import { Suspense } from "react"
import { redirect } from "next/navigation"
import { auth } from "@/../auth"
import { LoginForm } from "@/components/auth/LoginForm"
import { AuthShell } from "@/components/auth/AuthShell"

export default async function LoginPage() {
  const session = await auth()
  if (session?.user) redirect("/dashboard")
  return (
    <AuthShell title="Welcome back" subtitle="Log in to your Bill Trax workspace.">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthShell>
  )
}
