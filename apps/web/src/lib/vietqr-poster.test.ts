import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it, vi } from "vitest"

import { crc16, hasValidCrc } from "@/server/vietqr/crc16"
import { buildDonationPayload, encodeVietQr } from "@/server/vietqr/payload"

import {
  addCalendarDaysIso,
  BrowserVietQrError,
  buildPosterCaptions,
  buildPosterSvg,
  buildPresetPosterInput,
  crc16CcittFalse,
  DEMO_MARKER_PREFIX,
  DEMO_PLACEHOLDER_ACCOUNT,
  DEMO_WATERMARK_TEXT,
  encodeBrowserVietQr,
  escapeSvgText,
  evaluatePosterInput,
  formatVndExact,
  GIVE_HOME_URL,
  GIVE_STATEMENT_CHECKER_URL,
  hasValidVietQrCrc,
  isDemoPlaceholderAccount,
  isValidAccountNumber,
  MAX_VIETQR_VND,
  NON_CUSTODY_FOOTER_LINE_1,
  NON_CUSTODY_FOOTER_LINE_2,
  NON_CUSTODY_FOOTER_TEXT,
  normalizeAccountHolderName,
  normalizeAccountNumber,
  normalizeTransferNoteAscii,
  parsePositiveVndBigInt,
  POSTER_FORMAT_LIST,
  POSTER_FORMATS,
  POSTER_THEME_LIST,
  POSTER_THEMES,
  VIETQR_POSTER_PRESETS,
  type PosterFormatId,
  type PosterThemeId,
  type VietQrPosterInput,
} from "./vietqr-poster"
import { renderPosterToCanvas } from "./vietqr-poster-canvas"

const REAL_VALID_INPUT: VietQrPosterInput = {
  bankBin: "970436",
  accountNumber: "0011012345678",
  accountHolderName: "Nguyễn Văn Bình",
  campaignTitle: "Xây thư viện sách cho điểm trường Bản Mây",
  organizerName: "Quỹ Khuyến Học Bản Mây",
  targetAmountVnd: "100.000.000",
  presetAmountVnd: "200.000",
  transferNote: "Ủng hộ thư viện Đắk Lắk",
  deadlineDate: "2026-12-31",
  dedicatedAccountDeclared: true,
  beneficiaryNote: "Bàn giao sách tại trường kèm hóa đơn GTGT và sao kê công khai",
}

function createMockCanvas(options: { withTransforms?: boolean } = {}) {
  const withTransforms = options.withTransforms ?? true
  const fonts: string[] = []
  const drawnTexts: string[] = []
  let currentFont = ""

  const ctx: Record<string, unknown> = {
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
    fillText: vi.fn((text: string) => {
      drawnTexts.push(text)
    }),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
  }

  if (withTransforms) {
    ctx.save = vi.fn()
    ctx.translate = vi.fn()
    ctx.rotate = vi.fn()
    ctx.restore = vi.fn()
  }

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement

  return { canvas, ctx, fonts, drawnTexts }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("vietqr-poster browser-local engine (DOS/Give#585)", () => {
  describe("EMVCo VietQR byte-for-byte parity with @/server/vietqr", () => {
    it("matches server crc16 on standard CCITT-FALSE check value and UTF-8 bytes", () => {
      expect(crc16CcittFalse("123456789")).toBe("29B1")
      expect(crc16CcittFalse("123456789")).toBe(crc16("123456789"))

      const utf8Text = "0002010102125802VN62090805ĐắkL6304"
      expect(crc16CcittFalse(utf8Text)).toBe(crc16(utf8Text))
    })

    it("matches server encodeVietQr byte-for-byte for static QR (no amount, no note)", () => {
      const browserPayload = encodeBrowserVietQr({
        bin: "970436",
        accountNumber: "0011012345678",
      })
      const serverPayload = encodeVietQr({
        bankBin: "970436",
        consumerId: "0011012345678",
        service: "account",
      })

      expect(browserPayload).toBe(serverPayload)
      expect(hasValidVietQrCrc(browserPayload)).toBe(true)
      expect(hasValidCrc(browserPayload)).toBe(true)
      expect(browserPayload).toContain("010211")
      expect(browserPayload).not.toContain("540")
    })

    it("matches server encodeVietQr byte-for-byte for static QR with transfer note", () => {
      const browserPayload = encodeBrowserVietQr({
        bin: "970415",
        accountNumber: "1029384756",
        amountVnd: null,
        transferNote: "Hoc bong vung cao 2026",
      })
      const serverPayload = encodeVietQr({
        bankBin: "970415",
        consumerId: "1029384756",
        service: "account",
        purpose: "Hoc bong vung cao 2026",
      })

      expect(browserPayload).toBe(serverPayload)
      expect(hasValidVietQrCrc(browserPayload)).toBe(true)
    })

    it("matches server encodeVietQr & buildDonationPayload byte-for-byte for dynamic BigInt VND QR", () => {
      const cases = [
        { bin: "970403", accountNumber: "0011012345678", amountVnd: 250_000n, note: "GV7K2M9Q" },
        { bin: "970436", accountNumber: "1012345678", amountVnd: 200_000n, note: "Ung ho vien phi Minh An" },
        { bin: "970422", accountNumber: "888899990001", amountVnd: MAX_VIETQR_VND, note: "Du an nuoc sach 2026" },
      ] as const

      for (const tc of cases) {
        const browserPayload = encodeBrowserVietQr({
          bin: tc.bin,
          accountNumber: tc.accountNumber,
          amountVnd: tc.amountVnd,
          transferNote: tc.note,
        })
        const serverPayload = encodeVietQr({
          bankBin: tc.bin,
          consumerId: tc.accountNumber,
          service: "account",
          amount: tc.amountVnd,
          purpose: tc.note,
        })

        expect(browserPayload).toBe(serverPayload)
        expect(hasValidVietQrCrc(browserPayload)).toBe(true)
        expect(hasValidCrc(browserPayload)).toBe(true)
        expect(browserPayload).toContain("010212")
      }

      // Exact parity with buildDonationPayload reference vector
      expect(
        encodeBrowserVietQr({
          bin: "970403",
          accountNumber: "0011012345678",
          amountVnd: 250_000n,
          transferNote: "GV7K2M9Q",
        })
      ).toBe(
        buildDonationPayload({
          bankBin: "970403",
          accountNumber: "0011012345678",
          amount: 250_000n,
          addInfo: "GV7K2M9Q",
        })
      )
    })

    it("matches server encodeVietQr byte-for-byte when normalizing Vietnamese diacritic notes", () => {
      const rawNote = "Ủng hộ đồng bào Đắk Lắk ❤️"
      const normalized = normalizeTransferNoteAscii(rawNote)
      expect(normalized).toBe("Ung ho dong bao Dak Lak")

      const browserPayload = encodeBrowserVietQr({
        bin: "970418",
        accountNumber: "21510001234567",
        amountVnd: 500_000n,
        transferNote: rawNote,
      })
      const serverPayload = encodeVietQr({
        bankBin: "970418",
        consumerId: "21510001234567",
        service: "account",
        amount: 500_000n,
        purpose: normalized,
      })

      expect(browserPayload).toBe(serverPayload)
    })

    it("treats amountVnd=0n as static QR and rejects invalid BIN, account, negative or overflow amount", () => {
      const zeroAsStatic = encodeBrowserVietQr({
        bin: "970436",
        accountNumber: "0011012345678",
        amountVnd: 0n,
      })
      expect(zeroAsStatic).toContain("010211")

      expect(() => encodeBrowserVietQr({ bin: "9704", accountNumber: "0011012345678" })).toThrow(BrowserVietQrError)
      expect(() => encodeBrowserVietQr({ bin: "970436", accountNumber: "" })).toThrow(BrowserVietQrError)
      expect(() => encodeBrowserVietQr({ bin: "970436", accountNumber: "0011012345678", amountVnd: -1n })).toThrow(
        BrowserVietQrError
      )
      expect(() =>
        encodeBrowserVietQr({ bin: "970436", accountNumber: "0011012345678", amountVnd: 10_000_000_000_000n })
      ).toThrow(BrowserVietQrError)
    })
  })

  describe("normalizers, BigInt VND parser & formatter", () => {
    it("normalizes Vietnamese diacritics including Đ/đ, strips emoji/control chars, and caps at <= 25 chars", () => {
      expect(normalizeTransferNoteAscii("Đóng góp xây trường Đắk Nông")).toBe("Dong gop xay truong Dak N")
      expect(normalizeTransferNoteAscii("đồng bào bị ảnh hưởng bão lũ")).toBe("dong bao bi anh huong bao")
      expect(normalizeTransferNoteAscii("ÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬ ÉÈẺẼẸÊẾỀỂỄỆ", 25)).toBe("AAAAAAAAAAAAAAAAA EEEEEEE")
      expect(normalizeTransferNoteAscii("  Cứu trợ ❤️\n\tmiền Trung!  ")).toBe("Cuu tro mien Trung!")
      expect(normalizeTransferNoteAscii("Ủng hộ quỹ học bổng", 10)).toBe("Ung ho quy")
      expect(normalizeTransferNoteAscii("Ủng hộ quỹ", 50).length).toBeLessThanOrEqual(25)
      expect(normalizeTransferNoteAscii("   ")).toBe("")
    })

    it("normalizes and validates account numbers and account holder names", () => {
      expect(normalizeAccountNumber(" 0011-0123 45678 ")).toBe("0011012345678")
      expect(normalizeAccountNumber("ab12-3456")).toBe("AB123456")
      expect(isValidAccountNumber("0011-0123 45678")).toBe(true)
      expect(isValidAccountNumber("123456")).toBe(true)
      expect(isValidAccountNumber("12345678901234567890")).toBe(true)

      expect(isValidAccountNumber("12345")).toBe(false)
      expect(isValidAccountNumber("123456789012345678901")).toBe(false)
      expect(isValidAccountNumber("001101234567đ")).toBe(false)
      expect(isValidAccountNumber("0011_012345")).toBe(false)

      expect(normalizeAccountHolderName("  nguyễn   văn   đức \n")).toBe("NGUYỄN VĂN ĐỨC")
    })

    it("parses exact positive BigInt VND and rejects floats, negatives, zero, and >13-digit overflow", () => {
      expect(parsePositiveVndBigInt("200000")).toBe(200_000n)
      expect(parsePositiveVndBigInt("200.000")).toBe(200_000n)
      expect(parsePositiveVndBigInt("200.000 ₫")).toBe(200_000n)
      expect(parsePositiveVndBigInt("1,500,000 VND")).toBe(1_500_000n)
      expect(parsePositiveVndBigInt("50 000 000 đ")).toBe(50_000_000n)
      expect(parsePositiveVndBigInt("000250000")).toBe(250_000n)
      expect(parsePositiveVndBigInt("9999999999999")).toBe(9_999_999_999_999n)
      expect(parsePositiveVndBigInt("9.999.999.999.999")).toBe(9_999_999_999_999n)

      for (const bad of [
        "",
        "   ",
        "0",
        "000",
        "-200000",
        "-50.000",
        "+200000",
        "1.5",
        "1,5",
        "200.000,50",
        "100.50",
        "1e6",
        "200k",
        "abc",
        "10000000000000", // 14 digits overflow
        "10.000.000.000.000",
      ]) {
        expect(parsePositiveVndBigInt(bad), bad).toBeNull()
      }
    })

    it("formats exact BigInt VND with Vietnamese dot grouping", () => {
      expect(formatVndExact(0n)).toBe("0 ₫")
      expect(formatVndExact(200_000n)).toBe("200.000 ₫")
      expect(formatVndExact(9_999_999_999_999n)).toBe("9.999.999.999.999 ₫")
      expect(formatVndExact(BigInt("9007199254740993123"))).toBe("9.007.199.254.740.993.123 ₫")
    })
  })

  describe("evaluatePosterInput, Decree 93 Article 8.2 checks & demo detection", () => {
    it("evaluates a complete real campaign cleanly with zero errors/warnings and valid QR matrix", () => {
      const result = evaluatePosterInput(REAL_VALID_INPUT, "2026-12-01")
      expect(result.isValid).toBe(true)
      expect(result.hasErrors).toBe(false)
      expect(result.hasWarnings).toBe(false)
      expect(result.isDemoPlaceholder).toBe(false)
      expect(result.qrPayload).not.toBeNull()
      expect(result.qrMatrix).not.toBeNull()
      expect(result.qrMatrix!.size).toBeGreaterThan(20)
      expect(result.model).not.toBeNull()
      expect(result.model!.isDynamicQr).toBe(true)
      expect(result.model!.bankShortName).toBe("Vietcombank")
      expect(result.model!.accountHolderName).toBe("NGUYỄN VĂN BÌNH")
      expect(result.model!.targetAmountText).toBe("100.000.000 ₫")
      expect(result.model!.presetAmountText).toBe("200.000 ₫")
      expect(result.model!.transferNoteAscii).toBe("Ung ho thu vien Dak Lak")
      expect(result.model!.deadlineDateDisplay).toBe("31/12/2026")
      expect(result.model!.durationDays).toBe(30)
      expect(result.model!.exceedsDecree93Limit).toBe(false)
      expect(result.model!.isPastDeadline).toBe(false)
    })

    it("enforces Decree 93 Article 8.2 (>90 days scoped warning) and past-deadline warnings precisely", () => {
      // Exactly 90 days -> allowed without Decree 93 warning
      const day90 = evaluatePosterInput(
        { ...REAL_VALID_INPUT, deadlineDate: addCalendarDaysIso("2026-12-01", 90) },
        "2026-12-01"
      )
      expect(day90.diagnostics.some((d) => d.code === "decree93_exceeds_90_days")).toBe(false)
      expect(day90.model!.exceedsDecree93Limit).toBe(false)

      // 91 days -> Decree 93 Article 8.2 warning with accurate disaster/epidemic/incident scope (never Article 7)
      const day91 = evaluatePosterInput(
        { ...REAL_VALID_INPUT, deadlineDate: addCalendarDaysIso("2026-12-01", 91) },
        "2026-12-01"
      )
      const over90Diag = day91.diagnostics.find((d) => d.code === "decree93_exceeds_90_days")
      expect(over90Diag).toBeDefined()
      expect(over90Diag!.title).toContain("Khoản 2 Điều 8")
      expect(over90Diag!.title).not.toContain("Điều 7")
      expect(over90Diag!.message).toContain("Khoản 2 Điều 8")
      expect(over90Diag!.message).toContain("ngày phát động cuộc vận động")
      expect(over90Diag!.message).toContain("thiên tai, dịch bệnh, sự cố")
      expect(over90Diag!.message).toContain("cam kết")
      expect(over90Diag!.message).toContain("Ban Vận động cấp tỉnh trở lên")
      expect(over90Diag!.message).toContain("không tự gia hạn")
      expect(over90Diag!.message).toContain("Điểm a Khoản 1 Điều 9")
      expect(over90Diag!.message).toContain("Điều 17 & Mẫu số 01 Phụ lục")
      expect(over90Diag!.message).toContain("bệnh hiểm nghèo")
      expect(over90Diag!.message).not.toContain("Điều 7")
      expect(day91.model!.exceedsDecree93Limit).toBe(true)
      expect(day91.hasWarnings).toBe(true)
      const day91Svg = buildPosterSvg(day91.model!, { format: "feed_4x5", theme: "emerald" })
      const day91Captions = buildPosterCaptions(day91.model!)
      expect(day91Svg).toContain("(91 ngày)")
      expect(day91Svg).not.toContain(">90 ngày")
      expect(day91Captions.facebook).toContain("(91 ngày)")
      expect(day91Captions.facebook).not.toContain(">90 ngày")

      // Past deadline -> warning
      const past = evaluatePosterInput({ ...REAL_VALID_INPUT, deadlineDate: "2026-11-30" }, "2026-12-01")
      expect(past.diagnostics.some((d) => d.code === "deadline_in_past")).toBe(true)
      expect(past.model!.isPastDeadline).toBe(true)

      // Invalid calendar date -> error
      const invalidDate = evaluatePosterInput({ ...REAL_VALID_INPUT, deadlineDate: "2026-02-30" }, "2026-12-01")
      expect(invalidDate.diagnostics.some((d) => d.code === "invalid_deadline_date")).toBe(true)
      expect(invalidDate.isValid).toBe(false)
    })

    it("detects synthetic demo placeholder accounts reliably while allowing real accounts", () => {
      for (const demo of ["0000000000", "1111111111", "9999999999", "000000", "1234567890", "DEMO12345"]) {
        expect(isDemoPlaceholderAccount(demo), demo).toBe(true)
      }
      for (const real of ["0011012345678", "1029384756", "19036281940012", "8866123456"]) {
        expect(isDemoPlaceholderAccount(real), real).toBe(false)
      }

      const evaluatedDemo = evaluatePosterInput(
        { ...REAL_VALID_INPUT, accountNumber: DEMO_PLACEHOLDER_ACCOUNT },
        "2026-12-01"
      )
      expect(evaluatedDemo.isDemoPlaceholder).toBe(true)
      expect(evaluatedDemo.model!.isDemoPlaceholder).toBe(true)
      expect(evaluatedDemo.diagnostics.some((d) => d.code === "demo_placeholder_account")).toBe(true)
    })

    it("reports blocking errors for invalid BIN, account, holder, title, and invalid VND strings", () => {
      const bad = evaluatePosterInput({
        bankBin: "000000",
        accountNumber: "123",
        accountHolderName: "   ",
        campaignTitle: "",
        targetAmountVnd: "1.5",
        presetAmountVnd: "10000000000000",
      })
      expect(bad.isValid).toBe(false)
      expect(bad.hasErrors).toBe(true)
      expect(bad.qrPayload).toBeNull()
      expect(bad.qrMatrix).toBeNull()
      expect(bad.model).toBeNull()

      const codes = bad.diagnostics.map((d) => d.code)
      expect(codes).toContain("invalid_bank_bin")
      expect(codes).toContain("invalid_account_number")
      expect(codes).toContain("missing_account_holder")
      expect(codes).toContain("missing_campaign_title")
      expect(codes).toContain("invalid_target_amount")
      expect(codes).toContain("invalid_preset_amount")

      const allDiagnosticCopy = bad.diagnostics.map((d) => `${d.title} ${d.message}`).join(" ")
      expect(allDiagnosticCopy).not.toMatch(
        /\b(?:DOSafe|NAPAS\d*|EMVCo|QRIBFTTA|BIN|ASCII)\b|DOS\s*Claw|CRC-16|CCITT-FALSE/i
      )
    })

    it("ships 4 Vietnamese presets strictly using synthetic 0000000000 placeholder and [MẪU MINH HỌA]", () => {
      expect(VIETQR_POSTER_PRESETS).toHaveLength(4)
      expect(VIETQR_POSTER_PRESETS.map((p) => p.id)).toEqual([
        "emergency_medical",
        "highland_scholarship",
        "disaster_relief",
        "community_project",
      ])

      for (const preset of VIETQR_POSTER_PRESETS) {
        expect(preset.input.accountNumber).toBe(DEMO_PLACEHOLDER_ACCOUNT)
        expect(preset.input.campaignTitle).toContain(DEMO_MARKER_PREFIX)
        expect(preset.input.accountHolderName).toContain(DEMO_MARKER_PREFIX)
        expect(preset.defaultDurationDays).toBeLessThanOrEqual(90)

        const evaluated = evaluatePosterInput(buildPresetPosterInput(preset.id, "2026-12-01"), "2026-12-01")
        expect(evaluated.isValid).toBe(true)
        expect(evaluated.isDemoPlaceholder).toBe(true)
        expect(evaluated.qrPayload).not.toBeNull()
        expect(hasValidVietQrCrc(evaluated.qrPayload!)).toBe(true)
      }
    })
  })

  describe("vector SVG renderer (buildPosterSvg)", () => {
    it("renders valid crisp SVG across all 3 formats and 3 themes with mandatory Decree 93 & non-custody footer", () => {
      const model = evaluatePosterInput(REAL_VALID_INPUT, "2026-12-01").model!
      expect(POSTER_FORMAT_LIST).toHaveLength(3)
      expect(POSTER_THEME_LIST).toHaveLength(3)

      const formatIds: PosterFormatId[] = ["feed_4x5", "story_9x16", "square_1x1"]
      const themeIds: PosterThemeId[] = ["emerald", "ink", "warm"]

      for (const format of formatIds) {
        const spec = POSTER_FORMATS[format]
        for (const theme of themeIds) {
          const themeSpec = POSTER_THEMES[theme]
          const svg = buildPosterSvg(model, { format, theme })

          expect(svg.startsWith("<svg ")).toBe(true)
          expect(svg.endsWith("</svg>")).toBe(true)
          expect(svg).toContain(`viewBox="0 0 ${spec.width} ${spec.height}"`)
          expect(svg).toContain(`fill="${themeSpec.bg}"`)
          expect(svg).toContain('<path d="M')
          expect(svg).toContain("Vietcombank")
          expect(svg).toContain("0011012345678")
          expect(svg).toContain("NGUYỄN VĂN BÌNH")
          expect(svg).toContain("200.000 ₫")
          expect(svg).toContain("Ung ho thu vien Dak Lak")
          expect(svg).toContain("NGHỊ ĐỊNH 93/2021/NĐ-CP")
          expect(svg).toContain(NON_CUSTODY_FOOTER_LINE_1)
          expect(svg).toContain(NON_CUSTODY_FOOTER_LINE_2)
          expect(svg).toContain(NON_CUSTODY_FOOTER_TEXT)
          expect(svg).not.toContain(DEMO_WATERMARK_TEXT)

          // Zero external image/font fetches inside SVG
          expect(svg).not.toMatch(/<image\b/i)
          expect(svg).not.toMatch(/@import/i)
          expect(svg).not.toMatch(/href="https?:/i)
        }
      }
    })

    it("stamps prominent demo watermark in SVG whenever isDemoPlaceholder is true", () => {
      const demoModel = evaluatePosterInput(
        buildPresetPosterInput("emergency_medical", "2026-12-01"),
        "2026-12-01"
      ).model!
      const svg = buildPosterSvg(demoModel, { format: "feed_4x5", theme: "emerald" })

      expect(demoModel.isDemoPlaceholder).toBe(true)
      expect(svg).toContain(DEMO_WATERMARK_TEXT)
      expect(svg).toContain("rotate(-18)")
    })

    it("strictly XML-escapes XSS payloads in every user-controlled SVG field", () => {
      expect(escapeSvgText(`<script>alert("x" & 'y')</script>`)).toBe(
        "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;"
      )

      const xssInput: VietQrPosterInput = {
        bankBin: "970436",
        accountNumber: "0011012345678",
        accountHolderName: `NGUYEN <script>alert("a")</script> & 'B'`,
        campaignTitle: `<img src=x onerror=alert(1)> Quỹ & "Cộng Đồng"`,
        organizerName: `<svg onload=alert(1)> Tổ chức`,
        targetAmountVnd: "50.000.000",
        transferNote: `Ung ho <script> & "1"`,
        beneficiaryNote: `<iframe src="evil"></iframe> Hồ sơ & biên bản`,
      }

      const model = evaluatePosterInput(xssInput, "2026-12-01").model!
      const svg = buildPosterSvg(model, { format: "story_9x16", theme: "warm" })

      expect(svg).not.toContain("<script")
      expect(svg).not.toContain("<img")
      expect(svg).not.toContain("<iframe")
      expect(svg).not.toContain("<svg onload")
      expect(svg).toContain("&lt;img src=x onerror=alert(1)&gt;")
      expect(svg).toContain("&amp;")
    })
  })

  describe("Canvas 2D renderer (renderPosterToCanvas)", () => {
    it("renders crisp 1080px outputs across all formats and themes with computed fonts and non-custody footer", () => {
      const computedFamily = '"__Be_Vietnam_Pro_test", sans-serif'
      vi.stubGlobal("document", { body: {} })
      vi.stubGlobal(
        "getComputedStyle",
        vi.fn(() => ({ fontFamily: computedFamily }))
      )

      const model = evaluatePosterInput(REAL_VALID_INPUT, "2026-12-01").model!
      for (const format of ["feed_4x5", "story_9x16", "square_1x1"] as const) {
        const spec = POSTER_FORMATS[format]
        for (const theme of ["emerald", "ink", "warm"] as const) {
          const mock = createMockCanvas()
          renderPosterToCanvas(mock.canvas, model, { format, theme })

          expect(mock.canvas.width).toBe(spec.width)
          expect(mock.canvas.height).toBe(spec.height)
          expect(mock.fonts.some((f) => f.includes(computedFamily))).toBe(true)
          expect(mock.fonts.some((f) => f.includes("ui-monospace"))).toBe(true)
          expect(mock.drawnTexts).toContain("Vietcombank")
          expect(mock.drawnTexts).toContain("0011012345678")
          expect(mock.drawnTexts).toContain(NON_CUSTODY_FOOTER_LINE_1)
          expect(mock.drawnTexts.some((t) => t.includes(NON_CUSTODY_FOOTER_LINE_2))).toBe(true)
          expect(mock.drawnTexts).not.toContain(DEMO_WATERMARK_TEXT)
        }
      }
    })

    it("draws demo watermark stamp on Canvas when isDemoPlaceholder is true (with and without canvas transforms)", () => {
      const demoModel = evaluatePosterInput(
        buildPresetPosterInput("highland_scholarship", "2026-12-01"),
        "2026-12-01"
      ).model!

      const withRotate = createMockCanvas({ withTransforms: true })
      renderPosterToCanvas(withRotate.canvas, demoModel, { format: "feed_4x5", theme: "emerald" })
      expect(withRotate.drawnTexts).toContain(DEMO_WATERMARK_TEXT)
      expect(withRotate.ctx.rotate).toHaveBeenCalled()

      const withoutRotate = createMockCanvas({ withTransforms: false })
      renderPosterToCanvas(withoutRotate.canvas, demoModel, { format: "square_1x1", theme: "ink" })
      expect(withoutRotate.drawnTexts).toContain(DEMO_WATERMARK_TEXT)
    })
  })

  describe("Zalo / Facebook / Short caption kit (buildPosterCaptions)", () => {
    it("builds clean plain-text Vietnamese captions with Decree 93 details and Give attribution", () => {
      const model = evaluatePosterInput(REAL_VALID_INPUT, "2026-12-01").model!
      const captions = buildPosterCaptions(model)

      for (const text of [captions.facebook, captions.zalo, captions.short]) {
        expect(text).not.toContain("<")
        expect(text).not.toContain(">")
        expect(text).not.toContain(DEMO_MARKER_PREFIX)
        expect(text).toContain("Vietcombank")
        expect(text).toContain("0011012345678")
        expect(text).toContain("Ung ho thu vien Dak Lak")
      }

      expect(captions.facebook).toContain("NGHỊ ĐỊNH 93/2021/NĐ-CP")
      expect(captions.facebook).toContain("100.000.000 ₫")
      expect(captions.facebook).toContain("200.000 ₫")
      expect(captions.facebook).toContain("31/12/2026")
      expect(captions.facebook).toContain(NON_CUSTODY_FOOTER_TEXT)
      expect(captions.facebook).toContain(GIVE_STATEMENT_CHECKER_URL)
      expect(captions.facebook).toContain(GIVE_HOME_URL)

      expect(captions.zalo).toContain(GIVE_STATEMENT_CHECKER_URL)
      expect(captions.zalo).toContain(NON_CUSTODY_FOOTER_TEXT)

      expect(captions.short).toContain(GIVE_HOME_URL)
    })

    it("prepends clear [MẪU MINH HỌA] marker to all captions for demo placeholder models and strips HTML", () => {
      const demoPreset = buildPresetPosterInput("disaster_relief", "2026-12-01")
      const demoModel = evaluatePosterInput(
        { ...demoPreset, campaignTitle: "<b>[MẪU MINH HỌA]</b> Cứu trợ <script>alert(1)</script> bão lũ" },
        "2026-12-01"
      ).model!

      const captions = buildPosterCaptions(demoModel)
      expect(captions.facebook.startsWith(DEMO_MARKER_PREFIX)).toBe(true)
      expect(captions.zalo.startsWith(DEMO_MARKER_PREFIX)).toBe(true)
      expect(captions.short.startsWith(DEMO_MARKER_PREFIX)).toBe(true)

      for (const text of [captions.facebook, captions.zalo, captions.short]) {
        expect(text).not.toContain("<")
        expect(text).not.toContain(">")
      }
    })
  })

  describe("browser-local privacy & isolation invariants", () => {
    it.each(["vietqr-poster.ts", "vietqr-poster-canvas.ts"])(
      "contains ZERO server-only, storage, network fetch, or Node imports in %s",
      (fileName) => {
        const sourcePath = fileURLToPath(new URL(`./${fileName}`, import.meta.url))
        const source = readFileSync(sourcePath, "utf8")

        expect(source).not.toMatch(/server-only/)
        expect(source).not.toMatch(/@\/server\//)
        expect(source).not.toMatch(/\blocalStorage\b/)
        expect(source).not.toMatch(/\bsessionStorage\b/)
        expect(source).not.toMatch(/\bfetch\s*\(/)
        expect(source).not.toMatch(/\bXMLHttpRequest\b/)
        expect(source).not.toMatch(/from\s+["']node:/)
      }
    )
  })
})
