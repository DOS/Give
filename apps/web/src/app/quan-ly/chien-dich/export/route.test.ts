import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType, CampaignWithRefs } from "@/lib/campaigns"
import { MY_CAMPAIGNS_CSV_HEADERS } from "@/lib/my-campaigns-workbench"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const OTHER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN_A = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_B = "33333333-3333-4333-8333-333333333333"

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
    throw new Error("dbService must NEVER be called in /quan-ly/chien-dich/export")
  },
}))

const { GET, dynamic } = await import("./route")

function makeRequest(query = "") {
  return new NextRequest(`https://give.vn/quan-ly/chien-dich/export${query ? `?${query}` : ""}`)
}

function makeCampaign(
  overrides: Partial<CampaignWithRefs> & { id: string; slug: string; type: CampaignType; status: CampaignStatus }
): CampaignWithRefs {
  return {
    organizer_id: USER,
    funding_model: overrides.type === "give" ? "flexible" : "all_or_nothing",
    category_id: null,
    title: `Chiến dịch ${overrides.slug}`,
    summary: "Tóm tắt",
    story: "Câu chuyện",
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 20_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: null,
    ends_at: "2026-12-31T00:00:00Z",
    payment_window_days: 7,
    review_note: "Ghi chú nội bộ KHÔNG ĐƯỢC XUẤT",
    submitted_at: null,
    approved_at: null,
    outcome_at: null,
    created_at: "2026-11-15T03:00:00Z",
    updated_at: "2026-11-15T03:00:00Z",
    category: null,
    cover: null,
    ...overrides,
  }
}

function expectAllSixPrivateHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0")
  expect(res.headers.get("pragma")).toBe("no-cache")
  expect(res.headers.get("vary")).toBe("Cookie")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("referrer-policy")).toBe("no-referrer")
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
}

beforeEach(() => {
  state.session = {
    user: { id: USER, email: "organizer@example.vn", name: "Lan" },
    accessToken: "organizer-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = () => ({ data: [] })
})

describe("GET /quan-ly/chien-dich/export (DOS/Give#477)", () => {
  it("is force-dynamic and returns 401 with all 6 private headers when unauthenticated without touching DB", async () => {
    expect(dynamic).toBe("force-dynamic")
    state.session = null

    const res = await GET(makeRequest())
    expect(res.status).toBe(401)
    expectAllSixPrivateHeaders(res)
    expect(await res.text()).toBe("")
    expect(state.calls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it("returns 401 with all 6 private headers on rejected/expired JWT (PGRST301 / PGRST303)", async () => {
    for (const code of ["PGRST301", "PGRST303"]) {
      state.handler = () => ({ error: { code, message: "JWT expired" } })
      const res = await GET(makeRequest())
      expect(res.status).toBe(401)
      expectAllSixPrivateHeaders(res)
      expect(await res.text()).toBe("")
    }
  })

  it("fails closed with 503 and all 6 private headers on DB error, logging sanitized code only", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      state.handler = () => ({ error: { code: "57014", message: "sensitive internal sql error" } })
      const res = await GET(makeRequest())
      expect(res.status).toBe(503)
      expectAllSixPrivateHeaders(res)
      expect(await res.text()).toBe("")
      expect(spy).toHaveBeenCalledWith("my campaigns export failed", { code: "57014" })
    } finally {
      spy.mockRestore()
    }
  })

  it("exports UTF-8 BOM, RFC-4180 CRLF, formula-safe CSV under dbAs(token) with #264 editor isolation", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "editor" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "bep-am-vung-cao",
              title: "=cmd|' /C calc'!A0 Bếp ấm",
              type: "give",
              status: "live",
              goal_amount: 20_000_000,
              created_at: "2026-11-16T03:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "du-an-dong-to-chuc",
              title: "Dự án đồng tổ chức",
              type: "back",
              status: "succeeded",
              organizer_id: OTHER,
              goal_amount: 10_000_000,
              created_at: "2026-11-15T03:00:00Z",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: CAMPAIGN_A,
              type: "give",
              asset: "VND",
              goal_amount: 20_000_000,
              pledged_amount: 0,
              paid_amount: 15_000_000,
              other_in_amount: 0,
              unexplained_out_count: 2,
              refund_owed_amount: 0,
            },
            {
              id: CAMPAIGN_B,
              type: "back",
              asset: "VND",
              goal_amount: 10_000_000,
              pledged_amount: 12_000_000,
              paid_amount: 10_000_000,
              other_in_amount: 0,
              unexplained_out_count: 5, // Ignored for editor (#264)
              refund_owed_amount: 500_000,
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: CAMPAIGN_B }] }
      }
      if (call.target === "bank_transactions") {
        return { data: [], count: 0 }
      }
      return undefined
    }

    const res = await GET(makeRequest())
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="give-chien-dich-cua-toi-\d{4}-\d{2}-\d{2}\.csv"$/
    )
    expect(res.headers.get("x-export-filtered")).toBe("false")
    expect(state.tokens).toEqual(["organizer-jwt"])
    expect(state.dbServiceCalls).toBe(0)

    // Strict #264: editor succeeded back campaign never triggers contributions fulfillment count
    expect(state.calls.map((c) => c.target)).not.toContain("contributions")

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    expect(body.startsWith("\uFEFF")).toBe(true)

    const lines = body.slice(1).split("\r\n")
    expect(lines[0]).toBe(MY_CAMPAIGNS_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(3)

    // Owner row: formula neutralized + 1 action (unexplained_disbursements)
    expect(lines[1]).toContain("'=cmd|' /C calc'!A0 Bếp ấm")
    expect(lines[1]).toContain(",Từ thiện,Đang gây quỹ,Chủ chiến dịch,20000000,15000000,75,1,2026-11-16T03:00:00Z")

    // Editor row: 0 actions (owner-only unexplained_out_count & refund_owed_amount strictly excluded)
    expect(lines[2]).toContain(",Dự án sáng tạo,Thành công,Đồng tổ chức,10000000,12000000,100,0,2026-11-15T03:00:00Z")

    // Never leaks private fields
    expect(body).not.toContain("Ghi chú nội bộ KHÔNG ĐƯỢC XUẤT")
    expect(body).not.toContain(USER)
    expect(body).not.toContain(OTHER)
  })

  it("applies active status, type, role, q, and sort filters and sets X-Export-Filtered: true", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return {
          data: [
            { campaign_id: CAMPAIGN_A, role: "owner" },
            { campaign_id: CAMPAIGN_B, role: "editor" },
          ],
        }
      }
      if (call.target === "rpc:managed_campaigns") {
        return {
          data: [
            makeCampaign({
              id: CAMPAIGN_A,
              slug: "bep-am-vung-cao",
              title: "Bếp ấm vùng cao",
              type: "give",
              status: "live",
              created_at: "2026-11-16T03:00:00Z",
            }),
            makeCampaign({
              id: CAMPAIGN_B,
              slug: "sach-anh-dep",
              title: "Sách ảnh đẹp",
              type: "back",
              status: "draft",
              organizer_id: OTHER,
              created_at: "2026-11-15T03:00:00Z",
            }),
          ],
        }
      }
      if (call.target === "public_campaigns") return { data: [] }
      if (call.target === "bank_transactions") return { data: [], count: 0 }
      return undefined
    }

    const res = await GET(makeRequest("status=live&type=give&role=owner&q=bep+am&sort=raised_desc"))
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)
    expect(res.headers.get("x-export-filtered")).toBe("true")
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="give-chien-dich-cua-toi-live-give-owner-tim-kiem-\d{4}-\d{2}-\d{2}\.csv"$/
    )

    const body = await res.text()
    const lines = body.slice(1).split("\r\n")
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain("Bếp ấm vùng cao")
    expect(body).not.toContain("Sách ảnh đẹp")
  })
})
