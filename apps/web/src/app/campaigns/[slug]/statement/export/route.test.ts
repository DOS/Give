import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus } from "@/lib/campaigns"
import {
  STATEMENT_CSV_HEADERS,
  STATEMENT_EXPORT_BATCH_SIZE,
  STATEMENT_EXPORT_MAX_ROWS,
  type StatementCursor,
  type StatementRow,
} from "@/lib/statement"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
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
    throw new Error("dbService must not be called in public statement export")
  },
}))

const { GET, dynamic } = await import("./route")

function campaignRow(status: CampaignStatus = "live", extra: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    status,
    title: "Xây trường Bản Mây",
    ...extra,
  }
}

const TOTALS_ROW = {
  id: CAMPAIGN_ID,
  type: "give",
  asset: "VND",
  goal_amount: 50_000_000,
  pledged_amount: 0,
  paid_amount: 1_500_000,
  disbursable_amount: 1_500_000,
  disbursed_amount: 500_000,
  refunded_amount: 0,
  unexplained_out_amount: 0,
  unexplained_out_count: 0,
  supporters_count: 2,
  other_in_amount: 0,
  refund_owed_amount: 0,
  backers_count: 0,
  payments_stopped_at: null,
  payments_stopped_note: null,
  own_transfer_amount: 0,
}

function statementRow(overrides: Partial<StatementRow> = {}): StatementRow {
  return {
    id: "tx-1",
    direction: "in",
    asset: "VND",
    amount: 500_000,
    booked_at: "2026-11-10T02:30:00.000Z",
    booked_date_only: false,
    after_close: false,
    matched: true,
    counterparty_account_masked: null,
    explained: null,
    purpose: null,
    category: null,
    recipient: null,
    is_refund: null,
    explained_at: null,
    donor_name: "Cô Ba",
    donor_anonymous: false,
    in_explanation: null,
    in_explained_at: null,
    own_transfer_id: null,
    own_transfer_at: null,
    own_transfer_label: null,
    return_of: null,
    returned_by: null,
    returned_at: null,
    return_bank_fee: null,
    milestone_id: null,
    ...overrides,
  }
}

function makeRequest(slug = SLUG, query = "") {
  const suffix = query ? `?${query}` : ""
  return new NextRequest(`https://give.dos.me/campaigns/${encodeURIComponent(slug)}/statement/export${suffix}`)
}

/** Parses `statementCursorFilter` output back into `{ booked_at, id }`. */
function parseKeysetOr(filter: string | undefined): StatementCursor | null {
  if (!filter) return null
  const match = filter.match(
    /^booked_at\.lt\."((?:\\.|[^"\\])*)",and\(booked_at\.eq\."((?:\\.|[^"\\])*)",id\.lt\."((?:\\.|[^"\\])*)"\)$/
  )
  if (!match || match[1] !== match[2]) throw new Error(`unexpected keyset .or() filter: ${filter}`)
  const unquote = (raw: string) => raw.replaceAll('\\"', '"').replaceAll("\\\\", "\\")
  return { booked_at: unquote(match[1]), id: unquote(match[3]) }
}

/** Compares two statement rows in `(booked_at DESC, id DESC)` order, matching Postgres `ORDER BY`. */
function compareStatementDesc(a: Pick<StatementRow, "booked_at" | "id">, b: Pick<StatementRow, "booked_at" | "id">) {
  const timeDiff = Date.parse(b.booked_at) - Date.parse(a.booked_at)
  if (timeDiff !== 0) return timeDiff
  if (a.id === b.id) return 0
  return a.id < b.id ? 1 : -1
}

/** Simulates PostgREST filtering, keyset cursor, `(booked_at DESC, id DESC)` sort, and `.limit(n)`. */
function queryStatementDataset(dataset: readonly StatementRow[], call: Call): StatementRow[] {
  let rows = [...dataset]
  for (const [, col, val] of call.ops.filter(([name]) => name === "eq")) {
    if (col === "direction") rows = rows.filter((r) => r.direction === val)
    if (col === "explained") rows = rows.filter((r) => r.explained === val)
    if (col === "milestone_id") rows = rows.filter((r) => r.milestone_id === val)
    if (col === "category") rows = rows.filter((r) => r.category === val)
  }
  for (const [, col, val] of call.ops.filter(([name]) => name === "gte")) {
    if (col === "booked_at") rows = rows.filter((r) => Date.parse(r.booked_at) >= Date.parse(String(val)))
  }
  for (const [, col, val] of call.ops.filter(([name]) => name === "lt")) {
    if (col === "booked_at") rows = rows.filter((r) => Date.parse(r.booked_at) < Date.parse(String(val)))
  }
  for (const [, rawOr] of call.ops.filter(([name]) => name === "or")) {
    const expr = String(rawOr)
    if (expr.startsWith("booked_at.lt.")) {
      const cursor = parseKeysetOr(expr)
      if (cursor) {
        const cursorTime = Date.parse(cursor.booked_at)
        rows = rows.filter((r) => {
          const rowTime = Date.parse(r.booked_at)
          return rowTime < cursorTime || (rowTime === cursorTime && r.id < cursor.id)
        })
      }
      continue
    }
    const searchMatch = expr.match(
      /^and\(donor_anonymous\.not\.is\.true,donor_name\.imatch\."((?:\\.|[^"\\])*)"\),and\(explained\.is\.true,recipient\.imatch\."((?:\\.|[^"\\])*)"\),and\(explained\.is\.true,purpose\.imatch\."((?:\\.|[^"\\])*)"\),and\(explained\.is\.true,is_refund\.not\.is\.true,counterparty_account_masked\.imatch\."((?:\\.|[^"\\])*)"\)$/
    )
    if (!searchMatch) throw new Error(`unexpected .or() filter: ${expr}`)
    const unquotePostgrest = (raw: string) => raw.replaceAll('\\"', '"').replaceAll("\\\\", "\\")
    const re = new RegExp(unquotePostgrest(searchMatch[1]), "i")
    rows = rows.filter(
      (r) =>
        (r.donor_anonymous !== true && r.donor_name != null && re.test(r.donor_name)) ||
        (r.explained === true && r.recipient != null && re.test(r.recipient)) ||
        (r.explained === true && r.purpose != null && re.test(r.purpose)) ||
        (r.explained === true &&
          r.is_refund !== true &&
          r.counterparty_account_masked != null &&
          re.test(r.counterparty_account_masked))
    )
  }
  rows.sort(compareStatementDesc)
  const limit = op(call, "limit")?.[0] as number | undefined
  return limit != null ? rows.slice(0, limit) : rows
}

/** Generates deterministic newest-first rows (valid distinct timestamps + lexicographically sortable IDs). */
function makeSortedRows(count: number, customize?: (idx: number) => Partial<StatementRow>): StatementRow[] {
  const baseMs = Date.parse("2026-11-30T12:00:00.000Z")
  return Array.from({ length: count }, (_, idx) => {
    const rank = count - idx
    return statementRow({
      id: `tx-${String(rank).padStart(6, "0")}`,
      booked_at: new Date(baseMs - idx * 60_000).toISOString(),
      amount: 1000 + idx,
      ...(customize ? customize(idx) : {}),
    })
  })
}

beforeEach(() => {
  state.anonCalls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignRow("live") }
    if (call.target === "public_campaigns") return { data: TOTALS_ROW }
    if (call.target === "public_statement") {
      return { data: [statementRow()], count: 1 }
    }
    return undefined
  }
})

describe("GET /campaigns/[slug]/statement/export (DOS/Give#336)", () => {
  it("marks route dynamic and exports formula-safe CSV with UTF-8 BOM and public cache/security headers", async () => {
    expect(dynamic).toBe("force-dynamic")

    const rows: StatementRow[] = [
      statementRow({
        id: "tx-in",
        direction: "in",
        amount: 500_000,
        donor_name: "=cmd|'/C calc'!A0",
        donor_anonymous: false,
      }),
      statementRow({
        id: "tx-anon",
        direction: "in",
        amount: 200_000,
        donor_name: "Secret Leak Name",
        donor_anonymous: true,
      }),
      statementRow({
        id: "tx-out",
        direction: "out",
        amount: 350_000,
        matched: false,
        explained: true,
        category: "goods",
        recipient: "  =SUM(1,2)",
        purpose: 'Mua sách, "tập viết"\nđợt 1',
        counterparty_account_masked: "****1234",
        explained_at: "2026-11-11T03:00:00.000Z",
        donor_name: null,
        donor_anonymous: null,
      }),
      statementRow({
        id: "tx-refund",
        direction: "out",
        amount: 100_000,
        matched: false,
        explained: true,
        is_refund: true,
        category: "refund",
        recipient: "@attacker",
        purpose: "+123 refund note",
        counterparty_account_masked: "SHOULD_NOT_SHOW",
        explained_at: "2026-11-12T03:00:00.000Z",
        donor_name: null,
        donor_anonymous: null,
      }),
      statementRow({
        id: "tx-unexplained",
        direction: "out",
        amount: 150_000,
        matched: false,
        explained: false,
        donor_name: null,
        donor_anonymous: null,
      }),
      statementRow({
        id: "tx-own",
        direction: "out",
        amount: 1_000_000,
        matched: false,
        explained: true,
        own_transfer_id: "own-1",
        own_transfer_at: "2026-11-12T03:00:00.000Z",
        own_transfer_label: "Chuyển sang tài khoản mới",
        donor_name: null,
        donor_anonymous: null,
      }),
      statementRow({
        id: "tx-inbound-other",
        direction: "in",
        amount: 50_000,
        matched: false,
        in_explanation: "interest",
        in_explained_at: "2026-11-12T03:00:00.000Z",
        donor_name: null,
        donor_anonymous: null,
      }),
      statementRow({
        id: "tx-returned-in",
        direction: "in",
        amount: 95_000,
        matched: false,
        return_of: "tx-returned-out",
        returned_at: "2026-11-13T03:00:00.000Z",
        return_bank_fee: 5_000,
        donor_name: null,
        donor_anonymous: null,
      }),
    ]

    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        if (op(call, "in")) {
          return {
            data: [
              {
                id: "tx-returned-out",
                direction: "out",
                is_refund: false,
                amount: 100_000,
                booked_at: "2026-11-12T03:00:00.000Z",
              },
            ],
          }
        }
        return { data: rows, count: rows.length }
      }
      return undefined
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })

    expect(res.status).toBe(200)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens).toEqual([undefined])
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="sao-ke-${SLUG}.csv"`)
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=60, stale-while-revalidate=300")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("x-statement-truncated")).toBeNull()

    // Never queries private tables or public_disbursement_evidence.
    const targets = state.anonCalls.map((c) => c.target)
    expect(targets).not.toContain("public_disbursement_evidence")
    expect(targets).not.toContain("disbursement_evidence")
    expect(targets).not.toContain("contributions")
    expect(targets).not.toContain("bank_transactions")

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    expect(body.startsWith("\uFEFF")).toBe(true)
    const cleanBody = body.slice(1)

    // Header row exact match
    expect(cleanBody.split("\r\n")[0]).toBe(STATEMENT_CSV_HEADERS.join(","))

    // Neutralizes formula payloads
    expect(cleanBody).toContain("'=cmd|'/C calc'!A0")
    expect(cleanBody).toContain('"\'  =SUM(1,2) (TK ****1234)"')
    expect(cleanBody).toContain("'@attacker")
    expect(cleanBody).toContain("'+123 refund note")

    // Positive numeric VND amounts stay plain digits (no prefix quote)
    expect(cleanBody).toContain(",500000,")
    expect(cleanBody).toContain(",350000,")

    // Anonymous donor stays Ẩn danh; refund masked account does not leak
    expect(cleanBody).not.toContain("Secret Leak Name")
    expect(cleanBody).toContain("Ẩn danh")
    expect(cleanBody).not.toContain("SHOULD_NOT_SHOW")

    // Embedded quotes and newlines escaped per RFC-4180
    expect(cleanBody).toContain('"Mua sách, ""tập viết""\nđợt 1"')

    // Own transfer, inbound non-donation, and returned transfer labels included cleanly
    expect(cleanBody).toContain("Chuyển tài khoản")
    expect(cleanBody).toContain("Lãi ngân hàng")
    expect(cleanBody).toContain("Ngân hàng trả lại khoản chi")
    expect(cleanBody).toContain("Người tổ chức chưa giải trình khoản chi này.")
  })

  it.each([
    ["all", []],
    ["in", [["direction", "in"]]],
    ["out", [["direction", "out"]]],
    [
      "unexplained",
      [
        ["direction", "out"],
        ["explained", false],
      ],
    ],
    ["invalid-filter", []],
  ] as const)("parses filter=%s safely via parseStatementParams", async (filterParam, expectedEqs) => {
    await GET(makeRequest(SLUG, `filter=${filterParam}`), { params: Promise.resolve({ slug: SLUG }) })
    const stmtCall = state.anonCalls.find((c) => c.target === "public_statement")
    const eqs = stmtCall?.ops.filter(([name]) => name === "eq").map((o) => o.slice(1))
    expect(eqs).toEqual([["campaign_id", CAMPAIGN_ID], ...expectedEqs])
  })

  it.each([
    ["invalid uppercase slug", "INVALID"],
    ["too long slug", "a".repeat(81)],
    ["path traversal slug", "../secret"],
  ])("returns 404 without querying DB for %s", async (_label, badSlug) => {
    const res = await GET(makeRequest(badSlug), { params: Promise.resolve({ slug: badSlug }) })
    expect(res.status).toBe(404)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(state.anonCalls).toHaveLength(0)
  })

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const)(
    "returns 404 for non-public campaign status %s (including pre-launch approved teasers)",
    async (status) => {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return { data: campaignRow(status, status === "approved" ? { prelaunch_public: true } : {}) }
        }
        return undefined
      }
      const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
      expect(res.status).toBe(404)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(state.anonCalls.some((c) => c.target === "public_statement")).toBe(false)
    }
  )

  it("returns 404 when campaign is missing or getMoneyTotals returns null", async () => {
    state.anonHandler = () => ({ data: null })
    const missing = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(missing.status).toBe(404)

    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: null }
      if (call.target === "public_statement") return { data: [], count: 0 }
      return undefined
    }
    const noTotals = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(noTotals.status).toBe(404)
  })

  it("paginates via keyset cursor and caps at 5,000 rows with X-Statement-Truncated header when total > 5,000", async () => {
    const dataset = makeSortedRows(STATEMENT_EXPORT_MAX_ROWS + 250)
    let statementCalls = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("succeeded") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        statementCalls += 1
        expect(op(call, "range")).toBeUndefined()
        expect(op(call, "limit")).toEqual([STATEMENT_EXPORT_BATCH_SIZE + 1])
        return { data: queryStatementDataset(dataset, call) }
      }
      return undefined
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-statement-truncated")).toBe("true")
    expect(statementCalls).toBe(STATEMENT_EXPORT_MAX_ROWS / STATEMENT_EXPORT_BATCH_SIZE)

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    // 1 header row + 5,000 data rows, preserving newest-first order
    expect(lines).toHaveLength(STATEMENT_EXPORT_MAX_ROWS + 1)
    expect(lines[0]).toBe(STATEMENT_CSV_HEADERS.join(","))
    expect(lines[1].split(",")[3]).toBe("1000")
    expect(lines.at(-1)?.split(",")[3]).toBe(String(1000 + STATEMENT_EXPORT_MAX_ROWS - 1))
  })

  it("returns 503 with no-store when database query fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    state.anonHandler = () => ({ error: { code: "57014", message: "timeout" } })
    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(await res.text()).toBe("")
    log.mockRestore()
  })

  it("exports BOM + header only without truncation header for an empty statement", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") return { data: [] }
      return undefined
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-statement-truncated")).toBeNull()
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    expect(body).toBe(`\uFEFF${STATEMENT_CSV_HEADERS.join(",")}`)
  })

  it("omits X-Statement-Truncated at exact 5,000-row boundary and handles partial last batch cleanly", async () => {
    const runWithTotal = async (total: number) => {
      const dataset = makeSortedRows(total)
      let calls = 0
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignRow("live") }
        if (call.target === "public_campaigns") return { data: TOTALS_ROW }
        if (call.target === "public_statement") {
          calls += 1
          return { data: queryStatementDataset(dataset, call) }
        }
        return undefined
      }
      const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
      const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
      return { res, calls, lines: body.slice(1).split("\r\n") }
    }

    const partial = await runWithTotal(STATEMENT_EXPORT_BATCH_SIZE + 250)
    expect(partial.res.status).toBe(200)
    expect(partial.res.headers.get("x-statement-truncated")).toBeNull()
    expect(partial.calls).toBe(2)
    expect(partial.lines).toHaveLength(STATEMENT_EXPORT_BATCH_SIZE + 251)

    const exactMax = await runWithTotal(STATEMENT_EXPORT_MAX_ROWS)
    expect(exactMax.res.status).toBe(200)
    expect(exactMax.res.headers.get("x-statement-truncated")).toBeNull()
    expect(exactMax.calls).toBe(STATEMENT_EXPORT_MAX_ROWS / STATEMENT_EXPORT_BATCH_SIZE)
    expect(exactMax.lines).toHaveLength(STATEMENT_EXPORT_MAX_ROWS + 1)

    const oneOverMax = await runWithTotal(STATEMENT_EXPORT_MAX_ROWS + 1)
    expect(oneOverMax.res.status).toBe(200)
    expect(oneOverMax.res.headers.get("x-statement-truncated")).toBe("true")
    expect(oneOverMax.calls).toBe(STATEMENT_EXPORT_MAX_ROWS / STATEMENT_EXPORT_BATCH_SIZE)
    expect(oneOverMax.lines).toHaveLength(STATEMENT_EXPORT_MAX_ROWS + 1)
  })

  it("never drops rows when unexplained transactions are explained mid-export (DOS/Give#353)", async () => {
    // 750 unexplained rows (batch 1 = 500, batch 2 = 250). After batch 1 is read,
    // 250 rows from batch 1 are explained and leave `filter=unexplained`. Offset
    // pagination would shift offsets and skip rows 500..749; keyset pagination keeps them all.
    const totalUnexplained = STATEMENT_EXPORT_BATCH_SIZE + 250
    const dataset = makeSortedRows(totalUnexplained, (idx) => ({
      direction: "out",
      matched: false,
      explained: false,
      donor_name: null,
      donor_anonymous: null,
      amount: 10_000 + idx,
    }))
    let batchCalls = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        batchCalls += 1
        if (batchCalls === 2) {
          // Explain 250 rows already fetched in batch 1 before batch 2 runs.
          for (let i = 0; i < 250; i += 1) {
            dataset[i] = { ...dataset[i], explained: true, purpose: "Đã giải trình" }
          }
        }
        return { data: queryStatementDataset(dataset, call) }
      }
      return undefined
    }

    const res = await GET(makeRequest(SLUG, "filter=unexplained"), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-statement-truncated")).toBeNull()
    expect(batchCalls).toBe(2)

    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    const dataLines = body.slice(1).split("\r\n").slice(1)
    expect(dataLines).toHaveLength(totalUnexplained)
    const amounts = dataLines.map((line) => Number(line.split(",")[3]))
    expect(amounts[0]).toBe(10_000)
    expect(amounts[STATEMENT_EXPORT_BATCH_SIZE]).toBe(10_000 + STATEMENT_EXPORT_BATCH_SIZE)
    expect(amounts.at(-1)).toBe(10_000 + totalUnexplained - 1)
    expect(new Set(amounts).size).toBe(totalUnexplained)
  })

  it("tie-breaks identical booked_at timestamps deterministically by id DESC across batch boundaries (DOS/Give#353)", async () => {
    const sharedBookedAt = "2026-11-15T00:00:00.000Z"
    const total = STATEMENT_EXPORT_BATCH_SIZE + 5
    const dataset = Array.from({ length: total }, (_, idx) => {
      const rank = total - idx
      return statementRow({
        id: `00000000-0000-4000-8000-${String(rank).padStart(12, "0")}`,
        booked_at: sharedBookedAt,
        booked_date_only: true,
        amount: 20_000 + idx,
      })
    })
    let batchCalls = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        batchCalls += 1
        return { data: queryStatementDataset(dataset, call) }
      }
      return undefined
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-statement-truncated")).toBeNull()
    expect(batchCalls).toBe(2)

    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    const dataLines = body.slice(1).split("\r\n").slice(1)
    expect(dataLines).toHaveLength(total)
    const amounts = dataLines.map((line) => Number(line.split(",")[3]))
    expect(amounts).toEqual(Array.from({ length: total }, (_, idx) => 20_000 + idx))
  })

  it("ignores newer concurrent inserts above the cursor and includes older backfilled rows without duplication (DOS/Give#353)", async () => {
    const dataset = makeSortedRows(STATEMENT_EXPORT_BATCH_SIZE + 20, (idx) => ({ amount: 30_000 + idx }))
    let batchCalls = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        batchCalls += 1
        if (batchCalls === 2) {
          // Concurrent newer row arrives before the cursor (must not duplicate boundary rows)
          // and an older backfilled row arrives after the cursor (must be picked up cleanly).
          dataset.unshift(
            statementRow({
              id: "tx-999999",
              booked_at: "2026-12-01T00:00:00.000Z",
              amount: 999_999,
            })
          )
          dataset.push(
            statementRow({
              id: "tx-000000",
              booked_at: "2026-01-01T00:00:00.000Z",
              amount: 111_111,
            })
          )
        }
        return { data: queryStatementDataset(dataset, call) }
      }
      return undefined
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-statement-truncated")).toBeNull()
    expect(batchCalls).toBe(2)

    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    const dataLines = body.slice(1).split("\r\n").slice(1)
    expect(dataLines).toHaveLength(STATEMENT_EXPORT_BATCH_SIZE + 21)
    const amounts = dataLines.map((line) => Number(line.split(",")[3]))
    expect(new Set(amounts).size).toBe(STATEMENT_EXPORT_BATCH_SIZE + 21)
    expect(amounts).not.toContain(999_999)
    expect(amounts.at(-1)).toBe(111_111)
  })

  it("stops cleanly without truncation header when the lone lookahead row leaves the set before the next batch (DOS/Give#353)", async () => {
    const dataset = makeSortedRows(STATEMENT_EXPORT_BATCH_SIZE + 1, () => ({
      direction: "out",
      matched: false,
      explained: false,
      donor_name: null,
      donor_anonymous: null,
    }))
    let batchCalls = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        batchCalls += 1
        if (batchCalls === 2) {
          // The 501st row that triggered hasMore=true on batch 1 is explained before batch 2 runs.
          dataset[STATEMENT_EXPORT_BATCH_SIZE] = {
            ...dataset[STATEMENT_EXPORT_BATCH_SIZE],
            explained: true,
          }
        }
        return { data: queryStatementDataset(dataset, call) }
      }
      return undefined
    }

    const res = await GET(makeRequest(SLUG, "filter=unexplained"), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-statement-truncated")).toBeNull()
    expect(batchCalls).toBe(2)
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    expect(body.slice(1).split("\r\n")).toHaveLength(STATEMENT_EXPORT_BATCH_SIZE + 1)
  })

  it("terminates safely if a backend returns a non-advancing cursor (DOS/Give#353)", async () => {
    const repeated = makeSortedRows(STATEMENT_EXPORT_BATCH_SIZE + 1)
    let batchCalls = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        batchCalls += 1
        return { data: repeated }
      }
      return undefined
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(batchCalls).toBe(2)
    expect(res.headers.get("x-statement-truncated")).toBe("true")
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    expect(body.slice(1).split("\r\n")).toHaveLength(STATEMENT_EXPORT_BATCH_SIZE + 1)
  })

  it("chunks returned-transfer pair queries in batches of 100 and degrades gracefully on pair lookup failure", async () => {
    const returnedRows = makeSortedRows(125, (i) => ({
      id: `in-${String(125 - i).padStart(4, "0")}`,
      direction: "in",
      matched: false,
      return_of: `out-${i}`,
      donor_name: null,
      donor_anonymous: null,
    }))
    const pairInBatchSizes: number[] = []
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        const inArgs = op(call, "in")?.[1] as string[] | undefined
        if (inArgs) {
          pairInBatchSizes.push(inArgs.length)
          return { error: { code: "57014", message: "pair timeout" } }
        }
        return { data: queryStatementDataset(returnedRows, call) }
      }
      return undefined
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(pairInBatchSizes).toEqual([100, 25])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    expect(body.slice(1).split("\r\n")).toHaveLength(126)
  })
})

describe("GET /campaigns/[slug]/statement/export with filters & search (DOS/Give#358)", () => {
  const MILESTONE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
  const MILESTONE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

  it("filters CSV export by milestone, category, VN date range, and search query while enforcing zero-PII boundary", async () => {
    const dataset: StatementRow[] = [
      statementRow({
        id: "tx-match-disb",
        direction: "out",
        amount: 400_000,
        booked_at: "2026-11-10T16:30:00.000Z", // 23:30 VN on 2026-11-10 (inside [11-10, 11-10])
        matched: false,
        explained: true,
        category: "goods",
        recipient: "Nhà sách 100%",
        purpose: "Mua vở đợt 1",
        counterparty_account_masked: "****1234",
        milestone_id: MILESTONE_A,
        donor_name: null,
        donor_anonymous: null,
      }),
      statementRow({
        id: "tx-next-day-vn",
        direction: "out",
        amount: 300_000,
        booked_at: "2026-11-10T17:00:00.000Z", // 00:00 VN on 2026-11-11 (outside [11-10, 11-10])
        matched: false,
        explained: true,
        category: "goods",
        recipient: "Nhà sách 100%",
        purpose: "Mua vở đợt 2",
        milestone_id: MILESTONE_A,
        donor_name: null,
        donor_anonymous: null,
      }),
      statementRow({
        id: "tx-other-milestone",
        direction: "out",
        amount: 200_000,
        booked_at: "2026-11-10T05:00:00.000Z",
        matched: false,
        explained: true,
        category: "goods",
        recipient: "Nhà sách 100%",
        purpose: "Mua vở mốc khác",
        milestone_id: MILESTONE_B,
        donor_name: null,
        donor_anonymous: null,
      }),
      statementRow({
        id: "tx-anon-secret",
        direction: "in",
        amount: 500_000,
        booked_at: "2026-11-10T05:00:00.000Z",
        matched: true,
        donor_name: "Secret Anonymous Donor",
        donor_anonymous: true,
      }),
      statementRow({
        id: "tx-refund-masked",
        direction: "out",
        amount: 100_000,
        booked_at: "2026-11-10T05:00:00.000Z",
        matched: false,
        explained: true,
        is_refund: true,
        category: "refund",
        recipient: "Không công khai",
        purpose: "Hoàn tiền",
        counterparty_account_masked: "****9876",
        donor_name: null,
        donor_anonymous: null,
      }),
    ]

    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") return { data: queryStatementDataset(dataset, call) }
      return undefined
    }

    // Combined filters + literal "%" in q matches ONLY tx-match-disb
    const res = await GET(
      makeRequest(
        SLUG,
        `filter=out&milestone=${MILESTONE_A}&category=goods&from=2026-11-10&to=2026-11-10&q=${encodeURIComponent("100%")}`
      ),
      { params: Promise.resolve({ slug: SLUG }) }
    )
    expect(res.status).toBe(200)
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    const lines = body.slice(1).split("\r\n")
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain("400000")
    expect(lines[1]).toContain("Nhà sách 100%")

    // Searching for an anonymous donor's hidden name returns 0 rows (never leaks!)
    const anonRes = await GET(makeRequest(SLUG, `q=${encodeURIComponent("Secret Anonymous")}`), {
      params: Promise.resolve({ slug: SLUG }),
    })
    const anonBody = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await anonRes.arrayBuffer()))
    expect(anonBody.slice(1).split("\r\n")).toHaveLength(1)

    // Searching for a refund's masked account returns 0 rows
    const refundRes = await GET(makeRequest(SLUG, "q=9876"), {
      params: Promise.resolve({ slug: SLUG }),
    })
    const refundBody = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      new Uint8Array(await refundRes.arrayBuffer())
    )
    expect(refundBody.slice(1).split("\r\n")).toHaveLength(1)

    // Pasting a displayed masked account ("****1234") matches literal asterisks cleanly
    const maskedRes = await GET(makeRequest(SLUG, `q=${encodeURIComponent("****1234")}`), {
      params: Promise.resolve({ slug: SLUG }),
    })
    const maskedBody = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      new Uint8Array(await maskedRes.arrayBuffer())
    )
    const maskedLines = maskedBody.slice(1).split("\r\n")
    expect(maskedLines).toHaveLength(2)
    expect(maskedLines[1]).toContain("TK ****1234")

    // Literal "*" must NOT cross-match rows that only contain "%"
    const starRes = await GET(makeRequest(SLUG, `filter=out&milestone=${MILESTONE_B}&q=${encodeURIComponent("*")}`), {
      params: Promise.resolve({ slug: SLUG }),
    })
    const starBody = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await starRes.arrayBuffer()))
    expect(starBody.slice(1).split("\r\n")).toHaveLength(1)
  })

  it("preserves keyset pagination across multiple batches when search query q and filters are active", async () => {
    const totalMatching = STATEMENT_EXPORT_BATCH_SIZE + 120
    const dataset = [
      ...makeSortedRows(totalMatching, (idx) => ({
        direction: "in",
        donor_name: `Cô Ba #${idx}`,
        donor_anonymous: false,
        amount: 50_000 + idx,
      })),
      ...makeSortedRows(50, (idx) => ({
        id: `tx-other-${idx}`,
        direction: "in",
        donor_name: "Người khác",
        donor_anonymous: false,
        amount: 1_000 + idx,
      })),
    ]
    let batchCalls = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        batchCalls += 1
        return { data: queryStatementDataset(dataset, call) }
      }
      return undefined
    }

    const res = await GET(makeRequest(SLUG, `filter=in&q=${encodeURIComponent("Cô Ba")}`), {
      params: Promise.resolve({ slug: SLUG }),
    })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-statement-truncated")).toBeNull()
    expect(batchCalls).toBe(2)

    // Batch 2 must send BOTH search .or() and keyset cursor .or()
    const stmtCalls = state.anonCalls.filter((c) => c.target === "public_statement")
    expect(stmtCalls[0].ops.filter(([n]) => n === "or")).toHaveLength(1)
    expect(stmtCalls[1].ops.filter(([n]) => n === "or")).toHaveLength(2)

    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
    const dataLines = body.slice(1).split("\r\n").slice(1)
    expect(dataLines).toHaveLength(totalMatching)
    expect(dataLines.every((line) => line.includes("Cô Ba"))).toBe(true)
    expect(dataLines.some((line) => line.includes("Người khác"))).toBe(false)
  })
})
