import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_REPORTS_CSV_HEADERS } from "@/lib/admin-reports-workbench"
import type { CampaignReport, ReportedCampaign } from "@/lib/campaign-reports"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const MOD_ID = "11111111-1111-4111-8111-111111111111"
const FINANCE_ID = "22222222-2222-4222-8222-222222222222"
const ORG_ID = "33333333-3333-4333-8333-333333333333"
const CAMP_OPEN = "44444444-4444-4444-8444-444444444444"
const CAMP_AWAIT = "55555555-5555-4555-8555-555555555555"
const CAMP_RESOLVED = "66666666-6666-4666-8666-666666666666"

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
    throw new Error("dbService must never be called in /admin/reports/export")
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

function makeCampaign(id: string, overrides: Partial<ReportedCampaign> = {}): ReportedCampaign {
  return {
    id,
    slug: `chien-dich-${id.slice(0, 4)}`,
    type: "give",
    status: "live",
    title: `Chiến dịch ${id.slice(0, 4)}`,
    organizer_id: ORG_ID,
    review_note: null,
    payments_stopped_at: null,
    payments_stopped_note: null,
    organizer: {
      user_id: ORG_ID,
      kind: "organization",
      legal_name: "Quỹ Minh Bạch Việt Nam",
      display_name: "Quỹ Minh Bạch",
      verification_status: "verified",
    },
    ...overrides,
  }
}

function makeReport(id: string, campaignId: string, overrides: Partial<CampaignReport> = {}): CampaignReport {
  return {
    id,
    campaign_id: campaignId,
    reason_code: "fraud_or_impersonation",
    details: "Nghi vấn giả mạo.",
    status: "open",
    action_taken: null,
    resolution_note: null,
    handled_at: null,
    created_at: "2026-12-08T02:00:00.000Z",
    updated_at: "2026-12-08T02:00:00.000Z",
    ...overrides,
  }
}

beforeEach(() => {
  state.session = {
    user: { id: MOD_ID, email: "mod@dos.me", name: "Kiểm duyệt viên" },
    accessToken: "mod-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0

  const unresolvedRows: CampaignReport[] = [
    {
      ...makeReport("r-open", CAMP_OPEN, {
        reason_code: "fraud_or_impersonation",
        details: "Mạo danh tổ chức tại Đắk Lắk.",
        status: "open",
        created_at: "2026-12-08T02:00:00.000Z",
      }),
      // Poisoned fields that must NEVER leak into CSV
      reporter_id: "99999999-9999-4999-8999-999999999999",
      reporter_email: "hidden-reporter@example.com",
    } as CampaignReport,
    makeReport("r-await", CAMP_AWAIT, {
      reason_code: "misuse_of_funds",
      details: "Chưa giải trình hóa đơn.",
      status: "awaiting_organizer",
      action_taken: "asked_organizer",
      resolution_note: "\n=CMD|' /C calc'!A0 Đề nghị bổ sung chứng từ",
      handled_at: "2026-12-09T05:00:00.000Z",
      created_at: "2026-12-08T05:00:00.000Z",
    }),
  ]

  const resolvedRows: CampaignReport[] = [
    makeReport("r-done", CAMP_RESOLVED, {
      reason_code: "other",
      details: "Hỏi xác minh.",
      status: "dismissed",
      action_taken: "dismissed",
      resolution_note: "Không có vi phạm.",
      handled_at: "2026-12-10T01:00:00.000Z",
      created_at: "2026-12-09T01:00:00.000Z",
    }),
  ]

  const campaigns: ReportedCampaign[] = [
    makeCampaign(CAMP_OPEN, {
      slug: "truong-hoc-dak-lak",
      title: "=SUM(1,2) Trường học Đắk Lắk",
      status: "live",
    }),
    makeCampaign(CAMP_AWAIT, {
      slug: "den-gom-bat-trang",
      title: "Đèn gốm Bát Tràng",
      type: "back",
      status: "succeeded",
    }),
    makeCampaign(CAMP_RESOLVED, {
      slug: "chien-dich-da-chot",
      title: "Chiến dịch đã chốt",
      status: "live",
    }),
  ]

  state.handler = (call) => {
    if (call.target === "rpc:is_admin") return { data: true }
    if (call.target === "campaign_reports") {
      const eqStatus = call.ops.find(([n, col]) => n === "eq" && col === "status")?.[2] as string | undefined
      if (eqStatus) return { data: unresolvedRows.filter((r) => r.status === eqStatus) }
      const statusFilter = call.ops.find(([n, col]) => n === "in" && col === "status")?.[2] as string[] | undefined
      if (!statusFilter?.includes("open")) return { data: resolvedRows }
      const campaignFilter = call.ops.find(([n, col]) => n === "in" && col === "campaign_id")?.[2] as
        string[] | undefined
      return {
        data: campaignFilter ? unresolvedRows.filter((r) => campaignFilter.includes(r.campaign_id)) : unresolvedRows,
      }
    }
    if (call.target === "rpc:managed_campaigns") return { data: campaigns }
    return { data: [] }
  }
})

describe("GET /admin/reports/export (DOS/Give#480)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/reports/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for non-moderation staff (e.g. finance-only) BEFORE any report query", async () => {
    state.session = {
      user: { id: FINANCE_ID, email: "finance@dos.me", name: "Kế toán" },
      accessToken: "finance-jwt",
    }
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: false }
      return undefined
    }

    const res = await GET(new NextRequest("https://give.vn/admin/reports/export"))
    expect(res.status).toBe(403)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["finance-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...MODERATION_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, RFC-4180 CRLF, formula-safe governance CSV with zero reporter PII and honors active filters", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/reports/export"))
    expect(unfiltered.status).toBe(200)
    expectPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe('attachment; filename="give-bao-cao-chien-dich.csv"')
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(unfiltered.headers.get("x-give-truncated")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))
    expect(text).toContain("\r\n")
    expect(text.split("\r\n")[0]).toBe(ADMIN_REPORTS_CSV_HEADERS.join(","))
    expect(text).toContain("'=SUM(1,2) Trường học Đắk Lắk")
    expect(text).toContain("\"'\n=CMD|' /C calc'!A0 Đề nghị bổ sung chứng từ\"")
    expect(text).toContain("unresolved,")
    expect(text).toContain("resolved,")
    expect(text).toContain("chien-dich-da-chot")

    // Strict reporter anonymity
    expect(text).not.toContain("99999999-9999-4999-8999-999999999999")
    expect(text).not.toContain("hidden-reporter@example.com")
    expect(text).not.toContain("reporter_id")

    // Filtered export (triage=open + reason + q) excludes awaiting & resolved rows
    const filtered = await GET(
      new NextRequest(
        "https://give.vn/admin/reports/export?triage=open&reason=fraud_or_impersonation&q=dak+lak&sort=reports_desc"
      )
    )
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-bao-cao-chien-dich-open-fraud-or-impersonation-reports-desc-filtered.csv"'
    )
    const filteredText = new TextDecoder().decode(new Uint8Array(await filtered.arrayBuffer()).slice(3))
    expect(filteredText).toContain("truong-hoc-dak-lak")
    expect(filteredText).not.toContain("den-gom-bat-trang")
    expect(filteredText).not.toContain("chien-dich-da-chot")
  })

  it("returns 401 on expired JWT (PGRST301/PGRST303) and 503 with sanitized { code } log on DB errors during RBAC or data load", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    // PGRST301 on RBAC check -> 401 before touching campaign_reports
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }
    const rbac301 = await GET(new NextRequest("https://give.vn/admin/reports/export"))
    expect(rbac301.status).toBe(401)
    expectPrivateHeaders(rbac301)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // PGRST303 on RBAC check -> 401
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "PGRST303", message: "JWT expired" } }
      return undefined
    }
    const rbac303 = await GET(new NextRequest("https://give.vn/admin/reports/export"))
    expect(rbac303.status).toBe(401)
    expectPrivateHeaders(rbac303)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])

    // 57014 on RBAC check -> 503 (never 403) + sanitized { code } log
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { error: { code: "57014", message: "sensitive postgres detail" } }
      return undefined
    }
    const rbac503 = await GET(new NextRequest("https://give.vn/admin/reports/export"))
    expect(rbac503.status).toBe(503)
    expectPrivateHeaders(rbac503)
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(errSpy).toHaveBeenCalledWith("admin reports export failed", { code: "57014" })

    // PGRST303 on data load -> 401
    errSpy.mockClear()
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") return { error: { code: "PGRST303", message: "JWT expired" } }
      return { data: [] }
    }
    const data401 = await GET(new NextRequest("https://give.vn/admin/reports/export"))
    expect(data401.status).toBe(401)
    expectPrivateHeaders(data401)

    // 57014 on data load -> 503 + sanitized { code } log
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "campaign_reports") return { error: { code: "57014", message: "sensitive postgres detail" } }
      return { data: [] }
    }
    const data503 = await GET(new NextRequest("https://give.vn/admin/reports/export"))
    expect(data503.status).toBe(503)
    expectPrivateHeaders(data503)
    expect(errSpy).toHaveBeenCalledWith("admin reports export failed", { code: "57014" })

    errSpy.mockRestore()
  })
})
