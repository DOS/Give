import { describe, expect, it, vi } from "vitest"

import {
  ADMIN_COMPLIANCE_CSV_HEADERS,
  ADMIN_COMPLIANCE_MANAGED_COLUMNS,
  ADMIN_COMPLIANCE_PUBLIC_COLUMNS,
  adminComplianceExportFilename,
  adminComplianceExportHref,
  adminComplianceHref,
  applyAdminComplianceFilters,
  buildAdminComplianceCsv,
  computeAdminComplianceRadar,
  fetchAdminComplianceRadar,
  hasActiveAdminComplianceFilters,
  isFinanceStaffStrict,
  isModerationStaffStrict,
  paginateComplianceItems,
  parseAdminComplianceFilters,
  type ManagedCampaignComplianceRow,
  type PublicCampaignComplianceRow,
} from "@/lib/admin-compliance"
import type { Db, PublicOrganizer } from "@/lib/campaigns"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call } from "@/test/fake-db"

const NOW = new Date("2026-12-09T08:00:00.000Z")

function makePublicRow(overrides: Partial<PublicCampaignComplianceRow> & { id: string }): PublicCampaignComplianceRow {
  return {
    type: "give",
    status: "live",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 60_000_000,
    other_in_amount: 5_000_000,
    disbursed_amount: 20_000_000,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    refunded_amount: 0,
    refund_owed_amount: 0,
    supporters_count: 42,
    backers_count: 0,
    ...overrides,
  }
}

function makeManagedRow(
  overrides: Partial<ManagedCampaignComplianceRow> & { id: string }
): ManagedCampaignComplianceRow {
  return {
    slug: `campaign-${overrides.id}`,
    title: `Chiến dịch ${overrides.id}`,
    type: "give",
    status: "live",
    ends_at: "2026-12-31T16:59:59.000Z",
    outcome_at: null,
    payments_stopped_at: null,
    created_at: "2026-10-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("admin-compliance filters & URL helpers (DOS/Give#445)", () => {
  it("allowlists risk, type, status, sort, and positive bounded page while rejecting prototype-pollution keys", () => {
    expect(
      parseAdminComplianceFilters({
        risk: "__proto__",
        type: "constructor",
        status: "draft", // non-public status rejected
        sort: "toString",
        page: "-5",
      })
    ).toEqual({
      risk: "all",
      type: "all",
      status: "all",
      sort: "risk",
      page: 1,
    })

    expect(
      parseAdminComplianceFilters({
        risk: "unexplained_out",
        type: "back",
        status: "settling",
        sort: "refund_owed",
        page: "9999",
      })
    ).toEqual({
      risk: "unexplained_out",
      type: "back",
      status: "settling",
      sort: "refund_owed",
      page: 500,
    })

    expect(parseAdminComplianceFilters({ page: "1.5" }).page).toBe(1)
    expect(parseAdminComplianceFilters({ page: "0" }).page).toBe(1)
    expect(parseAdminComplianceFilters({ page: ["3", "9"] }).page).toBe(3)
  })

  it("builds clean page hrefs, export hrefs (omitting page), and ASCII export filenames", () => {
    expect(adminComplianceHref()).toBe("/admin/compliance")
    expect(adminComplianceHref({ risk: "all", type: "all", status: "all", sort: "risk", page: 1 })).toBe(
      "/admin/compliance"
    )
    expect(
      adminComplianceHref({
        risk: "unexplained_out",
        type: "give",
        status: "live",
        sort: "unexplained",
        page: 2,
      })
    ).toBe("/admin/compliance?risk=unexplained_out&type=give&status=live&sort=unexplained&page=2")

    expect(adminComplianceExportHref({ risk: "refund_owed", type: "back", sort: "refund_owed" })).toBe(
      "/admin/compliance/export?risk=refund_owed&type=back&sort=refund_owed"
    )
    expect(adminComplianceExportHref()).toBe("/admin/compliance/export")

    expect(adminComplianceExportFilename()).toBe("give-giam-sat-nd93.csv")
    expect(adminComplianceExportFilename({ risk: "stale_statement", type: "give", status: "live" })).toBe(
      "give-giam-sat-nd93-stale-statement-give-live.csv"
    )

    expect(hasActiveAdminComplianceFilters({ risk: "all", type: "all", status: "all" })).toBe(false)
    expect(hasActiveAdminComplianceFilters({ risk: "at_risk", type: "all", status: "all" })).toBe(true)
    expect(hasActiveAdminComplianceFilters({ risk: "all", type: "back", status: "all" })).toBe(true)
    expect(hasActiveAdminComplianceFilters({ risk: "all", type: "all", status: "closed" })).toBe(true)
  })
})

describe("computeAdminComplianceRadar (Decree 93 risk logic & VND-only math)", () => {
  it("flags all 5 Decree 93 risk categories accurately, avoids historical stale false positives, and keeps VND-only sums honest", () => {
    const publicRows: PublicCampaignComplianceRow[] = [
      // c1: high risk (unexplained out + stale >30d on live)
      makePublicRow({
        id: "c1",
        status: "live",
        paid_amount: "80000000",
        other_in_amount: "10000000", // verified inflow = 70M
        disbursed_amount: "40000000",
        unexplained_out_amount: "15000000",
        unexplained_out_count: 2,
      }),
      // c2: high risk (back campaign with refund owed + payments stopped + never imported statement)
      makePublicRow({
        id: "c2",
        type: "back",
        status: "succeeded",
        paid_amount: 50_000_000,
        other_in_amount: 0,
        disbursed_amount: 0,
        refunded_amount: 5_000_000,
        refund_owed_amount: 12_000_000,
        backers_count: 18,
      }),
      // c3: medium risk (closed campaign missing published impact report, fresh statement 5d ago)
      makePublicRow({
        id: "c3",
        status: "closed",
        paid_amount: 30_000_000,
        other_in_amount: 0,
        disbursed_amount: 30_000_000,
        unexplained_out_amount: 0,
        unexplained_out_count: 0,
      }),
      // c4: cleanly completed historical campaign (closed, statement 90d old, 0 unexplained, 0 refund owed, HAS impact report) -> clean!
      makePublicRow({
        id: "c4",
        status: "closed",
        paid_amount: 25_000_000,
        other_in_amount: 0,
        disbursed_amount: 25_000_000,
      }),
      // c5: non-VND campaign with unexplained out -> excluded from VND sums, still flagged!
      makePublicRow({
        id: "c5",
        asset: "USDT",
        status: "live",
        paid_amount: 5_000,
        other_in_amount: 0,
        disbursed_amount: 1_000,
        unexplained_out_amount: 500,
        unexplained_out_count: 1,
      }),
      // Duplicate of c1 (must be deduped) + non-public status (must be ignored)
      makePublicRow({ id: "c1", status: "live", paid_amount: 999_000_000 }),
      makePublicRow({ id: "c-draft", status: "draft", paid_amount: 10_000_000 }),
    ]

    const managedById = new Map<string, ManagedCampaignComplianceRow>([
      ["c1", makeManagedRow({ id: "c1", slug: "ho-tro-lu-lut", title: "Hỗ trợ lũ lụt" })],
      [
        "c2",
        makeManagedRow({
          id: "c2",
          slug: "du-an-sach",
          title: "Dự án sách",
          type: "back",
          status: "succeeded",
          payments_stopped_at: "2026-12-01T10:00:00.000Z",
          outcome_at: "2026-11-20T00:00:00.000Z",
        }),
      ],
      ["c3", makeManagedRow({ id: "c3", slug: "bua-com-cho-em", title: "Bữa cơm cho em", status: "closed" })],
      ["c4", makeManagedRow({ id: "c4", slug: "lop-hoc-vung-cao", title: "Lớp học vùng cao", status: "closed" })],
      ["c5", makeManagedRow({ id: "c5", slug: "crypto-relief", title: "Cứu trợ quốc tế" })],
      ["c-draft", makeManagedRow({ id: "c-draft", slug: "draft-one", status: "draft" })],
    ])

    const freshnessById = new Map<string, string>([
      ["c1", "2026-10-20T00:00:00.000Z"], // 50 days ago (> 30d -> stale on live)
      // c2 missing -> never
      ["c3", "2026-12-04T08:00:00.000Z"], // 5 days ago -> fresh
      ["c4", "2026-09-10T08:00:00.000Z"], // 90 days ago on clean closed campaign -> NOT flagged
      ["c5", "2026-12-08T08:00:00.000Z"], // 1 day ago -> fresh
    ])

    const publishedImpactReportIds = new Set<string>(["c4"])

    const organizersById = new Map<string, PublicOrganizer>([
      [
        "c1",
        {
          display_name: "Quỹ Ánh Sáng",
          kind: "organization",
          verification_status: "verified",
          handle: "quy-anh-sang",
        },
      ],
      [
        "c2",
        {
          display_name: "Nhóm Sách",
          kind: "individual",
          verification_status: "verified",
          handle: "admin", // reserved handle -> must be nulled out
        },
      ],
    ])

    const radar = computeAdminComplianceRadar({
      publicRows,
      managedById,
      freshnessById,
      publishedImpactReportIds,
      organizersById,
      now: NOW,
    })

    expect(radar.summary).toEqual({
      scannedCampaignCount: 5,
      atRiskCampaignCount: 4,
      highRiskCampaignCount: 3, // c1, c2, c5
      mediumRiskCampaignCount: 1, // c3
      cleanCampaignCount: 1, // c4
      unexplainedCampaignCount: 2, // c1, c5
      refundOwedCampaignCount: 1, // c2
      paymentsStoppedCampaignCount: 1, // c2
      staleStatementCampaignCount: 2, // c1 (stale), c2 (never)
      neverImportedStatementCampaignCount: 1, // c2
      missingImpactReportCampaignCount: 2, // c2 (succeeded), c3 (closed)
      totalVerifiedInflowVnd: 175_000_000, // 70M + 50M + 30M + 25M (c5 USDT excluded)
      totalDisbursedVnd: 95_000_000, // 40M + 0 + 30M + 25M (c5 excluded)
      totalUnexplainedOutVnd: 15_000_000, // c1 only (c5 excluded)
      totalUnexplainedOutCount: 3, // c1 (2) + c5 USDT (1), currency-agnostic to match unexplainedCampaignCount
      totalRefundOwedVnd: 12_000_000, // c2
      totalExposureVnd: 27_000_000, // 15M + 12M
      excludedNonVndCampaignCount: 1, // c5
    })

    const byId = new Map(radar.items.map((item) => [item.id, item]))

    // c2 has highest risk score: refund_owed (35) + payments_stopped (30) + stale_statement (15) + missing_impact_report (15) = 95
    expect(radar.items[0]?.id).toBe("c2")
    expect(byId.get("c2")?.risks).toEqual([
      "refund_owed",
      "payments_stopped",
      "stale_statement",
      "missing_impact_report",
    ])
    expect(byId.get("c2")?.organizerHandle).toBeNull() // reserved "admin" stripped

    // c1: unexplained_out (40) + stale_statement (15) = 55
    expect(byId.get("c1")?.risks).toEqual(["unexplained_out", "stale_statement"])
    expect(byId.get("c1")?.verifiedInflowVnd).toBe(70_000_000)
    expect(byId.get("c1")?.disbursementsExplainedPercent).toBe(62) // floor(25/40 * 100)
    expect(byId.get("c1")?.organizerHandle).toBe("quy-anh-sang")
    expect(byId.get("c1")?.unexplainedStatementPath).toBe("/chien-dich/ho-tro-lu-lut/sao-ke?filter=unexplained")
    expect(byId.get("c1")?.refundAdminPath).toBe("/admin/refunds/c1")

    // c3: missing_impact_report only
    expect(byId.get("c3")?.risks).toEqual(["missing_impact_report"])
    expect(byId.get("c3")?.riskLevel).toBe("medium")

    // c4: clean historical campaign
    expect(byId.get("c4")?.risks).toEqual([])
    expect(byId.get("c4")?.riskLevel).toBe("clean")

    // c5: non-VND still flagged, VND fields null
    expect(byId.get("c5")?.isVnd).toBe(false)
    expect(byId.get("c5")?.verifiedInflowVnd).toBeNull()
    expect(byId.get("c5")?.unexplainedOutVnd).toBeNull()
    expect(byId.get("c5")?.risks).toEqual(["unexplained_out"])
    expect(byId.get("c5")?.riskLevel).toBe("high")

    // Filter + sort checks
    expect(
      applyAdminComplianceFilters(radar.items, {
        risk: "unexplained_out",
        type: "all",
        status: "all",
        sort: "unexplained",
      }).map((i) => i.id)
    ).toEqual(["c1", "c5"])

    expect(
      applyAdminComplianceFilters(radar.items, {
        risk: "all",
        type: "all",
        status: "all",
        sort: "stale",
      })[0]?.id
    ).toBe("c2") // never-imported first
  })

  it("handles 50-row/page pagination and exact out-of-range detection", () => {
    const publicRows = Array.from({ length: 55 }, (_, i) =>
      makePublicRow({ id: `id-${String(i + 1).padStart(3, "0")}` })
    )
    const managedById = new Map(publicRows.map((r) => [r.id, makeManagedRow({ id: r.id })]))
    const radar = computeAdminComplianceRadar({
      publicRows,
      managedById,
      freshnessById: new Map(),
      publishedImpactReportIds: new Set(),
      organizersById: new Map(),
      now: NOW,
    })

    const page1 = paginateComplianceItems(radar.items, 1)
    expect(page1.rows).toHaveLength(50)
    expect(page1.total).toBe(55)
    expect(page1.totalPages).toBe(2)
    expect(page1.isOutOfRange).toBe(false)

    const page2 = paginateComplianceItems(radar.items, 2)
    expect(page2.rows).toHaveLength(5)
    expect(page2.totalPages).toBe(2)
    expect(page2.isOutOfRange).toBe(false)

    const page9 = paginateComplianceItems(radar.items, 9)
    expect(page9.rows).toHaveLength(0)
    expect(page9.total).toBe(55)
    expect(page9.totalPages).toBe(2)
    expect(page9.isOutOfRange).toBe(true)

    const emptyPage9 = paginateComplianceItems([], 9)
    expect(emptyPage9.total).toBe(0)
    expect(emptyPage9.totalPages).toBe(1)
    expect(emptyPage9.isOutOfRange).toBe(false)
  })
})

describe("fetchAdminComplianceRadar & isFinanceStaffStrict (strict fail-closed & bounded scan)", () => {
  it("throws on is_admin RPC errors instead of swallowing them into false", async () => {
    const calls: Call[] = []
    const okDb = fakeDb(() => ({ data: true }), calls) as unknown as Db
    expect(await isFinanceStaffStrict(okDb)).toBe(true)
    expect(op(calls[0], "args")).toEqual([{ p_roles: FINANCE_ROLES }])

    const deniedDb = fakeDb(() => ({ data: false })) as unknown as Db
    expect(await isFinanceStaffStrict(deniedDb)).toBe(false)

    const expiredDb = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } })) as unknown as Db
    await expect(isFinanceStaffStrict(expiredDb)).rejects.toMatchObject({ code: "PGRST301" })

    const modCalls: Call[] = []
    const modOkDb = fakeDb(() => ({ data: true }), modCalls) as unknown as Db
    expect(await isModerationStaffStrict(modOkDb)).toBe(true)
    expect(op(modCalls[0], "args")).toEqual([{ p_roles: [...MODERATION_ROLES] }])

    const modDeniedDb = fakeDb(() => ({ data: false })) as unknown as Db
    expect(await isModerationStaffStrict(modDeniedDb)).toBe(false)

    await expect(isModerationStaffStrict(expiredDb)).rejects.toMatchObject({ code: "PGRST301" })
  })

  it("paginates public_campaigns with lookahead truncation, selects explicit zero-PII columns, and chunks >100 IDs", async () => {
    const calls: Call[] = []
    const total = 105
    const allPublic = Array.from({ length: total }, (_, i) =>
      makePublicRow({ id: `c-${String(i + 1).padStart(3, "0")}` })
    )
    const allManaged = new Map(allPublic.map((r) => [r.id, makeManagedRow({ id: r.id })]))

    const db = fakeDb((call) => {
      if (call.target === "public_campaigns") {
        const range = op(call, "range") as [number, number] | undefined
        if (!range) return { data: [] }
        const [from, to] = range
        if (from >= total) return { error: { code: "PGRST103", message: "Range not satisfiable" } }
        return { data: allPublic.slice(from, to + 1) }
      }
      if (call.target === "rpc:managed_campaigns") {
        const ids = (op(call, "in")?.[1] as string[]) ?? []
        return { data: ids.flatMap((id) => allManaged.get(id) ?? []) }
      }
      if (call.target === "rpc:public_campaign_statement_freshness") {
        return { data: [] }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [] }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return { data: [] }
      }
      return undefined
    }, calls)

    const radar = await fetchAdminComplianceRadar(db as unknown as Db, { pageSize: 50, maxRows: 102, now: NOW })
    expect(radar.summary.scannedCampaignCount).toBe(102)
    expect(radar.isTruncated).toBe(true)

    const publicSelect = calls.find((c) => c.target === "public_campaigns")!
    expect(op(publicSelect, "select")?.[0]).toBe(ADMIN_COMPLIANCE_PUBLIC_COLUMNS)

    const managedCalls = calls.filter((c) => c.target === "rpc:managed_campaigns")
    expect(managedCalls).toHaveLength(2) // 100 + 2
    expect(op(managedCalls[0], "select")?.[0]).toBe(ADMIN_COMPLIANCE_MANAGED_COLUMNS)

    const freshnessCalls = calls.filter((c) => c.target === "rpc:public_campaign_statement_freshness")
    expect(freshnessCalls).toHaveLength(2)

    const organizerCalls = calls.filter((c) => c.target === "rpc:public_campaign_organizers")
    expect(organizerCalls).toHaveLength(2)
  })

  it("sets isTruncated=false at exact maxRows (both PGRST103 and empty lookahead) and true at maxRows + 1", async () => {
    const maxRows = 100
    const pageSize = 50
    const buildDb = (total: number, lookaheadMode: "pgrst103" | "empty") => {
      const allPublic = Array.from({ length: total }, (_, i) =>
        makePublicRow({ id: `c-${String(i + 1).padStart(3, "0")}` })
      )
      const allManaged = new Map(allPublic.map((r) => [r.id, makeManagedRow({ id: r.id })]))
      return fakeDb((call) => {
        if (call.target === "public_campaigns") {
          const range = op(call, "range") as [number, number] | undefined
          if (!range) return { data: [] }
          const [from, to] = range
          if (from >= total) {
            return lookaheadMode === "pgrst103"
              ? { error: { code: "PGRST103", message: "Range not satisfiable" } }
              : { data: [] }
          }
          return { data: allPublic.slice(from, to + 1) }
        }
        if (call.target === "rpc:managed_campaigns") {
          const ids = (op(call, "in")?.[1] as string[]) ?? []
          return { data: ids.flatMap((id) => allManaged.get(id) ?? []) }
        }
        return { data: [] }
      }) as unknown as Db
    }

    const exactPgrst103 = await fetchAdminComplianceRadar(buildDb(maxRows, "pgrst103"), {
      pageSize,
      maxRows,
      now: NOW,
    })
    expect(exactPgrst103.summary.scannedCampaignCount).toBe(maxRows)
    expect(exactPgrst103.isTruncated).toBe(false)

    const exactEmpty = await fetchAdminComplianceRadar(buildDb(maxRows, "empty"), {
      pageSize,
      maxRows,
      now: NOW,
    })
    expect(exactEmpty.summary.scannedCampaignCount).toBe(maxRows)
    expect(exactEmpty.isTruncated).toBe(false)

    const overCap = await fetchAdminComplianceRadar(buildDb(maxRows + 1, "pgrst103"), {
      pageSize,
      maxRows,
      now: NOW,
    })
    expect(overCap.summary.scannedCampaignCount).toBe(maxRows)
    expect(overCap.isTruncated).toBe(true)
  })

  it.each([
    "public_campaigns",
    "rpc:managed_campaigns",
    "rpc:public_campaign_statement_freshness",
    "campaign_impact_reports",
    "rpc:public_campaign_organizers",
  ] as const)("fails closed (throws) when %s returns an error", async (failingTarget) => {
    const db = fakeDb((call) => {
      if (call.target === failingTarget) {
        return { error: { code: "57014", message: `failed ${failingTarget}` } }
      }
      if (call.target === "public_campaigns") {
        return { data: [makePublicRow({ id: "c1" })] }
      }
      if (call.target === "rpc:managed_campaigns") {
        return { data: [makeManagedRow({ id: "c1" })] }
      }
      return { data: [] }
    })

    await expect(fetchAdminComplianceRadar(db as unknown as Db, { now: NOW })).rejects.toMatchObject({ code: "57014" })
  })
})

describe("buildAdminComplianceCsv (zero-PII, UTF-8 BOM, DDE-safe)", () => {
  it("emits UTF-8 BOM, RFC-4180 CRLF, neutralizes spreadsheet formulas, and omits PII", () => {
    const radar = computeAdminComplianceRadar({
      publicRows: [
        makePublicRow({
          id: "c1",
          unexplained_out_amount: 500_000,
          unexplained_out_count: 1,
        }),
      ],
      managedById: new Map([
        [
          "c1",
          makeManagedRow({
            id: "c1",
            slug: "formula-test",
            title: '=HYPERLINK("https://evil.example","Click")',
          }),
        ],
      ]),
      freshnessById: new Map(),
      publishedImpactReportIds: new Set(),
      organizersById: new Map([
        [
          "c1",
          {
            display_name: "+CMD|' /C calc'!A0",
            kind: "individual",
            verification_status: "verified",
            handle: "valid-handle",
          },
        ],
      ]),
      now: NOW,
    })

    const csv = buildAdminComplianceCsv(radar.items)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe(ADMIN_COMPLIANCE_CSV_HEADERS.join(","))
    expect(lines[1]).toContain('"\'=HYPERLINK(""https://evil.example"",""Click"")"')
    expect(lines[1]).toContain("'+CMD|' /C calc'!A0")
    expect(lines[1]).toContain("unexplained_out;stale_statement")
    expect(lines[1]).not.toContain("legal_name")
    expect(lines[1]).not.toContain("organizer_id")
  })
})

describe("fetchAdminComplianceRadar transient RPC retry (DOS/Give#1589)", () => {
  it("retries public_campaign_statement_freshness and public_campaign_organizers on socket drops and skips Postgres errors", async () => {
    vi.useFakeTimers()
    try {
      let freshnessAttempts = 0
      let organizerAttempts = 0
      const socketErr = {
        code: "",
        message: "TypeError: fetch failed",
        details: "TypeError: fetch failed\n\nCaused by: SocketError: other side closed (UND_ERR_SOCKET)",
        hint: "",
      }
      const db = fakeDb((call) => {
        if (call.target === "public_campaigns") return { data: [makePublicRow({ id: "c1" })] }
        if (call.target === "rpc:managed_campaigns") return { data: [makeManagedRow({ id: "c1" })] }
        if (call.target === "campaign_impact_reports") return { data: [] }
        if (call.target === "rpc:public_campaign_statement_freshness") {
          freshnessAttempts += 1
          if (freshnessAttempts === 1) return { data: null, error: socketErr }
          return { data: [{ campaign_id: "c1", last_statement_at: "2026-12-08T00:00:00.000Z" }] }
        }
        if (call.target === "rpc:public_campaign_organizers") {
          organizerAttempts += 1
          if (organizerAttempts === 1) return { data: null, error: socketErr }
          return {
            data: [
              {
                campaign_id: "c1",
                display_name: "Quỹ Bản Mây",
                kind: "organization",
                verification_status: "verified",
                handle: "quy-ban-may",
              },
            ],
          }
        }
        return { data: [] }
      })

      const pending = fetchAdminComplianceRadar(db as unknown as Db, { now: NOW })
      await vi.runAllTimersAsync()
      const radar = await pending

      expect(freshnessAttempts).toBe(2)
      expect(organizerAttempts).toBe(2)
      expect(radar.items[0].organizerDisplayName).toBe("Quỹ Bản Mây")
      expect(radar.items[0].statementFreshness).toBe("fresh")

      let pgAttempts = 0
      const pgDb = fakeDb((call) => {
        if (call.target === "public_campaigns") return { data: [makePublicRow({ id: "c1" })] }
        if (call.target === "rpc:managed_campaigns") return { data: [makeManagedRow({ id: "c1" })] }
        if (call.target === "campaign_impact_reports") return { data: [] }
        if (call.target === "rpc:public_campaign_statement_freshness") {
          pgAttempts += 1
          return { data: null, error: { code: "42501", message: "permission denied" } }
        }
        return { data: [] }
      })
      await expect(fetchAdminComplianceRadar(pgDb as unknown as Db, { now: NOW })).rejects.toMatchObject({
        code: "42501",
      })
      expect(pgAttempts).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
