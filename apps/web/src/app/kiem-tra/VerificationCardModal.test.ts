// @vitest-environment happy-dom
/**
 * Interaction tests for `VerificationCardModal` (`/kiem-tra`, DOS/Give#616, #808):
 * Firefox-safe DOM-attached PNG/SVG downloads and 1-tap mobile Web Share Level 2
 * image sharing with silent `AbortError` handling and automatic download fallback.
 */
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import ts from "typescript"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, type ScreeningReport } from "@/lib/ai-screening/types"
import type { VerificationCardInput } from "@/lib/verification-card"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { VerificationCardModal } from "./VerificationCardModal"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
const originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share")
const originalCanShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "canShare")
const originalGetContext = HTMLCanvasElement.prototype.getContext
const originalToBlob = HTMLCanvasElement.prototype.toBlob

function makeSampleCardInput(): VerificationCardInput {
  const report: ScreeningReport = {
    overallScore: 18,
    riskLevel: "low",
    trustLabelVi: "Tín hiệu minh bạch ổn định",
    summaryVi: "Không phát hiện cờ cảnh báo nghiêm trọng.",
    pillars: {
      phone: { pillar: "phone", labelVi: "Số điện thoại", score: 10, level: "low", checked: true, signals: [] },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 15,
        level: "low",
        checked: true,
        signals: [],
      },
      organizer: { pillar: "organizer", labelVi: "Người tổ chức", score: 20, level: "low", checked: true, signals: [] },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 20,
        level: "low",
        checked: true,
        signals: [],
      },
    },
    signals: [],
    dosafe: { status: "ok", verdicts: [] },
    ai: { status: "skipped", decree93Gaps: [], recommendedChecksVi: [] },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-16T08:00:00.000Z",
  }

  return {
    report,
    subjectLabel: "Quỹ Áo Ấm Vùng Cao",
    phoneRawOrMasked: "0912345678",
    accountRawOrMasked: "19034567890123",
    bankName: "Techcombank",
    checkedAtIso: "2026-12-16T08:00:00.000Z",
  }
}

function installMockCanvas2D(blobResult: Blob | null = new Blob(["png"], { type: "image/png" })) {
  const mockCtx = new Proxy(
    {
      measureText: (text: string) => ({ width: text.length * 10 }),
    },
    {
      get(target, prop) {
        if (prop in target) return target[prop as keyof typeof target]
        return () => {}
      },
      set() {
        return true
      },
    }
  )

  HTMLCanvasElement.prototype.getContext = vi.fn(
    () => mockCtx as unknown as CanvasRenderingContext2D
  ) as unknown as HTMLCanvasElement["getContext"]
  HTMLCanvasElement.prototype.toBlob = vi.fn((cb) => cb(blobResult))
}

function setNavigatorShareMock(opts: {
  share?: (data?: ShareData) => Promise<void>
  canShare?: (data?: ShareData) => boolean
}) {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    writable: true,
    value: opts.share,
  })
  Object.defineProperty(navigator, "canShare", {
    configurable: true,
    writable: true,
    value: opts.canShare,
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  HTMLCanvasElement.prototype.getContext = originalGetContext
  HTMLCanvasElement.prototype.toBlob = originalToBlob
  if (originalShareDescriptor) {
    Object.defineProperty(navigator, "share", originalShareDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "share")
  }
  if (originalCanShareDescriptor) {
    Object.defineProperty(navigator, "canShare", originalCanShareDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "canShare")
  }
  vi.restoreAllMocks()
  restorePolyfills()
})

/** The export module loads through `import()`, so a click settles over several ticks. */
async function waitForExportIdle(button: HTMLButtonElement) {
  await vi.waitFor(async () => {
    await act(async () => {
      await Promise.resolve()
    })
    expect(button.disabled).toBe(false)
  })
}

const SRC = resolve(__dirname, "..", "..")

/** Every project file `entry` pulls into its initial bundle: static imports only, `import()` and types excluded. */
function staticallyReachable(entry: string): Set<string> {
  const seen = new Set([entry])
  for (const file of seen) {
    const sourceFile = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest)
    for (const node of sourceFile.statements) {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
      if (ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly) continue
      if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue
      const specifier = node.moduleSpecifier.text
      if (!specifier.startsWith("@/") && !specifier.startsWith(".")) continue
      const base = specifier.startsWith("@/") ? resolve(SRC, specifier.slice(2)) : resolve(dirname(file), specifier)
      const target = [".ts", ".tsx", "/index.ts", "/index.tsx"]
        .map((ext) => base + ext)
        .find((path) => existsSync(path))
      if (!target) throw new Error(`${file}: cannot resolve ${specifier}`)
      seen.add(target)
    }
  }
  return seen
}

describe("VerificationCardModal lazy canvas export chunk (DOS/Give#1795)", () => {
  it("keeps canvas-cards and verification-card-canvas out of the initial bundle, including transitive imports", () => {
    const reachable = staticallyReachable(resolve(__dirname, "VerificationCardModal.tsx"))

    expect(reachable).toContain(resolve(SRC, "lib/verification-card.ts"))
    expect(reachable).not.toContain(resolve(SRC, "lib/canvas-cards.ts"))
    expect(reachable).not.toContain(resolve(SRC, "lib/verification-card-canvas.ts"))
  })

  it.each(["focusin", "pointerover", "touchstart"])(
    "starts loading the canvas export module on %s, before any click",
    async (eventName) => {
      const moduleFactory = vi.fn(() => ({ renderVerificationCardPngBlob: vi.fn() }))
      vi.resetModules()
      vi.doMock("@/lib/verification-card-canvas", moduleFactory)

      try {
        const { VerificationCardModal: FreshModal } = await import("./VerificationCardModal")
        act(() => {
          root.render(
            createElement(FreshModal, {
              open: true,
              onOpenChange: () => {},
              cardInput: makeSampleCardInput(),
            })
          )
        })
        expect(moduleFactory).not.toHaveBeenCalled()

        act(() => {
          document.body
            .querySelector<HTMLButtonElement>("[data-download-card-png]")!
            .dispatchEvent(new Event(eventName, { bubbles: true }))
        })
        await vi.waitFor(() => expect(moduleFactory).toHaveBeenCalledTimes(1))
      } finally {
        vi.doUnmock("@/lib/verification-card-canvas")
        vi.resetModules()
      }
    }
  )

  it("falls back to SVG when the canvas chunk fails to load and retries cleanly on the next click", async () => {
    setNavigatorShareMock({ share: undefined, canShare: undefined })
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:https://give.vn/verify-retry")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const clickedDownloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push(this.download)
    })

    vi.resetModules()
    vi.doMock("@/lib/verification-card-canvas", () => {
      throw new Error("ChunkLoadError")
    })

    try {
      const { VerificationCardModal: FreshModal } = await import("./VerificationCardModal")
      act(() => {
        root.render(
          createElement(FreshModal, {
            open: true,
            onOpenChange: () => {},
            cardInput: makeSampleCardInput(),
          })
        )
      })

      const modal = document.body.querySelector("[data-verification-card-modal]")!
      const downloadBtn = modal.querySelector<HTMLButtonElement>("[data-download-card-png]")!

      await act(async () => {
        downloadBtn.click()
      })
      await waitForExportIdle(downloadBtn)
      expect(clickedDownloads).toEqual(["give-kiem-tra-an-toan-1x1.svg"])
      expect(modal.querySelector("[data-card-copy-status]")?.textContent).toContain("SVG")

      // Next click retries because the rejected promise was cleared from cache
      const renderPngSpy = vi.fn(async () => new Blob(["png"], { type: "image/png" }))
      vi.doMock("@/lib/verification-card-canvas", () => ({ renderVerificationCardPngBlob: renderPngSpy }))
      await act(async () => {
        downloadBtn.click()
      })
      await waitForExportIdle(downloadBtn)
      expect(renderPngSpy).toHaveBeenCalledTimes(1)
      expect(clickedDownloads).toEqual(["give-kiem-tra-an-toan-1x1.svg", "give-kiem-tra-an-toan-1x1.png"])
      expect(modal.querySelector("[data-card-copy-status]")?.textContent).toContain("Đã tải xuống ảnh PNG")
    } finally {
      vi.doUnmock("@/lib/verification-card-canvas")
      vi.resetModules()
    }
  })
})

describe("VerificationCardModal Firefox-safe download & mobile Web Share (DOS/Give#808)", () => {
  it("downloads PNG via DOM-attached hidden <a> on desktop and falls back cleanly to SVG when Canvas blob fails", async () => {
    setNavigatorShareMock({ share: undefined, canShare: undefined })
    installMockCanvas2D(new Blob(["png"], { type: "image/png" }))

    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:https://give.vn/verify-card")
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const clickedAnchors: Array<{ download: string; attached: boolean; display: string }> = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchors.push({
        download: this.download,
        attached: document.body.contains(this),
        display: this.style.display,
      })
    })

    act(() => {
      root.render(
        createElement(VerificationCardModal, {
          open: true,
          onOpenChange: () => {},
          cardInput: makeSampleCardInput(),
        })
      )
    })

    const modal = document.body.querySelector("[data-verification-card-modal]")!
    expect(modal.querySelector("[data-share-card-png]")).toBeNull()
    expect(modal.querySelectorAll(".btn-primary")).toHaveLength(1)

    const downloadBtn = modal.querySelector<HTMLButtonElement>("[data-download-card-png]")!
    expect(downloadBtn.className).toContain("min-h-11")
    expect(downloadBtn.textContent).toContain("Tải ảnh PNG")

    await act(async () => {
      downloadBtn.click()
    })
    await waitForExportIdle(downloadBtn)

    expect(createUrlSpy).toHaveBeenCalledTimes(1)
    expect(revokeUrlSpy).not.toHaveBeenCalled()
    expect(clickedAnchors).toEqual([{ download: "give-kiem-tra-an-toan-1x1.png", attached: true, display: "none" }])
    expect(document.body.querySelector("a[download]")).toBeNull()
    expect(modal.querySelector("[data-card-copy-status]")?.textContent).toContain("Đã tải xuống ảnh PNG")

    // Simulate Canvas PNG encoding failure -> falls back to Firefox-safe SVG download
    installMockCanvas2D(null)
    await act(async () => {
      downloadBtn.click()
    })
    await waitForExportIdle(downloadBtn)
    expect(clickedAnchors[1]).toEqual({ download: "give-kiem-tra-an-toan-1x1.svg", attached: true, display: "none" })
    expect(modal.querySelector("[data-card-copy-status]")?.textContent).toContain("SVG")
  })

  it("exposes 1-tap 'Chia sẻ / Lưu ảnh' on Web Share Level 2 mobile browsers with AbortError safety and fallback download", async () => {
    installMockCanvas2D(new Blob(["png"], { type: "image/png" }))
    const shareSpy = vi.fn<(data?: ShareData) => Promise<void>>(async () => {})
    const canShareSpy = vi.fn((data?: ShareData) => Boolean(data?.files?.length))
    setNavigatorShareMock({ share: shareSpy, canShare: canShareSpy })

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:https://give.vn/verify-fallback")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const clickedDownloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push(this.download)
    })

    act(() => {
      root.render(
        createElement(VerificationCardModal, {
          open: true,
          onOpenChange: () => {},
          cardInput: makeSampleCardInput(),
        })
      )
    })

    const modal = document.body.querySelector("[data-verification-card-modal]")!
    expect(modal.querySelectorAll(".btn-primary")).toHaveLength(1)

    const shareBtn = modal.querySelector<HTMLButtonElement>("[data-share-card-png]")!
    const downloadBtn = modal.querySelector<HTMLButtonElement>("[data-download-card-png]")!
    expect(shareBtn.textContent).toContain("Chia sẻ / Lưu ảnh")
    expect(shareBtn.className).toContain("btn-primary")
    expect(shareBtn.className).toContain("min-h-11")
    expect(downloadBtn.className).toContain("btn-secondary")
    expect(downloadBtn.className).toContain("min-h-11")

    // 1-tap native file share
    await act(async () => {
      shareBtn.click()
    })
    await waitForExportIdle(shareBtn)
    expect(shareSpy).toHaveBeenCalledTimes(1)
    expect(shareSpy.mock.calls[0]?.[0]?.files?.[0]?.name).toBe("give-kiem-tra-an-toan-1x1.png")
    expect(clickedDownloads).toHaveLength(0)

    // Dismissing native share sheet (AbortError) produces zero fallback download
    shareSpy.mockRejectedValueOnce(new DOMException("User cancelled", "AbortError"))
    await act(async () => {
      shareBtn.click()
    })
    await waitForExportIdle(shareBtn)
    expect(clickedDownloads).toHaveLength(0)

    // Non-abort share error falls back seamlessly to Firefox-safe PNG download
    shareSpy.mockRejectedValueOnce(new DOMException("Expired activation", "NotAllowedError"))
    await act(async () => {
      shareBtn.click()
    })
    await waitForExportIdle(shareBtn)
    expect(clickedDownloads).toEqual(["give-kiem-tra-an-toan-1x1.png"])
  })

  it("renders neutral grey 'Chưa đủ dữ liệu để kết luận' preview and captions for unverified/insufficient reports, never green 'Rủi ro thấp' (DOS/Give#1039)", () => {
    setNavigatorShareMock({ share: undefined, canShare: undefined })

    // makeSampleCardInput() has low riskLevel but zero verified platform signals -> neutral safety rule applies
    act(() => {
      root.render(
        createElement(VerificationCardModal, {
          open: true,
          onOpenChange: () => {},
          cardInput: makeSampleCardInput(),
        })
      )
    })

    const modal = document.body.querySelector("[data-verification-card-modal]")!
    expect(modal.getAttribute("data-card-verdict-tone")).toBe("neutral")

    // Modal header badge wraps cleanly inside min-w-0 containers on narrow phones (DOS/Give#1310)
    const header = modal.querySelector('[data-slot="dialog-header"]')!
    expect(header.className.split(/\s+/)).toContain("min-w-0")
    const modalBadge = Array.from(header.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Nghị định 13 · Xử lý 100% trên trình duyệt")
    )
    expect(modalBadge).toBeDefined()
    expect(modalBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(modalBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(modalBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const previewImg = modal.querySelector<HTMLImageElement>("img[data-verification-card-preview]")!
    expect(previewImg.getAttribute("data-card-verdict-tone")).toBe("neutral")
    expect(previewImg.alt).toContain("Chưa đủ dữ liệu để kết luận")
    expect(previewImg.alt).not.toContain("Rủi ro thấp")

    const decodedSvg = decodeURIComponent(previewImg.src.replace(/^data:image\/svg\+xml;charset=utf-8,/, ""))
    expect(decodedSvg).toContain("Chưa đủ dữ liệu để kết luận")
    expect(decodedSvg).not.toContain("Rủi ro thấp")
    expect(decodedSvg).toContain('<rect x="0" y="0" width="1080" height="14" fill="#A3AAB8" />')

    const captionPreview = modal.querySelector("[data-card-caption-preview]")?.textContent ?? ""
    expect(captionPreview).toContain("Chưa đủ dữ liệu để kết luận")
    expect(captionPreview).not.toContain("Rủi ro thấp")
  })
})

describe("VerificationCardModal Give v102E platform/completeness badges & plain-Vietnamese captions (DOS/Give#1386)", () => {
  it("displays v101 platform/masked-domain and completeness % badges with Badge wrap, toggles 9:16, and copies plain-Vietnamese Zalo & Facebook captions with give.vn/kiem-tra and zero raw PII or jargon", async () => {
    setNavigatorShareMock({ share: undefined, canShare: undefined })
    const writeTextMock = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    const base = makeSampleCardInput()
    const enrichedInput: VerificationCardInput = {
      ...base,
      bankName: "Techcombank (BIN 970407)",
      report: {
        ...base.report,
        overallScore: 76,
        riskLevel: "critical",
        trustLabelVi: "Phát hiện tín hiệu rủi ro cao",
        summaryVi: "DOS Claw phát hiện cảnh báo trên DOSafe cho STK 19034567890123 và SĐT 0912345678.",
        linkInspection: {
          urlMasked: "https://threads.net/@charity?phone=0912345678&token=secret",
          platform: "threads",
          platformLabelVi: "Threads",
          domain: "www.threads.net",
          isHttps: true,
          isShortener: false,
          fetchStatus: "fetched",
          fetchNoteVi: "Đã đọc bài viết",
          extractedPhoneCount: 1,
          extractedBankAccountCount: 1,
        },
        completeness: {
          score: 84,
          providedCount: 5,
          missingFactsVi: [],
        },
        ai: {
          status: "ok",
          decree93Gaps: ["Thiếu xác nhận địa phương"],
          scamIndicatorsVi: ["AI Vision phát hiện dấu hiệu chỉnh sửa ảnh biên nhận (email fake@scam.vn)."],
          recommendedChecksVi: ["Kiểm tra trực tiếp sao kê ngân hàng."],
        },
      },
    }

    act(() => {
      root.render(
        createElement(VerificationCardModal, {
          open: true,
          onOpenChange: () => {},
          cardInput: enrichedInput,
        })
      )
    })

    const modal = document.body.querySelector("[data-verification-card-modal]")!
    const platformBadge = modal.querySelector("[data-card-platform-badge]")!
    const completenessBadge = modal.querySelector("[data-card-completeness-badge]")!

    expect(platformBadge.textContent).toBe("Threads · threads.net")
    expect(completenessBadge.textContent).toBe("Đủ thông tin: 84%")
    // Verify Badge wrap classes + min-w-0 parent
    for (const badge of [platformBadge, completenessBadge]) {
      expect(badge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
      expect(badge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "max-w-full", "whitespace-normal"])
      )
    }

    // Switch format to Story 9:16 and confirm preview SVG updates with v101 context & give.vn/kiem-tra
    const storyBtn = modal.querySelector<HTMLButtonElement>('[data-card-format="story_9x16"]')!
    act(() => {
      storyBtn.click()
    })
    const previewImg = modal.querySelector<HTMLImageElement>("img[data-verification-card-preview]")!
    const decodedStorySvg = decodeURIComponent(previewImg.src.replace(/^data:image\/svg\+xml;charset=utf-8,/, ""))
    expect(decodedStorySvg).toContain('viewBox="0 0 1080 1920"')
    expect(decodedStorySvg).toContain("Threads · threads.net")
    expect(decodedStorySvg).toContain("Đủ thông tin: 84%")
    expect(decodedStorySvg).toContain("give.vn/kiem-tra")
    expect(decodedStorySvg).not.toMatch(/DOSafe|DOS\s*Claw|AI\s*Vision|\bNAPAS\b|\bBIN\b|4\s*lớp/i)

    // Copy Zalo caption
    const copyZaloBtn = modal.querySelector<HTMLButtonElement>("[data-copy-zalo-caption]")!
    await act(async () => {
      copyZaloBtn.click()
    })
    expect(copyZaloBtn.hasAttribute("data-copied")).toBe(true)
    const copiedZalo = writeTextMock.mock.calls[0]?.[0] ?? ""
    expect(copiedZalo).toContain("Threads (threads.net)")
    expect(copiedZalo).toContain("84%")
    expect(copiedZalo).toContain("https://give.vn/kiem-tra")
    expect(copiedZalo).toContain("Give không giữ tiền")
    expect(copiedZalo).toContain("09****678")
    expect(copiedZalo).toContain("****0123")
    expect(copiedZalo).not.toContain("0912345678")
    expect(copiedZalo).not.toContain("19034567890123")
    expect(copiedZalo).not.toContain("fake@scam.vn")
    expect(copiedZalo).not.toContain("?phone=")
    expect(copiedZalo).not.toMatch(/DOSafe|DOS\s*Claw|AI\s*Vision|\bNAPAS\b|\bBIN\b|4\s*lớp/i)

    // Copy Facebook caption and confirm preview switches to Facebook caption
    const copyFbBtn = modal.querySelector<HTMLButtonElement>("[data-copy-facebook-caption]")!
    await act(async () => {
      copyFbBtn.click()
    })
    expect(copyFbBtn.hasAttribute("data-copied")).toBe(true)
    const copiedFb = writeTextMock.mock.calls[1]?.[0] ?? ""
    expect(copiedFb).toContain("Threads (threads.net)")
    expect(copiedFb).toContain("Độ đầy đủ thông tin: 84%")
    expect(copiedFb).toContain("https://give.vn/kiem-tra")
    expect(copiedFb).toContain("Give không giữ tiền")
    expect(copiedFb).not.toContain("0912345678")
    expect(copiedFb).not.toContain("19034567890123")
    expect(copiedFb).not.toContain("fake@scam.vn")
    expect(copiedFb).not.toMatch(/DOSafe|DOS\s*Claw|AI\s*Vision|\bNAPAS\b|\bBIN\b|4\s*lớp/i)

    expect(modal.querySelector("[data-card-caption-preview]")?.textContent).toBe(copiedFb)
    expect(modal.querySelector("[data-card-copy-status]")?.textContent).toContain("Đã sao chép bài đăng Facebook")
  })

  it("enforces zero-false-green in modal preview and badges for login_wall and SSRF-blocked reports", () => {
    setNavigatorShareMock({ share: undefined, canShare: undefined })
    const base = makeSampleCardInput()
    const blockedInput: VerificationCardInput = {
      ...base,
      report: {
        ...base.report,
        pillars: {
          ...base.report.pillars,
          organizer: {
            pillar: "organizer",
            labelVi: "Người tổ chức",
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "organizer-verified",
                pillar: "organizer",
                severity: "pass",
                titleVi: "Đã xác minh",
                detailVi: "OK",
                source: "give_db",
              },
            ],
          },
        },
        linkInspection: {
          urlMasked: "https://internal.example.org/admin",
          platform: "website",
          platformLabelVi: "Trang web",
          domain: "internal.example.org",
          isHttps: true,
          isShortener: false,
          fetchStatus: "blocked",
          fetchNoteVi: "Bị chặn truy cập",
          extractedPhoneCount: 0,
          extractedBankAccountCount: 0,
        },
        completeness: {
          score: 80,
          providedCount: 4,
          missingFactsVi: [],
        },
      },
    }

    act(() => {
      root.render(
        createElement(VerificationCardModal, {
          open: true,
          onOpenChange: () => {},
          cardInput: blockedInput,
        })
      )
    })

    const modal = document.body.querySelector("[data-verification-card-modal]")!
    expect(modal.getAttribute("data-card-verdict-tone")).toBe("warning")
    expect(modal.getAttribute("data-card-verdict-tone")).not.toBe("safe")

    const previewImg = modal.querySelector<HTMLImageElement>("img[data-verification-card-preview]")!
    const decodedSvg = decodeURIComponent(previewImg.src.replace(/^data:image\/svg\+xml;charset=utf-8,/, ""))
    expect(decodedSvg).not.toContain("Rủi ro thấp")
    expect(decodedSvg).not.toContain('<rect x="0" y="0" width="1080" height="14" fill="#34D399" />')
  })
})
