import { describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import type { CampaignStatus } from "./campaigns"
import {
  buildOrganizerDossier,
  buildOrganizerLedgerCsv,
  fetchCampaignStatementFreshnessStrict,
  fetchOrganizerDossierStrict,
  isCanonicalLedgerOrganizerHandle,
  ORGANIZER_DOSSIER_CAMPAIGN_LIMIT,
  ORGANIZER_LEDGER_CSV_HEADERS,
  organizerLedgerCsvFilename,
  organizerLedgerCsvHref,
  organizerReportHref,
  validateRawOrganizerHandle,
  type OrganizerDossierCampaignRow,
} from "./organizer-dossier"
import type { PublicOrganizerProfile } from "./organizer-profile"
import { computeOrganizerScorecard } from "./organizer-scorecard"
import type { MoneyTotals } from "./statement"
import type { dbAs } from "./supabase"

type Db = ReturnType<typeof dbAs>

const PROFILE: PublicOrganizerProfile = {
  handle: "quy-ban-may",
  display_name: "Quỹ Bản Mây",
  avatar_url: "https://cdn.dos.me/avatars/ban-may.webp",
  kind: "organization",
  verification_status: "verified",
  bio: "Xây trường cho trẻ em vùng cao.",
  created_at: "2026-10-01T00:00:00.000Z",
}

function makeTotals(id: string, overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: id,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 75_000_000,
    disbursable_amount: 75_000_000,
    disbursed_amount: 40_000_000,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 18,
    other_in_amount: 5_000_000,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function makeCampaignRow(
  id: string,
  overrides: Partial<OrganizerDossierCampaignRow> = {}
): OrganizerDossierCampaignRow {
  return {
    id,
    slug: `campaign-${id}`,
    type: "give",
    title: `Chiến dịch ${id}`,
    goal_amount: 100_000_000,
    ends_at: "2026-12-31T00:00:00.000Z",
    status: "live",
    created_at: "2026-11-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("organizer-dossier handle validation and hrefs (DOS/Give#441)", () => {
  it("validates raw handles and distinguishes canonical lowercase from mixed-case", () => {
    expect(validateRawOrganizerHandle("quy-ban-may")).toEqual({ normalized: "quy-ban-may", isCanonical: true })
    expect(validateRawOrganizerHandle("Quy-Ban-May")).toEqual({ normalized: "quy-ban-may", isCanonical: false })

    for (const bad of ["", "ab", "bad--slug", "-start", "end-", "admin", "campaigns", " quy-ban-may", "quy ban"]) {
      expect(validateRawOrganizerHandle(bad)).toBeNull()
      expect(isCanonicalLedgerOrganizerHandle(bad)).toBe(false)
    }

    expect(isCanonicalLedgerOrganizerHandle("quy-ban-may")).toBe(true)
    expect(isCanonicalLedgerOrganizerHandle("Quy-Ban-May")).toBe(false)
  })

  it("builds canonical report hrefs, CSV hrefs, and safe ASCII CSV filenames", () => {
    expect(organizerReportHref("quy-ban-may")).toBe("/u/quy-ban-may/report")
    expect(organizerLedgerCsvHref("quy-ban-may")).toBe("/u/quy-ban-may/ledger.csv")
    expect(organizerLedgerCsvFilename("quy-ban-may")).toBe("give-organizer-ledger-quy-ban-may.csv")
    expect(organizerLedgerCsvFilename("quy-ban-may", "2026-12-09T18:30:00.000Z")).toBe(
      "give-organizer-ledger-quy-ban-may-2026-12-10.csv"
    )
  })
})

describe("buildOrganizerDossier math parity and safety (DOS/Give#441)", () => {
  it("matches computeOrganizerScorecard exactly, filters non-public statuses, clamps unexplained outflows, caps at 99%, and nulls non-VND CSV cells", () => {
    const campaigns: OrganizerDossierCampaignRow[] = [
      makeCampaignRow("c-give-live", {
        slug: "xay-truong-ban-may",
        title: "=SUM(1,2) Xây trường Bản Mây",
        status: "live",
      }),
      makeCampaignRow("c-back-done", {
        slug: "tu-sach-vung-cao",
        type: "back",
        title: "@Tủ sách vùng cao",
        status: "succeeded",
      }),
      makeCampaignRow("c-usd", {
        slug: "quy-usd",
        title: "Quỹ USD",
        status: "closed",
      }),
      // Duplicate ID must be deduplicated.
      makeCampaignRow("c-give-live", { slug: "dup", title: "Duplicate", status: "live" }),
      // Every non-public status (including pre-launch approved) must be excluded.
      ...(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as CampaignStatus[]).map(
        (status) => makeCampaignRow(`c-${status}`, { status, title: `Hidden ${status}` })
      ),
    ]

    const totals = new Map<string, MoneyTotals>([
      [
        "c-give-live",
        makeTotals("c-give-live", {
          paid_amount: 105_000_000,
          other_in_amount: 5_000_000, // verified inflow = 100M
          disbursed_amount: 100_000_000,
          unexplained_out_amount: 1, // tiny unexplained amount -> still capped at 99%!
          unexplained_out_count: 1,
          refunded_amount: 2_000_000,
          supporters_count: 42,
        }),
      ],
      [
        "c-back-done",
        makeTotals("c-back-done", {
          type: "back",
          goal_amount: 50_000_000,
          pledged_amount: 60_000_000,
          paid_amount: 55_000_000,
          other_in_amount: 0,
          disbursed_amount: 50_000_000,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          refunded_amount: 1_000_000,
          refund_owed_amount: 500_000,
          supporters_count: 0,
          backers_count: 25,
        }),
      ],
      [
        "c-usd",
        makeTotals("c-usd", {
          asset: "USD",
          paid_amount: 10_000,
          disbursed_amount: 5_000,
          supporters_count: 5,
        }),
      ],
      [
        "c-approved",
        makeTotals("c-approved", {
          paid_amount: 999_000_000,
        }),
      ],
    ])

    const impactIds = new Set(["c-back-done", "c-draft", "c-approved"])
    const freshness = new Map<string, string>([
      ["c-give-live", "2026-12-08T10:00:00.000Z"],
      ["c-back-done", "2026-12-09T02:00:00.000Z"],
      ["c-draft", "2026-12-10T00:00:00.000Z"],
    ])

    const dossier = buildOrganizerDossier({
      profile: PROFILE,
      campaigns,
      totalsByCampaignId: totals,
      publishedImpactReportIds: impactIds,
      statementFreshnessByCampaignId: freshness,
      followerCount: 128,
      origin: "https://give.vn/",
      now: new Date("2026-12-09T08:00:00.000Z"),
    })

    const expectedScorecard = computeOrganizerScorecard(campaigns, totals, impactIds)
    expect(dossier.scorecard).toEqual(expectedScorecard)

    expect(dossier.scorecard.publicCampaignCount).toBe(3)
    expect(dossier.scorecard.liveCampaignCount).toBe(1)
    expect(dossier.scorecard.completedCampaignCount).toBe(2) // succeeded + closed
    expect(dossier.scorecard.totalVerifiedRaisedVnd).toBe(155_000_000)
    expect(dossier.scorecard.totalDisbursedVnd).toBe(150_000_000)
    expect(dossier.scorecard.totalExplainedOutVnd).toBe(149_999_999)
    expect(dossier.scorecard.totalUnexplainedOutCount).toBe(1)
    expect(dossier.scorecard.disbursementsExplainedPercent).toBe(99)
    expect(dossier.scorecard.publishedImpactReportCount).toBe(1)
    expect(dossier.scorecard.excludedNonVndCampaignCount).toBe(1)

    expect(dossier.totals.totalVerifiedInflowVnd).toBe(155_000_000)
    expect(dossier.totals.totalRefundedVnd).toBe(3_000_000)
    expect(dossier.totals.totalRefundOwedVnd).toBe(500_000)
    expect(dossier.totals.campaignsWithUnexplainedOutCount).toBe(1)
    expect(dossier.totals.totalContributorsCount).toBe(42 + 25 + 5)
    expect(dossier.latestStatementAt).toBe("2026-12-09T02:00:00.000Z")
    expect(dossier.organizer.followerCount).toBe(128)
    expect(dossier.links.reportUrl).toBe("https://give.vn/u/quy-ban-may/report")
    expect(dossier.links.ledgerCsvUrl).toBe("https://give.vn/u/quy-ban-may/ledger.csv")

    // Ordering: highest verified VND inflow first, non-VND (null) last.
    expect(dossier.campaigns.map((c) => c.id)).toEqual(["c-give-live", "c-back-done", "c-usd"])

    // Non-VND row emits null for all *_vnd fields.
    const usdRow = dossier.campaigns[2]
    expect(usdRow.isVnd).toBe(false)
    expect(usdRow.asset).toBe("USD")
    expect(usdRow.goalVnd).toBeNull()
    expect(usdRow.verifiedInflowVnd).toBeNull()
    expect(usdRow.disbursedVnd).toBeNull()
    expect(usdRow.remainingVnd).toBeNull()

    // CSV serialization: UTF-8 BOM, RFC-4180 CRLF, DDE neutralization, empty VND cells for USD.
    const csv = buildOrganizerLedgerCsv(dossier)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines).toHaveLength(4)
    expect(lines[0]).toBe(ORGANIZER_LEDGER_CSV_HEADERS.join(","))
    expect(lines[1]).toContain('"\'=SUM(1,2) Xây trường Bản Mây"')
    expect(lines[1]).toContain(",100000000,5000000,105000000,100000000,99999999,1,1,99,2000000,0,3000000,42,Chưa,")
    expect(lines[2]).toContain("'@Tủ sách vùng cao")
    expect(lines[3]).toContain(",USD,,,,,,,,,0,100,,,,5,Chưa,")
    expect(csv).not.toContain("Hidden draft")
    expect(csv).not.toContain("Hidden approved")
  })

  it("returns null disbursementsExplainedPercent when total disbursed is 0", () => {
    const dossier = buildOrganizerDossier({
      profile: PROFILE,
      campaigns: [makeCampaignRow("c-1", { status: "live" })],
      totalsByCampaignId: new Map([["c-1", makeTotals("c-1", { disbursed_amount: 0, unexplained_out_amount: 0 })]]),
      publishedImpactReportIds: new Set(),
      statementFreshnessByCampaignId: new Map(),
      followerCount: 0,
    })

    expect(dossier.scorecard.disbursementsExplainedPercent).toBeNull()
    expect(dossier.campaigns[0].disbursementsExplainedPercent).toBeNull()
  })
})

describe("fetchOrganizerDossierStrict fail-closed & pagination (DOS/Give#441)", () => {
  it("returns null without querying DB for invalid, reserved, or whitespace handles", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [] }), calls) as unknown as Db

    expect(await fetchOrganizerDossierStrict(db, "admin")).toBeNull()
    expect(await fetchOrganizerDossierStrict(db, "ab")).toBeNull()
    expect(await fetchOrganizerDossierStrict(db, " quy-ban-may ")).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it("paginates up to maxCampaigns and detects truncation via 1-row lookahead", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:public_organizer_profile") return { data: [PROFILE] }
      if (call.target === "rpc:organizer_follower_count_by_handle") return { data: 5 }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        const { p_limit, p_offset } = (op(call, "args")?.[0] ?? {}) as { p_limit: number; p_offset: number }
        if (p_offset === 200 && p_limit === 1) {
          return {
            data: [makeCampaignRow("c-extra", { status: "live" })],
          }
        }
        return {
          data: Array.from({ length: p_limit }, (_, idx) => makeCampaignRow(`c-${p_offset + idx}`, { status: "live" })),
        }
      }
      if (call.target === "public_campaigns") {
        const ids = (op(call, "in")?.[1] as string[]) ?? []
        return {
          data: ids.map((id) => ({ ...makeTotals(id, { paid_amount: 100_000, other_in_amount: 0 }), id })),
        }
      }
      if (call.target === "campaign_impact_reports") return { data: [] }
      if (call.target === "rpc:public_campaign_statement_freshness") return { data: [] }
      return undefined
    }, calls) as unknown as Db

    const dossier = await fetchOrganizerDossierStrict(db, "quy-ban-may", {
      pageSize: 100,
      maxCampaigns: 200,
    })

    expect(dossier).not.toBeNull()
    expect(dossier!.campaigns).toHaveLength(200)
    expect(dossier!.isTruncated).toBe(true)
    expect(dossier!.scorecard.isTruncated).toBe(true)
    expect(dossier!.limit).toBe(200)
    expect(ORGANIZER_DOSSIER_CAMPAIGN_LIMIT).toBe(1_000)

    const rpcCampaignCalls = calls.filter((c) => c.target === "rpc:list_organizer_public_campaigns")
    expect(rpcCampaignCalls.map((c) => op(c, "args")?.[0])).toEqual([
      { p_handle: "quy-ban-may", p_limit: 100, p_offset: 0 },
      { p_handle: "quy-ban-may", p_limit: 100, p_offset: 100 },
      { p_handle: "quy-ban-may", p_limit: 1, p_offset: 200 },
    ])
  })

  it("reports isTruncated=false when campaign count equals maxCampaigns exactly with empty lookahead", async () => {
    const db = fakeDb((call) => {
      if (call.target === "rpc:public_organizer_profile") return { data: [PROFILE] }
      if (call.target === "rpc:organizer_follower_count_by_handle") return { data: 3 }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        const { p_limit, p_offset } = (op(call, "args")?.[0] ?? {}) as { p_limit: number; p_offset: number }
        if (p_offset >= 100) return { data: [] }
        return {
          data: Array.from({ length: p_limit }, (_, idx) => makeCampaignRow(`c-${idx}`, { status: "live" })),
        }
      }
      if (call.target === "public_campaigns") {
        const ids = (op(call, "in")?.[1] as string[]) ?? []
        return { data: ids.map((id) => ({ ...makeTotals(id), id })) }
      }
      if (call.target === "campaign_impact_reports") return { data: [] }
      if (call.target === "rpc:public_campaign_statement_freshness") return { data: [] }
      return undefined
    }) as unknown as Db

    const dossier = await fetchOrganizerDossierStrict(db, "quy-ban-may", {
      pageSize: 100,
      maxCampaigns: 100,
    })

    expect(dossier).not.toBeNull()
    expect(dossier!.campaigns).toHaveLength(100)
    expect(dossier!.isTruncated).toBe(false)
  })

  it.each([
    "rpc:public_organizer_profile",
    "rpc:list_organizer_public_campaigns",
    "rpc:organizer_follower_count_by_handle",
    "public_campaigns",
    "campaign_impact_reports",
    "rpc:public_campaign_statement_freshness",
  ])("fails closed by throwing when %s returns an error (never returns degraded data)", async (failingTarget) => {
    const db = fakeDb((call) => {
      if (call.target === failingTarget) {
        return { error: { code: "57014", message: `boom:${failingTarget}` } }
      }
      if (call.target === "rpc:public_organizer_profile") return { data: [PROFILE] }
      if (call.target === "rpc:organizer_follower_count_by_handle") return { data: 10 }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return { data: [makeCampaignRow("c-1", { status: "live" })] }
      }
      if (call.target === "public_campaigns") {
        return { data: [{ ...makeTotals("c-1"), id: "c-1" }] }
      }
      if (call.target === "campaign_impact_reports") return { data: [] }
      if (call.target === "rpc:public_campaign_statement_freshness") {
        return { data: [{ campaign_id: "c-1", last_statement_at: "2026-12-08T10:00:00.000Z" }] }
      }
      return undefined
    }) as unknown as Db

    await expect(fetchOrganizerDossierStrict(db, "quy-ban-may")).rejects.toMatchObject({
      message: `boom:${failingTarget}`,
    })
  })

  it("fetchCampaignStatementFreshnessStrict throws on RPC failure instead of returning an empty map", async () => {
    const db = fakeDb(() => ({ error: { code: "50000", message: "rpc down" } })) as unknown as Db
    await expect(fetchCampaignStatementFreshnessStrict(db, ["c-1"])).rejects.toMatchObject({
      message: "rpc down",
    })
  })

  it("fetchCampaignStatementFreshnessStrict retries transient socket drops and skips Postgres errors (DOS/Give#1589)", async () => {
    vi.useFakeTimers()
    try {
      let attempts = 0
      const socketErr = {
        code: "",
        message: "TypeError: fetch failed",
        details: "TypeError: fetch failed\n\nCaused by: SocketError: other side closed (UND_ERR_SOCKET)",
        hint: "",
      }
      const db = fakeDb((call) => {
        if (call.target === "rpc:public_campaign_statement_freshness") {
          attempts += 1
          if (attempts === 1) return { data: null, error: socketErr }
          return { data: [{ campaign_id: "c-1", last_statement_at: "2026-12-08T10:00:00.000Z" }] }
        }
        return { data: [] }
      }) as unknown as Db

      const pending = fetchCampaignStatementFreshnessStrict(db, ["c-1"])
      await vi.runAllTimersAsync()
      const map = await pending

      expect(attempts).toBe(2)
      expect(map.get("c-1")).toBe("2026-12-08T10:00:00.000Z")

      let pgAttempts = 0
      const pgDb = fakeDb(() => {
        pgAttempts += 1
        return { data: null, error: { code: "42501", message: "permission denied" } }
      }) as unknown as Db
      await expect(fetchCampaignStatementFreshnessStrict(pgDb, ["c-1"])).rejects.toMatchObject({ code: "42501" })
      expect(pgAttempts).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
