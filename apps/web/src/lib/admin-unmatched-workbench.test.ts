import { describe, expect, it, vi } from "vitest"

import {
  ADMIN_UNMATCHED_CSV_HEADERS,
  ADMIN_UNMATCHED_SCAN_LIMIT,
  adminUnmatchedExportFilename,
  adminUnmatchedExportHref,
  adminUnmatchedHref,
  buildAdminUnmatchedCsv,
  buildAdminUnmatchedItems,
  computeAdminUnmatchedSummary,
  countActiveAdminUnmatchedFilters,
  DEFAULT_ADMIN_UNMATCHED_FILTERS,
  fetchAdminRecentClearingActivity,
  fetchAdminUnmatchedWorkbench,
  filterAndSortAdminUnmatchedItems,
  formatReceivingAccountMeta,
  hasActiveAdminUnmatchedFilters,
  isAdminStaffStrict,
  isFinanceStaffStrict,
  paginateAdminUnmatchedItems,
  parseAdminUnmatchedFilters,
  sanitizeMaskedAccount,
  sanitizePiiText,
  type AdminUnmatchedItem,
  type ReceivingAccountMeta,
} from "./admin-unmatched-workbench"
import type { Db } from "./campaigns"
import { FINANCE_ROLES, type CampaignRef } from "./receiving-accounts"
import type { RefusalReason, UnattributedTransaction, UnmatchedRow } from "./reconciliation"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

function asDb(handler: Handler, calls?: Call[]): Db {
  return fakeDb(handler, calls) as unknown as Db
}

const ACC_VCB = "bbbbbbbb-0000-4000-8000-000000000001"
const ACC_TCB = "bbbbbbbb-0000-4000-8000-000000000002"
const CAMP_1 = "cccccccc-0000-4000-8000-000000000001"
const CAMP_2 = "cccccccc-0000-4000-8000-000000000002"
const ORG_1 = "11111111-1111-4111-8111-111111111111"
const ORG_2 = "22222222-2222-4222-8222-222222222222"

function makeUnmatchedRow(overrides: Partial<UnmatchedRow> & { id: string }): UnmatchedRow {
  return {
    campaign_id: CAMP_1,
    receiving_account_id: ACC_VCB,
    provider_tx_id: `FT-${overrides.id}`,
    asset: "VND",
    amount: 500_000,
    booked_at: "2026-11-16T03:00:00.000Z", // 2026-11-16 10:00 VN
    booked_date_only: false,
    description: "UNG HO CHIEN DICH",
    counterparty_name: "NGUYEN VAN A",
    counterparty_account_masked: "****1234",
    source: "statement_import",
    after_close: false,
    account_owner_id: ORG_1,
    binding_account_id: ACC_VCB,
    returned_explanation: null,
    ...overrides,
  }
}

function makeOrphanRow(
  overrides: Partial<UnattributedTransaction & { asset?: string | null }> & { id: string }
): UnattributedTransaction & { asset?: string | null } {
  return {
    receiving_account_id: ACC_TCB,
    provider_tx_id: `ORPHAN-${overrides.id}`,
    asset: "VND",
    amount: 250_000,
    booked_at: "2026-11-15T05:00:00.000Z", // 2026-11-15 12:00 VN
    booked_date_only: false,
    description: "CHUYEN TIEN NGOAI CHIEN DICH",
    counterparty_name: "TRAN THI B",
    counterparty_account_masked: "****5678",
    source: "webhook",
    ...overrides,
  }
}

function defaultMetaMaps() {
  const accountsById = new Map<string, ReceivingAccountMeta>([
    [ACC_VCB, formatReceivingAccountMeta({ id: ACC_VCB, bank_bin: "970436", account_number: "0011012345678" })],
    [ACC_TCB, formatReceivingAccountMeta({ id: ACC_TCB, bank_bin: "970407", account_number: "1903987654321" })],
  ])
  const campaignsById = new Map<string, CampaignRef>([
    [CAMP_1, { id: CAMP_1, slug: "quy-anh-sang", title: "Quỹ Ánh Sáng", status: "live" }],
    [CAMP_2, { id: CAMP_2, slug: "quy-mua-dong", title: "Quỹ Mùa Đông", status: "closed" }],
  ])
  const organizersByCampaignId = new Map<string, string>([
    [CAMP_1, ORG_1],
    [CAMP_2, ORG_2],
  ])
  const refusalReasonsByTxId = new Map<string, RefusalReason[]>()
  return { accountsById, campaignsById, organizersByCampaignId, refusalReasonsByTxId }
}

describe("PII sanitization & receiving account masking", () => {
  it("masks raw account numbers, emails, and phones while preserving Give codes and calendar dates", () => {
    expect(sanitizeMaskedAccount("****1234")).toBe("****1234")
    expect(sanitizeMaskedAccount("0011012345678")).toBe("****5678")
    expect(sanitizeMaskedAccount("0912-345-678")).toBe("****5678")
    expect(sanitizeMaskedAccount("   ")).toBeNull()

    expect(
      sanitizePiiText("NGUYEN VAN A 0912345678 alice.tran@example.com TK 0011 0123 45678 GV7K2M9QX 2026-11-16")
    ).toBe("NGUYEN VAN A ****5678 [email] TK ****5678 GV7K2M9QX 2026-11-16")
    expect(sanitizePiiText("+84 912 345 678 chuyen khoan 16.11.2026")).toBe("****5678 chuyen khoan 16.11.2026")
    expect(sanitizePiiText("CHUYEN TIEN\r\nUNG HO")).toBe("CHUYEN TIEN UNG HO")

    const meta = formatReceivingAccountMeta({
      id: ACC_VCB,
      bank_bin: "970436",
      account_number: "0011012345678",
    })
    expect(meta.maskedLabel).toBe("Vietcombank · •••• 5678")
    expect(meta.maskedLabel).not.toContain("001101234")
  })
})

describe("parseAdminUnmatchedFilters & URL builders", () => {
  it("parses valid criteria and rejects unknown/malformed inputs safely", () => {
    const parsed = parseAdminUnmatchedFilters({
      status: "after_close",
      bank: "970436",
      account: ACC_VCB,
      min_amount: "100000",
      max_amount: "5.000.000",
      date_from: "2026-11-01",
      date_to: "2026-11-30",
      sort: "amount_desc",
      page: "3",
    })
    expect(parsed).toEqual({
      status: "after_close",
      bank: "970436",
      account: ACC_VCB,
      minAmount: 100_000,
      maxAmount: 5_000_000,
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
      sort: "amount_desc",
      page: 3,
    })
    expect(hasActiveAdminUnmatchedFilters(parsed)).toBe(true)
    expect(countActiveAdminUnmatchedFilters(parsed)).toBe(7)

    const fallback = parseAdminUnmatchedFilters({
      status: "injected",
      bank: "999999",
      account: "not-a-uuid",
      min_amount: "-500",
      max_amount: "abc",
      date_from: "2026-02-31",
      date_to: "invalid",
      sort: "hack",
      page: "0",
    })
    expect(fallback).toEqual(DEFAULT_ADMIN_UNMATCHED_FILTERS)
    expect(hasActiveAdminUnmatchedFilters(fallback)).toBe(false)
    expect(countActiveAdminUnmatchedFilters(fallback)).toBe(0)
  })

  it("builds canonical clean URLs and safe ASCII filenames", () => {
    expect(adminUnmatchedHref()).toBe("/admin/unmatched")
    expect(adminUnmatchedHref(DEFAULT_ADMIN_UNMATCHED_FILTERS)).toBe("/admin/unmatched")
    expect(
      adminUnmatchedHref({
        status: "orphan",
        bank: "970436",
        minAmount: 100_000,
        sort: "amount_desc",
        page: 2,
      })
    ).toBe("/admin/unmatched?status=orphan&bank=970436&min_amount=100000&sort=amount_desc&page=2")

    // Export href strips `page`
    expect(
      adminUnmatchedExportHref({
        status: "orphan",
        bank: "970436",
        sort: "oldest",
      })
    ).toBe("/admin/unmatched/export?status=orphan&bank=970436&sort=oldest")

    expect(adminUnmatchedExportFilename()).toBe("give-doi-soat-chua-khop.csv")
    expect(
      adminUnmatchedExportFilename({
        status: "returned_explanation",
        bank: "970436",
        dateFrom: "2026-11-01",
      })
    ).toBe("give-doi-soat-chua-khop-returned-explanation-970436-2026-11-01.csv")
  })
})

describe("Honest VND math, currency disclosure, filtering, sorting & pagination", () => {
  it("excludes non-VND rows from VND sums while keeping transaction counts exact and disclosing currencies", () => {
    const maps = defaultMetaMaps()
    const items = buildAdminUnmatchedItems({
      attributed: [
        makeUnmatchedRow({ id: "u-vnd", amount: 500_000, asset: "VND" }),
        makeUnmatchedRow({ id: "u-usd", amount: 250, asset: "USD" }),
      ],
      orphan: [makeOrphanRow({ id: "o-eur", amount: 120, asset: "EUR" })],
      ...maps,
    })

    const summary = computeAdminUnmatchedSummary(items)
    expect(summary.scannedOpenCount).toBe(3)
    expect(summary.unmatchedCount).toBe(2)
    expect(summary.unmatchedVndCount).toBe(1)
    expect(summary.unmatchedVndAmount).toBe(500_000)
    expect(summary.nonVndUnmatchedCount).toBe(1)
    expect(summary.orphanCount).toBe(1)
    expect(summary.orphanVndCount).toBe(0)
    expect(summary.orphanVndAmount).toBe(0)
    expect(summary.nonVndOrphanCount).toBe(1)
    expect(summary.nonVndTotalOpenCount).toBe(2)
    expect(summary.nonVndAssets).toEqual(["EUR", "USD"])
    expect(summary.nonVndTotalsByAsset).toEqual({
      EUR: { count: 1, amount: 120 },
      USD: { count: 1, amount: 250 },
    })
  })

  it("filters by status/cause, bank, account, VND amount range, date range, and sorts deterministically", () => {
    const maps = defaultMetaMaps()
    maps.refusalReasonsByTxId.set("o-after-close", [
      {
        action: "bank_transaction.after_close",
        campaign_id: CAMP_2,
        binding_id: null,
        created_at: "2026-11-15T05:00:01.000Z",
      },
    ])

    const items = buildAdminUnmatchedItems({
      attributed: [
        makeUnmatchedRow({
          id: "u-1",
          amount: 1_000_000,
          booked_at: "2026-11-16T03:00:00.000Z",
          receiving_account_id: ACC_VCB,
          returned_explanation: {
            kind: "interest",
            reason: "Nhầm giải trình",
            returned_at: "2026-11-16T04:00:00.000Z",
          },
        }),
        makeUnmatchedRow({
          id: "u-2",
          amount: 200_000,
          booked_at: "2026-11-14T03:00:00.000Z",
          receiving_account_id: ACC_VCB,
          after_close: true,
          account_owner_id: ORG_2, // mismatch with CAMP_1's ORG_1
        }),
        makeUnmatchedRow({
          id: "u-usd",
          asset: "USD",
          amount: 999_999,
          booked_at: "2026-11-17T03:00:00.000Z",
          receiving_account_id: ACC_VCB,
        }),
      ],
      orphan: [
        makeOrphanRow({
          id: "o-after-close",
          amount: 350_000,
          booked_at: "2026-11-15T05:00:00.000Z",
          receiving_account_id: ACC_TCB,
        }),
      ],
      ...maps,
    })

    expect(
      filterAndSortAdminUnmatchedItems(items, {
        ...DEFAULT_ADMIN_UNMATCHED_FILTERS,
        status: "returned_explanation",
      }).map((i) => i.id)
    ).toEqual(["u-1"])

    // `after_close` matches both attributed `after_close` and orphan refusal `bank_transaction.after_close`
    expect(
      filterAndSortAdminUnmatchedItems(items, { ...DEFAULT_ADMIN_UNMATCHED_FILTERS, status: "after_close" }).map(
        (i) => i.id
      )
    ).toEqual(["o-after-close", "u-2"])

    expect(
      filterAndSortAdminUnmatchedItems(items, { ...DEFAULT_ADMIN_UNMATCHED_FILTERS, status: "owner_mismatch" }).map(
        (i) => i.id
      )
    ).toEqual(["u-2"])

    expect(
      filterAndSortAdminUnmatchedItems(items, { ...DEFAULT_ADMIN_UNMATCHED_FILTERS, bank: "970407" }).map((i) => i.id)
    ).toEqual(["o-after-close"])

    expect(
      filterAndSortAdminUnmatchedItems(items, { ...DEFAULT_ADMIN_UNMATCHED_FILTERS, account: ACC_TCB }).map((i) => i.id)
    ).toEqual(["o-after-close"])

    // Amount range filters VND strictly (excludes USD row even though raw amount 999_999 is inside range)
    expect(
      filterAndSortAdminUnmatchedItems(items, {
        ...DEFAULT_ADMIN_UNMATCHED_FILTERS,
        minAmount: 300_000,
        maxAmount: 1_500_000,
      }).map((i) => i.id)
    ).toEqual(["u-1", "o-after-close"])

    // Vietnam date range
    expect(
      filterAndSortAdminUnmatchedItems(items, {
        ...DEFAULT_ADMIN_UNMATCHED_FILTERS,
        dateFrom: "2026-11-15",
        dateTo: "2026-11-16",
      }).map((i) => i.id)
    ).toEqual(["u-1", "o-after-close"])

    // amount_desc puts VND descending first, non-VND last
    expect(
      filterAndSortAdminUnmatchedItems(items, { ...DEFAULT_ADMIN_UNMATCHED_FILTERS, sort: "amount_desc" }).map(
        (i) => i.id
      )
    ).toEqual(["u-1", "o-after-close", "u-2", "u-usd"])

    // amount_asc puts VND ascending first, non-VND last
    expect(
      filterAndSortAdminUnmatchedItems(items, { ...DEFAULT_ADMIN_UNMATCHED_FILTERS, sort: "amount_asc" }).map(
        (i) => i.id
      )
    ).toEqual(["u-2", "o-after-close", "u-1", "u-usd"])
  })

  it("computes exact totalPages and isOutOfRange guards cleanly", () => {
    const maps = defaultMetaMaps()
    const items: AdminUnmatchedItem[] = buildAdminUnmatchedItems({
      attributed: Array.from({ length: 30 }, (_, i) => makeUnmatchedRow({ id: `u-${String(i).padStart(2, "0")}` })),
      orphan: [],
      ...maps,
    })

    const p1 = paginateAdminUnmatchedItems(items, 1, 25)
    expect(p1).toMatchObject({ total: 30, page: 1, pageSize: 25, totalPages: 2, isOutOfRange: false })
    expect(p1.rows).toHaveLength(25)

    const p2 = paginateAdminUnmatchedItems(items, 2, 25)
    expect(p2).toMatchObject({ total: 30, page: 2, pageSize: 25, totalPages: 2, isOutOfRange: false })
    expect(p2.rows).toHaveLength(5)

    const p3 = paginateAdminUnmatchedItems(items, 3, 25)
    expect(p3).toMatchObject({ total: 30, page: 3, pageSize: 25, totalPages: 2, isOutOfRange: true })
    expect(p3.rows).toHaveLength(0)

    const empty = paginateAdminUnmatchedItems([], 2, 25)
    expect(empty).toMatchObject({ total: 0, page: 2, totalPages: 1, isOutOfRange: false })
  })
})

describe("Strict RBAC, bounded 5,000 vs 5,001 scan, chunking & fail-closed DB loaders", () => {
  it("strictly checks FINANCE_ROLES and admin roles and propagates DB/JWT errors", async () => {
    const calls: Call[] = []
    const dbOk = asDb((call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      return { data: [] }
    }, calls)
    expect(await isFinanceStaffStrict(dbOk)).toBe(true)
    expect(op(calls[0], "args")).toEqual([{ p_roles: FINANCE_ROLES }])
    expect(await isAdminStaffStrict(dbOk)).toBe(true)
    expect(op(calls[1], "args")).toEqual([{ p_roles: ["admin"] }])

    const dbErr = asDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } }))
    await expect(isFinanceStaffStrict(dbErr)).rejects.toMatchObject({ code: "PGRST301" })
    await expect(isAdminStaffStrict(dbErr)).rejects.toMatchObject({ code: "PGRST301" })
  })

  it("handles exact maxRows (PGRST103 or empty lookahead -> isTruncated=false) vs maxRows+1 (isTruncated=true)", async () => {
    const runScan = async (totalAttributed: number, lookaheadMode: "pgrst103" | "empty", maxRows = 50) => {
      const allRows = Array.from({ length: totalAttributed }, (_, i) => ({
        id: `tx-${String(i + 1).padStart(4, "0")}`,
        campaign_id: CAMP_1,
        receiving_account_id: ACC_VCB,
        provider_tx_id: `FT-${i + 1}`,
        asset: "VND",
        amount: "100000",
        booked_at: "2026-11-16T03:00:00.000Z",
        booked_date_only: false,
        description: "UNG HO",
        counterparty_account_masked: "****1234",
        source: "webhook",
        after_close: false,
        account: { owner_user_id: ORG_1 },
        binding: { receiving_account_id: ACC_VCB },
      }))

      const db = asDb((call) => {
        if (call.target === "bank_transactions") {
          const isOrphan = call.ops.some(([n, col]) => n === "is" && col === "campaign_id")
          if (isOrphan) return { data: [] }
          const isNeverExplained = call.ops.some(([n, col]) => n === "is" && col === "inbound_explanations")
          if (!isNeverExplained) return { data: [] }
          const range = op(call, "range") as [number, number] | undefined
          if (!range) return { data: [] }
          const [from, to] = range
          if (from >= totalAttributed) {
            return lookaheadMode === "pgrst103"
              ? { error: { code: "PGRST103", message: "Range not satisfiable" } }
              : { data: [] }
          }
          return { data: allRows.slice(from, to + 1) }
        }
        if (call.target === "receiving_accounts") {
          return { data: [{ id: ACC_VCB, bank_bin: "970436", account_number: "0011012345678" }] }
        }
        if (call.target === "campaigns") {
          return { data: [{ id: CAMP_1, slug: "quy-1", title: "Quỹ 1", status: "live" }] }
        }
        if (call.target === "rpc:managed_campaigns") {
          return { data: [{ id: CAMP_1, organizer_id: ORG_1 }] }
        }
        return { data: [] }
      })

      return fetchAdminUnmatchedWorkbench(db, { pageSize: 20, maxRows, exportMode: true })
    }

    const exactPgrst = await runScan(50, "pgrst103", 50)
    expect(exactPgrst.items).toHaveLength(50)
    expect(exactPgrst.isTruncated).toBe(false)

    const exactEmpty = await runScan(50, "empty", 50)
    expect(exactEmpty.items).toHaveLength(50)
    expect(exactEmpty.isTruncated).toBe(false)

    const overCap = await runScan(51, "pgrst103", 50)
    expect(overCap.items).toHaveLength(50)
    expect(overCap.isTruncated).toBe(true)

    expect(ADMIN_UNMATCHED_SCAN_LIMIT).toBe(5_000)
  })

  it("chunks >100 IDs at 100/request and fails closed on any DB/RPC error (tolerating only PGRST202 on refusal reasons)", async () => {
    const calls: Call[] = []
    const orphanIds = Array.from({ length: 120 }, (_, i) => `orphan-${String(i + 1).padStart(3, "0")}`)
    const dbChunked = asDb((call) => {
      if (call.target === "bank_transactions") {
        const isOrphan = call.ops.some(([n, col]) => n === "is" && col === "campaign_id")
        if (!isOrphan) return { data: [] }
        return {
          data: orphanIds.map((id) => ({
            id,
            receiving_account_id: ACC_TCB,
            provider_tx_id: id,
            asset: "VND",
            amount: "100000",
            booked_at: "2026-11-16T00:00:00.000Z",
            booked_date_only: false,
            description: "TEST",
            counterparty_account_masked: "****1234",
            source: "webhook",
          })),
        }
      }
      if (call.target === "receiving_accounts") {
        return { data: [{ id: ACC_TCB, bank_bin: "970407", account_number: "1903987654321" }] }
      }
      if (call.target === "rpc:bank_transaction_refusal_reasons") {
        return { error: { code: "PGRST202", message: "Function missing" } }
      }
      return { data: [] }
    }, calls)

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const result = await fetchAdminUnmatchedWorkbench(dbChunked, { exportMode: true })
    expect(result.items).toHaveLength(120)
    const refusalCalls = calls.filter((c) => c.target === "rpc:bank_transaction_refusal_reasons")
    expect(refusalCalls).toHaveLength(2)
    expect(
      (op(refusalCalls[0], "args")?.[0] as { p_bank_transaction_ids: string[] }).p_bank_transaction_ids
    ).toHaveLength(100)
    expect(
      (op(refusalCalls[1], "args")?.[0] as { p_bank_transaction_ids: string[] }).p_bank_transaction_ids
    ).toHaveLength(20)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    warnSpy.mockRestore()

    // Non-PGRST202 refusal error MUST throw (fail closed)
    const dbRefusalFail = asDb((call) => {
      if (call.target === "bank_transactions" && call.ops.some(([n, col]) => n === "is" && col === "campaign_id")) {
        return {
          data: [
            {
              id: "o-1",
              receiving_account_id: ACC_TCB,
              provider_tx_id: "FT-1",
              asset: "VND",
              amount: "100000",
              booked_at: "2026-11-16T00:00:00.000Z",
              booked_date_only: false,
              description: "TEST",
              counterparty_account_masked: "****1234",
              source: "webhook",
            },
          ],
        }
      }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "rpc:bank_transaction_refusal_reasons") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return { data: [] }
    })
    await expect(fetchAdminUnmatchedWorkbench(dbRefusalFail)).rejects.toMatchObject({ code: "57014" })

    // Recent clearing activity also fails closed
    const dbActivityFail = asDb((call) => {
      if (call.target === "returned_transfers") return { error: { code: "57014", message: "timeout" } }
      return { data: [] }
    })
    await expect(fetchAdminRecentClearingActivity(dbActivityFail)).rejects.toMatchObject({ code: "57014" })
  })
})

describe("buildAdminUnmatchedCsv: UTF-8 BOM, DDE neutralization & zero raw PII", () => {
  it("emits UTF-8 BOM, neutralizes formula triggers, and omits raw PII / private return reasons", () => {
    const maps = defaultMetaMaps()
    maps.campaignsById.set(CAMP_1, {
      id: CAMP_1,
      slug: "quy-dde",
      title: "=CMD|' /C calc'!A0 Quỹ Ánh Sáng",
      status: "live",
    })
    const items = buildAdminUnmatchedItems({
      attributed: [
        makeUnmatchedRow({
          id: "u-dde",
          description: "+SUM(1,2) NGUYEN 0912345678 secret@example.com TK 0011012345678",
          counterparty_name: "SENSITIVE FULL NAME",
          counterparty_account_masked: "0011012345678",
          returned_explanation: {
            kind: "interest",
            reason: "PRIVATE ADMIN RETURN REASON",
            returned_at: "2026-11-16T05:00:00.000Z",
          },
        }),
      ],
      orphan: [
        makeOrphanRow({
          id: "o-usd",
          asset: "USD",
          amount: 150,
          description: '@HYPERLINK("https://evil.test")',
          counterparty_name: "ORPHAN SECRET NAME",
          counterparty_account_masked: "****9999",
        }),
      ],
      ...maps,
    })

    const csv = buildAdminUnmatchedCsv(items)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain(ADMIN_UNMATCHED_CSV_HEADERS.join(","))
    // Formula triggers neutralized
    expect(csv).toContain(",'=CMD|' /C calc'!A0 Quỹ Ánh Sáng,")
    expect(csv).toContain('"\'+SUM(1,2) NGUYEN ****5678 [email] TK ****5678"')
    expect(csv).toContain('"\'@HYPERLINK(""https://evil.test"")"')
    // Zero raw PII & zero private admin return reasons
    expect(csv).not.toContain("0912345678")
    expect(csv).not.toContain("secret@example.com")
    expect(csv).not.toContain("0011012345678")
    expect(csv).not.toContain("SENSITIVE FULL NAME")
    expect(csv).not.toContain("ORPHAN SECRET NAME")
    expect(csv).not.toContain("PRIVATE ADMIN RETURN REASON")
    // Honest currency columns
    expect(csv).toContain(",VND,500000,,")
    expect(csv).toContain(",USD,,150,")
  })
})
