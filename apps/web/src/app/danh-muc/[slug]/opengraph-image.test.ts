import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Category } from "@/lib/campaigns"
import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  categories: [] as Category[],
  throwOnList: false,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
}))

vi.mock("@/lib/campaigns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/campaigns")>()
  return {
    ...actual,
    listCategories: async () => {
      if (state.throwOnList) throw new Error("DB unavailable")
      return state.categories
    },
  }
})

const { default: CategoryHubOpenGraphImage, alt, contentType, dynamic, size } = await import("./opengraph-image")

const SAMPLE_CATEGORIES: Category[] = [
  {
    id: "cat-1",
    slug: "giao-duc",
    name: "Giáo dục",
    description: "Hỗ trợ học bổng và xây dựng điểm trường vùng cao minh bạch từng đồng.",
    icon: null,
    color: null,
    applies_to: "give",
    sort_order: 1,
  },
]

beforeEach(() => {
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.categories = SAMPLE_CATEGORIES
  state.throwOnList = false
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("CategoryHubOpenGraphImage (/danh-muc/[slug]/opengraph-image, DOS/Give#731)", () => {
  it("declares dynamic 1200x630 PNG route metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(alt).toContain("Danh mục gây quỹ")
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
  })

  it("renders a cacheable 1200x630 PNG via anonymous dbAs() with zero outbound fetches for active slugs", async () => {
    const externalFetchUrls: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        if (!/^data:/i.test(url)) externalFetchUrls.push(url)
        throw new Error(`Blocked fetch in /danh-muc/[slug] OG card test: ${url}`)
      })
    )

    const response = await CategoryHubOpenGraphImage({ params: Promise.resolve({ slug: "giao-duc" }) })
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(state.dbAsTokens).toEqual([undefined])

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })

  it("renders a safe fallback PNG with Cache-Control: no-store without touching DB on malformed slugs, or when slug is unknown / DB fails", async () => {
    const badSlugRes = await CategoryHubOpenGraphImage({ params: Promise.resolve({ slug: "../etc/passwd" }) })
    expect(badSlugRes.status).toBe(200)
    expect(badSlugRes.headers.get("cache-control")).toBe("no-store")
    expect(state.dbAsTokens).toHaveLength(0)

    const unknownSlugRes = await CategoryHubOpenGraphImage({ params: Promise.resolve({ slug: "khong-ton-tai" }) })
    expect(unknownSlugRes.status).toBe(200)
    expect(unknownSlugRes.headers.get("cache-control")).toBe("no-store")

    state.throwOnList = true
    const errorRes = await CategoryHubOpenGraphImage({ params: Promise.resolve({ slug: "giao-duc" }) })
    expect(errorRes.status).toBe(200)
    expect(errorRes.headers.get("cache-control")).toBe("no-store")
  })
})
