// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import EmbedKiemTraErrorPage from "./error"
import EmbedKiemTraLoading from "./loading"
import EmbedKiemTraPage, { metadata } from "./page"

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

const VENDOR_OR_TECH_JARGON =
  /\b(?:supabase|vercel|postgres(?:ql)?|next\.js|payos|tingee|stack\s?trace|exception|http\s?500|digest|prisma|graphql|rls|napas|dosafe|dos\s*claw)\b/i

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

async function renderEmbedPage(params?: Record<string, string | string[] | undefined>) {
  const element = await EmbedKiemTraPage(params ? { searchParams: Promise.resolve(params) } : {})
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllEnvs()
})

describe("/embed/kiem-tra mini widget (Give v103E, DOS/Give#1415)", () => {
  it("exports noindex/nofollow robots metadata and canonicalizes to /kiem-tra", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
    expect(metadata.alternates?.canonical).toBe("/kiem-tra")
    expect(String(metadata.title)).toContain("Kiểm tra độ tin cậy")
  })

  it("renders a read-only GET form targeting https://give.vn/kiem-tra with target=_blank rel=noopener noreferrer and zero raw palette classes", async () => {
    const { html, doc } = await renderEmbedPage()

    const article = doc.querySelector<HTMLElement>("[data-embed-kiem-tra]")
    expect(article).not.toBeNull()
    expect(article?.getAttribute("data-embed-theme")).toBe("light")

    const form = doc.querySelector<HTMLFormElement>("[data-embed-kiem-tra-form]")
    expect(form).not.toBeNull()
    expect(form?.getAttribute("action")).toBe("https://give.vn/kiem-tra")
    expect(form?.getAttribute("method")?.toLowerCase()).toBe("get")
    expect(form?.getAttribute("target")).toBe("_blank")
    expect(form?.getAttribute("rel")).toBe("noopener noreferrer")

    const input = form?.querySelector<HTMLInputElement>('input[name="url"]')
    expect(input).not.toBeNull()
    expect(input?.getAttribute("type")).toBe("text")
    expect(input?.getAttribute("inputmode")).toBe("url")
    expect(input?.hasAttribute("required")).toBe(true)
    expect(input?.getAttribute("placeholder")).toContain("Dán link bài kêu gọi")

    const submitBtn = form?.querySelector<HTMLButtonElement>('button[type="submit"]')
    expect(submitBtn).not.toBeNull()
    expect(submitBtn?.textContent).toContain("Kiểm tra ngay")
    expect(doc.querySelectorAll(".btn-primary")).toHaveLength(1)

    const footerLink = doc.querySelector<HTMLAnchorElement>("[data-embed-kiem-tra-footer-link]")
    expect(footerLink).not.toBeNull()
    expect(footerLink?.getAttribute("href")).toBe("https://give.vn/kiem-tra")
    expect(footerLink?.getAttribute("target")).toBe("_blank")
    expect(footerLink?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(footerLink?.textContent).toContain("Give.vn · Kiểm tra minh bạch 0% phí")

    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
    expect(doc.body.textContent ?? "").not.toMatch(VENDOR_OR_TECH_JARGON)
  })

  it("supports ?theme=dark and ?compact=1 while ignoring untrusted query strings", async () => {
    const { doc: darkCompactDoc } = await renderEmbedPage({ theme: "dark", compact: "1" })
    expect(darkCompactDoc.querySelector("[data-embed-kiem-tra]")?.getAttribute("data-embed-theme")).toBe("dark")
    expect(darkCompactDoc.body.textContent).not.toContain("Dán link Facebook")

    const { doc: untrustedDoc } = await renderEmbedPage({ theme: 'evil"><script>', compact: "yes" })
    expect(untrustedDoc.querySelector("[data-embed-kiem-tra]")?.getAttribute("data-embed-theme")).toBe("light")
    expect(untrustedDoc.body.textContent).toContain("Dán link Facebook")
  })

  it("keeps page.tsx strictly free of DB, cookie, session, and AI imports", () => {
    const source = readFileSync(resolve(__dirname, "page.tsx"), "utf8")
    expect(source).not.toMatch(/getSession|cookies\(|@\/lib\/supabase|@\/server\/|@ai-sdk|from\s+["']ai["']/)
  })

  it("renders error.tsx fail-closed, PII-free, with retry()/reset() wiring and safe target=_blank link", () => {
    const source = readFileSync(resolve(__dirname, "error.tsx"), "utf8")
    expect(source).toMatch(/^\s*["']use client["']/)
    expect(source).not.toMatch(/error\.message|error\.stack|error\.digest/)

    const leakedError = Object.assign(new Error("SENSITIVE_PII_0912345678 Supabase Postgres stack"), {
      digest: "SECRET_DIGEST_1415",
      stack: "Error: SECRET_STACK",
    })

    const retry = vi.fn()
    const reset = vi.fn()
    act(() => {
      root.render(createElement(EmbedKiemTraErrorPage, { error: leakedError, retry, reset }))
    })

    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    expect(container.querySelector("h1")?.textContent).toContain("Không tải được tiện ích kiểm tra")

    const outboundLink = container.querySelector<HTMLAnchorElement>('a[href="https://give.vn/kiem-tra"]')
    expect(outboundLink).not.toBeNull()
    expect(outboundLink?.getAttribute("target")).toBe("_blank")
    expect(outboundLink?.getAttribute("rel")).toBe("noopener noreferrer")

    const retryBtn = container.querySelector<HTMLButtonElement>('button[type="button"]')
    expect(retryBtn?.textContent).toBe("Thử tải lại")
    act(() => {
      retryBtn?.click()
    })
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()

    const resetOnly = vi.fn()
    act(() => {
      root.render(createElement(EmbedKiemTraErrorPage, { error: leakedError, reset: resetOnly }))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
    })
    expect(resetOnly).toHaveBeenCalledTimes(1)

    const text = container.textContent ?? ""
    expect(text).not.toContain("SENSITIVE_PII_0912345678")
    expect(text).not.toContain("SECRET_DIGEST_1415")
    expect(text).not.toContain("SECRET_STACK")
    expect(text).not.toMatch(VENDOR_OR_TECH_JARGON)
    expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
  })

  it("renders loading.tsx as a pure Server Component shimmer skeleton with aria-busy and semantic tokens", () => {
    const source = readFileSync(resolve(__dirname, "loading.tsx"), "utf8")
    expect(source).not.toMatch(/["']use client["']/)

    const html = renderToStaticMarkup(createElement(EmbedKiemTraLoading))
    const wrapper = document.createElement("div")
    wrapper.innerHTML = html

    const rootEl = wrapper.firstElementChild as HTMLElement | null
    expect(rootEl?.getAttribute("role")).toBe("status")
    expect(rootEl?.getAttribute("aria-busy")).toBe("true")
    expect(rootEl?.getAttribute("aria-live")).toBe("polite")
    expect(rootEl?.querySelector(".sr-only")?.textContent).toContain("Đang tải tiện ích kiểm tra")

    const blocks = Array.from(wrapper.querySelectorAll<HTMLElement>('[data-slot="skeleton"]'))
    expect(blocks.length).toBeGreaterThanOrEqual(6)
    for (const block of blocks) {
      expect(block.className).toContain("animate-shimmer")
      expect(block.className).toContain("bg-surface")
      expect(block.className).not.toContain("animate-pulse")
    }

    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
  })
})
