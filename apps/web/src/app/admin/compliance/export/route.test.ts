import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  ADMIN_COMPLIANCE_CSV_HEADERS,
  ADMIN_COMPLIANCE_SCAN_LIMIT,
  type ManagedCampaignComplianceRow,
  type PublicCampaignComplianceRow,
} from "@/lib/admin-compliance"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const MOD_ID = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"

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
    throw new Error("dbService must never be called in /admin/compliance/export")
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

function makePublicRow(overrides: Partial<PublicCampaignComplianceRow> & { id: string }): PublicCampaignComplianceRow {
  return {
    type: "give",
    status: "live",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 50_000_000,
    other_in_amount: 5_000_000,
    disbursed_amount: 20_000_000,
    unexplained_out_amount: 5_000_000,
    unexplained_out_count: 1,
    refunded_amount: 0,
    refund_owed_amount: 0,
    supporters_count: 20,
    backers_count: 0,
    ...overrides,
  }
}

function makeManagedRow(
  overrides: Partial<ManagedCampaignComplianceRow> & { id: string }
): ManagedCampaignComplianceRow {
  return {
    slug: "ho-tro-khan-cap",
    title: "=SUM(1,2) Hỗ trợ khẩn cấp",
    type: "give",
    status: "live",
    ends_at: "2026-12-31T16:59:59.000Z",
    outcome_at: null,
    payments_stopped_at: null,
    created_at: "2026-10-01T00:00:00.000Z",
    ...overrides,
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
    if (call.target === "public_campaigns") return { data: [makePublicRow({ id: CAMPAIGN_ID })] }
    if (call.target === "rpc:managed_campaigns") return { data: [makeManagedRow({ id: CAMPAIGN_ID })] }
    if (call.target === "rpc:public_campaign_statement_freshness") return { data: [] }
    if (call.target === "campaign_impact_reports") return { data: [] }
    if (call.target === "rpc:public_campaign_organizers") {
      return {
        data: [
          {
            campaign_id: CAMPAIGN_ID,
            display_name: "Quỹ Ánh Sáng",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-anh-sang",
          },
        ],
      }
    }
    return undefined
  }
})

describe("GET /admin/compliance/export (DOS/Give#445)", () => {
  it("is force-dynamic and returns 401 with all strict private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/compliance/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 404 with private headers for non-finance/non-admin callers BEFORE querying any campaign data", async () => {
    state.session = {
      user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt" },
      accessToken: "mod-jwt",
    }
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    const res = await GET(new NextRequest("https://give.vn/admin/compliance/export"))
    expect(res.status).toBe(404)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["mod-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: FINANCE_ROLES }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, DDE-safe zero-PII CSV with X-Export-Filtered and X-Give-Truncated headers", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/compliance/export"))
    expect(unfiltered.status).toBe(200)
    expectPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe('attachment; filename="give-giam-sat-nd93.csv"')
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(unfiltered.headers.get("x-give-truncated")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))
    expect(text).toContain(ADMIN_COMPLIANCE_CSV_HEADERS.join(","))
    expect(text).toContain('"\'=SUM(1,2) Hỗ trợ khẩn cấp"')
    expect(text).toContain("Quỹ Ánh Sáng")
    expect(text).toContain("quy-anh-sang")

    // Filtered request sets X-Export-Filtered: true and filter-suffixed filename
    const filtered = await GET(
      new NextRequest("https://give.vn/admin/compliance/export?risk=unexplained_out&type=give&status=live")
    )
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("x-give-truncated")).toBe("false")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-giam-sat-nd93-unexplained-out-give-live.csv"'
    )
  })

  it("sets X-Give-Truncated: false at exact 5,000 cap (PGRST103 or empty lookahead) and true at 5,001 rows", async () => {
    const makeRows = (total: number) => {
      const allPublic = Array.from({ length: total }, (_, i) =>
        makePublicRow({ id: `c-${String(i + 1).padStart(5, "0")}` })
      )
      const managedMap = new Map(allPublic.map((r) => [r.id, makeManagedRow({ id: r.id, slug: r.id, title: r.id })]))
      return { allPublic, managedMap }
    }

    const runBoundary = async (total: number, lookaheadMode: "pgrst103" | "empty") => {
      const { allPublic, managedMap } = makeRows(total)
      state.handler = (call) => {
        if (call.target === "rpc:is_admin") return { data: true }
        if (call.target === "public_campaigns") {
          const range = op(call, "range") as [number, number] | undefined
          if (!range) return { data: [] }
          const [from, to] = range
          if (from >= total) {
            return lookaheadMode === "pgrst103"
              ? { error: { code: "PGRST103", message: "Range not satisfiable" } }
              : { data: [] }
          }
          return { data: allPublic.slice(from, to + 1) }
        }
        if (call.target === "rpc:managed_campaigns") {
          const ids = (op(call, "in")?.[1] as string[]) ?? []
          return { data: ids.flatMap((id) => managedMap.get(id) ?? []) }
        }
        return { data: [] }
      }
      return GET(new NextRequest("https://give.vn/admin/compliance/export"))
    }

    const exactPgrst103 = await runBoundary(ADMIN_COMPLIANCE_SCAN_LIMIT, "pgrst103")
    expect(exactPgrst103.status).toBe(200)
    expectPrivateHeaders(exactPgrst103)
    expect(exactPgrst103.headers.get("x-give-truncated")).toBe("false")
    expect(exactPgrst103.headers.get("x-export-filtered")).toBe("false")

    const exactEmpty = await runBoundary(ADMIN_COMPLIANCE_SCAN_LIMIT, "empty")
    expect(exactEmpty.status).toBe(200)
    expectPrivateHeaders(exactEmpty)
    expect(exactEmpty.headers.get("x-give-truncated")).toBe("false")

    const overCap = await runBoundary(ADMIN_COMPLIANCE_SCAN_LIMIT + 1, "pgrst103")
    expect(overCap.status).toBe(200)
    expectPrivateHeaders(overCap)
    expect(overCap.headers.get("x-give-truncated")).toBe("true")
    expect(overCap.headers.get("x-export-filtered")).toBe("false")
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and fails closed with 503 on any RPC/DB error", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    const rejectedRbac = await GET(new NextRequest("https://give.vn/admin/compliance/export"))
    expect(rejectedRbac.status).toBe(401)
    expectPrivateHeaders(rejectedRbac)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_campaigns") return { data: [makePublicRow({ id: CAMPAIGN_ID })] }
      if (call.target === "rpc:managed_campaigns") return { data: [makeManagedRow({ id: CAMPAIGN_ID })] }
      if (call.target === "rpc:public_campaign_statement_freshness") {
        return { error: { code: "PGRST303", message: "JWT expired" } }
      }
      return { data: [] }
    }
    const rejectedData = await GET(new NextRequest("https://give.vn/admin/compliance/export"))
    expect(rejectedData.status).toBe(401)
    expectPrivateHeaders(rejectedData)

    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "public_campaigns") return { data: [makePublicRow({ id: CAMPAIGN_ID })] }
      if (call.target === "rpc:managed_campaigns") return { data: [makeManagedRow({ id: CAMPAIGN_ID })] }
      if (call.target === "rpc:public_campaign_organizers") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return { data: [] }
    }
    const failed = await GET(new NextRequest("https://give.vn/admin/compliance/export"))
    expect(failed.status).toBe(503)
    expectPrivateHeaders(failed)
    expect(errSpy).toHaveBeenCalledWith("admin compliance export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
