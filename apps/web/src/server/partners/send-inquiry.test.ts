import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import type { PartnerInquiryInput } from "@/lib/partner-inquiry"
import type { EmailTransport, OutgoingEmail } from "@/server/email/transport"

import {
  buildPartnerInquiryEmail,
  buildPartnerInquirySubject,
  escapeHtml,
  resolvePartnerContactEmail,
  sendPartnerInquiry,
} from "./send-inquiry"

const SPONSOR_INQUIRY: PartnerInquiryInput = {
  track: "sponsor",
  contactName: "Nguyễn Minh Anh",
  organization: "Công ty <ABC> & Co",
  email: "anh@abc.vn",
  phone: "+84 912 345 678",
  scale: "200m_500m",
  notes: "Muốn tài trợ <script>alert(1)</script>\nDòng thứ hai.",
  website: "",
}

const ORGANIZER_INQUIRY: PartnerInquiryInput = {
  track: "organizer",
  contactName: "Trần Quốc Bảo",
  organization: "Quỹ Nhịp Cầu",
  email: "bao@nhipcau.vn",
  phone: "",
  scale: "recurring_program",
  notes: "Gây quỹ thường niên cho học sinh vùng cao.",
  website: "",
}

describe("resolvePartnerContactEmail", () => {
  it("uses GIVE_CONTACT_EMAIL when valid and falls back to hi@give.vn otherwise", () => {
    expect(resolvePartnerContactEmail({ GIVE_CONTACT_EMAIL: "partners@give.vn" })).toBe("partners@give.vn")
    expect(resolvePartnerContactEmail({ GIVE_CONTACT_EMAIL: "  pilot@give.vn  " })).toBe("pilot@give.vn")
    expect(resolvePartnerContactEmail({})).toBe("hi@give.vn")
    expect(resolvePartnerContactEmail({ GIVE_CONTACT_EMAIL: "bad-email" })).toBe("hi@give.vn")
    expect(resolvePartnerContactEmail({ GIVE_CONTACT_EMAIL: "ok@give.vn\r\nBcc:evil@x.com" })).toBe("hi@give.vn")
  })
})

describe("buildPartnerInquiryEmail", () => {
  it("formats Vietnamese subjects per track and sanitizes header injection attempts", () => {
    expect(buildPartnerInquirySubject(SPONSOR_INQUIRY)).toBe(
      "[Give.vn] Đăng ký thí điểm Tài trợ đối ứng CSR — Công ty <ABC> & Co"
    )
    expect(buildPartnerInquirySubject(ORGANIZER_INQUIRY)).toBe("[Give.vn] Đăng ký thí điểm Nhà tổ chức — Quỹ Nhịp Cầu")
    expect(
      buildPartnerInquirySubject({
        track: "sponsor",
        organization: "Acme\r\nBcc: victim@example.com",
      })
    ).toBe("[Give.vn] Đăng ký thí điểm Tài trợ đối ứng CSR — Acme Bcc: victim@example.com")
  })

  it("escapes all user-supplied HTML fields and sets safe replyTo", () => {
    expect(escapeHtml(`<img src="x" onerror='y'>&`)).toBe("&lt;img src=&quot;x&quot; onerror=&#39;y&#39;&gt;&amp;")

    const email = buildPartnerInquiryEmail(SPONSOR_INQUIRY, {
      from: "Give <no-reply@give.vn>",
      to: "hi@give.vn",
      now: new Date("2026-12-10T10:00:00Z"),
    })

    expect(email.to).toBe("hi@give.vn")
    expect(email.replyTo).toBe("anh@abc.vn")
    expect(email.headers["X-Give-Inquiry-Track"]).toBe("sponsor")
    expect(email.html).toContain("Công ty &lt;ABC&gt; &amp; Co")
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;<br>Dòng thứ hai.")
    expect(email.html).not.toContain("<script>")
    expect(email.text).toContain("Nguyễn Minh Anh")
    expect(email.text).toContain("200 – 500 triệu ₫")
  })
})

describe("sendPartnerInquiry", () => {
  it("dispatches through injected transport and returns ok with messageId", async () => {
    const sent: OutgoingEmail[] = []
    const transport: EmailTransport = {
      async send(email) {
        sent.push(email)
        return { ok: true, messageId: "msg-123" }
      },
    }

    const result = await sendPartnerInquiry(ORGANIZER_INQUIRY, {
      env: { GIVE_CONTACT_EMAIL: "pilot@give.vn" },
      transport,
    })

    expect(result).toEqual({ ok: true, delivery: "log", messageId: "msg-123" })
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toBe("pilot@give.vn")
    expect(sent[0].replyTo).toBe("bao@nhipcau.vn")
    expect(sent[0].text).toContain("Không cung cấp")
  })

  it("uses log transport cleanly outside Production via emailSettingsFromEnv even with prod Supabase URL set", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {})
    try {
      const result = await sendPartnerInquiry(SPONSOR_INQUIRY, {
        env: {
          VERCEL_ENV: "preview",
          EMAIL_DELIVERY: "log",
          NEXT_PUBLIC_SUPABASE_URL: "https://gulptwduchsjcsbndmua.supabase.co",
        },
      })
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.delivery).toBe("log")
      }
    } finally {
      infoSpy.mockRestore()
    }
  })

  it("returns structured not_configured in Production when SMTP credentials are missing without leaking secrets", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const result = await sendPartnerInquiry(SPONSOR_INQUIRY, {
        env: { VERCEL_ENV: "production" },
      })
      expect(result).toEqual({ ok: false, code: "not_configured" })
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("catches transport failures and thrown errors without leaking raw SMTP traces", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const rejectedTransport: EmailTransport = {
        async send() {
          return { ok: false, permanent: false, error: "SMTP 535 secret-pass-leak" }
        },
      }
      const rejected = await sendPartnerInquiry(SPONSOR_INQUIRY, { transport: rejectedTransport })
      expect(rejected).toEqual({ ok: false, code: "send_failed" })

      const throwingTransport: EmailTransport = {
        async send() {
          throw new Error("ECONNREFUSED secret-host:587")
        },
      }
      const thrown = await sendPartnerInquiry(SPONSOR_INQUIRY, { transport: throwingTransport })
      expect(thrown).toEqual({ ok: false, code: "send_failed" })
    } finally {
      errorSpy.mockRestore()
    }
  })
})
