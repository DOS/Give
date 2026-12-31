import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CATEGORY_FEED_LIMIT } from "@/lib/category-feeds"
import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  handler: (() => ({ data: [] })) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must NEVER be called by /danh-muc/[slug]/feed.xml")
  },
}))

const { dynamic, GET, HEAD } = await import("./route")

const ACTIVE_CATEGORIES = [
  {
    id: "cat-edu",
    slug: "giao-duc",
    name: "Giáo dục",
    description: "Hỗ trợ học bổng và xây dựng trường học vùng cao.",
    icon: null,
    color: null,
    applies_to: "both",
    sort_order: 1,
  },
]

function makeCtx(slug: string) {
  return { params: Promise.resolve({ slug }) }
}

function makeReq(slug: string, method = "GET") {
  return new Request(`https://give.vn/danh-muc/${slug}/feed.xml`, { method })
}

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => (call.target === "categories" ? { data: ACTIVE_CATEGORIES } : { data: [] })
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe("GET & HEAD /danh-muc/[slug]/feed.xml (Give v122B, DOS/Give#1626)", () => {
  it("uses anonymous dbAs() ONLY (zero dbService, zero cookies), filters live non-stopped category campaigns via two-query merge, and returns valid RSS 2.0 XML", async () => {
    expect(dynamic).toBe("force-dynamic")

    const routeSource = readFileSync(resolve(__dirname, "route.ts"), "utf8")
    const codeOnly = routeSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(codeOnly).not.toContain("dbService")
    expect(codeOnly).not.toContain("next/headers")
    expect(codeOnly).not.toContain("cookies(")
    expect(codeOnly).not.toContain("headers(")

    state.handler = (call) => {
      if (call.target === "categories") return { data: ACTIVE_CATEGORIES }
      if (call.target !== "campaigns") return { data: [] }
      if (op(call, "not")?.[0] === "starts_at") {
        return {
          data: [
            {
              id: "c-live-1",
              slug: "xay-truong-ban-may",
              type: "give",
              category_id: "cat-edu",
              title: "Xây trường <Bản Mây> & gọi 0912345678 mã GVAB2345",
              summary: "Gửi email donor@example.com hoặc STK 19036543210012 cho 120 học sinh.",
              goal_amount: 120_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-12-20T00:00:00.000Z",
              approved_at: "2026-12-19T12:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              payments_stopped_at: null,
              created_at: "2026-12-19T00:00:00.000Z",
              updated_at: "2026-12-29T12:00:00.000Z",
            },
            // Stopped payments must be dropped by TS guard
            {
              id: "c-stopped",
              slug: "tam-dung-thu-tien",
              type: "give",
              category_id: "cat-edu",
              title: "Chiến dịch tạm dừng",
              summary: "Không được xuất hiện",
              goal_amount: 10_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-12-28T00:00:00.000Z",
              approved_at: "2026-12-28T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              payments_stopped_at: "2026-12-29T00:00:00.000Z",
              created_at: "2026-12-28T00:00:00.000Z",
              updated_at: "2026-12-29T00:00:00.000Z",
            },
            // Wrong category must be dropped by TS guard
            {
              id: "c-wrong-cat",
              slug: "nham-danh-muc",
              type: "give",
              category_id: "cat-health",
              title: "Chiến dịch danh mục khác",
              summary: "Không được xuất hiện",
              goal_amount: 10_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-12-28T00:00:00.000Z",
              approved_at: "2026-12-28T00:00:00.000Z",
              ends_at: "2999-01-01T00:00:00.000Z",
              payments_stopped_at: null,
              created_at: "2026-12-28T00:00:00.000Z",
              updated_at: "2026-12-28T00:00:00.000Z",
            },
            // Draft / expired / future rows must be dropped
            {
              id: "c-draft",
              slug: "nhap-bi-mat",
              type: "give",
              category_id: "cat-edu",
              title: "Bản nháp",
              summary: "Ẩn",
              goal_amount: 10_000_000,
              status: "draft",
              prelaunch_public: false,
              starts_at: "2026-12-28T00:00:00.000Z",
              approved_at: null,
              ends_at: null,
              payments_stopped_at: null,
              created_at: "2026-12-28T00:00:00.000Z",
              updated_at: "2026-12-28T00:00:00.000Z",
            },
            {
              id: "c-expired",
              slug: "da-het-han",
              type: "give",
              category_id: "cat-edu",
              title: "Đã hết hạn",
              summary: "Ẩn",
              goal_amount: 10_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2026-01-01T00:00:00.000Z",
              approved_at: "2026-01-01T00:00:00.000Z",
              ends_at: "2026-06-01T00:00:00.000Z",
              payments_stopped_at: null,
              created_at: "2026-01-01T00:00:00.000Z",
              updated_at: "2026-01-01T00:00:00.000Z",
            },
            {
              id: "c-future",
              slug: "chua-bat-dau",
              type: "give",
              category_id: "cat-edu",
              title: "Chưa bắt đầu",
              summary: "Ẩn",
              goal_amount: 10_000_000,
              status: "live",
              prelaunch_public: false,
              starts_at: "2999-06-01T00:00:00.000Z",
              approved_at: "2026-12-28T00:00:00.000Z",
              ends_at: null,
              payments_stopped_at: null,
              created_at: "2026-12-28T00:00:00.000Z",
              updated_at: "2026-12-28T00:00:00.000Z",
            },
            {
              id: "c-prelaunch",
              slug: "sap-ra-mat-teaser",
              type: "give",
              category_id: "cat-edu",
              title: "Teaser sắp ra mắt",
              summary: "Ẩn",
              goal_amount: 10_000_000,
              status: "approved",
              prelaunch_public: true,
              starts_at: "2999-06-01T00:00:00.000Z",
              approved_at: "2026-12-28T00:00:00.000Z",
              ends_at: null,
              payments_stopped_at: null,
              created_at: "2026-12-28T00:00:00.000Z",
              updated_at: "2026-12-28T00:00:00.000Z",
            },
          ],
        }
      }
      return {
        data: [
          {
            id: "c-live-immediate",
            slug: "hoc-bong-tuoi-tre",
            type: "give",
            category_id: "cat-edu",
            title: "Học bổng tuổi trẻ",
            summary: "Tặng sách giáo khoa cho học sinh vùng cao.",
            goal_amount: 50_000_000,
            status: "live",
            prelaunch_public: false,
            starts_at: null,
            approved_at: "2026-12-25T00:00:00.000Z",
            ends_at: "2999-01-01T00:00:00.000Z",
            payments_stopped_at: null,
            created_at: "2026-12-24T00:00:00.000Z",
            updated_at: "2026-12-25T00:00:00.000Z",
          },
        ],
      }
    }

    const res = await GET(makeReq("giao-duc"), makeCtx("giao-duc"))
    expect(res.status).toBe(200)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens).toEqual([undefined])
    expect(res.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(res.headers.get("set-cookie")).toBeNull()

    const campaignCalls = state.calls.filter((c) => c.target === "campaigns")
    expect(campaignCalls).toHaveLength(2)
    for (const c of campaignCalls) {
      expect(c.ops).toContainEqual(["eq", "category_id", "cat-edu"])
      expect(c.ops).toContainEqual(["eq", "status", "live"])
      expect(c.ops).toContainEqual(["is", "payments_stopped_at", null])
      expect(c.ops).toContainEqual(["limit", CATEGORY_FEED_LIMIT])
      expect(c.ops.some((entry) => entry[0] === "or" && String(entry[1]).includes("ends_at.is.null,ends_at.gt."))).toBe(
        true
      )
    }
    const datedCall = campaignCalls.find((c) => op(c, "not")?.[0] === "starts_at")
    const approvedCall = campaignCalls.find((c) => op(c, "not")?.[0] !== "starts_at")
    expect(datedCall?.ops.some((entry) => entry[0] === "lte" && entry[1] === "starts_at")).toBe(true)
    expect(
      approvedCall?.ops.some(
        (entry) => entry[0] === "or" && String(entry[1]).includes("starts_at.is.null,starts_at.lte.")
      )
    ).toBe(true)

    const xml = await res.text()
    expect(xml).toContain(
      '<atom:link href="https://give.vn/danh-muc/giao-duc/feed.xml" rel="self" type="application/rss+xml" />'
    )
    expect(xml).toContain("https://give.vn/chien-dich/hoc-bong-tuoi-tre")
    expect(xml).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(xml.indexOf("hoc-bong-tuoi-tre")).toBeLessThan(xml.indexOf("xay-truong-ban-may"))
    expect(xml).not.toContain("tam-dung-thu-tien")
    expect(xml).not.toContain("nham-danh-muc")
    expect(xml).not.toContain("nhap-bi-mat")
    expect(xml).not.toContain("da-het-han")
    expect(xml).not.toContain("chua-bat-dau")
    expect(xml).not.toContain("sap-ra-mat-teaser")
    expect(xml).not.toContain("0912345678")
    expect(xml).not.toContain("donor@example.com")
    expect(xml).not.toContain("19036543210012")
    expect(containsGvCode(xml)).toBe(false)
    expect(detectTextPiiKinds(xml)).toEqual([])

    const headRes = await HEAD(makeReq("giao-duc", "HEAD"), makeCtx("giao-duc"))
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get("content-type")).toBe("application/rss+xml; charset=utf-8")
    expect(headRes.headers.get("set-cookie")).toBeNull()
    expect(await headRes.text()).toBe("")
  })

  it("returns true 404 + no-store + 0 Set-Cookie for malformed, unknown, or inactive category slugs", async () => {
    // Malformed slug does not hit DB
    const badRes = await GET(makeReq("BAD--SLUG"), makeCtx("BAD--SLUG"))
    expect(badRes.status).toBe(404)
    expect(badRes.headers.get("cache-control")).toBe("no-store")
    expect(badRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(badRes.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(badRes.headers.get("set-cookie")).toBeNull()
    expect(state.calls).toHaveLength(0)

    const badHead = await HEAD(makeReq("BAD--SLUG", "HEAD"), makeCtx("BAD--SLUG"))
    expect(badHead.status).toBe(404)
    expect(badHead.headers.get("cache-control")).toBe("no-store")
    expect(badHead.headers.get("set-cookie")).toBeNull()
    expect(await badHead.text()).toBe("")

    // Unknown/inactive slug returns 404 without querying campaigns
    const unknownRes = await GET(makeReq("khong-ton-tai"), makeCtx("khong-ton-tai"))
    expect(unknownRes.status).toBe(404)
    expect(unknownRes.headers.get("cache-control")).toBe("no-store")
    expect(unknownRes.headers.get("set-cookie")).toBeNull()
    expect(state.calls.filter((c) => c.target === "campaigns")).toHaveLength(0)
  })

  it("fails closed with 503 + no-store + 0 Set-Cookie on DB errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) =>
      call.target === "categories" ? { data: ACTIVE_CATEGORIES } : { error: { code: "57014", message: "timeout" } }

    const res = await GET(makeReq("giao-duc"), makeCtx("giao-duc"))
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(errorSpy).toHaveBeenCalled()

    state.handler = () => ({ error: { code: "08006", message: "db down" } })
    const catErrRes = await HEAD(makeReq("giao-duc", "HEAD"), makeCtx("giao-duc"))
    expect(catErrRes.status).toBe(503)
    expect(catErrRes.headers.get("cache-control")).toBe("no-store")
    expect(await catErrRes.text()).toBe("")
  })
})
