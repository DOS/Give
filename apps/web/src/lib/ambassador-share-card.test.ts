import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it, vi } from "vitest"

import {
  AMBASSADOR_SHARE_CARD_FALLBACK_NAME,
  AMBASSADOR_SHARE_CARD_FALLBACK_TITLE,
  AMBASSADOR_SHARE_CARD_SIZE,
  buildAmbassadorShareCardFilename,
  buildAmbassadorShareCardModel,
  containsAmbassadorCardPii,
  isAllowedAmbassadorQrUrl,
  renderAmbassadorShareCardCanvas,
  sanitizeAmbassadorShareOrigin,
  type AmbassadorShareCardInput,
} from "@/lib/ambassador-share-card"

function baseInput(overrides: Partial<AmbassadorShareCardInput> = {}): AmbassadorShareCardInput {
  return {
    campaign_slug: "xay-truong-ban-may",
    campaign_title: "Xây trường tiểu học Bản Mây",
    campaign_type: "give",
    campaign_status: "live",
    ref_code: "ab23cd45ef",
    display_name: "CLB Sinh viên Xanh",
    matched_count: 12,
    matched_total_vnd: 4_500_000,
    origin: "https://give.vn",
    ...overrides,
  }
}

function createMockCanvas() {
  const fillTexts: { text: string; x: number; y: number }[] = []
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 11 })),
    fillText: vi.fn((text: string, x: number, y: number) => {
      fillTexts.push({ text, x, y })
    }),
  } as unknown as CanvasRenderingContext2D

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement

  return { canvas, ctx, fillTexts }
}

describe("ambassador-share-card (Give v123C, #1637)", () => {
  it("contains zero Safari < 16.4 regex lookbehinds in source", () => {
    const source = readFileSync(resolve(__dirname, "./ambassador-share-card.ts"), "utf8")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("(?<=")
  })

  it("enforces strict zero-custody QR target allowlist", () => {
    expect(isAllowedAmbassadorQrUrl("https://give.vn/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")).toBe(true)
    expect(isAllowedAmbassadorQrUrl("https://beta.give.vn/chien-dich/du-an-den?ref=12345678")).toBe(true)

    // Reject non-HTTPS, third-party, credentials, ports, hash, extra params, VietQR/STK/bank links
    expect(isAllowedAmbassadorQrUrl("http://give.vn/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://evil.com/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://give.vn.evil.com/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")).toBe(
      false
    )
    expect(isAllowedAmbassadorQrUrl("https://give-git-dev-metados.vercel.app/chien-dich/abc?ref=ab23cd45ef")).toBe(
      false
    )
    expect(isAllowedAmbassadorQrUrl("https://user:pass@give.vn/chien-dich/abc?ref=ab23cd45ef")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://give.vn:8443/chien-dich/abc?ref=ab23cd45ef")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://give.vn/chien-dich/abc?ref=ab23cd45ef#top")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://give.vn/chien-dich/abc?ref=ab23cd45ef&stk=1903456789")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://give.vn/chien-dich/abc")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://give.vn/chien-dich/abc?ref=BAD!")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://give.vn/chien-dich/abc/sao-ke?ref=ab23cd45ef")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://give.vn/vietqr?ref=ab23cd45ef")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("00020101021238570010A000000727")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("https://img.vietqr.io/image/VCB-123456789-compact.png")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("tel:0912345678")).toBe(false)
    expect(isAllowedAmbassadorQrUrl("mailto:test@example.com")).toBe(false)
  })

  it("sanitizes untrusted origins strictly to https://give.vn or safe *.give.vn", () => {
    expect(sanitizeAmbassadorShareOrigin("https://www.give.vn")).toBe("https://give.vn")
    expect(sanitizeAmbassadorShareOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
    expect(sanitizeAmbassadorShareOrigin("https://give-git-dev-metados.vercel.app")).toBe("https://give.vn")
    expect(sanitizeAmbassadorShareOrigin("http://localhost:3000")).toBe("https://give.vn")
    expect(sanitizeAmbassadorShareOrigin("https://0912345678.give.vn")).toBe("https://give.vn")
    expect(sanitizeAmbassadorShareOrigin("https://gv2a3b4c5.give.vn")).toBe("https://give.vn")
    expect(sanitizeAmbassadorShareOrigin("https://xn--80ak6aa92e.give.vn")).toBe("https://give.vn")
    expect(sanitizeAmbassadorShareOrigin("https://give.vn:443/path")).toBe("https://give.vn")
  })

  it("detects Decree 13 PII and GV codes while allowing normal VND amounts & dates", () => {
    expect(containsAmbassadorCardPii("Liên hệ 0912 345 678")).toBe(true)
    expect(containsAmbassadorCardPii("Zalo (+84) 912345678")).toBe(true)
    expect(containsAmbassadorCardPii("email: donor@example.vn")).toBe(true)
    expect(containsAmbassadorCardPii("Mã đối chiếu GV2A3B4C5")).toBe(true)
    expect(containsAmbassadorCardPii("Sample GV-DEMO-204")).toBe(true)
    expect(containsAmbassadorCardPii("STK 19034567890123")).toBe(true)
    expect(containsAmbassadorCardPii("CCCD: 001203045678")).toBe(true)
    expect(containsAmbassadorCardPii("123456789012")).toBe(true)

    expect(containsAmbassadorCardPii("CLB Sinh viên Xanh")).toBe(false)
    expect(containsAmbassadorCardPii("Mục tiêu 50.000.000 đ năm 2026")).toBe(false)
    expect(containsAmbassadorCardPii("Chiến dịch 500000000 VND đợt 2")).toBe(false)
    expect(containsAmbassadorCardPii("Đêm nhạc 20/12/2026")).toBe(false)
  })

  it("fails closed for non-public campaigns, invalid slugs, and malformed ref codes", () => {
    for (const status of ["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const) {
      expect(buildAmbassadorShareCardModel(baseInput({ campaign_status: status }))).toBeNull()
    }
    expect(buildAmbassadorShareCardModel(baseInput({ campaign_slug: "../admin" }))).toBeNull()
    expect(buildAmbassadorShareCardModel(baseInput({ campaign_slug: "" }))).toBeNull()
    expect(buildAmbassadorShareCardModel(baseInput({ ref_code: "bad" }))).toBeNull()
    expect(buildAmbassadorShareCardModel(baseInput({ ref_code: "ab23cd45ef&x=1" }))).toBeNull()
    expect(buildAmbassadorShareCardModel(null)).toBeNull()
  })

  it("scrubs PII, GV codes, and U+2014 em-dashes from display_name, campaign_title, captions, and filename", () => {
    const model = buildAmbassadorShareCardModel(
      baseInput({
        display_name: "Minh 0912345678 min@example.vn GV2A3B4C5 — CLB",
        campaign_title: "Ủng hộ GV-DEMO-204 — Trường học 0987.654.321 STK 19034567890123 user@test.vn",
        origin: "https://evil.example",
      })
    )
    expect(model).not.toBeNull()
    expect(model!.displayName).toBe(AMBASSADOR_SHARE_CARD_FALLBACK_NAME)
    expect(model!.targetUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")
    expect(model!.campaignTitle).not.toContain("GV-DEMO-204")
    expect(model!.campaignTitle).not.toContain("0987.654.321")
    expect(model!.campaignTitle).not.toContain("19034567890123")
    expect(model!.campaignTitle).not.toContain("user@test.vn")
    expect(model!.campaignTitle).not.toContain("\u2014")
    expect(model!.campaignTitle).not.toBe(AMBASSADOR_SHARE_CARD_FALLBACK_TITLE) // preserves safe words

    for (const text of [
      model!.displayName,
      model!.campaignTitle,
      model!.heroCaption,
      model!.statusPill,
      model!.footerLine,
      model!.disclaimer,
      model!.filename,
      model!.captions.zalo,
      model!.captions.facebook,
    ]) {
      expect(text).not.toContain("\u2014")
      expect(containsAmbassadorCardPii(text)).toBe(false)
    }

    expect(model!.captions.zalo).toContain(model!.targetUrl)
    expect(model!.captions.facebook).toContain("4.500.000")
    expect(model!.captions.facebook).toContain("12 lượt")
  })

  it("renders a 1080x1080 PNG card with zero U+2014, zero PII, and returns false when 2D context is missing", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    try {
      const liveModel = buildAmbassadorShareCardModel(baseInput())!
      const liveMock = createMockCanvas()
      expect(renderAmbassadorShareCardCanvas(liveMock.canvas, liveModel)).toBe(true)
      expect(liveMock.canvas.width).toBe(AMBASSADOR_SHARE_CARD_SIZE)
      expect(liveMock.canvas.height).toBe(AMBASSADOR_SHARE_CARD_SIZE)
      expect(fetchSpy).not.toHaveBeenCalled()

      const joinedText = liveMock.fillTexts.map((entry) => entry.text).join("\n")
      expect(joinedText).not.toContain("\u2014")
      expect(joinedText).toContain("CLB Sinh viên Xanh")
      expect(joinedText).toContain("4.500.000")
      expect(joinedText).toContain("12 lượt")
      expect(joinedText).toContain("Give không giữ tiền")
      for (const entry of liveMock.fillTexts) {
        expect(entry.y).toBeLessThan(AMBASSADOR_SHARE_CARD_SIZE)
      }

      // Ended + zero matched impact back campaign
      const zeroModel = buildAmbassadorShareCardModel(
        baseInput({
          campaign_type: "back",
          campaign_status: "succeeded",
          matched_count: 0,
          matched_total_vnd: 0,
        })
      )!
      const zeroMock = createMockCanvas()
      expect(renderAmbassadorShareCardCanvas(zeroMock.canvas, zeroModel)).toBe(true)
      const zeroText = zeroMock.fillTexts.map((entry) => entry.text).join("\n")
      expect(zeroText).not.toContain("\u2014")
      expect(zeroText).toContain("Đã kết thúc")
      expect(zeroText).not.toContain("0 ₫")
      expect(zeroModel.captions.zalo).toContain("Cảm ơn")

      // Missing 2D context fails gracefully
      const brokenCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => null),
      } as unknown as HTMLCanvasElement
      expect(renderAmbassadorShareCardCanvas(brokenCanvas, liveModel)).toBe(false)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it("builds safe ASCII PNG filenames", () => {
    expect(buildAmbassadorShareCardFilename("Xây-Trường/../ABC", "AB23-CD45!")).toBe(
      "give-dai-su-x-y-tr-ng-abc-ab23cd45.png"
    )
    expect(buildAmbassadorShareCardFilename("xay-truong-ban-may", "ab23cd45ef")).toBe(
      "give-dai-su-xay-truong-ban-may-ab23cd45ef.png"
    )
  })
})
