import { describe, expect, it } from "vitest"

import {
  buildDisbursementAuditCsv,
  computeDisbursementHealth,
  countActiveDisbursementFilters,
  DISBURSEMENT_AUDIT_CSV_HEADERS,
  DISBURSEMENT_WORKBENCH_MAX_ROWS,
  disbursementExportFilename,
  disbursementExportHref,
  disbursementWorkbenchHref,
  filterExplainedDisbursements,
  hasActiveDisbursementFilters,
  listExplainedOutgoingPaginated,
  listReferenceCodesChunked,
  listUnexplainedOutgoingPaginated,
  parseDisbursementWorkbenchFilters,
  returnedTransferFee,
} from "./disbursement-workbench"
import type { ExplainedTransaction, MoneyTotals, OutgoingTransaction, ReturnedUnexplained } from "./statement"
import { fakeDb, op, type Call } from "@/test/fake-db"

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const MILESTONE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const MILESTONE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const NOW = new Date("2026-12-08T12:00:00.000Z")

function makeOutgoing(overrides: Partial<OutgoingTransaction> & { id: string }): OutgoingTransaction {
  return {
    campaign_id: CAMPAIGN,
    amount: 100_000,
    asset: "VND",
    booked_at: "2026-12-05T02:00:00.000Z",
    booked_date_only: false,
    description: "Chuyển khoản",
    counterparty_name: "Nguyễn Văn A",
    counterparty_account_masked: "****1234",
    ...overrides,
  }
}

function makeExplained(
  overrides: Partial<Omit<ExplainedTransaction, "disbursement">> & {
    id: string
    disbursement?: Partial<ExplainedTransaction["disbursement"]>
  }
): ExplainedTransaction {
  const { disbursement, ...rest } = overrides
  return {
    ...makeOutgoing(rest),
    disbursement: {
      purpose: "Mua sách giáo khoa",
      category: "goods",
      recipient: "Nhà sách A",
      is_refund: false,
      refund_contribution_id: null,
      milestone_id: MILESTONE_A,
      explained_at: "2026-12-06T02:00:00.000Z",
      evidence: [
        {
          id: `ev-${overrides.id}`,
          storage_path: `disbursements/${CAMPAIGN}/${overrides.id}/99999999-9999-4999-8999-999999999999.webp`,
          kind: "receipt",
          created_at: "2026-12-06T02:00:00.000Z",
        },
      ],
      ...disbursement,
    },
    returned: rest.returned ?? null,
  }
}

function makeTotals(overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: CAMPAIGN,
    type: "give",
    asset: "VND",
    goal_amount: 10_000_000,
    pledged_amount: 0,
    paid_amount: 5_000_000,
    disbursable_amount: 5_000_000,
    disbursed_amount: 1_211_000,
    refunded_amount: 300_000,
    unexplained_out_amount: 200_000,
    unexplained_out_count: 1,
    supporters_count: 10,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

describe("disbursement-workbench URL filters & builders", () => {
  it("parses valid allowlisted query params and drops invalid or unexpected values", () => {
    const valid = parseDisbursementWorkbenchFilters({
      category: [" goods ", "other"],
      milestone: ` ${MILESTONE_A.toUpperCase()} `,
      missing: "evidence",
      kind: "expense",
    })
    expect(valid).toEqual({
      category: "goods",
      milestone: MILESTONE_A,
      missing: "evidence",
      kind: "expense",
    })
    expect(countActiveDisbursementFilters(valid)).toBe(4)
    expect(hasActiveDisbursementFilters(valid)).toBe(true)

    const invalid = parseDisbursementWorkbenchFilters({
      category: "malicious",
      milestone: "not-a-uuid",
      missing: "all",
      kind: "transfer",
    })
    expect(invalid).toEqual({
      category: null,
      milestone: null,
      missing: null,
      kind: null,
    })
    expect(countActiveDisbursementFilters(invalid)).toBe(0)
    expect(hasActiveDisbursementFilters(invalid)).toBe(false)
  })

  it("builds canonical workbench/export URLs and safe ASCII filenames", () => {
    expect(disbursementWorkbenchHref(CAMPAIGN)).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan`)
    expect(disbursementExportHref(CAMPAIGN)).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan/export`)

    const filters = {
      kind: "expense" as const,
      category: "goods" as const,
      milestone: MILESTONE_A.toUpperCase(),
      missing: "milestone" as const,
    }
    expect(disbursementWorkbenchHref(CAMPAIGN, filters)).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan?kind=expense&category=goods&milestone=${MILESTONE_A}&missing=milestone`
    )
    expect(disbursementExportHref(CAMPAIGN, filters)).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan/export?kind=expense&category=goods&milestone=${MILESTONE_A}&missing=milestone`
    )

    expect(disbursementExportFilename({ id: CAMPAIGN, slug: "Xây Trường / Bản Mây\r\n" })).toBe(
      "giai-trinh-xay-truong-ban-may.csv"
    )
    expect(disbursementExportFilename({ id: CAMPAIGN, slug: "quy-a" }, filters)).toBe(
      "giai-trinh-quy-a-expense-goods-thieu-milestone-moc.csv"
    )
  })
})

describe("computeDisbursementHealth (#194, #195 & Decree 93)", () => {
  it("uses authoritative ledger totals, separates #194 returned transfers from pending/overdue, and counts gaps accurately", () => {
    const pending = [
      // Overdue (> 7 days before 2026-12-08T12:00Z)
      makeOutgoing({ id: "p-overdue", amount: 250_000, booked_at: "2026-11-30T11:59:59.000Z" }),
      // Within 7 days
      makeOutgoing({ id: "p-recent", amount: 150_000, booked_at: "2026-12-05T12:00:00.000Z" }),
    ]
    const returnedUnexplained: ReturnedUnexplained[] = [
      // #194: older than 7 days, returned by bank — MUST NOT count in pending or overdue!
      {
        ...makeOutgoing({ id: "ret-unexp", amount: 400_000, booked_at: "2026-11-01T00:00:00.000Z" }),
        linked_at: "2026-11-05T00:00:00.000Z",
        returned: { amount: 390_000, booked_at: "2026-11-04T00:00:00.000Z", linked_at: "2026-11-05T00:00:00.000Z" },
      },
    ]
    const explained: ExplainedTransaction[] = [
      // Complete expense
      makeExplained({ id: "exp-ok", amount: 500_000 }),
      // Expense with only hidden evidence + no milestone -> counts in BOTH gaps
      makeExplained({
        id: "exp-hidden-ev",
        amount: 300_000,
        disbursement: {
          milestone_id: null,
          evidence: [
            {
              id: "hidden-1",
              storage_path: "disbursements/a/b/c.webp",
              kind: "photo",
              created_at: "2026-12-06T00:00:00Z",
            },
          ],
        },
      }),
      // Refund with 0 evidence -> counts in missing evidence ONLY (never missing milestone)
      makeExplained({
        id: "exp-refund-no-ev",
        amount: 200_000,
        disbursement: {
          category: "refund",
          is_refund: true,
          refund_contribution_id: "c-1",
          milestone_id: null,
          evidence: [],
        },
      }),
      // #195 Returned refund with 11,000 fee & 0 evidence & no milestone -> NOT a missing-evidence/milestone gap
      makeExplained({
        id: "exp-ret-refund",
        amount: 300_000,
        disbursement: {
          category: "refund",
          is_refund: true,
          refund_contribution_id: "c-2",
          milestone_id: null,
          evidence: [],
        },
        returned: { amount: 289_000, booked_at: "2026-12-07T00:00:00Z", linked_at: "2026-12-07T02:00:00Z" },
      }),
    ]

    const health = computeDisbursementHealth({
      totals: makeTotals(),
      pending,
      returnedUnexplained,
      explained,
      hiddenEvidenceIds: new Set(["hidden-1"]),
      now: NOW,
    })

    expect(health.totalsSource).toBe("ledger")
    expect(health.remainingDisbursableVnd).toBe(5_000_000 - 1_211_000 - 300_000)
    expect(health.totalDisbursedVnd).toBe(1_211_000)
    expect(health.totalRefundedVnd).toBe(300_000)
    // 11,000 from returned refund + 10,000 from returned unexplained
    expect(health.returnedBankFeeVnd).toBe(21_000)
    expect(health.pendingUnexplainedCount).toBe(2)
    expect(health.pendingUnexplainedAmountVnd).toBe(400_000)
    expect(health.overdueUnexplainedCount).toBe(1)
    expect(health.overdueUnexplainedAmountVnd).toBe(250_000)
    expect(health.returnedUnexplainedCount).toBe(1)
    expect(health.returnedExplainedCount).toBe(1)
    expect(health.explainedMissingEvidenceCount).toBe(2) // exp-hidden-ev + exp-refund-no-ev
    expect(health.explainedMissingMilestoneCount).toBe(1) // exp-hidden-ev only
    expect(health.isTruncated).toBe(false)
  })

  it("computes disbursed & refunded totals accurately when public totals are null (non-public campaign)", () => {
    const pending = [makeOutgoing({ id: "p-1", amount: 100_000 })]
    const explained: ExplainedTransaction[] = [
      makeExplained({ id: "e-1", amount: 400_000 }),
      // Non-returned refund -> refunded only, 0 disbursed
      makeExplained({
        id: "e-ref",
        amount: 250_000,
        disbursement: { category: "refund", is_refund: true, refund_contribution_id: "c-1", milestone_id: null },
      }),
      // #195 Returned refund with 11,000 bank fee -> 0 refunded, 11,000 disbursed
      makeExplained({
        id: "e-ret-ref",
        amount: 300_000,
        disbursement: { category: "refund", is_refund: true, refund_contribution_id: "c-2", milestone_id: null },
        returned: { amount: 289_000, booked_at: "2026-12-07T00:00:00Z", linked_at: "2026-12-07T02:00:00Z" },
      }),
      // Returned expense with 0 fee -> 0 disbursed
      makeExplained({
        id: "e-ret-exp",
        amount: 600_000,
        returned: { amount: 600_000, booked_at: "2026-12-07T00:00:00Z", linked_at: "2026-12-07T02:00:00Z" },
      }),
      // Non-VND row -> ignored in VND sums
      makeExplained({ id: "e-usd", amount: 999, asset: "USD" }),
    ]

    const health = computeDisbursementHealth({
      totals: null,
      pending,
      returnedUnexplained: [],
      explained,
      hiddenEvidenceIds: new Set(),
      now: NOW,
    })

    expect(health.totalsSource).toBe("computed")
    expect(health.remainingDisbursableVnd).toBeNull()
    expect(health.totalDisbursedVnd).toBe(100_000 + 400_000 + 11_000)
    expect(health.totalRefundedVnd).toBe(250_000)
    expect(health.returnedBankFeeVnd).toBe(11_000)
  })

  it("clamps returned transfer bank fees cleanly", () => {
    expect(returnedTransferFee(300_000, { amount: 289_000 })).toBe(11_000)
    expect(returnedTransferFee(300_000, { amount: 300_000 })).toBe(0)
    expect(returnedTransferFee(300_000, { amount: 350_000 })).toBe(0)
    expect(returnedTransferFee(300_000, null)).toBe(0)
  })
})

describe("filterExplainedDisbursements", () => {
  const rows: ExplainedTransaction[] = [
    makeExplained({ id: "tx-1", disbursement: { category: "goods", milestone_id: MILESTONE_A } }),
    makeExplained({
      id: "tx-2",
      disbursement: { category: "services", milestone_id: null, evidence: [] },
    }),
    makeExplained({
      id: "tx-3",
      disbursement: {
        category: "refund",
        is_refund: true,
        refund_contribution_id: "c-1",
        milestone_id: null,
        evidence: [],
      },
    }),
    makeExplained({
      id: "tx-4",
      disbursement: { category: "goods", milestone_id: MILESTONE_B, evidence: [] },
      returned: { amount: 100_000, booked_at: "2026-12-07T00:00:00Z", linked_at: "2026-12-07T01:00:00Z" },
    }),
  ]

  it("filters by kind, category, milestone, missing=evidence, and missing=milestone", () => {
    const empty = new Set<string>()
    expect(
      filterExplainedDisbursements(rows, { kind: "refund", category: null, milestone: null, missing: null }, empty).map(
        (r) => r.id
      )
    ).toEqual(["tx-3"])

    expect(
      filterExplainedDisbursements(
        rows,
        { kind: "expense", category: "goods", milestone: MILESTONE_A, missing: null },
        empty
      ).map((r) => r.id)
    ).toEqual(["tx-1"])

    // tx-4 is returned so it is excluded from missing=evidence and missing=milestone
    expect(
      filterExplainedDisbursements(
        rows,
        { kind: null, category: null, milestone: null, missing: "evidence" },
        empty
      ).map((r) => r.id)
    ).toEqual(["tx-2", "tx-3"])

    expect(
      filterExplainedDisbursements(
        rows,
        { kind: null, category: null, milestone: null, missing: "milestone" },
        empty
      ).map((r) => r.id)
    ).toEqual(["tx-2"])

    // Hidden evidence turns tx-1 into missing=evidence
    expect(
      filterExplainedDisbursements(
        rows,
        { kind: "expense", category: null, milestone: null, missing: "evidence" },
        new Set(["ev-tx-1"])
      ).map((r) => r.id)
    ).toEqual(["tx-1", "tx-2"])
  })
})

describe("paginated loaders & reference code chunking", () => {
  it("paginates unexplained & explained rows deterministically, handles PGRST103, dedupes ids, and detects exact cap", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target !== "bank_transactions") return { data: [] }
      const [from, to] = (op(call, "range") ?? [0, 1]) as [number, number]
      const select = String(op(call, "select")?.[0] ?? "")
      if (select.includes("disbursements!inner")) {
        if (from === 0) {
          return {
            data: [makeExplained({ id: "e-1" }), makeExplained({ id: "e-2" })],
          }
        }
        if (from === 2) {
          // Duplicate e-2 shifted across boundary + new e-3
          return {
            data: [makeExplained({ id: "e-2" }), makeExplained({ id: "e-3" })],
          }
        }
        // Lookahead at maxRows=4
        return { data: [{ id: "e-5" }] }
      }
      // Unexplained: page 1 returns 2 rows, page 2 hits PGRST103
      if (from === 0 && to === 1) {
        return {
          data: [
            { ...makeOutgoing({ id: "u-1" }), disbursements: null, own_out: null, returned: null },
            {
              ...makeOutgoing({ id: "u-ret" }),
              disbursements: null,
              own_out: null,
              returned: {
                linked_at: "2026-12-06T00:00:00Z",
                back: { amount: 100_000, booked_at: "2026-12-05T00:00:00Z" },
              },
            },
          ],
        }
      }
      return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
    }, calls)

    const unexp = await listUnexplainedOutgoingPaginated(db as never, CAMPAIGN, {
      pageSize: 2,
      maxRows: 4,
      exportMinimal: true,
    })
    expect(unexp.pending.map((r) => r.id)).toEqual(["u-1"])
    expect(unexp.returned.map((r) => r.id)).toEqual(["u-ret"])
    expect(unexp.isTruncated).toBe(false)

    // exportMinimal MUST omit counterparty_name and description from SQL select
    const unexpSelect = String(op(calls[0], "select")?.[0])
    expect(unexpSelect).not.toContain("counterparty_name")
    expect(unexpSelect).not.toContain("description")

    const exp = await listExplainedOutgoingPaginated(db as never, CAMPAIGN, {
      pageSize: 2,
      maxRows: 4,
      exportMinimal: true,
    })
    expect(exp.rows.map((r) => r.id)).toEqual(["e-1", "e-2", "e-3"])
    expect(exp.isTruncated).toBe(true)
  })

  it("chunks listReferenceCodes into batches of 100 unique IDs", async () => {
    const batchSizes: number[] = []
    const db = fakeDb((call) => {
      const ids = op(call, "in")?.[1] as string[]
      batchSizes.push(ids.length)
      return { data: ids.map((id) => ({ id, reference_code: `GV${id.slice(0, 6).toUpperCase()}` })) }
    })

    const ids = Array.from({ length: 125 }, (_, i) => `cid-${String(i).padStart(4, "0")}`)
    const codes = await listReferenceCodesChunked(db as never, CAMPAIGN, [...ids, ids[0]!])
    expect(batchSizes).toEqual([100, 25])
    expect(codes.size).toBe(125)
    expect(codes.get("cid-0000")).toBe("GVCID-00")
  })
})

describe("buildDisbursementAuditCsv (DDE safety, zero PII, #194/#195)", () => {
  it("emits UTF-8 BOM, neutralizes DDE formulas, strips refund PII, and encodes #194/#195 accounting", () => {
    const built = buildDisbursementAuditCsv({
      pending: [
        makeOutgoing({
          id: "p-over",
          amount: 120_000,
          booked_at: "2026-11-20T02:00:00.000Z",
          counterparty_name: "Secret Pending Donor Name",
          counterparty_account_masked: "****9999",
        }),
      ],
      returnedUnexplained: [
        {
          ...makeOutgoing({
            id: "r-unexp",
            amount: 200_000,
            booked_at: "2026-11-18T02:00:00.000Z",
            counterparty_name: "Secret Returned Name",
            counterparty_account_masked: "****8888",
          }),
          linked_at: "2026-11-22T00:00:00.000Z",
          returned: { amount: 195_000, booked_at: "2026-11-21T00:00:00.000Z", linked_at: "2026-11-22T00:00:00.000Z" },
        },
      ],
      explained: [
        // Normal expense with formula-injection payload
        makeExplained({
          id: "exp-dde",
          amount: 500_000,
          counterparty_account_masked: "****1234",
          disbursement: {
            purpose: "=cmd|'/C calc'!A0",
            recipient: "  +SUM(1,2)",
            category: "goods",
            milestone_id: MILESTONE_A,
            evidence: [],
          },
        }),
        // Returned refund (#195): fee=11,000 counted in disbursed, 0 in refunded; zero donor PII
        makeExplained({
          id: "exp-ret-ref",
          amount: 300_000,
          counterparty_name: "Donor Real Name Leak",
          counterparty_account_masked: "****7777",
          disbursement: {
            purpose: "@Hoàn tiền nhầm",
            recipient: "Donor Recipient Leak",
            category: "refund",
            is_refund: true,
            refund_contribution_id: "contrib-1",
            milestone_id: null,
            evidence: [],
          },
          returned: { amount: 289_000, booked_at: "2026-12-07T00:00:00.000Z", linked_at: "2026-12-07T01:00:00.000Z" },
        }),
      ],
      milestones: [{ id: MILESTONE_A, title: "Mốc 1" }],
      refundCodes: new Map([["contrib-1", "GVA7K3M9P"]]),
      hiddenEvidenceIds: new Set(),
      now: NOW,
    })

    expect(built.truncated).toBe(false)
    expect(built.rowCount).toBe(4)
    expect(built.csv.startsWith("\uFEFF")).toBe(true)

    const lines = built.csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(DISBURSEMENT_AUDIT_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(5)

    // Zero donor PII, bank account-holder names, or unclassified masked accounts leaked anywhere
    expect(built.csv).not.toContain("Secret Pending Donor Name")
    expect(built.csv).not.toContain("Secret Returned Name")
    expect(built.csv).not.toContain("Donor Real Name Leak")
    expect(built.csv).not.toContain("Donor Recipient Leak")
    expect(built.csv).not.toContain("****7777")
    // Privacy defense-in-depth: unexplained & returned-unexplained rows withhold masked accounts too
    const pendingLineCheck = lines.find((line) => line.startsWith("p-over,"))!
    expect(pendingLineCheck).not.toContain("****9999")
    const retUnexpLineCheck = lines.find((line) => line.startsWith("r-unexp,"))!
    expect(retUnexpLineCheck).not.toContain("****8888")

    // Refund emits opaque GV... code only
    expect(built.csv).toContain("GVA7K3M9P")

    // DDE formula payloads neutralized
    expect(built.csv).toContain("'=cmd|'/C calc'!A0")
    expect(built.csv).toContain("'+SUM(1,2)".replace("'+", "'  +"))
    expect(built.csv).toContain("'@Hoàn tiền nhầm")

    // #195 returned refund row: amount=300000, returned=289000, fee=11000, countedDisbursed=11000, countedRefunded=0
    const retRefundLine = lines.find((line) => line.startsWith("exp-ret-ref,"))!
    expect(retRefundLine).toContain(",300000,289000,11000,11000,0,")

    // #194 returned unexplained row: amount=200000, returned=195000, fee=5000, countedDisbursed=5000, countedRefunded=0
    const retUnexpLine = lines.find((line) => line.startsWith("r-unexp,"))!
    expect(retUnexpLine).toContain(",200000,195000,5000,5000,0,")
    expect(retUnexpLine).toContain("Bị ngân hàng trả lại (chưa giải trình)")

    // Decree 93 overdue pending row
    const pendingLine = lines.find((line) => line.startsWith("p-over,"))!
    expect(pendingLine).toContain("Quá hạn giải trình 7 ngày (Nghị định 93/2021)")
  })

  it("deduplicates by transaction id and enforces maxRows cap with truncated flag", () => {
    const built = buildDisbursementAuditCsv({
      pending: [makeOutgoing({ id: "dup-1" }), makeOutgoing({ id: "dup-1" }), makeOutgoing({ id: "p-2" })],
      returnedUnexplained: [],
      explained: [makeExplained({ id: "e-3" })],
      milestones: [],
      refundCodes: new Map(),
      hiddenEvidenceIds: new Set(),
      maxRows: 2,
    })

    expect(built.rowCount).toBe(2)
    expect(built.truncated).toBe(true)
    expect(DISBURSEMENT_WORKBENCH_MAX_ROWS).toBe(5_000)
  })

  it("omits missing-milestone CSV alert when campaign has zero milestones and guards non-VND amounts", () => {
    const built = buildDisbursementAuditCsv({
      pending: [makeOutgoing({ id: "p-usd", asset: "USD", amount: 100, counterparty_account_masked: "****5555" })],
      returnedUnexplained: [],
      explained: [
        makeExplained({
          id: "e-no-ms",
          amount: 100_000,
          disbursement: {
            milestone_id: null,
            evidence: [{ id: "ev-1", storage_path: "p", kind: "receipt", created_at: "2026-12-06T00:00:00Z" }],
          },
        }),
        makeExplained({
          id: "e-usd",
          asset: "USD",
          amount: 250,
          disbursement: { milestone_id: null, evidence: [] },
        }),
      ],
      milestones: [],
      refundCodes: new Map(),
      hiddenEvidenceIds: new Set(),
      now: NOW,
    })

    const lines = built.csv.slice(1).split("\r\n")
    const noMsLine = lines.find((l) => l.startsWith("e-no-ms,"))!
    expect(noMsLine).not.toContain("Chưa gắn mốc mục tiêu")

    const pUsdLine = lines.find((l) => l.startsWith("p-usd,"))!
    expect(pUsdLine).toContain("Giao dịch không phải VND (USD)")
    expect(pUsdLine).toContain(",Chưa giải trình,,,,,,")
    expect(pUsdLine).not.toContain("****5555")

    const eUsdLine = lines.find((l) => l.startsWith("e-usd,"))!
    expect(eUsdLine).toContain("Giao dịch không phải VND (USD)")
    expect(eUsdLine).toContain(",Khoản chi,,,,,,")
  })

  it("enforces exact Decree 93 7-day overdue boundary (7d exact = not overdue, +1ms = overdue, future = not overdue)", () => {
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000
    const exactBoundary = new Date(NOW.getTime() - sevenDaysMs).toISOString()
    const oneMsPast = new Date(NOW.getTime() - sevenDaysMs - 1).toISOString()
    const futureBooked = new Date(NOW.getTime() + 60_000).toISOString()

    const health = computeDisbursementHealth({
      totals: null,
      pending: [
        makeOutgoing({ id: "p-exact", amount: 100_000, booked_at: exactBoundary }),
        makeOutgoing({ id: "p-past", amount: 200_000, booked_at: oneMsPast }),
        makeOutgoing({ id: "p-future", amount: 300_000, booked_at: futureBooked }),
      ],
      returnedUnexplained: [],
      explained: [],
      hiddenEvidenceIds: new Set(),
      now: NOW,
    })

    expect(health.pendingUnexplainedCount).toBe(3)
    expect(health.overdueUnexplainedCount).toBe(1)
    expect(health.overdueUnexplainedAmountVnd).toBe(200_000)
  })
})
