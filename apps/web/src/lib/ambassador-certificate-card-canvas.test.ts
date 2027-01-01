import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

import {
  AMBASSADOR_CERT_CARD_DISCLAIMER,
  AMBASSADOR_CERT_CARD_FALLBACK_CAMPAIGN_TITLE,
  AMBASSADOR_CERT_CARD_FALLBACK_NAME,
  AMBASSADOR_CERT_CARD_FILENAME,
  AMBASSADOR_CERT_CARD_SIZE,
  buildAmbassadorCertificateCardModel,
  isAllowedAmbassadorCertQrUrl,
  renderAmbassadorCertificateCardCanvas,
  resolveAmbassadorCertQrTarget,
  type AmbassadorCertificateCardInput,
} from "./ambassador-certificate-card-canvas"

function makeInput(overrides: Partial<AmbassadorCertificateCardInput> = {}): AmbassadorCertificateCardInput {
  return {
    holderDisplayName: "CLB Sinh viên Xanh",
    totalMatchedVnd: 3_000_000,
    totalMatchedCount: 6,
    verifiedCampaignCount: 2,
    giveMatchedVnd: 2_500_000,
    giveMatchedCount: 5,
    backMatchedVnd: 500_000,
    backMatchedCount: 1,
    generatedAtText: "25/11/2026 10:00",
    earliestLinkAtText: "10/11/2026",
    topCampaignTitle: "Xây trường Bản Mây",
    topCampaignStatementPath: "/chien-dich/xay-truong-ban-may/sao-ke",
    origin: "https://give.vn",
    ...overrides,
  }
}

function makeMockCanvas() {
  const fillTexts: string[] = []
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 9 })),
    fillText: vi.fn((text: string) => {
      fillTexts.push(text)
    }),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement
  return { canvas, ctx, fillTexts }
}

describe("ambassador-certificate-card-canvas (Give v125D, DOS/Give#1660)", () => {
  it("contains zero Safari < 16.4 lookbehinds, zero U+2014 em-dashes, zero server/AI/storage imports", () => {
    const source = readFileSync(resolve(__dirname, "./ambassador-certificate-card-canvas.ts"), "utf8")
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/from\s+["']server-only["']/)
    expect(source).not.toMatch(/from\s+["']\.\/ambassador-share-card["']/)
    expect(source).not.toMatch(/require\s*\(\s*["'](?:server-only|\.\/*ambassador-share-card)/)
    expect(source).not.toMatch(/\b(?:localStorage|sessionStorage|document\.cookie)\b/)
    expect(source).not.toMatch(/from\s+["'](?:react|next|@supabase|ai)/)
  })

  it("fails closed unless BOTH totalMatchedVnd > 0 AND totalMatchedCount > 0", () => {
    expect(buildAmbassadorCertificateCardModel(null)).toBeNull()
    expect(buildAmbassadorCertificateCardModel(undefined)).toBeNull()
    expect(buildAmbassadorCertificateCardModel(makeInput({ totalMatchedVnd: 0 }))).toBeNull()
    expect(buildAmbassadorCertificateCardModel(makeInput({ totalMatchedCount: 0 }))).toBeNull()
    expect(buildAmbassadorCertificateCardModel(makeInput({ totalMatchedVnd: -100 }))).toBeNull()
    expect(buildAmbassadorCertificateCardModel(makeInput({ totalMatchedCount: Number.NaN }))).toBeNull()
    expect(buildAmbassadorCertificateCardModel(makeInput({ totalMatchedVnd: Number.POSITIVE_INFINITY }))).toBeNull()

    const valid = buildAmbassadorCertificateCardModel(makeInput())
    expect(valid).not.toBeNull()
    expect(valid!.width).toBe(AMBASSADOR_CERT_CARD_SIZE)
    expect(valid!.height).toBe(AMBASSADOR_CERT_CARD_SIZE)
    expect(valid!.filename).toBe(AMBASSADOR_CERT_CARD_FILENAME)
  })

  it("enforces strict public QR URL allowlist (top campaign /sao-ke or /minh-bach fallback only)", () => {
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/minh-bach")).toBe(true)
    expect(isAllowedAmbassadorCertQrUrl("https://beta.give.vn/minh-bach")).toBe(true)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")).toBe(true)
    expect(isAllowedAmbassadorCertQrUrl("https://beta.give.vn/chien-dich/nuoi-em-2026/sao-ke")).toBe(true)

    // Reject query, ?ref=, hash (including bare #), /quan-ly/*, port, credentials, http, punycode, foreign hosts, GV codes
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/chien-dich/xay-truong?ref=ab23cd45ef")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/chien-dich/xay-truong/sao-ke?ref=ab23cd45ef")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/chien-dich/xay-truong/sao-ke?foo=bar")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/chien-dich/xay-truong/sao-ke#")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/chien-dich/xay-truong/sao-ke#section")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/minh-bach#")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/quan-ly/dai-su/chung-nhan")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/quan-ly/dai-su")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("http://give.vn/minh-bach")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn:8443/minh-bach")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://user:pass@give.vn/minh-bach")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://xn--80ak6aa92e.give.vn/minh-bach")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://evil.example/chien-dich/xay-truong/sao-ke")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://0912345678.give.vn/minh-bach")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/chien-dich/gvabcdefg/sao-ke")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/chien-dich/../quan-ly/sao-ke")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/chien-dich/xay-truong%2Fsao-ke/sao-ke")).toBe(false)
    // Reject non-canonical whitespace, tab/newline, explicit :443, and uppercase hostnames
    expect(isAllowedAmbassadorCertQrUrl(" https://give.vn/minh-bach")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/minh-bach\n")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn/\tminh-bach")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://give.vn:443/minh-bach")).toBe(false)
    expect(isAllowedAmbassadorCertQrUrl("https://GIVE.VN/minh-bach")).toBe(false)
  })

  it("resolves valid public campaign statement QR and falls back to /minh-bach on invalid/unsafe paths or origins", () => {
    const campaignQr = resolveAmbassadorCertQrTarget("/chien-dich/xay-truong-ban-may/sao-ke", "https://www.give.vn")
    expect(campaignQr).toEqual({
      kind: "campaign_statement",
      url: "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke",
      shortUrl: "give.vn/chien-dich/xay-truong-ban-may/sao-ke",
      slug: "xay-truong-ban-may",
    })

    for (const badPath of [
      null,
      undefined,
      "",
      "/quan-ly/dai-su/chung-nhan",
      "/chien-dich/xay-truong-ban-may?ref=ab23cd45ef",
      "/chien-dich/xay-truong-ban-may/sao-ke?ref=ab23cd45ef",
      "/chien-dich/xay-truong-ban-may/sao-ke#top",
      "/chien-dich/INVALID_SLUG/sao-ke",
      "/chien-dich/gvabcdefg/sao-ke",
      "https://evil.example/chien-dich/xay-truong/sao-ke",
    ]) {
      const target = resolveAmbassadorCertQrTarget(badPath, "https://evil.example:9000")
      expect(target).toEqual({
        kind: "platform_transparency",
        url: "https://give.vn/minh-bach",
        shortUrl: "give.vn/minh-bach",
        slug: null,
      })
    }
  })

  it("scrubs Decree 13 PII, GV... codes, ?ref=, /quan-ly/, em-dashes, and spoofed tax claims", () => {
    for (const unsafeName of [
      "Minh 0912345678",
      "minh@example.vn",
      "CCCD 001203045678",
      "STK 19034567890123",
      "Đại sứ GVABCDEFG",
      "Đại sứ GV-DEMO-204",
      "https://give.vn/chien-dich/abc?ref=xyz",
      "Xem tại /quan-ly/dai-su",
      "Xem tại /quan-ly?tab=1",
      "https://give.vn/quan-ly#top",
      "https://give.vn/chien-dich/abc?ref%3Dxyz",
      "Chứng từ khấu trừ thuế CIT",
      "Hóa đơn đỏ xuất VAT GTGT",
      "Lan0912345678",
      "VCB19034567890123",
      "Lan0912 345 678",
      "Lan0912 345.678",
      "Lan0912–345–678",
      "VCB1903 4567 8901 23",
      "VCB1903–4567–8901–23",
      "Tel+84912345678",
      "Lan 12.12.2024.1234",
      "Lan 2024-12-05-1234",
      "TK 01/02/2025/0345",
      "0912-01/05/2026",
      "1903 2025-2026",
      "1903 05/2026 1234",
      "Lan09/2026 1000",
      "VCB1903 456.789.012",
      "VCB19034567 890123",
      "VCB190345 678901",
      "1903 - 456.789.012",
    ]) {
      const model = buildAmbassadorCertificateCardModel(makeInput({ holderDisplayName: unsafeName }))!
      expect(model.holderDisplayName).toBe(AMBASSADOR_CERT_CARD_FALLBACK_NAME)
    }

    // Safe cohort date/year patterns, >=100M VND amounts, and date/month ranges remain intact
    for (const safeTitle of [
      "CLB K65 2025-2026",
      "Nhóm T01 01/05/2026",
      "Xây cầu 150.000.000 đ",
      "Xây cầu 150 000 000 đ",
      "Xây cầu 150000000 đ",
      "Mức 100.000.000đ-200.000.000đ",
      "Mức 100.000.000-200.000.000đ",
      "Khối 12 2025-2026",
      "Khóa 65 2025-2026",
      "Trung thu 09/2026 - 500 suất quà",
      "Trung thu 09/2026 - 1000 suất quà",
      "05/2026 1.000 suất",
      "T09/2026 1000 suất",
      "Học bổng 12/2026 100 suất",
      "Quỹ tháng 05/2026 5.000.000đ",
      "Gây quỹ 01/05-30/06/26",
      "01/05/26-30/06/26",
      "Hội chợ 15-20/11/2026",
      "Gây quỹ 01/05-30/06/2026",
      "Gây quỹ 05/10/2026 - 31/12/2026",
      "01/05/2026 - 30/06/2026",
      "T01 01/05/2026 02/05/2026",
      "Học bổng 09/2026 - 05/2027",
      "Gói 1.050.000 - 2.000.000đ",
      "Gói 1.050.000 - 2.000.000",
      "Mức 100.000.000 - 200.000.000",
      "Năm 2026 - 100.000.000",
    ]) {
      const model = buildAmbassadorCertificateCardModel(makeInput({ holderDisplayName: safeTitle }))!
      expect(model.holderDisplayName).toBe(safeTitle)
    }

    const withUnsafeCampaign = buildAmbassadorCertificateCardModel(
      makeInput({
        topCampaignTitle: "Ủng hộ 0912345678 khấu trừ thuế VAT",
        earliestLinkAtText: "10/11/2026 ?ref=secret",
        generatedAtText: "25/11/2026 — 10:00",
      })
    )!
    expect(withUnsafeCampaign.topCampaignTitle).toBe(AMBASSADOR_CERT_CARD_FALLBACK_CAMPAIGN_TITLE)
    expect(withUnsafeCampaign.earliestLinkAtText).toBeNull()
    expect(withUnsafeCampaign.generatedAtText).toBe("25/11/2026 - 10:00")
    expect(withUnsafeCampaign.disclaimer).toBe(AMBASSADOR_CERT_CARD_DISCLAIMER)
    expect(withUnsafeCampaign.disclaimer).not.toContain("\u2014")
    expect(withUnsafeCampaign.disclaimer).not.toContain("?ref=")
    expect(withUnsafeCampaign.disclaimer).toContain("không phải hóa đơn tài chính")
    expect(withUnsafeCampaign.disclaimer).toContain("Nghị định 93/2021/NĐ-CP")
  })

  it("computes Charity vs Give Back split proportions honestly", () => {
    const both = buildAmbassadorCertificateCardModel(makeInput({ giveMatchedVnd: 2_500_000, backMatchedVnd: 500_000 }))!
    expect(both.giveBarPercent).toBe(83)
    expect(both.backBarPercent).toBe(17)

    const extreme = buildAmbassadorCertificateCardModel(
      makeInput({ giveMatchedVnd: 999_999_000, backMatchedVnd: 1_000 })
    )!
    expect(extreme.giveBarPercent).toBe(99)
    expect(extreme.backBarPercent).toBe(1)

    const giveOnly = buildAmbassadorCertificateCardModel(
      makeInput({ giveMatchedVnd: 1_000_000, giveMatchedCount: 2, backMatchedVnd: 0, backMatchedCount: 0 })
    )!
    expect(giveOnly.giveBarPercent).toBe(100)
    expect(giveOnly.backBarPercent).toBe(0)

    const backOnly = buildAmbassadorCertificateCardModel(
      makeInput({ giveMatchedVnd: 0, giveMatchedCount: 0, backMatchedVnd: 1_000_000, backMatchedCount: 2 })
    )!
    expect(backOnly.giveBarPercent).toBe(0)
    expect(backOnly.backBarPercent).toBe(100)
  })

  it("renders a 1080x1080 canvas with split figures, QR url, #1208 disclaimer, and refuses tampered QR or missing ctx", () => {
    const model = buildAmbassadorCertificateCardModel(makeInput())!
    const { canvas, fillTexts } = makeMockCanvas()

    expect(renderAmbassadorCertificateCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)

    const joined = fillTexts.join(" ")
    expect(joined).toContain("CLB Sinh viên Xanh")
    expect(joined).toContain("Chiến dịch từ thiện")
    expect(joined).toContain("Dự án sáng tạo")
    expect(joined).toContain("Xây trường Bản Mây")
    expect(joined.replace(/- /g, "-")).toContain("give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(joined).toContain("không phải hóa đơn tài chính")
    expect(joined).toContain("Give không giữ tiền và không công bố thông tin cá nhân người ủng hộ.")
    expect(joined).toContain("Nghị định 93/2021/NĐ-CP")
    expect(joined).not.toContain("?ref=")
    expect(joined).not.toContain("/quan-ly/")
    expect(joined).not.toContain("\u2014")

    // Tampered QR URL is rejected fail-closed before drawing.
    const tampered = {
      ...model,
      qrTarget: { ...model.qrTarget, url: "https://give.vn/quan-ly/dai-su/chung-nhan" },
    }
    expect(renderAmbassadorCertificateCardCanvas(canvas, tampered)).toBe(false)

    // Missing 2D canvas context returns false cleanly.
    const noCtxCanvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderAmbassadorCertificateCardCanvas(noCtxCanvas, model)).toBe(false)
  })
})
