// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import {
  ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT,
  ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD,
} from "@/lib/organizer-directory-embed"
import { detectTextPiiKinds } from "@/lib/pii-guard"

import { OrganizerDirectoryEmbedDisclosure } from "./OrganizerDirectoryEmbedDisclosure"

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

function renderDisclosure(props: ComponentProps<typeof OrganizerDirectoryEmbedDisclosure>) {
  act(() => {
    root.render(createElement(OrganizerDirectoryEmbedDisclosure, props))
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

describe("OrganizerDirectoryEmbedDisclosure (/to-chuc, Give v116C, DOS/Give#1557)", () => {
  it("renders collapsed <details>, lazily mounts preview iframe when opened, updates snippet filters, and copies with GA4 share_click", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)
    const gtagMock = vi.fn()
    window.gtag = gtagMock
    window.location.href = "https://give.vn/to-chuc"

    renderDisclosure({ origin: "https://give.vn" })

    const details = container.querySelector<HTMLDetailsElement>("details[data-organizer-directory-embed-disclosure]")!
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    expect(details.className).toContain("print:hidden")

    const summary = details.querySelector("summary")!
    expect(summary.textContent).toContain("Nhúng danh bạ người tổ chức minh bạch lên website / blog")
    expect(summary.className).toContain("min-h-11")
    expect(summary.className).toContain("focus-visible:outline-primary")
    expect(summary.querySelector("h1, h2, h3, h4, button, a")).toBeNull()

    expect(container.querySelector("iframe[data-organizer-embed-preview-frame]")).toBeNull()

    const infoTipBtn = container.querySelector<HTMLButtonElement>(
      'button[popovertarget="organizer-directory-embed-kit-info"]'
    )
    expect(infoTipBtn).not.toBeNull()

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea[data-organizer-embed-code]")!
    expect(textarea.value).toBe(
      `<iframe src="https://give.vn/embed/to-chuc" title="Người tổ chức minh bạch · Give.vn" width="100%" height="${ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
    )
    expect(detectTextPiiKinds(textarea.value)).toEqual([])
    expect(containsGvCode(textarea.value)).toBe(false)

    act(() => {
      details.open = true
      details.dispatchEvent(new Event("toggle"))
    })

    const previewFrame = container.querySelector<HTMLIFrameElement>("iframe[data-organizer-embed-preview-frame]")!
    expect(previewFrame).not.toBeNull()
    expect(previewFrame.getAttribute("src")).toBe("/embed/to-chuc")
    expect(previewFrame.getAttribute("height")).toBe(String(ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD))
    expect(previewFrame.getAttribute("loading")).toBe("lazy")

    const compactBtn = container.querySelector<HTMLButtonElement>('button[data-organizer-embed-size="compact"]')!
    const darkBtn = container.querySelector<HTMLButtonElement>('button[data-organizer-embed-theme="dark"]')!
    const orgKindBtn = container.querySelector<HTMLButtonElement>('button[data-organizer-embed-kind="organization"]')!
    const verifiedBtn = container.querySelector<HTMLButtonElement>("button[data-organizer-embed-verified]")!

    act(() => {
      compactBtn.click()
      darkBtn.click()
      orgKindBtn.click()
      verifiedBtn.click()
    })

    expect(compactBtn.getAttribute("aria-pressed")).toBe("true")
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true")
    expect(orgKindBtn.getAttribute("aria-pressed")).toBe("true")
    expect(verifiedBtn.getAttribute("aria-pressed")).toBe("true")
    expect(textarea.value).toContain(
      'src="https://give.vn/embed/to-chuc?theme=dark&amp;compact=1&amp;verified=1&amp;kind=organization"'
    )
    expect(textarea.value).toContain('title="Tổ chức đã xác minh minh bạch · Give.vn"')
    expect(textarea.value).toContain(`height="${ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT}"`)
    expect(previewFrame.getAttribute("src")).toBe("/embed/to-chuc?theme=dark&compact=1&verified=1&kind=organization")

    // Toggling kind back to "all" and theme to "auto" updates snippet & preview URL
    const allKindBtn = container.querySelector<HTMLButtonElement>('button[data-organizer-embed-kind="all"]')!
    const autoThemeBtn = container.querySelector<HTMLButtonElement>('button[data-organizer-embed-theme="auto"]')!
    act(() => {
      allKindBtn.click()
      autoThemeBtn.click()
    })
    expect(allKindBtn.getAttribute("aria-pressed")).toBe("true")
    expect(autoThemeBtn.getAttribute("aria-pressed")).toBe("true")
    expect(previewFrame.getAttribute("src")).toBe("/embed/to-chuc?theme=auto&compact=1&verified=1")

    const copyBtn = container.querySelector<HTMLButtonElement>(
      'button[data-share-action="organizer-directory-embed-snippet"]'
    )!
    expect(copyBtn.className).toContain("min-h-11")
    expect(copyBtn.className).toContain("print:hidden")

    await act(async () => {
      copyBtn.click()
    })
    await Promise.resolve()

    expect(writeTextMock).toHaveBeenCalledWith(textarea.value)
    expect(gtagMock).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })

    act(() => {
      details.open = false
      details.dispatchEvent(new Event("toggle"))
    })
    expect(container.querySelector("iframe[data-organizer-embed-preview-frame]")).toBeNull()
  })

  it("hydrates cleanly without mismatch and sanitizes preview/untrusted origins", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/to-chuc"

    const props = { origin: "https://give-git-dev-metados.vercel.app" }
    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(OrganizerDirectoryEmbedDisclosure, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(OrganizerDirectoryEmbedDisclosure, props))
    })

    const textarea = host.querySelector<HTMLTextAreaElement>("textarea[data-organizer-embed-code]")!
    expect(textarea.value).toContain('src="https://beta.give.vn/embed/to-chuc"')
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => hydrated?.unmount())
    host.remove()

    window.location.href = "https://evil.example/to-chuc"
    renderDisclosure({ origin: "https://evil.example" })
    const safeTextarea = container.querySelector<HTMLTextAreaElement>("textarea[data-organizer-embed-code]")!
    expect(safeTextarea.value).toContain('src="https://give.vn/embed/to-chuc"')
  })

  it("stays client-safe, semantic-token-only, jargon-free, em-dash-free, and #1208-neutral", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "OrganizerDirectoryEmbedDisclosure.tsx")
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
