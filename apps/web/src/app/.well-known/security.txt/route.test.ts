import { afterEach, describe, expect, it, vi } from "vitest"

import { GIVE_CONTACT_EMAIL } from "@/lib/contact"
import { buildSecurityTxt } from "@/lib/well-known"

import { GET, HEAD, revalidate } from "./route"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("GET & HEAD /.well-known/security.txt (Give v119C, DOS/Give#1590)", () => {
  it("revalidates daily and returns 200 text/plain with cache, security headers, and zero Set-Cookie", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    expect(revalidate).toBe(86400)

    const getRes = GET()
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get("content-type")).toBe("text/plain; charset=utf-8")
    expect(getRes.headers.get("cache-control")).toBe(
      "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"
    )
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(getRes.headers.get("x-robots-tag")).toBe("noindex, follow")
    expect(getRes.headers.get("set-cookie")).toBeNull()

    const body = await getRes.text()
    expect(body).toContain(`Contact: mailto:${GIVE_CONTACT_EMAIL}`)
    expect(body).toContain("Canonical: https://give.vn/.well-known/security.txt")
    expect(body).toBe(buildSecurityTxt("https://give.vn"))

    const headRes = HEAD()
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get("content-type")).toBe("text/plain; charset=utf-8")
    expect(headRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(headRes.headers.get("set-cookie")).toBeNull()
    expect(await headRes.text()).toBe("")
  })

  it("canonicalizes beta.give.vn and falls back to https://give.vn for preview/empty origins", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://beta.give.vn")
    expect(await GET().text()).toContain("Canonical: https://beta.give.vn/.well-known/security.txt")

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give-git-feat-metados.vercel.app")
    expect(await GET().text()).toContain("Canonical: https://give.vn/.well-known/security.txt")

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    expect(await GET().text()).toContain("Canonical: https://give.vn/.well-known/security.txt")
  })
})
