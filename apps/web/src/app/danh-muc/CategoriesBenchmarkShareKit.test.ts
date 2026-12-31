// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildCategoriesIndexCardModel, buildCategoriesIndexShareCaption } from "@/lib/categories-index-share"
import type { CategoryHubsOverview, CategoryHubSummary } from "@/lib/category-hubs"

import {
  CATEGORIES_INDEX_SHARE_EXPORT_BUTTON_LABEL,
  CATEGORIES_INDEX_SHARE_IDLE_NOTE,
  CategoriesBenchmarkShareKit,
  type CategoriesIndexShareLazyModules,
} from "./CategoriesBenchmarkShareKit"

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

const SAMPLE_OVERVIEW: CategoryHubsOverview = {
  categoryCount: 2,
  publicCampaignCount: 4,
  liveCampaignCount: 2,
  verifiedInflowVnd: 200_000_000,
  disbursedVnd: 120_000_000,
  explainedOutVnd: 110_000_000,
  unexplainedOutCount: 1,
  disbursementsExplainedPercent: 91,
  contributorsCount: 100,
  publishedImpactReportCount: 2,
  excludedNonVndCampaignCount: 0,
  isTruncated: true,
  limit: 5000,
  generatedAt: "2026-12-30T01:00:00.000Z",
}

const SAMPLE_SUMMARIES: CategoryHubSummary[] = [
  {
    category: {
      id: "cat-1",
      slug: "giao-duc",
      name: "Giáo dục",
      description: "Hỗ trợ học bổng.",
      icon: null,
      color: null,
      applies_to: "give",
      sort_order: 1,
    },
    href: "/danh-muc/giao-duc",
    benchmark: {
      campaignCount: 3,
      liveCampaignCount: 1,
      verifiedInflowVnd: 150_000_000,
      disbursedVnd: 100_000_000,
      explainedOutVnd: 100_000_000,
      unexplainedOutVnd: 0,
      unexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      refundedVnd: 0,
      contributorsCount: 80,
      publishedImpactReportCount: 2,
      excludedNonVndCampaignCount: 0,
    },
  },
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

function renderKit(props: ComponentProps<typeof CategoriesBenchmarkShareKit>) {
  act(() => {
    root.render(createElement(CategoriesBenchmarkShareKit, props))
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

describe("CategoriesBenchmarkShareKit (/danh-muc, Give v120E, DOS/Give#1604)", () => {
  it("renders collapsed <details>, accessible <summary>, CopyButton, lazy PNG export, status announcements, and GA4 share_click", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)
    const gtagMock = vi.fn()
    window.gtag = gtagMock
    window.location.href = "https://give.vn/danh-muc"

    const model = buildCategoriesIndexCardModel({
      overview: SAMPLE_OVERVIEW,
      summaries: SAMPLE_SUMMARIES,
      origin: "https://give.vn",
    })
    const caption = buildCategoriesIndexShareCaption(model)

    const shareOrDownloadCanvasPng = vi.fn().mockResolvedValue("downloaded" as const)
    const renderCategoriesIndexCardCanvas = vi.fn().mockReturnValue(true)
    const waitForCanvasFonts = vi.fn().mockResolvedValue(undefined)
    const loadModules = vi.fn<() => Promise<CategoriesIndexShareLazyModules>>().mockResolvedValue({
      buildCategoriesIndexCardModel,
      renderCategoriesIndexCardCanvas,
      waitForCanvasFonts,
      shareOrDownloadCanvasPng,
    })

    renderKit({
      overview: SAMPLE_OVERVIEW,
      summaries: SAMPLE_SUMMARIES,
      origin: "https://give.vn",
      initialCaption: caption,
      initialCaveatLines: model.caveatLines,
      loadModules,
    })

    const details = container.querySelector<HTMLDetailsElement>("details[data-categories-index-share-kit]")!
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    expect(details.className).toContain("print:hidden")

    const summary = details.querySelector("summary")!
    expect(summary.textContent).toContain("Chia sẻ chỉ số minh bạch theo lĩnh vực")
    expect(summary.className).toContain("min-h-11")
    expect(summary.className).toContain("focus-visible:outline-primary")
    expect(summary.querySelector("h1, h2, h3, h4, button, a")).toBeNull()

    // Lazy modules not loaded before click
    expect(loadModules).not.toHaveBeenCalled()

    // Caveats rendered visibly outside InfoTip
    expect(container.querySelector("[data-categories-index-share-caveats]")?.textContent).toContain(
      "5.000 chiến dịch công khai đầu tiên"
    )

    // Copy caption triggers clipboard write + GA4 share_click
    const copyBtn = container.querySelector<HTMLButtonElement>('button[data-share-action="categories-index-caption"]')!
    expect(copyBtn.className).toContain("min-h-11")
    expect(copyBtn.className).toContain("print:hidden")
    await act(async () => {
      copyBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith(caption)
    expect(gtagMock).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })

    const status = container.querySelector<HTMLElement>("[data-categories-index-card-status]")!
    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.textContent).toBe(CATEGORIES_INDEX_SHARE_IDLE_NOTE)

    const exportBtn = container.querySelector<HTMLButtonElement>("button[data-export-categories-index-card]")!
    expect(exportBtn.className).toContain("min-h-11")
    expect(exportBtn.className).toContain("print:hidden")
    expect(exportBtn.textContent).toContain(CATEGORIES_INDEX_SHARE_EXPORT_BUTTON_LABEL)

    await act(async () => {
      exportBtn.click()
    })

    expect(loadModules).toHaveBeenCalledTimes(1)
    expect(waitForCanvasFonts).toHaveBeenCalledTimes(1)
    expect(renderCategoriesIndexCardCanvas).toHaveBeenCalledTimes(1)
    expect(shareOrDownloadCanvasPng).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ filename: "give-danh-muc-tong-quan.png", preferShare: true })
    )
    expect(status.textContent).toContain("give-danh-muc-tong-quan.png")
  })

  it("guards double-click, chunk failure, unmount mid-export, and Web Share outcomes", async () => {
    let resolveLoad!: (value: CategoriesIndexShareLazyModules) => void
    const pendingLoad = new Promise<CategoriesIndexShareLazyModules>((resolve) => {
      resolveLoad = resolve
    })
    const loadModules = vi.fn(() => pendingLoad)
    const gtagMock = vi.fn()
    window.gtag = gtagMock

    renderKit({
      overview: SAMPLE_OVERVIEW,
      summaries: SAMPLE_SUMMARIES,
      origin: "https://give.vn",
      loadModules,
    })

    const exportBtn = container.querySelector<HTMLButtonElement>("button[data-export-categories-index-card]")!
    await act(async () => {
      exportBtn.click()
      exportBtn.click()
    })
    expect(loadModules).toHaveBeenCalledTimes(1)
    expect(exportBtn.getAttribute("aria-busy")).toBe("true")
    expect(exportBtn.disabled).toBe(true)

    await act(async () => {
      resolveLoad({
        buildCategoriesIndexCardModel,
        renderCategoriesIndexCardCanvas: vi.fn().mockReturnValue(true),
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("shared"),
      })
    })
    expect(gtagMock).toHaveBeenCalledWith("event", "share_click", { channel: "native", surface: "other" })
    expect(exportBtn.disabled).toBe(false)

    // Chunk failure recovery
    renderKit({
      overview: null,
      summaries: [],
      origin: "https://give.vn",
      loadModules: vi.fn().mockRejectedValue(new Error("chunk failed")),
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[data-export-categories-index-card]")!.click()
    })
    expect(container.querySelector("[data-categories-index-card-status]")?.textContent).toContain(
      "Không tạo được thẻ ảnh"
    )

    // Unmount mid-export skips canvas render safely
    let resolveUnmountLoad!: (value: CategoriesIndexShareLazyModules) => void
    const renderAfterUnmount = vi.fn().mockReturnValue(true)
    renderKit({
      overview: SAMPLE_OVERVIEW,
      summaries: SAMPLE_SUMMARIES,
      origin: "https://give.vn",
      loadModules: vi.fn(
        () =>
          new Promise<CategoriesIndexShareLazyModules>((resolve) => {
            resolveUnmountLoad = resolve
          })
      ),
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[data-export-categories-index-card]")!.click()
    })
    act(() => root.unmount())
    await act(async () => {
      resolveUnmountLoad({
        buildCategoriesIndexCardModel,
        renderCategoriesIndexCardCanvas: renderAfterUnmount,
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("downloaded"),
      })
    })
    expect(renderAfterUnmount).not.toHaveBeenCalled()
    root = createRoot(container)
  })

  it("prefers beta.give.vn over vercel.app preview alias on hydration without mismatch and keeps guard URL canonical", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/danh-muc?type=give"

    const props: ComponentProps<typeof CategoriesBenchmarkShareKit> = {
      overview: null,
      summaries: SAMPLE_SUMMARIES,
      typeFilter: "give",
      origin: "https://give-git-dev-metados.vercel.app",
      initialCaption: "Chỉ số minh bạch\nXem chi tiết: https://give.vn/danh-muc?type=give",
    }

    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(CategoriesBenchmarkShareKit, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(CategoriesBenchmarkShareKit, props))
    })

    const textarea = host.querySelector<HTMLTextAreaElement>("textarea[data-categories-index-share-caption]")!
    expect(textarea.value).toContain("https://beta.give.vn/danh-muc?type=give")
    expect(textarea.value).not.toContain("vercel.app")
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => hydrated?.unmount())
    host.remove()

    // Guarded export forwards forceGuard and keeps canonical https://give.vn
    const renderGuarded = vi.fn().mockReturnValue(true)
    renderKit({
      overview: SAMPLE_OVERVIEW,
      summaries: SAMPLE_SUMMARIES,
      typeFilter: "give",
      origin: "https://beta.give.vn",
      isGuarded: true,
      loadModules: vi.fn().mockResolvedValue({
        buildCategoriesIndexCardModel,
        renderCategoriesIndexCardCanvas: renderGuarded,
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("downloaded"),
      }),
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[data-export-categories-index-card]")!.click()
    })
    expect(renderGuarded).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        mode: "charter",
        fallbackReason: "guard",
        canonicalUrl: "https://give.vn/danh-muc?type=give",
      })
    )
  })

  it("keeps CategoriesBenchmarkShareKit.tsx client-safe, semantic-token-only, jargon-free, em-dash-free, and #1208-neutral with pre/post-await document guards", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "CategoriesBenchmarkShareKit.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    const documentGuardMatches = source.match(/typeof document === "undefined"/g) ?? []
    expect(documentGuardMatches.length).toBeGreaterThanOrEqual(2)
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
