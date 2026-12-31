import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { DECREE_93_A4_PRINT_CSS, DECREE_93_SCHEMA_VERSION } from "@/lib/decree-93-report"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const MILESTONE_1 = "44444444-4444-4444-8444-444444444441"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must NEVER be called from decree-93-report loader")
  },
}))

const { loadPublicDecree93ReportData } = await import("./loader")

function campaignFixture(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Dựng lớp học kiên cố cho học sinh vùng cao.",
    story: "Câu chuyện chiến dịch.",
    beneficiary_name: "Điểm trường Bản Mây",
    beneficiary_relation: "Trường học thụ hưởng",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-10-01T00:00:00.000Z",
    ends_at: "2026-11-30T00:00:00.000Z",
    payment_window_days: 7,
    status: "closed",
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: "2026-12-01T00:00:00.000Z",
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
    ...overrides,
  }
}

function totalsRowFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 120_500_000,
    disbursable_amount: 120_500_000,
    disbursed_amount: 95_000_000,
    refunded_amount: 1_500_000,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 95,
    other_in_amount: 500_000,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function transparencyRowFixture(overrides: Record<string, unknown> = {}) {
  return {
    campaign_id: CAMPAIGN_ID,
    last_statement_at: "2026-12-02T09:00:00.000Z",
    matched_incoming_total: 110_000_000,
    disbursable_total: 120_500_000,
    disbursed_total: 95_000_000,
    refunded_total: 1_500_000,
    evidence_count: 12,
    unexplained_inbound_count: 0,
    unexplained_out_count: 0,
    has_impact_report: true,
    impact_report_published_at: "2026-12-03T10:00:00.000Z",
    milestone_rollups: [
      {
        milestone_id: MILESTONE_1,
        title: "Xây dựng phòng học",
        target_amount: 80_000_000,
        sort_order: 1,
        disbursed_total: 80_000_000,
        disbursement_count: 2,
        evidence_count: 12,
      },
    ],
    ...overrides,
  }
}

function installDefaultHandler() {
  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture() }
    if (call.target === "public_campaigns") return { data: totalsRowFixture() }
    if (call.target === "rpc:public_organizer") {
      return {
        data: [
          {
            display_name: "Quỹ Bản Mây",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-ban-may",
          },
        ],
      }
    }
    if (call.target === "rpc:campaign_transparency_summary") {
      return { data: [transparencyRowFixture()] }
    }
    if (call.target === "campaign_impact_reports") {
      return {
        data: {
          campaign_id: CAMPAIGN_ID,
          summary: "Đã bàn giao 2 phòng học kiên cố.",
          highlights: [{ label: "Phòng học", value: "2 phòng" }],
          published_at: "2026-12-03T10:00:00.000Z",
          created_at: "2026-12-03T09:00:00.000Z",
          updated_at: "2026-12-03T10:00:00.000Z",
        },
      }
    }
    if (call.target === "campaign_milestones") {
      return {
        data: [
          {
            id: MILESTONE_1,
            campaign_id: CAMPAIGN_ID,
            title: "Xây dựng phòng học",
            description: null,
            target_amount: 80_000_000,
            unlock_note: null,
            sort_order: 1,
          },
        ],
      }
    }
    if (call.target === "public_account_changes") {
      return {
        data: [
          {
            id: "swap-1",
            campaign_id: CAMPAIGN_ID,
            changed_at: "2026-10-15T04:00:00.000Z",
            old_channel: "bank_api",
            old_bank_bin: "970436",
            old_chain: null,
            old_account_masked: "****1234",
            new_channel: "bank_api",
            new_bank_bin: "970422",
            new_chain: null,
            new_account_masked: "****5678",
            public_note: "Đổi tài khoản chuyên biệt.",
          },
        ],
      }
    }
    if (call.target === "public_statement") {
      return {
        data: [
          {
            id: "tx-1",
            direction: "out",
            asset: "VND",
            amount: 95_000_000,
            explained: true,
            category: "goods",
            is_refund: false,
            own_transfer_id: null,
            own_transfer_label: null,
            returned_by: null,
            return_bank_fee: 0,
            milestone_id: MILESTONE_1,
          },
        ],
      }
    }
    if (call.target === "rpc:list_public_campaign_sponsor_matches") {
      return { data: [] }
    }
    return undefined
  }
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
  state.anonCalls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  installDefaultHandler()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("loadPublicDecree93ReportData security & boundary gates (DOS/Give#647)", () => {
  it("guards loader.ts with server-only and never imports or calls dbService, getSession, or cookies", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "loader.ts"), "utf8")
    const codeOnly = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(source).toMatch(/^import "server-only"/m)
    expect(codeOnly).not.toMatch(/\bdbService\b/)
    expect(codeOnly).not.toMatch(/\bgetSession\b/)
    expect(codeOnly).not.toMatch(/\bcookies\b/)
    expect(codeOnly).not.toMatch(/next\/headers/)
  })

  it.each(["", "INVALID_SLUG", "../etc/passwd", "a/b", "slug?x=1", "a".repeat(81)])(
    "returns null without calling dbAs() or hitting DB for invalid slug '%s'",
    async (badSlug) => {
      const result = await loadPublicDecree93ReportData(badSlug)
      expect(result).toBeNull()
      expect(state.dbAsTokens).toHaveLength(0)
      expect(state.anonCalls).toHaveLength(0)
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as CampaignStatus[])(
    "returns null for non-public status '%s' without running secondary queries",
    async (status) => {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture({ status }) }
        throw new Error(`Unexpected secondary query for non-public status ${status}: ${call.target}`)
      }

      const result = await loadPublicDecree93ReportData(SLUG)
      expect(result).toBeNull()
      expect(state.dbServiceCalls).toBe(0)
      expect(state.dbAsTokens).toEqual([undefined])
      expect(state.anonCalls.map((c) => c.target)).toEqual(["campaigns"])
    }
  )

  it("returns null when totals are missing or when public_campaigns errors", async () => {
    const base = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") return { data: null, error: null }
      return base(call)
    }
    expect(await loadPublicDecree93ReportData(SLUG)).toBeNull()

    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") return { data: null, error: { message: "db error" } }
      return base(call)
    }
    expect(await loadPublicDecree93ReportData(SLUG)).toBeNull()
    expect(state.dbServiceCalls).toBe(0)
  })

  it("uses strictly anonymous dbAs(undefined) ONLY and selects zero private or PII columns", async () => {
    const result = await loadPublicDecree93ReportData(SLUG, {
      origin: "https://give.vn",
      now: new Date("2026-12-13T10:00:00.000Z"),
    })

    expect(result).not.toBeNull()
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens).toEqual([undefined])

    const forbiddenColumns = [
      "organizer_id",
      "review_note",
      "legal_name",
      "phone",
      "email",
      "user_id",
      "updated_by",
      "account_number",
      "counterparty_name",
      "donor_name",
      "purpose",
      "recipient",
    ]

    for (const call of state.anonCalls) {
      const selectArgs = op(call, "select")
      if (!selectArgs) continue
      const selectClause = String(selectArgs[0] ?? "")
      expect(selectClause, `call=${call.target}`).not.toContain("*")
      for (const forbidden of forbiddenColumns) {
        expect(selectClause, `call=${call.target} selected forbidden column ${forbidden}`).not.toMatch(
          new RegExp(`\\b${forbidden}\\b`)
        )
      }
    }
  })
})

describe("loadPublicDecree93ReportData assembly, BigInt fidelity & resilience (DOS/Give#647)", () => {
  it.each(["live", "settling", "succeeded", "failed", "closed"] as CampaignStatus[])(
    "loads complete Decree 93 report data for public status '%s'",
    async (status) => {
      const base = state.anonHandler
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture({ status }) }
        return base(call)
      }

      const now = new Date("2026-12-13T10:00:00.000Z")
      const result = await loadPublicDecree93ReportData(SLUG, { origin: "https://give.vn/", now })

      expect(result).not.toBeNull()
      expect(result!.dossier.status).toBe(status)
      expect(result!.bigIntLedger.paidVnd).toBe(120_500_000n)
      expect(result!.bigIntLedger.otherInVnd).toBe(500_000n)
      expect(result!.bigIntLedger.donationsInVnd).toBe(120_000_000n)
      expect(result!.bigIntLedger.matchedIncomingVnd).toBe(110_000_000n)
      expect(result!.bigIntLedger.unmatchedIncomingVnd).toBe(10_000_000n)
      expect(result!.bigIntLedger.disbursedVnd).toBe(95_000_000n)
      expect(result!.bigIntLedger.refundedVnd).toBe(1_500_000n)
      expect(result!.bigIntLedger.remainingVnd).toBe(24_000_000n)
      expect(result!.bigIntLedger.isReconciled).toBe(true)
      expect(result!.bigIntLedger.disbursementsExplainedPercent).toBe(100)

      expect(result!.verificationQrs.report.url).toBe(`https://give.vn/chien-dich/${SLUG}/bao-cao`)
      expect(result!.verificationQrs.statement.url).toBe(`https://give.vn/chien-dich/${SLUG}/sao-ke`)
      expect(result!.verificationQrs.report.path.length).toBeGreaterThan(20)
      expect(result!.verificationQrs.statement.path.length).toBeGreaterThan(20)

      expect(result!.exportFilename).toBe(`bao-cao-nd93-${SLUG}-2026-12-13.json`)
      expect(result!.printCss).toBe(DECREE_93_A4_PRINT_CSS)

      const exported = JSON.parse(result!.summaryExportJson)
      expect(exported.schemaVersion).toBe(DECREE_93_SCHEMA_VERSION)
      expect(exported.accountingVnd.paidVnd).toBe("120500000")
      expect(exported.accountingVnd.remainingVnd).toBe("24000000")
    }
  )

  it("preserves exact > Number.MAX_SAFE_INTEGER PostgREST bigint strings end-to-end into bigIntLedger & JSON export", async () => {
    const base = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: totalsRowFixture({
            paid_amount: "9007199254740993777",
            other_in_amount: "777",
            disbursed_amount: "1000000000000000000",
            unexplained_out_amount: "1",
            unexplained_out_count: "1",
            refunded_amount: "5000000",
          }),
        }
      }
      if (call.target === "rpc:campaign_transparency_summary") {
        return {
          data: [
            transparencyRowFixture({
              matched_incoming_total: "9007199254740992000",
            }),
          ],
        }
      }
      return base(call)
    }

    const result = await loadPublicDecree93ReportData(SLUG, {
      origin: "https://give.vn",
      now: new Date("2026-12-13T10:00:00.000Z"),
    })

    expect(result).not.toBeNull()
    expect(result!.bigIntLedger.paidVnd).toBe(9007199254740993777n)
    expect(result!.bigIntLedger.donationsInVnd).toBe(9007199254740993000n)
    expect(result!.bigIntLedger.matchedIncomingVnd).toBe(9007199254740992000n)
    expect(result!.bigIntLedger.unmatchedIncomingVnd).toBe(1000n)
    expect(result!.bigIntLedger.explainedOutVnd).toBe(999999999999999999n)
    expect(result!.bigIntLedger.disbursementsExplainedPercent).toBe(99)

    const exported = JSON.parse(result!.summaryExportJson)
    expect(exported.accountingVnd.paidVnd).toBe("9007199254740993777")
    expect(exported.accountingVnd.explainedOutVnd).toBe("999999999999999999")
    expect(exported.accountingVnd.disbursementsExplainedPercent).toBe(99)
  })

  it("strips unpublished closing impact reports (published_at === null) before dossier assembly", async () => {
    const base = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaign_impact_reports") {
        return {
          data: {
            campaign_id: CAMPAIGN_ID,
            summary: "BẢN NHÁP TUYỆT MẬT CHƯA CÔNG BỐ",
            highlights: [{ label: "Nháp", value: "999" }],
            published_at: null,
            created_at: "2026-12-03T09:00:00.000Z",
            updated_at: "2026-12-03T10:00:00.000Z",
          },
        }
      }
      return base(call)
    }

    const result = await loadPublicDecree93ReportData(SLUG)
    expect(result).not.toBeNull()
    expect(result!.dossier.impactReport).toBeNull()
    expect(JSON.stringify(result!.dossier)).not.toContain("BẢN NHÁP TUYỆT MẬT")
    expect(result!.summaryExportJson).not.toContain("BẢN NHÁP TUYỆT MẬT")
  })

  it("fails open cleanly when non-critical secondary queries error and skips sponsor matches for back campaigns", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture({ type: "back", status: "succeeded" }) }
      if (call.target === "public_campaigns") return { data: totalsRowFixture({ type: "back" }) }
      return { error: { message: "transient secondary outage" } }
    }

    const result = await loadPublicDecree93ReportData(SLUG, {
      origin: "javascript:alert(1)",
      now: new Date("2026-12-13T10:00:00.000Z"),
    })

    expect(result).not.toBeNull()
    expect(result!.dossier.organizer).toBeNull()
    expect(result!.dossier.impactReport).toBeNull()
    expect(result!.dossier.accountChanges).toEqual([])
    expect(result!.dossier.categories).toEqual([])
    expect(result!.bigIntLedger.matchedIncomingVnd).toBeNull()
    expect(result!.bigIntLedger.unmatchedIncomingVnd).toBeNull()
    expect(result!.verificationQrs.origin).toBe("https://give.vn")
    expect(state.anonCalls.some((c) => c.target === "rpc:list_public_campaign_sponsor_matches")).toBe(false)
  })

  it("retries campaign_transparency_summary on transient socket drops and skips Postgres errors (DOS/Give#1589)", async () => {
    vi.useFakeTimers()
    try {
      let summaryAttempts = 0
      const socketErr = {
        code: "",
        message: "TypeError: fetch failed",
        details: "TypeError: fetch failed\n\nCaused by: SocketError: other side closed (UND_ERR_SOCKET)",
        hint: "",
      }
      installDefaultHandler()
      const base = state.anonHandler
      state.anonHandler = (call) => {
        if (call.target === "rpc:campaign_transparency_summary") {
          summaryAttempts += 1
          if (summaryAttempts === 1) return { data: null, error: socketErr }
          return { data: [transparencyRowFixture()] }
        }
        return base(call)
      }

      const pending = loadPublicDecree93ReportData(SLUG, {
        origin: "https://give.vn",
        now: new Date("2026-12-13T10:00:00.000Z"),
      })
      await vi.runAllTimersAsync()
      const result = await pending

      expect(summaryAttempts).toBe(2)
      expect(result).not.toBeNull()
      expect(result!.bigIntLedger.matchedIncomingVnd).toBe(110_000_000n)

      let pgAttempts = 0
      state.anonHandler = (call) => {
        if (call.target === "rpc:campaign_transparency_summary") {
          pgAttempts += 1
          return { data: null, error: { code: "42501", message: "permission denied" } }
        }
        return base(call)
      }
      const degraded = await loadPublicDecree93ReportData(SLUG, {
        origin: "https://give.vn",
        now: new Date("2026-12-13T10:00:00.000Z"),
      })
      expect(pgAttempts).toBe(1)
      expect(degraded).not.toBeNull()
      expect(degraded!.bigIntLedger.matchedIncomingVnd).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
