import { describe, expect, it } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import type { SwapForReview } from "./account-swaps"
import type { Db } from "./campaigns"
import {
  ADMIN_ACCOUNT_SWAPS_CSV_HEADERS,
  ADMIN_OWN_TRANSFERS_CSV_HEADERS,
  ADMIN_SWAPS_MAX_QUERY_LENGTH,
  adminAccountSwapsExportFilename,
  adminAccountSwapsExportHref,
  adminAccountSwapsHref,
  adminOwnTransfersExportFilename,
  adminOwnTransfersExportHref,
  adminOwnTransfersHref,
  buildAdminAccountSwapsCsv,
  buildAdminAccountSwapsWorkbench,
  buildAdminOwnTransfersCsv,
  buildAdminOwnTransfersWorkbench,
  countActiveAdminAccountSwapsFilters,
  countActiveAdminOwnTransfersFilters,
  fetchAdminAccountSwapsWorkbench,
  fetchAdminOwnTransfersWorkbench,
  filterAndSortAdminAccountSwaps,
  filterAndSortAdminOwnTransfers,
  filterMarkedOwnTransfers,
  hasActiveAdminAccountSwapsFilters,
  hasActiveAdminOwnTransfersFilters,
  isSwapsFinanceStaffStrict,
  neutralizeSwapsCsvCell,
  parseAdminAccountSwapsFilters,
  parseAdminOwnTransfersFilters,
} from "./admin-swaps-workbench"
import type { OwnTransfer, SwapTransfers, TransferLeg } from "./own-transfers"
import { FINANCE_ROLES } from "./receiving-accounts"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const ORG_1 = "22222222-2222-4222-8222-222222222222"
const ORG_2 = "33333333-3333-4333-8333-333333333333"
const CAMP_1 = "44444444-4444-4444-8444-444444444444"
const CAMP_2 = "55555555-5555-4555-8555-555555555555"
const CAMP_3 = "66666666-6666-4666-8666-666666666666"
const NOW = new Date("2026-12-10T12:00:00.000Z")

function makeSwap(overrides: Partial<SwapForReview> & { id: string }): SwapForReview {
  return {
    campaign_id: CAMP_1,
    old_binding_id: `old-bind-${overrides.id}`,
    new_receiving_account_id: `new-acc-${overrides.id}`,
    new_binding_id: null,
    reason: "Ngân hàng khóa tài khoản cũ do hết hạn thẻ.",
    status: "pending",
    decided_at: null,
    decision_note: null,
    public_note: null,
    created_at: "2026-12-05T10:00:00.000Z",
    campaign: {
      id: CAMP_1,
      slug: "chien-dich-anh-sang",
      title: "Chiến dịch Ánh Sáng",
      status: "live",
      type: "give",
      payments_stopped_at: null,
    },
    new_account: {
      id: `new-acc-${overrides.id}`,
      owner_user_id: ORG_1,
      channel: "statement_import",
      bank_bin: "970422",
      account_number: "920002220002",
      account_name: "NGUYEN THI DAO",
      verification_status: "verified",
      review_note: null,
      organizer: {
        legal_name: "Nguyễn Thị Đào",
        display_name: "Quỹ Ánh Sáng",
        verification_status: "verified",
      },
    },
    old_binding: {
      id: `old-bind-${overrides.id}`,
      bound_at: "2026-11-01T00:00:00.000Z",
      released_at: null,
      account: {
        id: `old-acc-${overrides.id}`,
        owner_user_id: ORG_1,
        channel: "statement_import",
        bank_bin: "970436",
        account_number: "920001110001",
        account_name: "NGUYEN THI DAO",
        verification_status: "verified",
        review_note: null,
      },
    },
    ...overrides,
  }
}

function makeLeg(overrides: Partial<TransferLeg> & { id: string }): TransferLeg {
  return {
    campaign_id: CAMP_1,
    binding_id: "old-bind-1",
    amount: 5_000_000,
    asset: "VND",
    booked_at: "2026-12-02T09:00:00.000Z",
    booked_date_only: false,
    description: "CHUYEN SO DU SANG TK MOI",
    counterparty_name: "NGUYEN THI DAO",
    counterparty_account_masked: "****0002",
    ...overrides,
  }
}

function makeSwapTransfers(overrides: Partial<SwapTransfers> & { swap_id: string }): SwapTransfers {
  return {
    campaign_id: CAMP_1,
    campaign: {
      id: CAMP_1,
      slug: "chien-dich-anh-sang",
      title: "Chiến dịch Ánh Sáng",
      status: "live",
      type: "give",
    },
    decided_at: "2026-12-01T10:00:00.000Z",
    old_account: {
      owner_user_id: ORG_1,
      channel: "statement_import",
      bank_bin: "970436",
      account_number: "920001110001",
      account_name: "NGUYEN THI DAO",
    },
    new_account: {
      owner_user_id: ORG_1,
      channel: "statement_import",
      bank_bin: "970422",
      account_number: "920002220002",
      account_name: "NGUYEN THI DAO",
    },
    outs: [makeLeg({ id: `out-${overrides.swap_id}-1` })],
    ins: [
      makeLeg({
        id: `in-${overrides.swap_id}-1`,
        binding_id: "new-bind-1",
        booked_at: "2026-12-02T09:05:00.000Z",
        counterparty_account_masked: "****0001",
      }),
    ],
    target_account_numbers: ["920002220002"],
    ...overrides,
  }
}

describe("isSwapsFinanceStaffStrict (DOS/Give#479)", () => {
  it("calls is_admin RPC with FINANCE_ROLES and returns true/false", async () => {
    const calls: Call[] = []
    const dbAllow = fakeDb(
      (call) => (call.target === "rpc:is_admin" ? { data: true } : undefined),
      calls
    ) as unknown as Db
    expect(await isSwapsFinanceStaffStrict(dbAllow)).toBe(true)
    expect(op(calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])

    const dbDeny = fakeDb((call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)) as unknown as Db
    expect(await isSwapsFinanceStaffStrict(dbDeny)).toBe(false)
  })

  it("rethrows JWT and DB errors instead of swallowing them into false", async () => {
    for (const code of ["PGRST301", "PGRST303", "57014"]) {
      const dbErr = fakeDb(() => ({ error: { code, message: `error ${code}` } })) as unknown as Db
      await expect(isSwapsFinanceStaffStrict(dbErr)).rejects.toMatchObject({ code })
    }
  })
})

describe("neutralizeSwapsCsvCell", () => {
  it("neutralizes all formula triggers including newline and leading whitespace/control/format characters", () => {
    expect(neutralizeSwapsCsvCell("=SUM(1,2)")).toBe("'=SUM(1,2)")
    expect(neutralizeSwapsCsvCell("+1+2")).toBe("'+1+2")
    expect(neutralizeSwapsCsvCell("-100")).toBe("'-100")
    expect(neutralizeSwapsCsvCell("@cmd")).toBe("'@cmd")
    expect(neutralizeSwapsCsvCell("\tfoo")).toBe("'\tfoo")
    expect(neutralizeSwapsCsvCell("\rfoo")).toBe("'\rfoo")
    expect(neutralizeSwapsCsvCell("\nfoo")).toBe("'\nfoo")
    expect(neutralizeSwapsCsvCell("  =HYPERLINK()")).toBe("'  =HYPERLINK()")
    expect(neutralizeSwapsCsvCell("\u200B+1")).toBe("'\u200B+1")
    expect(neutralizeSwapsCsvCell("\u0085\uFEFF\nhello")).toBe("'\u0085\uFEFF\nhello")
    expect(neutralizeSwapsCsvCell("Ngân hàng Vietcombank")).toBe("Ngân hàng Vietcombank")
    expect(neutralizeSwapsCsvCell(null)).toBe("")
  })
})

describe("Account Swaps Workbench", () => {
  it("parses and validates URL searchParams, builds hrefs and export filenames", () => {
    expect(parseAdminAccountSwapsFilters()).toEqual({ status: "all", q: "", sort: "oldest" })
    expect(
      parseAdminAccountSwapsFilters({
        status: "INVALID",
        sort: "hacked",
        q: `  ${"a".repeat(ADMIN_SWAPS_MAX_QUERY_LENGTH + 20)}  `,
      })
    ).toEqual({
      status: "all",
      q: "a".repeat(ADMIN_SWAPS_MAX_QUERY_LENGTH),
      sort: "oldest",
    })

    const parsed = parseAdminAccountSwapsFilters({
      status: ["READY", "blocked"],
      q: "  Vietcombank  ",
      sort: "STATUS",
    })
    expect(parsed).toEqual({ status: "ready", q: "Vietcombank", sort: "status" })
    expect(hasActiveAdminAccountSwapsFilters(parsed)).toBe(true)
    expect(countActiveAdminAccountSwapsFilters(parsed)).toBe(3)
    expect(adminAccountSwapsHref(parsed)).toBe("/admin/account-swaps?status=ready&q=Vietcombank&sort=status")
    expect(adminAccountSwapsExportHref(parsed)).toBe(
      "/admin/account-swaps/export?status=ready&q=Vietcombank&sort=status"
    )
    expect(adminAccountSwapsExportFilename(parsed)).toBe("give-doi-tai-khoan-nhan-ready-tim-kiem-status.csv")
    expect(adminAccountSwapsExportFilename({})).toBe("give-doi-tai-khoan-nhan.csv")
  })

  it("computes accurate KPI summary, filters, sorts, and formula-safe CSV", () => {
    const readySwap = makeSwap({
      id: "swap-ready",
      created_at: "2026-12-03T12:00:00.000Z", // 7 days old
    })
    const blockedSwap = makeSwap({
      id: "swap-blocked",
      campaign_id: CAMP_2,
      created_at: "2026-12-08T12:00:00.000Z", // 2 days old
      campaign: {
        id: CAMP_2,
        slug: "du-an-den-ngu",
        title: "Dự án Đèn Ngủ Gỗ",
        status: "succeeded",
        type: "back",
        payments_stopped_at: null,
      },
    })
    const ownSwap = makeSwap({
      id: "swap-own",
      campaign_id: CAMP_3,
      created_at: "2026-12-09T12:00:00.000Z", // 1 day old
      new_account: {
        id: "new-acc-own",
        owner_user_id: FINANCE_ID,
        channel: "statement_import",
        bank_bin: "970407",
        account_number: "190399998888",
        account_name: "NHAN VIEN TAI CHINH",
        verification_status: "verified",
        review_note: null,
        organizer: {
          legal_name: "Nhân viên Tài chính",
          display_name: "Nhân viên TC",
          verification_status: "verified",
        },
      },
      old_binding: {
        id: "old-bind-swap-own",
        bound_at: "2026-11-01T00:00:00.000Z",
        released_at: null,
        account: {
          id: "old-acc-own",
          owner_user_id: FINANCE_ID,
          channel: "statement_import",
          bank_bin: "970436",
          account_number: "190300001111",
          account_name: "NHAN VIEN TAI CHINH",
          verification_status: "verified",
          review_note: null,
        },
      },
    })
    const approvedSwap = makeSwap({
      id: "swap-approved",
      status: "approved",
      created_at: "2026-11-20T10:00:00.000Z",
      decided_at: "2026-11-21T10:00:00.000Z",
      decision_note: "Đã xác nhận thư ngân hàng",
      public_note: "Ngân hàng đóng TK cũ",
      reason: "=1+1 lý do kiểm thử",
    })
    const rejectedSwap = makeSwap({
      id: "swap-rejected",
      status: "rejected",
      created_at: "2026-11-22T10:00:00.000Z",
      decided_at: "2026-11-23T10:00:00.000Z",
      decision_note: "\nThiếu văn bản ngân hàng",
    })
    const cancelledSwap = makeSwap({
      id: "swap-cancelled",
      status: "cancelled",
      created_at: "2026-11-24T10:00:00.000Z",
      decided_at: "2026-11-25T10:00:00.000Z",
      decision_note: "Người tổ chức tự rút",
    })

    const workbench = buildAdminAccountSwapsWorkbench({
      pending: [readySwap, blockedSwap, ownSwap],
      decided: [approvedSwap, rejectedSwap, cancelledSwap],
      transactionCounts: new Map([
        ["old-bind-swap-ready", 5],
        ["old-bind-swap-blocked", 2],
        ["old-bind-swap-own", 1],
      ]),
      dueCampaigns: new Set<string>(),
      selfId: FINANCE_ID,
      now: NOW,
    })

    expect(workbench.summary).toEqual({
      totalCount: 6,
      pendingCount: 3,
      readyToApproveCount: 1,
      blockedPendingCount: 1,
      selfOwnedCount: 1,
      selfOwnedPendingCount: 1,
      oldestPendingWaitDays: 7,
      approvedCount: 1,
      rejectedCount: 1,
      cancelledCount: 1,
      decidedCount: 3,
    })

    expect(
      filterAndSortAdminAccountSwaps(workbench.items, { status: "ready", q: "", sort: "oldest" }).map((i) => i.swap.id)
    ).toEqual(["swap-ready"])
    expect(
      filterAndSortAdminAccountSwaps(workbench.items, { status: "blocked", q: "", sort: "oldest" }).map(
        (i) => i.swap.id
      )
    ).toEqual(["swap-blocked"])
    expect(
      filterAndSortAdminAccountSwaps(workbench.items, { status: "pending", q: "", sort: "newest" }).map(
        (i) => i.swap.id
      )
    ).toEqual(["swap-own", "swap-blocked", "swap-ready"])
    expect(
      filterAndSortAdminAccountSwaps(workbench.items, { status: "all", q: "", sort: "status" }).map((i) => i.swap.id)
    ).toEqual(["swap-ready", "swap-blocked", "swap-own", "swap-approved", "swap-rejected", "swap-cancelled"])
    // Diacritic-insensitive search
    expect(
      filterAndSortAdminAccountSwaps(workbench.items, { status: "all", q: "den ngu go", sort: "oldest" }).map(
        (i) => i.swap.id
      )
    ).toEqual(["swap-blocked"])
    // Account number search
    expect(
      filterAndSortAdminAccountSwaps(workbench.items, { status: "all", q: "1903 9999 8888", sort: "oldest" }).map(
        (i) => i.swap.id
      )
    ).toEqual(["swap-own"])

    const csv = buildAdminAccountSwapsCsv(workbench.items)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain("\r\n")
    expect(csv).toContain(ADMIN_ACCOUNT_SWAPS_CSV_HEADERS.join(","))
    expect(csv).toContain("'=1+1 lý do kiểm thử")
    expect(csv).toContain('"\'\nThiếu văn bản ngân hàng"')
  })

  it("fetches account swaps workbench data via caller db", async () => {
    const dueSwap = makeSwap({
      id: "swap-due",
      campaign: {
        id: CAMP_1,
        slug: "du-an-qua",
        title: "Dự án quà",
        status: "succeeded",
        type: "back",
        payments_stopped_at: null,
      },
    })
    const db = fakeDb((call) => {
      if (call.target === "account_swap_requests") {
        return op(call, "eq")?.[1] === "pending" ? { data: [dueSwap] } : { data: [] }
      }
      if (call.target === "bank_transactions") return { count: 4 }
      if (call.target === "contributions") return { data: [{ id: "pledge-1" }] }
      return { data: [] }
    }) as unknown as Db

    const data = await fetchAdminAccountSwapsWorkbench(db, FINANCE_ID, { now: NOW })
    expect(data.items).toHaveLength(1)
    expect(data.items[0].oldTransactions).toBe(4)
    expect(data.items[0].hasPaymentsDue).toBe(true)
    expect(data.items[0].isReadyToApprove).toBe(true)
  })
})

describe("Own Transfers Workbench", () => {
  it("parses and validates URL searchParams, builds hrefs and export filenames", () => {
    expect(parseAdminOwnTransfersFilters()).toEqual({ state: "all", q: "", sort: "oldest" })
    expect(parseAdminOwnTransfersFilters({ state: "nope", sort: "bad", q: "  abc  " })).toEqual({
      state: "all",
      q: "abc",
      sort: "oldest",
    })

    const parsed = parseAdminOwnTransfersFilters({ state: "ELSEWHERE", q: "Dao", sort: "AMOUNT_DESC" })
    expect(parsed).toEqual({ state: "elsewhere", q: "Dao", sort: "amount_desc" })
    expect(hasActiveAdminOwnTransfersFilters(parsed)).toBe(true)
    expect(countActiveAdminOwnTransfersFilters(parsed)).toBe(3)
    expect(adminOwnTransfersHref(parsed)).toBe("/admin/own-transfers?state=elsewhere&q=Dao&sort=amount_desc")
    expect(adminOwnTransfersExportHref(parsed)).toBe(
      "/admin/own-transfers/export?state=elsewhere&q=Dao&sort=amount_desc"
    )
    expect(adminOwnTransfersExportFilename(parsed)).toBe(
      "give-chuyen-sang-tai-khoan-moi-elsewhere-tim-kiem-amount-desc.csv"
    )
  })

  it("computes KPI summary, filters legs/swaps, sorts by oldest/amount_desc/legs_desc, and builds safe CSV", () => {
    const swapA = makeSwapTransfers({
      swap_id: "swap-a",
      outs: [
        makeLeg({
          id: "out-a-matchable",
          amount: 2_000_000,
          booked_at: "2026-12-03T08:00:00.000Z",
          counterparty_account_masked: "****0002",
          description: "+CMD chuyển khoản",
        }),
        makeLeg({
          id: "out-a-waiting-elsewhere",
          amount: 1_500_000,
          booked_at: "2026-12-04T08:00:00.000Z",
          counterparty_account_masked: "****9999",
          counterparty_name: "CONG TY VAT LIEU",
          description: "\u200B\nThanh toán vật liệu",
        }),
      ],
      ins: [
        makeLeg({
          id: "in-a-1",
          binding_id: "new-bind-a",
          amount: 2_000_000,
          booked_at: "2026-12-03T08:05:00.000Z",
        }),
      ],
      target_account_numbers: ["920002220002"],
    })

    const swapB = makeSwapTransfers({
      swap_id: "swap-b",
      campaign_id: CAMP_2,
      campaign: {
        id: CAMP_2,
        slug: "ho-tro-y-te",
        title: "Hỗ trợ Y tế",
        status: "live",
        type: "give",
      },
      old_account: {
        owner_user_id: ORG_2,
        channel: "statement_import",
        bank_bin: "970418",
        account_number: "123456000011",
        account_name: "TRAN VAN BINH",
      },
      new_account: {
        owner_user_id: ORG_2,
        channel: "statement_import",
        bank_bin: "970415",
        account_number: "123456000022",
        account_name: "TRAN VAN BINH",
      },
      outs: [
        makeLeg({
          id: "out-b-large",
          campaign_id: CAMP_2,
          amount: 10_000_000,
          booked_at: "2026-12-01T08:00:00.000Z",
          counterparty_account_masked: "****0022",
        }),
      ],
      ins: [
        makeLeg({
          id: "in-b-1",
          campaign_id: CAMP_2,
          binding_id: "new-bind-b",
          amount: 10_000_000,
          booked_at: "2026-12-01T08:10:00.000Z",
        }),
      ],
      target_account_numbers: ["123456000022"],
    })

    const marked: OwnTransfer[] = [
      {
        id: "pair-1",
        campaign_id: CAMP_1,
        reason: "Đối chiếu sao kê cùng ngày",
        marked_at: "2026-12-05T10:00:00.000Z",
        campaign: { slug: "chien-dich-anh-sang", title: "Chiến dịch Ánh Sáng" },
        out_tx: { amount: 4_000_000, asset: "VND", booked_at: "2026-12-01T09:00:00.000Z", booked_date_only: false },
        in_tx: { booked_at: "2026-12-01T09:03:00.000Z", booked_date_only: false },
      },
      {
        id: "pair-2",
        campaign_id: CAMP_2,
        reason: "Chuyển phần dư còn lại",
        marked_at: "2026-12-06T10:00:00.000Z",
        campaign: { slug: "ho-tro-y-te", title: "Hỗ trợ Y tế" },
        out_tx: { amount: 6_000_000, asset: "VND", booked_at: "2026-12-02T09:00:00.000Z", booked_date_only: false },
        in_tx: { booked_at: "2026-12-02T09:04:00.000Z", booked_date_only: false },
      },
    ]

    const workbench = buildAdminOwnTransfersWorkbench({
      swaps: [swapA, swapB],
      marked,
      selfId: FINANCE_ID,
    })

    expect(workbench.summary).toEqual({
      swapsWithOpenCount: 2,
      openOutgoingLegsCount: 3,
      openExposureVnd: 13_500_000,
      matchableLegsCount: 2,
      waitingLegsCount: 1,
      sentElsewhereLegsCount: 1,
      selfOwnedSwapsCount: 0,
      markedPairsCount: 2,
      markedTotalVnd: 10_000_000,
    })

    // Sort modes
    expect(
      filterAndSortAdminOwnTransfers(workbench.items, { state: "all", q: "", sort: "oldest" }).map(
        (i) => i.swap.swap_id
      )
    ).toEqual(["swap-b", "swap-a"])
    expect(
      filterAndSortAdminOwnTransfers(workbench.items, { state: "all", q: "", sort: "amount_desc" }).map(
        (i) => i.swap.swap_id
      )
    ).toEqual(["swap-b", "swap-a"])
    expect(
      filterAndSortAdminOwnTransfers(workbench.items, { state: "all", q: "", sort: "legs_desc" }).map(
        (i) => i.swap.swap_id
      )
    ).toEqual(["swap-a", "swap-b"])

    // State filtering slices legs inside a multi-leg swap cleanly
    const elsewhereOnly = filterAndSortAdminOwnTransfers(workbench.items, {
      state: "elsewhere",
      q: "",
      sort: "oldest",
    })
    expect(elsewhereOnly).toHaveLength(1)
    expect(elsewhereOnly[0].legs.map((l) => l.out.id)).toEqual(["out-a-waiting-elsewhere"])
    expect(elsewhereOnly[0].openExposureVnd).toBe(1_500_000)

    const waitingOnly = filterAndSortAdminOwnTransfers(workbench.items, {
      state: "waiting",
      q: "",
      sort: "oldest",
    })
    expect(waitingOnly).toHaveLength(1)
    expect(waitingOnly[0].legs.map((l) => l.out.id)).toEqual(["out-a-waiting-elsewhere"])

    // Leg-level search matches specific counterparty
    const byCounterparty = filterAndSortAdminOwnTransfers(workbench.items, {
      state: "all",
      q: "vat lieu",
      sort: "oldest",
    })
    expect(byCounterparty).toHaveLength(1)
    expect(byCounterparty[0].legs.map((l) => l.out.id)).toEqual(["out-a-waiting-elsewhere"])

    // Marked pairs search
    expect(filterMarkedOwnTransfers(marked, "y te").map((p) => p.id)).toEqual(["pair-2"])

    // CSV serialization & formula neutralization
    const csv = buildAdminOwnTransfersCsv(workbench.items)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain("\r\n")
    expect(csv).toContain(ADMIN_OWN_TRANSFERS_CSV_HEADERS.join(","))
    expect(csv).toContain("'+CMD chuyển khoản")
    expect(csv).toContain('"\'\u200B\nThanh toán vật liệu"')
    expect(csv).toContain(",2000000,VND,")
    expect(csv).toContain(",10000000,VND,")
  })

  it("fetches own-transfer workbench data via caller db", async () => {
    const db = fakeDb((call) => {
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "own_account_transfers") return { data: [] }
      return { data: [] }
    }) as unknown as Db
    const data = await fetchAdminOwnTransfersWorkbench(db, FINANCE_ID)
    expect(data.items).toEqual([])
    expect(data.marked).toEqual([])
    expect(data.summary.openOutgoingLegsCount).toBe(0)
  })
})
