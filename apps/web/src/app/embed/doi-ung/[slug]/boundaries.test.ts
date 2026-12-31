// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import EmbedCsrImpactErrorPage from "./error"
import EmbedCsrImpactLoading from "./loading"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

const BANNED_JARGON_REGEX =
  /\b(?:supabase|vercel|postgres(?:ql)?|next\.js|payos|tingee|stack\s?trace|exception|http\s?500|digest|prisma|graphql|rls|napas|dosafe|dos\s*claw)\b/i

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.history.replaceState({}, "", "/embed/doi-ung/demo-campaign?theme=dark")
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.history.replaceState({}, "", "/")
})

describe("/embed/doi-ung/[slug] loading.tsx and error.tsx boundaries (Give v120B, DOS/Give#1601)", () => {
  it("renders accessible pure Server Component loading.tsx skeleton with semantic tokens and container queries", () => {
    const source = readFileSync(resolve(__dirname, "loading.tsx"), "utf8")
    expect(source).not.toMatch(/["']use client["']/)
    expect(source).not.toContain("\u2014")
    expect(source).toContain("searchParams")
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    const html = renderToStaticMarkup(createElement(EmbedCsrImpactLoading))
    const doc = new DOMParser().parseFromString(html, "text/html")
    const status = doc.querySelector('[role="status"]')
    expect(status).not.toBeNull()
    expect(status?.getAttribute("aria-busy")).toBe("true")
    expect(status?.getAttribute("aria-live")).toBe("polite")
    expect(status?.className).toContain("@container/card")
    expect(status?.querySelector(".sr-only")?.textContent).toContain("Đang tải thẻ tài trợ đối ứng")

    const blocks = Array.from(doc.querySelectorAll<HTMLElement>('[data-slot="skeleton"]'))
    expect(blocks.length).toBeGreaterThanOrEqual(10)
    for (const block of blocks) {
      expect(block.className).toContain("animate-shimmer")
      expect(block.className).toContain("bg-surface")
      expect(block.className).not.toContain("animate-pulse")
    }
    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
  })

  it("renders theme-aware, fail-closed error.tsx with retry/reset priority and safe outbound link", () => {
    const source = readFileSync(resolve(__dirname, "error.tsx"), "utf8")
    expect(source).toMatch(/^\s*["']use client["']/)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/error\.message|error\.stack|error\.digest/)
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    const secretError = Object.assign(new Error("SECRET_CSR_ERR"), {
      digest: "SECRET_CSR_DIGEST",
      stack: "SECRET_CSR_STACK",
    })

    const retry = vi.fn()
    const reset = vi.fn()
    act(() => {
      root.render(createElement(EmbedCsrImpactErrorPage, { error: secretError, retry, reset }))
    })

    const alert = container.querySelector('[role="alert"]')
    expect(alert?.getAttribute("data-embed-theme")).toBe("dark")
    expect(container.querySelector("h1")?.textContent).toBe("Không tải được thẻ tài trợ đối ứng")
    expect(container.textContent).toContain("Give.vn không giữ tiền · 0% phí nền tảng")
    expect(container.textContent).not.toContain("SECRET_CSR_ERR")
    expect(container.textContent).not.toContain("SECRET_CSR_DIGEST")
    expect(container.textContent).not.toContain("SECRET_CSR_STACK")
    expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX)

    const link = container.querySelector<HTMLAnchorElement>('a[href="https://give.vn/chien-dich"]')
    expect(link).not.toBeNull()
    expect(link?.getAttribute("target")).toBe("_blank")
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(link?.className).toContain("min-h-11")

    const button = container.querySelector<HTMLButtonElement>('button[type="button"]')!
    expect(button.className).toContain("min-h-11")
    act(() => button.click())
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()

    act(() => {
      root.render(createElement(EmbedCsrImpactErrorPage, { error: secretError, reset }))
    })
    act(() => container.querySelector<HTMLButtonElement>('button[type="button"]')?.click())
    expect(reset).toHaveBeenCalledTimes(1)
  })
})
