import { describe, expect, it } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  ANONYMOUS_SUPPORTER_LABEL,
  buildSupportersRosterCsv,
  countActiveSupportersFilters,
  hasActiveSupportersFilters,
  listSupportersRoster,
  listSupportersRosterKeyset,
  mapSupporterRosterRow,
  normalizeSupportersSearch,
  parseSupportersRosterFilters,
  SUPPORTERS_CSV_HEADERS,
  SUPPORTERS_QUERY_MAX_LENGTH,
  SUPPORTERS_ROSTER_COLUMNS,
  SUPPORTERS_ROSTER_MAX_PAGE,
  SUPPORTERS_ROSTER_PAGE_SIZE,
  supporterCsvRow,
  supporterDisplayName,
  supportersCursorFilter,
  supportersExportFilename,
  supportersExportHref,
  supportersRosterHref,
  supportersSearchFilter,
} from "./supporters-roster"

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TIER_1 = "33333333-3333-4333-8333-333333333333"
const CONTRIB_1 = "44444444-4444-4444-8444-444444444444"

function makeRawRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CONTRIB_1,
    kind: "pledge",
    reference_code: "GVA7K3M9P",
    intended_amount: 500_000,
    received_amount: 500_000,
    status: "paid",
    public_name: "Nguyễn Minh",
    is_anonymous: false,
    reward_tier_id: TIER_1,
    payment_due_at: "2026-11-20T17:00:00.000Z",
    fulfillment_status: "pending",
    created_at: "2026-11-10T04:00:00.000Z",
    refunds: [],
    ...overrides,
  }
}

describe("supporters-roster filters & URL builders (DOS/Give#433)", () => {
  it("parses filters scoped to campaign type and ignores invalid values", () => {
    expect(
      parseSupportersRosterFilters(
        { status: "refund_due", tier: ` ${TIER_1.toUpperCase()} `, q: "  GVA7K3M9P  ", page: "2" },
        "back"
      )
    ).toEqual({
      status: "refund_due",
      tier: TIER_1,
      q: "GVA7K3M9P",
      page: 2,
    })

    // Give campaigns only accept donation statuses and ignore tier filters
    expect(parseSupportersRosterFilters({ status: "received", tier: TIER_1, q: "Trần An", page: "1" }, "give")).toEqual(
      {
        status: "received",
        tier: null,
        q: "Trần An",
        page: 1,
      }
    )

    expect(parseSupportersRosterFilters({ status: "pledged", tier: "none" }, "give")).toEqual({
      status: null,
      tier: null,
      q: null,
      page: 1,
    })

    // Back campaigns reject donation-only statuses and invalid UUIDs
    expect(
      parseSupportersRosterFilters({ status: "awaiting_transfer", tier: "not-a-uuid", page: "0" }, "back")
    ).toEqual({
      status: null,
      tier: null,
      q: null,
      page: 1,
    })

    expect(parseSupportersRosterFilters({ tier: "none", page: "9999999" }, "back")).toEqual({
      status: null,
      tier: "none",
      q: null,
      page: SUPPORTERS_ROSTER_MAX_PAGE,
    })
  })

  it("builds clean reset, filtered, and export URLs + ASCII filenames", () => {
    expect(supportersRosterHref(CAMPAIGN)).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho`)
    expect(supportersRosterHref(CAMPAIGN, { status: null, tier: null, q: null, page: 1 })).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho`
    )
    expect(supportersRosterHref(CAMPAIGN, { status: "refund_due", tier: TIER_1, q: "GVA7", page: 3 })).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho?status=refund_due&tier=${TIER_1}&q=GVA7&page=3`
    )
    expect(supportersExportHref(CAMPAIGN, { status: "paid", tier: "none", q: "GVA7" })).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho/export?status=paid&tier=none&q=GVA7`
    )
    expect(supportersExportHref(CAMPAIGN)).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho/export`)
    expect(supportersExportFilename({ slug: "Xây Trường Bản Mây!" })).toBe("nguoi-ung-ho-xay-truong-ban-may.csv")

    expect(countActiveSupportersFilters({ status: null, tier: null, q: null })).toBe(0)
    expect(hasActiveSupportersFilters({ status: null, tier: null, q: null })).toBe(false)
    expect(countActiveSupportersFilters({ status: "paid", tier: "none", q: "GV" })).toBe(3)
    expect(hasActiveSupportersFilters({ status: "paid", tier: null, q: null })).toBe(true)
  })
})

describe("supporters-roster search sanitization & PostgREST injection safety", () => {
  it("strips control characters, collapses whitespace, and bounds length without splitting surrogate pairs", () => {
    expect(normalizeSupportersSearch("  \u0000\tNguyễn\r\n  Minh  ")).toBe("Nguyễn Minh")
    expect(normalizeSupportersSearch("  \u0000\n\t ")).toBeNull()
    expect(normalizeSupportersSearch("\u200b\u200c\uFEFF")).toBeNull()
    expect(normalizeSupportersSearch("0912\u200b345678")).toBe("0912345678")
    expect(parseSupportersRosterFilters({ q: "\u200b\u200c\uFEFF" }, "give").q).toBeNull()
    expect(countActiveSupportersFilters({ status: null, tier: null, q: "\u200b\u200c\uFEFF" })).toBe(0)
    expect(hasActiveSupportersFilters({ status: null, tier: null, q: "\u200b\u200c\uFEFF" })).toBe(false)
    expect(supportersRosterHref(CAMPAIGN, { q: "\u200b\u200c\uFEFF" })).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho`
    )
    expect(supportersExportHref(CAMPAIGN, { q: "\u200b\u200c\uFEFF" })).toBe(
      `/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho/export`
    )
    expect(supportersSearchFilter("\u200b\u200c\uFEFF")).toBeNull()
    const longEmoji = "😀".repeat(SUPPORTERS_QUERY_MAX_LENGTH + 10)
    expect(Array.from(normalizeSupportersSearch(longEmoji) ?? "")).toHaveLength(SUPPORTERS_QUERY_MAX_LENGTH)
  })

  it("normalizes spaced/dashed GV codes while keeping anonymous public_name unsearchable", () => {
    expect(supportersSearchFilter("gv 7k2m-9qx")).toBe(
      'reference_code.imatch."GV7K2M9QX",and(is_anonymous.is.false,public_name.imatch."gv 7k2m-9qx")'
    )
    // Punctuation-only query never collapses to an empty pattern that matches everything
    expect(supportersSearchFilter("---")).toBe(
      'reference_code.imatch."---",and(is_anonymous.is.false,public_name.imatch."---")'
    )
  })

  it("neutralizes PostgREST AST injection and never references PII columns or ilike", () => {
    const injection = '"),id.neq.0,or(campaign_id.neq.0),100%_\\*"'
    const filter = supportersSearchFilter(injection)
    expect(filter).not.toBeNull()
    expect(filter).not.toContain(".ilike.")
    const expectedPattern = '"\\"\\\\),id\\\\.neq\\\\.0,or\\\\(campaign_id\\\\.neq\\\\.0\\\\),100%_\\\\\\\\\\\\*\\""'
    expect(filter).toBe(
      `reference_code.imatch.${expectedPattern},and(is_anonymous.is.false,public_name.imatch.${expectedPattern})`
    )
    for (const forbidden of ["guest_email", "guest_name", "shipping_address", "contributor_user_id", "status_token"]) {
      expect(filter).not.toContain(forbidden)
    }
  })
})

describe("supporters-roster honest net-refund accounting & anonymous masking", () => {
  it("fails closed when refunds embed is missing or money amounts are invalid", () => {
    expect(() => mapSupporterRosterRow(makeRawRow({ refunds: undefined }))).toThrow(/ledger refunds/i)
    expect(() => mapSupporterRosterRow(makeRawRow({ refunds: null }))).toThrow(/ledger refunds/i)
    expect(() => mapSupporterRosterRow(makeRawRow({ intended_amount: "" }))).toThrow(/Invalid money amount/)
    expect(() => mapSupporterRosterRow(makeRawRow({ refunds: [{ amount: "NaN" }] }))).toThrow(/Invalid money amount/)
  })

  it("masks is_anonymous === true rows and scrubs public_name even when populated in DB", () => {
    const row = mapSupporterRosterRow(
      makeRawRow({
        is_anonymous: true,
        public_name: "LEAKED_SECRET_NAME",
      })
    )
    expect(row.is_anonymous).toBe(true)
    expect(row.public_name).toBeNull()
    expect(row.display_name).toBe(ANONYMOUS_SUPPORTER_LABEL)

    expect(supporterDisplayName({ is_anonymous: true, public_name: "LEAKED" })).toBe(ANONYMOUS_SUPPORTER_LABEL)
    expect(supporterDisplayName({ is_anonymous: false, public_name: "  " })).toBe("Người ủng hộ")
    expect(supporterDisplayName({ is_anonymous: false, public_name: "Lê Hoa" })).toBe("Lê Hoa")
  })

  it("computes honest net_received, overpaid, refund_due, and amount_due accurately", () => {
    // Paid overpaid pledge (before refund)
    const overpaidUnrefunded = mapSupporterRosterRow(
      makeRawRow({
        intended_amount: "500000",
        received_amount: "700000",
        status: "paid",
        refunds: [],
      })
    )
    expect(overpaidUnrefunded).toMatchObject({
      intended_amount: 500_000,
      received_amount: 700_000,
      refunded_amount: 0,
      net_received: 700_000,
      overpaid_amount: 200_000,
      refund_owed_amount: 200_000,
      amount_due: 0,
      is_overpaid: true,
      is_refund_due: false,
      needs_refund_attention: true,
    })

    // Paid overpaid pledge partially refunded -> remaining excess still owed
    const overpaidPartial = mapSupporterRosterRow(
      makeRawRow({
        intended_amount: 500_000,
        received_amount: 700_000,
        status: "paid",
        refunds: [{ amount: "50000" }, { amount: 25_000 }],
      })
    )
    expect(overpaidPartial).toMatchObject({
      refunded_amount: 75_000,
      net_received: 625_000,
      overpaid_amount: 125_000,
      refund_owed_amount: 125_000,
      is_overpaid: true,
    })

    // Paid overpaid pledge after full excess refund -> settled
    const overpaidSettled = mapSupporterRosterRow(
      makeRawRow({
        intended_amount: 500_000,
        received_amount: 700_000,
        status: "paid",
        refunds: [{ amount: 200_000 }],
      })
    )
    expect(overpaidSettled).toMatchObject({
      net_received: 500_000,
      overpaid_amount: 0,
      refund_owed_amount: 0,
      is_overpaid: false,
      needs_refund_attention: false,
    })

    // refund_due pledge with partial refund -> still owes net_received
    const refundDue = mapSupporterRosterRow(
      makeRawRow({
        intended_amount: 500_000,
        received_amount: 300_000,
        status: "refund_due",
        refunds: [{ amount: 100_000 }],
      })
    )
    expect(refundDue).toMatchObject({
      net_received: 200_000,
      overpaid_amount: 0,
      refund_owed_amount: 200_000,
      is_overpaid: false,
      is_refund_due: true,
      needs_refund_attention: true,
    })

    // partially_paid pledge with refund -> net amount_due = intended - (received - refunded)
    const partialPledge = mapSupporterRosterRow(
      makeRawRow({
        intended_amount: 500_000,
        received_amount: 300_000,
        status: "partially_paid",
        refunds: [{ amount: 50_000 }],
      })
    )
    expect(partialPledge).toMatchObject({
      net_received: 250_000,
      amount_due: 250_000,
      needs_refund_attention: false,
    })

    // Donation awaiting transfer
    const awaitingDonation = mapSupporterRosterRow(
      makeRawRow({
        kind: "donation",
        intended_amount: 200_000,
        received_amount: 0,
        status: "awaiting_transfer",
        reward_tier_id: null,
        fulfillment_status: null,
        refunds: [],
      })
    )
    expect(awaitingDonation).toMatchObject({
      kind: "donation",
      amount_due: 200_000,
      overpaid_amount: 0,
      refund_owed_amount: 0,
      needs_refund_attention: false,
    })
  })
})

describe("supporters-roster queries & pagination", () => {
  it("selects only explicit zero-PII columns + refunded ledger embed, with 50-row bounded pagination", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [makeRawRow()], count: 1 }), calls)
    const result = await listSupportersRoster(db as never, CAMPAIGN, {
      status: "paid",
      tier: TIER_1,
      q: "GVA7",
      page: 2,
    })

    expect(result.total).toBe(1)
    expect(result.rows).toHaveLength(1)
    expect(calls).toHaveLength(1)
    expect(calls[0].target).toBe("contributions")

    const selected = String(op(calls[0], "select")?.[0] ?? "")
    expect(selected).toBe(`${SUPPORTERS_ROSTER_COLUMNS}, refunds:ledger_entries!contribution_id(amount)`)
    expect(selected).not.toContain("*")
    for (const pii of ["guest_email", "guest_name", "shipping_address", "contributor_user_id", "status_token_hash"]) {
      expect(selected).not.toContain(pii)
    }

    expect(calls[0].ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
    expect(calls[0].ops).toContainEqual(["eq", "refunds.bucket", "refunded"])
    expect(calls[0].ops).toContainEqual(["eq", "status", "paid"])
    expect(calls[0].ops).toContainEqual(["eq", "reward_tier_id", TIER_1])
    expect(op(calls[0], "or")).toEqual([supportersSearchFilter("GVA7")])
    expect(op(calls[0], "range")).toEqual([SUPPORTERS_ROSTER_PAGE_SIZE, SUPPORTERS_ROSTER_PAGE_SIZE * 2 - 1])
  })

  it("handles PGRST103 cleanly by running an identical-filter count-only fallback", async () => {
    const calls: Call[] = []
    const db = fakeDb(
      (call) =>
        op(call, "range") ? { error: { code: "PGRST103", message: "Requested range not satisfiable" } } : { count: 7 },
      calls
    )
    const result = await listSupportersRoster(db as never, CAMPAIGN, {
      status: "refund_due",
      tier: "none",
      q: "GV",
      page: 99,
    })
    expect(result).toEqual({ rows: [], total: 7 })
    expect(calls).toHaveLength(2)
    expect(calls[1].ops).toContainEqual(["select", "id", { count: "exact", head: true }])
    expect(calls[1].ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
    expect(calls[1].ops).toContainEqual(["eq", "status", "refund_due"])
    expect(calls[1].ops).toContainEqual(["is", "reward_tier_id", null])
    expect(op(calls[1], "or")).toEqual([supportersSearchFilter("GV")])
  })

  it("composes search .or() and keyset cursor .or() as separate ANDed filters with limit + 1 lookahead", async () => {
    const calls: Call[] = []
    const cursor = { created_at: "2026-11-10T04:00:00.000Z", id: CONTRIB_1 }
    const db = fakeDb(
      () => ({
        data: [
          makeRawRow({ id: "a", created_at: "2026-11-09T04:00:00.000Z" }),
          makeRawRow({ id: "b", created_at: "2026-11-08T04:00:00.000Z" }),
          makeRawRow({ id: "c", created_at: "2026-11-07T04:00:00.000Z" }),
        ],
      }),
      calls
    )
    const batch = await listSupportersRosterKeyset(
      db as never,
      CAMPAIGN,
      { status: "paid", tier: null, q: "GVA7" },
      cursor,
      2
    )

    expect(batch.rows.map((r) => r.id)).toEqual(["a", "b"])
    expect(batch.hasMore).toBe(true)
    expect(batch.nextCursor).toEqual({ created_at: "2026-11-08T04:00:00.000Z", id: "b" })
    expect(op(calls[0], "limit")).toEqual([3])
    const orCalls = calls[0].ops.filter(([name]) => name === "or").map(([, expr]) => expr)
    expect(orCalls).toEqual([supportersSearchFilter("GVA7"), supportersCursorFilter(cursor)])
  })
})

describe("supporters-roster CSV serialization", () => {
  it("neutralizes DDE formulas, prepends UTF-8 BOM, and masks anonymous names", () => {
    const tierTitle = new Map([[TIER_1, '=HYPERLINK("http://evil","Quà")']])
    const anonRow = mapSupporterRosterRow(
      makeRawRow({
        id: "r-anon",
        reference_code: "GVANON001",
        is_anonymous: true,
        public_name: "SECRET_ANON_NAME",
        intended_amount: 500_000,
        received_amount: 600_000,
        refunds: [{ amount: 25_000 }],
      })
    )
    const ddeRow = mapSupporterRosterRow(
      makeRawRow({
        id: "r-dde",
        reference_code: "GVDDE0002",
        is_anonymous: false,
        public_name: "+CMD|' /C calc'!A0",
        status: "refund_due",
        intended_amount: 400_000,
        received_amount: 200_000,
        refunds: [],
        fulfillment_status: null,
      })
    )

    const csv = buildSupportersRosterCsv([anonRow, ddeRow], tierTitle)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const lines = csv.slice(1).split("\r\n")
    expect(lines[0]).toBe(SUPPORTERS_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)

    expect(csv).toContain(ANONYMOUS_SUPPORTER_LABEL)
    expect(csv).not.toContain("SECRET_ANON_NAME")
    expect(csv).toContain("'+CMD|' /C calc'!A0")
    expect(csv).toContain('"\'=HYPERLINK(""http://evil"",""Quà"")"')

    const anonCells = supporterCsvRow(anonRow, tierTitle)
    expect(anonCells[3]).toBe(ANONYMOUS_SUPPORTER_LABEL)
    expect(anonCells[4]).toBe("Có")
    expect(anonCells[6]).toBe(600_000)
    expect(anonCells[7]).toBe(25_000)
    expect(anonCells[8]).toBe(575_000)
    expect(anonCells[9]).toBe(75_000)
    expect(anonCells[10]).toBe(75_000)
  })
})
