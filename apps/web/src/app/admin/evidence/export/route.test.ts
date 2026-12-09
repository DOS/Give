import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_EVIDENCE_CSV_HEADERS, ADMIN_EVIDENCE_SCAN_LIMIT } from "@/lib/admin-evidence-workbench"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const MOD_ID = "11111111-1111-4111-8111-111111111111"
const FINANCE_ID = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_1 = "33333333-3333-4333-8333-333333333333"
const TX_1 = "44444444-4444-4444-8444-444444444444"
const EV_1 = "55555555-5555-4555-8555-555555555555"
const OBJ_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"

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
    throw new Error("dbService must never be called in /admin/evidence/export")
  },
}))

const { GET, dynamic } = await import("./route")

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

function validPath(campaignId: string, txId: string, objId: string) {
  return `disbursements/${campaignId}/${txId}/${objId}.webp`
}

beforeEach(() => {
  state.session = {
    user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" },
    accessToken: "mod-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "public_disbursement_evidence") {
      return {
        data: [
          {
            id: EV_1,
            campaign_id: CAMPAIGN_1,
            bank_transaction_id: TX_1,
            storage_path: validPath(CAMPAIGN_1, TX_1, OBJ_1),
            kind: "invoice",
            created_at: "2026-12-01T10:00:00.000Z",
          },
        ],
      }
    }
    if (call.target === "evidence_reports") {
      return {
        data: [
          {
            id: "rep-1",
            evidence_id: EV_1,
            reason: "Reporter PII phone 0909123456 email reporter@secret.vn",
            created_at: "2026-12-02T09:00:00.000Z",
          },
        ],
      }
    }
    if (call.target === "evidence_moderation") {
      return { data: [] }
    }
    if (call.target === "public_statement") {
      return {
        data: [
          {
            id: TX_1,
            campaign_id: CAMPAIGN_1,
            asset: "VND",
            amount: 3_500_000,
            booked_at: "2026-11-30T00:00:00.000Z",
            booked_date_only: true,
          },
        ],
      }
    }
    if (call.target === "campaigns") {
      return {
        data: [
          {
            id: CAMPAIGN_1,
            slug: "ho-tro-y-te",
            title: "=SUM(1,2) Hỗ trợ y tế",
            status: "live",
          },
        ],
      }
    }
    return { data: [] }
  }
})

describe("GET /admin/evidence/export (DOS/Give#456)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/evidence/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 with all 6 private headers for finance-only / non-moderator callers BEFORE any evidence query", async () => {
    state.session = {
      user: { id: FINANCE_ID, email: "finance@dos.me", name: "Tài chính" },
      accessToken: "finance-jwt",
    }
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    const res = await GET(new NextRequest("https://give.vn/admin/evidence/export"))
    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["finance-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...MODERATION_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, DDE-safe zero-PII CSV with X-Export-Filtered and X-Give-Truncated headers", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/evidence/export"))
    expect(unfiltered.status).toBe(200)
    expectPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe('attachment; filename="give-kiem-duyet-chung-tu.csv"')
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(unfiltered.headers.get("x-give-truncated")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))
    expect(text).toContain(ADMIN_EVIDENCE_CSV_HEADERS.join(","))
    expect(text).toContain('"\'=SUM(1,2) Hỗ trợ y tế"')
    expect(text).toContain("3500000")
    expect(text).toContain("reported")
    // Zero reporter PII or raw reporter comment text
    expect(text).not.toContain("0909123456")
    expect(text).not.toContain("reporter@secret.vn")

    // Filtered export sets X-Export-Filtered: true and filter-suffixed filename
    const filtered = await GET(
      new NextRequest(`https://give.vn/admin/evidence/export?status=reported&kind=invoice&campaign=${CAMPAIGN_1}`)
    )
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("x-give-truncated")).toBe("false")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-kiem-duyet-chung-tu-reported-invoice-33333333.csv"'
    )
  })

  it("sets X-Give-Truncated: false at exact 5,000 cap (PGRST103 or empty lookahead) and true at 5,001 rows", async () => {
    const runBoundary = async (total: number, lookaheadMode: "pgrst103" | "empty") => {
      const allRows = Array.from({ length: total }, (_, i) => ({
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        campaign_id: CAMPAIGN_1,
        bank_transaction_id: TX_1,
        storage_path: validPath(CAMPAIGN_1, TX_1, OBJ_1),
        kind: "invoice",
        created_at: "2026-12-01T00:00:00.000Z",
      }))
      state.handler = (call) => {
        if (call.target === "rpc:is_admin") return { data: true }
        if (call.target === "public_disbursement_evidence") {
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
        return { data: [] }
      }
      return GET(new NextRequest("https://give.vn/admin/evidence/export"))
    }

    const exactPgrst = await runBoundary(ADMIN_EVIDENCE_SCAN_LIMIT, "pgrst103")
    expect(exactPgrst.status).toBe(200)
    expectPrivateHeaders(exactPgrst)
    expect(exactPgrst.headers.get("x-give-truncated")).toBe("false")
    expect(exactPgrst.headers.get("x-export-filtered")).toBe("false")

    const exactEmpty = await runBoundary(ADMIN_EVIDENCE_SCAN_LIMIT, "empty")
    expect(exactEmpty.status).toBe(200)
    expectPrivateHeaders(exactEmpty)
    expect(exactEmpty.headers.get("x-give-truncated")).toBe("false")

    const overCap = await runBoundary(ADMIN_EVIDENCE_SCAN_LIMIT + 1, "pgrst103")
    expect(overCap.status).toBe(200)
    expectPrivateHeaders(overCap)
    expect(overCap.headers.get("x-give-truncated")).toBe("true")
    expect(overCap.headers.get("x-export-filtered")).toBe("false")
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and fails closed with 503 + sanitized { code } log on DB errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    const rejectedRbac = await GET(new NextRequest("https://give.vn/admin/evidence/export"))
    expect(rejectedRbac.status).toBe(401)
    expectPrivateHeaders(rejectedRbac)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "evidence_reports") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    const rejectedData = await GET(new NextRequest("https://give.vn/admin/evidence/export"))
    expect(rejectedData.status).toBe(401)
    expectPrivateHeaders(rejectedData)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "evidence_moderation") {
        return { error: { code: "57014", message: "sensitive postgres detail" } }
      }
      return { data: [] }
    }
    const failed = await GET(new NextRequest("https://give.vn/admin/evidence/export"))
    expect(failed.status).toBe(503)
    expectPrivateHeaders(failed)
    expect(errSpy).toHaveBeenCalledWith("admin evidence export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
