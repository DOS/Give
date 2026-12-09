import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_UNMATCHED_CSV_HEADERS, ADMIN_UNMATCHED_SCAN_LIMIT } from "@/lib/admin-unmatched-workbench"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const MOD_ID = "22222222-2222-4222-8222-222222222222"
const ACCOUNT_ID = "bbbbbbbb-0000-4000-8000-000000000001"
const CAMPAIGN_ID = "cccccccc-0000-4000-8000-000000000001"
const ORG_ID = "99999999-9999-4999-8999-999999999999"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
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
    throw new Error("dbService must never be called in /admin/unmatched/export")
  },
}))

const { GET, dynamic } = await import("./route")

function expectAllSixPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

function makeAttributedRow(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    campaign_id: CAMPAIGN_ID,
    receiving_account_id: ACCOUNT_ID,
    provider_tx_id: `FT-${id}`,
    asset: "VND",
    amount: "500000",
    booked_at: "2026-11-16T03:00:00.000Z",
    booked_date_only: false,
    description: "=SUM(1,2) UNG HO 0912345678 donor@example.com TK 0011012345678",
    counterparty_account_masked: "0011012345678",
    source: "statement_import",
    after_close: false,
    account: { owner_user_id: ORG_ID },
    binding: { receiving_account_id: ACCOUNT_ID },
    ...extra,
  }
}

beforeEach(() => {
  state.session = {
    user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
    accessToken: "finance-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "bank_transactions") {
      const isOrphan = call.ops.some(([n, col]) => n === "is" && col === "campaign_id")
      if (isOrphan) return { data: [] }
      const isNeverExplained = call.ops.some(([n, col]) => n === "is" && col === "inbound_explanations")
      if (!isNeverExplained) return { data: [] }
      return { data: [makeAttributedRow("tx-1")] }
    }
    if (call.target === "receiving_accounts") {
      return { data: [{ id: ACCOUNT_ID, bank_bin: "970436", account_number: "0011012345678" }] }
    }
    if (call.target === "campaigns") {
      return { data: [{ id: CAMPAIGN_ID, slug: "quy-anh-sang", title: "+Quỹ Ánh Sáng", status: "live" }] }
    }
    if (call.target === "rpc:managed_campaigns") {
      return { data: [{ id: CAMPAIGN_ID, organizer_id: ORG_ID }] }
    }
    return { data: [] }
  }
})

describe("GET /admin/unmatched/export (DOS/Give#455)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/unmatched/export"))
    expect(res.status).toBe(401)
    expectAllSixPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 with all 6 private headers for non-finance/non-admin callers BEFORE querying bank_transactions", async () => {
    state.session = {
      user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" },
      accessToken: "mod-jwt",
    }
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)

    const res = await GET(new NextRequest("https://give.vn/admin/unmatched/export"))
    expect(res.status).toBe(404)
    expectAllSixPrivateHeaders(res)
    expect(state.tokens).toEqual(["mod-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: FINANCE_ROLES }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, DDE-safe, PII-masked CSV with X-Export-Filtered and X-Give-Truncated headers", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/unmatched/export"))
    expect(unfiltered.status).toBe(200)
    expectAllSixPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe('attachment; filename="give-doi-soat-chua-khop.csv"')
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(unfiltered.headers.get("x-give-truncated")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))
    expect(text).toContain(ADMIN_UNMATCHED_CSV_HEADERS.join(","))
    // Formula neutralization + PII redaction
    expect(text).toContain("'+Quỹ Ánh Sáng")
    expect(text).toContain('"\'=SUM(1,2) UNG HO ****5678 [email] TK ****5678"')
    expect(text).toContain("****5678")
    expect(text).not.toContain("0912345678")
    expect(text).not.toContain("donor@example.com")
    expect(text).not.toContain("0011012345678")

    // Ensure export mode does NOT select counterparty_name
    const txCalls = state.calls.filter((c) => c.target === "bank_transactions")
    for (const c of txCalls) {
      const sel = String(op(c, "select")?.[0] ?? "")
      expect(sel).not.toContain("counterparty_name")
    }

    // Filtered request sets X-Export-Filtered: true and suffixed filename
    const filtered = await GET(
      new NextRequest("https://give.vn/admin/unmatched/export?status=unmatched&bank=970436&date_from=2026-11-01")
    )
    expect(filtered.status).toBe(200)
    expectAllSixPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("x-give-truncated")).toBe("false")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-doi-soat-chua-khop-unmatched-970436-2026-11-01.csv"'
    )
  })

  it("sets X-Give-Truncated: false at exact 5,000 cap (PGRST103 or empty lookahead) and true at 5,001 rows", async () => {
    const runBoundary = async (total: number, lookaheadMode: "pgrst103" | "empty") => {
      const allRows = Array.from({ length: total }, (_, i) => makeAttributedRow(`tx-${String(i + 1).padStart(5, "0")}`))
      state.handler = (call) => {
        if (call.target === "rpc:is_admin") return { data: true }
        if (call.target === "bank_transactions") {
          const isOrphan = call.ops.some(([n, col]) => n === "is" && col === "campaign_id")
          if (isOrphan) return { data: [] }
          const isNeverExplained = call.ops.some(([n, col]) => n === "is" && col === "inbound_explanations")
          if (!isNeverExplained) return { data: [] }
          const range = op(call, "range") as [number, number] | undefined
          if (!range) return { data: [] }
          const [from, to] = range
          if (from >= total) {
            return lookaheadMode === "pgrst103"
              ? { error: { code: "PGRST103", message: "Range not satisfiable" } }
              : { data: [] }
          }
          return { data: allRows.slice(from, to + 1) }
        }
        if (call.target === "receiving_accounts") {
          return { data: [{ id: ACCOUNT_ID, bank_bin: "970436", account_number: "0011012345678" }] }
        }
        if (call.target === "campaigns") {
          return { data: [{ id: CAMPAIGN_ID, slug: "quy-1", title: "Quỹ 1", status: "live" }] }
        }
        if (call.target === "rpc:managed_campaigns") {
          return { data: [{ id: CAMPAIGN_ID, organizer_id: ORG_ID }] }
        }
        return { data: [] }
      }
      return GET(new NextRequest("https://give.vn/admin/unmatched/export"))
    }

    const exactPgrst = await runBoundary(ADMIN_UNMATCHED_SCAN_LIMIT, "pgrst103")
    expect(exactPgrst.status).toBe(200)
    expectAllSixPrivateHeaders(exactPgrst)
    expect(exactPgrst.headers.get("x-give-truncated")).toBe("false")
    expect(exactPgrst.headers.get("x-export-filtered")).toBe("false")

    const exactEmpty = await runBoundary(ADMIN_UNMATCHED_SCAN_LIMIT, "empty")
    expect(exactEmpty.status).toBe(200)
    expectAllSixPrivateHeaders(exactEmpty)
    expect(exactEmpty.headers.get("x-give-truncated")).toBe("false")

    const overCap = await runBoundary(ADMIN_UNMATCHED_SCAN_LIMIT + 1, "pgrst103")
    expect(overCap.status).toBe(200)
    expectAllSixPrivateHeaders(overCap)
    expect(overCap.headers.get("x-give-truncated")).toBe("true")
    expect(overCap.headers.get("x-export-filtered")).toBe("false")
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and fails closed with 503 logging only sanitized { code }", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST301", message: "JWT expired" } } : undefined
    const rejectedRbac = await GET(new NextRequest("https://give.vn/admin/unmatched/export"))
    expect(rejectedRbac.status).toBe(401)
    expectAllSixPrivateHeaders(rejectedRbac)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "bank_transactions") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    const rejectedData = await GET(new NextRequest("https://give.vn/admin/unmatched/export"))
    expect(rejectedData.status).toBe(401)
    expectAllSixPrivateHeaders(rejectedData)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "bank_transactions") {
        const isOrphan = call.ops.some(([n, col]) => n === "is" && col === "campaign_id")
        if (isOrphan) return { data: [] }
        const isNeverExplained = call.ops.some(([n, col]) => n === "is" && col === "inbound_explanations")
        if (!isNeverExplained) return { data: [] }
        return { data: [makeAttributedRow("tx-1")] }
      }
      if (call.target === "receiving_accounts") {
        return { error: { code: "57014", message: "statement timeout with sensitive detail" } }
      }
      return { data: [] }
    }
    const failed = await GET(new NextRequest("https://give.vn/admin/unmatched/export"))
    expect(failed.status).toBe(503)
    expectAllSixPrivateHeaders(failed)
    expect(errSpy).toHaveBeenCalledWith("admin unmatched export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
