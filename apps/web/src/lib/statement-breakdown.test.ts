import { describe, expect, it } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  computeSharePercent,
  computeStatementBreakdown,
  fetchStatementBreakdown,
  fetchStatementBreakdownRows,
  STATEMENT_BREAKDOWN_COLUMNS,
  STATEMENT_BREAKDOWN_MILESTONE_COLUMNS,
  type StatementBreakdownMilestone,
  type StatementBreakdownRow,
} from "./statement-breakdown"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const M1 = "11111111-1111-4111-8111-111111111111"
const M2 = "22222222-2222-4222-8222-222222222222"

function outRow(overrides: Partial<StatementBreakdownRow> = {}): StatementBreakdownRow {
  return {
    id: "tx-1",
    direction: "out",
    asset: "VND",
    amount: 100_000,
    explained: true,
    category: "goods",
    is_refund: false,
    own_transfer_id: null,
    own_transfer_label: null,
    returned_by: null,
    return_bank_fee: null,
    milestone_id: null,
    ...overrides,
  }
}

function milestone(overrides: Partial<StatementBreakdownMilestone> = {}): StatementBreakdownMilestone {
  return {
    id: M1,
    title: "Giai đoạn 1: Xây móng",
    target_amount: 1_000_000,
    sort_order: 1,
    ...overrides,
  }
}

describe("computeSharePercent", () => {
  it("handles zero, full, tiny, and near-100% shares honestly", () => {
    expect(computeSharePercent(0, 0)).toBe(0)
    expect(computeSharePercent(0, 1_000_000)).toBe(0)
    expect(computeSharePercent(1_000_000, 0)).toBe(0)
    expect(computeSharePercent(1_000_000, 1_000_000)).toBe(100)
    expect(computeSharePercent(500_000, 1_000_000)).toBe(50)
    // Never claims 100% when part < total.
    expect(computeSharePercent(999_000, 1_000_000)).toBe(99)
    // Tiny positive share rounds to 0 (rendered as "<1%" by UI).
    expect(computeSharePercent(1_000, 1_000_000)).toBe(0)
  })
})

describe("computeStatementBreakdown", () => {
  it("matches MoneyTotals.disbursed_amount by summing VND disbursements and excluding refunds, own-account transfers, incoming rows, and bank-returned pairs", () => {
    const rows: StatementBreakdownRow[] = [
      // Explained spending across categories
      outRow({ id: "t1", amount: "600000", category: "goods", milestone_id: M1 }),
      outRow({ id: "t2", amount: 400_000, category: "beneficiary", milestone_id: M1 }),
      outRow({ id: "t3", amount: 300_000, category: "services", milestone_id: M2 }),
      outRow({ id: "t4", amount: 300_000, category: "logistics", milestone_id: null }),
      // Unexplained outgoing
      outRow({ id: "t5", amount: 200_000, explained: false, category: null, milestone_id: null }),
      outRow({ id: "t6", amount: 100_000, explained: null, category: null, milestone_id: null }),
      // Excluded: refund
      outRow({ id: "t-refund", amount: 500_000, is_refund: true, category: "refund", milestone_id: null }),
      // Excluded: own-account transfer (both by id and by label)
      outRow({ id: "t-own-1", amount: 800_000, own_transfer_id: "own-1", explained: true, category: "other" }),
      outRow({
        id: "t-own-2",
        amount: 250_000,
        own_transfer_label: "Chuyển sang tài khoản mới",
        explained: true,
        category: "other",
      }),
      // Excluded: bank-returned outgoing with 0 / null bank fee
      outRow({
        id: "t-ret-0",
        amount: 700_000,
        category: "goods",
        milestone_id: M1,
        returned_by: "in-ret-0",
        return_bank_fee: 0,
      }),
      outRow({
        id: "t-ret-null",
        amount: 450_000,
        category: "services",
        milestone_id: M2,
        returned_by: "in-ret-null",
        return_bank_fee: null,
      }),
      // Excluded: incoming row (defense in depth)
      outRow({ id: "t-in", direction: "in", amount: 2_000_000, category: null }),
      // Excluded: non-VND rows
      outRow({ id: "t-usd", asset: "USD", amount: 500, category: "goods" }),
      outRow({ id: "t-missing-asset", asset: null, amount: 500, category: "goods" }),
      // Duplicate row id from pagination shift (must not double-count)
      outRow({ id: "t1", amount: 600_000, category: "goods", milestone_id: M1 }),
    ]

    const result = computeStatementBreakdown(rows, [
      milestone({ id: M2, title: "Giai đoạn 2: Lợp mái", target_amount: 500_000, sort_order: 2 }),
      milestone({ id: M1, title: "Giai đoạn 1: Xây móng", target_amount: 1_000_000, sort_order: 1 }),
    ])

    // Total = 600k + 400k + 300k + 300k + 200k + 100k = 1_900_000
    expect(result.totalDisbursedVnd).toBe(1_900_000)
    expect(result.explainedVnd).toBe(1_600_000)
    expect(result.unexplainedVnd).toBe(300_000)
    expect(result.unexplainedCount).toBe(2)
    expect(result.returnedBankFeeVnd).toBe(0)
    expect(result.totalTransactionCount).toBe(6)
    expect(result.excludedNonVndCount).toBe(2)
    expect(result.scannedRowCount).toBe(13) // 15 inputs - 1 duplicate - 1 incoming

    // Categories sorted by amount DESC, tie-broken by canonical SPENDING_CATEGORIES order (services before logistics)
    expect(result.categories.map((c) => [c.key, c.amountVnd, c.transactionCount, c.tone])).toEqual([
      ["goods", 600_000, 1, "primary"],
      ["beneficiary", 400_000, 1, "primary"],
      ["services", 300_000, 1, "primary"],
      ["logistics", 300_000, 1, "primary"],
      ["unexplained", 300_000, 2, "warning"],
    ])
    const catSum = result.categories.reduce((acc, c) => acc + c.amountVnd, 0)
    expect(catSum).toBe(result.totalDisbursedVnd)

    // Milestones sorted by sort_order ASC
    expect(result.milestones).toEqual([
      {
        milestoneId: M1,
        title: "Giai đoạn 1: Xây móng",
        targetAmountVnd: 1_000_000,
        sortOrder: 1,
        amountVnd: 1_000_000,
        transactionCount: 2,
        sharePercent: 53,
        targetPercent: 100,
      },
      {
        milestoneId: M2,
        title: "Giai đoạn 2: Lợp mái",
        targetAmountVnd: 500_000,
        sortOrder: 2,
        amountVnd: 300_000,
        transactionCount: 1,
        sharePercent: 16,
        targetPercent: 60,
      },
    ])
    // Unassigned milestone = 300k (logistics) + 300k (unexplained) = 600k
    expect(result.unassignedMilestoneVnd).toBe(600_000)
    expect(result.unassignedMilestoneCount).toBe(3)
    expect(result.milestones.reduce((acc, m) => acc + m.amountVnd, 0) + result.unassignedMilestoneVnd).toBe(
      result.totalDisbursedVnd
    )
  })

  it("accounts for non-zero bank fees kept on returned outgoing disbursements and returned refunds without counting principal", () => {
    const rows: StatementBreakdownRow[] = [
      outRow({ id: "t1", amount: 500_000, category: "goods", milestone_id: M1 }),
      // Returned disbursement with 11,000 VND bank fee
      outRow({
        id: "t-ret-disb",
        amount: 300_000,
        category: "goods",
        milestone_id: M1,
        returned_by: "in-1",
        return_bank_fee: "11000",
      }),
      // Returned refund with 5,500 VND bank fee (DOS/Give#195: bank fee is in disbursed_amount)
      outRow({
        id: "t-ret-refund",
        amount: 200_000,
        is_refund: true,
        category: "refund",
        returned_by: "in-2",
        return_bank_fee: 5_500,
      }),
      // Malformed fee exceeding original amount is clamped to amount
      outRow({
        id: "t-ret-clamped",
        amount: 10_000,
        category: "other",
        returned_by: "in-3",
        return_bank_fee: 99_999,
      }),
    ]

    const result = computeStatementBreakdown(rows, [milestone({ id: M1 })])
    expect(result.explainedVnd).toBe(500_000)
    expect(result.returnedBankFeeVnd).toBe(11_000 + 5_500 + 10_000)
    expect(result.returnedBankFeeCount).toBe(3)
    expect(result.totalDisbursedVnd).toBe(526_500)
    expect(result.milestones[0]?.amountVnd).toBe(500_000)
    expect(result.unassignedMilestoneVnd).toBe(26_500)
    expect(result.categories.find((c) => c.key === "returned_bank_fee")).toEqual({
      key: "returned_bank_fee",
      category: null,
      label: "Phí ngân hàng (giao dịch bị trả lại)",
      amountVnd: 26_500,
      transactionCount: 3,
      sharePercent: 5,
      tone: "neutral",
    })
  })

  it("places explained non-refund rows with null or unknown category into uncategorized without polluting other", () => {
    const rows: StatementBreakdownRow[] = [
      outRow({ id: "t1", amount: 100_000, category: "other" }),
      outRow({ id: "t2", amount: 200_000, category: null }),
      outRow({ id: "t3", amount: 50_000, category: "legacy_custom" }),
    ]

    const result = computeStatementBreakdown(rows)
    expect(result.totalDisbursedVnd).toBe(350_000)
    expect(result.categories.map((c) => [c.key, c.category, c.amountVnd])).toEqual([
      ["other", "other", 100_000],
      ["uncategorized", null, 250_000],
    ])
  })

  it("handles zero disbursements, case-insensitive VND and milestone UUIDs, and zero-target milestones safely", () => {
    const empty = computeStatementBreakdown([], [milestone({ id: M1, target_amount: 0 })])
    expect(empty.totalDisbursedVnd).toBe(0)
    expect(empty.categories).toEqual([])
    expect(empty.milestones[0]?.targetPercent).toBeNull()
    expect(empty.milestones[0]?.sharePercent).toBe(0)

    const matched = computeStatementBreakdown(
      [outRow({ id: "t1", asset: " vnd ", amount: 250_000, category: "goods", milestone_id: M1.toUpperCase() })],
      [milestone({ id: M1, target_amount: 1_000_000 })]
    )
    expect(matched.totalDisbursedVnd).toBe(250_000)
    expect(matched.milestones[0]?.amountVnd).toBe(250_000)
    expect(matched.milestones[0]?.targetPercent).toBe(25)
    expect(matched.unassignedMilestoneVnd).toBe(0)
  })
})

describe("fetchStatementBreakdownRows & fetchStatementBreakdown", () => {
  it("selects strictly minimal zero-PII columns from public_statement and campaign_milestones", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "public_statement") return { data: [] }
      if (call.target === "campaign_milestones") return { data: [] }
      return undefined
    }, calls)

    await fetchStatementBreakdown(db as never, CAMPAIGN_ID)

    const statementCall = calls.find((c) => c.target === "public_statement")
    const milestoneCall = calls.find((c) => c.target === "campaign_milestones")
    expect(statementCall).toBeDefined()
    expect(milestoneCall).toBeDefined()

    const stmtCols = String(op(statementCall, "select")?.[0] ?? "")
    expect(stmtCols).toBe(STATEMENT_BREAKDOWN_COLUMNS)
    expect(stmtCols).not.toMatch(
      /counterparty_name|counterparty_account|donor_name|purpose|recipient|description|email|phone/
    )
    expect(statementCall?.ops).toContainEqual(["eq", "campaign_id", CAMPAIGN_ID])
    expect(statementCall?.ops).toContainEqual(["eq", "direction", "out"])
    expect(statementCall?.ops).toContainEqual(["order", "booked_at", { ascending: false }])
    expect(statementCall?.ops).toContainEqual(["order", "id", { ascending: false }])

    const msCols = String(op(milestoneCall, "select")?.[0] ?? "")
    expect(msCols).toBe(STATEMENT_BREAKDOWN_MILESTONE_COLUMNS)
  })

  it("reuses supplied milestones without issuing a duplicate campaign_milestones query", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [outRow({ id: "t1", amount: 500_000, milestone_id: M1 })] }), calls)

    const result = await fetchStatementBreakdown(db as never, CAMPAIGN_ID, {
      milestones: [milestone({ id: M1 })],
    })

    expect(calls.filter((c) => c.target === "campaign_milestones")).toHaveLength(0)
    expect(result.milestones[0]?.amountVnd).toBe(500_000)
  })

  it("paginates deterministically across multiple pages and handles PGRST103 cleanly without false truncation", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      const range = op(call, "range") as [number, number] | undefined
      if (!range) return { data: [] }
      if (range[0] === 0) {
        return {
          data: [outRow({ id: "t1", amount: 100_000 }), outRow({ id: "t2", amount: 200_000 })],
        }
      }
      if (range[0] === 2) {
        return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
      }
      return { data: [] }
    }, calls)

    const fetched = await fetchStatementBreakdownRows(db as never, CAMPAIGN_ID, { pageSize: 2, maxRows: 6 })
    expect(fetched.rows).toHaveLength(2)
    expect(fetched.isTruncated).toBe(false)
    expect(calls).toHaveLength(2)
  })

  it("sets isTruncated=false when row count equals maxRows exactly and lookahead hits PGRST103", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      const range = op(call, "range") as [number, number] | undefined
      if (range?.[0] === 0 && range?.[1] === 1) {
        return { data: [outRow({ id: "t1" }), outRow({ id: "t2" })] }
      }
      if (range?.[0] === 2 && range?.[1] === 3) {
        return { data: [outRow({ id: "t3" }), outRow({ id: "t4" })] }
      }
      if (range?.[0] === 4 && range?.[1] === 4) {
        return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
      }
      return { data: [] }
    }, calls)

    const fetched = await fetchStatementBreakdownRows(db as never, CAMPAIGN_ID, { pageSize: 2, maxRows: 4 })
    expect(fetched.rows).toHaveLength(4)
    expect(fetched.isTruncated).toBe(false)
    expect(fetched.maxRows).toBe(4)
  })

  it("sets isTruncated=true when lookahead detects additional rows past maxRows", async () => {
    const db = fakeDb((call) => {
      const range = op(call, "range") as [number, number] | undefined
      if (range?.[0] === 0 && range?.[1] === 1) {
        return { data: [outRow({ id: "t1" }), outRow({ id: "t2" })] }
      }
      if (range?.[0] === 2 && range?.[1] === 2) {
        return { data: [{ id: "t3" }] }
      }
      return { data: [] }
    })

    const fetched = await fetchStatementBreakdownRows(db as never, CAMPAIGN_ID, { pageSize: 2, maxRows: 2 })
    expect(fetched.rows).toHaveLength(2)
    expect(fetched.isTruncated).toBe(true)
    expect(fetched.maxRows).toBe(2)
  })

  it("throws non-PGRST103 database errors so callers can fail-open explicitly", async () => {
    const db = fakeDb(() => ({ error: { code: "57014", message: "statement timeout" } }))
    await expect(fetchStatementBreakdownRows(db as never, CAMPAIGN_ID)).rejects.toMatchObject({
      code: "57014",
    })
  })

  it("clamps pageSize to PostgREST max (1000) and guards non-finite pageSize/maxRows safely", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [] }), calls)

    const fetched = await fetchStatementBreakdownRows(db as never, CAMPAIGN_ID, {
      pageSize: 5000,
      maxRows: Number.NaN,
    })
    expect(op(calls[0], "range")).toEqual([0, 999])
    expect(fetched.maxRows).toBe(5000)

    const fromNaN = computeStatementBreakdown([], [], { maxRows: Number.POSITIVE_INFINITY })
    expect(fromNaN.maxRows).toBe(5000)
  })
})
