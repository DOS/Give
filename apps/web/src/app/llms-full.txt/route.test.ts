import { afterEach, describe, expect, it, vi } from "vitest"

import { buildLlmsFullTxt } from "@/lib/llms-txt"

import { dynamic, GET, HEAD } from "./route"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("GET & HEAD /llms-full.txt (Give v111C, DOS/Give#1504)", () => {
  it("uses force-static and returns 200 text/markdown with CDN cache headers, nosniff, and zero Set-Cookie", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    expect(dynamic).toBe("force-static")

    const getRes = GET()
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get("content-type")).toBe("text/markdown; charset=utf-8")
    expect(getRes.headers.get("cache-control")).toBe(
      "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"
    )
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(getRes.headers.get("set-cookie")).toBeNull()
    expect(await getRes.text()).toBe(buildLlmsFullTxt("https://give.vn"))

    const headRes = HEAD()
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get("content-type")).toBe("text/markdown; charset=utf-8")
    expect(headRes.headers.get("cache-control")).toBe(
      "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"
    )
    expect(headRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(headRes.headers.get("set-cookie")).toBeNull()
    expect(await headRes.text()).toBe("")
  })

  it("canonicalizes beta.give.vn when configured and falls back to https://give.vn on preview/empty origins", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://beta.give.vn")
    expect(await GET().text()).toBe(buildLlmsFullTxt("https://beta.give.vn"))

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give-git-feat-metados.vercel.app")
    expect(await GET().text()).toBe(buildLlmsFullTxt("https://give.vn"))

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    expect(await GET().text()).toBe(buildLlmsFullTxt("https://give.vn"))
  })
})
