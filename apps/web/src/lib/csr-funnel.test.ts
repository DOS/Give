import { describe, expect, it } from "vitest"

import {
  buildCsrFunnelSearchParams,
  buildCsrPilotHref,
  buildCsrProposalHref,
  buildSponsorPilotNotes,
  CSR_FUNNEL_PARAM_KEYS,
  hasCsrFunnelScenario,
  mapCapVndToSponsorScale,
  normalizeCsrFunnelScenario,
  parseCsrDurationDays,
  parseCsrFunnelSearchParams,
  parseCsrPositiveVnd,
  sanitizeCsrFunnelTitle,
} from "./csr-funnel"

describe("csr-funnel zero-PII scenario helpers (DOS/Give#799)", () => {
  it("exposes strictly the 6 allowlisted non-PII parameter keys", () => {
    expect(CSR_FUNNEL_PARAM_KEYS).toEqual(["sector", "cap", "goal", "ratio", "title", "days"])
  })

  it("parses valid non-PII query parameters and clamps duration days into 7..90", () => {
    const parsed = parseCsrFunnelSearchParams(
      "?sector=nuoc-sach-moi-truong&cap=250000000&goal=150000000&ratio=1%3A1&title=N%C6%B0%E1%BB%9Bc+s%E1%BA%A1ch+h%E1%BB%8Dc+%C4%91%C6%B0%E1%BB%9Dng+2026&days=120"
    )

    expect(parsed).toEqual({
      sector: "nuoc-sach-moi-truong",
      cap: BigInt(250_000_000),
      goal: BigInt(150_000_000),
      ratio: "1:1",
      title: "Nước sạch học đường 2026",
      days: 90,
    })
    expect(hasCsrFunnelScenario(parsed)).toBe(true)
    expect(parseCsrDurationDays("3")).toBe(7)
    expect(parseCsrDurationDays(45)).toBe(45)
    expect(parseCsrDurationDays("0")).toBeUndefined()
    expect(parseCsrDurationDays("-15")).toBeUndefined()
    expect(parseCsrDurationDays("abc")).toBeUndefined()
  })

  it("rejects invalid enums, zero/negative/decimal/oversized VND amounts, and XSS markup", () => {
    const parsed = parseCsrFunnelSearchParams(
      "?sector=unknown-sector&cap=-100000&goal=100.50&ratio=5:1&title=%3Cscript%3EH%E1%BB%8Dc+b%E1%BB%95ng%3C%2Fscript%3E&days=abc"
    )

    expect(parsed).toEqual({
      title: "scriptHọc bổng/script",
    })
    expect(parseCsrPositiveVnd(0)).toBeUndefined()
    expect(parseCsrPositiveVnd(-50_000_000)).toBeUndefined()
    expect(parseCsrPositiveVnd(100.5)).toBeUndefined()
    expect(parseCsrPositiveVnd("0")).toBeUndefined()
    expect(parseCsrPositiveVnd("10000000000000000")).toBeUndefined()
    expect(parseCsrPositiveVnd("2.500.000.000")).toBe(BigInt(2_500_000_000))
  })

  it("enforces Decree 13 zero-PII invariant by stripping all company/contact/email/phone params", () => {
    const queryWithPii = new URLSearchParams({
      sector: "giao-duc",
      cap: "100000000",
      company: "Công ty Cổ phần Xanh Việt",
      companyName: "Công ty Cổ phần Xanh Việt",
      sponsorCompanyName: "Công ty Cổ phần Xanh Việt",
      organization: "Quỹ Ước Mơ Xanh",
      organizerName: "Quỹ Ước Mơ Xanh",
      contact: "Nguyễn Minh Anh",
      contactName: "Nguyễn Minh Anh",
      name: "Nguyễn Minh Anh",
      email: "minh.anh@xanhviet.vn",
      contactEmail: "minh.anh@xanhviet.vn",
      phone: "0909888777",
      contactPhone: "+84 909 888 777",
      zalo: "0909888777",
    })

    const parsed = parseCsrFunnelSearchParams(queryWithPii)
    expect(parsed).toEqual({
      sector: "giao-duc",
      cap: BigInt(100_000_000),
    })
    expect(Object.keys(parsed)).toEqual(["sector", "cap"])

    // Runtime untrusted object passed to serializers/notes must also strip all PII keys
    const untrustedInput: Record<string, unknown> = {
      sector: "y-te-cuu-tro",
      cap: 200_000_000,
      goal: 200_000_000,
      ratio: "1:1",
      days: 30,
      companyName: "Công ty ABC",
      sponsorCompanyName: "Công ty ABC",
      organizerName: "CLB Ánh Dương",
      contactName: "Trần Thảo Vy",
      email: "vy@abc.vn",
      contactEmail: "vy@abc.vn",
      phone: "0912345678",
      contactPhone: "0912345678",
    }

    const normalized = normalizeCsrFunnelScenario(untrustedInput)
    expect(Object.keys(normalized)).toEqual(["sector", "cap", "goal", "ratio", "days"])

    const proposalHref = buildCsrProposalHref(untrustedInput)
    const pilotHref = buildCsrPilotHref(untrustedInput)
    const serialized = buildCsrFunnelSearchParams(untrustedInput).toString()
    const notes = buildSponsorPilotNotes(untrustedInput)

    for (const sensitive of ["Công ty ABC", "CLB Ánh Dương", "Trần Thảo Vy", "vy@abc.vn", "0912345678"]) {
      expect(proposalHref).not.toContain(sensitive)
      expect(proposalHref).not.toContain(encodeURIComponent(sensitive))
      expect(pilotHref).not.toContain(sensitive)
      expect(pilotHref).not.toContain(encodeURIComponent(sensitive))
      expect(serialized).not.toContain(encodeURIComponent(sensitive))
      expect(notes).not.toContain(sensitive)
    }

    expect(proposalHref).toBe("/de-xuat-csr?sector=y-te-cuu-tro&cap=200000000&goal=200000000&ratio=1%3A1&days=30")
    expect(pilotHref).toBe("/doanh-nghiep?sector=y-te-cuu-tro&cap=200000000&goal=200000000&ratio=1%3A1&days=30#dang-ky")
  })

  it("drops title strings that accidentally contain an email address or phone number", () => {
    expect(sanitizeCsrFunnelTitle("Liên hệ minh.anh@congty.vn để tài trợ")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Học bổng vùng cao - gọi 0912 345 678")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Ủng hộ khẩn cấp +84 909-888-777")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Học bổng - LH +84 912.345.678")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Học bổng (+84) 912.345.678")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Học bổng 84.912.345.678")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Học bổng +84 28 38.234.567")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Học bổng +84 (28) 38.234.567")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Học bổng - LH 0912 34.56.78")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Mã số 1234567890")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Tài trợ STK19034567890123")).toBeUndefined()

    // Formatted international & parenthesized area-code phone numbers (DOS/Give#810)
    expect(sanitizeCsrFunnelTitle("Học bổng CSR - liên hệ +1 (415) 555-2671")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Đối ứng nước sạch +44 20 7946 0958")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Văn phòng TP.HCM +84 (028) 3823-4567")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Văn phòng Singapore (+65) 6789-1234")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Hotline quốc tế 0044 20 7946 0958")).toBeUndefined()
    expect(sanitizeCsrFunnelTitle("Tổng đài (415) 555-2671")).toBeUndefined()

    // Phone or long digit run straddling the 120-char clamp boundary is rejected before slicing (no partial suffix leak)
    expect(sanitizeCsrFunnelTitle(`${"A".repeat(114)} +1 (415) 555-2671`)).toBeUndefined()
    expect(sanitizeCsrFunnelTitle(`${"A".repeat(116)} 19034567890123`)).toBeUndefined()

    // Normal public titles with 4-digit years, grouped VND amounts, and dotted date ranges remain intact
    expect(sanitizeCsrFunnelTitle("Tiếp sức đến trường & 200 suất học bổng vùng cao 2026")).toBe(
      "Tiếp sức đến trường & 200 suất học bổng vùng cao 2026"
    )
    expect(sanitizeCsrFunnelTitle("Nước sạch học đường năm học 2026 - 2027")).toBe(
      "Nước sạch học đường năm học 2026 - 2027"
    )
    expect(sanitizeCsrFunnelTitle("Quỹ học bổng 1.000.000.000 đồng (01.06.2026 - 30.06.2026)")).toBe(
      "Quỹ học bổng 1.000.000.000 đồng (01.06.2026 - 30.06.2026)"
    )
  })

  it("maps VND sponsor caps accurately to PilotInquiryForm sponsor budget scale tiers", () => {
    expect(mapCapVndToSponsorScale(30_000_000)).toBe("under_50m")
    expect(mapCapVndToSponsorScale(49_999_999)).toBe("under_50m")
    expect(mapCapVndToSponsorScale(50_000_000)).toBe("50m_200m")
    expect(mapCapVndToSponsorScale(100_000_000)).toBe("50m_200m")
    expect(mapCapVndToSponsorScale(200_000_000)).toBe("50m_200m")
    expect(mapCapVndToSponsorScale(200_000_001)).toBe("200m_500m")
    expect(mapCapVndToSponsorScale(250_000_000)).toBe("200m_500m")
    expect(mapCapVndToSponsorScale(500_000_000)).toBe("200m_500m")
    expect(mapCapVndToSponsorScale(500_000_001)).toBe("over_500m")
    expect(mapCapVndToSponsorScale(BigInt(3_000_000_000))).toBe("over_500m")
  })

  it("formats concise Vietnamese pilot inquiry notes within partnerInquirySchema 10..1500 char bounds", () => {
    expect(buildSponsorPilotNotes({})).toBe("")

    const note = buildSponsorPilotNotes({
      sector: "giao-duc",
      cap: BigInt(100_000_000),
      goal: BigInt(100_000_000),
      ratio: "1:1",
      title: "Học bổng vùng cao 2026",
      days: 30,
    })

    expect(note.length).toBeGreaterThanOrEqual(10)
    expect(note.length).toBeLessThanOrEqual(1500)
    expect(note).toContain("1:1")
    expect(note).toContain("Giáo dục & Học bổng vùng cao")
    expect(note).toContain("100.000.000 ₫")
    expect(note).toContain("30 ngày")
  })
})
