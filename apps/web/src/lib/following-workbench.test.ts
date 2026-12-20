import { describe, expect, it } from "vitest"

import type { Db } from "./campaigns"
import type { FollowedCampaign, FollowedOrganizer } from "./follows"
import {
  buildFollowingWatchlistCsv,
  computeFollowingSummary,
  countFollowingWorkbenchByStatus,
  filterAndSortFollowedCampaigns,
  filterFollowedOrganizers,
  FOLLOWING_CSV_HEADERS,
  FOLLOWING_MAX_QUERY_LENGTH,
  followingExportFilename,
  followingExportHref,
  followingWorkbenchHref,
  hasActiveFollowingControls,
  hasActiveFollowingFilters,
  loadFollowingExportData,
  loadFollowingWorkbenchData,
  matchesFollowedCampaignQuery,
  matchesFollowedOrganizerQuery,
  neutralizeFollowingCsvCell,
  normalizeFollowingQuery,
  parseFollowingWorkbenchFilters,
} from "./following-workbench"
import { fakeDb, op, type Call } from "@/test/fake-db"

const NOW = new Date("2026-12-10T03:00:00Z")

const C_LIVE_SUPPORTED: FollowedCampaign = {
  campaign_id: "11111111-1111-4111-8111-111111111111",
  slug: "bep-am-vung-cao",
  type: "give",
  title: "Bếp ấm vùng cao",
  summary: "Bữa ăn cho học sinh vùng cao",
  status: "live",
  goal_amount: 100_000_000,
  starts_at: "2026-11-01T00:00:00Z",
  ends_at: "2027-01-20T00:00:00Z",
  prelaunch_public: false,
  cover_storage_path: "campaigns/11111111-1111-4111-8111-111111111111/cover.webp",
  cover_alt: null,
  organizer_display_name: "Quỹ Bản Mây",
  organizer_handle: "quy-ban-may",
  organizer_verification_status: "verified",
  received_amount: 45_000_000,
  followed_at: "2026-12-01T00:00:00Z",
  has_supported: true,
}

const C_CLOSING_SOON: FollowedCampaign = {
  campaign_id: "22222222-2222-4222-8222-222222222222",
  slug: "ao-am-mua-dong",
  type: "give",
  title: "Áo ấm mùa đông",
  summary: null,
  status: "live",
  goal_amount: 50_000_000,
  starts_at: "2026-11-01T00:00:00Z",
  ends_at: "2026-12-13T03:00:00Z", // 3 days from NOW
  prelaunch_public: false,
  cover_storage_path: null,
  cover_alt: null,
  organizer_display_name: "Nhóm Ánh Dương",
  organizer_handle: "anh-duong",
  organizer_verification_status: "verified",
  received_amount: 40_000_000, // 80%
  followed_at: "2026-12-05T00:00:00Z",
  has_supported: false,
}

const C_ENDED_IMPACT: FollowedCampaign = {
  campaign_id: "33333333-3333-4333-8333-333333333333",
  slug: "thu-vien-vung-cao",
  type: "back",
  title: "Thư viện vùng cao",
  summary: null,
  status: "closed",
  goal_amount: 60_000_000,
  starts_at: "2026-09-01T00:00:00Z",
  ends_at: "2026-10-01T00:00:00Z",
  prelaunch_public: false,
  cover_storage_path: null,
  cover_alt: null,
  organizer_display_name: "Xưởng Đèn Gỗ",
  organizer_handle: "xuong-den-go",
  organizer_verification_status: "verified",
  received_amount: 65_000_000, // 108%
  followed_at: "2026-10-05T00:00:00Z",
  has_supported: true,
}

const C_PRELAUNCH: FollowedCampaign = {
  campaign_id: "44444444-4444-4444-8444-444444444444",
  slug: "den-hoc-thong-minh",
  type: "back",
  title: "Đèn học thông minh",
  summary: null,
  status: "approved",
  goal_amount: 80_000_000,
  starts_at: "2027-01-15T00:00:00Z",
  ends_at: "2027-02-15T00:00:00Z",
  prelaunch_public: true,
  cover_storage_path: null,
  cover_alt: null,
  organizer_display_name: "Xưởng Ánh Sáng",
  organizer_handle: "admin", // reserved handle
  organizer_verification_status: "pending",
  received_amount: 999_999_999, // must never be used in sort or CSV
  followed_at: "2026-12-08T00:00:00Z",
  has_supported: false,
}

const C_SUSPENDED: FollowedCampaign = {
  campaign_id: "55555555-5555-4555-8555-555555555555",
  slug: "tam-dung-test",
  type: "give",
  title: "Chiến dịch tạm dừng",
  summary: null,
  status: "suspended",
  goal_amount: 50_000_000,
  starts_at: "2026-11-01T00:00:00Z",
  ends_at: "2026-12-12T00:00:00Z",
  prelaunch_public: false,
  cover_storage_path: null,
  cover_alt: null,
  organizer_display_name: "Tổ chức X",
  organizer_handle: null,
  organizer_verification_status: "unverified",
  received_amount: 12_345_678,
  followed_at: "2026-11-19T00:00:00Z",
  has_supported: false,
}

const ORG_VALID: FollowedOrganizer = {
  handle: "quy-ban-may",
  display_name: "Quỹ Bản Mây",
  avatar_url: "https://cdn.dos.me/avatar.png",
  kind: "organization",
  verification_status: "verified",
  followed_at: "2026-11-18T00:00:00Z",
}

const ORG_RESERVED: FollowedOrganizer = {
  handle: "admin",
  display_name: "Admin Fake",
  avatar_url: null,
  kind: "individual",
  verification_status: "unverified",
  followed_at: "2026-11-18T00:00:00Z",
}

const ALL_CAMPAIGNS = [C_LIVE_SUPPORTED, C_CLOSING_SOON, C_ENDED_IMPACT, C_PRELAUNCH, C_SUSPENDED]

describe("following-workbench URL parsing & canonical href builders", () => {
  it("parses allowlisted params and falls back safely on invalid or tampered values", () => {
    expect(parseFollowingWorkbenchFilters({})).toEqual({
      status: "all",
      type: "all",
      supported: "all",
      q: "",
      sort: "recent",
    })

    expect(
      parseFollowingWorkbenchFilters({
        status: "closing_soon",
        type: "back",
        supported: "yes",
        q: "  Bếp\u0007   ấm  ",
        sort: "progress_desc",
      })
    ).toEqual({
      status: "closing_soon",
      type: "back",
      supported: "yes",
      q: "Bếp ấm",
      sort: "progress_desc",
    })

    expect(
      parseFollowingWorkbenchFilters({
        status: "https://evil.test",
        type: "crypto",
        supported: "no",
        sort: "drop_table",
        q: ["  Quỹ Bản Mây  ", "ignored"],
      })
    ).toEqual({
      status: "all",
      type: "all",
      supported: "all",
      q: "Quỹ Bản Mây",
      sort: "recent",
    })
  })

  it("caps normalized search queries to FOLLOWING_MAX_QUERY_LENGTH", () => {
    const longQuery = "a".repeat(FOLLOWING_MAX_QUERY_LENGTH + 40)
    expect(normalizeFollowingQuery(longQuery)).toHaveLength(FOLLOWING_MAX_QUERY_LENGTH)
  })

  it("builds canonical workbench and export URLs omitting defaults", () => {
    expect(followingWorkbenchHref()).toBe("/quan-ly/theo-doi")
    expect(
      followingWorkbenchHref({
        status: "all",
        type: "all",
        supported: "all",
        q: "   ",
        sort: "recent",
      })
    ).toBe("/quan-ly/theo-doi")
    expect(followingWorkbenchHref({ status: "live" })).toBe("/quan-ly/theo-doi?status=live")
    expect(
      followingWorkbenchHref({
        status: "closing_soon",
        type: "give",
        supported: "yes",
        q: "Bếp ấm",
        sort: "raised_desc",
      })
    ).toBe("/quan-ly/theo-doi?status=closing_soon&type=give&supported=yes&q=B%E1%BA%BFp+%E1%BA%A5m&sort=raised_desc")

    expect(followingExportHref()).toBe("/quan-ly/theo-doi/export")
    expect(
      followingExportHref({
        status: "closing_soon",
        type: "back",
        supported: "yes",
        q: "quy",
        sort: "closing_soon",
      })
    ).toBe("/quan-ly/theo-doi/export?status=closing_soon&type=back&supported=yes&q=quy&sort=closing_soon")
  })

  it("generates sanitized ASCII CSV filenames with VN date", () => {
    const dt = new Date("2026-12-10T02:00:00Z") // 09:00 VN on 2026-12-10
    expect(followingExportFilename({}, dt)).toBe("give-dang-theo-doi-2026-12-10.csv")
    expect(
      followingExportFilename({ status: "closing_soon", type: "give", supported: "yes", q: "Bếp ấm ../evil" }, dt)
    ).toBe("give-dang-theo-doi-closing-soon-give-da-ung-ho-tim-kiem-2026-12-10.csv")
  })

  it("distinguishes active filters from sort-only controls", () => {
    expect(hasActiveFollowingFilters({ status: "all", type: "all", supported: "all", q: "" })).toBe(false)
    expect(
      hasActiveFollowingControls({ status: "all", type: "all", supported: "all", q: "", sort: "raised_desc" })
    ).toBe(true)
    expect(hasActiveFollowingFilters({ status: "all", type: "all", supported: "yes", q: "" })).toBe(true)
  })
})

describe("KPI summary, diacritic-insensitive search, filtering & sorting", () => {
  it("computes accurate KPI summary and excludes reserved organizer handles and non-public impact IDs", () => {
    const impactIds = new Set([C_ENDED_IMPACT.campaign_id, C_PRELAUNCH.campaign_id, C_SUSPENDED.campaign_id])
    const summary = computeFollowingSummary(ALL_CAMPAIGNS, [ORG_VALID, ORG_RESERVED], impactIds, NOW)

    expect(summary).toEqual({
      totalCampaigns: 5,
      liveCount: 2,
      closingSoonCount: 1,
      prelaunchCount: 1,
      endedCount: 1,
      supportedCount: 2,
      impactReportReadyCount: 1,
      totalOrganizers: 1,
    })

    expect(countFollowingWorkbenchByStatus(ALL_CAMPAIGNS, NOW)).toEqual({
      all: 5,
      live: 2,
      closing_soon: 1,
      prelaunch: 1,
      ended: 1,
    })
  })

  it("matches Vietnamese queries diacritic-insensitively across titles, organizer names, and navigable handles only", () => {
    expect(matchesFollowedCampaignQuery(C_LIVE_SUPPORTED, "bep am")).toBe(true)
    expect(matchesFollowedCampaignQuery(C_LIVE_SUPPORTED, "quy ban may")).toBe(true)
    expect(matchesFollowedCampaignQuery(C_LIVE_SUPPORTED, "@quy-ban-may")).toBe(true)
    expect(matchesFollowedCampaignQuery(C_PRELAUNCH, "den hoc")).toBe(true)
    expect(matchesFollowedCampaignQuery(C_PRELAUNCH, "xuong anh sang")).toBe(true)
    // Reserved organizer handle ("admin") must NEVER match
    expect(matchesFollowedCampaignQuery(C_PRELAUNCH, "admin")).toBe(false)

    expect(matchesFollowedOrganizerQuery(ORG_VALID, "quy ban")).toBe(true)
    expect(matchesFollowedOrganizerQuery(ORG_VALID, "@quy-ban-may")).toBe(true)
    expect(matchesFollowedOrganizerQuery(ORG_RESERVED, "admin")).toBe(false)

    expect(filterFollowedOrganizers([ORG_VALID, ORG_RESERVED], "quy")).toEqual([ORG_VALID])
    expect(filterFollowedOrganizers([ORG_VALID, ORG_RESERVED], "admin")).toEqual([])
  })

  it("filters by status, type, supported, and q, and sorts cleanly without leaking non-public totals", () => {
    const closingOnly = filterAndSortFollowedCampaigns(
      ALL_CAMPAIGNS,
      { status: "closing_soon", type: "all", supported: "all", q: "", sort: "recent" },
      NOW
    )
    expect(closingOnly.map((c) => c.slug)).toEqual(["ao-am-mua-dong"])

    const giveSupported = filterAndSortFollowedCampaigns(
      ALL_CAMPAIGNS,
      { status: "all", type: "give", supported: "yes", q: "", sort: "recent" },
      NOW
    )
    expect(giveSupported.map((c) => c.slug)).toEqual(["bep-am-vung-cao"])

    // sort=closing_soon: soonest live campaign first, then later live, then non-live by followed_at desc
    const byClosing = filterAndSortFollowedCampaigns(
      ALL_CAMPAIGNS,
      { status: "all", type: "all", supported: "all", q: "", sort: "closing_soon" },
      NOW
    )
    expect(byClosing.map((c) => c.slug)).toEqual([
      "ao-am-mua-dong",
      "bep-am-vung-cao",
      "den-hoc-thong-minh",
      "tam-dung-test",
      "thu-vien-vung-cao",
    ])

    // sort=progress_desc: public campaigns ordered 108% -> 80% -> 45%, non-public strictly last
    const byProgress = filterAndSortFollowedCampaigns(
      ALL_CAMPAIGNS,
      { status: "all", type: "all", supported: "all", q: "", sort: "progress_desc" },
      NOW
    )
    expect(byProgress.map((c) => c.slug)).toEqual([
      "thu-vien-vung-cao",
      "ao-am-mua-dong",
      "bep-am-vung-cao",
      "den-hoc-thong-minh",
      "tam-dung-test",
    ])

    // sort=raised_desc: public campaigns 65M -> 45M -> 40M; prelaunch 999M must NOT sort first!
    const byRaised = filterAndSortFollowedCampaigns(
      ALL_CAMPAIGNS,
      { status: "all", type: "all", supported: "all", q: "", sort: "raised_desc" },
      NOW
    )
    expect(byRaised.map((c) => c.slug)).toEqual([
      "thu-vien-vung-cao",
      "bep-am-vung-cao",
      "ao-am-mua-dong",
      "den-hoc-thong-minh",
      "tam-dung-test",
    ])
  })
})

describe("Safe CSV serializer & formula neutralization", () => {
  it("neutralizes =, +, -, @, tab, CR, LF including leading whitespace, control, and format chars", () => {
    expect(neutralizeFollowingCsvCell("=cmd|'/C calc'!A0")).toBe("'=cmd|'/C calc'!A0")
    expect(neutralizeFollowingCsvCell("+1+1")).toBe("'+1+1")
    expect(neutralizeFollowingCsvCell("-2+3")).toBe("'-2+3")
    expect(neutralizeFollowingCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)")
    expect(neutralizeFollowingCsvCell("\t=1")).toBe("'\t=1")
    expect(neutralizeFollowingCsvCell("\r=1")).toBe("'\r=1")
    expect(neutralizeFollowingCsvCell("\n=1")).toBe("'\n=1")
    expect(neutralizeFollowingCsvCell('  \u200B\u0085=HYPERLINK("http://evil")')).toBe(
      '\'  \u200B\u0085=HYPERLINK("http://evil")'
    )
    expect(neutralizeFollowingCsvCell("Bếp ấm vùng cao")).toBe("Bếp ấm vùng cao")
  })

  it("emits UTF-8 BOM, CRLF RFC-4180 CSV with safe public fields only and hides non-public totals", () => {
    const evilCampaign: FollowedCampaign = {
      ...C_LIVE_SUPPORTED,
      title: '=HYPERLINK("http://evil.test"), "Bếp ấm"',
    }
    const evilOrg: FollowedOrganizer = {
      ...ORG_VALID,
      display_name: "\n+Quỹ Bản Mây",
    }

    const csv = buildFollowingWatchlistCsv([evilCampaign, C_PRELAUNCH, C_SUSPENDED], [evilOrg, ORG_RESERVED], NOW)

    expect(csv.startsWith("\uFEFF")).toBe(true)
    const body = csv.slice(1)
    expect(body.includes("\r\n")).toBe(true)

    const lines = body.split("\r\n")
    expect(lines[0]).toBe(FOLLOWING_CSV_HEADERS.join(","))
    // Note: evilOrg has an embedded newline inside a quoted field, so check content carefully
    expect(body).toContain(`"'=HYPERLINK(""http://evil.test""), ""Bếp ấm"""`)
    expect(body).toContain(`"'\n+Quỹ Bản Mây"`)
    expect(body).toContain("Chiến dịch")
    expect(body).toContain("Người tổ chức")
    expect(body).toContain("quy-ban-may")

    // Prelaunch campaign hides raised & progress, shows goal
    expect(body).toContain("den-hoc-thong-minh,Dự án sáng tạo,Sắp ra mắt,Chưa ủng hộ,,80000000,,")
    expect(body).not.toContain("999999999")

    // Suspended campaign hides raised, goal, progress, and ends_at
    expect(body).toContain("tam-dung-test,Từ thiện,Tạm dừng,Chưa ủng hộ,,,,,")
    expect(body).not.toContain("12345678")

    // Never exports reserved organizer handles, campaign UUIDs, or cover storage paths
    expect(body).not.toContain("Admin Fake")
    expect(body).not.toContain(",admin,")
    expect(body).not.toContain(C_LIVE_SUPPORTED.campaign_id)
    expect(body).not.toContain("cover.webp")
  })
})

describe("Caller-authenticated data loaders (dbAs)", () => {
  it("skips secondary updates and impact-report queries when following nothing", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [] }), calls) as unknown as Db

    const data = await loadFollowingWorkbenchData(db, { now: NOW })
    expect(data.campaigns).toEqual([])
    expect(data.visibleOrganizers).toEqual([])
    expect(data.summary.totalCampaigns).toBe(0)
    expect(data.summary.totalOrganizers).toBe(0)
    expect(calls.map((c) => c.target)).toEqual(["rpc:list_my_followed_campaigns", "rpc:list_my_followed_organizers"])
    expect(op(calls[0], "args")).toEqual([{ p_limit: 100, p_offset: 0 }])
  })

  it("includes matching organizers on keyword-only export and omits organizers on campaign-only filter export", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return { data: [C_LIVE_SUPPORTED, C_CLOSING_SOON] }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return { data: [ORG_VALID, ORG_RESERVED] }
      }
      return undefined
    }, calls) as unknown as Db

    const byQuery = await loadFollowingExportData(
      db,
      { status: "all", type: "all", supported: "all", q: "ban may", sort: "recent" },
      { now: NOW }
    )
    expect(byQuery.campaigns.map((c) => c.slug)).toEqual(["bep-am-vung-cao"])
    expect(byQuery.organizers.map((o) => o.handle)).toEqual(["quy-ban-may"])

    const byStatus = await loadFollowingExportData(
      db,
      { status: "closing_soon", type: "all", supported: "all", q: "", sort: "recent" },
      { now: NOW }
    )
    expect(byStatus.campaigns.map((c) => c.slug)).toEqual(["ao-am-mua-dong"])
    expect(byStatus.organizers).toEqual([])
  })
})
