import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const LIVE_ID = "22222222-2222-4222-8222-222222222222"
const PAST_ID = "33333333-3333-4333-8333-333333333333"
const PRELAUNCH_ID = "44444444-4444-4444-8444-444444444444"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbAsThrow: null as Error | null,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    if (state.dbAsThrow) throw state.dbAsThrow
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
}))

const { default: OrganizerOpenGraphImage, contentType, dynamic, size } = await import("./opengraph-image")

function defaultHandler(call: Call) {
  if (call.target === "rpc:public_organizer_profile") {
    return {
      data: [
        {
          handle: "quy-ban-may",
          display_name: "Quỹ Bản Mây",
          avatar_url: "https://evil.internal.example/ssrf-avatar.png",
          kind: "organization",
          verification_status: "verified",
          bio: "Xây trường và bếp ăn dinh dưỡng cho trẻ em vùng cao.",
          created_at: "2026-10-01T00:00:00Z",
          // Private fields must never leak even if ever present in a row.
          legal_name: "Công ty TNHH Pháp Lý Bí Mật",
          phone: "0909999888",
          email: "private@example.vn",
          user_id: "11111111-1111-4111-8111-111111111111",
        },
      ],
    }
  }
  if (call.target === "rpc:list_organizer_public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          slug: "xay-truong-ban-may",
          type: "give",
          title: "Xây trường Bản Mây",
          summary: null,
          goal_amount: 100_000_000,
          ends_at: "2099-12-31T00:00:00Z",
          status: "live",
          display_options: { progress_bar: true, backers_count: true, time_remaining: true },
          cover_storage_path: null,
          cover_alt: null,
          created_at: "2026-11-01T00:00:00Z",
        },
        {
          id: PAST_ID,
          slug: "tu-sach-vung-cao",
          type: "back",
          title: "Tủ sách vùng cao",
          summary: null,
          goal_amount: 50_000_000,
          ends_at: "2026-01-01T00:00:00Z",
          status: "closed",
          display_options: { progress_bar: true, backers_count: true, time_remaining: true },
          cover_storage_path: null,
          cover_alt: null,
          created_at: "2026-10-05T00:00:00Z",
        },
      ],
    }
  }
  if (call.target === "public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          type: "give",
          asset: "VND",
          goal_amount: 100_000_000,
          pledged_amount: 0,
          paid_amount: 75_000_000,
          disbursable_amount: 75_000_000,
          disbursed_amount: 50_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 24,
          other_in_amount: 5_000_000,
          refund_owed_amount: 0,
          backers_count: 0,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
        {
          id: PAST_ID,
          type: "back",
          asset: "VND",
          goal_amount: 50_000_000,
          pledged_amount: 55_000_000,
          paid_amount: 55_000_000,
          disbursable_amount: 55_000_000,
          disbursed_amount: 55_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 0,
          other_in_amount: 0,
          refund_owed_amount: 0,
          backers_count: 25,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
      ],
    }
  }
  return undefined
}

beforeEach(() => {
  state.anonCalls.length = 0
  state.dbAsTokens.length = 0
  state.dbAsThrow = null
  state.anonHandler = defaultHandler
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("OrganizerOpenGraphImage (/u/[handle]/opengraph-image, DOS/Give#396)", () => {
  it("declares dynamic 1200x630 PNG route metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a valid PNG via anonymous dbAs() only, with public cache headers and ZERO SSRF (never fetches avatar_url)", async () => {
    const externalFetchUrls: string[] = []
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (/^https?:\/\//i.test(url)) externalFetchUrls.push(url)
      throw new Error(`Blocked fetch in OG card test: ${url}`)
    })
    vi.stubGlobal("fetch", fetchSpy)

    const response = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    // Strictly anonymous dbAs() with no token.
    expect(state.dbAsTokens).toEqual([undefined])

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })

  it("renders a cacheable PNG without querying public_campaigns when organizer has zero public-status campaigns", async () => {
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: [
            {
              id: PRELAUNCH_ID,
              slug: "sap-ra-mat",
              type: "give",
              title: "Chiến dịch sắp ra mắt",
              summary: null,
              goal_amount: 30_000_000,
              starts_at: "2099-12-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              status: "approved",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
        }
      }
      return defaultHandler(call)
    }

    const response = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(state.anonCalls.some((c) => c.target === "public_campaigns")).toBe(false)
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])
  })

  it("strictly returns 404 with no-store for hidden or nonexistent organizer handles", async () => {
    state.anonHandler = () => ({ data: [] })

    const response = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle: "khong-ton-tai" }) })
    expect(response.status).toBe(404)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
  })

  it.each(["ab", "bad--slug", "admin", "me", "campaigns", "Quy-Ban-May", " quy-ban-may ", "../admin"])(
    "returns 404 with no-store without querying the database for invalid/reserved/non-canonical handle %s",
    async (handle) => {
      const response = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle }) })
      expect(response.status).toBe(404)
      expect(response.headers.get("cache-control")).toBe("no-store")
      expect(state.anonCalls).toHaveLength(0)
    }
  )

  it("returns 503 with no-store when public_organizer_profile fails transiently", async () => {
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer_profile") {
        return { error: { code: "XX000", message: "db down" } }
      }
      return defaultHandler(call)
    }

    const response = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("returns 503 with no-store when dbAs() throws synchronously (e.g. missing env config)", async () => {
    state.dbAsThrow = new Error("NEXT_PUBLIC_SUPABASE_URL is not set")

    const response = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
  })

  it("renders emojis, non-Latin scripts, and long unbroken strings cleanly with ZERO outbound fetch() calls", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (/^https?:\/\//i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in OG card test: ${url}`)
      })
    )

    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer_profile") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "🇻🇳 Quỹ Bản Mây ❤️🌱🩷",
              avatar_url: "https://evil.internal.example/ssrf-avatar.png",
              kind: "organization",
              verification_status: "verified",
              bio: `Chung tay vì trẻ em 🙏 日本語 ${"W".repeat(80)}`,
              created_at: "2026-10-01T00:00:00Z",
            },
          ],
        }
      }
      return defaultHandler(call)
    }

    const response = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })

  it("returns Cache-Control: no-store when campaign list or public_campaigns totals read fails or is incomplete (never caches 0 ₫)", async () => {
    // 1. Campaign list RPC error
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return { error: { code: "XX000", message: "transient error" } }
      }
      return defaultHandler(call)
    }
    const failedCampaigns = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(failedCampaigns.status).toBe(200)
    expect(failedCampaigns.headers.get("cache-control")).toBe("no-store")

    // 2. public_campaigns error
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return { error: { code: "XX000", message: "transient totals failure" } }
      }
      return defaultHandler(call)
    }
    const failedTotals = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(failedTotals.status).toBe(200)
    expect(failedTotals.headers.get("cache-control")).toBe("no-store")

    // 3. public_campaigns returns incomplete rows (omits one public campaign)
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        const full = defaultHandler(call) as { data: unknown[] }
        return { data: [full.data[0]] }
      }
      return defaultHandler(call)
    }
    const incompleteTotals = await OrganizerOpenGraphImage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(incompleteTotals.status).toBe(200)
    expect(incompleteTotals.headers.get("cache-control")).toBe("no-store")
  })
})
