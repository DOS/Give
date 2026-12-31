// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import EmbedCategoryErrorPage from "@/app/embed/danh-muc/[slug]/error"
import EmbedOrganizerBadgeErrorPage from "@/app/embed/ho-so/[handle]/error"
import EmbedKiemTraErrorPage from "@/app/embed/kiem-tra/error"
import EmbedPlatformTransparencyErrorPage from "@/app/embed/minh-bach/error"
import EmbedOrganizersDirectoryErrorPage from "@/app/embed/to-chuc/error"

import { EmbedErrorCard, readEmbedThemeFromLocation, safeEmbedHref } from "./EmbedErrorCard"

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
  window.history.replaceState({}, "", "/embed/demo")
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  window.history.replaceState({}, "", "/")
})

describe("EmbedErrorCard (Give v120B, DOS/Give#1601)", () => {
  it("defaults SSR markup to data-embed-theme='light' with role='alert', safe outbound link, and min-h-11 controls", () => {
    window.history.replaceState({}, "", "/embed/demo?theme=dark")
    const html = renderToStaticMarkup(
      createElement(EmbedErrorCard, {
        title: "Không tải được thẻ thử nghiệm",
        description: "Give.vn không giữ tiền · 0% phí nền tảng. Hãy thử tải lại.",
        href: "https://give.vn/chien-dich",
        linkLabel: "Xem chiến dịch trên Give.vn",
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")
    const alert = doc.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert?.getAttribute("data-embed-theme")).toBe("light")
    expect(alert?.getAttribute("data-embed-error-card")).toBe("")

    const link = doc.querySelector<HTMLAnchorElement>("a")
    expect(link?.getAttribute("href")).toBe("https://give.vn/chien-dich")
    expect(link?.getAttribute("target")).toBe("_blank")
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(link?.className).toContain("min-h-11")
    expect(link?.textContent).toContain("(mở thẻ mới)")

    const button = doc.querySelector<HTMLButtonElement>("button")
    expect(button?.className).toContain("min-h-11")
    expect(button?.textContent).toBe("Thử tải lại")

    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
    expect(html).not.toMatch(BANNED_JARGON_REGEX)
  })

  it("syncs data-embed-theme on client mount using strict light|dark|auto allowlist and responds to popstate", () => {
    for (const [search, expected] of [
      ["", "light"],
      ["?theme=light", "light"],
      ["?theme=dark", "dark"],
      ["?theme=auto", "auto"],
      ["?theme=DARK", "light"],
      ["?theme=dark%20", "light"],
      ["?theme=neon-evil", "light"],
      ["?theme=%3Cscript%3E", "light"],
      ["?theme=dark&theme=light", "dark"],
    ] as const) {
      window.history.replaceState({}, "", `/embed/demo${search}`)
      expect(readEmbedThemeFromLocation()).toBe(expected)

      act(() => {
        root.render(
          createElement(EmbedErrorCard, {
            title: "Lỗi",
            description: "Mô tả",
            href: "https://give.vn/chien-dich",
            linkLabel: "Mở Give.vn",
          })
        )
      })
      expect(container.querySelector('[role="alert"]')?.getAttribute("data-embed-theme")).toBe(expected)
    }

    // Popstate updates theme reactively
    window.history.replaceState({}, "", "/embed/demo?theme=light")
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"))
    })
    expect(container.querySelector('[role="alert"]')?.getAttribute("data-embed-theme")).toBe("light")
  })

  it("falls back to 'light' when reading window.location throws in restricted iframes", () => {
    const originalLocation = window.location
    Object.defineProperty(window, "location", {
      configurable: true,
      get: () => {
        throw new Error("SecurityError: blocked")
      },
    })
    try {
      expect(readEmbedThemeFromLocation()).toBe("light")
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      })
    }
  })

  it("sanitizes hrefs to allow only http/https or safe single-slash relative paths", () => {
    expect(safeEmbedHref("https://give.vn/chien-dich")).toBe("https://give.vn/chien-dich")
    expect(safeEmbedHref("http://localhost:3000/kiem-tra")).toBe("http://localhost:3000/kiem-tra")
    expect(safeEmbedHref("/chien-dich")).toBe("/chien-dich")
    expect(safeEmbedHref("javascript:alert(1)")).toBe("https://give.vn")
    expect(safeEmbedHref("data:text/html,<script>alert(1)</script>")).toBe("https://give.vn")
    expect(safeEmbedHref("//evil.example/phish")).toBe("https://give.vn")
    expect(safeEmbedHref("/\\evil.example")).toBe("https://give.vn")
    expect(safeEmbedHref("")).toBe("https://give.vn")
    expect(safeEmbedHref("not a url")).toBe("https://give.vn")
  })

  it("prefers retry() over reset(), falls back to reset(), and handles omitted handlers safely", () => {
    const retry = vi.fn()
    const reset = vi.fn()

    act(() => {
      root.render(
        createElement(EmbedErrorCard, {
          title: "Lỗi",
          description: "Mô tả",
          href: "https://give.vn/kiem-tra",
          linkLabel: "Mở Give.vn",
          retry,
          reset,
        })
      )
    })
    act(() => {
      container.querySelector<HTMLButtonElement>("button")?.click()
    })
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()

    act(() => {
      root.render(
        createElement(EmbedErrorCard, {
          title: "Lỗi",
          description: "Mô tả",
          href: "https://give.vn/kiem-tra",
          linkLabel: "Mở Give.vn",
          reset,
        })
      )
    })
    act(() => {
      container.querySelector<HTMLButtonElement>("button")?.click()
    })
    expect(reset).toHaveBeenCalledTimes(1)

    act(() => {
      root.render(
        createElement(EmbedErrorCard, {
          title: "Lỗi",
          description: "Mô tả",
          href: "https://give.vn/kiem-tra",
          linkLabel: "Mở Give.vn",
        })
      )
    })
    expect(() => {
      act(() => {
        container.querySelector<HTMLButtonElement>("button")?.click()
      })
    }).not.toThrow()
  })

  it("gives all 5 migrated /embed/* error boundaries dark/auto theme parity and fail-closed copy", () => {
    const cases = [
      {
        name: "danh-muc/[slug]",
        Component: EmbedCategoryErrorPage,
        title: "Không tải được thẻ danh mục",
        href: "https://give.vn/danh-muc",
      },
      {
        name: "ho-so/[handle]",
        Component: EmbedOrganizerBadgeErrorPage,
        title: "Không tải được huy hiệu minh bạch",
        href: "https://give.vn/kiem-tra",
      },
      {
        name: "kiem-tra",
        Component: EmbedKiemTraErrorPage,
        title: "Không tải được tiện ích kiểm tra",
        href: "https://give.vn/kiem-tra",
      },
      {
        name: "minh-bach",
        Component: EmbedPlatformTransparencyErrorPage,
        title: "Không tải được bảng minh bạch",
        href: "https://give.vn/minh-bach",
      },
      {
        name: "to-chuc",
        Component: EmbedOrganizersDirectoryErrorPage,
        title: "Không tải được danh bạ người tổ chức",
        href: "https://give.vn/to-chuc",
      },
    ] as const

    const secretError = Object.assign(new Error("SECRET_ERROR_BODY"), {
      digest: "SECRET_DIGEST_BODY",
      stack: "SECRET_STACK_BODY",
    })

    for (const item of cases) {
      window.history.replaceState({}, "", `/embed/${item.name}?theme=dark`)
      const reset = vi.fn()
      act(() => {
        root.render(createElement(item.Component, { error: secretError, reset }))
      })
      const alert = container.querySelector('[role="alert"]')
      expect(alert?.getAttribute("data-embed-theme")).toBe("dark")
      expect(container.querySelector("h1")?.textContent).toBe(item.title)
      const link = container.querySelector<HTMLAnchorElement>("a")
      expect(link?.getAttribute("href")).toBe(item.href)
      expect(link?.getAttribute("target")).toBe("_blank")
      expect(link?.getAttribute("rel")).toBe("noopener noreferrer")
      expect(link?.className).toContain("min-h-11")
      expect(container.textContent).not.toContain("SECRET_ERROR_BODY")
      expect(container.textContent).not.toContain("SECRET_DIGEST_BODY")
      expect(container.textContent).not.toContain("SECRET_STACK_BODY")
      act(() => {
        container.querySelector<HTMLButtonElement>("button")?.click()
      })
      expect(reset).toHaveBeenCalledTimes(1)
    }

    // Source hygiene for EmbedErrorCard.tsx
    const source = readFileSync(resolve(__dirname, "EmbedErrorCard.tsx"), "utf8")
    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(source).toMatch(/^\s*["']use client["']/)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/error\.message|error\.stack|error\.digest/)
    expect(withoutComments).not.toMatch(/useSearchParams|getSession|dbService|cookies\(|headers\(/)
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(withoutComments).not.toMatch(BANNED_JARGON_REGEX)
  })
})
