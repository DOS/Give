import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { buildGuidesJsonFeedJson, JSON_FEED_VERSION, type JsonFeedDocument } from "@/lib/json-feed"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES, publicGuideHref } from "@/lib/public-guides"

import { dynamic, GET, HEAD } from "./route"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("GET & HEAD /huong-dan/feed.json (Give v116D, DOS/Give#1558)", () => {
  it("uses force-static with 0 DB queries and returns 200 application/feed+json with CDN cache headers, nosniff, noindex/follow, and zero Set-Cookie", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    expect(dynamic).toBe("force-static")

    const source = readFileSync(resolve(__dirname, "route.ts"), "utf8")
    expect(source).not.toContain("@/lib/supabase")
    expect(source).not.toContain("dbAs")
    expect(source).not.toContain("dbService")

    const getRes = GET()
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get("content-type")).toBe("application/feed+json; charset=utf-8")
    expect(getRes.headers.get("cache-control")).toBe(
      "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"
    )
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(getRes.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(getRes.headers.get("set-cookie")).toBeNull()

    const raw = await getRes.text()
    expect(raw).toBe(buildGuidesJsonFeedJson("https://give.vn"))
    expect(detectTextPiiKinds(raw)).toEqual([])
    expect(raw).not.toContain("\u2014")

    const doc = JSON.parse(raw) as JsonFeedDocument
    expect(doc.version).toBe(JSON_FEED_VERSION)
    expect(doc.items).toHaveLength(PUBLIC_GUIDES.length)
    expect(PUBLIC_GUIDES).toHaveLength(10)
    for (const guide of PUBLIC_GUIDES) {
      expect(doc.items.some((item) => item.url === `https://give.vn${publicGuideHref(guide.id)}`)).toBe(true)
    }

    const headRes = HEAD()
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get("content-type")).toBe("application/feed+json; charset=utf-8")
    expect(headRes.headers.get("cache-control")).toBe(
      "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"
    )
    expect(headRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(headRes.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(headRes.headers.get("set-cookie")).toBeNull()
    expect(await headRes.text()).toBe("")
  })

  it("canonicalizes beta.give.vn when configured and falls back to https://give.vn on preview/empty origins", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://beta.give.vn")
    expect(await GET().text()).toBe(buildGuidesJsonFeedJson("https://beta.give.vn"))

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give-git-feat-metados.vercel.app")
    expect(await GET().text()).toBe(buildGuidesJsonFeedJson("https://give.vn"))

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    expect(await GET().text()).toBe(buildGuidesJsonFeedJson("https://give.vn"))
  })
})
