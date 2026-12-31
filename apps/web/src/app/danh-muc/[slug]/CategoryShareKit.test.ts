// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentProps } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildCategoryCauseCardModel, buildCategoryCauseShareCaption } from "@/lib/category-cause-card"
import type { CategoryBenchmark } from "@/lib/category-hubs"

import {
  CATEGORY_SHARE_EXPORT_BUTTON_LABEL,
  CATEGORY_SHARE_IDLE_NOTE,
  CategoryShareKit,
  type CategoryCauseCardLazyModules,
} from "./CategoryShareKit"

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

const SAMPLE_BENCHMARK: CategoryBenchmark = {
  campaignCount: 3,
  liveCampaignCount: 2,
  verifiedInflowVnd: 120_000_000,
  disbursedVnd: 90_000_000,
  explainedOutVnd: 90_000_000,
  unexplainedOutVnd: 0,
  unexplainedOutCount: 0,
  disbursementsExplainedPercent: 100,
  refundedVnd: 0,
  contributorsCount: 60,
  publishedImpactReportCount: 1,
  excludedNonVndCampaignCount: 0,
}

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

function renderKit(props: ComponentProps<typeof CategoryShareKit>) {
  act(() => {
    root.render(createElement(CategoryShareKit, props))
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

describe("CategoryShareKit (/danh-muc/[slug], Give v117E, DOS/Give#1571)", () => {
  it("renders collapsed <details>, accessible <summary>, CopyButton, lazy PNG export, status announcements, and GA4 share_click", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)
    const gtagMock = vi.fn()
    window.gtag = gtagMock
    window.location.href = "https://give.vn/danh-muc/giao-duc"

    const model = buildCategoryCauseCardModel({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: SAMPLE_BENCHMARK,
      isTruncated: true,
      ledgerLimit: 5000,
      origin: "https://give.vn",
    })!
    const caption = buildCategoryCauseShareCaption(model)

    const shareOrDownloadCanvasPng = vi.fn().mockResolvedValue("downloaded" as const)
    const renderCategoryCauseCardCanvas = vi.fn().mockReturnValue(true)
    const waitForCanvasFonts = vi.fn().mockResolvedValue(undefined)
    const loadModules = vi.fn<() => Promise<CategoryCauseCardLazyModules>>().mockResolvedValue({
      buildCategoryCauseCardModel,
      renderCategoryCauseCardCanvas,
      waitForCanvasFonts,
      shareOrDownloadCanvasPng,
    })

    renderKit({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: SAMPLE_BENCHMARK,
      isTruncated: true,
      ledgerLimit: 5000,
      origin: "https://give.vn",
      initialCaption: caption,
      initialCaveatLines: model.caveatLines,
      loadModules,
    })

    const details = container.querySelector<HTMLDetailsElement>("details[data-category-share-kit]")!
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    expect(details.className).toContain("print:hidden")

    const summary = details.querySelector("summary")!
    expect(summary.textContent).toContain("Chia sẻ danh mục Giáo dục (Caption & thẻ ảnh PNG)")
    expect(summary.className).toContain("min-h-11")
    expect(summary.className).toContain("focus-visible:outline-primary")
    expect(summary.querySelector("h1, h2, h3, h4, button, a")).toBeNull()

    // Lazy modules not loaded before click
    expect(loadModules).not.toHaveBeenCalled()

    // InfoTip accessible name
    const infoTipBtn = container.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')
    expect(infoTipBtn?.getAttribute("aria-label")).toContain("bộ chia sẻ danh mục Giáo dục")

    // Caveats rendered visibly outside InfoTip
    expect(container.querySelector("[data-category-share-caveats]")?.textContent).toContain(
      "5.000 chiến dịch công khai đầu tiên"
    )

    // Copy caption triggers clipboard write + GA4 share_click
    const copyBtn = container.querySelector<HTMLButtonElement>('button[data-share-action="category-cause-caption"]')!
    expect(copyBtn.className).toContain("min-h-11")
    expect(copyBtn.className).toContain("print:hidden")
    await act(async () => {
      copyBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith(caption)
    expect(gtagMock).toHaveBeenCalledWith("event", "share_click", { channel: "copy", surface: "other" })

    // Idle status line
    const status = container.querySelector<HTMLElement>("[data-category-cause-card-status]")!
    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.textContent).toBe(CATEGORY_SHARE_IDLE_NOTE)

    // Export PNG lazily loads modules and triggers download + GA4 share_click
    const exportBtn = container.querySelector<HTMLButtonElement>("button[data-export-category-cause-card]")!
    expect(exportBtn.className).toContain("min-h-11")
    expect(exportBtn.className).toContain("print:hidden")
    expect(exportBtn.textContent).toContain(CATEGORY_SHARE_EXPORT_BUTTON_LABEL)

    await act(async () => {
      exportBtn.click()
    })

    expect(loadModules).toHaveBeenCalledTimes(1)
    expect(waitForCanvasFonts).toHaveBeenCalledTimes(1)
    expect(renderCategoryCauseCardCanvas).toHaveBeenCalledTimes(1)
    expect(shareOrDownloadCanvasPng).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ filename: "give-danh-muc-giao-duc.png", preferShare: true })
    )
    expect(status.textContent).toContain("give-danh-muc-giao-duc.png")
    expect(gtagMock).toHaveBeenLastCalledWith("event", "share_click", { channel: "copy", surface: "other" })
  })

  it("guards against rapid double-click, chunk failure, and native Web Share Level 2 outcome", async () => {
    let resolveLoad!: (value: CategoryCauseCardLazyModules) => void
    const pendingLoad = new Promise<CategoryCauseCardLazyModules>((resolve) => {
      resolveLoad = resolve
    })
    const loadModules = vi.fn(() => pendingLoad)
    const gtagMock = vi.fn()
    window.gtag = gtagMock

    renderKit({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: SAMPLE_BENCHMARK,
      isTruncated: false,
      ledgerLimit: 5000,
      origin: "https://give.vn",
      loadModules,
    })

    const exportBtn = container.querySelector<HTMLButtonElement>("button[data-export-category-cause-card]")!
    await act(async () => {
      exportBtn.click()
      exportBtn.click()
    })
    expect(loadModules).toHaveBeenCalledTimes(1)
    expect(exportBtn.getAttribute("aria-busy")).toBe("true")
    expect(exportBtn.disabled).toBe(true)

    await act(async () => {
      resolveLoad({
        buildCategoryCauseCardModel,
        renderCategoryCauseCardCanvas: vi.fn().mockReturnValue(true),
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("shared"),
      })
    })
    expect(gtagMock).toHaveBeenCalledWith("event", "share_click", { channel: "native", surface: "other" })
    expect(exportBtn.disabled).toBe(false)

    // Chunk-load failure recovers cleanly
    const failingLoader = vi.fn().mockRejectedValue(new Error("chunk failed"))
    renderKit({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: 5000,
      origin: "https://give.vn",
      loadModules: failingLoader,
    })
    const btnAfter = container.querySelector<HTMLButtonElement>("button[data-export-category-cause-card]")!
    await act(async () => {
      btnAfter.click()
    })
    expect(container.querySelector("[data-category-cause-card-status]")?.textContent).toContain(
      "Không tạo được thẻ ảnh"
    )
    expect(btnAfter.disabled).toBe(false)

    // Aborted share is a silent no-op (no GA event)
    const gtagCallsBeforeAbort = gtagMock.mock.calls.length
    renderKit({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: SAMPLE_BENCHMARK,
      isTruncated: false,
      ledgerLimit: 5000,
      origin: "https://give.vn",
      loadModules: vi.fn().mockResolvedValue({
        buildCategoryCauseCardModel,
        renderCategoryCauseCardCanvas: vi.fn().mockReturnValue(true),
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("aborted"),
      }),
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[data-export-category-cause-card]")!.click()
    })
    expect(gtagMock.mock.calls.length).toBe(gtagCallsBeforeAbort)

    // Null outcome reports PNG export failure
    renderKit({
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: SAMPLE_BENCHMARK,
      isTruncated: false,
      ledgerLimit: 5000,
      origin: "https://give.vn",
      loadModules: vi.fn().mockResolvedValue({
        buildCategoryCauseCardModel,
        renderCategoryCauseCardCanvas: vi.fn().mockReturnValue(true),
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue(null),
      }),
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[data-export-category-cause-card]")!.click()
    })
    expect(container.querySelector("[data-category-cause-card-status]")?.textContent).toContain(
      "không thể xuất tệp ảnh"
    )
  })

  it("prefers beta.give.vn over vercel.app preview alias on hydration without mismatch and fails closed on invalid slugs", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/danh-muc/giao-duc"

    const props: ComponentProps<typeof CategoryShareKit> = {
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: 5000,
      origin: "https://give-git-dev-metados.vercel.app",
      initialCaption: "Danh mục Giáo dục\nXem chi tiết: https://give.vn/danh-muc/giao-duc",
    }

    const host = document.createElement("div")
    host.innerHTML = renderToString(createElement(CategoryShareKit, props))
    document.body.append(host)

    let hydrated: Root | undefined
    await act(async () => {
      hydrated = hydrateRoot(host, createElement(CategoryShareKit, props))
    })

    const textarea = host.querySelector<HTMLTextAreaElement>("textarea[data-category-share-caption]")!
    expect(textarea.value).toContain("https://beta.give.vn/danh-muc/giao-duc")
    expect(textarea.value).not.toContain("vercel.app")
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => hydrated?.unmount())
    host.remove()

    // Guarded standalone categoryName with #1208 / jargon / em-dash (including ASCII-folded tax claims) falls back safely
    renderKit({
      slug: "giao-duc",
      categoryName: "Giáo dục khấu trừ thuế 20% — NAPAS",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: null,
      origin: "https://give.vn",
    })
    const guardedSummary = container.querySelector("summary")?.textContent ?? ""
    expect(guardedSummary).toContain("Danh mục gây quỹ")
    expect(guardedSummary).not.toContain("NAPAS")
    expect(guardedSummary).not.toContain("\u2014")

    renderKit({
      slug: "giao-duc",
      categoryName: "Giao duc khau tru thue TNDN",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: null,
      origin: "https://give.vn",
    })
    expect(container.querySelector("summary")?.textContent ?? "").toContain("Danh mục gây quỹ")

    // Benign Vietnamese words folding to "khau tru..." must NOT false-positive
    renderKit({
      slug: "giao-duc",
      categoryName: "Cửa khẩu Trung tâm",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: null,
      origin: "https://give.vn",
    })
    expect(container.querySelector("summary")?.textContent ?? "").toContain("Cửa khẩu Trung tâm")

    // Benign accented "thuê" (rent) must NOT false-positive as "thuế" (tax) after ASCII folding
    renderKit({
      slug: "giao-duc",
      categoryName: "Hỗ trợ miễn thuê mặt bằng",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: null,
      origin: "https://give.vn",
    })
    expect(container.querySelector("summary")?.textContent ?? "").toContain("Hỗ trợ miễn thuê mặt bằng")

    renderKit({
      slug: "giao-duc",
      categoryName: "Hoàn thuê rạp cộng đồng",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: null,
      origin: "https://give.vn",
    })
    expect(container.querySelector("summary")?.textContent ?? "").toContain("Hoàn thuê rạp cộng đồng")

    // Accented "thuế" (NFC & NFD), "miễn thuê TNDN", and unaccented/mixed "thue" evasions stay blocked
    for (const badName of [
      "Hỗ trợ miễn thuế",
      "Hỗ trợ miễn thuế".normalize("NFD"),
      "Hỗ trợ miễn thue",
      "Hoan thue",
      "Hỗ trợ miễn thuê TNDN",
    ]) {
      renderKit({
        slug: "giao-duc",
        categoryName: badName,
        benchmark: null,
        isTruncated: false,
        ledgerLimit: null,
        origin: "https://give.vn",
      })
      expect(container.querySelector("summary")?.textContent ?? "", badName).toContain("Danh mục gây quỹ")
    }

    // Benign accented "bốn mặt" is preserved while "bốn mắt" and "bốn mat" stay blocked
    renderKit({
      slug: "giao-duc",
      categoryName: "Lớp học bốn mặt đón nắng",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: null,
      origin: "https://give.vn",
    })
    expect(container.querySelector("summary")?.textContent ?? "").toContain("Lớp học bốn mặt đón nắng")

    for (const badJargon of ["Duyệt bốn mắt", "Duyệt bốn mat"]) {
      renderKit({
        slug: "giao-duc",
        categoryName: badJargon,
        benchmark: null,
        isTruncated: false,
        ledgerLimit: null,
        origin: "https://give.vn",
      })
      expect(container.querySelector("summary")?.textContent ?? "", badJargon).toContain("Danh mục gây quỹ")
    }

    // Guarded export forwards forceGuard and preserves canonical https://give.vn even on beta.give.vn
    window.location.href = "https://beta.give.vn/danh-muc/giao-duc"
    const renderGuardedCanvas = vi.fn().mockReturnValue(true)
    renderKit({
      slug: "giao-duc",
      categoryName: "Danh mục gây quỹ",
      benchmark: SAMPLE_BENCHMARK,
      isTruncated: false,
      ledgerLimit: 5000,
      origin: "https://give.vn",
      isGuarded: true,
      loadModules: vi.fn().mockResolvedValue({
        buildCategoryCauseCardModel,
        renderCategoryCauseCardCanvas: renderGuardedCanvas,
        waitForCanvasFonts: vi.fn().mockResolvedValue(undefined),
        shareOrDownloadCanvasPng: vi.fn().mockResolvedValue("downloaded"),
      }),
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[data-export-category-cause-card]")!.click()
    })
    expect(renderGuardedCanvas).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        mode: "charter",
        fallbackReason: "guard",
        canonicalUrl: "https://give.vn/danh-muc/giao-duc",
      })
    )

    // Preview origin (vercel.app) never rewrites configured canonical https://give.vn or triggers hydration error
    const previewErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://give-git-dev-metados.vercel.app/danh-muc/giao-duc"
    const previewProps: ComponentProps<typeof CategoryShareKit> = {
      slug: "giao-duc",
      categoryName: "Giáo dục",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: 5000,
      origin: "https://give.vn",
      initialCaption: "Danh mục Giáo dục\nXem chi tiết: https://give.vn/danh-muc/giao-duc",
    }
    const previewHost = document.createElement("div")
    previewHost.innerHTML = renderToString(createElement(CategoryShareKit, previewProps))
    document.body.append(previewHost)
    let previewHydrated: Root | undefined
    await act(async () => {
      previewHydrated = hydrateRoot(previewHost, createElement(CategoryShareKit, previewProps))
    })
    expect(previewHost.querySelector<HTMLTextAreaElement>("textarea[data-category-share-caption]")?.value).toContain(
      "https://give.vn/danh-muc/giao-duc"
    )
    expect(previewErrorSpy).not.toHaveBeenCalled()
    act(() => previewHydrated?.unmount())
    previewHost.remove()

    // Invalid slug renders nothing (fail closed)
    renderKit({
      slug: "../evil",
      categoryName: "Giáo dục",
      benchmark: null,
      isTruncated: false,
      ledgerLimit: 5000,
      origin: "https://give.vn",
    })
    expect(container.querySelector("details[data-category-share-kit]")).toBeNull()
  })

  it("keeps CategoryShareKit.tsx strictly client-safe, semantic-token-only, jargon-free, em-dash-free, and #1208-neutral", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "CategoryShareKit.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).toContain('typeof document === "undefined"')
    expect(source).not.toContain("\u2014")
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["']|@ai-sdk\/)/)
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    const withoutGuardRegexes = withoutComments.replace(
      /const CLIENT_FORBIDDEN_(?:TAX|JARGON|ACRONYM)_RE =[\s\S]*?(?=\nconst |\nfunction |\n\n)/g,
      ""
    )
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutGuardRegexes).not.toMatch(pattern)
    }
    expect(withoutGuardRegexes).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
