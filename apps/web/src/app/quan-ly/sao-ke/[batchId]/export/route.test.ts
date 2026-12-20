import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { STATEMENT_BATCH_AUDIT_CSV_HEADERS, STATEMENT_BATCH_EXPORT_MAX_ROWS } from "@/lib/statement-batches-workbench"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const OWNER = "11111111-1111-4111-8111-111111111111"
const OTHER_USER = "22222222-2222-4222-8222-222222222222"
const FINANCE_STAFF = "33333333-3333-4333-8333-333333333333"
const ACCOUNT_ID = "44444444-4444-4444-8444-444444444444"
const BATCH_ID = "55555555-5555-4555-8555-555555555555"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must not be called in statement batch audit CSV export")
  },
}))

const { GET, dynamic } = await import("./route")

const batchRecord = {
  id: BATCH_ID,
  batch_no: 7,
  receiving_account_id: ACCOUNT_ID,
  parser: "vcb_csv",
  period_from: "2026-11-01",
  period_to: "2026-11-10",
  row_count: 2,
  staged_at: "2026-11-10T08:00:00.000Z",
  imported_at: "2026-11-10T08:01:00.000Z",
}

const accountRecord = {
  id: ACCOUNT_ID,
  owner_user_id: OWNER,
  channel: "statement_import",
  bank_bin: "970436",
  account_number: "0011001234567",
  account_name: "NGUYEN VAN A",
  account_kind: "standard",
  public_statement_url: null,
  verification_status: "verified",
  verification_code: "XM123456",
  review_note: null,
  verified_at: "2026-11-01T00:00:00.000Z",
  created_at: "2026-11-01T00:00:00.000Z",
  updated_at: "2026-11-01T00:00:00.000Z",
  bindings: [],
}

function makeRequest(batchId = BATCH_ID, query = "") {
  const suffix = query ? `?${query}` : ""
  return new NextRequest(`https://give.vn/quan-ly/sao-ke/${encodeURIComponent(batchId)}/export${suffix}`)
}

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

function makeExportRow(rowNo: number, overrides: Record<string, unknown> = {}) {
  return {
    row_no: rowNo,
    booked_at: "2026-11-10T04:00:00.000Z",
    direction: "in",
    amount: 250_000,
    asset: "VND",
    status: "imported",
    bank_transaction_id: `tx-${rowNo}`,
    created_at: "2026-11-10T05:00:00.000Z",
    ...overrides,
  }
}

beforeEach(() => {
  state.session = {
    user: { id: OWNER, email: "owner@example.vn", name: "Chủ tài khoản" },
    accessToken: "owner-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "statement_import_batches") return { data: batchRecord }
    if (call.target === "receiving_accounts") return { data: accountRecord }
    if (call.target === "rpc:is_admin") return { data: false }
    if (call.target === "statement_import_rows") return { data: [makeExportRow(1)] }
    return { data: [] }
  }
})

describe("GET /quan-ly/sao-ke/[batchId]/export (DOS/Give#431)", () => {
  it("marks route force-dynamic and returns 401 with all 5 private headers when unauthenticated without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(makeRequest(), { params: Promise.resolve({ batchId: BATCH_ID }) })
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 with private headers for non-UUID batchId without touching DB", async () => {
    const res = await GET(makeRequest("not-a-uuid"), { params: Promise.resolve({ batchId: "not-a-uuid" }) })
    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 when batch does not exist", async () => {
    state.handler = (call) => {
      if (call.target === "statement_import_batches") return { data: null }
      return { data: null }
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ batchId: BATCH_ID }) })
    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.calls.some((c) => c.target === "statement_import_rows")).toBe(false)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 (never 403) when caller is neither account owner nor finance/admin staff, without querying statement_import_rows", async () => {
    state.session = {
      user: { id: OTHER_USER, email: "other@example.vn", name: "Người dùng khác" },
      accessToken: "other-jwt",
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ batchId: BATCH_ID }) })
    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["other-jwt"])
    expect(state.calls.some((c) => c.target === "statement_import_rows")).toBe(false)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("allows finance/admin staff to export another organizer's batch via caller dbAs", async () => {
    state.session = {
      user: { id: FINANCE_STAFF, email: "finance@give.vn", name: "Nhân viên tài chính" },
      accessToken: "finance-jwt",
    }
    state.handler = (call) => {
      if (call.target === "statement_import_batches") return { data: batchRecord }
      if (call.target === "receiving_accounts") return { data: accountRecord }
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "statement_import_rows") return { data: [makeExportRow(1)] }
      return { data: [] }
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ batchId: BATCH_ID }) })
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(state.tokens).toEqual(["finance-jwt"])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports strictly zero-PII DDE-safe UTF-8 BOM CSV with all 5 private headers and verifies SQL column minimization", async () => {
    state.handler = (call) => {
      if (call.target === "statement_import_batches") return { data: batchRecord }
      if (call.target === "receiving_accounts") return { data: accountRecord }
      if (call.target === "rpc:is_admin") return { data: false }
      if (call.target === "statement_import_rows") {
        return {
          data: [
            makeExportRow(1, {
              bank_transaction_id: "=cmd|'/C calc'!A0",
              // Even if a malicious mock returns extra PII properties, the serializer never emits them
              description: "LEAKED_BANK_MEMO_0912345678",
              counterparty_name: "LEAKED_COUNTERPARTY_NAME",
              counterparty_account_masked: "****9999",
              provider_tx_id: "LEAKED_PROVIDER_TX_ID",
              resolution_note: "LEAKED_RESOLUTION_NOTE",
            }),
            makeExportRow(2, {
              direction: "out",
              amount: 120_000,
              status: "ambiguous",
              bank_transaction_id: null,
            }),
          ],
        }
      }
      return { data: [] }
    }

    const res = await GET(makeRequest(), { params: Promise.resolve({ batchId: BATCH_ID }) })
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="sao-ke-kiem-toan-lan-7.csv"')
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("x-export-filtered")).toBeNull()
    expect(state.dbServiceCalls).toBe(0)

    // Strict SQL-layer minimization check
    const rowQueries = state.calls.filter((c) => c.target === "statement_import_rows")
    expect(rowQueries.length).toBeGreaterThan(0)
    for (const call of rowQueries) {
      const sel = String(op(call, "select")?.[0] ?? "")
      expect(sel).not.toContain("description")
      expect(sel).not.toContain("counterparty_name")
      expect(sel).not.toContain("counterparty_account_masked")
      expect(sel).not.toContain("provider_tx_id")
      expect(sel).not.toContain("resolution_note")
    }

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    const lines = body.slice(1).split("\r\n")
    expect(lines[0]).toBe(STATEMENT_BATCH_AUDIT_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)

    // DDE neutralized
    expect(body).toContain("'=cmd|'/C calc'!A0")

    // Zero-PII output assertions
    expect(body).not.toContain("LEAKED_BANK_MEMO")
    expect(body).not.toContain("LEAKED_COUNTERPARTY_NAME")
    expect(body).not.toContain("****9999")
    expect(body).not.toContain("LEAKED_PROVIDER_TX_ID")
    expect(body).not.toContain("LEAKED_RESOLUTION_NOTE")
    expect(body).not.toContain("0011001234567")
    expect(body).not.toContain("NGUYEN VAN A")
  })

  it("applies validated ?status= and ?direction= filters and sets X-Export-Filtered and suffixed filename", async () => {
    const res = await GET(makeRequest(BATCH_ID, "status=ambiguous&direction=out"), {
      params: Promise.resolve({ batchId: BATCH_ID }),
    })
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("x-export-filtered")).toBe("true")
    expect(res.headers.get("x-give-truncated")).toBe("false")
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="sao-ke-kiem-toan-lan-7-ambiguous-out.csv"'
    )

    const rowCall = state.calls.find((c) => c.target === "statement_import_rows")!
    const eqCalls = rowCall.ops.filter(([method]) => method === "eq").map(([, ...args]) => args)
    expect(eqCalls).toContainEqual(["status", "ambiguous"])
    expect(eqCalls).toContainEqual(["direction", "out"])
  })

  it("caps export at 5,000 rows via keyset pagination on row_no and sets X-Give-Truncated accurately", async () => {
    const runWithTotal = async (total: number) => {
      state.calls.length = 0
      state.handler = (call) => {
        if (call.target === "statement_import_batches") return { data: batchRecord }
        if (call.target === "receiving_accounts") return { data: accountRecord }
        if (call.target === "rpc:is_admin") return { data: false }
        if (call.target === "statement_import_rows") {
          expect(op(call, "range")).toBeUndefined()
          const gtOp = op(call, "gt") as [string, number] | undefined
          const limitOp = op(call, "limit") as [number] | undefined
          const startRowNo = gtOp && gtOp[0] === "row_no" ? gtOp[1] + 1 : 1
          const remaining = Math.max(0, total - startRowNo + 1)
          const count = limitOp ? Math.min(limitOp[0], remaining) : remaining
          return {
            data: Array.from({ length: count }, (_, idx) => makeExportRow(startRowNo + idx)),
          }
        }
        return { data: [] }
      }
      const res = await GET(makeRequest(), { params: Promise.resolve({ batchId: BATCH_ID }) })
      const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()))
      return { res, lines: body.slice(1).split("\r\n") }
    }

    const exact = await runWithTotal(STATEMENT_BATCH_EXPORT_MAX_ROWS)
    expect(exact.res.status).toBe(200)
    expect(exact.res.headers.get("x-give-truncated")).toBe("false")
    expect(exact.lines).toHaveLength(STATEMENT_BATCH_EXPORT_MAX_ROWS + 1)

    const over = await runWithTotal(STATEMENT_BATCH_EXPORT_MAX_ROWS + 1)
    expect(over.res.status).toBe(200)
    expect(over.res.headers.get("x-give-truncated")).toBe("true")
    expect(over.lines).toHaveLength(STATEMENT_BATCH_EXPORT_MAX_ROWS + 1)
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and 503 on unexpected DB error, both with private headers", async () => {
    state.handler = () => ({ error: { code: "PGRST301", message: "JWT expired" } })
    const expired301 = await GET(makeRequest(), { params: Promise.resolve({ batchId: BATCH_ID }) })
    expect(expired301.status).toBe(401)
    expectPrivateHeaders(expired301)

    state.handler = () => ({ error: { code: "PGRST303", message: "JWT expired" } })
    const expired303 = await GET(makeRequest(), { params: Promise.resolve({ batchId: BATCH_ID }) })
    expect(expired303.status).toBe(401)
    expectPrivateHeaders(expired303)

    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })
    const failed = await GET(makeRequest(), { params: Promise.resolve({ batchId: BATCH_ID }) })
    expect(failed.status).toBe(503)
    expectPrivateHeaders(failed)
    expect(await failed.text()).toBe("")
    log.mockRestore()
  })
})
