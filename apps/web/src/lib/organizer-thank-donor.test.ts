import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import {
  buildOrganizerThankDonorCaption,
  buildOrganizerThankDonorModel,
  containsGvCodeSafe,
  formatThankDonorAmount,
  formatThankDonorDate,
  ORGANIZER_THANK_DONOR_ANONYMOUS_NAME,
  ORGANIZER_THANK_DONOR_DIMENSIONS,
  ORGANIZER_THANK_DONOR_FALLBACK_CAMPAIGN,
  ORGANIZER_THANK_DONOR_FALLBACK_NAME,
  ORGANIZER_THANK_DONOR_HIDDEN_AMOUNT_NOTE,
  renderOrganizerThankDonorCanvas,
  resolveThankDonorName,
  type OrganizerThankDonorInput,
} from "./organizer-thank-donor"
import { detectTextPiiKinds } from "./pii-guard"

function makeMockCanvas() {
  const fillTexts: string[] = []
  const strokeCalls = { count: 0 }
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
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
    stroke: vi.fn(() => {
      strokeCalls.count += 1
    }),
    measureText: vi.fn((text: string) => ({ width: text.length * 14 })),
    fillText: vi.fn((text: string) => {
      fillTexts.push(text)
    }),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement
  return { canvas, ctx, fillTexts, strokeCalls }
}

const BASE_INPUT: OrganizerThankDonorInput = {
  campaignTitle: "Xây thư viện vùng cao 2026",
  campaignSlug: "xay-thu-vien-vung-cao",
  campaignType: "give",
  campaignIsPublic: true,
  donorName: "Nguyễn Minh",
  isAnonymous: false,
  amountVnd: 500_000,
  dateIso: "2026-11-10T04:00:00Z",
  origin: "https://give.vn",
}

describe("organizer-thank-donor (Give v123D, DOS/Give#1638)", () => {
  describe("static safety hygiene", () => {
    it("uses zero Safari < 16.4 lookbehind regexes and zero U+2014 em-dashes in source copy", () => {
      const dir = dirname(fileURLToPath(import.meta.url))
      const src = readFileSync(resolve(dir, "organizer-thank-donor.ts"), "utf8")
      expect(src).not.toContain("(?<=")
      expect(src).not.toContain("(?<!")
      expect(src).not.toContain("\u2014")
    })
  })

  describe("anonymous donor masking (Decree 13 zero-PII)", () => {
    it("unconditionally forces anonymous donors to 'Người ủng hộ ẩn danh' in model, caption, and PNG", () => {
      const model = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        isAnonymous: true,
        donorName: "Lê Bí Mật",
      })
      expect(model.donorName).toBe(ORGANIZER_THANK_DONOR_ANONYMOUS_NAME)
      expect(model.isAnonymous).toBe(true)
      expect(model.caption).toContain(ORGANIZER_THANK_DONOR_ANONYMOUS_NAME)
      expect(model.caption).not.toContain("Lê Bí Mật")
      expect(model.filename).toBe("give-cam-on-xay-thu-vien-vung-cao.png")
      expect(model.filename).not.toContain("bi-mat")

      const { canvas, fillTexts } = makeMockCanvas()
      const rendered = renderOrganizerThankDonorCanvas(canvas, model)
      expect(rendered).toBe(true)
      expect(canvas.width).toBe(ORGANIZER_THANK_DONOR_DIMENSIONS.width)
      expect(canvas.height).toBe(ORGANIZER_THANK_DONOR_DIMENSIONS.height)
      expect(fillTexts.join(" ")).toContain(ORGANIZER_THANK_DONOR_ANONYMOUS_NAME)
      expect(fillTexts.join(" ")).not.toContain("Lê Bí Mật")
      expect(fillTexts.join(" ")).not.toContain("\u2014")
    })

    it("falls back to 'Người ủng hộ' when non-anonymous name is empty or pure PII", () => {
      expect(resolveThankDonorName({ isAnonymous: false, donorName: "   " })).toBe(ORGANIZER_THANK_DONOR_FALLBACK_NAME)
      expect(resolveThankDonorName({ isAnonymous: false, donorName: "0912345678" })).toBe(
        ORGANIZER_THANK_DONOR_FALLBACK_NAME
      )
      expect(resolveThankDonorName({ isAnonymous: false, donorName: "donor@example.vn" })).toBe(
        ORGANIZER_THANK_DONOR_FALLBACK_NAME
      )
      expect(resolveThankDonorName({ isAnonymous: false, donorName: "GV7K3M9P" })).toBe(
        ORGANIZER_THANK_DONOR_FALLBACK_NAME
      )
    })
  })

  describe("hide-amount toggle & honest amount handling", () => {
    it("shows formatted VND amount by default and strictly omits all VND figures when hideAmount is true", () => {
      const shown = buildOrganizerThankDonorModel(BASE_INPUT, { hideAmount: false })
      expect(shown.amountText).toBe("500.000 ₫")
      expect(shown.hideAmount).toBe(false)
      expect(shown.caption).toContain("500.000 ₫")
      expect(shown.caption).not.toContain("\u2014")

      const hidden = buildOrganizerThankDonorModel(BASE_INPUT, { hideAmount: true })
      expect(hidden.amountText).toBeNull()
      expect(hidden.hideAmount).toBe(true)
      expect(hidden.caption).not.toContain("500.000")
      expect(hidden.caption).not.toContain("₫")

      const { canvas: shownCanvas, fillTexts: shownText } = makeMockCanvas()
      renderOrganizerThankDonorCanvas(shownCanvas, shown)
      expect(shownText.join(" ")).toContain("500.000 ₫")

      const { canvas: hiddenCanvas, fillTexts: hiddenText } = makeMockCanvas()
      renderOrganizerThankDonorCanvas(hiddenCanvas, hidden)
      expect(hiddenText.join(" ")).toContain(ORGANIZER_THANK_DONOR_HIDDEN_AMOUNT_NOTE)
      expect(hiddenText.join(" ")).not.toContain("500.000")
      expect(hiddenText.join(" ")).not.toContain("₫")
    })

    it("hides non-positive or non-finite amounts automatically", () => {
      expect(formatThankDonorAmount(0)).toBeNull()
      expect(formatThankDonorAmount(-50_000)).toBeNull()
      expect(formatThankDonorAmount(Number.NaN)).toBeNull()
      expect(formatThankDonorAmount(Number.POSITIVE_INFINITY)).toBeNull()
      expect(formatThankDonorAmount(1_250_000, false)).toBe("1.250.000 ₫")
      expect(formatThankDonorAmount(1_250_000, true)).toBeNull()
    })
  })

  describe("zero GV... code, PII, and private slug leakage", () => {
    it("strips GV codes, phone numbers, emails, bank accounts, CCCD, and U+2014 em-dashes from donorName & campaignTitle", () => {
      const dirty: OrganizerThankDonorInput = {
        ...BASE_INPUT,
        donorName: "Anh Hùng GV7K3M9P SĐT: 0912 345 678 donor@gmail.com STK 123456789012",
        campaignTitle: "Xây trường — GV-DEMO-204 (0987654321) test@give.vn SĐT: 912.345.678 CCCD 079099123456",
      }

      const model = buildOrganizerThankDonorModel(dirty)
      expect(model.donorName).toContain("Anh Hùng")
      expect(model.donorName).not.toContain("GV7K3M9P")
      expect(model.donorName).not.toContain("0912")
      expect(model.donorName).not.toContain("gmail.com")
      expect(model.donorName).not.toContain("123456789012")

      expect(model.campaignTitle).not.toContain("GV-DEMO-204")
      expect(model.campaignTitle).not.toContain("0987654321")
      expect(model.campaignTitle).not.toContain("test@give.vn")
      expect(model.campaignTitle).not.toContain("912.345.678")
      expect(model.campaignTitle).not.toContain("079099123456")
      expect(model.campaignTitle).not.toContain("\u2014")

      expect(containsGvCodeSafe(model.caption)).toBe(false)
      expect(detectTextPiiKinds(model.caption)).toEqual([])
      expect(model.caption).not.toContain("\u2014")
      expect(model.caption).not.toContain("GV")
      expect(model.caption).not.toContain("912.345.678")

      const { canvas, fillTexts } = makeMockCanvas()
      renderOrganizerThankDonorCanvas(canvas, model)
      const renderedText = fillTexts.join(" ")
      expect(containsGvCodeSafe(renderedText)).toBe(false)
      expect(detectTextPiiKinds(renderedText)).toEqual([])
      expect(renderedText).not.toContain("\u2014")
    })

    it("falls back to safe campaign label when campaignTitle is pure PII", () => {
      const model = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "0912345678 test@example.com GV7K3M9P",
      })
      expect(model.campaignTitle).toBe(ORGANIZER_THANK_DONOR_FALLBACK_CAMPAIGN)
      expect(detectTextPiiKinds(model.caption)).toEqual([])
      expect(containsGvCodeSafe(model.caption)).toBe(false)
    })

    it("preserves legitimate dotted VND amounts inside campaign titles without leaking labeled phones", () => {
      const model = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Học bổng 50.000.000 ₫ cho học sinh vùng cao",
      })
      expect(model.campaignTitle).toContain("50.000.000 ₫")
      expect(detectTextPiiKinds(model.caption)).toEqual([])
    })

    it("strips digit-bearing and separator-split GV reference codes without flagging Vietnamese words", () => {
      expect(containsGvCodeSafe("GV01234567")).toBe(true)
      expect(containsGvCodeSafe("GVCONF001")).toBe(true)
      expect(containsGvCodeSafe("GV7K3M9P")).toBe(true)
      expect(containsGvCodeSafe("GV-DEMO-204")).toBe(true)
      expect(containsGvCodeSafe("GV-7K3M9P")).toBe(true)
      expect(containsGvCodeSafe("GV\u20137K3M9P")).toBe(true)
      expect(containsGvCodeSafe("GV 7K2M-9QX")).toBe(true)
      expect(containsGvCodeSafe("GV.7K3M9P")).toBe(true)
      expect(containsGvCodeSafe("GV\u200b7K3M9P")).toBe(true)
      expect(containsGvCodeSafe("GV\u200b-DEMO-204")).toBe(true)
      expect(containsGvCodeSafe("Giáo viên vùng cao")).toBe(false)
      expect(containsGvCodeSafe("GV lớp 5A")).toBe(false)
    })

    it("strips zero-width-obfuscated tokens, grouped bank accounts, 11-digit phones, and multi-char separators", () => {
      const model = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        donorName: "Anh Hùng GV\u200b7K3M9P 1903 4567 8901 23 0912 - 345 - 678",
        campaignTitle:
          "Trường GV 7K2M-9QX S\u200bT\u200bK 1234 5678 9012 1903-4567-8901-23 0912 345 6789 donor\u200b@\u200bgmail.com",
      })
      for (const secret of ["7K3M9P", "7K2M", "1903", "1234", "0912", "6789", "gmail", "donor"]) {
        expect(model.caption).not.toContain(secret)
      }
      expect(containsGvCodeSafe(model.caption)).toBe(false)
      expect(detectTextPiiKinds(model.caption)).toEqual([])
    })

    it("strips phones and accounts glued to letters, slashes, or commas in both donorName and campaignTitle", () => {
      const gluedInputs = [
        ["Minh0912345678", "0912345678"],
        ["VCB19034567890123", "19034567890123"],
        ["STK/19034567890123", "19034567890123"],
        ["VCB,19034567890123", "19034567890123"],
      ] as const

      for (const [dirty, secret] of gluedInputs) {
        const fromName = buildOrganizerThankDonorModel({ ...BASE_INPUT, donorName: dirty })
        expect(fromName.donorName).not.toContain(secret)
        expect(fromName.caption).not.toContain(secret)
        expect(detectTextPiiKinds(fromName.caption)).toEqual([])

        const fromTitle = buildOrganizerThankDonorModel({ ...BASE_INPUT, campaignTitle: dirty })
        expect(fromTitle.campaignTitle).not.toContain(secret)
        expect(fromTitle.caption).not.toContain(secret)
        expect(detectTextPiiKinds(fromTitle.caption)).toEqual([])
      }

      // Two-digit bracketed prefixes aligned with ambassador-share-card.ts (DOS/Give#1647)
      for (const dirty of [
        "LH (09) 1234 5678",
        "LH (+84 9) 1234 5678",
        "LH (02) 4382 51234",
        "LH (+84) 912.345.678",
        "LH (09) 12.345.678",
      ]) {
        const res = buildOrganizerThankDonorModel({ ...BASE_INPUT, donorName: dirty })
        expect(res.caption).not.toContain("1234")
        expect(res.caption).not.toContain("4382")
        expect(res.caption).not.toContain("912.345.678")
        expect(res.caption).not.toContain("12.345.678")

        const resTitle = buildOrganizerThankDonorModel({ ...BASE_INPUT, campaignTitle: dirty })
        expect(resTitle.caption).not.toContain("12.345.678")
        expect(resTitle.caption).not.toContain("912.345.678")
      }

      // Donor names never get the ordinal+currency or short-tail exemption
      const donorOrdinal = buildOrganizerThankDonorModel({ ...BASE_INPUT, donorName: "Đợt (02) 50.000.000 đ" })
      expect(donorOrdinal.donorName).not.toContain("50.000.000")
      const donorShortTail = buildOrganizerThankDonorModel({ ...BASE_INPUT, donorName: "(09) 1234 567" })
      expect(donorShortTail.donorName).not.toContain("1234")

      // Benign two-digit ordinals in campaign titles before currency-suffixed VND, year ranges, or dates stay intact
      const ordinalVnd = buildOrganizerThankDonorModel({ ...BASE_INPUT, campaignTitle: "Đợt (02) 50.000.000 đ" })
      expect(ordinalVnd.campaignTitle).toBe("Đợt (02) 50.000.000 đ")
      const ordinalYear = buildOrganizerThankDonorModel({ ...BASE_INPUT, campaignTitle: "Khối (09) 2026-2027" })
      expect(ordinalYear.campaignTitle).toBe("Khối (09) 2026-2027")
      const ordinalDate = buildOrganizerThankDonorModel({ ...BASE_INPUT, campaignTitle: "Đêm nhạc (02) 20.12.2026" })
      expect(ordinalDate.campaignTitle).toBe("Đêm nhạc (02) 20.12.2026")
      const ordinalCount = buildOrganizerThankDonorModel({ ...BASE_INPUT, campaignTitle: "Đợt (02) 100.000 cây xanh" })
      expect(ordinalCount.campaignTitle).toBe("Đợt (02) 100.000 cây xanh")
      const ordinalMonth = buildOrganizerThankDonorModel({ ...BASE_INPUT, campaignTitle: "Giai đoạn (02) 12.2026" })
      expect(ordinalMonth.campaignTitle).toBe("Giai đoạn (02) 12.2026")

      // Contact-label prefix or "đồng hành" after dotted digits must still be scrubbed as phone PII
      const dongHanhPhone = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "LH (09) 12.345.678 đồng hành",
      })
      expect(dongHanhPhone.caption).not.toContain("12.345.678")
      const labelVndPhone = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "SĐT (09) 12.345.678 đ",
      })
      expect(labelVndPhone.caption).not.toContain("12.345.678")
    })

    it("preserves year + dotted counts/amounts and dotted date ranges in campaign titles", () => {
      const tet = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Tết 2026 1.000 phần quà",
      })
      expect(tet.campaignTitle).toBe("Tết 2026 1.000 phần quà")

      const scholarship = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Học bổng 2026 - 50.000.000 ₫",
      })
      expect(scholarship.campaignTitle).toBe("Học bổng 2026 - 50.000.000 ₫")

      const camp = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Trại hè 01.06.2026 - 30.06.2026",
      })
      expect(camp.campaignTitle).toBe("Trại hè 01.06.2026 - 30.06.2026")

      const undotted = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Tết 2026 1000 phần quà",
      })
      expect(undotted.campaignTitle).toBe("Tết 2026 1000 phần quà")

      const undottedDash = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Tết 2026 - 1000 phần quà",
      })
      expect(undottedDash.campaignTitle).toBe("Tết 2026 - 1000 phần quà")
    })

    it("preserves school-year ranges, trailing counts, dotted VND ranges, and year-range slugs while still rejecting PII-prefixed ranges", () => {
      const scholarship = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Học bổng năm học 2026-2027",
        campaignSlug: "hoc-bong-2026-2027",
      })
      expect(scholarship.campaignTitle).toBe("Học bổng năm học 2026-2027")
      expect(scholarship.shareUrl).toBe("https://give.vn/chien-dich/hoc-bong-2026-2027")
      expect(scholarship.filename).toBe("give-cam-on-hoc-bong-2026-2027.png")
      expect(scholarship.caption).toContain("Học bổng năm học 2026-2027")
      expect(scholarship.caption).toContain("https://give.vn/chien-dich/hoc-bong-2026-2027")

      const coats = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Áo ấm 2026-2027 500 suất",
        campaignSlug: "hoc-bong-2025-2026-7k3mz",
      })
      expect(coats.campaignTitle).toBe("Áo ấm 2026-2027 500 suất")
      expect(coats.shareUrl).toBe("https://give.vn/chien-dich/hoc-bong-2025-2026-7k3mz")
      expect(coats.caption).toContain("Nguyễn Minh")
      expect(coats.caption).toContain("Áo ấm 2026-2027 500 suất")
      expect(coats.caption).toContain("https://give.vn/chien-dich/hoc-bong-2025-2026-7k3mz")

      const vndRange = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "10.000.000 - 50.000.000 đồng",
      })
      expect(vndRange.campaignTitle).toBe("10.000.000 - 50.000.000 đồng")
      expect(vndRange.caption).toContain("10.000.000 - 50.000.000 đồng")

      const labeledYear = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Chiến dịch STK 2026-2027",
        campaignSlug: "ho-tro-stk-2026-2027",
      })
      expect(labeledYear.campaignTitle).not.toContain("2026-2027")
      expect(labeledYear.shareUrl).toBe("https://give.vn")

      const groupedAfterYear = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Học bổng 2026-2027 8901 2345",
        campaignSlug: "hoc-bong-2026-2027-8901-2345",
      })
      expect(groupedAfterYear.campaignTitle).toContain("2026-2027")
      expect(groupedAfterYear.campaignTitle).not.toContain("8901")
      expect(groupedAfterYear.shareUrl).toBe("https://give.vn")
    })

    it("preserves unformatted >=100M VND currency amounts in titles and keeps privacy note accurate", () => {
      const model = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignTitle: "Quỹ 150000000 đ cho học sinh vùng cao",
      })
      expect(model.campaignTitle).toContain("150000000 đ")
      expect(model.privacyNote).toBe("Không chứa mã giao dịch, số tài khoản hay thông tin liên hệ")
      expect(detectTextPiiKinds(model.caption)).toEqual([])
    })

    it("does not leak private/draft, invalid, hyphen-grouped account, or GV-coded slugs and sanitizes non-give.vn origins", () => {
      const draftModel = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignIsPublic: false,
        campaignSlug: "bi-mat-nhap",
        origin: "https://evil.example.com",
      })
      expect(draftModel.shareUrl).toBe("https://give.vn")
      expect(draftModel.displayUrl).toBe("give.vn")
      expect(draftModel.filename).toBe("give-cam-on-chien-dich.png")
      expect(draftModel.caption).not.toContain("bi-mat-nhap")
      expect(draftModel.caption).not.toContain("evil.example.com")

      const phoneSlugModel = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignIsPublic: true,
        campaignSlug: "ho-tro-0912345678",
      })
      expect(phoneSlugModel.shareUrl).toBe("https://give.vn")
      expect(phoneSlugModel.caption).not.toContain("0912345678")

      const groupedAcctSlug = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignIsPublic: true,
        campaignSlug: "ho-tro-1903-4567-8901-23",
      })
      expect(groupedAcctSlug.shareUrl).toBe("https://give.vn")
      expect(groupedAcctSlug.caption).not.toContain("1903")

      const gvSlug = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignIsPublic: true,
        campaignSlug: "ho-tro-gv-7k3m9p",
      })
      expect(gvSlug.shareUrl).toBe("https://give.vn")
      expect(gvSlug.caption).not.toContain("7k3m9p")
    })
  })

  describe("back campaigns, date formatting, and null 2D context safety", () => {
    it("uses Dự án badge, honest Ngày cam kết label for back campaigns, and formats Vietnam dates deterministically", () => {
      const model = buildOrganizerThankDonorModel({
        ...BASE_INPUT,
        campaignType: "back",
        dateIso: "2026-11-10T20:00:00Z",
      })
      expect(model.typeBadge).toBe("Dự án")
      expect(model.amountLabel).toBe("Số tiền đã thanh toán")
      expect(model.dateLabel).toBe("Ngày cam kết")
      expect(model.dateText).toBe("11/11/2026")
      expect(model.caption).toContain("đồng hành cùng dự án")
      expect(buildOrganizerThankDonorCaption({ ...BASE_INPUT, campaignType: "back" })).toBe(
        buildOrganizerThankDonorModel({ ...BASE_INPUT, campaignType: "back" }).caption
      )
      const giveModel = buildOrganizerThankDonorModel({ ...BASE_INPUT, campaignType: "give" })
      expect(giveModel.dateLabel).toBe("Ngày đăng ký ủng hộ")
    })

    it("returns null for invalid dates and false when canvas.getContext('2d') returns null", () => {
      expect(formatThankDonorDate(null)).toBeNull()
      expect(formatThankDonorDate("not-a-date")).toBeNull()
      const canvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
      expect(renderOrganizerThankDonorCanvas(canvas, buildOrganizerThankDonorModel(BASE_INPUT))).toBe(false)
    })
  })
})
