import { AuthShell } from "@/components/auth/AuthShell"
import { ResetPasswordForm } from "./ResetPasswordForm"

export default async function ResetPasswordPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  return (
    <AuthShell title="Set a new password" subtitle="Choose a strong password — at least 8 characters.">
      <ResetPasswordForm token={token} />
    </AuthShell>
  )
}
