import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ADMIN_MATCHES_CSV_HEADERS, type AdminSponsorMatchRow } from "@/lib/admin-matches-workbench"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const FINANCE_ID = "11111111-1111-4111-8111-111111111111"
const MOD_ID = "22222222-2222-4222-8222-222222222222"
const SECRET_ORGANIZER_ID = "99999999-9999-4999-8999-999999999999"
const CAMP_1 = "33333333-3333-4333-8333-333333333333"
const CAMP_2 = "44444444-4444-4444-8444-444444444444"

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
    throw new Error("dbService must never be called in /admin/matches/export")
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

const ROW_1: AdminSponsorMatchRow = {
  id: "match-1",
  campaign_id: CAMP_1,
  campaign_slug: "quy-anh-sang",
  campaign_title: "Quỹ Ánh Sáng",
  campaign_status: "live",
  campaign_organizer_id: SECRET_ORGANIZER_ID,
  sponsor_name: "=SUM(1,2) Công ty Ánh Dương",
  sponsor_tagline: "Nhân đôi yêu thương",
  sponsor_website_url: "https://anhduong.example.vn",
  sponsor_logo_url: null,
  ratio_num: 1,
  ratio_den: 1,
  match_cap_vnd: 50_000_000,
  starts_at: "2026-12-01T00:00:00.000Z",
  ends_at: "2026-12-31T16:59:59.000Z",
  status: "active",
  eligible_community_vnd: 20_000_000,
  matched_commitment_vnd: 20_000_000,
  remaining_cap_vnd: 30_000_000,
  settlement_bank_transaction_id: null,
  verified_amount_vnd: null,
  eligible_at_fulfillment_vnd: null,
  reconciliation_note: null,
  fulfilled_at: null,
  settlement_booked_at: null,
  created_at: "2026-12-01T01:00:00.000Z",
  updated_at: "2026-12-02T01:00:00.000Z",
}

const ROW_2: AdminSponsorMatchRow = {
  ...ROW_1,
  id: "match-2",
  campaign_id: CAMP_2,
  campaign_slug: "ho-tro-y-te",
  campaign_title: "Hỗ trợ Y tế",
  sponsor_name: "Tập đoàn Bình Minh",
  status: "fulfilled",
  settlement_bank_transaction_id: "tx-999",
  verified_amount_vnd: 45_000_000,
  eligible_at_fulfillment_vnd: 52_000_000,
  reconciliation_note: "\n+Đối soát xong",
  fulfilled_at: "2026-12-08T10:00:00.000Z",
  settlement_booked_at: "2026-12-08T09:00:00.000Z",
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
    if (call.target === "rpc:list_admin_sponsor_matches") return { data: [ROW_1, ROW_2] }
    return undefined
  }
})

describe("GET /admin/matches/export (DOS/Give#491)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when signed out without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(new NextRequest("https://give.vn/admin/matches/export"))
    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 403 with all 6 private headers for non-FINANCE_ROLES callers BEFORE querying matches", async () => {
    state.session = { user: { id: MOD_ID, email: "mod@dos.me", name: "Mod" }, accessToken: "mod-jwt" }
    state.handler = (call) => (call.target === "rpc:is_admin" ? { data: false } : undefined)

    const res = await GET(new NextRequest("https://give.vn/admin/matches/export"))
    expect(res.status).toBe(403)
    expectPrivateHeaders(res)
    expect(state.tokens).toEqual(["mod-jwt"])
    expect(state.calls.map((c) => c.target)).toEqual(["rpc:is_admin"])
    expect(op(state.calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])
    expect(state.dbServiceCalls).toBe(0)
  })

  it("exports UTF-8 BOM, RFC-4180 CRLF, DDE-safe CSV with zero staff/organizer UUIDs and safe filename", async () => {
    const unfiltered = await GET(new NextRequest("https://give.vn/admin/matches/export"))
    expect(unfiltered.status).toBe(200)
    expectPrivateHeaders(unfiltered)
    expect(unfiltered.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(unfiltered.headers.get("content-disposition")).toBe('attachment; filename="give-tai-tro-doi-ung.csv"')
    expect(unfiltered.headers.get("x-export-filtered")).toBe("false")
    expect(state.dbServiceCalls).toBe(0)

    const bytes = new Uint8Array(await unfiltered.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes.slice(3))

    expect(text).toContain("\r\n")
    expect(text.split("\r\n")[0]).toBe(ADMIN_MATCHES_CSV_HEADERS.join(","))
    expect(text).toContain('"\'=SUM(1,2) Công ty Ánh Dương"')
    expect(text).toContain('"\'\n+Đối soát xong"')
    expect(text).not.toContain(SECRET_ORGANIZER_ID)
    expect(text).not.toContain(FINANCE_ID)

    const filtered = await GET(
      new NextRequest("https://give.vn/admin/matches/export?status=fulfilled&q=binh+minh&sort=verified_desc")
    )
    expect(filtered.status).toBe(200)
    expectPrivateHeaders(filtered)
    expect(filtered.headers.get("x-export-filtered")).toBe("true")
    expect(filtered.headers.get("content-disposition")).toBe(
      'attachment; filename="give-tai-tro-doi-ung-fulfilled-tim-kiem-verified-desc.csv"'
    )
    const filteredText = await filtered.text()
    expect(filteredText).toContain("Tập đoàn Bình Minh")
    expect(filteredText).not.toContain("Quỹ Ánh Sáng")
  })

  it("returns 401 on rejected JWT and 503 with sanitized log on DB error, both with all 6 private headers", async () => {
    state.handler = (call) =>
      call.target === "rpc:is_admin" ? { error: { code: "PGRST303", message: "JWT expired" } } : undefined
    const expired = await GET(new NextRequest("https://give.vn/admin/matches/export"))
    expect(expired.status).toBe(401)
    expectPrivateHeaders(expired)

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_admin_sponsor_matches") {
        return { error: { code: "57014", message: "sensitive internal sql" } }
      }
      return undefined
    }
    const failed = await GET(new NextRequest("https://give.vn/admin/matches/export"))
    expect(failed.status).toBe(503)
    expectPrivateHeaders(failed)
    expect(errorSpy).toHaveBeenCalledWith("admin matches export failed", { code: "57014" })
    errorSpy.mockRestore()
  })
})
