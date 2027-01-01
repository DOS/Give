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
    expect(isAllowedAmbassadorQrUrl("https://give.vn/chien-dich/abc?ref=ab23cd45ef#")).toBe(false)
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

  it("detects Decree 13 PII and GV codes (including bypass variants) while allowing normal VND amounts & dates", () => {
    const piiSamples = [
      "Liên hệ 0912 345 678",
      "Zalo (+84) 912345678",
      "Zalo (+84) 912 345 678",
      "LH +84 (0) 912 345 678",
      "Call 0912 (345) 678",
      "Phone +1 415 555 2671",
      "Phone +44 7911 123456",
      "Gọi 0912😀345😀678",
      "Gọi 0912_345_678",
      "Gọi 0912•345•678",
      "Gọi 0912/345/678",
      "email: donor@example.vn",
      "đại.sứ@give.vn",
      "minh\u00a0@\u00a0example.vn",
      "Mã đối chiếu GV2A3B4C5",
      "GV123456",
      "GV012345",
      "Sample GV-DEMO-204",
      "GV_DEMO_204",
      "GV DEMO 204",
      "STK 19034567890123",
      "so tai khoan 1903 4567 8901 23",
      "sdt 0912_345_678",
      "CCCD: 001203045678",
      "001 203 045 678",
      "1903 4567 8901 23",
      "Ủng hộ 19034567890123. Vì trẻ em",
      "Số 123456789012,",
      "VCB/19034567890123",
      "STK 19034567890123456789012",
      "123456789012345678901",
      "Lan0912345678",
      "VCB19034567890123",
      "Lan+84912345678",
      "Lan0912 345 678",
      "Lan09 12.34.5678",
      "Lan09 12.04.1978",
      "Lan09 1234-56-78",
      "K09 29/02/2026",
      "K09 31/02/2026",
      "K09 00/12/2026",
      "K09 15/13/2026",
      "K09 32/01/2026",
      "K09 20-12/2026",
      "K09 2026-2025",
      "Đêm nhạc 25-20/12/2026",
      "Đêm nhạc 20/12-10/11/2026",
      "STK1903 4567 8901 23",
      "Quỹ 1903456789 đồng hành cùng trẻ em",
      "Lan150000000 đồng hành",
      "VCB 1903-2045 6789 0123",
      "VCB 1903-2045 67 89 01 23",
      "VCB19034567 890123",
      "VCB190345 678901",
      "1234 5678 1903-2045",
      "0912\u0300345\u0300678",
      "0912\u206a345\u206a678",
      "0912\u115f345\u115f678",
      "0912\ufe0f345\ufe0f678",
      "０９１２３４５６７８",
    ]
    for (const sample of piiSamples) {
      expect(containsAmbassadorCardPii(sample), `expected PII detection for: ${sample}`).toBe(true)
    }

    expect(containsAmbassadorCardPii("CLB Sinh viên Xanh")).toBe(false)
    expect(containsAmbassadorCardPii("Mục tiêu 50.000.000 đ năm 2026")).toBe(false)
    expect(containsAmbassadorCardPii("Chiến dịch 500000000 VND đợt 2")).toBe(false)
    expect(containsAmbassadorCardPii("Quỹ 150000000     đồng")).toBe(false)
    expect(containsAmbassadorCardPii("Đêm nhạc 20/12/2026")).toBe(false)
    expect(containsAmbassadorCardPii("Giai đoạn 2025-2026")).toBe(false)

    // Rejects `đồng hành` as a currency suffix while still preserving safe VND `đồng` (DOS/Give#1657)
    const dongHanhModel = buildAmbassadorShareCardModel(
      baseInput({ campaign_title: "Quỹ 1903456789 đồng hành cùng trẻ em" })
    )!
    expect(dongHanhModel.campaignTitle).toBe("Quỹ đồng hành cùng trẻ em")
    expect(dongHanhModel.campaignTitle).not.toContain("1903456789")

    // Wide whitespace before `đồng` survives title scrubbing while glued phones are removed (DOS/Give#1647)
    const wideCurrencyModel = buildAmbassadorShareCardModel(
      baseInput({ campaign_title: "Quỹ 150000000     đồng cho Lan0912345678 vùng cao" })
    )
    expect(wideCurrencyModel!.campaignTitle).toContain("150000000")
    expect(wideCurrencyModel!.campaignTitle).not.toContain("0912345678")
    expect(wideCurrencyModel!.campaignTitle).toContain("Lan")

    // Two-group and 3-group glued accounts are stripped completely while safe words survive (DOS/Give#1676)
    const twoGroupModel = buildAmbassadorShareCardModel(
      baseInput({ campaign_title: "Ủng hộ trẻ em VCB19034567 890123" })
    )
    expect(twoGroupModel!.campaignTitle).toContain("Ủng hộ trẻ em")
    expect(twoGroupModel!.campaignTitle).not.toContain("19034567")
    expect(twoGroupModel!.campaignTitle).not.toContain("890123")
    const threeGroupTail1 = buildAmbassadorShareCardModel(baseInput({ campaign_title: "Ủng hộ VCB190345 678901 2345" }))
    expect(threeGroupTail1!.campaignTitle).toContain("Ủng hộ")
    expect(threeGroupTail1!.campaignTitle).not.toMatch(/\d/)
    const threeGroupTail2 = buildAmbassadorShareCardModel(
      baseInput({ campaign_title: "Ủng hộ VCB19034567 8901 234567" })
    )
    expect(threeGroupTail2!.campaignTitle).toContain("Ủng hộ")
    expect(threeGroupTail2!.campaignTitle).not.toMatch(/\d/)
    expect(containsAmbassadorCardPii("VCB19034567 890.000đ")).toBe(true)
    expect(containsAmbassadorCardPii("Tết2026 - 50000 suất quà")).toBe(false)
    expect(containsAmbassadorCardPii("VND500000 - 1000000")).toBe(false)
    expect(containsAmbassadorCardPii("K65 5000000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Covid19 5000000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Quỹ2026 500000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Tết2026 20/12/2026")).toBe(false)
    expect(containsAmbassadorCardPii("Tết2026 20/12/2026 - 25/12/2026")).toBe(false)
    expect(containsAmbassadorCardPii("Tết2026 - 50.000 suất quà")).toBe(false)
    expect(containsAmbassadorCardPii("Tết2026 - 50.000 học sinh")).toBe(false)
    expect(containsAmbassadorCardPii("Học bổng K65 2025-2026 50.000.000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Học bổng K65 2025-2026 - 50.000.000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Học bổng K65 100000000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Covid19 500000000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Tết2026 - 500000000đ")).toBe(false)
    expect(containsAmbassadorCardPii("HK2025-2026 50.000.000đ")).toBe(false)
    expect(containsAmbassadorCardPii("K65-2025-2026 50.000.000đ")).toBe(false)
    expect(containsAmbassadorCardPii("T12/2026 10.000 suất")).toBe(false)
    expect(containsAmbassadorCardPii("T12/2026 - 50.000 suất quà")).toBe(false)
    expect(containsAmbassadorCardPii("Quỹ T12/2026 50.000.000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Quỹ T12/2026 - 50.000.000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Tết2026 500.000.000 - 1.000.000.000đ")).toBe(false)
    expect(containsAmbassadorCardPii("VCB19 345.678.901 0912345678")).toBe(true)
    const strippedMix = buildAmbassadorShareCardModel(baseInput({ campaign_title: "VCB19 345.678.901 0912345678" }))!
    expect(strippedMix.campaignTitle).not.toContain("345.678.901")
    expect(strippedMix.campaignTitle).not.toContain("0912345678")
    expect(containsAmbassadorCardPii("Tết2026 - 50.000.000đ")).toBe(false)
    expect(containsAmbassadorCardPii("Covid19 50.000.000 - 100.000.000đ")).toBe(false)
    const tetDateModel = buildAmbassadorShareCardModel(baseInput({ campaign_title: "Tết2026 20/12/2026" }))!
    expect(tetDateModel.campaignTitle).toBe("Tết2026 20/12/2026")
    const tetRangeModel = buildAmbassadorShareCardModel(
      baseInput({ campaign_title: "Tết2026 20/12/2026 - 25/12/2026" })
    )!
    expect(tetRangeModel.campaignTitle).toBe("Tết2026 20/12/2026 - 25/12/2026")
    const comboModel = buildAmbassadorShareCardModel(
      baseInput({ campaign_title: "Học bổng K65 2025-2026 50.000.000đ" })
    )!
    expect(comboModel.campaignTitle).toBe("Học bổng K65 2025-2026 50.000.000đ")

    // Cohort + school year ranges and letter-glued currency amounts stay intact (DOS/Give#1647 Opus P2 fixes)
    expect(containsAmbassadorCardPii("Học bổng K65 2025-2026")).toBe(false)
    expect(containsAmbassadorCardPii("CLB K65 2025-2026")).toBe(false)
    expect(containsAmbassadorCardPii("Mục tiêu VND500.000.000")).toBe(false)
    expect(containsAmbassadorCardPii("Quỹ150000000đ")).toBe(false)
    const cohortModel = buildAmbassadorShareCardModel(
      baseInput({
        display_name: "CLB K65 2025-2026",
        campaign_title: "Học bổng K65 2025-2026 - Mục tiêu VND500.000.000 (Quỹ150000000đ)",
      })
    )
    expect(cohortModel!.displayName).toBe("CLB K65 2025-2026")
    expect(cohortModel!.campaignTitle).toContain("Học bổng K65 2025-2026")
    expect(cohortModel!.campaignTitle).toContain("VND500.000.000")
    expect(cohortModel!.campaignTitle).toContain("Quỹ150000000đ")

    // Literal placeholder-like text cannot collide with internal shield sentinels (dos[bot] fix)
    const sentinelTitle = buildAmbassadorShareCardModel(
      baseInput({ campaign_title: "GIVESAFE0X 20/12/2026 LH 0912345678" })
    )!
    expect(sentinelTitle.campaignTitle).toContain("GIVESAFE0X")
    expect(sentinelTitle.campaignTitle).toContain("20/12/2026")
    expect(sentinelTitle.campaignTitle).not.toContain("0912345678")

    // Cohort + dotted VND/date and 1.000.000.000 đồng stay intact alone and alongside PII (DOS/Give#1647 re-review)
    const benignTitles = [
      ["Học bổng K65 50.000.000 đ", "50.000.000 đ"],
      ["Đêm nhạc K65 20/12/2026", "20/12/2026"],
      ["Quỹ 1.000.000.000 đồng", "1.000.000.000 đồng"],
      ["Học bổng K09 2026-2027", "K09 2026-2027"],
      ["K09 29/02/2024", "K09 29/02/2024"],
      ["Đêm nhạc 20-25/12/2026", "20-25/12/2026"],
      ["Hội trại 05-08/12/2026", "05-08/12/2026"],
      ["Hội trại 09-12/04/2026", "09-12/04/2026"],
      ["Lễ hội 20/12-25/12/2026", "20/12-25/12/2026"],
      ["Lễ hội 28/12-03/01/2027", "28/12-03/01/2027"],
      ["Sự kiện 20.12-25.12.2026", "20.12-25.12.2026"],
      ["T08 20/12/2026", "T08 20/12/2026"],
      ["Trao quà T12/2026 1000 suất", "T12/2026 1000 suất"],
      ["Học bổng K08 - 2026-2027", "K08 - 2026-2027"],
      ["CLB K65-2025-2026", "K65-2025-2026"],
    ] as const
    for (const [title, expected] of benignTitles) {
      expect(containsAmbassadorCardPii(title), title).toBe(false)
      expect(buildAmbassadorShareCardModel(baseInput({ campaign_title: title }))!.campaignTitle).toBe(title)

      const withPhone = buildAmbassadorShareCardModel(baseInput({ campaign_title: `${title} LH 0912345678` }))!
      expect(withPhone.campaignTitle).toContain(expected)
      expect(withPhone.campaignTitle).not.toContain("0912345678")
    }
  })

  it("strips dangling labels and separators when scrubbing campaign titles", () => {
    const model = buildAmbassadorShareCardModel(
      baseInput({
        campaign_title: "Ủng hộ STK=19034567890123 email: user@test.vn GV2A3B4C5/GV2C3D4E5 vì trẻ em",
      })
    )
    expect(model).not.toBeNull()
    expect(model!.campaignTitle).toBe("Ủng hộ vì trẻ em")
    expect(containsAmbassadorCardPii(model!.campaignTitle)).toBe(false)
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

      // Live `back` campaign states pledge-until-100%-goal semantics accurately
      const liveBackModel = buildAmbassadorShareCardModel(
        baseInput({
          campaign_type: "back",
          campaign_status: "live",
          matched_count: 3,
          matched_total_vnd: 1_500_000,
        })
      )!
      const liveBackMock = createMockCanvas()
      expect(renderAmbassadorShareCardCanvas(liveBackMock.canvas, liveBackModel)).toBe(true)
      const liveBackText = liveBackMock.fillTexts.map((entry) => entry.text).join("\n")
      expect(liveBackText).toContain("100% mục tiêu")
      expect(liveBackModel.captions.facebook).toContain("100% mục tiêu")
      expect(liveBackModel.captions.zalo).toContain("100% mục tiêu")
      expect(liveBackText).not.toContain("\u2014")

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
      expect(zeroText).toContain("Quét mã QR để xem sao kê")
      expect(zeroText).not.toContain("Quét mã QR để xem & ủng hộ")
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
