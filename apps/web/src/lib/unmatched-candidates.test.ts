import { describe, expect, it } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import type { Db } from "./campaigns"
import { MATCHABLE_STATUSES, waitsFor } from "./reconciliation"
import {
  listMatchCandidatesPaginated,
  MATCH_CANDIDATES_MAX_ROWS,
  MATCH_CANDIDATES_PAGE_SIZE,
  MAX_BATCH_MATCH_SIZE,
} from "./unmatched-candidates"

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ORGANIZER = "11111111-1111-4111-8111-111111111111"
const OTHER = "99999999-9999-4999-8999-999999999999"
const VIEWER = { id: ORGANIZER, email: "To.Chuc@Example.vn" }

function makeRawRow(index: number, overrides: Record<string, unknown> = {}) {
  const day = String(30 - (index % 25)).padStart(2, "0")
  const sec = String(59 - (index % 60)).padStart(2, "0")
  return {
    id: `cand-${String(index).padStart(4, "0")}`,
    kind: "donation",
    reference_code: `GV7K2M${String(index).padStart(3, "0")}`,
    intended_amount: "200000",
    received_amount: "0",
    status: "awaiting_transfer",
    public_name: `Người ủng hộ ${index}`,
    guest_name: null,
    is_anonymous: false,
    created_at: `2026-11-${day}T01:00:${sec}.000Z`,
    contributor_user_id: OTHER,
    guest_email: null,
    refunds: [],
    ...overrides,
  }
}

function makeRangeDb(rows: Record<string, unknown>[], calls: Call[] = [], pgrst103OnEmpty = true): Db {
  return fakeDb((call) => {
    const range = op(call, "range") as [number, number]
    if (range[0] >= rows.length) {
      return pgrst103OnEmpty
        ? { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
        : { data: [] }
    }
    return { data: rows.slice(range[0], range[1] + 1) }
  }, calls) as unknown as Db
}

describe("listMatchCandidatesPaginated (DOS/Give#687)", () => {
  it("exports expected pagination and batch constants", () => {
    expect(MATCH_CANDIDATES_MAX_ROWS).toBe(1000)
    expect(MATCH_CANDIDATES_PAGE_SIZE).toBe(200)
    expect(MAX_BATCH_MATCH_SIZE).toBe(20)
  })

  it("paginates across multiple pages with deterministic ordering and handles PGRST103 cleanly", async () => {
    const rows = Array.from({ length: 4 }, (_, i) => makeRawRow(i + 1))
    const calls: Call[] = []
    const db = makeRangeDb(rows, calls, true)

    const result = await listMatchCandidatesPaginated(db, CAMPAIGN, VIEWER, { pageSize: 2, maxRows: 10 })

    expect(result.truncated).toBe(false)
    expect(result.candidates.map((c) => c.id)).toEqual(["cand-0001", "cand-0002", "cand-0003", "cand-0004"])
    expect(calls).toHaveLength(3)
    expect(calls.map((c) => op(c, "range"))).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ])

    const first = calls[0]
    expect(first.target).toBe("contributions")
    const select = String(op(first, "select")?.[0] ?? "")
    expect(select).toContain("guest_email")
    expect(select).toContain("refunds:ledger_entries!contribution_id(amount)")
    expect(first.ops).toEqual(
      expect.arrayContaining([
        ["eq", "campaign_id", CAMPAIGN],
        ["in", "status", [...MATCHABLE_STATUSES]],
        ["eq", "refunds.bucket", "refunded"],
        ["order", "created_at", { ascending: false }],
        ["order", "id", { ascending: false }],
      ])
    )
  })

  it("sets truncated accurately at exact boundary vs overflow", async () => {
    const exactRows = Array.from({ length: 4 }, (_, i) => makeRawRow(i + 1))
    const exact = await listMatchCandidatesPaginated(makeRangeDb(exactRows), CAMPAIGN, VIEWER, {
      pageSize: 2,
      maxRows: 4,
    })
    expect(exact.candidates).toHaveLength(4)
    expect(exact.truncated).toBe(false)

    const overflowRows = Array.from({ length: 5 }, (_, i) => makeRawRow(i + 1))
    const overflow = await listMatchCandidatesPaginated(makeRangeDb(overflowRows), CAMPAIGN, VIEWER, {
      pageSize: 2,
      maxRows: 4,
    })
    expect(overflow.candidates).toHaveLength(4)
    expect(overflow.truncated).toBe(true)
  })

  it("enforces #199 self-review exclusion before boundary and strips guest_email and refunds", async () => {
    const rows = [
      makeRawRow(1, { id: "own-signed", contributor_user_id: ORGANIZER, guest_email: null }),
      makeRawRow(2, { id: "own-guest", contributor_user_id: null, guest_email: "  to.chuc@EXAMPLE.vn  " }),
      makeRawRow(3, { id: "other-guest", contributor_user_id: null, guest_email: "donor@example.vn" }),
      makeRawRow(4, { id: "other-user", contributor_user_id: OTHER, guest_email: null }),
      makeRawRow(5, { id: "other-user-2", contributor_user_id: OTHER, guest_email: null }),
    ]
    const db = makeRangeDb(rows)

    // 5 raw rows with 2 own contributions -> 3 eligible rows fits maxRows=3 with truncated=false
    const exact = await listMatchCandidatesPaginated(db, CAMPAIGN, VIEWER, { pageSize: 2, maxRows: 3 })
    expect(exact.candidates.map((c) => c.id)).toEqual(["other-guest", "other-user", "other-user-2"])
    expect(exact.truncated).toBe(false)

    for (const candidate of exact.candidates) {
      expect(candidate).not.toHaveProperty("guest_email")
      expect(candidate).not.toHaveProperty("refunds")
    }

    // With maxRows=2, the 3rd eligible row marks truncated=true
    const capped = await listMatchCandidatesPaginated(db, CAMPAIGN, VIEWER, { pageSize: 2, maxRows: 2 })
    expect(capped.candidates.map((c) => c.id)).toEqual(["other-guest", "other-user"])
    expect(capped.truncated).toBe(true)
  })

  it("computes net refunded amounts from ledger entries and fails closed when refunds are missing", async () => {
    const rows = [
      makeRawRow(1, {
        id: "pledge-1",
        kind: "pledge",
        status: "partially_paid",
        intended_amount: "500000",
        received_amount: "200000",
        refunds: [{ amount: "80000" }, { amount: -30000 }],
      }),
    ]
    const result = await listMatchCandidatesPaginated(makeRangeDb(rows), CAMPAIGN, VIEWER)
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]).toMatchObject({
      id: "pledge-1",
      intended_amount: 500_000,
      received_amount: 200_000,
      refunded_amount: 50_000,
    })
    expect(waitsFor(result.candidates[0], 350_000)).toBe(true)

    const missingRefunds = makeRangeDb([makeRawRow(2, { refunds: null })])
    await expect(listMatchCandidatesPaginated(missingRefunds, CAMPAIGN, VIEWER)).rejects.toThrow(/ledger refunds/)

    const badAmount = makeRangeDb([makeRawRow(3, { intended_amount: "" })])
    await expect(listMatchCandidatesPaginated(badAmount, CAMPAIGN, VIEWER)).rejects.toThrow(/Invalid money amount/)
  })

  it("deduplicates repeated ids across shifted pages", async () => {
    let pageCalls = 0
    const db = fakeDb(() => {
      pageCalls += 1
      if (pageCalls === 1) return { data: [makeRawRow(1), makeRawRow(2)] }
      if (pageCalls === 2) return { data: [makeRawRow(2), makeRawRow(3)] }
      return { data: [] }
    }) as unknown as Db

    const result = await listMatchCandidatesPaginated(db, CAMPAIGN, VIEWER, { pageSize: 2, maxRows: 10 })
    expect(result.candidates.map((c) => c.id)).toEqual(["cand-0001", "cand-0002", "cand-0003"])
    expect(result.truncated).toBe(false)
  })

  it("clamps invalid option bounds safely and propagates non-PGRST103 database errors", async () => {
    const calls: Call[] = []
    const db = makeRangeDb([makeRawRow(1), makeRawRow(2)], calls)
    const clamped = await listMatchCandidatesPaginated(db, CAMPAIGN, VIEWER, { maxRows: 0, pageSize: 9999 })
    expect(clamped.candidates).toHaveLength(1)
    expect(clamped.truncated).toBe(true)
    expect(op(calls[0], "range")).toEqual([0, MATCH_CANDIDATES_PAGE_SIZE - 1])

    const denied = fakeDb(() => ({ error: { code: "42501", message: "denied" } })) as unknown as Db
    await expect(listMatchCandidatesPaginated(denied, CAMPAIGN, VIEWER)).rejects.toMatchObject({ code: "42501" })

    const expired = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } })) as unknown as Db
    await expect(listMatchCandidatesPaginated(expired, CAMPAIGN, VIEWER)).rejects.toMatchObject({ code: "PGRST301" })
  })

  it("handles empty campaigns and trailing #199 own contributions during lookahead accurately", async () => {
    const emptyCalls: Call[] = []
    const emptyPgrst = await listMatchCandidatesPaginated(makeRangeDb([], emptyCalls, true), CAMPAIGN, VIEWER)
    expect(emptyPgrst).toEqual({ candidates: [], truncated: false })
    expect(emptyCalls).toHaveLength(1)

    const emptyData = await listMatchCandidatesPaginated(makeRangeDb([], [], false), CAMPAIGN, VIEWER)
    expect(emptyData).toEqual({ candidates: [], truncated: false })

    // Trailing own contribution at index maxRows must NOT trigger a false truncated=true
    const trailingOwn = [
      makeRawRow(1),
      makeRawRow(2),
      makeRawRow(3),
      makeRawRow(4, { id: "trailing-own", contributor_user_id: ORGANIZER }),
    ]
    const notTruncated = await listMatchCandidatesPaginated(makeRangeDb(trailingOwn), CAMPAIGN, VIEWER, {
      pageSize: 2,
      maxRows: 3,
    })
    expect(notTruncated.candidates.map((c) => c.id)).toEqual(["cand-0001", "cand-0002", "cand-0003"])
    expect(notTruncated.truncated).toBe(false)

    // Eligible row after trailing own contribution MUST trigger truncated=true
    const eligibleAfterOwn = [...trailingOwn, makeRawRow(5)]
    const truncated = await listMatchCandidatesPaginated(makeRangeDb(eligibleAfterOwn), CAMPAIGN, VIEWER, {
      pageSize: 2,
      maxRows: 3,
    })
    expect(truncated.candidates.map((c) => c.id)).toEqual(["cand-0001", "cand-0002", "cand-0003"])
    expect(truncated.truncated).toBe(true)
  })
})
