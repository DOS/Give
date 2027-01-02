// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  campaign: null as Record<string, unknown> | null,
  totals: null as Record<string, unknown> | null,
  campaignError: null as Error | null,
  totalsError: null as Error | null,
  getCampaignCalls: 0,
  getTotalsCalls: 0,
  dbAsCalls: 0,
  dbServiceCalls: 0,
  getSessionCalls: 0,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: vi.fn(() => {
    state.dbAsCalls += 1
    return { tag: "anon-db" }
  }),
  dbService: vi.fn(() => {
    state.dbServiceCalls += 1
    throw new Error("dbService must NEVER be called by badge.svg")
  }),
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(() => {
    state.getSessionCalls += 1
    throw new Error("getSession must NEVER be called by badge.svg")
  }),
}))

vi.mock("@/lib/campaigns", async () => {
  const actual = await vi.importActual<typeof import("@/lib/campaigns")>("@/lib/campaigns")
  return {
    ...actual,
    getCampaignBySlug: vi.fn(async () => {
      state.getCampaignCalls += 1
      if (state.campaignError) throw state.campaignError
      return state.campaign
    }),
  }
})

vi.mock("@/lib/statement", async () => {
  const actual = await vi.importActual<typeof import("@/lib/statement")>("@/lib/statement")
  return {
    ...actual,
    getMoneyTotals: vi.fn(async () => {
      state.getTotalsCalls += 1
      if (state.totalsError) throw state.totalsError
      return state.totals
    }),
  }
})

const { GET, HEAD } = await import("./route")
const { proxy } = await import("@/proxy")

function makeCampaign(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "xay-truong-ban-may",
    type: "give",
    status: "live",
    asset: "VND",
    title: "Xây trường Bản Mây",
    goal_amount: 100_000_000,
    display_options: {
      progress_bar: true,
      backers_count: true,
      time_remaining: true,
    },
    ...overrides,
  }
}

function makeTotals(overrides: Record<string, unknown> = {}) {
  return {
    campaign_id: "11111111-1111-4111-8111-111111111111",
    asset: "VND",
    paid_amount: 75_000_000,
    other_in_amount: 0,
    pledged_amount: 60_000_000,
    supporters_count: 42,
    backers_count: 42,
    disbursed_amount: 0,
    refunded_amount: 0,
    ...overrides,
  }
}

function makeRequest(path: string, method: "GET" | "HEAD" = "GET") {
  return new NextRequest(`https://give.vn${path}`, { method })
}

beforeEach(() => {
  state.campaign = makeCampaign()
  state.totals = makeTotals()
  state.campaignError = null
  state.totalsError = null
  state.getCampaignCalls = 0
  state.getTotalsCalls = 0
  state.dbAsCalls = 0
  state.dbServiceCalls = 0
  state.getSessionCalls = 0
})

describe("GET/HEAD /embed/[slug]/badge.svg (Give v138E, DOS/Give#1807)", () => {
  it("keeps route isolated from (widget)/loading.tsx and uses strictly anonymous dbAs()", () => {
    const src = readFileSync(resolve(__dirname, "route.ts"), "utf8")
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
    expect(__dirname).not.toContain("(widget)")
    expect(codeOnly).toContain("dbAs()")
    expect(codeOnly).not.toContain("dbService")
    expect(codeOnly).not.toContain("getSession")
    expect(codeOnly).not.toContain("public_statement")
    expect(codeOnly).not.toContain("donor_name")
    expect(src).not.toContain("\u2014")
    expect(src).not.toMatch(/\(\?<[=!]/)
  })

  it("returns crisp CSP-locked SVG with cache headers, 0 Set-Cookie, and progress % for a live public campaign", async () => {
    const res = await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg"), {
      params: Promise.resolve({ slug: "xay-truong-ban-may" }),
    })

    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=60, stale-while-revalidate=300")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(state.dbAsCalls).toBe(1)
    expect(state.dbServiceCalls).toBe(0)
    expect(state.getSessionCalls).toBe(0)
    expect(state.getCampaignCalls).toBe(1)
    expect(state.getTotalsCalls).toBe(1)

    const body = await res.text()
    expect(body).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(body).toContain("Sao kê minh bạch")
    expect(body).toContain("75%")
    expect(body).toContain("Xây trường Bản Mây: 75% - Sao kê minh bạch | Give")
    expect(body).not.toContain("<script")
    expect(body).not.toContain("<foreignObject")
    expect(body).not.toContain("xlink:href")
    expect(body).not.toContain("\u2014")
    expect(body).not.toMatch(/GV[A-Z0-9]{6,}/)

    const parsed = new DOMParser().parseFromString(body, "image/svg+xml")
    expect(parsed.querySelector("parsererror")).toBeNull()
    expect(parsed.documentElement.tagName.toLowerCase()).toBe("svg")
  })

  it("omits % and skips totals query when organizer hides display_options.progress_bar", async () => {
    state.campaign = makeCampaign({
      display_options: {
        progress_bar: false,
        backers_count: false,
        time_remaining: false,
      },
    })

    const res = await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg"), {
      params: Promise.resolve({ slug: "xay-truong-ban-may" }),
    })

    expect(res.status).toBe(200)
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(state.getTotalsCalls).toBe(0)

    const body = await res.text()
    expect(body).toContain("Give.vn")
    expect(body).toContain("Sao kê minh bạch")
    expect(body).not.toContain("%")
    expect(body).not.toContain("75")
  })

  it("uses pledged_amount for back-type campaigns and excludes other_in_amount for give-type campaigns", async () => {
    state.campaign = makeCampaign({ type: "back" })
    const backRes = await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg"), {
      params: Promise.resolve({ slug: "xay-truong-ban-may" }),
    })
    expect(backRes.status).toBe(200)
    expect(await backRes.text()).toContain("60%")

    state.campaign = makeCampaign({ type: "give" })
    state.totals = makeTotals({ paid_amount: 80_000_000, other_in_amount: 30_000_000 })
    const giveRes = await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg"), {
      params: Promise.resolve({ slug: "xay-truong-ban-may" }),
    })
    expect(giveRes.status).toBe(200)
    expect(await giveRes.text()).toContain("50%")
  })

  it("escapes XML/XSS characters and strips control chars in campaign title", async () => {
    state.campaign = makeCampaign({
      title: "Quỹ <script>alert(1)</script> & \"bạn\" 'bè' \u0000\u0007",
    })

    const res = await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg"), {
      params: Promise.resolve({ slug: "xay-truong-ban-may" }),
    })

    expect(res.status).toBe(200)
    const body = await res.text()
    expect(body).not.toContain("<script")
    expect(body).not.toContain("\u0000")
    expect(body).not.toContain("\u0007")
    expect(body).toContain("&amp; &quot;bạn&quot; &apos;bè&apos;")

    const parsed = new DOMParser().parseFromString(body, "image/svg+xml")
    expect(parsed.querySelector("parsererror")).toBeNull()
    expect(parsed.querySelector("script")).toBeNull()
  })

  it("supports style=flat|plastic and lang=vi closed allowlists while ignoring unknown params", async () => {
    const plasticRes = await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg?style=plastic&lang=vi"), {
      params: Promise.resolve({ slug: "xay-truong-ban-may" }),
    })
    expect(plasticRes.status).toBe(200)
    const plasticBody = await plasticRes.text()
    expect(plasticBody).toContain('rx="4"')
    expect(plasticBody).toContain('stop-opacity="0.7"')

    const evilRes = await GET(
      makeRequest("/embed/xay-truong-ban-may/badge.svg?style=evil%22%20onload=%22alert(1)&lang=en"),
      { params: Promise.resolve({ slug: "xay-truong-ban-may" }) }
    )
    expect(evilRes.status).toBe(200)
    const evilBody = await evilRes.text()
    expect(evilBody).toContain('rx="3"')
    expect(evilBody).not.toContain("onload")
    expect(evilBody).not.toContain("evil")
  })

  it("supports HEAD requests with identical headers and empty body", async () => {
    const res = await HEAD(makeRequest("/embed/xay-truong-ban-may/badge.svg", "HEAD"), {
      params: Promise.resolve({ slug: "xay-truong-ban-may" }),
    })
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=60, stale-while-revalidate=300")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.text()).toBe("")
  })

  it.each(["INVALID_SLUG", "UpperCase", "../admin", "*", "a".repeat(81), ""])(
    "returns true HTTP 404 with no DB query for invalid slug %j",
    async (slug) => {
      const res = await GET(makeRequest("/embed/invalid/badge.svg"), {
        params: Promise.resolve({ slug }),
      })
      expect(res.status).toBe(404)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("x-content-type-options")).toBe("nosniff")
      expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'")
      expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
      expect(res.headers.get("set-cookie")).toBeNull()
      expect(state.getCampaignCalls).toBe(0)
    }
  )

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"])(
    "returns true HTTP 404 for non-public campaign status %j",
    async (status) => {
      state.campaign = makeCampaign({ status })
      const res = await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg"), {
        params: Promise.resolve({ slug: "xay-truong-ban-may" }),
      })
      expect(res.status).toBe(404)
      expect(res.headers.get("set-cookie")).toBeNull()
      expect(state.getTotalsCalls).toBe(0)
    }
  )

  it("returns 404 when campaign is missing, non-VND, or totals are unavailable", async () => {
    state.campaign = null
    expect(
      (
        await GET(makeRequest("/embed/missing/badge.svg"), {
          params: Promise.resolve({ slug: "missing" }),
        })
      ).status
    ).toBe(404)

    state.campaign = makeCampaign({ asset: "USD" })
    expect(
      (
        await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg"), {
          params: Promise.resolve({ slug: "xay-truong-ban-may" }),
        })
      ).status
    ).toBe(404)

    state.campaign = makeCampaign()
    state.totals = null
    expect(
      (
        await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg"), {
          params: Promise.resolve({ slug: "xay-truong-ban-may" }),
        })
      ).status
    ).toBe(404)
  })

  it("returns 503 without leaking error details on unexpected DB failure", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    state.campaignError = new Error("SECRET_DB_TIMEOUT")

    const res = await GET(makeRequest("/embed/xay-truong-ban-may/badge.svg"), {
      params: Promise.resolve({ slug: "xay-truong-ban-may" }),
    })
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'")
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(await res.text()).not.toContain("SECRET_DB_TIMEOUT")
    errSpy.mockRestore()
  })

  it("bypasses auth/cookies anonymously in proxy()", async () => {
    const res = await proxy(makeRequest("/embed/xay-truong-ban-may/badge.svg"))
    expect(res.status).toBe(200)
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(res.headers.get("x-middleware-request-x-give-embed")).toBe("1")
  })
})
