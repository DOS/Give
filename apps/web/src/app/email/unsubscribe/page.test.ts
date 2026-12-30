// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

import UnsubscribePage, { metadata } from "./page"

const VALID_TOKEN = "11111111-2222-4333-8444-555555555555"

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/

const FORBIDDEN_JARGON_REGEX =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|NEXT_PUBLIC_GA_MEASUREMENT_ID|anonymize_ip|allow_ad_personalization_signals|NAPAS|DOSafe|HttpOnly|WebP)\b|DOS\s*Claw|bộ hướng dẫn cục bộ tất định|DOS\.Me OAuth 2\.1|OAuth 2\.1|query string/i

async function renderUnsubscribe(params: Record<string, string | string[] | undefined>) {
  const element = await UnsubscribePage({ searchParams: Promise.resolve(params) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

describe("UnsubscribePage (/email/unsubscribe, DOS/Give#254, #1095)", () => {
  it("exports noindex/nofollow and no-referrer metadata", () => {
    expect(metadata.title).toBe("Hủy nhận email thông báo")
    expect(metadata.robots).toEqual({ index: false, follow: false })
    expect(metadata.referrer).toBe("no-referrer")
  })

  it("renders a scannable 'Sẽ dừng / Vẫn gửi (giao dịch quan trọng)' summary, POST confirmation form, and /quan-ly/thong-bao link when given a valid token", async () => {
    const { html, doc } = await renderUnsubscribe({ t: VALID_TOKEN })
    const text = doc.body.textContent ?? ""

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Hủy nhận email thông báo?")

    const summary = doc.querySelector('[data-unsubscribe-summary="true"]')
    expect(summary).not.toBeNull()
    expect(summary?.textContent).toContain("Sẽ dừng")
    expect(summary?.textContent).toContain("Email tổng kết khi chiến dịch kết thúc")
    expect(summary?.textContent).toContain("Vẫn gửi (giao dịch quan trọng)")
    expect(summary?.textContent).toContain("Biên nhận ủng hộ")
    expect(summary?.textContent).toContain("Yêu cầu thanh toán")
    expect(summary?.textContent).toContain("Quyết định kiểm duyệt")

    const form = doc.querySelector('form[method="post"][action="/api/email/unsubscribe"]')
    expect(form).not.toBeNull()
    const hiddenInput = form?.querySelector('input[type="hidden"][name="t"]')
    expect(hiddenInput?.getAttribute("value")).toBe(VALID_TOKEN)

    const noticeLinks = doc.querySelectorAll('a[href="/quan-ly/thong-bao"]')
    expect(noticeLinks).toHaveLength(1)

    expect(html).not.toMatch(RAW_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
    expect(doc.querySelector(".card .card")).toBeNull()
    expect(doc.querySelectorAll(".btn-primary").length).toBeLessThanOrEqual(1)
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("renders the scannable summary and /quan-ly/thong-bao link on result=done", async () => {
    const { html, doc } = await renderUnsubscribe({ result: "done" })
    const text = doc.body.textContent ?? ""

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Đã hủy nhận email thông báo")
    const summary = doc.querySelector('[data-unsubscribe-summary="true"]')
    expect(summary).not.toBeNull()
    expect(summary?.textContent).toContain("Đã dừng gửi")
    expect(summary?.textContent).toContain("Vẫn gửi (giao dịch quan trọng)")
    expect(doc.querySelector('a[href="/quan-ly/thong-bao"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich"]')).not.toBeNull()
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
    expect(text).not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("renders retry POST form, support email fallback, and /quan-ly/thong-bao link on result=error with valid token", async () => {
    const { html, doc } = await renderUnsubscribe({ t: VALID_TOKEN, result: "error" })

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Chưa hủy được")
    const form = doc.querySelector('form[method="post"][action="/api/email/unsubscribe"]')
    expect(form).not.toBeNull()
    expect(form?.querySelector('input[name="t"]')?.getAttribute("value")).toBe(VALID_TOKEN)
    expect(doc.querySelector(`a[href="${GIVE_CONTACT_HREF}"]`)?.textContent?.trim()).toBe(GIVE_CONTACT_EMAIL)
    expect(doc.querySelector('a[href="/quan-ly/thong-bao"]')).not.toBeNull()
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
  })

  it("renders invalid link guidance with support email fallback and /quan-ly/thong-bao link when token is missing or invalid", async () => {
    const { html, doc } = await renderUnsubscribe({ t: "not-a-uuid" })

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Đường dẫn hủy đăng ký không hợp lệ")
    expect(doc.querySelector(`a[href="${GIVE_CONTACT_HREF}"]`)?.textContent?.trim()).toBe(GIVE_CONTACT_EMAIL)
    expect(doc.querySelector('a[href="/quan-ly/thong-bao"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich"]')).not.toBeNull()
    expect(doc.querySelector("form")).toBeNull()
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
  })

  it("renders tailored campaign-alert confirmation and done screens for zero-login campaign alert tokens (DOS/Give#1178)", async () => {
    const campaignToken = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef0123456789_"
    const { html, doc } = await renderUnsubscribe({ t: campaignToken })

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Hủy nhận email thông báo chiến dịch?")
    const form = doc.querySelector('form[method="post"][action="/api/email/unsubscribe"]')
    expect(form?.querySelector('input[type="hidden"][name="t"]')?.getAttribute("value")).toBe(campaignToken)
    expect(html).not.toMatch(RAW_PALETTE_REGEX)

    const doneRes = await renderUnsubscribe({ result: "done", scope: "campaign" })
    expect(doneRes.doc.querySelector("h1")?.textContent?.trim()).toBe("Đã hủy nhận email thông báo chiến dịch")
    expect(doneRes.doc.body.textContent).toContain("mở gây quỹ")
  })
})
