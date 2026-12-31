// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { OrganizerDirectorySnapshot } from "@/lib/organizer-directory"
import {
  buildOrganizerDirectoryCardModel,
  buildOrganizerDirectoryCardSeed,
  buildOrganizerDirectoryShareCaption,
  ORGANIZER_DIRECTORY_CARD_FILENAME,
} from "@/lib/organizer-directory-card-canvas"

import {
  ORGANIZER_DIRECTORY_CARD_COPY_LABEL,
  ORGANIZER_DIRECTORY_CARD_EXPORT_LABEL,
  OrganizerDirectoryCardExportButton,
  type OrganizerDirectoryCardLazyModules,
} from "./OrganizerDirectoryCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế|hoàn\s*thuế/iu

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\b/,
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

const SAMPLE_SNAPSHOT: OrganizerDirectorySnapshot = {
  organizers: [
    {
      handle: "quy-ban-may",
      displayName: "Quỹ Bản Mây",
      kind: "organization",
      verificationStatus: "verified",
      publicCampaignCount: 3,
      liveCampaignCount: 1,
      completedCampaignCount: 2,
      giveCampaignCount: 3,
      backCampaignCount: 0,
      totalVerifiedRaisedVnd: 150_000_000,
      totalDisbursedVnd: 120_000_000,
      totalExplainedOutVnd: 120_000_000,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      publishedImpactReportCount: 2,
      totalContributorsCount: 85,
      excludedNonVndCampaignCount: 0,
    },
  ],
  scannedCampaignCount: 3,
  excludedNonVndCampaignCount: 0,
  isTruncated: false,
  generatedAt: "2026-12-30T18:00:00.000Z",
}

const SAMPLE_SEED = buildOrganizerDirectoryCardSeed(SAMPLE_SNAPSHOT)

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

function renderButton(props: ComponentProps<typeof OrganizerDirectoryCardExportButton>) {
  act(() => {
    root.render(createElement(OrganizerDirectoryCardExportButton, props))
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

describe("OrganizerDirectoryCardExportButton (/to-chuc, Give v122E, DOS/Give#1627)", () => {
  it("lazily imports canvas renderer on click, downloads 1080x1080 PNG, copies caption with give.vn/to-chuc, and logs GA4 share_click", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)
    const gtagMock = vi.fn()
    window.gtag = gtagMock
    window.location.href = "https://give.vn/to-chuc"

    const model = buildOrganizerDirectoryCardModel({ snapshot: SAMPLE_SEED, origin: "https://give.vn" })
    const caption = buildOrganizerDirectoryShareCaption(model)

    const shareOrDownloadCanvasPng = vi.fn().mockResolvedValue("downloaded" as const)
    const renderOrganizerDirectoryCardCanvas = vi.fn().mockReturnValue(true)
    const waitForCanvasFonts = vi.fn().mockResolvedValue(undefined)
    const loadModules = vi.fn<() => Promise<OrganizerDirectoryCardLazyModules>>().mockResolvedValue({
      buildOrganizerDirectoryCardModel,
      renderOrganizerDirectoryCardCanvas,
      waitForCanvasFonts,
      shareOrDownloadCanvasPng,
    })

    renderButton({
      seed: SAMPLE_SEED,
      origin: "https://give.vn",
      initialCaption: caption,
      loadModules,
    })

    const wrapper = container.querySelector("[data-organizer-directory-card-export]")!
    expect(wrapper.className).toContain("print:hidden")
    // Lazy modules not loaded prior to click
    expect(loadModules).not.toHaveBeenCalled()

    const copyBtn = container.querySelector<HTMLButtonElement>(
      'button[data-share-action="organizer-directory-caption"]'
    )!
    expect(copyBtn.className).toContain("min-h-11")
    expect(copyBtn.className).toContain("print:hidden")
    expect(copyBtn.textContent).toContain(ORGANIZER_DIRECTORY_CARD_COPY_LABEL)
    await act(async () => {
      copyBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith(caption)
    expect(caption).toContain("give.vn/to-chuc")
    expect(gtagMock).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })

    const exportBtn = container.querySelector<HTMLButtonElement>("button[data-export-organizer-directory-card]")!
    expect(exportBtn.className).toContain("min-h-11")
    expect(exportBtn.className).toContain("print:hidden")
    expect(exportBtn.textContent).toContain(ORGANIZER_DIRECTORY_CARD_EXPORT_LABEL)

    await act(async () => {
      exportBtn.click()
    })

    expect(loadModules).toHaveBeenCalledTimes(1)
    expect(waitForCanvasFonts).toHaveBeenCalledTimes(1)
    expect(renderOrganizerDirectoryCardCanvas).toHaveBeenCalledTimes(1)
    expect(shareOrDownloadCanvasPng).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ filename: ORGANIZER_DIRECTORY_CARD_FILENAME, preferShare: true })
    )
    const status = container.querySelector<HTMLElement>("[data-organizer-directory-card-status]")!
    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.textContent).toContain(ORGANIZER_DIRECTORY_CARD_FILENAME)
  })

  it("guards double-click, chunk failure, unmount mid-export, and Web Share outcomes", async () => {
    let resolveLoad!: (value: OrganizerDirectoryCardLazyModules) => void
    const loadModules = vi.fn(
      () =>
        new Promise<OrganizerDirectoryCardLazyModules>((resolve) => {
          resolveLoad = resolve
        })
    )
    const gtagMock = vi.fn()
    window.gtag = gtagMock

    renderButton({
      seed: SAMPLE_SEED,
      origin: "https://give.vn",
      loadModules,
    })

    const exportBtn = container.querySelector<HTMLButtonElement>("button[data-export-organizer-directory-card]")!
    await act(async () => {
      exportBtn.click()
      exportBtn.click()
    })
    expect(loadModules).toHaveBeenCalledTimes(1)
    expect(exportBtn.getAttribute("aria-busy")).toBe("true")
    expect(exportBtn.disabled).toBe(true)

    await act(async () => {
      resolveLoad({
        buildOrganizerDirectoryCardModel,
        renderOrganizerDirectoryCardCanvas: vi.fn().mockReturnValue(true),
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("shared"),
      })
    })
    expect(gtagMock).toHaveBeenCalledWith("event", "share_click", { channel: "native", surface: "other" })
    expect(exportBtn.disabled).toBe(false)

    // Chunk failure recovery
    renderButton({
      seed: null,
      origin: "https://give.vn",
      loadModules: vi.fn().mockRejectedValue(new Error("chunk failed")),
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[data-export-organizer-directory-card]")!.click()
    })
    expect(container.querySelector("[data-organizer-directory-card-status]")?.textContent).toContain(
      "Không tạo được thẻ ảnh"
    )

    // Unmount mid-export skips canvas render safely
    let resolveUnmountLoad!: (value: OrganizerDirectoryCardLazyModules) => void
    const renderAfterUnmount = vi.fn().mockReturnValue(true)
    renderButton({
      seed: SAMPLE_SEED,
      origin: "https://give.vn",
      loadModules: vi.fn(
        () =>
          new Promise<OrganizerDirectoryCardLazyModules>((resolve) => {
            resolveUnmountLoad = resolve
          })
      ),
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[data-export-organizer-directory-card]")!.click()
    })
    act(() => root.unmount())
    await act(async () => {
      resolveUnmountLoad({
        buildOrganizerDirectoryCardModel,
        renderOrganizerDirectoryCardCanvas: renderAfterUnmount,
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("downloaded"),
      })
    })
    expect(renderAfterUnmount).not.toHaveBeenCalled()
    root = createRoot(container)
  })

  it("handles hydration cleanly on beta.give.vn and preserves canonical URL when guarded", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)
    window.location.href = "https://beta.give.vn/to-chuc"

    const props: ComponentProps<typeof OrganizerDirectoryCardExportButton> = {
      seed: null,
      origin: "https://give-git-dev-metados.vercel.app",
      initialCaption: "Danh bạ người tổ chức\nXem chi tiết: https://give.vn/to-chuc",
    }

    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(OrganizerDirectoryCardExportButton, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(OrganizerDirectoryCardExportButton, props))
    })

    const copyBtn = host.querySelector<HTMLButtonElement>('button[data-share-action="organizer-directory-caption"]')!
    await act(async () => {
      copyBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith("Danh bạ người tổ chức\nXem chi tiết: https://beta.give.vn/to-chuc")
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => hydrated?.unmount())
    host.remove()

    const renderGuarded = vi.fn().mockReturnValue(true)
    renderButton({
      seed: SAMPLE_SEED,
      origin: "https://beta.give.vn",
      isGuarded: true,
      loadModules: vi.fn().mockResolvedValue({
        buildOrganizerDirectoryCardModel,
        renderOrganizerDirectoryCardCanvas: renderGuarded,
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("downloaded"),
      }),
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[data-export-organizer-directory-card]")!.click()
    })
    expect(renderGuarded).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        mode: "charter",
        fallbackReason: "guard",
        canonicalUrl: "https://give.vn/to-chuc",
      })
    )
  })

  it("keeps OrganizerDirectoryCardExportButton.tsx client-safe, semantic-token-only, lookbehind-free, jargon-free, em-dash-free, and #1208-neutral with pre/post-await document guards", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "OrganizerDirectoryCardExportButton.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    const documentGuardMatches = source.match(/typeof document === "undefined"/g) ?? []
    expect(documentGuardMatches.length).toBeGreaterThanOrEqual(2)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\(\?<[!=]/)
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/)/)
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutComments).not.toMatch(pattern)
    }
    expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
