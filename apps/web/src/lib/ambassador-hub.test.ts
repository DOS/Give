import { describe, expect, it } from "vitest"

import type { MyAmbassadorLink } from "./ambassadors"
import {
  AMBASSADOR_CERTIFICATE_DISCLAIMER,
  ambassadorHubExportFilename,
  ambassadorHubExportHref,
  ambassadorHubHref,
  ambassadorStatusBucket,
  buildAmbassadorCertificateModel,
  buildAmbassadorKitItem,
  buildAmbassadorLinksCsv,
  countActiveAmbassadorHubFilters,
  DEFAULT_AMBASSADOR_HUB_FILTERS,
  filterAndSortAmbassadorLinks,
  hasActiveAmbassadorHubFilters,
  isAmbassadorCertificateEligible,
  isValidCampaignSlug,
  parseAmbassadorHubFilters,
  summarizeAmbassadorHub,
} from "./ambassador-hub"

function makeLink(overrides: Partial<MyAmbassadorLink> = {}): MyAmbassadorLink {
  return {
    campaign_id: "11111111-1111-4111-8111-111111111111",
    campaign_slug: "xay-truong-ban-may",
    campaign_title: "Xây trường Bản Mây",
    campaign_status: "live",
    campaign_type: "give",
    ref_code: "ab23cd45ef",
    display_name: "CLB Sinh viên Xanh",
    show_on_leaderboard: true,
    matched_count: 5,
    matched_total_vnd: 2_500_000,
    created_at: "2026-11-20T04:00:00.000Z",
    updated_at: "2026-11-22T04:00:00.000Z",
    ...overrides,
  }
}

describe("ambassador-hub filters, hrefs, and sorting (DOS/Give#443)", () => {
  it("parses valid filters and fails open to defaults on unknown or malformed inputs", () => {
    expect(parseAmbassadorHubFilters({})).toEqual(DEFAULT_AMBASSADOR_HUB_FILTERS)
    expect(parseAmbassadorHubFilters({ status: " LIVE ", type: ["back", "give"], sort: "NEWEST" })).toEqual({
      status: "live",
      type: "back",
      sort: "newest",
    })
    expect(parseAmbassadorHubFilters({ status: "hacked", type: "unknown", sort: "drop table" })).toEqual(
      DEFAULT_AMBASSADOR_HUB_FILTERS
    )
  })

  it("builds canonical hub and export hrefs omitting defaults and safe ASCII filenames", () => {
    expect(ambassadorHubHref()).toBe("/me/ambassadors")
    expect(ambassadorHubHref(DEFAULT_AMBASSADOR_HUB_FILTERS)).toBe("/me/ambassadors")
    expect(ambassadorHubHref({ status: "live", type: "give", sort: "count" })).toBe(
      "/me/ambassadors?status=live&type=give&sort=count"
    )

    expect(ambassadorHubExportHref()).toBe("/me/ambassadors/export")
    expect(ambassadorHubExportHref({ status: "ended", type: "back", sort: "impact" })).toBe(
      "/me/ambassadors/export?status=ended&type=back"
    )

    expect(ambassadorHubExportFilename()).toBe("give-dai-su-lan-toa.csv")
    expect(ambassadorHubExportFilename({ status: "live", type: "give" })).toBe("give-dai-su-lan-toa-live-give.csv")

    expect(hasActiveAmbassadorHubFilters(DEFAULT_AMBASSADOR_HUB_FILTERS)).toBe(false)
    expect(countActiveAmbassadorHubFilters(DEFAULT_AMBASSADOR_HUB_FILTERS)).toBe(0)
    expect(hasActiveAmbassadorHubFilters({ status: "live", type: "all", sort: "impact" })).toBe(true)
    expect(countActiveAmbassadorHubFilters({ status: "live", type: "back", sort: "newest" })).toBe(3)
  })

  it("classifies campaign statuses into live, ended, and other buckets", () => {
    expect(ambassadorStatusBucket("live")).toBe("live")
    expect(ambassadorStatusBucket("settling")).toBe("ended")
    expect(ambassadorStatusBucket("succeeded")).toBe("ended")
    expect(ambassadorStatusBucket("failed")).toBe("ended")
    expect(ambassadorStatusBucket("closed")).toBe("ended")
    expect(ambassadorStatusBucket("approved")).toBe("other")
    expect(ambassadorStatusBucket("suspended")).toBe("other")
    expect(ambassadorStatusBucket("cancelled")).toBe("other")
    expect(ambassadorStatusBucket("draft")).toBe("other")
  })

  it("filters by status/type and sorts deterministically by impact, count, or newest", () => {
    const a = makeLink({
      campaign_id: "a",
      ref_code: "aaa11111",
      campaign_status: "live",
      campaign_type: "give",
      matched_count: 2,
      matched_total_vnd: 5_000_000,
      created_at: "2026-11-10T00:00:00.000Z",
    })
    const b = makeLink({
      campaign_id: "b",
      ref_code: "bbb22222",
      campaign_status: "succeeded",
      campaign_type: "back",
      matched_count: 10,
      matched_total_vnd: 1_000_000,
      created_at: "2026-11-25T00:00:00.000Z",
    })
    const c = makeLink({
      campaign_id: "c",
      ref_code: "ccc33333",
      campaign_status: "suspended",
      campaign_type: "give",
      matched_count: 0,
      matched_total_vnd: 0,
      created_at: "2026-11-28T00:00:00.000Z",
    })

    expect(
      filterAndSortAmbassadorLinks([a, b, c], { status: "all", type: "all", sort: "impact" }).map((x) => x.ref_code)
    ).toEqual(["aaa11111", "bbb22222", "ccc33333"])
    expect(
      filterAndSortAmbassadorLinks([a, b, c], { status: "all", type: "all", sort: "count" }).map((x) => x.ref_code)
    ).toEqual(["bbb22222", "aaa11111", "ccc33333"])
    expect(
      filterAndSortAmbassadorLinks([a, b, c], { status: "all", type: "all", sort: "newest" }).map((x) => x.ref_code)
    ).toEqual(["ccc33333", "bbb22222", "aaa11111"])
    expect(
      filterAndSortAmbassadorLinks([a, b, c], { status: "live", type: "all", sort: "impact" }).map((x) => x.ref_code)
    ).toEqual(["aaa11111"])
    expect(
      filterAndSortAmbassadorLinks([a, b, c], { status: "ended", type: "back", sort: "impact" }).map((x) => x.ref_code)
    ).toEqual(["bbb22222"])
    expect(
      filterAndSortAmbassadorLinks([a, b, c], { status: "other", type: "give", sort: "impact" }).map((x) => x.ref_code)
    ).toEqual(["ccc33333"])
  })
})

describe("ambassador-hub URL gating, Growth Kit & XSS escaping", () => {
  it("validates campaign slugs strictly against SLUG_PATTERN and 80-char limit", () => {
    expect(isValidCampaignSlug("xay-truong-ban-may")).toBe(true)
    expect(isValidCampaignSlug("../admin")).toBe(false)
    expect(isValidCampaignSlug("bad/slug")).toBe(false)
    expect(isValidCampaignSlug("a".repeat(81))).toBe(false)
    expect(isValidCampaignSlug("")).toBe(false)
  })

  it("emits live A4/A5 poster links, statement URL, share templates, and XSS-escaped iframe embed for live campaigns", () => {
    const kit = buildAmbassadorKitItem(
      makeLink({
        campaign_title: 'Xây trường "Bản Mây" <script>alert(1)</script>',
        campaign_slug: "xay-truong-ban-may",
        campaign_status: "live",
        ref_code: "ab23cd45ef",
      }),
      "https://give.vn"
    )

    expect(kit.isLiveCampaign).toBe(true)
    expect(kit.isPublicCampaign).toBe(true)
    expect(kit.shareUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")
    expect(kit.statementPath).toBe("/chien-dich/xay-truong-ban-may/sao-ke")
    expect(kit.statementUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(kit.posterA4Href).toBe("/chien-dich/xay-truong-ban-may/ap-phich?ref=ab23cd45ef")
    expect(kit.posterA5Href).toBe("/chien-dich/xay-truong-ban-may/ap-phich?ref=ab23cd45ef&size=a5")
    expect(kit.embedCode).toContain('src="https://give.vn/embed/xay-truong-ban-may?ref=ab23cd45ef"')
    expect(kit.embedCode).not.toContain("<script>")
    expect(kit.embedCode).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(kit.embedCode).toContain("&quot;Bản Mây&quot;")
    expect(kit.templates?.facebook).toContain("https://give.vn/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")
    expect(kit.templates?.facebook).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(kit.templates?.zalo).toContain("https://give.vn/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")
  })

  it("gates poster links strictly on live status while keeping public statement links for ended public statuses", () => {
    const endedKit = buildAmbassadorKitItem(
      makeLink({ campaign_status: "succeeded", campaign_type: "back", campaign_slug: "den-go" }),
      "https://give.vn"
    )
    expect(endedKit.isLiveCampaign).toBe(false)
    expect(endedKit.isPublicCampaign).toBe(true)
    expect(endedKit.posterA4Href).toBeNull()
    expect(endedKit.posterA5Href).toBeNull()
    expect(endedKit.statementPath).toBe("/chien-dich/den-go/sao-ke")
    expect(endedKit.embedCode).toContain("/embed/den-go?ref=ab23cd45ef")
  })

  it("suppresses share, statement, poster, and embed URLs for non-public statuses or malformed slugs", () => {
    for (const status of ["draft", "in_review", "approved", "suspended", "cancelled"] as const) {
      const kit = buildAmbassadorKitItem(makeLink({ campaign_status: status }), "https://give.vn")
      expect(kit.isPublicCampaign).toBe(false)
      expect(kit.isLiveCampaign).toBe(false)
      expect(kit.campaignPath).toBeNull()
      expect(kit.shareUrl).toBeNull()
      expect(kit.statementPath).toBeNull()
      expect(kit.statementUrl).toBeNull()
      expect(kit.posterA4Href).toBeNull()
      expect(kit.posterA5Href).toBeNull()
      expect(kit.embedCode).toBeNull()
      expect(kit.templates).toBeNull()
    }

    const badSlugKit = buildAmbassadorKitItem(
      makeLink({ campaign_status: "live", campaign_slug: "../admin/secret" }),
      "https://give.vn"
    )
    expect(badSlugKit.isPublicCampaign).toBe(false)
    expect(badSlugKit.isLiveCampaign).toBe(false)
    expect(badSlugKit.statementPath).toBeNull()
    expect(badSlugKit.posterA4Href).toBeNull()
    expect(badSlugKit.embedCode).toBeNull()
  })
})

describe("ambassador-hub summary, certificate gating, and CSV export", () => {
  it("enforces strict certificate unlock: totalMatchedVnd > 0 && totalMatchedCount > 0", () => {
    expect(isAmbassadorCertificateEligible({ totalMatchedVnd: 0, totalMatchedCount: 0 })).toBe(false)
    expect(isAmbassadorCertificateEligible({ totalMatchedVnd: 100_000, totalMatchedCount: 0 })).toBe(false)
    expect(isAmbassadorCertificateEligible({ totalMatchedVnd: 0, totalMatchedCount: 2 })).toBe(false)
    expect(isAmbassadorCertificateEligible({ totalMatchedVnd: 100_000, totalMatchedCount: 1 })).toBe(true)

    const lockedCert = buildAmbassadorCertificateModel({
      links: [makeLink({ matched_count: 0, matched_total_vnd: 0 })],
      holderFallbackName: "Minh",
      origin: "https://give.vn",
    })
    expect(lockedCert.eligible).toBe(false)
    expect(lockedCert.verifiedRows).toHaveLength(0)
    expect(lockedCert.disclaimer).toBe(AMBASSADOR_CERTIFICATE_DISCLAIMER)
    expect(lockedCert.disclaimer).toContain("Nghị định 93")
    expect(lockedCert.disclaimer).toContain("không phải hóa đơn tài chính")
  })

  it("builds verified certificate rows sorted by impact with strict public statement gating", () => {
    const links = [
      makeLink({
        campaign_id: "c1",
        campaign_slug: "bua-trua",
        campaign_title: "Bữa trưa cho em",
        campaign_status: "live",
        campaign_type: "give",
        ref_code: "ref11111",
        display_name: "CLB Xanh",
        matched_count: 3,
        matched_total_vnd: 1_500_000,
        created_at: "2026-11-10T00:00:00.000Z",
      }),
      makeLink({
        campaign_id: "c2",
        campaign_slug: "du-an-tam-dung",
        campaign_title: "Dự án tạm dừng",
        campaign_status: "suspended",
        campaign_type: "back",
        ref_code: "ref22222",
        display_name: "CLB Xanh 2",
        matched_count: 1,
        matched_total_vnd: 500_000,
        created_at: "2026-11-05T00:00:00.000Z",
      }),
      makeLink({
        campaign_id: "c3",
        campaign_slug: "chua-co-luot",
        campaign_title: "Chưa có lượt",
        campaign_status: "live",
        campaign_type: "give",
        ref_code: "ref33333",
        matched_count: 0,
        matched_total_vnd: 0,
      }),
    ]

    const summary = summarizeAmbassadorHub(links)
    expect(summary.totalLinks).toBe(3)
    expect(summary.totalMatchedCount).toBe(4)
    expect(summary.totalMatchedVnd).toBe(2_000_000)
    expect(summary.giveMatchedVnd).toBe(1_500_000)
    expect(summary.backMatchedVnd).toBe(500_000)
    expect(summary.certificateEligible).toBe(true)

    const cert = buildAmbassadorCertificateModel({
      links,
      holderFallbackName: "Minh",
      generatedAt: new Date("2026-12-09T02:00:00.000Z"),
      origin: "https://give.vn",
    })
    expect(cert.eligible).toBe(true)
    expect(cert.holderDisplayName).toBe("CLB Xanh")
    expect(cert.verifiedRows).toHaveLength(2)
    expect(cert.verifiedRows[0].campaignId).toBe("c1")
    expect(cert.verifiedRows[0].statementPath).toBe("/chien-dich/bua-trua/sao-ke")
    expect(cert.verifiedRows[0].sharePercent).toBe(75)
    expect(cert.verifiedRows[1].campaignId).toBe("c2")
    expect(cert.verifiedRows[1].statementPath).toBeNull()
    expect(cert.verifiedRows[1].statementUrl).toBeNull()
    expect(cert.verifiedRows[1].sharePercent).toBe(25)
  })

  it("serializes zero-PII CSV with UTF-8 BOM, DDE neutralization, and strict URL gating", () => {
    const csv = buildAmbassadorLinksCsv(
      [
        makeLink({
          campaign_title: "=SUM(A1:A2)",
          display_name: "@FormulaName",
          campaign_slug: "bua-trua",
          campaign_status: "live",
          ref_code: "ab23cd45ef",
          matched_count: 4,
          matched_total_vnd: 1_200_000,
        }),
        makeLink({
          campaign_title: "+Ended Campaign",
          display_name: "-HiddenOrg",
          campaign_slug: "bi-tam-dung",
          campaign_status: "suspended",
          ref_code: "xy98zw76ab",
          show_on_leaderboard: false,
          matched_count: 1,
          matched_total_vnd: 300_000,
        }),
      ],
      { origin: "https://give.vn" }
    )

    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain("'=SUM(A1:A2)")
    expect(csv).toContain("'@FormulaName")
    expect(csv).toContain("'+Ended Campaign")
    expect(csv).toContain("'-HiddenOrg")
    expect(csv).toContain("https://give.vn/chien-dich/bua-trua?ref=ab23cd45ef")
    expect(csv).toContain("https://give.vn/chien-dich/bua-trua/sao-ke")
    expect(csv).toContain("https://give.vn/chien-dich/bua-trua/ap-phich?ref=ab23cd45ef")
    expect(csv).not.toContain("/chien-dich/bi-tam-dung")
    expect(csv).not.toContain("email")
  })
})
