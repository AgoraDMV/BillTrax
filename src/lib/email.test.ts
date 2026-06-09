import { describe, it, expect, vi, beforeEach } from "vitest"

// Mock nodemailer before importing email module
vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn(() => ({
      sendMail: vi.fn().mockResolvedValue({ messageId: "test-id", message: "" }),
    })),
  },
}))

import nodemailer from "nodemailer"
import { sendMail, sendPasswordReset, sendVersionAlert } from "./email"

beforeEach(() => {
  vi.clearAllMocks()
})

describe("sendPasswordReset", () => {
  it("calls sendMail with correct subject and url", async () => {
    const mockSend = vi.fn().mockResolvedValue({ messageId: "abc", message: "" })
    vi.mocked(nodemailer.createTransport).mockReturnValue({ sendMail: mockSend } as unknown as ReturnType<typeof nodemailer.createTransport>)

    const result = await sendPasswordReset("user@example.com", "https://app.example.com/reset-password/token123")

    expect(mockSend).toHaveBeenCalledOnce()
    const call = mockSend.mock.calls[0][0]
    expect(call.to).toBe("user@example.com")
    expect(call.subject).toBe("Reset your BillTrax password")
    expect(call.html).toContain("token123")
    expect(call.text).toContain("token123")
    expect(result.ok).toBe(true)
  })
})

describe("sendVersionAlert", () => {
  it("calls sendMail with correct subject and bill info", async () => {
    const mockSend = vi.fn().mockResolvedValue({ messageId: "def", message: "" })
    vi.mocked(nodemailer.createTransport).mockReturnValue({ sendMail: mockSend } as unknown as ReturnType<typeof nodemailer.createTransport>)

    const result = await sendVersionAlert("user@example.com", {
      billNumber: "HR 4366",
      billTitle: "Defense Appropriations Act",
      versionLabel: "Engrossed",
      billUrl: "https://app.example.com/bills/abc123",
    })

    expect(mockSend).toHaveBeenCalledOnce()
    const call = mockSend.mock.calls[0][0]
    expect(call.to).toBe("user@example.com")
    expect(call.subject).toContain("HR 4366")
    expect(call.subject).toContain("Engrossed")
    expect(call.html).toContain("abc123")
    expect(result.ok).toBe(true)
  })
})

describe("sendMail error handling", () => {
  it("returns ok:false without throwing when transport errors", async () => {
    const mockSend = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"))
    vi.mocked(nodemailer.createTransport).mockReturnValue({ sendMail: mockSend } as unknown as ReturnType<typeof nodemailer.createTransport>)

    const result = await sendMail({ to: "x@example.com", subject: "test", html: "<p>hi</p>" })
    expect(result.ok).toBe(false)
    expect(result.error).toContain("ECONNREFUSED")
  })
})
