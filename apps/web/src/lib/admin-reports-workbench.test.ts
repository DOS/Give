import { describe, expect, it } from "vitest"

import type { Db } from "@/lib/campaigns"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  ADMIN_REPORTS_CSV_HEADERS,
  ADMIN_REPORTS_SEARCH_MAX,
  adminReportsExportFilename,
  adminReportsExportHref,
  adminReportsHref,
  buildAdminReportsCsv,
  buildAdminReportsWorkbench,
  classifyReportSlaBucket,
  computeWaitHours,
  countActiveAdminReportsFilters,
  DEFAULT_ADMIN_REPORTS_FILTERS,
  fetchAdminReportsWorkbench,
  filterAndSortUnresolvedReports,
  filterResolvedReports,
  formatReportAge,
  hasActiveAdminReportsFilters,
  isReportsModerationStaffStrict,
  neutralizeReportCsvCell,
  paginateAdminReports,
  parseAdminReportsFilters,
  type CampaignReport,
  type ReportedCampaign,
} from "./admin-reports-workbench"

const NOW = new Date("2026-12-10T12:00:00.000Z")
const ORG_1 = "11111111-1111-4111-8111-111111111111"
const CAMP_OPEN_LIVE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const CAMP_AWAIT_BACK = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const CAMP_OPEN_CLOSED = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const CAMP_RESOLVED = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

function makeCampaign(id: string, overrides: Partial<ReportedCampaign> = {}): ReportedCampaign {
  return {
    id,
    slug: `chien-dich-${id.slice(0, 4)}`,
    type: "give",
    status: "live",
    title: `Chiến dịch ${id.slice(0, 4)}`,
    organizer_id: ORG_1,
    review_note: null,
    payments_stopped_at: null,
    payments_stopped_note: null,
    organizer: {
      user_id: ORG_1,
      kind: "organization",
      legal_name: "Quỹ Ánh Sáng Việt Nam",
      display_name: "Quỹ Ánh Sáng",
      verification_status: "verified",
    },
    ...overrides,
  }
}

function makeReport(id: string, campaignId: string, overrides: Partial<CampaignReport> = {}): CampaignReport {
  return {
    id,
    campaign_id: campaignId,
    reason_code: "fraud_or_impersonation",
    details: "Nghi vấn giả mạo thông tin đơn vị thụ hưởng.",
    status: "open",
    action_taken: null,
    resolution_note: null,
    handled_at: null,
    created_at: "2026-12-09T12:00:00.000Z",
    updated_at: "2026-12-09T12:00:00.000Z",
    ...overrides,
  }
}

describe("isReportsModerationStaffStrict", () => {
  it("checks is_admin with MODERATION_ROLES and never swallows PostgREST/JWT/DB errors", async () => {
    const calls: Call[] = []
    const okDb = fakeDb((call) => (call.target === "rpc:is_admin" ? { data: true } : undefined), calls) as unknown as Db
    expect(await isReportsModerationStaffStrict(okDb)).toBe(true)
    expect(op(calls[0], "args")).toEqual([{ p_roles: [...MODERATION_ROLES] }])

    const deniedDb = fakeDb((call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)) as unknown as Db
    expect(await isReportsModerationStaffStrict(deniedDb)).toBe(false)

    const jwt301Db = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } })) as unknown as Db
    await expect(isReportsModerationStaffStrict(jwt301Db)).rejects.toMatchObject({ code: "PGRST301" })

    const jwt303Db = fakeDb(() => ({ error: { code: "PGRST303", message: "JWT expired" } })) as unknown as Db
    await expect(isReportsModerationStaffStrict(jwt303Db)).rejects.toMatchObject({ code: "PGRST303" })

    const dbErrDb = fakeDb(() => ({ error: { code: "57014", message: "statement timeout" } })) as unknown as Db
    await expect(isReportsModerationStaffStrict(dbErrDb)).rejects.toMatchObject({ code: "57014" })
  })
})

describe("SLA aging & formatting helpers", () => {
  it("computes clamped wait hours, SLA buckets, and Vietnamese age formatting", () => {
    expect(computeWaitHours("2026-12-08T12:00:00.000Z", NOW)).toBe(48)
    expect(computeWaitHours("2026-12-10T11:40:00.000Z", NOW)).toBe(0)
    expect(computeWaitHours("2026-12-11T12:00:00.000Z", NOW)).toBe(0)
    expect(computeWaitHours("invalid", NOW)).toBeNull()
    expect(computeWaitHours(null, NOW)).toBeNull()

    expect(classifyReportSlaBucket(null)).toBe("fresh")
    expect(classifyReportSlaBucket(23)).toBe("fresh")
    expect(classifyReportSlaBucket(24)).toBe("warning")
    expect(classifyReportSlaBucket(47)).toBe("warning")
    expect(classifyReportSlaBucket(48)).toBe("urgent")

    expect(formatReportAge(null)).toBe("—")
    expect(formatReportAge(0)).toBe("< 1 giờ")
    expect(formatReportAge(5)).toBe("5 giờ")
    expect(formatReportAge(24)).toBe("1 ngày")
    expect(formatReportAge(30)).toBe("1 ngày 6 giờ")
    expect(formatReportAge(24 * 7 + 5)).toBe("7 ngày")
  })
})

describe("buildAdminReportsWorkbench, KPIs, filtering, sorting & pagination", () => {
  const queue = {
    unresolved: [
      {
        campaign_id: CAMP_OPEN_LIVE,
        campaign: makeCampaign(CAMP_OPEN_LIVE, {
          title: "Trường học Đắk Lắk",
          slug: "truong-hoc-dak-lak",
          status: "live",
          organizer: {
            user_id: ORG_1,
            kind: "organization",
            legal_name: "Quỹ Giáo Dục Tây Nguyên",
            display_name: "Giáo Dục Tây Nguyên",
            verification_status: "verified",
          },
        }),
        reports: [
          makeReport("r-1", CAMP_OPEN_LIVE, {
            reason_code: "fraud_or_impersonation",
            details: "Tài khoản ngân hàng không trùng khớp.",
            status: "open",
            created_at: "2026-12-08T06:00:00.000Z", // 54h ago (urgent)
          }),
          makeReport("r-2", CAMP_OPEN_LIVE, {
            reason_code: "misuse_of_funds",
            details: "Chưa công khai hóa đơn đợt 1.",
            status: "awaiting_organizer",
            action_taken: "asked_organizer",
            resolution_note: "Đề nghị bổ sung sao kê.",
            handled_at: "2026-12-09T10:00:00.000Z",
            created_at: "2026-12-09T00:00:00.000Z",
          }),
        ],
        open_count: 1,
        awaiting_count: 1,
      },
      {
        campaign_id: CAMP_OPEN_CLOSED,
        campaign: makeCampaign(CAMP_OPEN_CLOSED, {
          title: "Cầu dân sinh Miền Tây",
          slug: "cau-dan-sinh-mien-tay",
          type: "give",
          status: "closed",
        }),
        reports: [
          makeReport("r-3", CAMP_OPEN_CLOSED, {
            reason_code: "false_or_misleading",
            details: "Ảnh công trình lấy từ năm trước.",
            status: "open",
            created_at: "2026-12-09T12:00:00.000Z", // 24h ago (warning)
          }),
        ],
        open_count: 1,
        awaiting_count: 0,
      },
      {
        campaign_id: CAMP_AWAIT_BACK,
        campaign: makeCampaign(CAMP_AWAIT_BACK, {
          title: "Đèn gốm thủ công Bát Tràng",
          slug: "den-gom-bat-trang",
          type: "back",
          status: "succeeded",
        }),
        reports: [
          makeReport("r-4", CAMP_AWAIT_BACK, {
            reason_code: "personal_data_or_copyright",
            details: "Sử dụng mẫu thiết kế chưa xin phép.",
            status: "awaiting_organizer",
            action_taken: "asked_organizer",
            resolution_note: "Đã gửi yêu cầu giải trình bản quyền.",
            handled_at: "2026-12-10T01:00:00.000Z",
            created_at: "2026-12-10T06:00:00.000Z", // 6h ago (fresh)
          }),
        ],
        open_count: 0,
        awaiting_count: 1,
      },
    ],
    totalUnresolvedCampaigns: 3,
    page: 1,
    totalPages: 1,
    resolved: [
      {
        campaign_id: CAMP_RESOLVED,
        campaign: makeCampaign(CAMP_RESOLVED, {
          title: "Thư viện vùng cao",
          slug: "thu-vien-vung-cao",
        }),
        reports: [
          makeReport("r-done-1", CAMP_RESOLVED, {
            reason_code: "other",
            details: "Kiểm tra giúp thông tin liên hệ.",
            status: "dismissed",
            action_taken: "dismissed",
            resolution_note: "Người tổ chức đã xác nhận đầy đủ.",
            handled_at: "2026-12-10T08:00:00.000Z",
            created_at: "2026-12-09T08:00:00.000Z",
          }),
        ],
        latest: makeReport("r-done-1", CAMP_RESOLVED, {
          reason_code: "other",
          details: "Kiểm tra giúp thông tin liên hệ.",
          status: "dismissed",
          action_taken: "dismissed",
          resolution_note: "Người tổ chức đã xác nhận đầy đủ.",
          handled_at: "2026-12-10T08:00:00.000Z",
          created_at: "2026-12-09T08:00:00.000Z",
        }),
      },
    ],
  }

  it("computes accurate KPI summary metrics and truncation flags", () => {
    const workbench = buildAdminReportsWorkbench(queue, { now: NOW })
    expect(workbench.isTruncated).toBe(false)
    expect(workbench.summary).toEqual({
      unresolvedCampaignsCount: 3,
      loadedUnresolvedCampaignsCount: 3,
      openCampaignsCount: 2,
      awaitingOnlyCampaignsCount: 1,
      totalUnresolvedReportsCount: 4,
      totalOpenReportsCount: 2,
      totalAwaitingReportsCount: 2,
      enforcementEligibleCount: 2, // CAMP_OPEN_LIVE (live -> canSuspend) + CAMP_AWAIT_BACK (succeeded back -> canStopPayments)
      urgentSlaCount: 1, // CAMP_OPEN_LIVE (54h >= 48h)
      oldestOpenReportAt: "2026-12-08T06:00:00.000Z",
      oldestOpenReportAgeHours: 54,
      oldestOpenReportAgeDays: 2,
      recentlyResolvedCampaignsCount: 1,
      recentlyResolvedReportsCount: 1,
      isResolvedAtLimit: false,
    })

    const truncated = buildAdminReportsWorkbench({ ...queue, totalUnresolvedCampaigns: 250 }, { limit: 200, now: NOW })
    expect(truncated.isTruncated).toBe(true)
    expect(truncated.summary.unresolvedCampaignsCount).toBe(250)
  })

  it("filters by triage, reason, and diacritic-insensitive search, and sorts deterministically", () => {
    const workbench = buildAdminReportsWorkbench(queue, { now: NOW })

    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, { ...DEFAULT_ADMIN_REPORTS_FILTERS, triage: "open" }).map(
        (i) => i.campaign_id
      )
    ).toEqual([CAMP_OPEN_LIVE, CAMP_OPEN_CLOSED])

    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, {
        ...DEFAULT_ADMIN_REPORTS_FILTERS,
        triage: "awaiting",
      }).map((i) => i.campaign_id)
    ).toEqual([CAMP_AWAIT_BACK])

    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, {
        ...DEFAULT_ADMIN_REPORTS_FILTERS,
        triage: "enforcement",
      }).map((i) => i.campaign_id)
    ).toEqual([CAMP_OPEN_LIVE, CAMP_AWAIT_BACK])

    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, {
        ...DEFAULT_ADMIN_REPORTS_FILTERS,
        reason: "misuse_of_funds",
      }).map((i) => i.campaign_id)
    ).toEqual([CAMP_OPEN_LIVE])

    // Diacritic-insensitive search across title (Đắk Lắk -> dak lak), organizer, reason label, and report details
    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, { ...DEFAULT_ADMIN_REPORTS_FILTERS, q: "dak lak" }).map(
        (i) => i.campaign_id
      )
    ).toEqual([CAMP_OPEN_LIVE])
    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, { ...DEFAULT_ADMIN_REPORTS_FILTERS, q: "tay nguyen" }).map(
        (i) => i.campaign_id
      )
    ).toEqual([CAMP_OPEN_LIVE])
    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, { ...DEFAULT_ADMIN_REPORTS_FILTERS, q: "ban quyen" }).map(
        (i) => i.campaign_id
      )
    ).toEqual([CAMP_AWAIT_BACK])
    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, { ...DEFAULT_ADMIN_REPORTS_FILTERS, q: "sai su that" }).map(
        (i) => i.campaign_id
      )
    ).toEqual([CAMP_OPEN_CLOSED])

    // Sorting: reports_desc and newest
    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, {
        ...DEFAULT_ADMIN_REPORTS_FILTERS,
        sort: "reports_desc",
      }).map((i) => i.campaign_id)
    ).toEqual([CAMP_OPEN_LIVE, CAMP_OPEN_CLOSED, CAMP_AWAIT_BACK])

    expect(
      filterAndSortUnresolvedReports(workbench.unresolved, { ...DEFAULT_ADMIN_REPORTS_FILTERS, sort: "newest" }).map(
        (i) => i.campaign_id
      )
    ).toEqual([CAMP_AWAIT_BACK, CAMP_OPEN_CLOSED, CAMP_OPEN_LIVE])

    // Resolved filter by reason and search
    expect(filterResolvedReports(workbench.resolved, { reason: "all", q: "thu vien" })).toHaveLength(1)
    expect(filterResolvedReports(workbench.resolved, { reason: "fraud_or_impersonation", q: "" })).toHaveLength(0)

    // Pagination slicing and out-of-range detection
    const page1 = paginateAdminReports(workbench.unresolved, 1, 2)
    expect(page1.rows).toHaveLength(2)
    expect(page1.totalPages).toBe(2)
    expect(page1.isOutOfRange).toBe(false)

    const outOfRange = paginateAdminReports(workbench.unresolved, 5, 2)
    expect(outOfRange.page).toBe(2)
    expect(outOfRange.rows).toHaveLength(1)
    expect(outOfRange.isOutOfRange).toBe(true)
  })
})

describe("URL filter parsing, href builders & export filename", () => {
  it("validates allowlists, clamps query length, composes page cleanly, and generates ASCII export filenames", () => {
    const parsed = parseAdminReportsFilters({
      triage: "enforcement",
      reason: "fraud_or_impersonation",
      q: "  " + "a".repeat(ADMIN_REPORTS_SEARCH_MAX + 20),
      sort: "reports_desc",
      page: "3",
    })
    expect(parsed.triage).toBe("enforcement")
    expect(parsed.reason).toBe("fraud_or_impersonation")
    expect(parsed.q).toHaveLength(ADMIN_REPORTS_SEARCH_MAX)
    expect(parsed.sort).toBe("reports_desc")
    expect(parsed.page).toBe(3)
    expect(hasActiveAdminReportsFilters(parsed)).toBe(true)
    expect(countActiveAdminReportsFilters(parsed)).toBe(4)

    const invalid = parseAdminReportsFilters({
      triage: "hacked",
      reason: "drop_table",
      q: "   ",
      sort: "evil",
      page: "-2",
    })
    expect(invalid).toEqual(DEFAULT_ADMIN_REPORTS_FILTERS)
    expect(hasActiveAdminReportsFilters(invalid)).toBe(false)
    expect(countActiveAdminReportsFilters(invalid)).toBe(0)

    expect(adminReportsHref()).toBe("/admin/reports")
    expect(adminReportsHref({ page: 1 })).toBe("/admin/reports")
    expect(adminReportsHref({ page: 2 })).toBe("/admin/reports?page=2")
    expect(adminReportsHref({ triage: "open", reason: "other", q: "đèn", sort: "newest", page: 2 })).toBe(
      "/admin/reports?triage=open&reason=other&q=%C4%91%C3%A8n&sort=newest&page=2"
    )
    expect(adminReportsExportHref({ triage: "open", reason: "other", q: "đèn", sort: "newest", page: 2 })).toBe(
      "/admin/reports/export?triage=open&reason=other&q=%C4%91%C3%A8n&sort=newest"
    )
    expect(adminReportsExportFilename()).toBe("give-bao-cao-chien-dich.csv")
    expect(
      adminReportsExportFilename({ triage: "enforcement", reason: "misuse_of_funds", sort: "reports_desc", q: "abc" })
    ).toBe("give-bao-cao-chien-dich-enforcement-misuse-of-funds-reports-desc-filtered.csv")
  })
})

describe("CSV serializer security & reporter anonymity", () => {
  it("neutralizes all spreadsheet formula triggers including leading whitespace, control, and format chars", () => {
    expect(neutralizeReportCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0")
    expect(neutralizeReportCsvCell("+1+2")).toBe("'+1+2")
    expect(neutralizeReportCsvCell("-10")).toBe("'-10")
    expect(neutralizeReportCsvCell("@SUM(1,2)")).toBe("'@SUM(1,2)")
    expect(neutralizeReportCsvCell("\t=1")).toBe("'\t=1")
    expect(neutralizeReportCsvCell("\r=1")).toBe("'\r=1")
    expect(neutralizeReportCsvCell("\n=1")).toBe("'\n=1")
    expect(neutralizeReportCsvCell("   \u200B\u0085=HYPERLINK()")).toBe("'   \u200B\u0085=HYPERLINK()")
    expect(neutralizeReportCsvCell("Chiến dịch hợp lệ")).toBe("Chiến dịch hợp lệ")
    expect(neutralizeReportCsvCell(42)).toBe(42)
  })

  it("emits UTF-8 BOM, RFC-4180 CRLF, governance columns only, and NEVER leaks reporter identities", () => {
    const poisonedReport = {
      ...makeReport("r-poison", CAMP_OPEN_LIVE, {
        details: "Báo cáo thử nghiệm",
        resolution_note: '\n=IMPORTXML("https://evil.test")',
        action_taken: "asked_organizer",
        handled_at: "2026-12-09T12:00:00.000Z",
      }),
      // Even if unexpected reporter fields somehow appeared in memory, serializer must ignore them
      reporter_id: "99999999-9999-4999-8999-999999999999",
      reporter_email: "secret-whistleblower@example.com",
      reporter_name: "Nguyen Van Whistleblower",
      handled_by: "88888888-8888-4888-8888-888888888888",
    } as CampaignReport

    const workbench = buildAdminReportsWorkbench(
      {
        unresolved: [
          {
            campaign_id: CAMP_OPEN_LIVE,
            campaign: makeCampaign(CAMP_OPEN_LIVE, {
              title: '=SUM(1,2) Chiến dịch, "nhạy cảm"',
              organizer: {
                user_id: ORG_1,
                kind: "organization",
                legal_name: "@Quỹ Hợp Pháp",
                display_name: "+Ánh Sáng",
                verification_status: "verified",
              },
            }),
            reports: [poisonedReport],
            open_count: 1,
            awaiting_count: 0,
          },
        ],
        totalUnresolvedCampaigns: 1,
        page: 1,
        totalPages: 1,
        resolved: [
          {
            campaign_id: CAMP_RESOLVED,
            campaign: makeCampaign(CAMP_RESOLVED, { title: "Đã chốt" }),
            reports: [
              makeReport("r-res", CAMP_RESOLVED, {
                status: "actioned",
                action_taken: "suspended",
                resolution_note: "Đã tạm dừng theo quy định.",
                handled_at: "2026-12-10T10:00:00.000Z",
              }),
            ],
            latest: makeReport("r-res", CAMP_RESOLVED, {
              status: "actioned",
              action_taken: "suspended",
              resolution_note: "Đã tạm dừng theo quy định.",
              handled_at: "2026-12-10T10:00:00.000Z",
            }),
          },
        ],
      },
      { now: NOW }
    )

    const csv = buildAdminReportsCsv({ unresolved: workbench.unresolved, resolved: workbench.resolved })
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain("\r\n")

    const body = csv.slice(1)
    const headerLine = body.split("\r\n")[0]
    expect(headerLine).toBe(ADMIN_REPORTS_CSV_HEADERS.join(","))
    expect(body).toContain('"\'=SUM(1,2) Chiến dịch, ""nhạy cảm"""')
    expect(body).toContain("'+Ánh Sáng")
    expect(body).toContain("'@Quỹ Hợp Pháp")
    expect(body).toContain('"\'\n=IMPORTXML(""https://evil.test"")"')
    expect(body).toContain("unresolved,")
    expect(body).toContain("resolved,")
    expect(body).toContain("Tạm dừng chiến dịch")

    // Strict reporter anonymity assertions
    expect(body).not.toContain("reporter_id")
    expect(body).not.toContain("reporter_email")
    expect(body).not.toContain("handled_by")
    expect(body).not.toContain("99999999-9999-4999-8999-999999999999")
    expect(body).not.toContain("secret-whistleblower@example.com")
    expect(body).not.toContain("Nguyen Van Whistleblower")
    expect(body).not.toContain("88888888-8888-4888-8888-888888888888")
  })
})

describe("fetchAdminReportsWorkbench", () => {
  it("loads queue via listCampaignReportQueue under caller db and builds summary", async () => {
    const db = fakeDb((call) => {
      if (call.target === "campaign_reports") return { data: [] }
      return { data: [] }
    }) as unknown as Db
    const workbench = await fetchAdminReportsWorkbench(db, { now: NOW })
    expect(workbench.unresolved).toEqual([])
    expect(workbench.resolved).toEqual([])
    expect(workbench.summary.unresolvedCampaignsCount).toBe(0)
    expect(workbench.isTruncated).toBe(false)
  })
})
