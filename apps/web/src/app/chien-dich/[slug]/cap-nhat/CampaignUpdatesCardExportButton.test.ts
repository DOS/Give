// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import * as updatesCanvas from "@/lib/campaign-updates-card-canvas"
import * as canvasCards from "@/lib/canvas-cards"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CAMPAIGN_UPDATES_CARD_BUTTON_LABEL, CampaignUpdatesCardExportButton } from "./CampaignUpdatesCardExportButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
let gtag: ReturnType<typeof vi.fn>

function defaultInput(
  overrides: Partial<updatesCanvas.CampaignUpdatesCardInput> = {}
): updatesCanvas.CampaignUpdatesCardInput {
  return {
    campaignTitle: "Xây trường Bản Mây",
    slug: "xay-truong-ban-may",
    campaignType: "give",
    statusLabel: "Đang gây quỹ",
    isPrelaunch: false,
    organizerName: "Quỹ Ánh Sáng Vùng Cao",
    organizerVerified: true,
    organizerKindLabel: "Tổ chức gây quỹ",
    moneyStatus: "available",
    asset: "VND",
    goalAmount: 100_000_000,
    raisedVnd: 60_000_000,
    goalProgressPercent: 60,
    disbursedVnd: 30_000_000,
    supportersCount: 118,
    evidenceCount: 6,
    unexplainedOutCount: 0,
    lastStatementAtText: "16/11/2026",
    milestoneTotalCount: 2,
    milestoneReachedCount: 1,
    milestoneDisbursedCount: 1,
    nextMilestoneTitle: "Lợp mái và bàn ghế",
    nextMilestoneFundingPercent: 60,
    publishedUpdatesCount: 4,
    latestPublishedAtText: "15/11/2026",
    origin: "https://give.vn",
    ...overrides,
  }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  clearToasts()
  window.history.replaceState({}, "", "/chien-dich/xay-truong-ban-may/cap-nhat")
  gtag = vi.fn()
  window.gtag = gtag as unknown as typeof window.gtag
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  clearToasts()
  delete window.gtag
  vi.restoreAllMocks()
  restorePolyfills()
})

function mount(input = defaultInput()) {
  act(() => {
    root.render(createElement(CampaignUpdatesCardExportButton, { input }))
  })
  return {
    button: container.querySelector<HTMLButtonElement>("[data-export-campaign-updates-card]")!,
    status: container.querySelector<HTMLElement>("[data-campaign-updates-card-status]")!,
  }
}

async function click(button: HTMLButtonElement) {
  await act(async () => button.click())
}

describe("CampaignUpdatesCardExportButton (Give v119E, DOS/Give#1592)", () => {
  it("renders a secondary min-h-11 print:hidden button with aria-live status and semantic tokens only", () => {
    const { button, status } = mount()
    expect(button.textContent).toBe(CAMPAIGN_UPDATES_CARD_BUTTON_LABEL)
    expect(button.className).toContain("btn-secondary")
    expect(button.className).toContain("min-h-11")
    expect(button.className).toContain("print:hidden")
    expect(container.querySelector(".btn-primary")).toBeNull()
    expect(status.getAttribute("role")).toBe("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.getAttribute("aria-atomic")).toBe("true")
    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
    expect(container.textContent).not.toContain("\u2014")
  })

  it("lazy-loads canvas helpers via dynamic import() and guards document before AND after waitForCanvasFonts()", () => {
    const source = readFileSync(resolve(__dirname, "./CampaignUpdatesCardExportButton.tsx"), "utf8")
    expect(source).toMatch(/^"use client"/m)
    expect(source).not.toMatch(
      /^import\s+(?!type\b).*from\s+["']@\/lib\/(?:canvas-cards|campaign-updates-card-canvas)["']/m
    )
    expect(source).toContain('import("@/lib/canvas-cards")')
    expect(source).toContain('import("@/lib/campaign-updates-card-canvas")')
    const guardMatches = source.match(/typeof document === "undefined"/g) ?? []
    expect(guardMatches.length).toBeGreaterThanOrEqual(2)
    expect(source.indexOf("await waitForCanvasFonts()")).toBeGreaterThan(
      source.indexOf('typeof document === "undefined"')
    )
    expect(source.lastIndexOf('typeof document === "undefined"')).toBeGreaterThan(
      source.indexOf("await waitForCanvasFonts()")
    )
    expect(source).not.toContain("\u2014")
  })

  it("exports 1080x1080 PNG on download with zero network requests and records GA4 share_click", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const render = vi.spyOn(updatesCanvas, "renderCampaignUpdatesCardCanvas").mockReturnValue(true)
    const share = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    const { button, status } = mount()
    await click(button)

    expect(render).toHaveBeenCalledTimes(1)
    expect(share.mock.calls[0]?.[1]).toMatchObject({
      filename: "give-tien-do-xay-truong-ban-may.png",
      preferShare: true,
    })
    expect(status.textContent).toContain("Đã tải thẻ tiến độ PNG")
    expect(gtag).toHaveBeenCalledExactlyOnceWith("event", "share_click", { channel: "copy", surface: "campaign" })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("tracks native share and stays silent when the user cancels", async () => {
    vi.spyOn(updatesCanvas, "renderCampaignUpdatesCardCanvas").mockReturnValue(true)
    vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValueOnce("shared").mockResolvedValueOnce("aborted")

    const { button, status } = mount()
    await click(button)
    expect(status.textContent).toContain("Đã mở bảng chia sẻ")
    expect(gtag).toHaveBeenCalledExactlyOnceWith("event", "share_click", { channel: "native", surface: "campaign" })

    await click(button)
    expect(status.textContent).toBe("")
    expect(gtag).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(false)
  })

  it("fails closed on invalid slug, render failure, encode failure, and thrown errors", async () => {
    const render = vi
      .spyOn(updatesCanvas, "renderCampaignUpdatesCardCanvas")
      .mockReturnValueOnce(false)
      .mockReturnValue(true)
    const share = vi
      .spyOn(canvasCards, "shareOrDownloadCanvasPng")
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("boom"))

    const badSlug = mount(defaultInput({ slug: "INVALID_SLUG" }))
    await click(badSlug.button)
    expect(badSlug.status.textContent).toContain("Không tạo được thẻ tiến độ PNG")
    expect(render).not.toHaveBeenCalled()
    expect(gtag).not.toHaveBeenCalled()

    const valid = mount()
    for (let i = 0; i < 3; i++) {
      await click(valid.button)
      expect(valid.status.textContent).toContain("Không tạo được thẻ tiến độ PNG")
      expect(valid.button.disabled).toBe(false)
    }
    expect(render).toHaveBeenCalledTimes(3)
    expect(share).toHaveBeenCalledTimes(2)
    expect(gtag).not.toHaveBeenCalled()
  })

  it("prevents rapid double-clicks via busyRef and ignores completions after unmount", async () => {
    let fontsReady = () => {}
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockReturnValue(new Promise<void>((done) => (fontsReady = done)))
    vi.spyOn(updatesCanvas, "renderCampaignUpdatesCardCanvas").mockReturnValue(true)
    const share = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    const { button } = mount()
    await act(async () => {
      button.click()
      button.click()
    })
    expect(button.disabled).toBe(true)
    expect(button.getAttribute("aria-busy")).toBe("true")
    await act(async () => fontsReady())
    expect(share).toHaveBeenCalledTimes(1)

    let fontsReadyAfterUnmount = () => {}
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockReturnValue(
      new Promise<void>((done) => (fontsReadyAfterUnmount = done))
    )
    share.mockClear()
    gtag.mockClear()
    await act(async () => button.click())
    act(() => root.unmount())
    await act(async () => fontsReadyAfterUnmount())
    expect(share).not.toHaveBeenCalled()
    expect(gtag).not.toHaveBeenCalled()
  })

  it("handles undefined document safely both before and after waitForCanvasFonts()", async () => {
    const originalDoc = globalThis.document
    const { button, status } = mount()

    // Before waitForCanvasFonts
    vi.stubGlobal("document", undefined)
    try {
      await act(async () => {
        button.click()
      })
    } finally {
      vi.stubGlobal("document", originalDoc)
    }
    expect(status.textContent).toContain("không hỗ trợ tạo thẻ tiến độ PNG")
    expect(gtag).not.toHaveBeenCalled()

    // After waitForCanvasFonts resolves
    let fontsReady = () => {}
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockReturnValue(new Promise<void>((done) => (fontsReady = done)))
    const render = vi.spyOn(updatesCanvas, "renderCampaignUpdatesCardCanvas")
    await act(async () => {
      button.click()
    })
    vi.stubGlobal("document", undefined)
    try {
      await act(async () => fontsReady())
    } finally {
      vi.stubGlobal("document", originalDoc)
    }
    expect(render).not.toHaveBeenCalled()
    expect(status.textContent).toContain("không hỗ trợ tạo thẻ tiến độ PNG")
    expect(gtag).not.toHaveBeenCalled()
  })
})
