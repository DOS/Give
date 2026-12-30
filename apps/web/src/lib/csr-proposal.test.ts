import { describe, expect, it } from "vitest"

import { parseCsrFunnelSearchParams } from "./csr-funnel"
import {
  buildCsrA4ProposalText,
  buildCsrExecutivePitchMessage,
  buildCsrOutreachPitch,
  buildCsrPublicAnnouncementPost,
  clampDurationDays,
  computeCsrProposalMath,
  CSR_CORPORATE_INFO_URL,
  CSR_EXECUTIVE_PITCH_COPY_LABEL,
  CSR_EXECUTIVE_PITCH_TOAST_LABEL,
  CSR_NON_BINDING_DISCLAIMER,
  CSR_PROPOSAL_FAQS,
  CSR_PUBLIC_ANNOUNCEMENT_COPY_LABEL,
  CSR_PUBLIC_ANNOUNCEMENT_TOAST_LABEL,
  CSR_RATIO_OPTIONS,
  CSR_SECTOR_PRESETS,
  CSR_ZERO_CUSTODY_DISCLOSURE,
  formatBigIntCount,
  formatBigIntVnd,
  formatVndInputValue,
  getCsrRatioOption,
  getCsrSectorPreset,
  normalizeCsrProposalFields,
  parseLiveVndDigitsBigInt,
  parseVndBigInt,
  sanitizeProposalPlainText,
} from "./csr-proposal"
import { detectTextPiiKinds } from "./pii-guard"

describe("csr-proposal engine (DOS/Give#552)", () => {
  describe("parseVndBigInt & formatting", () => {
    it("parses bigint, integer number, and Vietnamese formatted VND strings accurately", () => {
      expect(parseVndBigInt(BigInt(5_000_000_000))).toBe(BigInt(5_000_000_000))
      expect(parseVndBigInt(250_000_000)).toBe(BigInt(250_000_000))
      expect(parseVndBigInt("100.000.000 ₫")).toBe(BigInt(100_000_000))
      expect(parseVndBigInt("250,000,000 VND")).toBe(BigInt(250_000_000))
      expect(parseVndBigInt("1 500 000 000 đ")).toBe(BigInt(1_500_000_000))
      expect(parseVndBigInt("50000000000")).toBe(BigInt(50_000_000_000))
    })

    it("rejects negative, non-finite, decimal, and malformed inputs as 0n", () => {
      expect(parseVndBigInt(BigInt(-500))).toBe(BigInt(0))
      expect(parseVndBigInt(-100_000)).toBe(BigInt(0))
      expect(parseVndBigInt(Number.NaN)).toBe(BigInt(0))
      expect(parseVndBigInt(Number.POSITIVE_INFINITY)).toBe(BigInt(0))
      expect(parseVndBigInt("1.5")).toBe(BigInt(0))
      expect(parseVndBigInt("1,5")).toBe(BigInt(0))
      expect(parseVndBigInt("100.000,50")).toBe(BigInt(0))
      expect(parseVndBigInt("-50.000")).toBe(BigInt(0))
      expect(parseVndBigInt("abc")).toBe(BigInt(0))
      expect(parseVndBigInt(null)).toBe(BigInt(0))
      expect(parseVndBigInt(undefined)).toBe(BigInt(0))
    })

    it("formats arbitrarily large BigInt VND values without floating-point precision loss", () => {
      // Exceeds Number.MAX_SAFE_INTEGER (9_007_199_254_740_991)
      const huge = BigInt("9007199254740993123")
      expect(formatBigIntCount(huge)).toBe("9.007.199.254.740.993.123")
      expect(formatBigIntVnd(huge)).toBe("9.007.199.254.740.993.123 ₫")
      expect(formatBigIntVnd(BigInt(0))).toBe("0 ₫")
      expect(formatVndInputValue(BigInt(0))).toBe("")
      expect(formatVndInputValue(BigInt(150_000_000))).toBe("150.000.000")
    })

    it("sanitizes live typed digits with a 15-digit safety ceiling", () => {
      expect(parseLiveVndDigitsBigInt("00150.000.000 đ")).toBe(BigInt(150_000_000))
      expect(parseLiveVndDigitsBigInt("000")).toBe(BigInt(0))
      expect(parseLiveVndDigitsBigInt("999999999999999999999")).toBe(BigInt("999999999999999"))
    })
  })

  describe("computeCsrProposalMath (exact BigInt arithmetic)", () => {
    it("computes standard 1:1 matching with full cap activation", () => {
      const math = computeCsrProposalMath({
        communityTargetVnd: BigInt(100_000_000),
        maxSponsorMatchVnd: BigInt(100_000_000),
        ratioId: "1:1",
        avgDonorGiftVnd: BigInt(200_000),
      })

      expect(math.ratioLabel).toBe("1:1")
      expect(math.uncappedSponsorMatchVnd).toBe(BigInt(100_000_000))
      expect(math.actualMatchedVnd).toBe(BigInt(100_000_000))
      expect(math.cappedByMatchCap).toBe(false)
      expect(math.unusedMatchCapVnd).toBe(BigInt(0))
      expect(math.communityNeededForFullCapVnd).toBe(BigInt(100_000_000))
      expect(math.totalProjectedImpactVnd).toBe(BigInt(200_000_000))
      expect(math.communitySharePercent).toBe(50)
      expect(math.sponsorSharePercent).toBe(50)
      expect(math.estimatedDonors).toBe(BigInt(500))
      expect(math.effectiveMultiplierLabel).toBe("2,0×")
      expect(math.singleDonorExample).toEqual({
        donationVnd: BigInt(200_000),
        sponsorMatchVnd: BigInt(200_000),
        totalImpactVnd: BigInt(400_000),
        cappedByMatchCap: false,
      })
    })

    it("enforces sponsor match cap strictly when uncapped match exceeds cap", () => {
      const math = computeCsrProposalMath({
        communityTargetVnd: BigInt(300_000_000),
        maxSponsorMatchVnd: BigInt(100_000_000),
        ratioId: "1:1",
      })

      expect(math.uncappedSponsorMatchVnd).toBe(BigInt(300_000_000))
      expect(math.actualMatchedVnd).toBe(BigInt(100_000_000))
      expect(math.cappedByMatchCap).toBe(true)
      expect(math.unusedMatchCapVnd).toBe(BigInt(0))
      expect(math.totalProjectedImpactVnd).toBe(BigInt(400_000_000))
      expect(math.communitySharePercent).toBe(75)
      expect(math.sponsorSharePercent).toBe(25)
      expect(math.effectiveMultiplierLabel).toBe("1,3×")
    })

    it("models 2:1 and 1:2 matching ratios accurately and tracks unused cap headroom", () => {
      const doubleMatch = computeCsrProposalMath({
        communityTargetVnd: BigInt(100_000_000),
        maxSponsorMatchVnd: BigInt(150_000_000),
        ratioId: "2:1",
      })
      expect(doubleMatch.ratioLabel).toBe("2:1")
      expect(doubleMatch.uncappedSponsorMatchVnd).toBe(BigInt(200_000_000))
      expect(doubleMatch.actualMatchedVnd).toBe(BigInt(150_000_000))
      expect(doubleMatch.cappedByMatchCap).toBe(true)
      expect(doubleMatch.communityNeededForFullCapVnd).toBe(BigInt(75_000_000))
      expect(doubleMatch.totalProjectedImpactVnd).toBe(BigInt(250_000_000))

      const halfMatch = computeCsrProposalMath({
        communityTargetVnd: BigInt(100_000_000),
        maxSponsorMatchVnd: BigInt(100_000_000),
        ratioId: "1:2",
      })
      expect(halfMatch.ratioLabel).toBe("1:2")
      expect(halfMatch.uncappedSponsorMatchVnd).toBe(BigInt(50_000_000))
      expect(halfMatch.actualMatchedVnd).toBe(BigInt(50_000_000))
      expect(halfMatch.cappedByMatchCap).toBe(false)
      expect(halfMatch.unusedMatchCapVnd).toBe(BigInt(50_000_000))
      expect(halfMatch.communityNeededForFullCapVnd).toBe(BigInt(200_000_000))
      expect(halfMatch.totalProjectedImpactVnd).toBe(BigInt(150_000_000))
      expect(halfMatch.effectiveMultiplierLabel).toBe("1,5×")
    })

    it("maintains exact BigInt precision at multi-billion and >MAX_SAFE_INTEGER VND scales", () => {
      const multiBillion = computeCsrProposalMath({
        communityTargetVnd: BigInt(25_000_000_000),
        maxSponsorMatchVnd: BigInt(20_000_000_000),
        ratioId: "1:1",
      })
      expect(multiBillion.actualMatchedVnd).toBe(BigInt(20_000_000_000))
      expect(multiBillion.totalProjectedImpactVnd).toBe(BigInt(45_000_000_000))
      expect(multiBillion.cappedByMatchCap).toBe(true)

      const ultraLargeCommunity = BigInt("10000000000000003") // odd integer > MAX_SAFE_INTEGER
      const ultraLargeCap = BigInt("20000000000000000")
      const ultra = computeCsrProposalMath({
        communityTargetVnd: ultraLargeCommunity,
        maxSponsorMatchVnd: ultraLargeCap,
        ratioId: "1:2",
      })
      expect(ultra.actualMatchedVnd).toBe(BigInt("5000000000000001"))
      expect(ultra.totalProjectedImpactVnd).toBe(BigInt("15000000000000004"))
    })

    it("clamps invalid, zero, negative, and oversized custom ratios safely", () => {
      const clampedLow = computeCsrProposalMath({
        communityTargetVnd: BigInt(10_000_000),
        maxSponsorMatchVnd: BigInt(50_000_000),
        ratioNum: 0,
        ratioDen: -3,
      })
      expect(clampedLow.ratioNum).toBe(BigInt(1))
      expect(clampedLow.ratioDen).toBe(BigInt(1))
      expect(clampedLow.actualMatchedVnd).toBe(BigInt(10_000_000))

      const clampedHigh = computeCsrProposalMath({
        communityTargetVnd: BigInt(10_000_000),
        maxSponsorMatchVnd: BigInt(500_000_000),
        ratioNum: 99,
        ratioDen: 1,
      })
      expect(clampedHigh.ratioNum).toBe(BigInt(10))
      expect(clampedHigh.actualMatchedVnd).toBe(BigInt(100_000_000))

      const zeroTarget = computeCsrProposalMath({
        communityTargetVnd: BigInt(0),
        maxSponsorMatchVnd: BigInt(100_000_000),
        ratioId: "1:1",
      })
      expect(zeroTarget.actualMatchedVnd).toBe(BigInt(0))
      expect(zeroTarget.totalProjectedImpactVnd).toBe(BigInt(0))
      expect(zeroTarget.communitySharePercent).toBe(0)
      expect(zeroTarget.sponsorSharePercent).toBe(0)
      expect(zeroTarget.estimatedDonors).toBe(BigInt(0))
    })
  })

  describe("Vietnamese CSR sector presets & helpers", () => {
    it("provides all 3 required Vietnamese CSR presets with 1:1 AER default", () => {
      expect(CSR_SECTOR_PRESETS.map((p) => p.id)).toEqual(["giao-duc", "nuoc-sach-moi-truong", "y-te-cuu-tro"])
      expect(CSR_RATIO_OPTIONS.find((r) => r.id === "1:1")?.recommended).toBe(true)
      expect(getCsrRatioOption("1:1").badge).toBe("Khuyến nghị hiệu quả nhất")
      expect(CSR_RATIO_OPTIONS.every((r) => !/\bAER\b/.test(r.badge))).toBe(true)
      expect(getCsrRatioOption("1:1").rationale).toContain("American Economic Review")

      for (const preset of CSR_SECTOR_PRESETS) {
        expect(getCsrSectorPreset(preset.id)).toEqual(preset)
        expect(preset.defaultRatioId).toBe("1:1")
        expect(preset.defaultCommunityTargetVnd).toBeGreaterThan(BigInt(0))
        expect(preset.defaultMaxSponsorMatchVnd).toBeGreaterThan(BigInt(0))
        expect(preset.impactDeliverables.length).toBeGreaterThanOrEqual(3)
      }
      expect(CSR_PROPOSAL_FAQS.length).toBeGreaterThanOrEqual(4)
    })

    it("clamps campaign duration to Decree 93 safe bounds (7..90 days)", () => {
      expect(clampDurationDays(undefined)).toBe(30)
      expect(clampDurationDays(2)).toBe(7)
      expect(clampDurationDays(120)).toBe(90)
      expect(clampDurationDays(45.9)).toBe(45)
    })
  })

  describe("XSS-safe plain-text outreach pitch & 1-page A4 proposal generators", () => {
    it("embeds zero-custody, Decree 93 reconciliation, and non-binding disclosures in both exports", () => {
      const input = {
        sectorId: "nuoc-sach-moi-truong" as const,
        organizerName: "Quỹ Nước Sạch Mekong",
        campaignTitle: "Máy lọc nước cho 5 điểm trường Cà Mau",
        targetLocality: "Huyện Năm Căn, Tỉnh Cà Mau",
        communityTargetVnd: BigInt(150_000_000),
        maxSponsorMatchVnd: BigInt(120_000_000),
        ratioId: "1:1" as const,
        sponsorCompanyName: "Công ty Cổ phần Xanh Việt",
        contactName: "Nguyễn Minh Anh",
        contactEmail: "csr@nuocsachmekong.org",
        contactPhone: "0901234567",
      }

      const pitch = buildCsrOutreachPitch(input)
      expect(pitch).toContain("Công ty Cổ phần Xanh Việt")
      expect(pitch).toContain("Quỹ Nước Sạch Mekong")
      expect(pitch).toContain("150.000.000 ₫")
      expect(pitch).toContain("120.000.000 ₫")
      expect(pitch).toContain("270.000.000 ₫")
      expect(pitch).toContain("không giữ tiền")
      expect(pitch).toContain("Nghị định 93/2021")
      expect(pitch).not.toMatch(/zero-custody/i)
      expect(pitch).not.toContain("Điều 7")
      expect(pitch).toContain("không phải hợp đồng cam kết pháp lý ràng buộc")
      expect(pitch).toContain("Nguyễn Minh Anh")
      expect(pitch).toContain("csr@nuocsachmekong.org")

      const a4 = buildCsrA4ProposalText(input)
      expect(a4).toContain("ĐỀ XUẤT HỢP TÁC TÀI TRỢ ĐỐI ỨNG CSR (1:1)")
      expect(a4).toContain("Công ty Cổ phần Xanh Việt")
      expect(a4).toContain("150.000.000 ₫")
      expect(a4).toContain("120.000.000 ₫")
      expect(a4).toContain("270.000.000 ₫")
      expect(a4).toContain("Khoản 2 Điều 8 Nghị định 93/2021/NĐ-CP")
      expect(a4).toContain("thiên tai, dịch bệnh, sự cố")
      expect(a4).not.toContain("Điều 7")
      expect(a4).not.toMatch(/zero-custody/i)
      expect(a4).toContain(CSR_ZERO_CUSTODY_DISCLOSURE)
      expect(a4).toContain(CSR_NON_BINDING_DISCLAIMER)
      expect(a4).toContain("Nguyễn Minh Anh")
      expect(a4).toContain("0901234567")
    })

    it("strips HTML angle brackets and control characters to keep exports strictly XSS-safe", () => {
      const malicious = {
        organizerName: "<script>alert('xss')</script>Quỹ\u0000Tốt",
        campaignTitle: "<img src=x onerror=alert(1)>Học bổng\r\nvùng cao",
        sponsorCompanyName: "<b>Acme Corp</b>\u0007",
        contactName: "An <svg/onload=alert(1)>",
        contactEmail: "a@b.vn<script>",
        contactPhone: "0909\u001f123456",
        impactSummary: "Hỗ trợ <iframe src=evil></iframe> 100 em nhỏ",
      }

      const normalized = normalizeCsrProposalFields(malicious)
      expect(normalized.organizerName).not.toMatch(/[<>]/)
      expect(normalized.organizerName).not.toMatch(/[\u0000-\u001f\u007f]/)
      expect(normalized.campaignTitle).not.toMatch(/[<>]/)
      expect(normalized.sponsorCompanyName).toBe("bAcme Corp/b")

      const pitch = buildCsrOutreachPitch(malicious)
      const a4 = buildCsrA4ProposalText(malicious)
      for (const output of [pitch, a4]) {
        expect(output).not.toContain("<")
        expect(output).not.toContain(">")
        expect(output).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/)
      }

      expect(sanitizeProposalPlainText("   <>  ", "fallback")).toBe("fallback")
    })
  })

  describe("buildCsrExecutivePitchMessage (Give v105E, DOS/Give#1439)", () => {
    const FORBIDDEN_TAX_CLAIMS_RE =
      /20\s*%|TT\s*96\/2015|Thông tư 96|96\/2015|thuế|TNDN|\bCIT\b|khấu trừ|miễn thuế|tiết kiệm thuế/i
    const BANNED_JARGON_RE =
      /\bNAPAS\b|\bBIN\b|DOSafe|Tingee|DOS\s*Claw|\bAER\b|bốn mắt|4 lớp|gemini-|zero-custody|0%\s*giữ\s*(?:hộ\s*)?tiền|Điều 7/i

    it("formats a crisp 5–6 line plain-Vietnamese executive pitch with accurate VND, ratio, 0% fee ledger, CSR certificate link, and round-trip zero-PII scenario link", () => {
      expect(CSR_EXECUTIVE_PITCH_COPY_LABEL).toBe("Chép tin nhắn gửi Sếp / Ban CSR")
      expect(CSR_EXECUTIVE_PITCH_TOAST_LABEL).toBe("tin nhắn gửi Sếp / Ban CSR")
      expect(CSR_CORPORATE_INFO_URL).toBe("https://give.vn/doanh-nghiep")

      const message = buildCsrExecutivePitchMessage()
      const lines = message.split("\n")
      expect(lines.length).toBeGreaterThanOrEqual(5)
      expect(lines.length).toBeLessThanOrEqual(6)

      expect(message).toContain("Gửi Sếp / Ban CSR:")
      expect(message).toContain("1:1")
      expect(message).toContain("100.000.000 ₫")
      expect(message).toContain("200.000.000 ₫")
      expect(message).toContain("2,0×")
      expect(message).toContain("0% phí nền tảng")
      expect(message).toContain("không thu hộ hay giữ tiền")
      expect(message).toContain("sao kê ngân hàng công khai")
      expect(message).toContain("chứng nhận đồng hành doanh nghiệp")
      expect(message).toContain("https://give.vn/doanh-nghiep")
      expect(message).toContain("không phải hợp đồng cam kết pháp lý ràng buộc")

      // Strictly zero fabricated CIT/tax claims & zero banned jargon
      expect(message).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
      expect(message).not.toMatch(BANNED_JARGON_RE)
      expect(detectTextPiiKinds(message)).toEqual([])

      // Scenario link parses cleanly back to exact BigInt values via parseCsrFunnelSearchParams
      const urlMatch = message.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)
      expect(urlMatch).not.toBeNull()
      const parsedUrl = new URL(urlMatch![0])
      expect(parsedUrl.origin).toBe("https://give.vn")
      expect(parsedUrl.pathname).toBe("/de-xuat-csr")
      expect(parseCsrFunnelSearchParams(parsedUrl.search)).toEqual({
        sector: "giao-duc",
        cap: BigInt(100_000_000),
        goal: BigInt(100_000_000),
        ratio: "1:1",
        days: 30,
      })
    })

    it("handles 1:2, 2:1, uncapped headroom, multi-billion BigInt VND, and zero-amount scenarios cleanly with zero PII false positives", () => {
      const halfMatch = buildCsrExecutivePitchMessage({
        sectorId: "nuoc-sach-moi-truong",
        ratioId: "1:2",
        communityTargetVnd: BigInt(100_000_000),
        maxSponsorMatchVnd: BigInt(100_000_000),
        durationDays: 45,
        sponsorCompanyName: "Công ty Cổ phần Xanh Việt",
      })
      expect(halfMatch).toContain("Gửi Sếp / Ban CSR Công ty Cổ phần Xanh Việt:")
      expect(halfMatch).toContain("1:2")
      expect(halfMatch).toContain("đối ứng dự kiến 50.000.000 ₫ (trần tối đa 100.000.000 ₫)")
      expect(halfMatch).toContain("150.000.000 ₫")
      expect(halfMatch).toContain("1,5×")
      expect(halfMatch).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
      expect(detectTextPiiKinds(halfMatch)).toEqual([])

      const multiBillion = buildCsrExecutivePitchMessage({
        sectorId: "y-te-cuu-tro",
        ratioId: "2:1",
        communityTargetVnd: BigInt(25_000_000_000),
        maxSponsorMatchVnd: BigInt(20_000_000_000),
        durationDays: 60,
      })
      expect(multiBillion).toContain("20.000.000.000 ₫")
      expect(multiBillion).toContain("25.000.000.000 ₫")
      expect(multiBillion).toContain("45.000.000.000 ₫")
      expect(multiBillion).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
      expect(detectTextPiiKinds(multiBillion)).toEqual([])

      const zeroBudget = buildCsrExecutivePitchMessage({
        sectorId: "nuoc-sach-moi-truong",
        ratioId: "2:1",
        durationDays: 45,
        communityTargetVnd: BigInt(0),
        maxSponsorMatchVnd: BigInt(150_000_000),
      })
      expect(zeroBudget).toContain("0 ₫")
      expect(zeroBudget).toContain("Tùy chỉnh ngân sách trên công cụ đề xuất")
      const zeroUrl = new URL(zeroBudget.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0])
      expect(zeroUrl.searchParams.get("sector")).toBe("nuoc-sach-moi-truong")
      expect(zeroUrl.searchParams.get("ratio")).toBe("2:1")
      expect(zeroUrl.searchParams.get("days")).toBe("45")
      expect(zeroUrl.searchParams.get("cap")).toBe("150.000.000")
      expect(zeroUrl.searchParams.has("goal")).toBe(false)
      expect(detectTextPiiKinds(zeroBudget)).toEqual([])

      // Custom campaign title with grouped billion-VND amounts & dotted date ranges survives both pitch & URL round-trip
      const customTitleMsg = buildCsrExecutivePitchMessage({
        sectorId: "giao-duc",
        campaignTitle: "Quỹ học bổng 1.000.000.000 đồng (01.06.2026 - 30.06.2026)",
        sponsorCompanyName: "Tập đoàn Quỹ 25.000.000.000 ₫ Xanh Việt",
        communityTargetVnd: BigInt(120_000_000),
        maxSponsorMatchVnd: BigInt(120_000_000),
        ratioId: "1:1",
        durationDays: 30,
      })
      expect(customTitleMsg).toContain('"Quỹ học bổng 1.000.000.000 đồng (01.06.2026 - 30.06.2026)"')
      expect(customTitleMsg).toContain("Tập đoàn Quỹ 25.000.000.000 ₫ Xanh Việt")
      const customUrl = new URL(customTitleMsg.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0])
      expect(parseCsrFunnelSearchParams(customUrl.search)).toEqual({
        sector: "giao-duc",
        cap: BigInt(120_000_000),
        goal: BigInt(120_000_000),
        ratio: "1:1",
        title: "Quỹ học bổng 1.000.000.000 đồng (01.06.2026 - 30.06.2026)",
        days: 30,
      })
      expect(detectTextPiiKinds(customTitleMsg)).toEqual([])
    })

    it("strictly sanitizes scenario link origin to https://give.vn or https://*.give.vn", () => {
      const allowedOrigins: Array<[string | null | undefined, string]> = [
        [undefined, "https://give.vn"],
        ["", "https://give.vn"],
        ["https://give.vn", "https://give.vn"],
        ["https://www.give.vn", "https://give.vn"],
        ["https://beta.give.vn", "https://beta.give.vn"],
      ]
      for (const [inputOrigin, expectedOrigin] of allowedOrigins) {
        const msg = buildCsrExecutivePitchMessage({ origin: inputOrigin })
        const url = new URL(msg.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0])
        expect(url.origin).toBe(expectedOrigin)
        expect(msg).toContain("https://give.vn/doanh-nghiep")
      }

      const untrustedOrigins = [
        "http://give.vn",
        "https://evil.com",
        "https://give.vn.evil.com",
        "https://give-git-feat.vercel.app",
        "https://give.vn:8443",
        "https://user:pass@give.vn",
        "https://0912345678.give.vn",
        "javascript:alert(1)",
        "not-a-valid-url",
      ]
      for (const badOrigin of untrustedOrigins) {
        const msg = buildCsrExecutivePitchMessage({ origin: badOrigin })
        const url = new URL(msg.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0])
        expect(url.origin).toBe("https://give.vn")
        expect(msg).not.toContain("evil.com")
        expect(msg).not.toContain("vercel.app")
        expect(msg).not.toContain("0912345678")
        expect(msg).not.toContain("javascript:")
        expect(detectTextPiiKinds(msg)).toEqual([])
      }
    })

    it("defensively scrubs accidental PII, NBSP/ZWSP/bidi obfuscated phones, bracketed mobiles, GV codes, and XSS markup while ignoring runtime contact fields (Decree 13)", () => {
      const adversarial = {
        sectorId: "giao-duc" as const,
        campaignTitle:
          "<script>Học bổng vùng cao</script> - LH 0912345678 / (028) 3823-4567 / (091) 2345678 / (0912)345678 / +1\u00A0415\u00A0555\u00A02671 / \u202A+1\u200B 415 555 2671\u202C / (+84)\u00A0912\u00A0345\u00A0678 / +84\u00A0(0)\u00A0912\u00A0345\u00A0678 / (415)\u00A0555\u00A02671 / boss@corp.vn / CCCD 001203045678 / STK 19034567890123 / GVA7K3M9P",
        sponsorCompanyName: "<b>Công ty Xanh Việt</b> - gọi (091) 2345678 email ceo@xanhviet.vn",
        communityTargetVnd: BigInt(150_000_000),
        maxSponsorMatchVnd: BigInt(150_000_000),
        // Runtime extra PII fields that may exist on a CsrProposalInput object
        organizerName: "Nguyễn Văn Ẩn",
        contactName: "Trần Thảo Vy",
        contactEmail: "vy@secret.org",
        contactPhone: "0909888777",
      }

      const msg = buildCsrExecutivePitchMessage(adversarial)
      expect(detectTextPiiKinds(msg)).toEqual([])
      expect(msg).not.toContain("<")
      expect(msg).not.toContain(">")
      expect(msg).not.toContain("\u2014")
      expect(msg).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
      expect(msg).not.toMatch(BANNED_JARGON_RE)

      for (const leaked of [
        "0912345678",
        "2345678",
        "345678",
        "3823-4567",
        "555-2671",
        "555 2671",
        "345 678",
        "boss@corp.vn",
        "001203045678",
        "19034567890123",
        "GVA7K3M9P",
        "0987654321",
        "ceo@xanhviet.vn",
        "Trần Thảo Vy",
        "vy@secret.org",
        "0909888777",
      ]) {
        expect(msg).not.toContain(leaked)
      }

      // Dangling "- LH" separator is cleaned after stripping intl phones
      const danglingLabelMsg = buildCsrExecutivePitchMessage({
        campaignTitle: "Học bổng vùng cao - LH +1 (415) 555-2671",
      })
      expect(danglingLabelMsg).toContain('"Học bổng vùng cao"')
      expect(danglingLabelMsg).not.toContain("LH")
      expect(detectTextPiiKinds(danglingLabelMsg)).toEqual([])

      // Dot-grouped +84 / (+84) / bare 84 / area-code / date-shaped phone numbers are never mistaken for VND or dates
      for (const dotPhone of [
        "LH +84 912.345.678",
        "(+84) 912.345.678",
        "84.912.345.678",
        "+84 28 38.234.567",
        "+84 (28) 38.234.567",
        "LH 0912 34.56.78",
        "0912 01.06.26",
      ]) {
        const dotPhoneMsg = buildCsrExecutivePitchMessage({
          campaignTitle: `Học bổng vùng cao - ${dotPhone}`,
          sponsorCompanyName: `Công ty Xanh Việt - ${dotPhone}`,
        })
        expect(dotPhoneMsg).not.toContain("912.345.678")
        expect(dotPhoneMsg).not.toContain("84.912")
        expect(dotPhoneMsg).not.toContain("38.234.567")
        expect(dotPhoneMsg).not.toContain("34.56.78")
        expect(dotPhoneMsg).not.toContain("01.06.26")
        expect(detectTextPiiKinds(dotPhoneMsg)).toEqual([])
      }

      // Long titles & company names with sheltered VND amounts or dates straddling 120 chars never leak placeholders
      const longVndTitle = `${"Học bổng ".repeat(12)}500.000 đ`
      const longDateTitle = `${"Áo ấm ".repeat(18)}01.06.2026 - 30.06.2026`
      for (const longTitle of [longVndTitle, longDateTitle]) {
        const longMsg = buildCsrExecutivePitchMessage({
          campaignTitle: longTitle,
          sponsorCompanyName: `${"Công ty Xanh ".repeat(8)}500.000 đ`,
        })
        expect(longMsg).not.toContain("EXCSAFETOK")
        expect(detectTextPiiKinds(longMsg)).toEqual([])
      }

      // Pure-PII title & company fall back gracefully to preset default title & generic greeting
      const purePii = buildCsrExecutivePitchMessage({
        campaignTitle: "0912345678 boss@corp.vn",
        sponsorCompanyName: "(0912)345678 ceo@xanhviet.vn",
      })
      expect(detectTextPiiKinds(purePii)).toEqual([])
      expect(purePii).toContain("Gửi Sếp / Ban CSR: Đề xuất tài trợ đối ứng 1:1")
      expect(purePii).toContain(getCsrSectorPreset("giao-duc").defaultCampaignTitle)
    })
  })

  describe("buildCsrPublicAnnouncementPost (Give v107D, DOS/Give#1460)", () => {
    const FORBIDDEN_TAX_CLAIMS_RE =
      /20\s*%|TT\s*96\/2015|Thông tư 96|96\/2015|thuế|TNDN|\bCIT\b|khấu trừ|miễn thuế|tiết kiệm thuế/i
    const BANNED_JARGON_RE =
      /\bNAPAS\b|\bBIN\b|DOSafe|Tingee|DOS\s*Claw|\bAER\b|bốn mắt|4 lớp|gemini-|zero-custody|0%\s*giữ\s*(?:hộ\s*)?tiền|Điều 7/i

    it("formats a warm, crisp Vietnamese LinkedIn/Fanpage announcement with exact BigInt VND math, 0% fee bank-reconciled public statement, both links, zero tax claims, and zero PII", () => {
      expect(CSR_PUBLIC_ANNOUNCEMENT_COPY_LABEL).toBe("Chép bài công bố CSR")
      expect(CSR_PUBLIC_ANNOUNCEMENT_TOAST_LABEL).toBe("bài công bố đồng hành CSR")

      const post = buildCsrPublicAnnouncementPost()
      expect(post).toContain("tài trợ đối ứng 1:1")
      expect(post).toContain("100.000.000 ₫")
      expect(post).toContain("200.000.000 ₫")
      expect(post).toContain("2,0×")
      expect(post).toContain("200.000 ₫")
      expect(post).toContain("400.000 ₫")
      expect(post).toContain("0% phí nền tảng")
      expect(post).toContain("không thu hộ và không giữ tiền trung gian")
      expect(post).toContain("sao kê ngân hàng công khai")
      expect(post).toContain(CSR_CORPORATE_INFO_URL)
      expect(post).toContain("chỉ đăng sau khi doanh nghiệp và đơn vị tổ chức đã xác nhận tài trợ bằng văn bản")
      expect(post).toContain("không phải hợp đồng cam kết pháp lý ràng buộc")
      expect(post).toContain("#GiveVN")

      expect(post).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
      expect(post).not.toMatch(BANNED_JARGON_RE)
      expect(post).not.toContain("\u2014")
      expect(detectTextPiiKinds(post)).toEqual([])

      const urlMatch = post.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)
      expect(urlMatch).not.toBeNull()
      const parsedUrl = new URL(urlMatch![0])
      expect(parsedUrl.origin).toBe("https://give.vn")
      expect(parsedUrl.pathname).toBe("/de-xuat-csr")
      expect(parseCsrFunnelSearchParams(parsedUrl.search)).toEqual({
        sector: "giao-duc",
        cap: BigInt(100_000_000),
        goal: BigInt(100_000_000),
        ratio: "1:1",
        days: 30,
      })
    })

    it("handles 1:2 headroom, 2:1 capped, multi-billion BigInt VND, and zero-cap edge cases cleanly", () => {
      const halfMatch = buildCsrPublicAnnouncementPost({
        sectorId: "nuoc-sach-moi-truong",
        ratioId: "1:2",
        communityTargetVnd: BigInt(100_000_000),
        maxSponsorMatchVnd: BigInt(100_000_000),
        durationDays: 45,
        sponsorCompanyName: "Công ty Cổ phần Xanh Việt",
      })
      expect(halfMatch).toContain("Công ty Cổ phần Xanh Việt chính thức đồng hành tài trợ đối ứng 1:2")
      expect(halfMatch).toContain("đối ứng dự kiến 50.000.000 ₫ (trần cam kết tối đa 100.000.000 ₫)")
      expect(halfMatch).toContain("150.000.000 ₫")
      expect(halfMatch).toContain("1,5×")
      expect(halfMatch).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
      expect(detectTextPiiKinds(halfMatch)).toEqual([])

      const multiBillion = buildCsrPublicAnnouncementPost({
        sectorId: "y-te-cuu-tro",
        ratioId: "2:1",
        communityTargetVnd: BigInt(25_000_000_000),
        maxSponsorMatchVnd: BigInt(20_000_000_000),
        durationDays: 60,
      })
      expect(multiBillion).toContain("trần cam kết tối đa 20.000.000.000 ₫")
      expect(multiBillion).toContain("25.000.000.000 ₫")
      expect(multiBillion).toContain("45.000.000.000 ₫")
      expect(multiBillion).toContain("1,8×")
      expect(multiBillion).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
      expect(detectTextPiiKinds(multiBillion)).toEqual([])

      // Exceeds Number.MAX_SAFE_INTEGER: exact BigInt text preserved while URL omits oversized params
      const ultraLarge = buildCsrPublicAnnouncementPost({
        sectorId: "giao-duc",
        ratioId: "1:1",
        communityTargetVnd: BigInt("9007199254740993"),
        maxSponsorMatchVnd: BigInt("9007199254740993"),
      })
      expect(ultraLarge).toContain("9.007.199.254.740.993 ₫")
      expect(ultraLarge).toContain("18.014.398.509.481.986 ₫")
      const ultraUrl = new URL(ultraLarge.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0])
      expect(ultraUrl.searchParams.has("cap")).toBe(false)
      expect(ultraUrl.searchParams.has("goal")).toBe(false)
      expect(detectTextPiiKinds(ultraLarge)).toEqual([])

      const zeroCap = buildCsrPublicAnnouncementPost({
        sectorId: "giao-duc",
        ratioId: "1:1",
        communityTargetVnd: BigInt(100_000_000),
        maxSponsorMatchVnd: BigInt(0),
        durationDays: 30,
      })
      expect(zeroCap).toContain("Dự kiến khởi động chương trình đồng hành tài trợ đối ứng 1:1")
      expect(zeroCap).not.toContain("chính thức")
      expect(zeroCap).not.toContain("0 ₫")
      expect(zeroCap).not.toContain("Cộng hưởng từng lượt ủng hộ")
      expect(zeroCap).toContain("Xem và tùy chỉnh kịch bản đối ứng")
      const zeroCapUrl = new URL(zeroCap.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0])
      expect(zeroCapUrl.searchParams.has("cap")).toBe(false)
      expect(zeroCapUrl.searchParams.get("goal")).toBe("100.000.000")
      expect(detectTextPiiKinds(zeroCap)).toEqual([])

      const zeroGoal = buildCsrPublicAnnouncementPost({
        sectorId: "nuoc-sach-moi-truong",
        ratioId: "1:1",
        communityTargetVnd: BigInt(0),
        maxSponsorMatchVnd: BigInt(150_000_000),
        sponsorCompanyName: "Công ty Cổ phần Xanh Việt",
        durationDays: 45,
      })
      expect(zeroGoal).toContain("Công ty Cổ phần Xanh Việt chuẩn bị khởi động chương trình tài trợ đối ứng 1:1")
      expect(zeroGoal).not.toContain("chính thức")
      expect(zeroGoal).not.toContain("0 ₫")
      expect(zeroGoal).not.toContain("Cộng hưởng từng lượt ủng hộ")
      expect(zeroGoal).toContain("Xem và tùy chỉnh kịch bản đối ứng")
      const zeroGoalUrl = new URL(zeroGoal.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0])
      expect(zeroGoalUrl.searchParams.get("cap")).toBe("150.000.000")
      expect(zeroGoalUrl.searchParams.has("goal")).toBe(false)
      expect(detectTextPiiKinds(zeroGoal)).toEqual([])
    })

    it("strictly sanitizes origin and defensively scrubs Decree 13 PII, XSS, and runtime contact fields", () => {
      for (const badOrigin of [
        "http://give.vn",
        "https://evil.com",
        "https://give.vn.evil.com",
        "https://give-git-feat.vercel.app",
        "https://0912345678.give.vn",
        "https://gva7k3m9p.give.vn",
        "https://gv-demo-2026.give.vn",
        "javascript:alert(1)",
      ]) {
        const post = buildCsrPublicAnnouncementPost({ origin: badOrigin })
        const url = new URL(post.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0])
        expect(url.origin).toBe("https://give.vn")
        expect(post).not.toContain("evil.com")
        expect(post).not.toContain("vercel.app")
        expect(post).not.toContain("0912345678")
        expect(post).not.toContain("gva7k3m9p")
        expect(post).not.toContain("gv-demo-2026")
        expect(detectTextPiiKinds(post)).toEqual([])
      }

      const betaPost = buildCsrPublicAnnouncementPost({ origin: "https://beta.give.vn" })
      expect(new URL(betaPost.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0]).origin).toBe("https://beta.give.vn")

      const adversarial = {
        sectorId: "giao-duc" as const,
        campaignTitle:
          "<script>Học bổng vùng cao</script> 1.000.000.000 đồng (01.06.2026 - 30.06.2026) - LH 0912345678 / (+84) 912.345.678 / boss@corp.vn / CCCD 001203045678 / STK 19034567890123 / GVA7K3M9P",
        sponsorCompanyName: "<b>Công ty Xanh Việt</b> - gọi (091) 2345678 email ceo@xanhviet.vn",
        communityTargetVnd: BigInt(150_000_000),
        maxSponsorMatchVnd: BigInt(150_000_000),
        // Runtime extra fields that may exist on a wider CsrProposalInput object
        organizerName: "Nguyễn Văn Ẩn",
        targetLocality: "Số nhà 12, thôn X - 0988777666",
        impactSummary: "Chuyển vào STK 19039998887776",
        contactName: "Trần Thảo Vy",
        contactEmail: "vy@secret.org",
        contactPhone: "0909888777",
      }

      const post = buildCsrPublicAnnouncementPost(adversarial)
      expect(detectTextPiiKinds(post)).toEqual([])
      expect(post).not.toContain("<")
      expect(post).not.toContain(">")
      expect(post).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
      expect(post).not.toMatch(BANNED_JARGON_RE)
      expect(post).toContain("1.000.000.000 đồng (01.06.2026 - 30.06.2026)")

      for (const leaked of [
        "0912345678",
        "912.345.678",
        "2345678",
        "boss@corp.vn",
        "001203045678",
        "19034567890123",
        "GVA7K3M9P",
        "ceo@xanhviet.vn",
        "Nguyễn Văn Ẩn",
        "0988777666",
        "19039998887776",
        "Trần Thảo Vy",
        "vy@secret.org",
        "0909888777",
      ]) {
        expect(post).not.toContain(leaked)
      }

      const purePii = buildCsrPublicAnnouncementPost({
        campaignTitle: "0912345678 boss@corp.vn",
        sponsorCompanyName: "(0912)345678 ceo@xanhviet.vn",
      })
      expect(detectTextPiiKinds(purePii)).toEqual([])
      expect(purePii).toContain("Chính thức phát động chương trình đồng hành tài trợ đối ứng 1:1")
      expect(purePii).toContain(getCsrSectorPreset("giao-duc").defaultCampaignTitle)
    })
  })
})
