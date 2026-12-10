import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  headers: vi.fn<() => Promise<Headers>>(),
  sendPartnerInquiry: vi.fn(),
}))

vi.mock("next/headers", () => ({
  headers: mocks.headers,
}))

vi.mock("@/server/partners/send-inquiry", () => ({
  sendPartnerInquiry: mocks.sendPartnerInquiry,
}))

import { PARTNER_INQUIRY_SUCCESS_MESSAGE } from "@/lib/partner-inquiry"
import { PARTNER_INQUIRY_RATE_LIMIT, resetPartnerInquiryRateLimitForTest } from "@/server/partners/inquiry-rate-limit"

import { submitPilotInquiry } from "./partner-inquiry"

function makeFormData(overrides: Record<string, string> = {}): FormData {
  const form = new FormData()
  const base: Record<string, string> = {
    track: "sponsor",
    contactName: "Nguyễn Minh Anh",
    organization: "Công ty Cổ phần ABC",
    email: "anh@abc.vn",
    phone: "+84 912 345 678",
    scale: "50m_200m",
    notes: "Chúng tôi muốn trao đổi chương trình tài trợ đối ứng CSR cho học bổng.",
    website: "",
    ...overrides,
  }
  for (const [key, value] of Object.entries(base)) {
    form.set(key, value)
  }
  return form
}

beforeEach(() => {
  resetPartnerInquiryRateLimitForTest()
  mocks.headers.mockReset()
  mocks.headers.mockResolvedValue(new Headers({ "x-vercel-forwarded-for": "203.0.113.50" }))
  mocks.sendPartnerInquiry.mockReset()
  mocks.sendPartnerInquiry.mockResolvedValue({ ok: true, delivery: "log", messageId: "msg-1" })
})

describe("submitPilotInquiry server action", () => {
  it("silently returns polite success on filled honeypot without calling rate limit or email transport", async () => {
    const result = await submitPilotInquiry(null, makeFormData({ website: "https://spam.example" }))

    expect(result.ok).toBe(true)
    expect(result.message).toBe(PARTNER_INQUIRY_SUCCESS_MESSAGE)
    expect(result.submittedAt).toBeTypeOf("number")
    expect(mocks.headers).not.toHaveBeenCalled()
    expect(mocks.sendPartnerInquiry).not.toHaveBeenCalled()
  })

  it("validates payload and dispatches email on valid submission", async () => {
    const result = await submitPilotInquiry(null, makeFormData())

    expect(result.ok).toBe(true)
    expect(result.message).toBe(PARTNER_INQUIRY_SUCCESS_MESSAGE)
    expect(result.fieldErrors).toBeUndefined()
    expect(mocks.sendPartnerInquiry).toHaveBeenCalledTimes(1)
    expect(mocks.sendPartnerInquiry).toHaveBeenCalledWith(
      expect.objectContaining({
        track: "sponsor",
        contactName: "Nguyễn Minh Anh",
        organization: "Công ty Cổ phần ABC",
        email: "anh@abc.vn",
        scale: "50m_200m",
      })
    )
  })

  it("returns per-field Vietnamese errors without sending email when validation fails", async () => {
    const result = await submitPilotInquiry(
      null,
      makeFormData({
        contactName: "A",
        email: "invalid-email",
        scale: "recurring_program",
        notes: "Quá ngắn",
      })
    )

    expect(result.ok).toBe(false)
    expect(result.fieldErrors?.contactName).toBeTruthy()
    expect(result.fieldErrors?.email).toBeTruthy()
    expect(result.fieldErrors?.scale).toBeTruthy()
    expect(result.fieldErrors?.notes).toBeTruthy()
    expect(mocks.sendPartnerInquiry).not.toHaveBeenCalled()
  })

  it("enforces IP rate limit after 5 submissions and returns calm Vietnamese guidance", async () => {
    for (let i = 0; i < PARTNER_INQUIRY_RATE_LIMIT; i++) {
      const ok = await submitPilotInquiry(null, makeFormData())
      expect(ok.ok).toBe(true)
    }

    const blocked = await submitPilotInquiry(null, makeFormData())
    expect(blocked.ok).toBe(false)
    expect(blocked.message).toContain("hi@give.vn")
    expect(mocks.sendPartnerInquiry).toHaveBeenCalledTimes(PARTNER_INQUIRY_RATE_LIMIT)
  })

  it("returns a calm Vietnamese fallback message when email delivery fails or throws", async () => {
    mocks.sendPartnerInquiry.mockResolvedValueOnce({ ok: false, code: "send_failed" })
    const failed = await submitPilotInquiry(null, makeFormData())
    expect(failed.ok).toBe(false)
    expect(failed.message).toContain("hi@give.vn")
    expect(failed.message).not.toContain("SMTP")

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      mocks.sendPartnerInquiry.mockRejectedValueOnce(new Error("SMTP secret failure"))
      const thrown = await submitPilotInquiry(null, makeFormData())
      expect(thrown.ok).toBe(false)
      expect(thrown.message).toContain("hi@give.vn")
      expect(thrown.message).not.toContain("SMTP")
    } finally {
      errorSpy.mockRestore()
    }
  })
})
