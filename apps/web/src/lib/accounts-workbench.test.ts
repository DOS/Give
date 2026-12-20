import { describe, expect, it } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import type { Db } from "./campaigns"

function asDb(handler: Handler, log: Call[] = []): Db {
  return fakeDb(handler, log) as unknown as Db
}

import {
  ACCOUNTS_AUDIT_CSV_HEADERS,
  ACCOUNTS_MAX_ROWS,
  accountsExportFilename,
  accountsExportHref,
  accountsWorkbenchHref,
  buildAccountsAuditCsv,
  buildAccountWorkbenchItems,
  buildDecree93ReadinessChecklist,
  CAMPAIGNS_MAX_ROWS,
  DEFAULT_ACCOUNTS_FILTERS,
  enrichSwapRequests,
  evaluateLegalNameParity,
  evaluateReleaseReadiness,
  EXPORT_ACCOUNT_COLUMNS,
  EXPORT_SWAP_COLUMNS,
  fetchAccountsExportData,
  fetchAccountsWorkbenchData,
  filterAccountWorkbenchItems,
  hasActiveAccountsFilters,
  parseAccountsWorkbenchFilters,
  summarizeAccountsWorkbench,
  SWAPS_MAX_ROWS,
  WORKBENCH_ACCOUNT_COLUMNS,
  WORKBENCH_CAMPAIGN_COLUMNS,
  WORKBENCH_ORGANIZER_COLUMNS,
  WORKBENCH_SWAP_COLUMNS,
  type WorkbenchAccountRecord,
  type WorkbenchCampaign,
  type WorkbenchOrganizer,
  type WorkbenchSwapRecord,
} from "./accounts-workbench"

const USER = "11111111-1111-4111-8111-111111111111"
const ACC_1 = "44444444-4444-4444-8444-444444444441"
const ACC_2 = "44444444-4444-4444-8444-444444444442"
const ACC_3 = "44444444-4444-4444-8444-444444444443"
const CAMP_LIVE = "22222222-2222-4222-8222-222222222221"
const CAMP_DRAFT = "22222222-2222-4222-8222-222222222222"
const CAMP_CLOSED = "22222222-2222-4222-8222-222222222223"
const BIND_ACTIVE = "55555555-5555-4555-8555-555555555551"
const BIND_OLD = "55555555-5555-4555-8555-555555555552"
const SWAP_1 = "66666666-6666-4666-8666-666666666661"

function makeOrganizer(overrides: Partial<WorkbenchOrganizer> = {}): WorkbenchOrganizer {
  return {
    user_id: USER,
    kind: "individual",
    legal_name: "Nguyễn Thị Đào",
    display_name: "Quỹ Minh Bạch",
    verification_status: "verified",
    verified_at: "2026-10-01T00:00:00.000Z",
    created_at: "2026-09-15T00:00:00.000Z",
    ...overrides,
  }
}

function makeAccount(overrides: Partial<WorkbenchAccountRecord> = {}): WorkbenchAccountRecord {
  return {
    id: ACC_1,
    owner_user_id: USER,
    channel: "statement_import",
    bank_bin: "970436",
    account_number: "0011012345678",
    account_name: "NGUYEN THI DAO",
    account_kind: "transparent_charity",
    public_statement_url: "https://thiennguyen.app/user/dao",
    verification_status: "verified",
    verification_code: "GVVERIFY123",
    review_note: null,
    verified_at: "2026-10-10T02:00:00.000Z",
    created_at: "2026-10-05T02:00:00.000Z",
    updated_at: "2026-10-10T02:00:00.000Z",
    bindings: [],
    ...overrides,
  }
}

function makeCampaign(overrides: Partial<WorkbenchCampaign> = {}): WorkbenchCampaign {
  return {
    id: CAMP_LIVE,
    slug: "bua-trua-cho-em",
    title: "Bữa trưa cho em",
    type: "give",
    status: "live",
    ends_at: "2027-01-15T00:00:00.000Z",
    outcome_at: null,
    payments_stopped_at: null,
    created_at: "2026-10-01T00:00:00.000Z",
    ...overrides,
  }
}

function makeSwap(overrides: Partial<WorkbenchSwapRecord> = {}): WorkbenchSwapRecord {
  return {
    id: SWAP_1,
    campaign_id: CAMP_LIVE,
    old_binding_id: BIND_ACTIVE,
    new_receiving_account_id: ACC_2,
    new_binding_id: null,
    status: "pending",
    decided_at: null,
    created_at: "2026-11-15T03:00:00.000Z",
    reason: "Ngân hàng tạm bảo trì tài khoản cũ",
    decision_note: null,
    public_note: null,
    ...overrides,
  }
}

describe("accounts-workbench filters and URL builders", () => {
  it("parses valid allowlisted query params and strips unknown/malicious values", () => {
    expect(parseAccountsWorkbenchFilters({})).toEqual(DEFAULT_ACCOUNTS_FILTERS)
    expect(
      parseAccountsWorkbenchFilters({
        status: "verified",
        binding: "bound",
        bank: "970436",
      })
    ).toEqual({
      status: "verified",
      binding: "bound",
      bank: "970436",
    })

    // Array params take first element, uppercase status/binding normalized, invalid bank rejected
    expect(
      parseAccountsWorkbenchFilters({
        status: ["PENDING", "verified"],
        binding: ["RELEASED_HISTORY"],
        bank: ["000000; DROP TABLE"],
      })
    ).toEqual({
      status: "pending",
      binding: "released_history",
      bank: "all",
    })

    expect(
      parseAccountsWorkbenchFilters({
        status: "unknown",
        binding: "bogus",
        bank: "not-a-bin",
      })
    ).toEqual(DEFAULT_ACCOUNTS_FILTERS)
  })

  it("builds clean /quan-ly/tai-khoan reset href and export href/filename", () => {
    expect(hasActiveAccountsFilters(DEFAULT_ACCOUNTS_FILTERS)).toBe(false)
    expect(accountsWorkbenchHref()).toBe("/quan-ly/tai-khoan")
    expect(accountsWorkbenchHref({ status: "all", binding: "all", bank: "all" })).toBe("/quan-ly/tai-khoan")
    expect(accountsExportHref()).toBe("/quan-ly/tai-khoan/export")
    expect(accountsExportFilename(DEFAULT_ACCOUNTS_FILTERS)).toBe("give-tai-khoan-nhan-tien.csv")

    const active = { status: "verified" as const, binding: "available" as const, bank: "970436" }
    expect(hasActiveAccountsFilters(active)).toBe(true)
    expect(accountsWorkbenchHref(active)).toBe("/quan-ly/tai-khoan?status=verified&binding=available&bank=970436")
    expect(accountsExportHref(active)).toBe("/quan-ly/tai-khoan/export?status=verified&binding=available&bank=970436")
    expect(accountsExportFilename(active)).toBe("give-tai-khoan-nhan-tien-verified-available-vietcombank.csv")
  })
})

describe("evaluateLegalNameParity (advisory Decree 93 check)", () => {
  it("handles Vietnamese diacritics, đ/Đ, case, punctuation, and extra whitespace honestly", () => {
    const normalized = evaluateLegalNameParity("  nguyen   thi   dao  ", "Nguyễn Thị Đào")
    expect(normalized.status).toBe("normalized_match")
    expect(normalized.isParityOk).toBe(true)
    expect(normalized.normalizedAccountName).toBe("NGUYEN THI DAO")
    expect(normalized.normalizedLegalName).toBe("NGUYEN THI DAO")
    expect(normalized.label).toContain("tham khảo")
    expect(normalized.detail).toContain("không thay thế xác minh pháp lý")

    const exact = evaluateLegalNameParity("NGUYEN THI DAO", "nguyen thi dao")
    expect(exact.status).toBe("exact_match")
    expect(exact.isParityOk).toBe(true)
    expect(exact.label).toContain("tham khảo")

    const dBar = evaluateLegalNameParity("DOAN DUC DUNG", "Đoàn Đức Dũng")
    expect(dBar.status).toBe("normalized_match")
    expect(dBar.isParityOk).toBe(true)
  })

  it("flags mismatches, missing names, and marks crypto wallets as not applicable", () => {
    const mismatch = evaluateLegalNameParity("TRAN VAN B", "Nguyễn Thị Đào")
    expect(mismatch.status).toBe("mismatch")
    expect(mismatch.isParityOk).toBe(false)
    expect(mismatch.label).toBe("Chưa khớp tên pháp lý")

    const missing = evaluateLegalNameParity("", "Nguyễn Thị Đào")
    expect(missing.status).toBe("missing")
    expect(missing.isParityOk).toBe(false)

    const crypto = evaluateLegalNameParity(null, "Nguyễn Thị Đào", "crypto")
    expect(crypto.status).toBe("not_applicable")
    expect(crypto.isParityOk).toBe(true)
  })
})

describe("evaluateReleaseReadiness", () => {
  it("distinguishes unbound, draft, changes_requested, ended, and locked active campaigns", () => {
    expect(evaluateReleaseReadiness(null).state).toBe("unbound")
    expect(evaluateReleaseReadiness(null).canRequestRelease).toBe(false)

    const base = {
      id: BIND_ACTIVE,
      campaign_id: CAMP_LIVE,
      campaignTitle: "Test",
      campaignSlug: "test",
      campaignType: "give" as const,
      bound_at: "2026-10-12T00:00:00.000Z",
      released_at: null,
    }

    const draft = evaluateReleaseReadiness({ ...base, campaignStatus: "draft" })
    expect(draft.state).toBe("releasable_immediately")
    expect(draft.canRequestRelease).toBe(true)

    const changes = evaluateReleaseReadiness({ ...base, campaignStatus: "changes_requested" })
    expect(changes.state).toBe("releasable_if_no_tx")
    expect(changes.canRequestRelease).toBe(true)

    const closed = evaluateReleaseReadiness({ ...base, campaignStatus: "closed" })
    expect(closed.state).toBe("releasable_on_terms")
    expect(closed.canRequestRelease).toBe(true)

    const live = evaluateReleaseReadiness({ ...base, campaignStatus: "live" })
    expect(live.state).toBe("locked_active_campaign")
    expect(live.canRequestRelease).toBe(false)
  })
})

describe("workbench items, filtering, swaps, summary & readiness checklist", () => {
  const organizer = makeOrganizer()
  const campaigns = [
    makeCampaign({ id: CAMP_LIVE, title: "Bữa trưa cho em", status: "live" }),
    makeCampaign({ id: CAMP_DRAFT, title: "Bản nháp học bổng", status: "draft" }),
    makeCampaign({ id: CAMP_CLOSED, title: "Mùa đông ấm 2025", status: "closed" }),
  ]
  const campaignById = new Map(campaigns.map((c) => [c.id, c]))

  const accounts: WorkbenchAccountRecord[] = [
    makeAccount({
      id: ACC_1,
      bank_bin: "970436",
      account_number: "0011012345678",
      account_name: "NGUYEN THI DAO",
      verification_status: "verified",
      bindings: [
        { id: BIND_ACTIVE, campaign_id: CAMP_LIVE, bound_at: "2026-10-12T00:00:00.000Z", released_at: null },
        {
          id: BIND_OLD,
          campaign_id: CAMP_CLOSED,
          bound_at: "2025-11-01T00:00:00.000Z",
          released_at: "2026-02-01T00:00:00.000Z",
        },
      ],
    }),
    makeAccount({
      id: ACC_2,
      bank_bin: "970422",
      account_number: "998877665544",
      account_name: "NGUYEN THI DAO",
      account_kind: "standard",
      public_statement_url: null,
      verification_status: "verified",
      bindings: [],
    }),
    makeAccount({
      id: ACC_3,
      bank_bin: "970416",
      account_number: "12345678",
      account_name: "NGUYEN VAN KHAC",
      account_kind: "standard",
      public_statement_url: null,
      verification_status: "pending",
      verified_at: null,
      bindings: [],
    }),
  ]

  const swaps = [makeSwap()]

  it("enriches bindings, swaps, multi-facet filters, summary, and Decree 93 checklist", () => {
    const enrichedSwaps = enrichSwapRequests(swaps, accounts, campaignById)
    expect(enrichedSwaps).toHaveLength(1)
    expect(enrichedSwaps[0].oldAccountId).toBe(ACC_1)
    expect(enrichedSwaps[0].oldAccountLabel).toBe("Vietcombank •••• 5678")
    expect(enrichedSwaps[0].newAccountLabel).toBe("MBBank •••• 5544")
    expect(enrichedSwaps[0].statusLabel).toBe("Chờ tài chính duyệt")

    const items = buildAccountWorkbenchItems(accounts, organizer, campaignById, enrichedSwaps)
    expect(items[0].activeBinding?.campaignTitle).toBe("Bữa trưa cho em")
    expect(items[0].historicalBindings).toHaveLength(1)
    expect(items[0].historicalBindings[0].campaignTitle).toBe("Mùa đông ấm 2025")
    expect(items[0].operationalState).toBe("bound_active")
    expect(items[0].pendingSwapCount).toBe(1)

    expect(items[1].canBind).toBe(true)
    expect(items[1].operationalState).toBe("ready_to_bind")
    expect(items[1].pendingSwapCount).toBe(1)

    expect(items[2].legalNameParity.status).toBe("mismatch")
    expect(items[2].operationalState).toBe("awaiting_verification")

    expect(filterAccountWorkbenchItems(items, { status: "verified", binding: "all", bank: "all" })).toHaveLength(2)
    expect(filterAccountWorkbenchItems(items, { status: "all", binding: "bound", bank: "all" })).toHaveLength(1)
    expect(filterAccountWorkbenchItems(items, { status: "all", binding: "available", bank: "all" })).toHaveLength(1)
    expect(
      filterAccountWorkbenchItems(items, { status: "all", binding: "released_history", bank: "all" })
    ).toHaveLength(1)
    expect(filterAccountWorkbenchItems(items, { status: "all", binding: "all", bank: "970422" })).toHaveLength(1)

    const summary = summarizeAccountsWorkbench(items, enrichedSwaps)
    expect(summary.totalAccounts).toBe(3)
    expect(summary.verifiedCount).toBe(2)
    expect(summary.pendingCount).toBe(1)
    expect(summary.pendingSlotsRemaining).toBe(2)
    expect(summary.boundActiveCount).toBe(1)
    expect(summary.readyToBindCount).toBe(1)
    expect(summary.releasedHistoryAccountCount).toBe(1)
    expect(summary.parityMismatchCount).toBe(1)
    expect(summary.pendingSwapCount).toBe(1)
    expect(summary.distinctBankCount).toBe(3)

    const checklist = buildDecree93ReadinessChecklist(organizer, summary)
    expect(checklist.find((c) => c.id === "organizer_identity")?.tone).toBe("pass")
    expect(checklist.find((c) => c.id === "legal_name_parity")?.tone).toBe("danger")
    expect(checklist.find((c) => c.id === "binding_swap_lifecycle")?.tone).toBe("warning")
  })

  it("marks bound verified account as bound_blocked when organizer legal name drifts", () => {
    const driftedOrganizer = makeOrganizer({ legal_name: "Lê Minh Hoàng" })
    const items = buildAccountWorkbenchItems([accounts[0]], driftedOrganizer, campaignById, [])
    expect(items[0].operationalState).toBe("bound_blocked")
    expect(items[0].unusableReason).toContain("không còn trùng tên pháp lý")
    const summary = summarizeAccountsWorkbench(items, [])
    expect(summary.boundBlockedCount).toBe(1)
    const checklist = buildDecree93ReadinessChecklist(driftedOrganizer, summary)
    expect(checklist.find((c) => c.id === "binding_swap_lifecycle")?.tone).toBe("danger")
  })
})

describe("fetchAccountsWorkbenchData & fetchAccountsExportData", () => {
  it("strictly scopes every query to userId with explicit column lists and omits sensitive columns on export", async () => {
    const calls: Call[] = []
    const db = asDb((call) => {
      if (call.target === "organizers") return { data: makeOrganizer() }
      if (call.target === "receiving_accounts") return { data: [makeAccount()] }
      if (call.target === "rpc:managed_campaigns") return { data: [makeCampaign()] }
      if (call.target === "account_swap_requests") return { data: [makeSwap()] }
      return { data: [] }
    }, calls)

    const wb = await fetchAccountsWorkbenchData(db, USER)
    expect(wb.organizer?.user_id).toBe(USER)
    expect(wb.accounts).toHaveLength(1)
    expect(wb.campaigns).toHaveLength(1)
    expect(wb.swaps).toHaveLength(1)
    expect(wb.isTruncated).toBe(false)

    const orgCall = calls.find((c) => c.target === "organizers")!
    expect(op(orgCall, "select")?.[0]).toBe(WORKBENCH_ORGANIZER_COLUMNS)
    expect(String(op(orgCall, "select")?.[0])).not.toContain("*")
    expect(String(op(orgCall, "select")?.[0])).not.toContain("phone")
    expect(orgCall.ops).toContainEqual(["eq", "user_id", USER])

    const accCall = calls.find((c) => c.target === "receiving_accounts")!
    expect(op(accCall, "select")?.[0]).toBe(WORKBENCH_ACCOUNT_COLUMNS)
    expect(accCall.ops).toContainEqual(["eq", "owner_user_id", USER])

    const campCall = calls.find((c) => c.target === "rpc:managed_campaigns")!
    expect(op(campCall, "select")?.[0]).toBe(WORKBENCH_CAMPAIGN_COLUMNS)
    expect(String(op(campCall, "select")?.[0])).not.toContain("organizer_id")
    expect(String(op(campCall, "select")?.[0])).not.toContain("review_note")
    expect(campCall.ops).toContainEqual(["eq", "organizer_id", USER])

    const swapCall = calls.find((c) => c.target === "account_swap_requests")!
    expect(op(swapCall, "select")?.[0]).toBe(WORKBENCH_SWAP_COLUMNS)
    expect(swapCall.ops).toContainEqual(["in", "campaign_id", [CAMP_LIVE]])

    // Export loader strictly omits verification_code, review_note, owner_user_id, reason, decision_note
    const exportCalls: Call[] = []
    const exportDb = asDb((call) => {
      if (call.target === "organizers") return { data: makeOrganizer() }
      if (call.target === "receiving_accounts") return { data: [makeAccount()] }
      if (call.target === "rpc:managed_campaigns") return { data: [makeCampaign()] }
      if (call.target === "account_swap_requests") return { data: [makeSwap()] }
      return { data: [] }
    }, exportCalls)

    await fetchAccountsExportData(exportDb, USER)
    const expAccSelect = String(
      op(
        exportCalls.find((c) => c.target === "receiving_accounts")!,
        "select"
      )?.[0]
    )
    expect(expAccSelect).toBe(EXPORT_ACCOUNT_COLUMNS)
    for (const forbidden of ["*", "owner_user_id", "verification_code", "review_note", "organizer_id"]) {
      expect(expAccSelect).not.toContain(forbidden)
    }

    const expSwapSelect = String(
      op(
        exportCalls.find((c) => c.target === "account_swap_requests")!,
        "select"
      )?.[0]
    )
    expect(expSwapSelect).toBe(EXPORT_SWAP_COLUMNS)
    for (const forbidden of ["*", "reason", "decision_note", "public_note"]) {
      expect(expSwapSelect).not.toContain(forbidden)
    }
  })

  it("short-circuits without reading accounts/campaigns/swaps when caller has no organizer profile", async () => {
    const calls: Call[] = []
    const db = asDb((call) => {
      if (call.target === "organizers") return { data: null }
      return { data: [] }
    }, calls)

    const res = await fetchAccountsWorkbenchData(db, USER)
    expect(res.organizer).toBeNull()
    expect(res.accounts).toEqual([])
    expect(res.isTruncated).toBe(false)
    expect(calls.map((c) => c.target)).toEqual(["organizers"])
  })

  it("fails closed by throwing on any DB/RPC error across organizers, accounts, campaigns, or swaps", async () => {
    for (const failingTarget of [
      "organizers",
      "receiving_accounts",
      "rpc:managed_campaigns",
      "account_swap_requests",
    ]) {
      const db = asDb((call) => {
        if (call.target === failingTarget) return { error: { code: "57014", message: "db failure" } }
        if (call.target === "organizers") return { data: makeOrganizer() }
        if (call.target === "receiving_accounts") return { data: [makeAccount()] }
        if (call.target === "rpc:managed_campaigns") return { data: [makeCampaign()] }
        return { data: [] }
      })
      await expect(fetchAccountsWorkbenchData(db, USER)).rejects.toMatchObject({ code: "57014" })
    }
  })

  it("reports exact cap boundary truncation accurately for accounts, campaigns, and swaps", async () => {
    const makeDbWithCounts = (accCount: number, campCount: number, swapCount: number) =>
      asDb((call) => {
        if (call.target === "organizers") return { data: makeOrganizer() }
        if (call.target === "receiving_accounts") {
          return {
            data: Array.from({ length: accCount }, (_, i) =>
              makeAccount({ id: `44444444-4444-4444-8444-${String(i).padStart(12, "0")}` })
            ),
          }
        }
        if (call.target === "rpc:managed_campaigns") {
          return {
            data: Array.from({ length: campCount }, (_, i) =>
              makeCampaign({ id: `22222222-2222-4222-8222-${String(i).padStart(12, "0")}` })
            ),
          }
        }
        if (call.target === "account_swap_requests") {
          return {
            data: Array.from({ length: swapCount }, (_, i) =>
              makeSwap({
                id: `66666666-6666-4666-8666-${String(i).padStart(12, "0")}`,
                campaign_id: `22222222-2222-4222-8222-000000000000`,
              })
            ),
          }
        }
        return { data: [] }
      })

    const exactAcc = await fetchAccountsWorkbenchData(makeDbWithCounts(ACCOUNTS_MAX_ROWS, 1, 0), USER)
    expect(exactAcc.accounts).toHaveLength(ACCOUNTS_MAX_ROWS)
    expect(exactAcc.isTruncated).toBe(false)

    const overAcc = await fetchAccountsWorkbenchData(makeDbWithCounts(ACCOUNTS_MAX_ROWS + 1, 1, 0), USER)
    expect(overAcc.accounts).toHaveLength(ACCOUNTS_MAX_ROWS)
    expect(overAcc.truncationFlags.accounts).toBe(true)
    expect(overAcc.isTruncated).toBe(true)

    const exactCamp = await fetchAccountsWorkbenchData(makeDbWithCounts(1, CAMPAIGNS_MAX_ROWS, 0), USER)
    expect(exactCamp.campaigns).toHaveLength(CAMPAIGNS_MAX_ROWS)
    expect(exactCamp.isTruncated).toBe(false)

    const overCamp = await fetchAccountsWorkbenchData(makeDbWithCounts(1, CAMPAIGNS_MAX_ROWS + 1, 0), USER)
    expect(overCamp.campaigns).toHaveLength(CAMPAIGNS_MAX_ROWS)
    expect(overCamp.truncationFlags.campaigns).toBe(true)
    expect(overCamp.isTruncated).toBe(true)

    const exactSwap = await fetchAccountsWorkbenchData(makeDbWithCounts(1, 1, SWAPS_MAX_ROWS), USER)
    expect(exactSwap.swaps).toHaveLength(SWAPS_MAX_ROWS)
    expect(exactSwap.isTruncated).toBe(false)

    const overSwap = await fetchAccountsWorkbenchData(makeDbWithCounts(1, 1, SWAPS_MAX_ROWS + 1), USER)
    expect(overSwap.swaps).toHaveLength(SWAPS_MAX_ROWS)
    expect(overSwap.truncationFlags.swaps).toBe(true)
    expect(overSwap.isTruncated).toBe(true)
  })
})

describe("buildAccountsAuditCsv", () => {
  it("emits UTF-8 BOM, masks account numbers, neutralizes DDE formulas, and leaks zero secrets", () => {
    const organizer = makeOrganizer()
    const campaign = makeCampaign({ title: '=HYPERLINK("https://evil.test","Click")' })
    const account = makeAccount({
      account_number: "987654321099",
      account_name: "\u200B+cmd|'/C calc'!A0",
      verification_code: "SECRET_VERIFY_TOKEN_999",
      review_note: "INTERNAL_REVIEW_NOTE_DO_NOT_LEAK",
      bindings: [{ id: BIND_ACTIVE, campaign_id: CAMP_LIVE, bound_at: "2026-10-12T00:00:00.000Z", released_at: null }],
    })
    const items = buildAccountWorkbenchItems([account], organizer, new Map([[CAMP_LIVE, campaign]]), [])
    const csv = buildAccountsAuditCsv(items)

    // UTF-8 BOM
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(ACCOUNTS_AUDIT_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(2)

    // Strictly masked account number; NEVER raw number or secrets
    expect(csv).toContain("•••• 1099")
    expect(csv).not.toContain("987654321099")
    expect(csv).not.toContain("SECRET_VERIFY_TOKEN_999")
    expect(csv).not.toContain("INTERNAL_REVIEW_NOTE_DO_NOT_LEAK")
    expect(csv).not.toContain(USER)

    // DDE neutralization on both direct '=' and ZWSP-prefixed '+'
    expect(csv).toContain("'=HYPERLINK(")
    expect(csv).toContain("'\u200B+cmd|'/C calc'!A0")
  })
})
