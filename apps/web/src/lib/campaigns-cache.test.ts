import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, type Call, type Handler } from "@/test/fake-db"

import type { Category, Db } from "./campaigns"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsArgs: [] as unknown[][],
  createClientCalls: [] as { url: string; key: string; options: unknown }[],
  throwIncrementalCacheMissing: false,
  cacheConfigs: [] as { keyParts?: string[]; options?: { revalidate?: number | false; tags?: string[] } }[],
}))

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: unknown[]) => Promise<unknown>>(
    fn: T,
    keyParts?: string[],
    options?: { revalidate?: number | false; tags?: string[] }
  ) => {
    state.cacheConfigs.push({ keyParts, options })
    return (...args: Parameters<T>) => {
      if (state.throwIncrementalCacheMissing) {
        return Promise.reject(new Error("Invariant: incrementalCache missing in unstable_cache"))
      }
      return fn(...args)
    }
  },
}))

vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, key: string, options: unknown) => {
    state.createClientCalls.push({ url, key, options })
    return fakeDb((call) => state.handler(call), state.calls)
  },
}))

const { loadCachedPublicCategories, PUBLIC_CATEGORIES_REVALIDATE_SECONDS } = await import("./campaigns")

function anonymousDb(...args: unknown[]): Db {
  state.dbAsArgs.push(args)
  return fakeDb((call) => state.handler(call), state.calls) as unknown as Db
}

const ACTIVE_CATEGORIES: Category[] = [
  {
    id: "cat-1",
    slug: "giao-duc",
    name: "Giáo dục",
    description: "Hỗ trợ học bổng vùng cao.",
    icon: null,
    color: null,
    applies_to: "both",
    sort_order: 1,
  },
  {
    id: "cat-2",
    slug: "y-te",
    name: "Y tế",
    description: null,
    icon: null,
    color: null,
    applies_to: "give",
    sort_order: 2,
  },
]

beforeEach(() => {
  state.calls.length = 0
  state.dbAsArgs.length = 0
  state.createClientCalls.length = 0
  state.throwIncrementalCacheMissing = false
  state.handler = () => ({ data: ACTIVE_CATEGORIES })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("loadCachedPublicCategories (DOS/Give#777)", () => {
  it("lazily registers 300s unstable_cache under give-public-categories-v1 and reads active categories anonymously", async () => {
    expect(PUBLIC_CATEGORIES_REVALIDATE_SECONDS).toBe(300)

    const categories = await loadCachedPublicCategories(() => anonymousDb())
    expect(state.cacheConfigs).toContainEqual({
      keyParts: ["give-public-categories-v1"],
      options: { revalidate: 300 },
    })
    expect(categories).toEqual(ACTIVE_CATEGORIES)
    expect(state.dbAsArgs).toEqual([[]])
    expect(state.calls).toHaveLength(1)
    expect(state.calls[0]?.target).toBe("categories")
    expect(state.calls[0]?.ops).toEqual([
      ["select", "id, slug, name, description, icon, color, applies_to, sort_order"],
      ["eq", "is_active", true],
      ["order", "sort_order"],
    ])
  })

  it("creates an anonymous give-schema client using public env vars when called with zero arguments", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co")
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key")

    const categories = await loadCachedPublicCategories()
    expect(categories).toEqual(ACTIVE_CATEGORIES)
    expect(state.createClientCalls).toEqual([
      {
        url: "https://example.supabase.co",
        key: "anon-test-key",
        options: {
          db: { schema: "give" },
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        },
      },
    ])
  })

  it("falls back to a direct anonymous read when unstable_cache reports incrementalCache missing outside Next.js", async () => {
    state.throwIncrementalCacheMissing = true
    const categories = await loadCachedPublicCategories(() => anonymousDb())
    expect(categories).toEqual(ACTIVE_CATEGORIES)
    expect(state.dbAsArgs).toEqual([[]])
  })

  it("rethrows database errors so transient failures are never cached as an empty category list", async () => {
    state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })
    await expect(loadCachedPublicCategories(() => anonymousDb())).rejects.toMatchObject({
      code: "57014",
      message: "statement timeout",
    })
  })
})
