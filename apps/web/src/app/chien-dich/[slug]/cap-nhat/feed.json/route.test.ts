import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign, ViewerCampaignUpdate } from "@/lib/campaigns"
import { containsGvCode } from "@/lib/give-share-origin"
import { JSON_FEED_VERSION, type JsonFeedDocument } from "@/lib/json-feed"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  handler: (() => ({ data: null })) as Handler,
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
    throw new Error("dbService must NEVER be called by /chien-dich/[slug]/cap-nhat/feed.json")
  },
}))

const { dynamic, GET, HEAD } = await import("./route")

function makeCampaign(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây & gọi 0912345678",
    summary: "Hỗ trợ học sinh vùng cao, liên hệ donor@example.com mã GVAB2345.",
    story: "Chi tiết.",
    beneficiary_name: "Điểm trường Bản Mây",
    beneficiary_relation: "Trường học thụ hưởng",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-10-01T00:00:00.000Z",
    ends_at: "2999-01-31T00:00:00.000Z",
    payment_window_days: 7,
    status: "live",
    prelaunch_public: false,
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
    ...overrides,
  }
}

function makeUpdates(): ViewerCampaignUpdate[] {
  return [
    {
      id: "upd-public-1",
      campaign_id: CAMPAIGN_ID,
      title: "Hoàn thành móng & gọi 0912345678 mã GVCD6789",
      body: "Đã nhận 60.000.000 ₫. Email donor@example.com STK 19036543210012 CCCD 001234567890.",
      visibility: "public",
      published_at: "2026-12-20T09:00:00.000Z",
      created_at: "2026-12-20T08:00:00.000Z",
      locked: false,
    },
    {
      id: "upd-backers-1",
      campaign_id: CAMPAIGN_ID,
      title: "Báo cáo riêng cho người ủng hộ",
      body: null,
      visibility: "backers",
      published_at: "2026-12-22T09:00:00.000Z",
      created_at: "2026-12-22T08:00:00.000Z",
      locked: true,
    },
  ]
}

function makeCtx(slug: string) {
  return { params: Promise.resolve({ slug }) }
}

function makeReq(slug: string, method = "GET") {
  return new Request(`https://give.vn/chien-dich/${slug}/cap-nhat/feed.json`, { method })
}

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "campaigns") return { data: makeCampaign() }
    if (call.target === "rpc:list_campaign_updates_for_viewer") return { data: makeUpdates() }
    return { data: null }
  }
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe("GET & HEAD /chien-dich/[slug]/cap-nhat/feed.json (Give v138A, DOS/Give#1803)", () => {
  it("uses anonymous dbAs() ONLY (zero dbService, zero session/cookies) and returns valid JSON Feed 1.1", async () => {
    expect(dynamic).toBe("force-dynamic")

    const routeSource = readFileSync(resolve(__dirname, "route.ts"), "utf8")
    const codeOnly = routeSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(codeOnly).not.toContain("dbService")
    expect(codeOnly).not.toContain("getSession")
    expect(codeOnly).not.toContain("next/headers")
    expect(codeOnly).not.toContain("cookies(")
    expect(codeOnly).not.toContain("headers(")

    const res = await GET(makeReq(SLUG), makeCtx(SLUG))
    expect(res.status).toBe(200)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens).toEqual([undefined])
    expect(res.headers.get("content-type")).toBe("application/feed+json; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=300, stale-while-revalidate=600")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(res.headers.get("set-cookie")).toBeNull()

    const raw = await res.text()
    const doc = JSON.parse(raw) as JsonFeedDocument
    expect(doc.version).toBe(JSON_FEED_VERSION)
    expect(doc.home_page_url).toBe(`https://give.vn/chien-dich/${SLUG}/cap-nhat`)
    expect(doc.feed_url).toBe(`https://give.vn/chien-dich/${SLUG}/cap-nhat/feed.json`)
    expect(doc.items.map((item) => item.url)).toEqual([
      `https://give.vn/chien-dich/${SLUG}/cap-nhat#cap-nhat-upd-public-1`,
    ])
    expect(doc.items[0].content_text).toContain("60.000.000 ₫")
    expect(raw).not.toContain("Báo cáo riêng cho người ủng hộ")
    expect(raw).not.toContain("0912345678")
    expect(raw).not.toContain("donor@example.com")
    expect(raw).not.toContain("19036543210012")
    expect(raw).not.toContain("001234567890")
    expect(raw).not.toContain("\u2014")
    expect(containsGvCode(raw)).toBe(false)
    expect(detectTextPiiKinds(raw)).toEqual([])

    const headRes = await HEAD(makeReq(SLUG, "HEAD"), makeCtx(SLUG))
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get("content-type")).toBe("application/feed+json; charset=utf-8")
    expect(headRes.headers.get("set-cookie")).toBeNull()
    expect(await headRes.text()).toBe("")
  })

  it("supports opted-in future pre-launch campaigns matching /cap-nhat page visibility", async () => {
    state.handler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: makeCampaign({
            status: "approved",
            prelaunch_public: true,
            starts_at: "2999-06-01T00:00:00.000Z",
          }),
        }
      }
      if (call.target === "rpc:list_campaign_updates_for_viewer") return { data: [] }
      return { data: null }
    }

    const res = await GET(makeReq(SLUG), makeCtx(SLUG))
    expect(res.status).toBe(200)
    expect(res.headers.get("set-cookie")).toBeNull()
    const doc = (await res.json()) as JsonFeedDocument
    expect(doc.items).toEqual([])
  })

  it("returns true 404 + no-store + 0 Set-Cookie for malformed or unknown slugs without leaking the slug", async () => {
    const badRes = await GET(makeReq("BAD--SLUG"), makeCtx("BAD--SLUG"))
    expect(badRes.status).toBe(404)
    expect(badRes.headers.get("cache-control")).toBe("no-store")
    expect(badRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(badRes.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(badRes.headers.get("set-cookie")).toBeNull()
    expect(await badRes.text()).not.toContain("BAD--SLUG")
    expect(state.calls).toHaveLength(0)

    const badHead = await HEAD(makeReq("BAD--SLUG", "HEAD"), makeCtx("BAD--SLUG"))
    expect(badHead.status).toBe(404)
    expect(badHead.headers.get("cache-control")).toBe("no-store")
    expect(await badHead.text()).toBe("")

    state.handler = () => ({ data: null })
    const unknownRes = await GET(makeReq("khong-ton-tai"), makeCtx("khong-ton-tai"))
    expect(unknownRes.status).toBe(404)
    expect(unknownRes.headers.get("cache-control")).toBe("no-store")
    expect(unknownRes.headers.get("set-cookie")).toBeNull()
    expect(state.calls.filter((c) => c.target === "rpc:list_campaign_updates_for_viewer")).toHaveLength(0)
  })

  it.each(["draft", "in_review", "changes_requested", "suspended", "cancelled", "approved"] as CampaignStatus[])(
    "returns true 404 + no-store for non-public campaign status %s",
    async (status) => {
      state.handler = (call) =>
        call.target === "campaigns" ? { data: makeCampaign({ status, prelaunch_public: false }) } : { data: [] }

      const res = await GET(makeReq(SLUG), makeCtx(SLUG))
      expect(res.status).toBe(404)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("set-cookie")).toBeNull()
      expect(state.calls.filter((c) => c.target === "rpc:list_campaign_updates_for_viewer")).toHaveLength(0)
    }
  )

  it("fails closed with 503 + no-store + 0 Set-Cookie on DB/RPC errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.handler = (call) =>
      call.target === "campaigns"
        ? { data: makeCampaign() }
        : { error: { code: "57014", message: "statement timeout" } }

    const res = await GET(makeReq(SLUG), makeCtx(SLUG))
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(errorSpy).toHaveBeenCalled()

    state.handler = () => ({ error: { code: "08006", message: "db down" } })
    const headErr = await HEAD(makeReq(SLUG, "HEAD"), makeCtx(SLUG))
    expect(headErr.status).toBe(503)
    expect(headErr.headers.get("cache-control")).toBe("no-store")
    expect(await headErr.text()).toBe("")
  })
})
