import { describe, expect, it } from "vitest"

import {
  buildCsrA4ProposalText,
  buildCsrOutreachPitch,
  clampDurationDays,
  computeCsrProposalMath,
  CSR_NON_BINDING_DISCLAIMER,
  CSR_PROPOSAL_FAQS,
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
})
