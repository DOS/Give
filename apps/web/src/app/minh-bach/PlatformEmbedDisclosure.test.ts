// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import {
  PLATFORM_EMBED_DEFAULT_TITLE,
  PLATFORM_EMBED_HEIGHT_COMPACT,
  PLATFORM_EMBED_HEIGHT_DEFAULT,
} from "@/lib/platform-embed"

import { PlatformEmbedDisclosure } from "./PlatformEmbedDisclosure"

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

function renderDisclosure(props: ComponentProps<typeof PlatformEmbedDisclosure> = {}) {
  act(() => {
    root.render(createElement(PlatformEmbedDisclosure, props))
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

describe("PlatformEmbedDisclosure (/minh-bach, Give v113E, DOS/Give#1528)", () => {
  it("renders collapsed <details>, enforces accessible <summary> & InfoTip, lazily mounts live preview, switches theme/compact, and tracks GA4 share_click via CopyButton", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)
    const gtagMock = vi.fn()
    window.gtag = gtagMock
    window.location.href = "https://give.vn/minh-bach"

    renderDisclosure({ origin: "https://give.vn" })

    const details = container.querySelector<HTMLDetailsElement>("details[data-platform-embed-disclosure]")!
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    expect(details.className).toContain("print:hidden")

    const summary = details.querySelector("summary")!
    expect(summary.textContent).toContain("Nhúng bảng minh bạch Give.vn lên website / báo chí")
    expect(summary.className).toContain("min-h-11")
    expect(summary.className).toContain("focus-visible:outline-primary")
    expect(summary.querySelector("h1, h2, h3, h4, button, a")).toBeNull()

    // Live preview stays lazy while collapsed
    expect(container.querySelector("iframe[data-platform-embed-preview-frame]")).toBeNull()

    // InfoTip inside panel body with descriptive aria-label
    const infoTipBtn = container.querySelector<HTMLButtonElement>('button[popovertarget="platform-embed-kit-info"]')
    expect(infoTipBtn).not.toBeNull()
    expect(infoTipBtn?.getAttribute("aria-label")).toContain("bảng minh bạch nhúng")

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea[data-platform-embed-code]")!
    expect(textarea.value).toBe(
      `<iframe src="https://give.vn/embed/minh-bach" title="${PLATFORM_EMBED_DEFAULT_TITLE}" width="100%" height="${PLATFORM_EMBED_HEIGHT_DEFAULT}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
    )
    expect(detectTextPiiKinds(textarea.value)).toEqual([])
    expect(containsGvCode(textarea.value)).toBe(false)

    // Open disclosure -> lazy preview iframe mounts
    act(() => {
      details.open = true
      details.dispatchEvent(new Event("toggle"))
    })

    const previewFrame = container.querySelector<HTMLIFrameElement>("iframe[data-platform-embed-preview-frame]")!
    expect(previewFrame).not.toBeNull()
    expect(previewFrame.getAttribute("src")).toBe("/embed/minh-bach")
    expect(previewFrame.getAttribute("height")).toBe(String(PLATFORM_EMBED_HEIGHT_DEFAULT))
    expect(previewFrame.getAttribute("loading")).toBe("lazy")
    expect(previewFrame.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin")

    // Switch compact + dark + auto
    const compactBtn = container.querySelector<HTMLButtonElement>('button[data-platform-embed-size="compact"]')!
    const darkBtn = container.querySelector<HTMLButtonElement>('button[data-platform-embed-theme="dark"]')!
    const autoBtn = container.querySelector<HTMLButtonElement>('button[data-platform-embed-theme="auto"]')!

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
    expect(textarea.value).toContain('src="https://give.vn/embed/minh-bach?theme=dark&amp;compact=1"')
    expect(textarea.value).toContain(`height="${PLATFORM_EMBED_HEIGHT_COMPACT}"`)
    expect(previewFrame.getAttribute("src")).toBe("/embed/minh-bach?theme=dark&compact=1")
    expect(previewFrame.getAttribute("height")).toBe(String(PLATFORM_EMBED_HEIGHT_COMPACT))

    act(() => {
      autoBtn.click()
    })
    expect(autoBtn.getAttribute("aria-pressed")).toBe("true")
    expect(textarea.value).toContain('src="https://give.vn/embed/minh-bach?theme=auto&amp;compact=1"')
    expect(previewFrame.getAttribute("src")).toBe("/embed/minh-bach?theme=auto&compact=1")

    // Copy via CopyButton triggers clipboard write & GA4 share_click
    const copyBtn = container.querySelector<HTMLButtonElement>('button[data-share-action="platform-embed-snippet"]')!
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
    expect(container.querySelector("iframe[data-platform-embed-preview-frame]")).toBeNull()
  })

  it("prefers beta.give.vn over vercel.app preview alias on hydration without mismatch and sanitizes untrusted origins to https://give.vn", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/minh-bach"

    const props = { origin: "https://give-git-dev-metados.vercel.app" }
    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(PlatformEmbedDisclosure, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(PlatformEmbedDisclosure, props))
    })

    const textarea = host.querySelector<HTMLTextAreaElement>("textarea[data-platform-embed-code]")!
    expect(textarea.value).toContain('src="https://beta.give.vn/embed/minh-bach"')
    expect(textarea.value).not.toContain("vercel.app")
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => hydrated?.unmount())
    host.remove()

    // Untrusted external origin falls back strictly to https://give.vn
    window.location.href = "https://evil.example/minh-bach"
    renderDisclosure({ origin: "https://evil.example" })
    const safeTextarea = container.querySelector<HTMLTextAreaElement>("textarea[data-platform-embed-code]")!
    expect(safeTextarea.value).toContain('src="https://give.vn/embed/minh-bach"')
  })

  it("keeps PlatformEmbedDisclosure.tsx strictly client-safe, semantic-token-only, jargon-free, and #1208-neutral", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "PlatformEmbedDisclosure.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/)/)
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutComments).not.toMatch(pattern)
    }
    expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
