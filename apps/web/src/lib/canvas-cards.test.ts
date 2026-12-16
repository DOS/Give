import { afterEach, describe, expect, it, vi } from "vitest"

import {
  canvasToPngBlob,
  exportCanvasPng,
  renderPosterCanvas,
  renderThankYouCanvas,
  resolveCanvasSansFont,
  shareOrDownloadCanvasPng,
} from "./canvas-cards"
import { encodeQrMatrix, type CampaignPosterData, type ThankYouCardModel } from "./viral-sharing"

function mockCanvas() {
  const fonts: string[] = []
  let currentFont = ""
  const ctx = {
    get font() {
      return currentFont
    },
    set font(value: string) {
      currentFont = value
      fonts.push(value)
    },
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    textAlign: "left",
    textBaseline: "top",
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
  } as unknown as CanvasRenderingContext2D

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement

  return { canvas, fonts }
}

const POSTER_DATA: CampaignPosterData = {
  campaignId: "33333333-3333-4333-8333-333333333333",
  slug: "xay-truong-ban-may",
  path: "/chien-dich/xay-truong-ban-may",
  origin: "https://give.vn",
  type: "give",
  typeBadge: "Từ thiện",
  title: "Xây trường Bản Mây",
  organizerName: "Quỹ Bản Mây",
  organizerVerified: true,
  raisedText: "40.000.000 ₫",
  raisedLabel: "Đã nhận",
  goalText: "Mục tiêu 100.000.000 ₫",
  percent: 40,
  showProgressBar: true,
  verifiedStatementBadge: "Sao kê đối chiếu ngân hàng",
  vietQr: null,
}

const THANK_YOU_MODEL: ThankYouCardModel = {
  headline: "Tôi đã chung tay",
  typeBadge: "Từ thiện",
  donorName: "Nguyễn Minh",
  campaignTitle: "Xây trường Bản Mây",
  amountCaption: "Khoản đóng góp đã đối soát sao kê",
  amountText: "500.000 ₫",
  referenceCode: "GVABCDEFG",
  dateText: "20/11/2026",
  footerText: "give.vn · Sao kê đối chiếu ngân hàng · Give không giữ tiền",
  statementUrlText: "give.vn/chien-dich/xay-truong-ban-may/sao-ke",
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("canvas-cards computed font resolution (DOS/Give#313, #331)", () => {
  it("falls back safely to SANS_FONT in Node/SSR when document or getComputedStyle is absent", () => {
    expect(resolveCanvasSansFont()).toContain('"Be Vietnam Pro"')

    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal("getComputedStyle", () => ({ fontFamily: "   " }))
    expect(resolveCanvasSansFont()).toContain('"Be Vietnam Pro"')

    vi.stubGlobal("getComputedStyle", () => {
      throw new Error("computed style unavailable")
    })
    expect(resolveCanvasSansFont()).toContain('"Be Vietnam Pro"')
  })

  it("resolves document.body computed fontFamily at draw time for posters and thank-you cards", () => {
    const computedFamily = '"__Be_Vietnam_Pro_abc123", "__Be_Vietnam_Pro_Fallback_abc123", sans-serif'
    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal(
      "getComputedStyle",
      vi.fn(() => ({ fontFamily: computedFamily }))
    )

    expect(resolveCanvasSansFont()).toBe(computedFamily)

    const poster = mockCanvas()
    renderPosterCanvas(poster.canvas, POSTER_DATA, "square", "https://give.vn/chien-dich/xay-truong-ban-may")
    expect(poster.fonts.length).toBeGreaterThan(0)
    expect(poster.fonts.every((f) => f.includes(computedFamily))).toBe(true)

    const vietQrPosterData: CampaignPosterData = {
      ...POSTER_DATA,
      vietQr: {
        bankName: "Vietcombank",
        maskedAccount: "•••• 5678",
        qr: encodeQrMatrix(
          "00020101021138570010A00000072701270006970436011300110123456780208QRIBFTTA53037045802VN6304ABCD"
        ),
      },
    }
    for (const format of ["story", "square"] as const) {
      const qrPoster = mockCanvas()
      renderPosterCanvas(qrPoster.canvas, vietQrPosterData, format, "https://give.vn/chien-dich/xay-truong-ban-may")
      expect(qrPoster.fonts.length).toBeGreaterThan(0)
      expect(qrPoster.fonts.every((f) => f.includes(computedFamily))).toBe(true)
    }

    const thankYou = mockCanvas()
    renderThankYouCanvas(thankYou.canvas, THANK_YOU_MODEL)
    const sansFonts = thankYou.fonts.filter((f) => !f.includes("ui-monospace"))
    const monoFonts = thankYou.fonts.filter((f) => f.includes("ui-monospace"))
    expect(sansFonts.length).toBeGreaterThan(0)
    expect(sansFonts.every((f) => f.includes(computedFamily))).toBe(true)
    expect(monoFonts).toHaveLength(1)
  })

  it("encodes PNG Blobs, attaches hidden download links for Firefox safety, and supports Web Share Level 2 (DOS/Give#808)", async () => {
    const nullCanvas = {
      toBlob: (cb: BlobCallback) => cb(null),
    } as unknown as HTMLCanvasElement

    expect(await canvasToPngBlob(nullCanvas)).toBeNull()
    expect(await exportCanvasPng(nullCanvas, "empty.png")).toBe(false)
    expect(await shareOrDownloadCanvasPng(nullCanvas, { filename: "empty.png" })).toBeNull()

    const pngBlob = new Blob(["png-data"], { type: "image/png" })
    const validCanvas = {
      toBlob: (cb: BlobCallback) => cb(pngBlob),
    } as unknown as HTMLCanvasElement

    let attachedLink: unknown = null
    let wasAttachedDuringClick = false
    const fakeBody = {
      append: vi.fn((node: unknown) => {
        attachedLink = node
      }),
    }
    const fakeAnchor = {
      href: "",
      download: "",
      rel: "",
      style: { display: "" },
      click: vi.fn(() => {
        wasAttachedDuringClick = attachedLink === fakeAnchor
      }),
      remove: vi.fn(() => {
        if (attachedLink === fakeAnchor) attachedLink = null
      }),
    }

    vi.stubGlobal("document", {
      body: fakeBody,
      createElement: vi.fn(() => fakeAnchor),
    })
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:https://give.vn/canvas-png")
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})

    expect(await exportCanvasPng(validCanvas, "give-poster.png")).toBe(true)
    expect(createUrlSpy).toHaveBeenCalledWith(pngBlob)
    expect(wasAttachedDuringClick).toBe(true)
    expect(fakeAnchor.style.display).toBe("none")
    expect(fakeAnchor.download).toBe("give-poster.png")
    expect(attachedLink).toBeNull()
    expect(revokeUrlSpy).not.toHaveBeenCalled()

    const shareSpy = vi.fn(async () => {})
    const sharedOutcome = await shareOrDownloadCanvasPng(validCanvas, {
      filename: "give-poster.png",
      title: "Xây trường Bản Mây",
      nav: {
        canShare: (data) => Boolean(data?.files?.length),
        share: shareSpy,
      },
    })
    expect(sharedOutcome).toBe("shared")
    expect(shareSpy).toHaveBeenCalledTimes(1)
  })
})
