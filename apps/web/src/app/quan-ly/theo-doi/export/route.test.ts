import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { FOLLOWING_CSV_HEADERS } from "@/lib/following-workbench"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_LIVE = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_CLOSING = "33333333-3333-4333-8333-333333333333"
const CAMPAIGN_PRELAUNCH = "44444444-4444-4444-8444-444444444444"
const FORBIDDEN_ORG_ID = "99999999-9999-4999-8999-999999999999"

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
    throw new Error("dbService must NEVER be called in /quan-ly/theo-doi/export")
  },
}))

const { GET, dynamic } = await import("./route")

function makeRequest(query = "") {
  return new NextRequest(`https://give.vn/quan-ly/theo-doi/export${query ? `?${query}` : ""}`)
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
    user: { id: USER, email: "supporter@example.vn", name: "Minh" },
    accessToken: "supporter-jwt",
  }
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = () => ({ data: [] })
})

describe("GET /quan-ly/theo-doi/export (DOS/Give#478)", () => {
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
    state.handler = () => ({ error: { code: "57014", message: "sensitive internal query error" } })

    const res = await GET(makeRequest())
    expect(res.status).toBe(503)
    expectAllSixPrivateHeaders(res)
    expect(await res.text()).toBe("")
    expect(spy).toHaveBeenCalledWith("following export failed", { code: "57014" })
    spy.mockRestore()
  })

  it("exports UTF-8 BOM, RFC-4180 CRLF formula-safe CSV with safe public fields only", async () => {
    const soonEndsAt = new Date(Date.now() + 2 * 86_400_000).toISOString()

    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "=cmd|'/C calc'!A0 Bếp ấm",
              summary: null,
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: `campaigns/${CAMPAIGN_LIVE}/cover.webp`,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-12-01T00:00:00Z",
              has_supported: true,
            },
            {
              campaign_id: CAMPAIGN_PRELAUNCH,
              slug: "den-hoc-thong-minh",
              type: "back",
              title: "Đèn học thông minh",
              summary: null,
              status: "approved",
              goal_amount: 80_000_000,
              starts_at: "2099-12-15T00:00:00Z",
              ends_at: "2100-01-15T00:00:00Z",
              prelaunch_public: true,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Xưởng Ánh Sáng",
              organizer_handle: "admin",
              organizer_verification_status: "pending",
              received_amount: 9_999_999,
              followed_at: "2026-12-02T00:00:00Z",
              has_supported: false,
            },
            {
              campaign_id: CAMPAIGN_CLOSING,
              slug: "ao-am-mua-dong",
              type: "give",
              title: "Áo ấm mùa đông",
              summary: null,
              status: "live",
              goal_amount: 50_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: soonEndsAt,
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 40_000_000,
              followed_at: "2026-12-03T00:00:00Z",
              has_supported: false,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "+Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
              organizer_id: FORBIDDEN_ORG_ID,
              user_id: FORBIDDEN_ORG_ID,
            },
            {
              handle: "admin",
              display_name: "Admin Fake",
              avatar_url: null,
              kind: "individual",
              verification_status: "unverified",
              followed_at: "2026-11-18T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const res = await GET(makeRequest())
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8")
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="give-dang-theo-doi-\d{4}-\d{2}-\d{2}\.csv"$/
    )
    expect(res.headers.get("x-export-filtered")).toBe("false")
    expect(state.tokens).toEqual(["supporter-jwt"])
    expect(state.dbServiceCalls).toBe(0)
    expect(
      op(
        state.calls.find((c) => c.target === "rpc:list_my_followed_campaigns"),
        "args"
      )
    ).toEqual([{ p_limit: 100, p_offset: 0 }])

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    expect(body.startsWith("\uFEFF")).toBe(true)

    const lines = body.slice(1).split("\r\n")
    expect(lines[0]).toBe(FOLLOWING_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(5) // header + 3 campaigns + 1 navigable organizer

    // Formula neutralization applied
    expect(body).toContain("'=cmd|'/C calc'!A0 Bếp ấm")
    expect(body).toContain("'+Quỹ Bản Mây")

    // Prelaunch raised total is hidden, reserved organizer handle & internal IDs never exported
    expect(body).not.toContain("9999999")
    expect(body).not.toContain("Admin Fake")
    expect(body).not.toContain(FORBIDDEN_ORG_ID)
    expect(body).not.toContain(CAMPAIGN_LIVE)
    expect(body).not.toContain("cover.webp")
  })

  it("applies active filters and sets X-Export-Filtered: true", async () => {
    const soonEndsAt = new Date(Date.now() + 2 * 86_400_000).toISOString()

    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "Bếp ấm vùng cao",
              summary: null,
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-12-01T00:00:00Z",
              has_supported: true,
            },
            {
              campaign_id: CAMPAIGN_CLOSING,
              slug: "ao-am-mua-dong",
              type: "give",
              title: "Áo ấm mùa đông",
              summary: null,
              status: "live",
              goal_amount: 50_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: soonEndsAt,
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 40_000_000,
              followed_at: "2026-12-03T00:00:00Z",
              has_supported: false,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const res = await GET(makeRequest("status=closing_soon&type=give&q=ao+am"))
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)
    expect(res.headers.get("x-export-filtered")).toBe("true")
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="give-dang-theo-doi-closing-soon-give-tim-kiem-\d{4}-\d{2}-\d{2}\.csv"$/
    )

    const body = await res.text()
    const lines = body.split("\r\n")
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain("Áo ấm mùa đông")
    expect(body).not.toContain("Bếp ấm vùng cao")
    expect(body).not.toContain("Quỹ Bản Mây")
    expect(lines.slice(1).join("\r\n")).not.toContain("Người tổ chức")
  })

  it("exports matching campaigns and matching navigable organizers when filtering by keyword only", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "Bếp ấm vùng cao",
              summary: null,
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-12-01T00:00:00Z",
              has_supported: true,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
            },
            {
              handle: "nhom-khac",
              display_name: "Nhóm Khác",
              avatar_url: null,
              kind: "individual",
              verification_status: "verified",
              followed_at: "2026-11-17T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const res = await GET(makeRequest("q=ban+may"))
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)
    expect(res.headers.get("x-export-filtered")).toBe("true")

    const body = await res.text()
    const lines = body.split("\r\n")
    expect(lines).toHaveLength(3)
    expect(lines[1]).toContain("Chiến dịch,Bếp ấm vùng cao")
    expect(lines[2]).toContain("Người tổ chức,Quỹ Bản Mây,quy-ban-may")
    expect(body).not.toContain("Nhóm Khác")
  })
})
