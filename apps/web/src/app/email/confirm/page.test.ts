// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

import ConfirmCampaignEmailErrorPage from "./error"
import ConfirmCampaignEmailLoading from "./loading"
import ConfirmCampaignEmailPage, { dynamic, metadata } from "./page"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const VALID_TOKEN = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef0123456789_"
const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

async function renderConfirm(params: Record<string, string | string[] | undefined>) {
  const element = await ConfirmCampaignEmailPage({ searchParams: Promise.resolve(params) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("ConfirmCampaignEmailPage (/email/confirm, DOS/Give#1178)", () => {
  it("exports force-dynamic, noindex/nofollow, and no-referrer metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(metadata.robots).toEqual({ index: false, follow: false })
    expect(metadata.referrer).toBe("no-referrer")
  })

  it("renders a scanner-safe POST confirmation form (no GET mutation) for a valid token", async () => {
    const { html, doc } = await renderConfirm({ token: VALID_TOKEN, slug: "xay-truong-ban-may" })

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Xác nhận nhận email thông báo chiến dịch")
    const form = doc.querySelector('form[method="post"][action="/api/email/confirm"]')
    expect(form).not.toBeNull()
    expect(form?.querySelector('input[type="hidden"][name="token"]')?.getAttribute("value")).toBe(VALID_TOKEN)
    expect(form?.querySelector('input[type="hidden"][name="slug"]')?.getAttribute("value")).toBe("xay-truong-ban-may")
    expect(doc.querySelector('a[href="/chien-dich/xay-truong-ban-may"]')).not.toBeNull()
    const summaryText = (doc.querySelector('[data-confirm-summary="true"]')?.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim()
    expect(summaryText).toContain("Hủy nhận email bất cứ lúc nào qua liên kết hủy đăng ký trong mỗi thư.")
    expect(html).not.toMatch(/1\s+cú\s+nhấp\s+chuột/i)
    expect(html).not.toMatch(/tự\s+xóa\s+sau\s+7\s+ngày(?=[.,;]|$)/i)
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
  })

  it("renders confirmed state with back-to-campaign link when result=confirmed", async () => {
    const { html, doc } = await renderConfirm({ result: "confirmed", slug: "xay-truong-ban-may" })
    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Đã xác nhận nhận thông báo chiến dịch")
    expect(doc.querySelector('a[href="/chien-dich/xay-truong-ban-may"]')).not.toBeNull()
    expect(doc.querySelector("form")).toBeNull()
    expect(html).not.toMatch(RAW_PALETTE_REGEX)
  })

  it("renders expired state with re-subscribe guidance when result=expired", async () => {
    const { doc } = await renderConfirm({ result: "expired", slug: "xay-truong-ban-may" })
    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Liên kết xác nhận đã hết hạn")
    expect(doc.querySelector('a[href="/chien-dich/xay-truong-ban-may"]')).not.toBeNull()
    expect(doc.querySelector("form")).toBeNull()
  })

  it("renders retry POST form and support email on result=error with valid token", async () => {
    const { doc } = await renderConfirm({ token: VALID_TOKEN, result: "error" })
    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Chưa xác nhận được lúc này")
    expect(doc.querySelector('form[method="post"][action="/api/email/confirm"]')).not.toBeNull()
    expect(doc.querySelector(`a[href="${GIVE_CONTACT_HREF}"]`)?.textContent?.trim()).toBe(GIVE_CONTACT_EMAIL)
  })

  it("renders invalid/used state when token is missing, malformed, or UUID", async () => {
    for (const bad of [{}, { token: "short" }, { token: "11111111-2222-4333-8444-555555555555" }]) {
      const { doc } = await renderConfirm(bad)
      expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Liên kết xác nhận không hợp lệ hoặc đã được dùng")
      expect(doc.querySelector("form")).toBeNull()
    }
  })

  it("keeps error.tsx fail-closed & PII-free and loading.tsx as a semantic Server Component shimmer", () => {
    const errSource = readFileSync(resolve(__dirname, "./error.tsx"), "utf8")
    expect(errSource).toMatch(/^\s*["']use client["']/)
    expect(errSource).not.toMatch(/error\.message|error\.stack|error\.digest/)

    const retry = vi.fn()
    act(() => {
      root.render(
        createElement(ConfirmCampaignEmailErrorPage, {
          error: Object.assign(new Error("SECRET_LEAK_EMAIL donor@example.com"), { digest: "SECRET_DIGEST" }),
          retry,
        })
      )
    })
    expect(container.textContent).not.toContain("SECRET_LEAK_EMAIL")
    expect(container.textContent).not.toContain("donor@example.com")
    expect(container.textContent).not.toContain("SECRET_DIGEST")
    act(() => {
      container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
    })
    expect(retry).toHaveBeenCalledTimes(1)

    const loadSource = readFileSync(resolve(__dirname, "./loading.tsx"), "utf8")
    expect(loadSource).not.toMatch(/["']use client["']/)
    const loadHtml = renderToStaticMarkup(createElement(ConfirmCampaignEmailLoading))
    expect(loadHtml).toContain('aria-busy="true"')
    expect(loadHtml).not.toMatch(RAW_PALETTE_REGEX)
  })
})
