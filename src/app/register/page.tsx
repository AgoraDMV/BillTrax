import { RegisterForm } from "@/components/auth/RegisterForm"
import { AuthShell } from "@/components/auth/AuthShell"

export default function RegisterPage() {
  return (
    <AuthShell title="Create your account" subtitle="Free for individuals. Always.">
      <RegisterForm />
    </AuthShell>
  )
}
