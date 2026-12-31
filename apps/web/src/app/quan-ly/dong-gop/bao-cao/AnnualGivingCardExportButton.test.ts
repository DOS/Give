// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const buildAnnualGivingCardModelMock = vi.hoisted(() => vi.fn())
const renderAnnualGivingCardCanvasMock = vi.hoisted(() => vi.fn(() => true))
const waitForCanvasFontsMock = vi.hoisted(() => vi.fn(async () => {}))
const shareOrDownloadCanvasPngMock = vi.hoisted(() => vi.fn(async () => "downloaded" as const))
const toastMock = vi.hoisted(() => vi.fn())

vi.mock("@/lib/annual-giving-card-canvas", async (original) => {
  const real = await original<typeof import("@/lib/annual-giving-card-canvas")>()
  buildAnnualGivingCardModelMock.mockImplementation(real.buildAnnualGivingCardModel)
  return {
    ...real,
    buildAnnualGivingCardModel: buildAnnualGivingCardModelMock,
    renderAnnualGivingCardCanvas: renderAnnualGivingCardCanvasMock,
  }
})

vi.mock("@/lib/canvas-cards", async (original) => {
  const real = await original<typeof import("@/lib/canvas-cards")>()
  return {
    ...real,
    waitForCanvasFonts: waitForCanvasFontsMock,
    shareOrDownloadCanvasPng: shareOrDownloadCanvasPngMock,
  }
})

vi.mock("@/components/ui/Toast", () => ({
  toast: toastMock,
}))

const {
  ANNUAL_GIVING_CARD_MODAL_DISCLAIMER,
  ANNUAL_GIVING_CARD_SHOW_AMOUNT_LABEL,
  ANNUAL_GIVING_CARD_SHOW_NAME_LABEL,
  AnnualGivingCardErrorBoundary,
  AnnualGivingCardExportButton,
} = await import("./AnnualGivingCardExportButton")

const SAMPLE_INPUT = {
  year: 2026,
  donorDisplayName: "Nguyễn Minh Anh",
  totalConfirmedVnd: 1_500_000,
  totalConfirmedCount: 4,
  uniqueCampaignCount: 3,
  charityTotalVnd: 1_200_000,
  charityCount: 2,
  charityCampaignCount: 2,
  backingTotalVnd: 300_000,
  backingCount: 2,
  backingCampaignCount: 1,
  hasRewardBacking: true,
  isTruncated: false,
  scannedRows: 4,
  maxRows: 5000,
  origin: "https://give.vn",
}

let container: HTMLDivElement | null = null
let root: Root | null = null

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  buildAnnualGivingCardModelMock.mockClear()
  renderAnnualGivingCardCanvasMock.mockClear()
  renderAnnualGivingCardCanvasMock.mockReturnValue(true)
  waitForCanvasFontsMock.mockClear()
  shareOrDownloadCanvasPngMock.mockClear()
  shareOrDownloadCanvasPngMock.mockResolvedValue("downloaded")
  toastMock.mockClear()

  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  if (root) {
    await act(async () => {
      root!.unmount()
    })
  }
  container?.remove()
  document.body.innerHTML = ""
  root = null
  container = null
})

async function waitForInAct(assertion: () => void, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() < deadline) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    try {
      assertion()
      return
    } catch (error) {
      lastError = error
    }
  }
  throw lastError ?? new Error("Timed out waiting for assertion")
}

describe("AnnualGivingCardExportButton (Give v124C, DOS/Give#1649)", () => {
  it("uses semantic tokens only, zero U+2014 em-dashes, zero storage APIs, and .catch(() => {}) on preloads", () => {
    const source = readFileSync(resolve(__dirname, "AnnualGivingCardExportButton.tsx"), "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/\b(?:localStorage|sessionStorage)\b/)
    expect(source).not.toContain("document.cookie")
    expect(source).toContain(".catch(() => {})")
    expect(source).toContain('import("@/lib/annual-giving-card-canvas")')
    expect(source).toContain('import("@/lib/canvas-cards")')
    // No raw Tailwind palette classes (semantic tokens only).
    expect(source).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|emerald|green|amber|orange|red|blue|indigo|purple)-\d{2,3}\b/
    )
  })

  it("renders a min-h-11 print:hidden button without mounting modal or Canvas before click", () => {
    const html = renderToStaticMarkup(createElement(AnnualGivingCardExportButton, { input: SAMPLE_INPUT }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const button = doc.querySelector<HTMLButtonElement>("[data-export-annual-giving-card]")
    expect(button).not.toBeNull()
    expect(button!.className).toContain("min-h-11")
    expect(button!.className).toContain("print:hidden")
    expect(button!.textContent).toContain("Thẻ hành trình năm 2026")
    expect(doc.querySelector("[data-annual-card-toggle-amount]")).toBeNull()
    expect(doc.querySelector("canvas")).toBeNull()
  })

  it("defaults both Decree 13 privacy toggles to OFF, lazy-loads Canvas, and resets toggles on close & year change", async () => {
    await act(async () => {
      root!.render(createElement(AnnualGivingCardExportButton, { input: SAMPLE_INPUT }))
    })
    expect(buildAnnualGivingCardModelMock).not.toHaveBeenCalled()

    const trigger = container!.querySelector<HTMLButtonElement>("[data-export-annual-giving-card]")!
    await act(async () => {
      trigger.click()
    })
    await waitForInAct(() => {
      expect(document.querySelector("[data-annual-card-qr-summary]")).not.toBeNull()
    })

    const amountToggle = document.querySelector<HTMLButtonElement>("[data-annual-card-toggle-amount]")!
    const nameToggle = document.querySelector<HTMLButtonElement>("[data-annual-card-toggle-name]")!
    expect(amountToggle.getAttribute("aria-checked")).toBe("false")
    expect(nameToggle.getAttribute("aria-checked")).toBe("false")
    expect(document.body.textContent).toContain(ANNUAL_GIVING_CARD_SHOW_AMOUNT_LABEL)
    expect(document.body.textContent).toContain(ANNUAL_GIVING_CARD_SHOW_NAME_LABEL)
    expect(document.body.textContent).toContain(ANNUAL_GIVING_CARD_MODAL_DISCLAIMER)
    expect(document.querySelector("[data-annual-card-qr-summary]")?.textContent).toContain("give.vn/minh-bach")

    expect(buildAnnualGivingCardModelMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ year: 2026, origin: "https://give.vn" }),
      { showAmount: false, showDonorName: false }
    )

    // Opt in to both toggles.
    await act(async () => {
      amountToggle.click()
    })
    await act(async () => {
      nameToggle.click()
    })
    expect(amountToggle.getAttribute("aria-checked")).toBe("true")
    expect(nameToggle.getAttribute("aria-checked")).toBe("true")
    expect(buildAnnualGivingCardModelMock).toHaveBeenLastCalledWith(expect.objectContaining({ year: 2026 }), {
      showAmount: true,
      showDonorName: true,
    })

    // Changing year resets both toggles to OFF in memory AND round-tripping back keeps them OFF.
    await act(async () => {
      root!.render(createElement(AnnualGivingCardExportButton, { input: { ...SAMPLE_INPUT, year: 2025 } }))
    })
    expect(amountToggle.getAttribute("aria-checked")).toBe("false")
    expect(nameToggle.getAttribute("aria-checked")).toBe("false")

    await act(async () => {
      root!.render(createElement(AnnualGivingCardExportButton, { input: { ...SAMPLE_INPUT, year: 2026 } }))
    })
    expect(amountToggle.getAttribute("aria-checked")).toBe("false")
    expect(nameToggle.getAttribute("aria-checked")).toBe("false")

    // Turn back on, close modal, re-open -> both MUST be OFF again.
    await act(async () => {
      amountToggle.click()
      nameToggle.click()
    })
    const closeBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Đóng"]')!
    await act(async () => {
      closeBtn.click()
    })
    await act(async () => {
      trigger.click()
    })
    await waitForInAct(() => {
      expect(document.querySelector("[data-annual-card-toggle-amount]")).not.toBeNull()
    })
    expect(
      document.querySelector<HTMLButtonElement>("[data-annual-card-toggle-amount]")?.getAttribute("aria-checked")
    ).toBe("false")
    expect(
      document.querySelector<HTMLButtonElement>("[data-annual-card-toggle-name]")?.getAttribute("aria-checked")
    ).toBe("false")
  })

  it("exports a 1080x1080 PNG on download click with public QR and announces status", async () => {
    await act(async () => {
      root!.render(createElement(AnnualGivingCardExportButton, { input: SAMPLE_INPUT }))
    })
    await act(async () => {
      container!.querySelector<HTMLButtonElement>("[data-export-annual-giving-card]")!.click()
    })
    await waitForInAct(() => {
      expect(document.querySelector("[data-annual-card-qr-summary]")).not.toBeNull()
    })

    const downloadBtn = document.querySelector<HTMLButtonElement>("[data-annual-card-download]")!
    await act(async () => {
      downloadBtn.click()
    })
    await waitForInAct(() => {
      expect(shareOrDownloadCanvasPngMock).toHaveBeenCalled()
    })

    expect(waitForCanvasFontsMock).toHaveBeenCalled()
    expect(renderAnnualGivingCardCanvasMock).toHaveBeenCalled()
    expect(shareOrDownloadCanvasPngMock).toHaveBeenCalledWith(
      expect.any(HTMLCanvasElement),
      expect.objectContaining({
        filename: "give-hanh-trinh-se-chia-2026.png",
        title: "Thẻ hành trình sẻ chia năm 2026",
        preferShare: false,
      })
    )
    expect(document.querySelector("[data-annual-card-status]")?.textContent).toContain(
      "give-hanh-trinh-se-chia-2026.png"
    )
    expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ tone: "success" }))
  })

  it("renders a role=alert recovery message inside AnnualGivingCardErrorBoundary", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    function Boom(): never {
      throw new Error("chunk failed")
    }
    try {
      await act(async () => {
        root!.render(createElement(AnnualGivingCardErrorBoundary, null, createElement(Boom)))
      })
      const alert = container!.querySelector<HTMLElement>("[data-annual-giving-card-error]")
      expect(alert).not.toBeNull()
      expect(alert!.getAttribute("role")).toBe("alert")
    } finally {
      spy.mockRestore()
    }
  })
})
