import nodemailer from "nodemailer"
import type { Transporter } from "nodemailer"

interface MailPayload {
  to: string
  subject: string
  html: string
  text?: string
}

interface SendResult {
  ok: boolean
  messageId?: string
  transport?: string
  error?: string
}

function getTransport(): Transporter {
  const host = process.env.SMTP_HOST
  if (!host) {
    // Log-only stub — prints email to stdout, no real send
    return nodemailer.createTransport({
      streamTransport: true,
      newline: "unix",
    })
  }

  return nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  })
}

export async function sendMail(payload: MailPayload): Promise<SendResult> {
  const from = process.env.SMTP_FROM ?? "BillTrax <no-reply@example.com>"
  const logOnly = !process.env.SMTP_HOST

  try {
    const info = await getTransport().sendMail({
      from,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
    })

    if (logOnly) {
      console.log(`[email:log] to=${payload.to} subject="${payload.subject}"`)
      return { ok: true, transport: "log" }
    }
    return { ok: true, messageId: info.messageId }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    console.error(`[email:error] to=${payload.to} subject="${payload.subject}" error=${error}`)
    return { ok: false, error }
  }
}

export async function sendPasswordReset(to: string, resetUrl: string): Promise<SendResult> {
  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#111;">
  <h2 style="font-size:20px;margin-bottom:8px;">Reset your BillTrax password</h2>
  <p style="color:#555;margin-bottom:24px;">Click the button below to set a new password. This link expires in 60 minutes.</p>
  <a href="${resetUrl}" style="display:inline-block;background:#0f172a;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-size:14px;">Reset password</a>
  <p style="color:#999;font-size:12px;margin-top:32px;">If you didn't request this, you can safely ignore this email.</p>
  <p style="color:#999;font-size:11px;">Can't click the button? Copy this link:<br>${resetUrl}</p>
</body>
</html>`.trim()

  const text = `Reset your BillTrax password\n\nClick this link to set a new password (expires in 60 minutes):\n${resetUrl}\n\nIf you didn't request this, ignore this email.`

  return sendMail({ to, subject: "Reset your BillTrax password", html, text })
}

interface VersionAlertPayload {
  billNumber: string
  billTitle: string
  versionLabel: string
  billUrl: string
}

export async function sendVersionAlert(to: string, payload: VersionAlertPayload): Promise<SendResult> {
  const { billNumber, billTitle, versionLabel, billUrl } = payload
  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#111;">
  <h2 style="font-size:20px;margin-bottom:4px;">New version of ${billNumber}</h2>
  <p style="color:#555;margin-bottom:4px;font-size:14px;">${billTitle}</p>
  <p style="color:#0f172a;font-weight:600;margin-bottom:24px;">${versionLabel}</p>
  <a href="${billUrl}" style="display:inline-block;background:#0f172a;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-size:14px;">View bill</a>
  <p style="color:#999;font-size:11px;margin-top:32px;">You're receiving this because you subscribed to ${billNumber} on BillTrax.<br>Manage subscriptions from your dashboard settings.</p>
</body>
</html>`.trim()

  const text = `New version of ${billNumber}: ${versionLabel}\n\n${billTitle}\n\nView bill: ${billUrl}\n\nYou're receiving this because you subscribed to ${billNumber} on BillTrax.`

  return sendMail({
    to,
    subject: `New version of ${billNumber}: ${versionLabel}`,
    html,
    text,
  })
}
