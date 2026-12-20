import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { NOTICE_TOPIC_KINDS } from "@/lib/notice-filters"
import { NOTICE_EXPORT_MAX_ROWS, NOTICES_CSV_HEADERS } from "@/lib/notices-workbench"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const STOPPED_CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const ACTIVE_CAMPAIGN = "55555555-5555-4555-8555-555555555555"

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
    throw new Error("dbService must NEVER be called in /quan-ly/thong-bao/export")
  },
}))

const { GET, dynamic } = await import("./route")

function makeRequest(query = "") {
  return new NextRequest(`https://give.vn/quan-ly/thong-bao/export${query ? `?${query}` : ""}`)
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

describe("GET /quan-ly/thong-bao/export (DOS/Give#469)", () => {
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

  it("fails closed with 503 and all 6 private headers when notices query errors", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {})
    state.handler = () => ({ error: { code: "57014", message: "internal sql details" } })

    const res = await GET(makeRequest())
    expect(res.status).toBe(503)
    expectAllSixPrivateHeaders(res)
    expect(await res.text()).toBe("")
    expect(spy).toHaveBeenCalledWith("notices export failed", { code: "57014" })
    spy.mockRestore()
  })

  it("fails closed with 503 when stoppedNoticeCampaigns DB query errors instead of exporting stale payment CTAs", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {})
    state.handler = (call) => {
      if (call.target === "notices") {
        return {
          data: [
            {
              id: "33333333-3333-4333-8333-333333333333",
              kind: "payment_due",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: {
                campaign_title: "Bàn phím cơ",
                reference_code: "GVFAIL01",
                intended_amount: 500_000,
              },
              created_at: "2026-12-08T02:00:00Z",
              read_at: null,
            },
          ],
        }
      }
      if (call.target === "campaigns") {
        return { error: { code: "08006", message: "connection failure" } }
      }
      return undefined
    }

    const res = await GET(makeRequest())
    expect(res.status).toBe(503)
    expectAllSixPrivateHeaders(res)
    expect(await res.text()).toBe("")
    expect(spy).toHaveBeenCalledWith("notices export failed", { code: "08006" })
    spy.mockRestore()
  })

  it("exports UTF-8 BOM, formula-safe CSV with only user-visible fields and neutral stopped-campaign notices", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        return {
          data: [
            {
              id: "44444444-4444-4444-8444-444444444444",
              kind: "payment_reminder",
              campaign_id: STOPPED_CAMPAIGN,
              payload: {
                campaign_title: "Đèn ngủ gỗ",
                reference_code: "GVSTP0001",
                intended_amount: 500_000,
                internal_secret_field: "DO_NOT_LEAK",
              },
              created_at: "2026-12-08T02:00:00Z",
              read_at: null,
            },
            {
              id: "55555555-5555-4555-8555-555555555555",
              kind: "payment_due",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: {
                campaign_title: "Bàn phím cơ",
                reference_code: "GVACT0002",
                intended_amount: 400_000,
              },
              created_at: "2026-12-07T02:00:00Z",
              read_at: "2026-12-07T04:00:00Z",
            },
            {
              id: "56565656-5656-4565-8565-565656565656",
              kind: "organizer_campaign_launched",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: {
                campaign_slug: "ban-phim-co",
                campaign_title: "Bàn phím cơ",
                organizer_display_name: "=cmd|'/C calc'!A0",
              },
              created_at: "2026-12-06T02:00:00Z",
              read_at: "2026-12-06T04:00:00Z",
            },
          ],
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [
            { id: STOPPED_CAMPAIGN, payments_stopped_at: "2026-12-08T01:00:00Z" },
            { id: ACTIVE_CAMPAIGN, payments_stopped_at: null },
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
      /^attachment; filename="give-thong-bao-\d{4}-\d{2}-\d{2}\.csv"$/
    )
    expect(res.headers.get("x-export-filtered")).toBe("false")
    expect(res.headers.get("x-export-truncated")).toBe("false")
    expect(state.tokens).toEqual(["supporter-jwt"])
    expect(state.dbServiceCalls).toBe(0)

    const noticeCall = state.calls.find((c) => c.target === "notices")
    expect(op(noticeCall, "eq")).toEqual(["user_id", USER])

    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
    const body = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)
    expect(body.startsWith("\uFEFF")).toBe(true)
    const lines = body.slice(1).split("\r\n")
    expect(lines[0]).toBe(NOTICES_CSV_HEADERS.join(","))
    expect(lines).toHaveLength(4)

    // Stopped campaign notice is neutralized
    expect(lines[1]).toContain("Yêu cầu thanh toán đang tạm dừng")
    expect(lines[1]).not.toContain("Hãy thanh toán")
    expect(lines[1]).toContain("/quan-ly/ung-ho/GVSTP0001")

    // Active campaign notice is rendered
    expect(lines[2]).toContain("Đến hạn thanh toán cam kết")
    expect(lines[2]).toContain("/quan-ly/ung-ho/GVACT0002")

    // DDE formula trigger at start of rendered body is neutralized with leading apostrophe
    expect(lines[3]).toContain("'=cmd|'/C calc'!A0 vừa chính thức mở")

    // Never leaks raw JSON keys, internal secrets, or database UUIDs
    expect(body).not.toContain("DO_NOT_LEAK")
    expect(body).not.toContain("internal_secret_field")
    expect(body).not.toContain("44444444-4444-4444-8444-444444444444")
    expect(body).not.toContain(STOPPED_CAMPAIGN)
  })

  it("applies status, topic, window, and keyword filters and sets X-Export-Filtered: true", async () => {
    state.handler = (call) => {
      if (call.target === "notices") {
        return {
          data: [
            {
              id: "66666666-6666-4666-8666-666666666666",
              kind: "survey_ready",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: { campaign_title: "Bàn phím cơ", reference_code: "GVSRV001", survey_title: "Chọn switch" },
              created_at: "2026-12-08T02:00:00Z",
              read_at: null,
            },
            {
              id: "77777777-7777-4777-8777-777777777777",
              kind: "survey_ready",
              campaign_id: ACTIVE_CAMPAIGN,
              payload: { campaign_title: "Đèn ngủ gỗ", reference_code: "GVSRV002", survey_title: "Chọn gỗ" },
              created_at: "2026-12-08T01:00:00Z",
              read_at: null,
            },
          ],
        }
      }
      return undefined
    }

    const res = await GET(makeRequest("status=unread&topic=donations&window=7d&q=ban+phim"))
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)
    expect(res.headers.get("x-export-filtered")).toBe("true")
    expect(res.headers.get("x-export-truncated")).toBe("false")

    const noticeCall = state.calls.find((c) => c.target === "notices")
    expect(op(noticeCall, "eq")).toEqual(["user_id", USER])
    expect(op(noticeCall, "is")).toEqual(["read_at", null])
    expect(op(noticeCall, "in")).toEqual(["kind", [...NOTICE_TOPIC_KINDS.donations]])
    expect(op(noticeCall, "gte")?.[0]).toBe("created_at")

    const body = await res.text()
    const lines = body.split("\r\n")
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain("Bàn phím cơ")
    expect(body).not.toContain("Đèn ngủ gỗ")
  })

  it("sets X-Export-Truncated: true when notices exceed the export scan cap", async () => {
    let returned = 0
    state.handler = (call) => {
      if (call.target === "notices") {
        const limitArg = (op(call, "limit")?.[0] as number | undefined) ?? 201
        const rows = Array.from({ length: limitArg }, (_, i) => {
          const seq = returned + i + 1
          return {
            id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
            kind: "account_verified",
            campaign_id: null,
            payload: {},
            created_at: new Date(Date.UTC(2026, 11, 9, 0, 0, 0) - seq * 1000).toISOString(),
            read_at: "2026-12-09T01:00:00Z",
          }
        })
        returned += Math.max(0, limitArg - 1)
        return { data: rows }
      }
      return undefined
    }

    const res = await GET(makeRequest())
    expect(res.status).toBe(200)
    expectAllSixPrivateHeaders(res)
    expect(res.headers.get("x-export-truncated")).toBe("true")
    expect(res.headers.get("x-export-scan-capped")).toBe("true")

    const body = await res.text()
    const lines = body.split("\r\n")
    // 1 header row + exactly NOTICE_EXPORT_MAX_ROWS data rows
    expect(lines).toHaveLength(NOTICE_EXPORT_MAX_ROWS + 1)
  })
})
