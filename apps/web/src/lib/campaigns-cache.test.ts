import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, type Call, type Handler } from "@/test/fake-db"

import type { Category } from "./campaigns"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsArgs: [] as unknown[][],
  dbServiceCalled: false,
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

vi.mock("./supabase", () => ({
  dbAs: (...args: unknown[]) => {
    state.dbAsArgs.push(args)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalled = true
    throw new Error("dbService must never be called from loadCachedPublicCategories")
  },
}))

const { loadCachedPublicCategories, PUBLIC_CATEGORIES_REVALIDATE_SECONDS } = await import("./campaigns")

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
  state.dbServiceCalled = false
  state.throwIncrementalCacheMissing = false
  state.handler = () => ({ data: ACTIVE_CATEGORIES })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("loadCachedPublicCategories (DOS/Give#777)", () => {
  it("registers 300s unstable_cache under give-public-categories-v1 and reads active categories via anonymous dbAs()", async () => {
    expect(PUBLIC_CATEGORIES_REVALIDATE_SECONDS).toBe(300)
    expect(state.cacheConfigs).toContainEqual({
      keyParts: ["give-public-categories-v1"],
      options: { revalidate: 300 },
    })

    const categories = await loadCachedPublicCategories()
    expect(categories).toEqual(ACTIVE_CATEGORIES)
    expect(state.dbAsArgs).toEqual([[]])
    expect(state.dbServiceCalled).toBe(false)
    expect(state.calls).toHaveLength(1)
    expect(state.calls[0]?.target).toBe("categories")
    expect(state.calls[0]?.ops).toEqual([
      ["select", "id, slug, name, description, icon, color, applies_to, sort_order"],
      ["eq", "is_active", true],
      ["order", "sort_order"],
    ])
  })

  it("falls back to a direct anonymous read when unstable_cache reports incrementalCache missing outside Next.js", async () => {
    state.throwIncrementalCacheMissing = true
    const categories = await loadCachedPublicCategories()
    expect(categories).toEqual(ACTIVE_CATEGORIES)
    expect(state.dbAsArgs).toEqual([[]])
    expect(state.dbServiceCalled).toBe(false)
  })

  it("rethrows database errors so transient failures are never cached as an empty category list", async () => {
    state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })
    await expect(loadCachedPublicCategories()).rejects.toMatchObject({
      code: "57014",
      message: "statement timeout",
    })
  })
})
