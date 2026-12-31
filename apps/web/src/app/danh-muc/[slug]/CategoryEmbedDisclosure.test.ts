// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CATEGORY_EMBED_HEIGHT_COMPACT, CATEGORY_EMBED_HEIGHT_STANDARD } from "@/lib/category-embed"
import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"

import { CategoryEmbedDisclosure } from "./CategoryEmbedDisclosure"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/iu

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\s|\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
]

let container: HTMLDivElement
let root: Root
let initialHref: string
let originalClipboardDescriptor: PropertyDescriptor | undefined
let originalGtag: typeof window.gtag

function setClipboardWriteText(writeText: (data: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
    writable: true,
  })
}

function renderDisclosure(props: ComponentProps<typeof CategoryEmbedDisclosure>) {
  act(() => {
    root.render(createElement(CategoryEmbedDisclosure, props))
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  initialHref = window.location.href
  originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  originalGtag = window.gtag
  setClipboardWriteText(vi.fn().mockResolvedValue(undefined))
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "clipboard")
  }
  window.gtag = originalGtag
  window.location.href = initialHref
  vi.restoreAllMocks()
})

describe("CategoryEmbedDisclosure (/danh-muc/[slug], Give v114D, DOS/Give#1538)", () => {
  it("renders collapsed <details>, enforces accessible <summary> & InfoTip, lazily mounts live preview, switches variant/theme, and tracks GA4 share_click via CopyButton", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)
    const gtagMock = vi.fn()
    window.gtag = gtagMock
    window.location.href = "https://give.vn/danh-muc/giao-duc"

    renderDisclosure({ slug: "giao-duc", categoryName: "Giáo dục", origin: "https://give.vn" })

    const details = container.querySelector<HTMLDetailsElement>("details[data-category-embed-disclosure]")!
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    expect(details.className).toContain("print:hidden")

    const summary = details.querySelector("summary")!
    expect(summary.textContent).toContain("Nhúng thẻ danh mục Giáo dục lên website / blog")
    expect(summary.className).toContain("min-h-11")
    expect(summary.className).toContain("focus-visible:outline-primary")
    expect(summary.querySelector("h1, h2, h3, h4, button, a")).toBeNull()

    // Live preview stays lazy while collapsed
    expect(container.querySelector("iframe[data-category-embed-preview-frame]")).toBeNull()

    // InfoTip inside panel body with descriptive aria-label
    const infoTipBtn = container.querySelector<HTMLButtonElement>('button[popovertarget="category-embed-kit-info"]')
    expect(infoTipBtn).not.toBeNull()
    expect(infoTipBtn?.getAttribute("aria-label")).toContain("thẻ nhúng danh mục Giáo dục")

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea[data-category-embed-code]")!
    expect(textarea.value).toBe(
      `<iframe src="https://give.vn/embed/danh-muc/giao-duc" title="Danh mục Giáo dục minh bạch · Give.vn" width="100%" height="${CATEGORY_EMBED_HEIGHT_STANDARD}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
    )
    expect(detectTextPiiKinds(textarea.value)).toEqual([])
    expect(containsGvCode(textarea.value)).toBe(false)

    // Open disclosure -> lazy preview iframe mounts
    act(() => {
      details.open = true
      details.dispatchEvent(new Event("toggle"))
    })

    const previewFrame = container.querySelector<HTMLIFrameElement>("iframe[data-category-embed-preview-frame]")!
    expect(previewFrame).not.toBeNull()
    expect(previewFrame.getAttribute("src")).toBe("/embed/danh-muc/giao-duc")
    expect(previewFrame.getAttribute("height")).toBe(String(CATEGORY_EMBED_HEIGHT_STANDARD))
    expect(previewFrame.getAttribute("loading")).toBe("lazy")
    expect(previewFrame.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin")

    // Switch variant=compact + theme=dark + theme=auto
    const compactBtn = container.querySelector<HTMLButtonElement>('button[data-category-embed-variant="compact"]')!
    const darkBtn = container.querySelector<HTMLButtonElement>('button[data-category-embed-theme="dark"]')!
    const autoBtn = container.querySelector<HTMLButtonElement>('button[data-category-embed-theme="auto"]')!

    const groupButtons = [...container.querySelectorAll<HTMLButtonElement>('div[role="group"] button')]
    expect(groupButtons).toHaveLength(5)
    for (const btn of groupButtons) {
      expect(btn.className).toContain("min-h-11")
    }

    act(() => {
      compactBtn.click()
      darkBtn.click()
    })

    expect(compactBtn.getAttribute("aria-pressed")).toBe("true")
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true")
    expect(textarea.value).toContain('src="https://give.vn/embed/danh-muc/giao-duc?variant=compact&amp;theme=dark"')
    expect(textarea.value).toContain(`height="${CATEGORY_EMBED_HEIGHT_COMPACT}"`)
    expect(previewFrame.getAttribute("src")).toBe("/embed/danh-muc/giao-duc?variant=compact&theme=dark")
    expect(previewFrame.getAttribute("height")).toBe(String(CATEGORY_EMBED_HEIGHT_COMPACT))

    act(() => {
      autoBtn.click()
    })
    expect(autoBtn.getAttribute("aria-pressed")).toBe("true")
    expect(textarea.value).toContain('src="https://give.vn/embed/danh-muc/giao-duc?variant=compact&amp;theme=auto"')
    expect(previewFrame.getAttribute("src")).toBe("/embed/danh-muc/giao-duc?variant=compact&theme=auto")

    // Copy via CopyButton triggers clipboard write & GA4 share_click
    const copyBtn = container.querySelector<HTMLButtonElement>('button[data-share-action="category-embed-snippet"]')!
    expect(copyBtn).not.toBeNull()
    expect(copyBtn.className).toContain("min-h-11")
    expect(copyBtn.className).toContain("print:hidden")

    await act(async () => {
      copyBtn.click()
    })
    await Promise.resolve()

    expect(writeTextMock).toHaveBeenCalledWith(textarea.value)
    expect(gtagMock).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })

    // Closing disclosure unmounts preview iframe
    act(() => {
      details.open = false
      details.dispatchEvent(new Event("toggle"))
    })
    expect(container.querySelector("iframe[data-category-embed-preview-frame]")).toBeNull()
  })

  it("prefers beta.give.vn over vercel.app preview alias on hydration without mismatch, sanitizes untrusted origins, and fails closed on invalid slugs", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/danh-muc/giao-duc"

    const props = {
      slug: "giao-duc",
      categoryName: "Giáo dục",
      origin: "https://give-git-dev-metados.vercel.app",
    }
    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(CategoryEmbedDisclosure, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(CategoryEmbedDisclosure, props))
    })

    const textarea = host.querySelector<HTMLTextAreaElement>("textarea[data-category-embed-code]")!
    expect(textarea.value).toContain('src="https://beta.give.vn/embed/danh-muc/giao-duc"')
    expect(textarea.value).not.toContain("vercel.app")
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => hydrated?.unmount())
    host.remove()

    // Untrusted external origin falls back strictly to https://give.vn
    window.location.href = "https://evil.example/danh-muc/giao-duc"
    renderDisclosure({ slug: "giao-duc", categoryName: "Giáo dục", origin: "https://evil.example" })
    const safeTextarea = container.querySelector<HTMLTextAreaElement>("textarea[data-category-embed-code]")!
    expect(safeTextarea.value).toContain('src="https://give.vn/embed/danh-muc/giao-duc"')

    // Invalid slug renders nothing (fails closed)
    renderDisclosure({ slug: "../evil", categoryName: "Giáo dục", origin: "https://give.vn" })
    expect(container.querySelector("details[data-category-embed-disclosure]")).toBeNull()
  })

  it("keeps CategoryEmbedDisclosure.tsx strictly client-safe, semantic-token-only, jargon-free, em-dash-free, and #1208-neutral", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "CategoryEmbedDisclosure.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/)/)
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutComments).not.toMatch(pattern)
    }
    expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
