import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Db } from "@/lib/campaigns"
import { THROTTLE_HOLD_PREFIX } from "@/lib/email-outbox"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const cachedState = vi.hoisted(() => ({
  dbHandler: (() => undefined) as Handler,
  outboxHandler: (() => undefined) as Handler,
  dbCalls: [] as Call[],
  outboxCalls: [] as Call[],
  dbServiceError: null as Error | null,
}))

const dbAsMock = vi.hoisted(() =>
  vi.fn((_token?: string) => fakeDb((call) => cachedState.dbHandler(call), cachedState.dbCalls))
)
const dbServiceMock = vi.hoisted(() =>
  vi.fn(() => {
    if (cachedState.dbServiceError) throw cachedState.dbServiceError
    return fakeDb((call) => cachedState.outboxHandler(call), cachedState.outboxCalls)
  })
)

vi.mock("@/lib/supabase", () => ({
  dbAs: dbAsMock,
  dbService: dbServiceMock,
}))

const {
  buildAdminTriageSummary,
  EMPTY_ADMIN_QUEUE_COUNTS,
  formatQueueBadge,
  getAdminQueueCounts,
  getCachedAdminQueueCounts,
  getCachedAdminRoles,
  sumAvailable,
} = await import("./admin-queues")
import type { AdminQueueCounts } from "./admin-queues"

function makeDb(handler: Handler): { db: Db; calls: Call[] } {
  const calls: Call[] = []
  return { db: fakeDb(handler, calls) as unknown as Db, calls }
}

function allCountsHandler(overrides: Partial<Record<string, unknown>> = {}): Handler {
  return (call) => {
    if (call.target === "campaigns") return { count: (overrides.campaigns as number) ?? 2 }
    if (call.target === "rpc:campaigns_waiting_for_account") {
      return { data: overrides.waiting ?? [{ campaign_id: "w1" }] }
    }
    if (call.target === "rpc:campaigns_needing_recovery") {
      return { data: overrides.recovery ?? [{ campaign_id: "r1" }, { campaign_id: "r2" }] }
    }
    if (call.target === "organizers") return { count: (overrides.organizers as number) ?? 3 }
    if (call.target === "campaign_reports") return { count: (overrides.campaign_reports as number) ?? 4 }
    if (call.target === "rpc:list_comment_reports") {
      const total = (overrides.comment_reports as number) ?? 5
      return { data: total > 0 ? [{ id: "c1", total_count: total }] : [] }
    }
    if (call.target === "rpc:list_reported_contribution_messages") {
      const total = (overrides.wish_reports as number) ?? 6
      return { data: total > 0 ? [{ id: "m1", total_count: total }] : [] }
    }
    if (call.target === "evidence_reports") return { count: (overrides.evidence_reports as number) ?? 1 }
    if (call.target === "receiving_accounts") return { count: (overrides.receiving_accounts as number) ?? 7 }
    if (call.target === "account_swap_requests") return { count: (overrides.account_swap_requests as number) ?? 2 }
    if (call.target === "statement_import_rows") return { count: (overrides.statement_import_rows as number) ?? 8 }
    if (call.target === "bank_transactions") {
      const dir = op(call, "eq")?.[1]
      if (dir === "out") return { count: (overrides.pending_refunds as number) ?? 3 }
      const select = String(op(call, "select")?.[0] ?? "")
      if (select.includes("inbound_explanation_returns!inner")) {
        return { count: (overrides.unmatched_returned as number) ?? 2 }
      }
      return { count: (overrides.unmatched_open as number) ?? 9 }
    }
    if (call.target === "parked_inbound_events") return { count: (overrides.parked_inbound_events as number) ?? 1 }
    if (call.target === "campaign_sponsor_matches") {
      return { count: (overrides.pending_sponsor_matches as number) ?? 2 }
    }
    if (call.target === "outbox") {
      const status = op(call, "eq")?.[1]
      if (status === "dead") return { count: (overrides.outbox_dead as number) ?? 2 }
      return { count: (overrides.outbox_held as number) ?? 4 }
    }
    return undefined
  }
}

beforeEach(() => {
  cachedState.dbCalls.length = 0
  cachedState.outboxCalls.length = 0
  cachedState.dbServiceError = null
  dbAsMock.mockClear()
  dbServiceMock.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("admin-queues (DOS/Give#380)", () => {
  describe("strict role isolation and dbService boundary", () => {
    it("executes ZERO queries on db and never invokes getOutboxDb for non-staff callers", async () => {
      const { db, calls } = makeDb(allCountsHandler())
      const { db: outboxDb, calls: outboxCalls } = makeDb(allCountsHandler())
      const getOutboxDb = vi.fn(() => outboxDb)

      const counts = await getAdminQueueCounts(db, { moderates: false, finance: false, admin: false }, { getOutboxDb })

      expect(counts).toEqual(EMPTY_ADMIN_QUEUE_COUNTS)
      expect(calls).toHaveLength(0)
      expect(getOutboxDb).not.toHaveBeenCalled()
      expect(outboxCalls).toHaveLength(0)
    })

    it("executes ONLY moderation queries on db for moderator-only callers and never touches finance tables or getOutboxDb", async () => {
      const { db, calls } = makeDb(allCountsHandler())
      const { db: outboxDb, calls: outboxCalls } = makeDb(allCountsHandler())
      const getOutboxDb = vi.fn(() => outboxDb)

      const counts = await getAdminQueueCounts(db, { moderates: true, finance: false, admin: false }, { getOutboxDb })

      expect(counts).toEqual({
        ...EMPTY_ADMIN_QUEUE_COUNTS,
        reviewCampaigns: 2,
        waitingForAccount: 1,
        recoveryCampaigns: 2,
        pendingOrganizers: 3,
        campaignReports: 4,
        commentReports: 5,
        wishReports: 6,
        evidenceReports: 1,
      })

      const targets = new Set(calls.map((c) => c.target))
      expect(targets).toEqual(
        new Set([
          "campaigns",
          "rpc:campaigns_waiting_for_account",
          "rpc:campaigns_needing_recovery",
          "organizers",
          "campaign_reports",
          "rpc:list_comment_reports",
          "rpc:list_reported_contribution_messages",
          "evidence_reports",
        ])
      )
      expect(getOutboxDb).not.toHaveBeenCalled()
      expect(outboxCalls).toHaveLength(0)

      // Organizers PK is `user_id` (not `id`) and excludes already-rejected rows.
      const orgCall = calls.find((c) => c.target === "organizers")
      expect(op(orgCall, "select")).toEqual(["user_id", { count: "exact", head: true }])
      expect(op(orgCall, "in")).toEqual(["verification_status", ["pending", "unverified"]])

      // Campaign reports include both open & awaiting_organizer; evidence reports filter resolution IS NULL.
      const reportCall = calls.find((c) => c.target === "campaign_reports")
      expect(op(reportCall, "in")).toEqual(["status", ["open", "awaiting_organizer"]])
      const evidenceCall = calls.find((c) => c.target === "evidence_reports")
      expect(op(evidenceCall, "is")).toEqual(["resolution", null])
    })

    it("executes ONLY finance queries on db for finance-only callers and never touches moderation tables or getOutboxDb", async () => {
      const { db, calls } = makeDb(allCountsHandler())
      const { db: outboxDb, calls: outboxCalls } = makeDb(allCountsHandler())
      const getOutboxDb = vi.fn(() => outboxDb)

      const counts = await getAdminQueueCounts(db, { moderates: false, finance: true, admin: false }, { getOutboxDb })

      expect(counts).toEqual({
        ...EMPTY_ADMIN_QUEUE_COUNTS,
        pendingAccounts: 7,
        pendingAccountSwaps: 2,
        ambiguousStatementRows: 8,
        unmatchedTransactions: 11, // 9 open + 2 returned
        pendingRefunds: 3,
        parkedInboundEvents: 1,
        pendingSponsorMatches: 2,
      })

      const targets = new Set(calls.map((c) => c.target))
      expect(targets).toEqual(
        new Set([
          "receiving_accounts",
          "account_swap_requests",
          "statement_import_rows",
          "bank_transactions",
          "parked_inbound_events",
          "campaign_sponsor_matches",
        ])
      )
      expect(getOutboxDb).not.toHaveBeenCalled()
      expect(outboxCalls).toHaveLength(0)

      // Verify exact filters on bank_transactions (2 disjoint unmatched IN queries + 1 refund OUT query).
      const bankCalls = calls.filter((c) => c.target === "bank_transactions")
      expect(bankCalls).toHaveLength(3)
      for (const bankCall of bankCalls) {
        expect(op(bankCall, "select")?.[1]).toEqual({ count: "exact", head: true })
        expect(op(bankCall, "not")).toEqual(["campaign_id", "is", null])
      }
      const outCall = bankCalls.find((c) => op(c, "eq")?.[1] === "out")
      expect(String(op(outCall, "select")?.[0])).toContain("returned_transfers!original_transaction_id(linked_at)")
    })

    it("keeps moderation & finance strictly on db while querying ONLY outbox via getOutboxDb when admin === true", async () => {
      const { db, calls } = makeDb(allCountsHandler())
      const { db: outboxDb, calls: outboxCalls } = makeDb(allCountsHandler())
      const getOutboxDb = vi.fn(() => outboxDb)

      const counts = await getAdminQueueCounts(db, { moderates: true, finance: true, admin: true }, { getOutboxDb })

      expect(counts.heldOrDeadEmails).toBe(6) // 2 dead + 4 THROTTLE:% held
      expect(getOutboxDb).toHaveBeenCalledTimes(1)
      expect(calls.some((c) => c.target === "outbox")).toBe(false)
      expect(outboxCalls.map((c) => c.target)).toEqual(["outbox", "outbox"])

      const deadCall = outboxCalls.find((c) => op(c, "eq")?.[1] === "dead")
      const heldCall = outboxCalls.find((c) => op(c, "eq")?.[1] === "pending")
      expect(op(deadCall, "select")).toEqual(["id", { count: "exact", head: true }])
      expect(op(heldCall, "select")).toEqual(["id", { count: "exact", head: true }])
      expect(op(heldCall, "like")).toEqual(["last_error", `${THROTTLE_HOLD_PREFIX}%`])
    })

    it("returns null for heldOrDeadEmails when admin === true but getOutboxDb is omitted", async () => {
      const { db, calls } = makeDb(allCountsHandler())

      const counts = await getAdminQueueCounts(db, { moderates: false, finance: false, admin: true })

      expect(counts).toEqual(EMPTY_ADMIN_QUEUE_COUNTS)
      expect(calls).toHaveLength(0)
    })
  })

  describe("getCachedAdminRoles & getCachedAdminQueueCounts (internal role enforcement + lazy dbService)", () => {
    function setupCachedRoles(roles: { moderates: boolean; finance: boolean; admin: boolean }) {
      const base = allCountsHandler()
      cachedState.dbHandler = (call) => {
        if (call.target === "rpc:is_admin") {
          const pRoles = (op(call, "args")?.[0] as { p_roles: readonly string[] } | undefined)?.p_roles ?? []
          if (pRoles === MODERATION_ROLES || pRoles.includes("moderator")) return { data: roles.moderates }
          if (pRoles === FINANCE_ROLES || pRoles.includes("finance")) return { data: roles.finance }
          return { data: roles.admin }
        }
        return base(call)
      }
      cachedState.outboxHandler = base
    }

    it("derives roles internally via isStaff and NEVER calls dbService when admin is false", async () => {
      const cases = [
        { moderates: false, finance: false, admin: false },
        { moderates: true, finance: false, admin: false },
        { moderates: false, finance: true, admin: false },
        { moderates: true, finance: true, admin: false },
      ]

      for (const roleSet of cases) {
        cachedState.dbCalls.length = 0
        cachedState.outboxCalls.length = 0
        dbServiceMock.mockClear()
        setupCachedRoles(roleSet)

        const resolvedRoles = await getCachedAdminRoles("caller-token")
        expect(resolvedRoles).toEqual(roleSet)

        const counts = await getCachedAdminQueueCounts("caller-token")
        expect(counts.heldOrDeadEmails).toBeNull()
        expect(dbServiceMock).not.toHaveBeenCalled()
        expect(cachedState.outboxCalls).toHaveLength(0)
      }
    })

    it("isolates a synchronous dbService() throw inside Promise.allSettled to heldOrDeadEmails: null while returning all 14 other queues", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
      setupCachedRoles({ moderates: true, finance: true, admin: true })
      cachedState.dbServiceError = new Error("Missing SUPABASE_SERVICE_ROLE_KEY")

      const counts = await getCachedAdminQueueCounts("admin-token")

      expect(dbServiceMock).toHaveBeenCalledTimes(1)
      expect(counts).toEqual({
        reviewCampaigns: 2,
        waitingForAccount: 1,
        recoveryCampaigns: 2,
        pendingOrganizers: 3,
        campaignReports: 4,
        commentReports: 5,
        wishReports: 6,
        evidenceReports: 1,
        pendingAccounts: 7,
        pendingAccountSwaps: 2,
        ambiguousStatementRows: 8,
        unmatchedTransactions: 11,
        pendingRefunds: 3,
        parkedInboundEvents: 1,
        pendingSponsorMatches: 2,
        heldOrDeadEmails: null,
      })
      expect(errorSpy).toHaveBeenCalledWith(
        'admin queue count "heldOrDeadEmails" failed',
        "unknown",
        "Missing SUPABASE_SERVICE_ROLE_KEY"
      )
    })
  })

  describe("fail-isolation and precomputed counts", () => {
    it("isolates individual table/RPC errors to null without failing sibling queues", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
      const base = allCountsHandler()
      const { db } = makeDb((call) => {
        if (call.target === "evidence_reports") {
          return { error: { code: "42501", message: "permission denied" } }
        }
        if (call.target === "statement_import_rows") {
          return { count: null }
        }
        return base(call)
      })
      const { db: outboxDb } = makeDb((call) => {
        if (op(call, "eq")?.[1] === "pending") {
          return { error: { code: "57014", message: "statement timeout" } }
        }
        return base(call)
      })

      const counts = await getAdminQueueCounts(
        db,
        { moderates: true, finance: true, admin: true },
        { getOutboxDb: () => outboxDb }
      )

      expect(counts.evidenceReports).toBeNull()
      expect(counts.ambiguousStatementRows).toBeNull()
      // Half of a 2-query sum failing degrades the whole queue cleanly to null.
      expect(counts.heldOrDeadEmails).toBeNull()
      // Sibling queues stay exact.
      expect(counts.reviewCampaigns).toBe(2)
      expect(counts.pendingAccounts).toBe(7)
      expect(counts.unmatchedTransactions).toBe(11)
      expect(errorSpy).toHaveBeenCalledTimes(3)
    })

    it("reuses precomputed counts and skips redundant queries", async () => {
      const { db, calls } = makeDb(allCountsHandler())

      const counts = await getAdminQueueCounts(
        db,
        { moderates: true, finance: false, admin: false },
        {
          precomputed: {
            reviewCampaigns: 12,
            waitingForAccount: null,
            recoveryCampaigns: 0,
          },
        }
      )

      expect(counts.reviewCampaigns).toBe(12)
      expect(counts.waitingForAccount).toBeNull()
      expect(counts.recoveryCampaigns).toBe(0)
      expect(counts.pendingOrganizers).toBe(3)
      expect(calls.some((c) => c.target === "campaigns")).toBe(false)
      expect(calls.some((c) => c.target === "rpc:campaigns_waiting_for_account")).toBe(false)
      expect(calls.some((c) => c.target === "rpc:campaigns_needing_recovery")).toBe(false)
    })
  })

  describe("formatQueueBadge, sumAvailable and buildAdminTriageSummary", () => {
    it("formats positive integers and caps > 99 as 99+", () => {
      expect(formatQueueBadge(null)).toBeNull()
      expect(formatQueueBadge(undefined)).toBeNull()
      expect(formatQueueBadge(Number.NaN)).toBeNull()
      expect(formatQueueBadge(-1)).toBeNull()
      expect(formatQueueBadge(0)).toBeNull()
      expect(formatQueueBadge(1)).toBe("1")
      expect(formatQueueBadge(99)).toBe("99")
      expect(formatQueueBadge(100)).toBe("99+")
      expect(formatQueueBadge(250)).toBe("99+")
    })

    it("sums available non-negative numbers and returns null when all are unavailable", () => {
      expect(sumAvailable(null, undefined)).toBeNull()
      expect(sumAvailable(0, null)).toBe(0)
      expect(sumAvailable(2, null, 3, 0)).toBe(5)
    })

    it("builds role-scoped non-zero triage items and counts only in-scope failures", () => {
      const counts: AdminQueueCounts = {
        ...EMPTY_ADMIN_QUEUE_COUNTS,
        reviewCampaigns: 3,
        waitingForAccount: 0,
        recoveryCampaigns: null, // failed in moderation scope
        pendingOrganizers: 1,
        campaignReports: 0,
        commentReports: 2,
        wishReports: 0,
        evidenceReports: 0,
        pendingAccounts: 5,
        pendingAccountSwaps: 0,
        ambiguousStatementRows: 0,
        unmatchedTransactions: 0,
        pendingRefunds: 0,
        parkedInboundEvents: 0,
        pendingSponsorMatches: 0,
        heldOrDeadEmails: 4,
      }

      const modOnly = buildAdminTriageSummary(counts, { moderates: true, finance: false, admin: false })
      expect(modOnly.failedCount).toBe(1)
      expect(modOnly.items.map((i) => ({ id: i.id, href: i.href, count: i.count }))).toEqual([
        { id: "reviewCampaigns", href: "#queue", count: 3 },
        { id: "pendingOrganizers", href: "#organizers", count: 1 },
        { id: "commentReports", href: "/admin/reports/comments", count: 2 },
      ])

      const fullAdmin = buildAdminTriageSummary(counts, { moderates: true, finance: true, admin: true })
      expect(fullAdmin.failedCount).toBe(1)
      expect(fullAdmin.items.map((i) => i.id)).toEqual([
        "reviewCampaigns",
        "pendingOrganizers",
        "commentReports",
        "pendingAccounts",
        "heldOrDeadEmails",
      ])
    })
  })
})
