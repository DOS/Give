import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { MyAmbassadorLink } from "@/lib/ambassadors"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string; name: string }; accessToken: string } | null,
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  serviceUsed: false,
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/auth/origin", () => ({
  siteOrigin: () => "https://give.vn",
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.serviceUsed = true
    return fakeDb(() => undefined)
  },
}))

const { GET } = await import("./route")

function expectPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

function sampleLinks(): MyAmbassadorLink[] {
  return [
    {
      campaign_id: "22222222-2222-4222-8222-222222222222",
      campaign_slug: "xay-truong-ban-may",
      campaign_title: "=SUM(A1:A2)",
      campaign_status: "live",
      campaign_type: "give",
      ref_code: "ab23cd45ef",
      display_name: "@CLB Xanh",
      show_on_leaderboard: true,
      matched_count: 4,
      matched_total_vnd: 1_200_000,
      created_at: "2026-11-22T04:00:00.000Z",
      updated_at: "2026-11-23T04:00:00.000Z",
    },
    {
      campaign_id: "33333333-3333-4333-8333-333333333333",
      campaign_slug: "chien-dich-tam-dung",
      campaign_title: "+Chiến dịch tạm dừng",
      campaign_status: "suspended",
      campaign_type: "back",
      ref_code: "xy98zw76ab",
      display_name: "-Ẩn Danh",
      show_on_leaderboard: false,
      matched_count: 1,
      matched_total_vnd: 300_000,
      created_at: "2026-11-20T04:00:00.000Z",
      updated_at: "2026-11-20T04:00:00.000Z",
    },
  ]
}

beforeEach(() => {
  state.session = {
    user: { id: USER, email: "amb@example.vn", name: "Minh" },
    accessToken: "amb-jwt",
  }
  state.handler = (call) => (call.target === "rpc:list_my_ambassador_links" ? { data: sampleLinks() } : undefined)
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceUsed = false
})

describe("GET /me/ambassadors/export (DOS/Give#443)", () => {
  it("returns 401 with all private headers when signed out without touching DB", async () => {
    state.session = null
    const res = await GET(new NextRequest("https://give.vn/me/ambassadors/export"))

    expect(res.status).toBe(401)
    expectPrivateHeaders(res)
    expect(state.calls).toHaveLength(0)
    expect(state.serviceUsed).toBe(false)
  })

  it("exports zero-PII UTF-8 BOM DDE-safe CSV with strict URL gating and all private headers", async () => {
    const res = await GET(new NextRequest("https://give.vn/me/ambassadors/export"))

    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="give-dai-su-lan-toa.csv"')
    expect(state.tokens).toEqual(["amb-jwt"])
    expect(state.serviceUsed).toBe(false)

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    expect(body.startsWith("\uFEFF")).toBe(true)
    expect(body).toContain("'=SUM(A1:A2)")
    expect(body).toContain("'@CLB Xanh")
    expect(body).toContain("'+Chiến dịch tạm dừng")
    expect(body).toContain("'-Ẩn Danh")
    expect(body).toContain("https://give.vn/chien-dich/xay-truong-ban-may?ref=ab23cd45ef")
    expect(body).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(body).toContain("https://give.vn/chien-dich/xay-truong-ban-may/ap-phich?ref=ab23cd45ef")
    expect(body).not.toContain("/chien-dich/chien-dich-tam-dung")
    expect(body).not.toContain("amb@example.vn")
  })

  it("applies status/type filters and updates download filename cleanly", async () => {
    const res = await GET(new NextRequest("https://give.vn/me/ambassadors/export?status=live&type=give"))
    expect(res.status).toBe(200)
    expectPrivateHeaders(res)
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="give-dai-su-lan-toa-live-give.csv"')
    const body = await res.text()
    expect(body).toContain("ab23cd45ef")
    expect(body).not.toContain("xy98zw76ab")
  })

  it("maps expired JWT (PGRST301/PGRST303) to 401 and DB errors to 503 with all private headers and zero PII logged", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    state.handler = () => ({ error: { code: "PGRST301", message: "JWT expired" } })
    const res1 = await GET(new NextRequest("https://give.vn/me/ambassadors/export"))
    expect(res1.status).toBe(401)
    expectPrivateHeaders(res1)

    state.handler = () => ({ error: { code: "57014", message: "amb@example.vn timeout" } })
    const res2 = await GET(new NextRequest("https://give.vn/me/ambassadors/export"))
    expect(res2.status).toBe(503)
    expectPrivateHeaders(res2)
    expect(errorSpy).toHaveBeenCalledWith("my ambassadors export failed", "57014")
    errorSpy.mockRestore()
  })
})
