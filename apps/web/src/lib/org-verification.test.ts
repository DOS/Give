import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import type { DosafeDocForgeryResult } from "@/lib/dosafe-doc-forgery"
import {
  buildDomainVerificationTxtHost,
  buildOrgLicenseVerificationReport,
  compareOrgLegalName,
  DomainVerificationResultSchema,
  isValidDomainVerificationToken,
  isValidOfficialDomain,
  isValidVietnameseTaxCode,
  normalizeOfficialDomain,
  normalizeVietnameseTaxCode,
  ORG_VERIFICATION_DISCLAIMER_VI,
  OrgLicenseVerificationReportSchema,
  TaxLookupResultSchema,
  TaxLookupSnapshotSchema,
} from "./org-verification"

const VALID_DOSAFE_PASS: DosafeDocForgeryResult = {
  verdict: "PASS",
  finalScore: 0.08,
  layerScores: { classical: 0.05, vlmSemantic: 0.1 },
  extractedHints: {
    amountVnd: null,
    dateVn: null,
    bankHint: null,
    accountLast4: null,
    referenceCodes: [],
  },
  fieldChecks: { stamp_present: true },
  reasons: [],
  reasoningVi: "Không thấy dấu hiệu chỉnh sửa bất thường.",
  tamperRegions: [],
}

describe("org-verification client boundary", () => {
  it("contains zero server-only, node:*, src/server, supabase, or ai imports", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "org-verification.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/from\s+["']server-only["']|import\s+["']server-only["']/)
    expect(source).not.toMatch(/from\s+["']node:/)
    expect(source).not.toMatch(/from\s+["']@\/server\//)
    expect(source).not.toMatch(/from\s+["']@\/lib\/supabase/)
    expect(source).not.toMatch(/from\s+["']ai["']/)
  })
})

describe("normalizeVietnameseTaxCode & isValidVietnameseTaxCode", () => {
  it("normalizes valid 10-digit and 13-digit Vietnamese MSTs", () => {
    expect(normalizeVietnameseTaxCode("0101248141")).toBe("0101248141")
    expect(normalizeVietnameseTaxCode(" 0123 456 789 ")).toBe("0123456789")
    expect(normalizeVietnameseTaxCode("0123456789-001")).toBe("0123456789-001")
    expect(normalizeVietnameseTaxCode("0123456789 - 001")).toBe("0123456789-001")
    expect(normalizeVietnameseTaxCode("0123456789\u2013001")).toBe("0123456789-001")
    expect(normalizeVietnameseTaxCode("0123456789001")).toBe("0123456789-001")
    expect(isValidVietnameseTaxCode("0123456789-001")).toBe(true)
    expect(isValidVietnameseTaxCode("0101248141")).toBe(true)
  })

  it("rejects malformed lengths, misplaced hyphens, letters, and injection payloads", () => {
    const invalidInputs = [
      null,
      undefined,
      "",
      "   ",
      "012345678",
      "01234567890",
      "012345678900",
      "01234567890012",
      "01234-56789",
      "0123456789--001",
      "-0123456789",
      "0123456789-00",
      "0123456789-0011",
      "0123456789abc",
      "0123456789/../banks",
      "0123456789?foo=bar",
      "0123456789#hash",
      "0123456789\r\nHost: evil.com",
      "0".repeat(40),
    ]
    for (const bad of invalidInputs) {
      expect(normalizeVietnameseTaxCode(bad), String(bad)).toBeNull()
      expect(isValidVietnameseTaxCode(bad), String(bad)).toBe(false)
    }
  })
})

describe("normalizeOfficialDomain, isValidOfficialDomain & DNS TXT helpers", () => {
  it("normalizes valid public domains to lowercase FQDNs", () => {
    expect(normalizeOfficialDomain("Give.VN")).toBe("give.vn")
    expect(normalizeOfficialDomain("  Quy-Tu-Thien.ORG.VN.  ")).toBe("quy-tu-thien.org.vn")
    expect(normalizeOfficialDomain("sub.charity123.vn")).toBe("sub.charity123.vn")
    expect(normalizeOfficialDomain("xn--quytthin-r2a.vn")).toBe("xn--quytthin-r2a.vn")
    expect(normalizeOfficialDomain("example.xn--p1ai")).toBe("example.xn--p1ai")
    expect(isValidOfficialDomain("give.vn")).toBe(true)
  })

  it("rejects IP addresses, local/internal hosts, single-label hosts, URLs, ports, auth, and control chars", () => {
    const invalidDomains = [
      null,
      undefined,
      "",
      "   ",
      "localhost",
      "sub.localhost",
      "printer.local",
      "service.internal",
      "router.home.arpa",
      "1.0.0.127.in-addr.arpa",
      "host.localdomain",
      "box.lan",
      "app.corp",
      "test.invalid",
      "intranet",
      "com",
      "127.0.0.1",
      "8.8.8.8",
      "169.254.169.254",
      "192.168.1.1",
      "127.1",
      "0x7f.0.0.1",
      "127.0.0.0x1",
      "0x7f.0.0.0x01",
      "169.254.169.0xfe",
      "127.0x1",
      "give.0x1",
      "[::1]",
      "::1",
      "2001:db8::1",
      "https://give.vn",
      "http://give.vn/path",
      "give.vn/path",
      "give.vn:443",
      "give.vn?foo=bar",
      "give.vn#section",
      "user:pass@give.vn",
      "user@give.vn",
      "give.vn\n",
      "give\u0000.vn",
      "give .vn",
      "-give.vn",
      "give-.vn",
      "give..vn",
      ".give.vn",
      "give.vn..",
      "_give-verification.give.vn",
      "give.a",
      "give.123",
      `${"a".repeat(64)}.vn`,
      `${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(20)}.vn`,
    ]

    for (const bad of invalidDomains) {
      expect(normalizeOfficialDomain(bad), String(bad)).toBeNull()
      expect(isValidOfficialDomain(bad), String(bad)).toBe(false)
      expect(buildDomainVerificationTxtHost(bad), String(bad)).toBeNull()
    }
  })

  it("builds _give-verification.<domain> and enforces 253-char FQDN cap", () => {
    expect(buildDomainVerificationTxtHost("Give.VN")).toBe("_give-verification.give.vn")
    expect(buildDomainVerificationTxtHost("org.charity.vn.")).toBe("_give-verification.org.charity.vn")

    // Domain is 240 chars (valid FQDN <= 253) but adding `_give-verification.` (19 chars) exceeds 253.
    const longDomain = `${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(54)}.vn`
    expect(longDomain.length).toBeLessThanOrEqual(253)
    expect(normalizeOfficialDomain(longDomain)).toBe(longDomain)
    expect(buildDomainVerificationTxtHost(longDomain)).toBeNull()
  })

  it("validates give-verify-<32 lowercase hex> tokens strictly", () => {
    expect(isValidDomainVerificationToken("give-verify-0123456789abcdef0123456789abcdef")).toBe(true)
    expect(isValidDomainVerificationToken("give-verify-0123456789ABCDEF0123456789abcdef")).toBe(false)
    expect(isValidDomainVerificationToken("give-verify-0123456789abcdef0123456789abcde")).toBe(false)
    expect(isValidDomainVerificationToken("give-verify-0123456789abcdef0123456789abcdef0")).toBe(false)
    expect(isValidDomainVerificationToken("give-verify-zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz")).toBe(false)
    expect(isValidDomainVerificationToken(" give-verify-0123456789abcdef0123456789abcdef ")).toBe(false)
    expect(isValidDomainVerificationToken("other-0123456789abcdef0123456789abcdef")).toBe(false)
    expect(isValidDomainVerificationToken(null)).toBe(false)
  })
})

describe("compareOrgLegalName", () => {
  it("returns exact for diacritic, case, and punctuation differences only", () => {
    const res = compareOrgLegalName("Công ty Cổ phần FPT", "CÔNG TY CỔ PHẦN FPT")
    expect(res.matchLevel).toBe("exact")
    expect(res.detailVi.length).toBeGreaterThan(10)

    expect(compareOrgLegalName("CONG TY CO PHAN FPT", "CÔNG TY CỔ PHẦN FPT").matchLevel).toBe("exact")
    expect(compareOrgLegalName("Quỹ Từ Thiện Ánh Dương!", "QUỸ TỪ THIỆN ÁNH DƯƠNG").matchLevel).toBe("exact")
    expect(compareOrgLegalName("Công ty TNHH Đầu Tư Xã Hội", "CONG TY TNHH DAU TU XA HOI").matchLevel).toBe("exact")
  })

  it("returns strong_match for Vietnamese legal-form abbreviations and omitted prefixes", () => {
    expect(compareOrgLegalName("CTY TNHH Ánh Dương", "CÔNG TY TRÁCH NHIỆM HỮU HẠN ÁNH DƯƠNG").matchLevel).toBe(
      "strong_match"
    )
    expect(compareOrgLegalName("CTY CP FPT", "CÔNG TY CỔ PHẦN FPT").matchLevel).toBe("strong_match")
    expect(
      compareOrgLegalName("Công ty TNHH MTV Hy Vọng", "CÔNG TY TRÁCH NHIỆM HỮU HẠN MỘT THÀNH VIÊN HY VỌNG").matchLevel
    ).toBe("strong_match")
    expect(compareOrgLegalName("DNTN Minh An", "DOANH NGHIỆP TƯ NHÂN MINH AN").matchLevel).toBe("strong_match")
    expect(compareOrgLegalName("HTX Nông Nghiệp Xanh", "HỢP TÁC XÃ NÔNG NGHIỆP XANH").matchLevel).toBe("strong_match")
    expect(compareOrgLegalName("Ánh Dương", "CÔNG TY TNHH ÁNH DƯƠNG").matchLevel).toBe("strong_match")
    expect(
      compareOrgLegalName("Công ty TNHH Ánh Dương Việt Nam", "CÔNG TY TNHH ÁNH DƯƠNG VIỆT NAM HOLDINGS").matchLevel
    ).toBe("strong_match")
    expect(compareOrgLegalName("Công ty TNHH Bình An Khang", "CÔNG TY TNHH AN BÌNH AN KHANG").matchLevel).toBe(
      "strong_match"
    )
  })

  it("downgrades out-of-order overlapping core words from strong_match to partial_match", () => {
    const transposed = compareOrgLegalName("Công ty TNHH Dương Ánh", "CÔNG TY TNHH ÁNH DƯƠNG")
    expect(transposed.matchLevel).toBe("partial_match")
    expect(transposed.detailVi).toContain("khác thứ tự từ")

    expect(
      compareOrgLegalName("Công ty TNHH Đầu Tư Dương Ánh Việt Nam", "CÔNG TY TNHH ĐẦU TƯ ÁNH DƯƠNG VIỆT NAM").matchLevel
    ).toBe("partial_match")

    expect(compareOrgLegalName("Công ty TNHH Khang An Bình", "CÔNG TY TNHH AN BÌNH AN KHANG").matchLevel).toBe(
      "partial_match"
    )
  })

  it("returns partial_match for conflicting legal forms or branch/subset names", () => {
    const conflictingForm = compareOrgLegalName("Công ty TNHH Ánh Dương", "CÔNG TY CỔ PHẦN ÁNH DƯƠNG")
    expect(conflictingForm.matchLevel).toBe("partial_match")
    expect(conflictingForm.detailVi).toContain("loại hình pháp lý")

    const branchName = compareOrgLegalName("Công ty TNHH Ánh Dương Miền Bắc", "CÔNG TY TNHH ÁNH DƯƠNG")
    expect(branchName.matchLevel).toBe("partial_match")

    const tradeService = compareOrgLegalName("Công ty TNHH Thương Mại Dịch Vụ Ánh Dương", "CÔNG TY TNHH ÁNH DƯƠNG")
    expect(tradeService.matchLevel).toBe("partial_match")

    expect(compareOrgLegalName("Công ty TNHH Đầu Tư Xã Hội", "CÔNG TY TNHH ĐẦU TƯ GIÁO DỤC").matchLevel).toBe(
      "partial_match"
    )
  })

  it("returns mismatch for distinct companies sharing only legal-form boilerplate or empty inputs", () => {
    expect(compareOrgLegalName("Công ty TNHH ABC", "CÔNG TY TNHH XYZ").matchLevel).toBe("mismatch")
    expect(compareOrgLegalName("Công ty Cổ phần FPT", "CÔNG TY CỔ PHẦN VNG").matchLevel).toBe("mismatch")
    expect(compareOrgLegalName("", "CÔNG TY CỔ PHẦN FPT").matchLevel).toBe("mismatch")
    expect(compareOrgLegalName(null, "CÔNG TY CỔ PHẦN FPT").matchLevel).toBe("mismatch")
  })

  it("stays fast O(n) even on oversized adversarial strings", () => {
    const hugeA = `CÔNG TY TNHH ${"ÁNH DƯƠNG ".repeat(2000)}`
    const hugeB = `CÔNG TY TNHH ${"HY VỌNG ".repeat(2000)}`
    const started = performance.now()
    const res = compareOrgLegalName(hugeA, hugeB)
    const elapsedMs = performance.now() - started
    expect(res.matchLevel).toBe("mismatch")
    expect(elapsedMs).toBeLessThan(100)
  })
})

describe("Zod schemas & buildOrgLicenseVerificationReport", () => {
  it("validates TaxLookupSnapshotSchema and DomainVerificationResultSchema", () => {
    const snap = TaxLookupSnapshotSchema.parse({
      taxCode: "0101248141",
      officialName: "CÔNG TY CỔ PHẦN FPT",
      internationalName: "FPT CORPORATION",
      shortName: "FPT",
      address: "Số 17 phố Duy Tân, Hà Nội",
      taxStatus: "NNT đang hoạt động",
      provider: "vietqr_business",
      fetchedAtIso: "2026-12-20T10:00:00.000Z",
      legalNameComparison: compareOrgLegalName("CTY CP FPT", "CÔNG TY CỔ PHẦN FPT"),
    })
    expect(TaxLookupResultSchema.parse({ status: "found", snapshot: snap }).status).toBe("found")

    expect(
      DomainVerificationResultSchema.parse({
        status: "verified",
        domain: "give.vn",
        txtHost: "_give-verification.give.vn",
        verifiedAtIso: "2026-12-20T10:00:00.000Z",
      }).status
    ).toBe("verified")
  })

  it("builds valid OrgLicenseVerificationReport for PASS, REVIEW, REJECT, degraded, and invalid_file states", () => {
    const passReport = buildOrgLicenseVerificationReport({
      serviceStatus: "ok",
      dosafe: VALID_DOSAFE_PASS,
      checkedAtIso: "2026-12-20T10:00:00.000Z",
    })
    expect(OrgLicenseVerificationReportSchema.parse(passReport).overallStatus).toBe("passed")
    expect(passReport.disclaimerVi).toBe(ORG_VERIFICATION_DISCLAIMER_VI)

    const reviewReport = buildOrgLicenseVerificationReport({
      serviceStatus: "ok",
      dosafe: {
        ...VALID_DOSAFE_PASS,
        verdict: "REVIEW",
        finalScore: 0.55,
        tamperRegions: [{ x: 10, y: 20, w: 30, h: 40, score: 0.6 }],
        reasoningVi: "Phát hiện vùng mờ gần CCCD 012345678912 và email test@example.com",
      },
      checkedAtIso: "2026-12-20T10:00:00.000Z",
    })
    expect(OrgLicenseVerificationReportSchema.parse(reviewReport).overallStatus).toBe("needs_review")
    expect(reviewReport.summaryVi).not.toContain("012345678912")
    expect(reviewReport.summaryVi).not.toContain("test@example.com")

    const rejectReport = buildOrgLicenseVerificationReport({
      serviceStatus: "ok",
      dosafe: { ...VALID_DOSAFE_PASS, verdict: "REJECT", finalScore: 0.92 },
      checkedAtIso: "2026-12-20T10:00:00.000Z",
    })
    expect(OrgLicenseVerificationReportSchema.parse(rejectReport).overallStatus).toBe("warning")
    expect(rejectReport.tone).toBe("danger")

    const invalidFileReport = buildOrgLicenseVerificationReport({
      serviceStatus: "invalid_file",
      dosafe: null,
      checkedAtIso: "2026-12-20T10:00:00.000Z",
      invalidFileReason: "too_large",
    })
    expect(OrgLicenseVerificationReportSchema.parse(invalidFileReport).overallStatus).toBe("invalid_file")

    for (const degraded of ["timeout", "rate_limited", "unavailable", "skipped"] as const) {
      const report = buildOrgLicenseVerificationReport({
        serviceStatus: degraded,
        dosafe: null,
        checkedAtIso: "2026-12-20T10:00:00.000Z",
      })
      expect(OrgLicenseVerificationReportSchema.parse(report).overallStatus).toBe("unavailable")
      expect(report.serviceStatus).toBe(degraded)
      expect(report.dosafe).toBeNull()
    }
  })
})
