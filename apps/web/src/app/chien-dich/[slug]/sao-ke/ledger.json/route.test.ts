import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus } from "@/lib/campaigns"
import { STATEMENT_EXPORT_MAX_ROWS, type StatementCursor, type StatementRow } from "@/lib/statement"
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
    throw new Error("dbService must never be called from /chien-dich/[slug]/sao-ke/ledger.json")
  },
}))

const { dynamic, GET, HEAD } = await import("./route")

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
  unexplained_out_amount: 1,
  unexplained_out_count: 1,
  supporters_count: 2,
  other_in_amount: 100_000,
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
    counterparty_account_masked: "****1234",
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
  return new NextRequest(`https://give.dos.me/chien-dich/${encodeURIComponent(slug)}/sao-ke/ledger.json${suffix}`)
}

function parseKeysetOr(filter: string | undefined): StatementCursor | null {
  if (!filter) return null
  const match = filter.match(
    /^booked_at\.lt\."((?:\\.|[^"\\])*)",and\(booked_at\.eq\."((?:\\.|[^"\\])*)",id\.lt\."((?:\\.|[^"\\])*)"\)$/
  )
  if (!match || match[1] !== match[2]) throw new Error(`unexpected keyset .or() filter: ${filter}`)
  const unquote = (raw: string) => raw.replaceAll('\\"', '"').replaceAll("\\\\", "\\")
  return { booked_at: unquote(match[1]), id: unquote(match[3]) }
}

beforeEach(() => {
  state.anonCalls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignRow("live") }
    if (call.target === "public_campaigns") return { data: TOTALS_ROW }
    if (call.target === "public_statement") return { data: [statementRow()] }
    return undefined
  }
})

describe("GET / HEAD /chien-dich/[slug]/sao-ke/ledger.json (DOS/Give#1614)", () => {
  it("returns schema 1.0 zero-PII JSON ledger with CDN headers, zero Set-Cookie, anonymous dbAs(), and <=99% cap", async () => {
    expect(dynamic).toBe("force-dynamic")

    const res = await GET(makeRequest(SLUG, "q=GV123456"), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens).toEqual([undefined])

    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("set-cookie")).toBeNull()

    const bodyText = await res.text()
    expect(bodyText).not.toContain("GV123456")
    expect(bodyText).not.toContain("****1234")

    const json = JSON.parse(bodyText)
    expect(json).toMatchObject({
      schema_version: "1.0",
      source: "give.public_statement",
      currency: "VND",
      truncated: false,
      row_count: 1,
      methodology: {
        zero_custody: true,
        pii_included: false,
      },
      filters: {
        filter: "all",
        q_applied: true,
      },
      totals: {
        paid_vnd: "1500000",
        other_in_vnd: "100000",
        verified_inflow_vnd: "1400000",
        disbursed_vnd: "500000",
        explained_out_vnd: "499999",
        unexplained_out_vnd: "1",
        unexplained_out_count: 1,
        disbursements_explained_percent: 99,
      },
    })
  })

  it("supports HEAD with identical headers and empty body", async () => {
    const res = await HEAD(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(await res.text()).toBe("")
  })

  it.each(["", "Bad_Slug", "UPPER", "a".repeat(81)])(
    "fails closed 404 no-store without touching DB for invalid slug '%s'",
    async (badSlug) => {
      const res = await GET(makeRequest(badSlug), { params: Promise.resolve({ slug: badSlug }) })
      expect(res.status).toBe(404)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("x-content-type-options")).toBe("nosniff")
      expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
      expect(state.anonCalls).toHaveLength(0)
    }
  )

  it.each<CampaignStatus>(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"])(
    "returns 404 no-store for non-public campaign status '%s'",
    async (status) => {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignRow(status) }
        return undefined
      }
      const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
      expect(res.status).toBe(404)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("set-cookie")).toBeNull()
    }
  )

  it("returns 404 no-store when public totals are missing", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: null }
      if (call.target === "public_statement") return { data: [] }
      return undefined
    }
    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(404)
    expect(res.headers.get("cache-control")).toBe("no-store")
  })

  it("sets X-Give-Truncated: true and truncated: true when rows exceed STATEMENT_EXPORT_MAX_ROWS", async () => {
    const baseMs = Date.parse("2026-12-01T12:00:00.000Z")
    const dataset = Array.from({ length: STATEMENT_EXPORT_MAX_ROWS + 2 }, (_, idx) => {
      const rank = STATEMENT_EXPORT_MAX_ROWS + 2 - idx
      return statementRow({
        id: `tx-${String(rank).padStart(6, "0")}`,
        booked_at: new Date(baseMs - idx * 60_000).toISOString(),
      })
    })
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        let rows = [...dataset]
        const orExpr = op(call, "or")?.[0] as string | undefined
        if (orExpr) {
          const cursor = parseKeysetOr(orExpr)
          if (cursor) {
            const cursorMs = Date.parse(cursor.booked_at)
            rows = rows.filter((r) => {
              const ms = Date.parse(r.booked_at)
              return ms < cursorMs || (ms === cursorMs && r.id < cursor.id)
            })
          }
        }
        const limit = (op(call, "limit")?.[0] as number | undefined) ?? rows.length
        return { data: rows.slice(0, limit) }
      }
      return undefined
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(200)
    expect(res.headers.get("x-give-truncated")).toBe("true")
    const json = await res.json()
    expect(json.truncated).toBe(true)
    expect(json.row_count).toBe(STATEMENT_EXPORT_MAX_ROWS)
  })

  it("fails closed 503 no-store on database errors without fabricating 0 totals", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.anonHandler = () => ({ data: null, error: { code: "57014", message: "timeout" } })

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(await res.json()).toEqual({ error: "statement_ledger_unavailable" })
    errorSpy.mockRestore()
  })

  it("fails closed 503 no-store when returned-transfer pair lookup fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow("live") }
      if (call.target === "public_campaigns") return { data: TOTALS_ROW }
      if (call.target === "public_statement") {
        if (op(call, "in")) {
          return { data: null, error: { code: "57014", message: "pair timeout" } }
        }
        return { data: [statementRow({ id: "tx-ret", direction: "in", return_of: "tx-out", matched: false })] }
      }
      return undefined
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(await res.json()).toEqual({ error: "statement_ledger_unavailable" })

    const headRes = await HEAD(makeRequest(), { params: Promise.resolve({ slug: SLUG }) })
    expect(headRes.status).toBe(503)
    expect(headRes.headers.get("cache-control")).toBe("no-store")
    expect(headRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(headRes.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(await headRes.text()).toBe("")
    errorSpy.mockRestore()
  })
})
