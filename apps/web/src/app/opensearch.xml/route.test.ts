import { afterEach, describe, expect, it, vi } from "vitest"

import { buildOpenSearchXml } from "@/lib/well-known"

import { dynamic, GET, HEAD } from "./route"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("GET & HEAD /opensearch.xml (Give v119C, DOS/Give#1590)", () => {
  it("uses force-static and returns 200 application/opensearchdescription+xml with cache, security headers, and zero Set-Cookie", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    expect(dynamic).toBe("force-static")

    const getRes = GET()
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get("content-type")).toBe("application/opensearchdescription+xml; charset=utf-8")
    expect(getRes.headers.get("cache-control")).toBe(
      "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"
    )
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(getRes.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(getRes.headers.get("set-cookie")).toBeNull()
    expect(await getRes.text()).toBe(buildOpenSearchXml("https://give.vn"))

    const headRes = HEAD()
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get("content-type")).toBe("application/opensearchdescription+xml; charset=utf-8")
    expect(headRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(headRes.headers.get("set-cookie")).toBeNull()
    expect(await headRes.text()).toBe("")
  })

  it("canonicalizes beta.give.vn and falls back to https://give.vn for preview/empty origins", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://beta.give.vn")
    expect(await GET().text()).toBe(buildOpenSearchXml("https://beta.give.vn"))

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give-git-feat-metados.vercel.app")
    expect(await GET().text()).toBe(buildOpenSearchXml("https://give.vn"))

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    expect(await GET().text()).toBe(buildOpenSearchXml("https://give.vn"))
  })
})
