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

  it("renders the Give.vn 560px forest-emerald branded table shell with preheader, track eyebrow, dark-mode CSS, Outlook-safe mailto CTA, and zero remote assets or background shorthands (DOS/Give#1334)", () => {
    const sponsorEmail = buildPartnerInquiryEmail(SPONSOR_INQUIRY, {
      from: "Give <no-reply@give.vn>",
      to: "hi@give.vn",
      now: new Date("2026-12-10T10:00:00Z"),
      idempotencyKey: "partner-inquiry:fixed-key",
    })

    expect(sponsorEmail.idempotencyKey).toBe("partner-inquiry:fixed-key")
    expect(sponsorEmail.html).toContain('<meta name="color-scheme" content="light dark">')
    expect(sponsorEmail.html).toContain('<meta name="supported-color-schemes" content="light dark">')
    expect(sponsorEmail.html).toContain("@media (prefers-color-scheme: dark)")
    expect(sponsorEmail.html).toContain("max-width:560px")
    expect(sponsorEmail.html).toContain('role="presentation"')
    expect(sponsorEmail.html).toContain("<!--[if mso]>")
    expect(sponsorEmail.html).toContain(">Give.vn</span>")
    expect(sponsorEmail.html).toContain('class="email-eyebrow"')
    expect(sponsorEmail.html).toContain(">Tài trợ đối ứng CSR</span>")
    expect(sponsorEmail.html).toContain("mso-hide:all")
    expect(sponsorEmail.html).toContain("&zwnj;&nbsp;")
    expect(sponsorEmail.html).toContain("background-color:#f7f8fa")
    expect(sponsorEmail.html).toContain("background-color:#ffffff")
    expect(sponsorEmail.html).toContain("background-color:#ecfdf5")
    expect(sponsorEmail.html).toContain(
      "background-color:#047857;border-top:13px solid #047857;border-bottom:13px solid #047857;border-left:22px solid #047857;border-right:22px solid #047857;border-radius:6px"
    )
    expect(sponsorEmail.html).toContain('href="mailto:anh@abc.vn?subject=Re%3A%20')
    expect(sponsorEmail.html).toContain(">Phản hồi Nguyễn Minh Anh</a>")
    expect(sponsorEmail.html).not.toMatch(/\bbackground\s*:/i)
    expect(sponsorEmail.html).not.toMatch(/<img|<link|<script|url\(/i)

    const organizerEmail = buildPartnerInquiryEmail(ORGANIZER_INQUIRY, {
      from: "Give <no-reply@give.vn>",
      to: "hi@give.vn",
      now: new Date("2026-12-10T10:00:00Z"),
    })
    expect(organizerEmail.headers["X-Give-Inquiry-Track"]).toBe("organizer")
    expect(organizerEmail.html).toContain(">Nhà tổ chức</span>")
    expect(organizerEmail.html).toContain('href="mailto:bao@nhipcau.vn?subject=Re%3A%20')
    expect(organizerEmail.html).toContain(">Phản hồi Trần Quốc Bảo</a>")
    expect(organizerEmail.html).not.toMatch(/\bbackground\s*:/i)
    expect(organizerEmail.html).not.toMatch(/<img|<link|<script|url\(/i)
  })

  it("omits replyTo and mailto CTA when email is invalid or carries mailto query-injection characters", () => {
    const invalidEmail = buildPartnerInquiryEmail(
      { ...SPONSOR_INQUIRY, email: "not-an-email" },
      { from: "Give <no-reply@give.vn>", to: "hi@give.vn", now: new Date("2026-12-10T10:00:00Z") }
    )
    expect(invalidEmail.replyTo).toBeUndefined()
    expect(invalidEmail.html).not.toContain("mailto:")
    expect(invalidEmail.html).not.toContain('class="email-primary-btn"')

    const apostropheEmail = buildPartnerInquiryEmail(
      { ...SPONSOR_INQUIRY, email: "o'brien@example.com" },
      { from: "Give <no-reply@give.vn>", to: "hi@give.vn", now: new Date("2026-12-10T10:00:00Z") }
    )
    expect(apostropheEmail.replyTo).toBe("o'brien@example.com")
    expect(apostropheEmail.html).toContain('href="mailto:o%27brien@example.com?subject=Re%3A%20')

    const queryInjectionEmail = buildPartnerInquiryEmail(
      { ...SPONSOR_INQUIRY, email: "anh@abc.vn?bcc=evil.com" },
      { from: "Give <no-reply@give.vn>", to: "hi@give.vn", now: new Date("2026-12-10T10:00:00Z") }
    )
    expect(queryInjectionEmail.replyTo).toBeUndefined()
    expect(queryInjectionEmail.html).not.toContain("mailto:")
    expect(queryInjectionEmail.html).not.toContain('class="email-primary-btn"')
    expect(queryInjectionEmail.html).toContain('class="email-subheading"')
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
