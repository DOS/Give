import { describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  computeSponsorMatchPreview,
  formatSponsorMatchRatio,
  listPublicCampaignSponsorMatches,
  parsePublicSponsorMatchRow,
  partitionSponsorMatches,
  sanitizeSponsorExternalUrl,
  sanitizeSponsorLogoUrl,
  sponsorMatchStatusMeta,
  sponsorMonogram,
  type PublicCampaignSponsorMatch,
} from "./sponsor-matching"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const MATCH_ID_1 = "11111111-1111-4111-8111-111111111111"
const MATCH_ID_2 = "22222222-2222-4222-8222-222222222222"

function rawRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: MATCH_ID_1,
    campaign_id: CAMPAIGN_ID,
    sponsor_name: "Công ty Cổ phần Ánh Dương",
    sponsor_tagline: "Chung tay xây dựng lớp học vùng cao",
    sponsor_website_url: "https://anhduong.vn/csr",
    sponsor_logo_url: "https://cdn.anhduong.vn/brand/logo.png",
    ratio_num: 1,
    ratio_den: 1,
    match_cap_vnd: "50000000",
    starts_at: "2026-11-01T00:00:00.000Z",
    ends_at: "2026-12-31T23:59:59.000Z",
    status: "active",
    eligible_community_vnd: "18000000",
    matched_commitment_vnd: "18000000",
    remaining_cap_vnd: "32000000",
    verified_amount_vnd: null,
    eligible_at_fulfillment_vnd: null,
    fulfilled_at: null,
    settlement_booked_at: null,
    ...overrides,
  }
}

describe("sanitizeSponsorExternalUrl (DOS/Give#490)", () => {
  it("accepts valid public https URLs up to 300 chars", () => {
    expect(sanitizeSponsorExternalUrl("https://anhduong.vn/csr?ref=give")).toBe("https://anhduong.vn/csr?ref=give")
    expect(sanitizeSponsorExternalUrl("  https://Example.COM/about  ")).toBe("https://example.com/about")
    expect(sanitizeSponsorExternalUrl("https://example.com:443/path")).toBe("https://example.com/path")
    expect(sanitizeSponsorExternalUrl("https://xn--vitnam-8va.vn/")).toBe("https://xn--vitnam-8va.vn/")
  })

  it.each([
    null,
    undefined,
    "",
    "   ",
    "http://anhduong.vn",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "ftp://files.example.com",
    "https://localhost/test",
    "https://sub.localhost/test",
    "https://printer.local/test",
    "https://service.internal/test",
    "https://127.0.0.1/test",
    "https://10.0.0.1/test",
    "https://[::1]/test",
    "https://2130706433/test",
    "https://0x7f000001/test",
    "https://intranet/path",
    "https://user:pass@anhduong.vn/csr",
    "https://user@anhduong.vn/csr",
    "https://anhduong.vn:8443/csr",
    "https://anhduong.vn/a\nb",
    "https://anhduong.vn/a\x00b",
    "https://anhduong.vn/has space",
    `https://anhduong.vn/${"a".repeat(290)}`,
  ])("rejects unsafe or invalid website URL: %j", (bad) => {
    expect(sanitizeSponsorExternalUrl(bad)).toBeNull()
  })
})

describe("sanitizeSponsorLogoUrl (DOS/Give#490)", () => {
  it("accepts valid raster https logo URLs up to 500 chars", () => {
    const longPath = `https://cdn.anhduong.vn/assets/${"a".repeat(420)}.webp`
    expect(longPath.length).toBeGreaterThan(300)
    expect(longPath.length).toBeLessThanOrEqual(500)
    expect(sanitizeSponsorLogoUrl(longPath)).toBe(longPath)
    expect(sanitizeSponsorLogoUrl("https://cdn.anhduong.vn/logo.png?w=128")).toBe(
      "https://cdn.anhduong.vn/logo.png?w=128"
    )
  })

  it.each([
    "https://cdn.anhduong.vn/logo.svg",
    "https://cdn.anhduong.vn/logo.SVG?v=2",
    "https://cdn.anhduong.vn/logo.svgz",
    "https://cdn.anhduong.vn/logo.%73vg",
    "https://cdn.anhduong.vn/svg/brand-mark",
    "https://cdn.anhduong.vn/image?format=svg",
    "https://cdn.anhduong.vn/image?fm=svg&w=100",
    "https://cdn.anhduong.vn/f_svg/brand.png",
    "https://cdn.anhduong.vn/render?type=image/svg+xml",
    "http://cdn.anhduong.vn/logo.png",
    "https://127.0.0.1/logo.png",
    "https://localhost/logo.png",
    "https://user:pass@cdn.anhduong.vn/logo.png",
    `https://cdn.anhduong.vn/${"a".repeat(490)}.png`,
  ])("rejects SVG or unsafe logo URL: %j", (bad) => {
    expect(sanitizeSponsorLogoUrl(bad)).toBeNull()
  })
})

describe("computeSponsorMatchPreview (DOS/Give#490)", () => {
  it("computes exact 1:1 matching and caps strictly at remainingCapVnd", () => {
    expect(computeSponsorMatchPreview(200_000, 5_000_000)).toEqual({
      donationVnd: 200_000,
      sponsorMatchVnd: 200_000,
      totalImpactVnd: 400_000,
      cappedByRemaining: false,
    })

    expect(computeSponsorMatchPreview(1_000_000, 350_000)).toEqual({
      donationVnd: 1_000_000,
      sponsorMatchVnd: 350_000,
      totalImpactVnd: 1_350_000,
      cappedByRemaining: true,
    })

    expect(computeSponsorMatchPreview(500_000, 0)).toEqual({
      donationVnd: 500_000,
      sponsorMatchVnd: 0,
      totalImpactVnd: 500_000,
      cappedByRemaining: true,
    })
  })

  it("uses integer floor math for custom ratios and clamps negative/NaN/Infinity inputs to 0", () => {
    // 1:2 ratio: floor(333 / 2) = 166
    expect(computeSponsorMatchPreview(333, 1_000_000, 1, 2)).toEqual({
      donationVnd: 333,
      sponsorMatchVnd: 166,
      totalImpactVnd: 499,
      cappedByRemaining: false,
    })

    // 2:1 ratio capped by remaining
    expect(computeSponsorMatchPreview(200_000, 300_000, 2, 1)).toEqual({
      donationVnd: 200_000,
      sponsorMatchVnd: 300_000,
      totalImpactVnd: 500_000,
      cappedByRemaining: true,
    })

    expect(computeSponsorMatchPreview(-50_000, 1_000_000)).toEqual({
      donationVnd: 0,
      sponsorMatchVnd: 0,
      totalImpactVnd: 0,
      cappedByRemaining: false,
    })

    expect(computeSponsorMatchPreview(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
      donationVnd: 0,
      sponsorMatchVnd: 0,
      totalImpactVnd: 0,
      cappedByRemaining: false,
    })

    expect(computeSponsorMatchPreview(100_000, -100)).toEqual({
      donationVnd: 100_000,
      sponsorMatchVnd: 0,
      totalImpactVnd: 100_000,
      cappedByRemaining: true,
    })

    expect(computeSponsorMatchPreview(100_000, 500_000, 1, 0)).toEqual({
      donationVnd: 100_000,
      sponsorMatchVnd: 0,
      totalImpactVnd: 100_000,
      cappedByRemaining: false,
    })
  })
})

describe("sponsorMonogram, formatSponsorMatchRatio, and sponsorMatchStatusMeta", () => {
  it("produces clean 1-2 uppercase initials safely for Vietnamese & Unicode strings", () => {
    expect(sponsorMonogram("Viettel")).toBe("V")
    expect(sponsorMonogram("Quỹ Ánh Dương")).toBe("QD")
    expect(sponsorMonogram("đồng hành xanh")).toBe("ĐX")
    expect(sponsorMonogram("  Công ty (ABC)  ")).toBe("CA")
    expect(sponsorMonogram("🌱 Bản Xanh")).toBe("BX")
    expect(sponsorMonogram("🌱")).toBe("🌱")
    expect(sponsorMonogram("𠀀 Quỹ Mùa Xuân")).toBe("𠀀X")
    expect(sponsorMonogram("   ")).toBe("DN")
  })

  it("formats ratios and returns clear Vietnamese status metadata", () => {
    expect(formatSponsorMatchRatio(1, 1)).toBe("1:1")
    expect(formatSponsorMatchRatio(2, 1)).toBe("2:1")
    expect(formatSponsorMatchRatio(0, -1)).toBe("1:1")

    expect(sponsorMatchStatusMeta("active")).toMatchObject({ label: "Đang tài trợ đối ứng 1:1", tone: "brand" })
    expect(sponsorMatchStatusMeta("paused")).toMatchObject({ label: "Tạm dừng nhận đối ứng", tone: "warning" })
    expect(sponsorMatchStatusMeta("closed_pending_transfer")).toMatchObject({
      label: "Đã chốt đợt · chờ doanh nghiệp chuyển khoản",
      tone: "info",
    })
    expect(sponsorMatchStatusMeta("fulfilled")).toMatchObject({ label: "Đã đối soát sao kê", tone: "brand" })
  })
})

describe("parsePublicSponsorMatchRow, partitionSponsorMatches, and listPublicCampaignSponsorMatches", () => {
  it("normalizes PostgREST stringified bigints and strips unsafe URLs", () => {
    const parsed = parsePublicSponsorMatchRow(
      rawRow({
        sponsor_website_url: "javascript:alert(1)",
        sponsor_logo_url: "https://cdn.anhduong.vn/logo.svg",
        verified_amount_vnd: "45000000",
        eligible_at_fulfillment_vnd: "48000000",
        status: "fulfilled",
        fulfilled_at: "2026-12-01T10:00:00.000Z",
        settlement_booked_at: "2026-12-01T08:00:00.000Z",
      })
    )

    expect(parsed).toEqual({
      id: MATCH_ID_1,
      campaign_id: CAMPAIGN_ID,
      sponsor_name: "Công ty Cổ phần Ánh Dương",
      sponsor_tagline: "Chung tay xây dựng lớp học vùng cao",
      sponsor_website_url: null,
      sponsor_logo_url: null,
      ratio_num: 1,
      ratio_den: 1,
      match_cap_vnd: 50_000_000,
      starts_at: "2026-11-01T00:00:00.000Z",
      ends_at: "2026-12-31T23:59:59.000Z",
      status: "fulfilled",
      eligible_community_vnd: 18_000_000,
      matched_commitment_vnd: 18_000_000,
      remaining_cap_vnd: 32_000_000,
      verified_amount_vnd: 45_000_000,
      eligible_at_fulfillment_vnd: 48_000_000,
      fulfilled_at: "2026-12-01T10:00:00.000Z",
      settlement_booked_at: "2026-12-01T08:00:00.000Z",
    })

    expect(parsePublicSponsorMatchRow(null)).toBeNull()
    expect(parsePublicSponsorMatchRow(rawRow({ status: "draft" }))).toBeNull()
    expect(parsePublicSponsorMatchRow(rawRow({ sponsor_name: "  " }))).toBeNull()
  })

  it("partitions matches prioritizing active > paused > closed_pending_transfer > fulfilled", () => {
    const fulfilled = parsePublicSponsorMatchRow(rawRow({ id: MATCH_ID_1, status: "fulfilled" }))!
    const active = parsePublicSponsorMatchRow(rawRow({ id: MATCH_ID_2, status: "active" }))!

    const result = partitionSponsorMatches([fulfilled, active])
    expect(result.primary?.id).toBe(MATCH_ID_2)
    expect(result.others.map((m) => m.id)).toEqual([MATCH_ID_1])
    expect(partitionSponsorMatches([])).toEqual({ primary: null, others: [] })
  })

  it("calls list_public_campaign_sponsor_matches RPC and degrades cleanly on error", async () => {
    const calls: Call[] = []
    const okDb = fakeDb(() => ({ data: [rawRow(), { bad: true }] }), calls)

    const matches = await listPublicCampaignSponsorMatches(okDb as never, CAMPAIGN_ID)
    expect(calls).toHaveLength(1)
    expect(calls[0].target).toBe("rpc:list_public_campaign_sponsor_matches")
    expect(op(calls[0], "args")).toEqual([{ p_campaign_id: CAMPAIGN_ID }])
    expect(matches).toHaveLength(1)
    expect(matches[0].match_cap_vnd).toBe(50_000_000)

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const errDb = fakeDb(() => ({ error: { code: "57014", message: "timeout secret detail" } }))
      const fallback: PublicCampaignSponsorMatch[] = await listPublicCampaignSponsorMatches(errDb as never, CAMPAIGN_ID)
      expect(fallback).toEqual([])
      expect(errorSpy).toHaveBeenCalledWith("sponsor-matching: list_public_campaign_sponsor_matches failed", {
        code: "57014",
      })
    } finally {
      errorSpy.mockRestore()
    }
  })
})
