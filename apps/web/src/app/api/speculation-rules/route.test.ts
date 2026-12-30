import { AsyncLocalStorage } from "node:async_hooks"
import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { buildPublicSpeculationRules } from "@/lib/speculation-rules"
import { config, EMBED_HEADER, proxy } from "@/proxy"

import { dynamic, GET } from "./route"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("GET /api/speculation-rules (DOS/Give#1045)", () => {
  it("returns HTTP 200 with strict speculationrules MIME, CDN cache headers, noindex, zero Set-Cookie, and valid rules JSON", async () => {
    expect(dynamic).toBe("force-static")

    const res = GET()
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("application/speculationrules+json; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600, stale-while-revalidate=86400")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("set-cookie")).toBeNull()

    const bodyText = await res.text()
    const parsed = JSON.parse(bodyText)
    expect(parsed).toStrictEqual(buildPublicSpeculationRules())
    expect(Object.keys(parsed)).toEqual(["prefetch"])
    expect(parsed).not.toHaveProperty("prerender")
    expect(parsed.prefetch[0]?.where?.and?.[0]?.href_matches).toEqual(
      expect.arrayContaining(["/huong-dan", "/huong-dan/*"])
    )
  })

  it("bypasses OIDC session refresh and Set-Cookie in proxy.ts without exempting sibling or spoofed paths", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubEnv("OIDC_ISSUER", "https://issuer.example/auth/v1")
    vi.stubEnv("OIDC_CLIENT_ID", "give")
    vi.stubEnv("OIDC_CLIENT_SECRET", "secret")

    for (const path of ["/api/speculation-rules", "/api/speculation-rules/"]) {
      const response = await proxy(
        new NextRequest(`https://give.example${path}`, {
          headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
        })
      )
      expect(fetchMock).not.toHaveBeenCalled()
      expect(response.cookies.getAll()).toEqual([])
      expect(response.headers.get("set-cookie")).toBeNull()
      expect(response.headers.get("x-middleware-request-x-give-embed")).toBe("0")
    }

    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/api/speculation-rules" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/api/speculation-rules/" })).toBe(false)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/api/speculation-rules?v=1" })).toBe(false)

    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/api/speculation-rules-other" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/api/speculation-rules/extra" })).toBe(true)
    expect(unstable_doesMiddlewareMatch({ config, url: "https://give.example/API/speculation-rules" })).toBe(true)
  })
})
