import { readFileSync } from "node:fs"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildCsrCertificateCardFilename,
  buildCsrCertificateCardModel,
  CSR_CERTIFICATE_CARD_DISCLAIMER,
  CSR_CERTIFICATE_CARD_FILENAME_FALLBACK,
  CSR_CERTIFICATE_CARD_QR_CAPTION,
  CSR_CERTIFICATE_CARD_QR_EYEBROW,
  CSR_CERTIFICATE_CARD_SIZE,
  renderCsrCertificateCardCanvas,
  type CsrCertificateCardInput,
  type CsrCertificateCardModel,
} from "./csr-certificate-card-canvas"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"
import { encodeQrMatrix } from "./viral-sharing"

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/iu

const BANNED_JARGON =
  /\b(?:NAPAS|BIN|DOSafe|Tingee|DOS\s*Claw|AER|PayOS|Supabase|Vercel)\b|bốn mắt|4 lớp|gemini-|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/i

function baseInput(overrides: Partial<CsrCertificateCardInput> = {}): CsrCertificateCardInput {
  return {
    campaignTitle: "Xây trường Bản Mây",
    slug: "xay-truong-ban-may",
    sponsorNames: ["Tập đoàn Mùa Xuân", "Công ty Cổ phần Ánh Dương"],
    organizerName: "Quỹ Bản Mây",
    organizerVerified: true,
    sharedRatioLabel: "1:1",
    roundCount: 2,
    settledCount: 1,
    openAccruingCount: 0,
    scheduledCount: 0,
    awaitingTransferCount: 1,
    verifiedSettledVnd: "22000000",
    pendingCommitmentVnd: "18000000",
    totalCapVnd: "65000000",
    origin: "https://give.vn",
    ...overrides,
  }
}

function modelText(model: CsrCertificateCardModel): string {
  return [
    model.eyebrow,
    model.campaignTitle,
    model.entitiesLine ?? "",
    model.verifiedSettledLabel,
    model.verifiedSettledText,
    model.verifiedSettledSubtext,
    model.pendingCommitmentLabel,
    model.pendingCommitmentText,
    model.pendingCommitmentSubtext,
    model.totalCapLabel,
    model.totalCapText,
    model.totalCapSubtext,
    model.qrEyebrow,
    model.qrCaption,
    model.privacyNote,
    model.disclaimerLine,
    model.footerCta,
    model.footerSubline,
  ].join("\n")
}

function mockCanvas(charWidthRatio = 0.56) {
  const texts: { text: string; x: number; y: number; right: number; font: string }[] = []
  const rects: { x: number; y: number; w: number; h: number }[] = []
  const ctx = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    textAlign: "left",
    textBaseline: "top",
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h })
    },
    measureText(text: string) {
      return { width: text.length * fontSize() * charWidthRatio }
    },
    fillText(text: string, x: number, y: number) {
      const natural = text.length * fontSize() * charWidthRatio
      const right = ctx.textAlign === "center" ? x + natural / 2 : x + natural
      texts.push({ text, x, y, right, font: ctx.font })
    },
  }
  function fontSize() {
    return Number(/(\d+)px/.exec(ctx.font)?.[1] ?? 16)
  }
  const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement
  return { canvas, texts, rects }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("buildCsrCertificateCardModel (Give v117C, DOS/Give#1569)", () => {
  it("strictly separates exact BigInt verifiedSettledVnd, pendingCommitmentVnd, and totalCapVnd without ever summing pending into settled", () => {
    const model = buildCsrCertificateCardModel(
      baseInput({
        verifiedSettledVnd: "123456789012345",
        pendingCommitmentVnd: 987654321098n,
        totalCapVnd: "500000000000000",
        roundCount: 4,
        settledCount: 2,
        openAccruingCount: 1,
        scheduledCount: 0,
        awaitingTransferCount: 1,
      })
    )
    expect(model).not.toBeNull()
    expect(model!.verifiedSettledVnd).toBe(123_456_789_012_345n)
    expect(model!.pendingCommitmentVnd).toBe(987_654_321_098n)
    expect(model!.totalCapVnd).toBe(500_000_000_000_000n)
    expect(model!.verifiedSettledText).toBe("123.456.789.012.345 ₫")
    expect(model!.pendingCommitmentText).toBe("987.654.321.098 ₫")
    expect(model!.totalCapText).toBe("500.000.000.000.000 ₫")
    expect(model!.verifiedSettledSubtext).toContain("2/4 đợt đã ghi sổ ngân hàng")
    expect(model!.pendingCommitmentSubtext).toContain("Chưa cộng thực nhận")
    expect(model!.pendingCommitmentSubtext).toContain("1 mở")
    expect(model!.pendingCommitmentSubtext).toContain("1 chờ CK")

    const combinedText = modelText(model!)
    expect(combinedText).not.toContain("124.444.443.333.443")
    expect(combinedText).toContain("Give không giữ tiền · 0% phí nền tảng")
    expect(combinedText).toContain(CSR_CERTIFICATE_CARD_DISCLAIMER)
    expect(combinedText).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
    expect(combinedText).not.toMatch(BANNED_JARGON)
    expect(combinedText).not.toContain("\u2014")
  })

  it("handles zero-settled provisional state and all-settled state honestly", () => {
    const provisional = buildCsrCertificateCardModel(
      baseInput({
        settledCount: 0,
        roundCount: 2,
        verifiedSettledVnd: 0n,
        pendingCommitmentVnd: "18000000",
        openAccruingCount: 1,
        scheduledCount: 1,
        awaitingTransferCount: 0,
      })
    )
    expect(provisional).not.toBeNull()
    expect(provisional!.eyebrow).toBe("CHỨNG NHẬN TẠM TÍNH CSR 1:1")
    expect(provisional!.verifiedSettledText).toBe("0 ₫")
    expect(provisional!.verifiedSettledSubtext).toBe("Chưa có đợt nào về tài khoản nhận")

    const settled = buildCsrCertificateCardModel(
      baseInput({
        settledCount: 2,
        roundCount: 2,
        verifiedSettledVnd: "40000000",
        pendingCommitmentVnd: "0",
        openAccruingCount: 0,
        scheduledCount: 0,
        awaitingTransferCount: 0,
      })
    )
    expect(settled).not.toBeNull()
    expect(settled!.eyebrow).toBe("CHỨNG NHẬN TÁC ĐỘNG CSR 1:1")
    expect(settled!.pendingCommitmentSubtext).toBe("Đã hoàn tất đối soát các đợt")
  })

  it("encodes a strictly non-payment QR pointing only to /chien-dich/<slug>/doi-ung (never VietQR)", () => {
    const model = buildCsrCertificateCardModel(baseInput({ origin: "https://beta.give.vn" }))
    expect(model).not.toBeNull()
    expect(model!.verificationUrl).toBe("https://beta.give.vn/chien-dich/xay-truong-ban-may/doi-ung")
    expect(model!.verificationUrl).not.toContain("000201")
    expect(model!.qr).toEqual(encodeQrMatrix("https://beta.give.vn/chien-dich/xay-truong-ban-may/doi-ung"))
    expect(model!.qrEyebrow).toBe(CSR_CERTIFICATE_CARD_QR_EYEBROW)
    expect(model!.qrEyebrow).toContain("KHÔNG PHẢI VIETQR")
    expect(model!.qrCaption).toBe(CSR_CERTIFICATE_CARD_QR_CAPTION)
    expect(model!.qrCaption).toContain("không phải mã chuyển tiền")
  })

  it("sanitizes unsafe origins, strips PII/GV codes, strips spoofed verified badges, and rejects contradictory inputs", () => {
    const sanitized = buildCsrCertificateCardModel(
      baseInput({
        origin: "https://0901234567.give.vn",
        campaignTitle: "Xây trường Gửi anh 0901234567 email a@b.vn mã GV23456789",
        sponsorNames: ["Tập đoàn Mùa Xuân (Đã xác minh) 0987654321", "Công ty Ánh Dương [đã ẩn email theo NĐ 13]"],
        organizerName: "Quỹ Bản Mây GV-DEMO-102",
        organizerVerified: false,
      })
    )
    expect(sanitized).not.toBeNull()
    expect(sanitized!.verificationUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/doi-ung")
    const text = modelText(sanitized!)
    expect(detectTextPiiKinds(text)).toEqual([])
    expect(containsGvCode(text)).toBe(false)
    expect(text).not.toContain("(Đã xác minh)")
    expect(text).not.toContain("0901234567")
    expect(text).not.toContain("0987654321")
    expect(text).not.toContain("a@b.vn")
    expect(text).not.toContain("GV23456789")
    expect(text).not.toContain("GV-DEMO-102")

    // Fail-closed on contradictory money/count states
    expect(buildCsrCertificateCardModel(baseInput({ settledCount: 0, verifiedSettledVnd: "1" }))).toBeNull()
    expect(
      buildCsrCertificateCardModel(baseInput({ settledCount: 2, roundCount: 2, pendingCommitmentVnd: "100" }))
    ).toBeNull()
    expect(buildCsrCertificateCardModel(baseInput({ roundCount: 0, settledCount: 0 }))).toBeNull()
    expect(buildCsrCertificateCardModel(baseInput({ verifiedSettledVnd: "-100" }))).toBeNull()
    expect(buildCsrCertificateCardModel(baseInput({ verifiedSettledVnd: "100.5" }))).toBeNull()
    expect(buildCsrCertificateCardModel(baseInput({ campaignTitle: "   " }))).toBeNull()
    expect(buildCsrCertificateCardModel(baseInput({ slug: "bad/slug" }))).toBeNull()
    expect(buildCsrCertificateCardModel(baseInput({ slug: "chien-dich-0901234567" }))).toBeNull()
  })

  it("normalizes inline U+2014 em-dashes and strips spoofed verified badges from dynamic title, sponsor, and organizer names", () => {
    const model = buildCsrCertificateCardModel(
      baseInput({
        campaignTitle: "Xây trường Bản Mây — Mùa xuân 2026 (Đã xác minh)",
        sponsorNames: ["Tập đoàn Mùa Xuân — Chi nhánh Miền Trung", "Công ty Ánh Dương — ESG"],
        organizerName: "Quỹ Bản Mây — Hỗ trợ giáo dục",
        organizerVerified: false,
      })
    )
    expect(model).not.toBeNull()
    const text = modelText(model!)
    expect(text).not.toContain("\u2014")
    expect(text).not.toContain("(Đã xác minh)")
    expect(model!.campaignTitle).toContain(" - ")
  })

  it("rejects accented and ASCII-folded #1208 tax claims per entity while preserving benign co-sponsors and Vietnamese words", () => {
    const model = buildCsrCertificateCardModel(
      baseInput({
        campaignTitle: "Hỗ trợ giáo dục khấu trừ thuế 20% TT 96/2015",
        sponsorNames: ["Công ty Giảm Thuế TNDN CIT", "Tập đoàn Mùa Xuân"],
        organizerName: "Quỹ Khau Tru Thue",
        organizerVerified: true,
      })
    )
    expect(model).not.toBeNull()
    expect(model!.campaignTitle).toBe("Chiến dịch tài trợ đối ứng trên Give.vn")
    expect(model!.sponsorSummary).toBe("Tập đoàn Mùa Xuân")
    expect(model!.organizerLabel).toBeNull()
    expect(model!.entitiesLine).toBe("Đồng hành: Tập đoàn Mùa Xuân")
    const text = modelText(model!)
    expect(text).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
    expect(text).not.toMatch(/khau tru thue|giam thue|TT 96/i)

    // Regression: Unicode word boundaries must NOT false-positive on "khẩu Trường" / "khẩu Trung".
    const benign = buildCsrCertificateCardModel(
      baseInput({
        campaignTitle: "Hỗ trợ trẻ em cửa khẩu Trung tâm",
        sponsorNames: ["Công ty Xuất Nhập Khẩu Trường Thành"],
        organizerName: "Quỹ Cửa Khẩu Xanh",
        organizerVerified: true,
      })
    )
    expect(benign).not.toBeNull()
    expect(benign!.campaignTitle).toBe("Hỗ trợ trẻ em cửa khẩu Trung tâm")
    expect(benign!.sponsorSummary).toBe("Công ty Xuất Nhập Khẩu Trường Thành")
    expect(benign!.organizerLabel).toBe("Quỹ Cửa Khẩu Xanh (Đã xác minh)")

    // Regression: accented "thuê" (rent) must NOT false-positive as "thuế" (tax) after ASCII folding,
    // while accented "thuế", NFD "thuế", and unaccented/mixed "thue" evasions stay blocked.
    const benignRent = buildCsrCertificateCardModel(
      baseInput({
        campaignTitle: "Hỗ trợ nhà trọ miễn thuê mặt bằng cho sinh viên",
        sponsorNames: ["Chương trình hoàn thuê rạp chiếu"],
        organizerName: "Quỹ Giảm Thuê Mùa Thi",
        organizerVerified: true,
      })
    )
    expect(benignRent).not.toBeNull()
    expect(benignRent!.campaignTitle).toBe("Hỗ trợ nhà trọ miễn thuê mặt bằng cho sinh viên")
    expect(benignRent!.sponsorSummary).toBe("Chương trình hoàn thuê rạp chiếu")
    expect(benignRent!.organizerLabel).toBe("Quỹ Giảm Thuê Mùa Thi (Đã xác minh)")

    const mixedTaxEvasion = buildCsrCertificateCardModel(
      baseInput({
        campaignTitle: "Quỹ Bản Mây miễn thue",
        sponsorNames: ["Công ty hoàn\u00a0thuế".normalize("NFD"), "Tập đoàn Mùa Xuân"],
        organizerName: "Quỹ hoan thue",
        organizerVerified: true,
      })
    )
    expect(mixedTaxEvasion).not.toBeNull()
    expect(mixedTaxEvasion!.campaignTitle).toBe("Chiến dịch tài trợ đối ứng trên Give.vn")
    expect(mixedTaxEvasion!.sponsorSummary).toBe("Tập đoàn Mùa Xuân")
    expect(mixedTaxEvasion!.organizerLabel).toBeNull()

    // Negative lookahead blocks "miễn thuê TNDN" and multi-space tax claims stay blocked
    const rentTndnAndMultiSpace = buildCsrCertificateCardModel(
      baseInput({
        campaignTitle: "Chương trình miễn thuê TNDN doanh nghiệp",
        sponsorNames: ["Quỹ  tiết   kiệm   thuế", "Đơn vị miễn  thuế"],
        organizerName: "Quỹ ưu  đãi  thuế",
      })
    )
    expect(rentTndnAndMultiSpace).not.toBeNull()
    expect(rentTndnAndMultiSpace!.campaignTitle).toBe("Chiến dịch tài trợ đối ứng trên Give.vn")
    expect(rentTndnAndMultiSpace!.sponsorSummary).toBeNull()
    expect(rentTndnAndMultiSpace!.organizerLabel).toBeNull()
  })

  it("builds Decree-13-safe and GV-free filenames with fallback for dated/unsafe slugs", () => {
    expect(buildCsrCertificateCardFilename("xay-truong-ban-may")).toBe("give-chung-nhan-doi-ung-xay-truong-ban-may.png")
    expect(buildCsrCertificateCardFilename("GV-DEMO-204")).toBe(CSR_CERTIFICATE_CARD_FILENAME_FALLBACK)
    expect(buildCsrCertificateCardFilename("quyen-gop-05-09-2026-30-09-2026-ab1cd")).toBe(
      CSR_CERTIFICATE_CARD_FILENAME_FALLBACK
    )
    expect(buildCsrCertificateCardFilename("")).toBe(CSR_CERTIFICATE_CARD_FILENAME_FALLBACK)
  })

  it("stays strictly client-safe with zero server/node/AI/network imports and zero U+2014 em-dashes", () => {
    const source = readFileSync(new URL("./csr-certificate-card-canvas.ts", import.meta.url), "utf8")
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|@\/lib\/supabase|server-only|node:|ai["'])/)
    expect(source).not.toMatch(/\bfetch\(|\bimport\(/)
    expect(source).not.toContain("\u2014")
  })
})

describe("renderCsrCertificateCardCanvas", () => {
  it("renders a crisp 1080x1080 proof card containing separated totals, non-payment QR, and #1208 disclaimer", () => {
    const family = '"__Be_Vietnam_Pro_test", sans-serif'
    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal("getComputedStyle", () => ({ fontFamily: family }))

    const model = buildCsrCertificateCardModel(baseInput())!
    const { canvas, texts, rects } = mockCanvas(0.56)

    expect(renderCsrCertificateCardCanvas(canvas, model)).toBe(true)
    expect([canvas.width, canvas.height]).toEqual([CSR_CERTIFICATE_CARD_SIZE, CSR_CERTIFICATE_CARD_SIZE])
    expect(texts.every((t) => t.font.includes(family))).toBe(true)

    const drawn = texts.map((t) => t.text).join(" ")
    expect(drawn).toContain("Xây trường Bản Mây")
    expect(drawn).toContain("22.000.000 ₫")
    expect(drawn).toContain("18.000.000 ₫")
    expect(drawn).toContain("65.000.000 ₫")
    expect(drawn).toContain("KHÔNG PHẢI VIETQR")
    expect(drawn).toContain("give.vn/kiem-tra")
    expect(drawn).not.toContain("\u2014")
    expect(rects.length).toBeGreaterThan(20) // QR dark modules were drawn

    for (const item of texts) {
      expect(item.right, item.text).toBeLessThanOrEqual(CSR_CERTIFICATE_CARD_SIZE - 40)
      expect(item.y, item.text).toBeLessThan(CSR_CERTIFICATE_CARD_SIZE)
    }
  })

  it("renders long Vietnamese copy, all 4 pending buckets, and MAX_VND_BIGINT without dropping Chưa cộng thực nhận or /doi-ung", () => {
    const family = '"__Be_Vietnam_Pro_test", sans-serif'
    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal("getComputedStyle", () => ({ fontFamily: family }))

    const model = buildCsrCertificateCardModel(
      baseInput({
        slug: "chien-dich-xay-dung-truong-hoc-va-thu-vien-cong-dong-vung-cao-ban-may",
        campaignTitle: "Xây dựng trường tiểu học nội trú và thư viện cộng đồng vùng cao Bản Mây — Năm học 2026",
        sponsorNames: [
          "Tập đoàn Công nghiệp và Dịch vụ Mùa Xuân",
          "Công ty Cổ phần Phát triển Ánh Dương",
          "Ngân hàng Thương mại Cổ phần Sao Mai",
        ],
        organizerName: "Quỹ Phát triển Giáo dục Cộng đồng Bản Mây",
        roundCount: 25,
        settledCount: 10,
        openAccruingCount: 4,
        scheduledCount: 3,
        awaitingTransferCount: 5,
        verifiedSettledVnd: 1_000_000_000_000_000_000n,
        pendingCommitmentVnd: 999_999_999_999_999_999n,
        totalCapVnd: 1_000_000_000_000_000_000n,
      })
    )!
    expect(model).not.toBeNull()
    const { canvas, texts } = mockCanvas(0.56)
    expect(renderCsrCertificateCardCanvas(canvas, model)).toBe(true)

    const drawn = texts.map((t) => t.text).join(" ")
    expect(drawn).toContain("Chưa cộng thực nhận")
    expect(drawn).toContain("1.000.000.000.000.000.000 ₫")
    expect(drawn).toContain("999.999.999.999.999.999 ₫")
    expect(drawn).toContain("/doi-ung")
    expect(drawn).not.toContain("\u2014")
    for (const item of texts) {
      expect(item.right, item.text).toBeLessThanOrEqual(CSR_CERTIFICATE_CARD_SIZE - 40)
      expect(item.y, item.text).toBeLessThan(CSR_CERTIFICATE_CARD_SIZE)
    }
  })

  it("returns false when no 2D context is available", () => {
    const model = buildCsrCertificateCardModel(baseInput())!
    const canvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderCsrCertificateCardCanvas(canvas, model)).toBe(false)
  })
})
