import { AsyncLocalStorage } from "node:async_hooks"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { config, EMBED_HEADER, proxy } from "./proxy"

const ISSUER = "https://issuer.example/auth/v1"

/** A request carrying only a refresh token, so the proxy must refresh. */
function pageRequest(cookie = "__Host-give_rt=rt-1") {
  return new NextRequest("https://give.example/chien-dich", { headers: { cookie } })
}

describe("proxy session refresh", () => {
  const fetchMock = vi.fn<typeof fetch>()
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

  beforeEach(() => {
    vi.stubEnv("OIDC_ISSUER", ISSUER)
    vi.stubEnv("OIDC_CLIENT_ID", "give")
    vi.stubEnv("OIDC_CLIENT_SECRET", "client-secret")
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    fetchMock.mockReset()
    warn.mockClear()
  })

  function loggedText(): string {
    return JSON.stringify(warn.mock.calls)
  }

  function expectCookiesKept(response: Awaited<ReturnType<typeof proxy>>) {
    expect(response.cookies.getAll()).toEqual([])
  }

  function expectCookiesCleared(response: Awaited<ReturnType<typeof proxy>>) {
    expect(response.cookies.get("__Host-give_at")?.value).toBe("")
    expect(response.cookies.get("__Host-give_at")?.maxAge).toBe(0)
    expect(response.cookies.get("__Host-give_rt")?.value).toBe("")
    expect(response.cookies.get("__Host-give_rt")?.maxAge).toBe(0)
  }

  it("does nothing without a refresh token", async () => {
    const response = await proxy(pageRequest(""))

    expect(fetchMock).not.toHaveBeenCalled()
    expectCookiesKept(response)
  })

  it("rotates both tokens with a bounded call that never follows redirects", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ access_token: "at-2", refresh_token: "rt-2", expires_in: 3600, token_type: "bearer" })
    )

    const response = await proxy(pageRequest())

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${ISSUER}/oauth/token`)
    expect(init?.redirect).toBe("error")
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(response.cookies.get("__Host-give_at")?.value).toBe("at-2")
    expect(response.cookies.get("__Host-give_rt")?.value).toBe("rt-2")
  })

  it("ends the session when the issuer answers invalid_grant", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "invalid_grant", error_description: "expired" }, { status: 400 })
    )

    const response = await proxy(pageRequest())

    expectCookiesCleared(response)
    expect(warn).not.toHaveBeenCalled()
  })

  it("ends the session on Supabase's own dead-token code", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { code: 400, error_code: "refresh_token_not_found" },
        { status: 400, headers: { "x-sb-error-code": "refresh_token_not_found" } }
      )
    )

    expectCookiesCleared(await proxy(pageRequest()))
  })

  it("keeps the cookies and logs without tokens when the client is rejected", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "invalid_client" }, { status: 401 }))

    const response = await proxy(pageRequest())

    expectCookiesKept(response)
    expect(warn).toHaveBeenCalledWith("auth.refresh.failed", {
      status: 401,
      code: "invalid_client",
      error: "TokenRequestError",
    })
    expect(loggedText()).not.toContain("rt-1")
    expect(loggedText()).not.toContain("client-secret")
  })

  it.each([
    ["a wrong client secret", 400, { "x-sb-error-code": "invalid_credentials" }, { code: 400 }, "invalid_credentials"],
    ["a client the session was not issued to", 400, {}, { error: "invalid_client" }, "invalid_client"],
    [
      "a refresh token this server did not issue",
      400,
      { "x-sb-error-code": "validation_failed" },
      {},
      "validation_failed",
    ],
  ])("keeps the cookies for %s, as Supabase answers it", async (_case, status, headers, body, code) => {
    fetchMock.mockResolvedValueOnce(Response.json(body, { status, headers }))

    expectCookiesKept(await proxy(pageRequest()))
    expect(warn).toHaveBeenCalledWith("auth.refresh.failed", { status, code, error: "TokenRequestError" })
  })

  it("keeps the cookies and names the missing variable when config is incomplete", async () => {
    vi.stubEnv("OIDC_CLIENT_SECRET", "")

    expectCookiesKept(await proxy(pageRequest()))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith("auth.refresh.failed", {
      status: undefined,
      code: undefined,
      variable: "OIDC_CLIENT_SECRET",
      error: "OidcConfigError",
    })
  })

  it("keeps the cookies on a 400 that names no error code", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "rt-1 is not valid" }, { status: 400 }))

    const response = await proxy(pageRequest())

    expectCookiesKept(response)
    expect(warn).toHaveBeenCalledWith("auth.refresh.failed", {
      status: 400,
      code: undefined,
      error: "TokenRequestError",
    })
    expect(loggedText()).not.toContain("rt-1")
  })

  it("keeps the cookies when the issuer fails", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))

    expectCookiesKept(await proxy(pageRequest()))
    expect(warn).toHaveBeenCalledWith("auth.refresh.failed", {
      status: 502,
      code: undefined,
      error: "TokenRequestError",
    })
  })

  it("gives up after 5 s and keeps the cookies when the issuer stalls", async () => {
    const deadline = new AbortController()
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(deadline.signal)
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)))
    )

    const pending = proxy(pageRequest())
    deadline.abort(new DOMException("The operation timed out.", "TimeoutError"))
    const response = await pending

    expect(timeout).toHaveBeenCalledWith(5000)
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(deadline.signal)
    expectCookiesKept(response)
    expect(warn).toHaveBeenCalledWith("auth.refresh.failed", {
      status: undefined,
      code: undefined,
      error: "TimeoutError",
    })
    timeout.mockRestore()
  })

  it("keeps the cookies on a network error without logging its message", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed for rt-1"))

    expectCookiesKept(await proxy(pageRequest()))
    expect(warn).toHaveBeenCalledWith("auth.refresh.failed", {
      status: undefined,
      code: undefined,
      error: "TypeError",
    })
    expect(loggedText()).not.toContain("rt-1")
  })

  it("marks lowercase /embed* with x-give-embed without refreshing cookies, neutralizes spoofed headers elsewhere across all return paths, and blocks mixed-case /Embed* with 404 DENY (DOS/Give#335)", async () => {
    function expectEmbedHeaderNeutralized(response: Awaited<ReturnType<typeof proxy>>) {
      expect(response.headers.get("x-middleware-request-x-give-embed")).toBe("0")
      expect(
        (response.headers.get("x-middleware-override-headers") ?? "").split(",").map((h) => h.trim().toLowerCase())
      ).toContain(EMBED_HEADER)
    }

    for (const path of ["/embed", "/embed/test-slug"]) {
      const response = await proxy(
        new NextRequest(`https://give.example${path}`, { headers: { cookie: "__Host-give_rt=rt-1" } })
      )
      expect(fetchMock).not.toHaveBeenCalled()
      expectCookiesKept(response)
      expect(response.status).toBe(200)
      expect(response.headers.get("x-middleware-request-x-give-embed")).toBe("1")
    }

    // Minimal-header spoofed x-give-embed (no host/cookie headers) still emits non-empty
    // x-middleware-override-headers containing x-give-embed="0" so Next.js resolves the override.
    const minimalSpoofed = await proxy(
      new NextRequest("https://give.example/chien-dich", {
        headers: { [EMBED_HEADER]: "1" },
      })
    )
    expect(fetchMock).not.toHaveBeenCalled()
    expectEmbedHeaderNeutralized(minimalSpoofed)

    // Spoofed x-give-embed with other headers and no token refresh is neutralized to "0".
    const spoofedNoRefresh = await proxy(
      new NextRequest("https://give.example/chien-dich", {
        headers: { [EMBED_HEADER]: "1", host: "give.example" },
      })
    )
    expect(fetchMock).not.toHaveBeenCalled()
    expectEmbedHeaderNeutralized(spoofedNoRefresh)

    // Spoofed x-give-embed with token refresh is ALSO neutralized while refreshing cookies.
    fetchMock.mockResolvedValueOnce(
      Response.json({ access_token: "at-2", refresh_token: "rt-2", expires_in: 3600, token_type: "bearer" })
    )
    const spoofedWithRefresh = await proxy(
      new NextRequest("https://give.example/chien-dich", {
        headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
      })
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(spoofedWithRefresh.cookies.get("__Host-give_at")?.value).toBe("at-2")
    expectEmbedHeaderNeutralized(spoofedWithRefresh)

    // Spoofed x-give-embed on transient refresh failure keeps cookies AND neutralizes the header.
    fetchMock.mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
    const spoofedTransientError = await proxy(
      new NextRequest("https://give.example/chien-dich", {
        headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
      })
    )
    expectCookiesKept(spoofedTransientError)
    expectEmbedHeaderNeutralized(spoofedTransientError)

    // Spoofed x-give-embed on dead-token clear-session clears cookies AND neutralizes the header.
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "invalid_grant", error_description: "expired" }, { status: 400 })
    )
    const spoofedCleared = await proxy(
      new NextRequest("https://give.example/chien-dich", {
        headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
      })
    )
    expectCookiesCleared(spoofedCleared)
    expectEmbedHeaderNeutralized(spoofedCleared)

    // Mixed-case /Embed* returns 404 with DENY & frame-ancestors 'none' without refreshing cookies.
    fetchMock.mockClear()
    for (const mixedCasePath of ["/EMBED", "/Embed/test-slug"]) {
      const response = await proxy(
        new NextRequest(`https://give.example${mixedCasePath}`, { headers: { cookie: "__Host-give_rt=rt-1" } })
      )
      expect(fetchMock).not.toHaveBeenCalled()
      expectCookiesKept(response)
      expect(response.status).toBe(404)
      expect(response.headers.get("x-frame-options")).toBe("DENY")
      expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'none'")
      expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow")
      expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    }
  })

  it("skips session refresh and Set-Cookie on exact public opengraph-image and open export routes while still neutralizing spoofed x-give-embed and refreshing protected/spoofed paths (DOS/Give#396, DOS/Give#519, DOS/Give#537)", async () => {
    for (const publicPath of [
      "/opengraph-image",
      "/opengraph-image/",
      "/minh-bach/opengraph-image",
      "/minh-bach/opengraph-image/",
      "/minh-bach/export",
      "/minh-bach/ledger.json",
      "/doanh-nghiep/opengraph-image",
      "/doanh-nghiep/opengraph-image/",
      "/don-vi-to-chuc/opengraph-image",
      "/don-vi-to-chuc/opengraph-image/",
      "/trai-nghiem/opengraph-image",
      "/trai-nghiem/opengraph-image/",
      "/trai-nghiem/nuoc-sach-ban-may/opengraph-image",
      "/trai-nghiem/nuoc-sach-ban-may/opengraph-image/",
      "/kiem-tra-sao-ke/opengraph-image",
      "/kiem-tra-sao-ke/opengraph-image/",
      "/nghi-dinh-93/opengraph-image",
      "/nghi-dinh-93/opengraph-image/",
      "/gioi-thieu/opengraph-image",
      "/gioi-thieu/opengraph-image/",
      "/kiem-tra/opengraph-image",
      "/kiem-tra/opengraph-image/",
      "/du-toan/opengraph-image",
      "/du-toan/opengraph-image/",
      "/de-xuat-csr/opengraph-image",
      "/de-xuat-csr/opengraph-image/",
      "/tro-ly/opengraph-image",
      "/tro-ly/opengraph-image/",
      "/tao-poster-qr/opengraph-image",
      "/tao-poster-qr/opengraph-image/",
      "/tao-chien-dich/opengraph-image",
      "/tao-chien-dich/opengraph-image/",
      "/chien-dich/opengraph-image",
      "/chien-dich/opengraph-image/",
      "/danh-muc/opengraph-image",
      "/danh-muc/opengraph-image/",
      "/danh-muc/y-te/opengraph-image",
      "/danh-muc/y-te/opengraph-image/",
      "/to-chuc/opengraph-image",
      "/to-chuc/opengraph-image/",
      "/huong-dan/opengraph-image",
      "/huong-dan/opengraph-image/",
      "/huong-dan/goi-von-cong-dong/opengraph-image",
      "/huong-dan/goi-von-cong-dong/opengraph-image/",
      "/huong-dan/nguoi-ung-ho-goi-von/opengraph-image",
      "/huong-dan/nguoi-ung-ho-goi-von/opengraph-image/",
      "/huong-dan/kiem-tra-tu-thien/opengraph-image",
      "/huong-dan/kiem-tra-tu-thien/opengraph-image/",
      "/huong-dan/gay-quy-nghi-dinh-93/opengraph-image",
      "/huong-dan/gay-quy-nghi-dinh-93/opengraph-image/",
      "/huong-dan/sao-ke-cong-khai/opengraph-image",
      "/huong-dan/sao-ke-cong-khai/opengraph-image/",
      "/huong-dan/tai-tro-doi-ung-csr/opengraph-image",
      "/huong-dan/tai-tro-doi-ung-csr/opengraph-image/",
      "/huong-dan/ung-ho-an-toan/opengraph-image",
      "/huong-dan/ung-ho-an-toan/opengraph-image/",
      "/huong-dan/tao-chien-dich-minh-bach/opengraph-image",
      "/huong-dan/tao-chien-dich-minh-bach/opengraph-image/",
      "/huong-dan/lap-du-toan-giai-ngan/opengraph-image",
      "/huong-dan/lap-du-toan-giai-ngan/opengraph-image/",
      "/huong-dan/tao-poster-vietqr/opengraph-image",
      "/huong-dan/tao-poster-vietqr/opengraph-image/",
      "/u/quy-ban-may/opengraph-image",
      "/u/quy-ban-may/report/opengraph-image",
      "/u/quy-ban-may/report/opengraph-image/",
      "/u/quy-ban-may/ledger.csv",
      "/u/quy-ban-may/dossier.json",
      "/chien-dich/xay-truong-ban-may/opengraph-image",
      "/chien-dich/xay-truong-ban-may/sao-ke/opengraph-image",
      "/chien-dich/xay-truong-ban-may/sao-ke/opengraph-image/",
      "/chien-dich/xay-truong-ban-may/doi-ung/opengraph-image",
      "/chien-dich/xay-truong-ban-may/doi-ung/opengraph-image/",
      "/chien-dich/xay-truong-ban-may/bao-cao/opengraph-image",
      "/chien-dich/xay-truong-ban-may/bao-cao/opengraph-image/",
      "/chien-dich/xay-truong-ban-may/cap-nhat/opengraph-image",
      "/chien-dich/xay-truong-ban-may/cap-nhat/opengraph-image/",
      "/chien-dich/xay-truong-ban-may/sao-ke/export",
      "/chien-dich/xay-truong-ban-may/sao-ke/ledger.json",
      "/chien-dich/xay-truong-ban-may/bao-cao/export",
      "/chien-dich/xay-truong-ban-may/bao-cao/export/",
      "/llms.txt",
      "/llms.txt/",
      "/llms-full.txt",
      "/llms-full.txt/",
      "/chien-dich/feed.xml",
      "/chien-dich/feed.xml/",
      "/huong-dan/feed.xml",
      "/huong-dan/feed.xml/",
      "/chien-dich/feed.json",
      "/chien-dich/feed.json/",
      "/huong-dan/feed.json",
      "/huong-dan/feed.json/",
      "/danh-muc/giao-duc/feed.xml",
      "/danh-muc/giao-duc/feed.xml/",
      "/danh-muc/giao-duc/feed.json",
      "/danh-muc/giao-duc/feed.json/",
      "/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml",
      "/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml/",
      "/chien-dich/xay-truong-ban-may/cap-nhat/feed.json",
      "/chien-dich/xay-truong-ban-may/cap-nhat/feed.json/",
      "/manifest.webmanifest",
      "/manifest.webmanifest/",
      "/icon",
      "/icon/",
      "/icon-512",
      "/icon-512/",
      "/icon-512-maskable",
      "/icon-512-maskable/",
      "/apple-icon",
      "/apple-icon/",
      "/.well-known/security.txt",
      "/.well-known/security.txt/",
      "/opensearch.xml",
      "/opensearch.xml/",
    ]) {
      const response = await proxy(
        new NextRequest(`https://give.example${publicPath}`, {
          headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
        })
      )
      expect(fetchMock).not.toHaveBeenCalled()
      expectCookiesKept(response)
      expect(response.headers.get("set-cookie")).toBeNull()
      expect(response.headers.get("x-middleware-request-x-give-embed")).toBe("0")
    }

    for (const protectedPath of [
      "/",
      "/minh-bach",
      "/doanh-nghiep",
      "/don-vi-to-chuc",
      "/trai-nghiem",
      "/kiem-tra-sao-ke",
      "/nghi-dinh-93",
      "/gioi-thieu",
      "/kiem-tra",
      "/du-toan",
      "/de-xuat-csr",
      "/tro-ly",
      "/tao-poster-qr",
      "/u/quy-ban-may",
      "/chien-dich/xay-truong-ban-may",
      "/chien-dich/xay-truong-ban-may/sao-ke",
      "/quan-ly/opengraph-image",
      "/me/opengraph-image",
      "/admin/opengraph-image",
      "/api/opengraph-image",
      "/minh-bach/opengraph-image/extra",
      "/minh-bach/opengraph-image-other",
      "/minh-bach/OPENGRAPH-IMAGE",
      "/Minh-Bach/opengraph-image",
      "/doanh-nghiep/opengraph-image/extra",
      "/doanh-nghiep/opengraph-image-other",
      "/doanh-nghiep/OPENGRAPH-IMAGE",
      "/Doanh-Nghiep/opengraph-image",
      "/don-vi-to-chuc/opengraph-image/extra",
      "/don-vi-to-chuc/opengraph-image-other",
      "/don-vi-to-chuc/OPENGRAPH-IMAGE",
      "/Don-Vi-To-Chuc/opengraph-image",
      "/trai-nghiem/opengraph-image/extra",
      "/kiem-tra-sao-ke/opengraph-image/extra",
      "/kiem-tra-sao-ke/opengraph-image-other",
      "/kiem-tra-sao-ke/OPENGRAPH-IMAGE",
      "/Kiem-Tra-Sao-Ke/opengraph-image",
      "/nghi-dinh-93/opengraph-image/extra",
      "/nghi-dinh-93/opengraph-image-other",
      "/Nghi-Dinh-93/opengraph-image",
      "/gioi-thieu/opengraph-image/extra",
      "/gioi-thieu/opengraph-image-other",
      "/gioi-thieu/OPENGRAPH-IMAGE",
      "/Gioi-Thieu/opengraph-image",
      "/kiem-tra/opengraph-image/extra",
      "/kiem-tra/opengraph-image-other",
      "/kiem-tra/OPENGRAPH-IMAGE",
      "/Kiem-Tra/opengraph-image",
      "/du-toan/opengraph-image/extra",
      "/du-toan/opengraph-image-other",
      "/du-toan/OPENGRAPH-IMAGE",
      "/Du-Toan/opengraph-image",
      "/de-xuat-csr/opengraph-image/extra",
      "/de-xuat-csr/opengraph-image-other",
      "/De-Xuat-Csr/opengraph-image",
      "/tro-ly/opengraph-image/extra",
      "/tro-ly/opengraph-image-other",
      "/tro-ly/OPENGRAPH-IMAGE",
      "/Tro-Ly/opengraph-image",
      "/tao-poster-qr/opengraph-image/extra",
      "/tao-poster-qr/opengraph-image-other",
      "/tao-poster-qr/OPENGRAPH-IMAGE",
      "/Tao-Poster-Qr/opengraph-image",
      "/tao-chien-dich",
      "/tao-chien-dich/opengraph-image/extra",
      "/tao-chien-dich/opengraph-image-other",
      "/Tao-Chien-Dich/opengraph-image",
      "/u/quy-ban-may/report",
      "/u/quy-ban-may/report/opengraph-image/extra",
      "/u/Quy-Ban-May/report/opengraph-image",
      "/chien-dich/xay-truong-ban-may/cap-nhat",
      "/chien-dich/xay-truong-ban-may/cap-nhat/opengraph-image/extra",
      "/chien-dich/Xay-Truong-Ban-May/cap-nhat/opengraph-image",
      "/chien-dich",
      "/danh-muc",
      "/danh-muc/y-te",
      "/to-chuc",
      "/chien-dich/opengraph-image/extra",
      "/chien-dich/opengraph-image-other",
      "/Chien-Dich/opengraph-image",
      "/danh-muc/opengraph-image/extra",
      "/danh-muc/opengraph-image-other",
      "/Danh-Muc/opengraph-image",
      "/danh-muc/y-te/opengraph-image/extra",
      "/danh-muc/y-te/opengraph-image-other",
      "/danh-muc/Y-Te/opengraph-image",
      "/to-chuc/opengraph-image/extra",
      "/to-chuc/opengraph-image-other",
      "/To-Chuc/opengraph-image",
      "/huong-dan",
      "/huong-dan/opengraph-image/extra",
      "/huong-dan/opengraph-image-other",
      "/Huong-Dan/opengraph-image",
      "/huong-dan/goi-von-cong-dong",
      "/huong-dan/Goi-Von-Cong-Dong/opengraph-image",
      "/huong-dan/nguoi-ung-ho-goi-von",
      "/huong-dan/Nguoi-Ung-Ho-Goi-Von/opengraph-image",
      "/Huong-Dan/nguoi-ung-ho-goi-von/opengraph-image",
      "/huong-dan/nguoi-ung-ho-goi-von/opengraph-image/extra",
      "/huong-dan/nguoi-ung-ho-goi-von/opengraph-image-other",
      "/huong-dan/kiem-tra-tu-thien",
      "/huong-dan/khong-ton-tai/opengraph-image",
      "/huong-dan/Kiem-Tra-Tu-Thien/opengraph-image",
      "/Huong-Dan/kiem-tra-tu-thien/opengraph-image",
      "/huong-dan/kiem-tra-tu-thien/opengraph-image/extra",
      "/huong-dan/kiem-tra-tu-thien/opengraph-image-other",
      "/huong-dan/ung-ho-an-toan",
      "/huong-dan/Ung-Ho-An-Toan/opengraph-image",
      "/Huong-Dan/ung-ho-an-toan/opengraph-image",
      "/huong-dan/ung-ho-an-toan/opengraph-image/extra",
      "/huong-dan/ung-ho-an-toan/opengraph-image-other",
      "/huong-dan/tao-chien-dich-minh-bach",
      "/huong-dan/Tao-Chien-Dich-Minh-Bach/opengraph-image",
      "/Huong-Dan/tao-chien-dich-minh-bach/opengraph-image",
      "/huong-dan/tao-chien-dich-minh-bach/opengraph-image/extra",
      "/huong-dan/tao-chien-dich-minh-bach/opengraph-image-other",
      "/huong-dan/lap-du-toan-giai-ngan",
      "/huong-dan/Lap-Du-Toan-Giai-Ngan/opengraph-image",
      "/Huong-Dan/lap-du-toan-giai-ngan/opengraph-image",
      "/huong-dan/lap-du-toan-giai-ngan/opengraph-image/extra",
      "/huong-dan/lap-du-toan-giai-ngan/opengraph-image-other",
      "/huong-dan/tao-poster-vietqr",
      "/huong-dan/Tao-Poster-Vietqr/opengraph-image",
      "/Huong-Dan/tao-poster-vietqr/opengraph-image",
      "/huong-dan/tao-poster-vietqr/opengraph-image/extra",
      "/huong-dan/tao-poster-vietqr/opengraph-image-other",
      "/u/quy-ban-may/opengraph-image/extra",
      "/chien-dich/xay-truong-ban-may/sao-ke/export/extra",
      "/chien-dich/xay-truong-ban-may/bao-cao",
      "/chien-dich/xay-truong-ban-may/bao-cao/export/extra",
      "/chien-dich/Xay-Truong-Ban-May/bao-cao/export",
      "/opengraph-image-other",
      "/LLMS.TXT",
      "/Llms.txt",
      "/LLMS-FULL.TXT",
      "/llms-Full.txt",
      "/llms.txt/extra",
      "/llms.txt-other",
      "/llms-full.txt/extra",
      "/llms-full.txt-other",
      "/llmsxtxt",
      "/llms-fullxtxt",
      "/quan-ly/llms.txt",
      "/chien-dich/FEED.XML",
      "/Chien-Dich/feed.xml",
      "/chien-dich/feed.xml/extra",
      "/chien-dich/feed.xml-other",
      "/chien-dich/feedxxml",
      "/chien-dich/xay-truong-ban-may/feed.xml",
      "/huong-dan/FEED.XML",
      "/Huong-Dan/feed.xml",
      "/huong-dan/feed.xml/extra",
      "/huong-dan/feed.xml-other",
      "/huong-dan/feedxxml",
      "/huong-dan/kiem-tra-tu-thien/feed.xml",
      "/quan-ly/feed.xml",
      "/admin/feed.xml",
      "/chien-dich/FEED.JSON",
      "/Chien-Dich/feed.json",
      "/chien-dich/feed.json/extra",
      "/chien-dich/feed.json-other",
      "/chien-dich/feedxjson",
      "/chien-dich/xay-truong-ban-may/feed.json",
      "/huong-dan/FEED.JSON",
      "/Huong-Dan/feed.json",
      "/huong-dan/feed.json/extra",
      "/huong-dan/feed.json-other",
      "/huong-dan/feedxjson",
      "/huong-dan/kiem-tra-tu-thien/feed.json",
      "/danh-muc/feed.xml",
      "/danh-muc/feed.json",
      "/danh-muc/Giao-Duc/feed.xml",
      "/danh-muc/giao-duc/FEED.XML",
      "/danh-muc/giao-duc/feed.xml/extra",
      "/danh-muc/giao-duc/feed.xml-other",
      "/danh-muc/giao-duc/feedxxml",
      "/danh-muc/giao-duc/sub/feed.xml",
      "/danh-muc/Giao-Duc/feed.json",
      "/danh-muc/giao-duc/FEED.JSON",
      "/danh-muc/giao-duc/feed.json/extra",
      "/danh-muc/giao-duc/feed.json-other",
      "/danh-muc/giao-duc/feedxjson",
      "/danh-muc/giao-duc/sub/feed.json",
      "/chien-dich/Xay-Truong/cap-nhat/feed.xml",
      "/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml/extra",
      "/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml-other",
      "/chien-dich/xay-truong-ban-may/cap-nhat/sub/feed.xml",
      "/chien-dich/Xay-Truong/cap-nhat/feed.json",
      "/chien-dich/xay-truong-ban-may/cap-nhat/feed.json/extra",
      "/chien-dich/xay-truong-ban-may/cap-nhat/feed.json-other",
      "/chien-dich/xay-truong-ban-may/cap-nhat/sub/feed.json",
      "/quan-ly/feed.json",
      "/admin/feed.json",
      "/MANIFEST.WEBMANIFEST",
      "/Manifest.webmanifest",
      "/manifest.webmanifest/extra",
      "/manifest.webmanifest-other",
      "/manifestxwebmanifest",
      "/quan-ly/manifest.webmanifest",
      "/admin/manifest.webmanifest",
      "/ICON",
      "/Icon",
      "/icon/extra",
      "/icon-other",
      "/icons",
      "/quan-ly/icon",
      "/ICON-512",
      "/Icon-512",
      "/icon-512/extra",
      "/icon-512-other",
      "/icon-512-maskable/extra",
      "/icon-512-maskable-other",
      "/ICON-512-MASKABLE",
      "/Icon-512-Maskable",
      "/icon-maskable",
      "/quan-ly/icon-512",
      "/admin/icon-512-maskable",
      "/APPLE-ICON",
      "/Apple-Icon",
      "/apple-icon/extra",
      "/apple-icon-other",
      "/apple-icons",
      "/admin/apple-icon",
      "/.WELL-KNOWN/security.txt",
      "/.well-known/SECURITY.TXT",
      "/.well-known/security.txt/extra",
      "/.well-known/security.txt-other",
      "/.well-known/securityxtxt",
      "/.well-known/other",
      "/admin/.well-known/security.txt",
      "/OPENSEARCH.XML",
      "/Opensearch.xml",
      "/opensearch.xml/extra",
      "/opensearch.xml-other",
      "/opensearchxxml",
      "/quan-ly/opensearch.xml",
    ]) {
      fetchMock.mockResolvedValueOnce(
        Response.json({ access_token: "at-2", refresh_token: "rt-2", expires_in: 3600, token_type: "bearer" })
      )
      const response = await proxy(
        new NextRequest(`https://give.example${protectedPath}`, {
          headers: { cookie: "__Host-give_rt=rt-1" },
        })
      )
      expect(response.cookies.get("__Host-give_at")?.value).toBe("at-2")
    }
  })

  it("returns Edge HTTP 308 permanent redirect with zero Set-Cookie for legacy /trai-nghiem?du-an= slugs and aliases, while passing through missing or unknown slugs (DOS/Give#996)", async () => {
    for (const [inputUrl, expectedLocation] of [
      ["https://give.vn/trai-nghiem?du-an=bua-com-vung-cao", "https://give.vn/trai-nghiem/bua-com-vung-cao"],
      ["https://give.vn/trai-nghiem/?du-an=bua-com-vung-cao", "https://give.vn/trai-nghiem/bua-com-vung-cao"],
      ["https://give.vn/trai-nghiem?du-an=nuoc-sach-ban-may", "https://give.vn/trai-nghiem/nuoc-sach-ban-may"],
      [
        "https://give.vn/trai-nghiem?du-an=nuoc-sach-vung-cao-ban-may-demo",
        "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
      ],
      [
        "https://give.vn/trai-nghiem/?du-an=%20Nuoc-Sach-Vung-Cao-Ban-May-Demo%20",
        "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
      ],
      [
        "https://give.example/trai-nghiem?du-an=ky-su-dai-viet&utm_source=test",
        "https://give.example/trai-nghiem/ky-su-dai-viet",
      ],
    ] as const) {
      const response = await proxy(
        new NextRequest(inputUrl, {
          headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
        })
      )
      expect(response.status, inputUrl).toBe(308)
      expect(response.headers.get("location"), inputUrl).toBe(expectedLocation)
      expect(response.headers.get("set-cookie"), inputUrl).toBeNull()
      expectCookiesKept(response)
      expect(fetchMock, inputUrl).not.toHaveBeenCalled()
    }

    // Bare /trai-nghiem and unknown or prototype-key ?du-an= fall through to /trai-nghiem/page.tsx.
    for (const passThroughUrl of [
      "https://give.vn/trai-nghiem",
      "https://give.vn/trai-nghiem/",
      "https://give.vn/trai-nghiem?du-an=",
      "https://give.vn/trai-nghiem?du-an=khong-ton-tai",
      "https://give.vn/trai-nghiem/?du-an=khong-ton-tai",
      "https://give.vn/trai-nghiem?du-an=__proto__",
      "https://give.vn/trai-nghiem?du-an=constructor",
    ]) {
      fetchMock.mockResolvedValueOnce(
        Response.json({ access_token: "at-2", refresh_token: "rt-2", expires_in: 3600, token_type: "bearer" })
      )
      const response = await proxy(
        new NextRequest(passThroughUrl, {
          headers: { cookie: "__Host-give_rt=rt-1" },
        })
      )
      expect(response.status, passThroughUrl).toBe(200)
      expect(response.headers.get("location"), passThroughUrl).toBeNull()
      expect(response.cookies.get("__Host-give_at")?.value, passThroughUrl).toBe("at-2")
    }
  })

  it("returns Edge HTTP 308 permanent redirect with zero Set-Cookie and query preservation for legacy /me and /me/* GET/HEAD routes while keeping POST, /api/me/*, canonical /quan-ly/*, and unknown/unsafe paths untouched (DOS/Give#1006)", async () => {
    const campaignId = "11111111-1111-4111-8111-111111111111"
    const batchId = "22222222-2222-4222-8222-222222222222"

    const redirectCases: ReadonlyArray<readonly [string, string]> = [
      ["https://give.vn/me", "https://give.vn/quan-ly"],
      ["https://give.vn/me/", "https://give.vn/quan-ly"],
      ["https://give.vn/me/accounts?tingee=returned", "https://give.vn/quan-ly/tai-khoan?tingee=returned"],
      [
        "https://give.vn/me/accounts/export?status=verified&bank=970436",
        "https://give.vn/quan-ly/tai-khoan/export?status=verified&bank=970436",
      ],
      ["https://give.vn/me/ambassadors", "https://give.vn/quan-ly/dai-su"],
      ["https://give.vn/me/ambassadors/certificate", "https://give.vn/quan-ly/dai-su/chung-nhan"],
      ["https://give.vn/me/ambassadors/export?type=give", "https://give.vn/quan-ly/dai-su/export?type=give"],
      ["https://give.vn/me/campaigns?status=live", "https://give.vn/quan-ly/chien-dich?status=live"],
      ["https://give.vn/me/campaigns/export", "https://give.vn/quan-ly/chien-dich/export"],
      [
        `https://give.vn/me/campaigns/${campaignId}?tab=analytics&days=7`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}?tab=analytics&days=7`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/analytics/export?days=30`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/phan-tich/export?days=30`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/disbursements`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/giai-ngan`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/disbursements/export`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/giai-ngan/export`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/fulfillment`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/giao-qua`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/fulfillment/export`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/giao-qua/export`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/fulfillment/packing-slips`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/giao-qua/phieu-dong-goi`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/fulfillment/survey`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/giao-qua/khao-sat`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/supporters`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/nguoi-ung-ho`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/supporters/export`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/nguoi-ung-ho/export`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/unmatched`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/chua-khop`,
      ],
      [
        `https://give.vn/me/campaigns/${campaignId}/unmatched/export`,
        `https://give.vn/quan-ly/chien-dich/${campaignId}/chua-khop/export`,
      ],
      ["https://give.vn/me/contributions", "https://give.vn/quan-ly/dong-gop"],
      ["https://give.vn/me/contributions/export", "https://give.vn/quan-ly/dong-gop/export"],
      ["https://give.vn/me/contributions/report?year=2026", "https://give.vn/quan-ly/dong-gop/bao-cao?year=2026"],
      ["https://give.vn/me/following", "https://give.vn/quan-ly/theo-doi"],
      ["https://give.vn/me/following/export", "https://give.vn/quan-ly/theo-doi/export"],
      ["https://give.vn/me/notices?status=unread", "https://give.vn/quan-ly/thong-bao?status=unread"],
      ["https://give.vn/me/notices/export", "https://give.vn/quan-ly/thong-bao/export"],
      ["https://give.vn/me/plans", "https://give.vn/quan-ly/dinh-ky"],
      ["https://give.vn/me/plans/export", "https://give.vn/quan-ly/dinh-ky/export"],
      ["https://give.vn/me/pledges", "https://give.vn/quan-ly/ung-ho"],
      ["https://give.vn/me/pledges/export", "https://give.vn/quan-ly/ung-ho/export"],
      ["https://give.vn/me/pledges/GVBK2345", "https://give.vn/quan-ly/ung-ho/GVBK2345"],
      ["https://give.vn/me/statements", "https://give.vn/quan-ly/sao-ke"],
      [`https://give.vn/me/statements/${batchId}`, `https://give.vn/quan-ly/sao-ke/${batchId}`],
      [`https://give.vn/me/statements/${batchId}/export`, `https://give.vn/quan-ly/sao-ke/${batchId}/export`],
    ]

    for (const method of ["GET", "HEAD"] as const) {
      for (const [inputUrl, expectedLocation] of redirectCases) {
        const response = await proxy(
          new NextRequest(inputUrl, {
            method,
            headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
          })
        )
        expect(response.status, `${method} ${inputUrl}`).toBe(308)
        expect(response.headers.get("location"), `${method} ${inputUrl}`).toBe(expectedLocation)
        expect(response.headers.get("set-cookie"), `${method} ${inputUrl}`).toBeNull()
        expectCookiesKept(response)
        expect(fetchMock, `${method} ${inputUrl}`).not.toHaveBeenCalled()
      }
    }

    // Non-GET/HEAD methods (e.g. POST Server Actions), /api/me/*, canonical /quan-ly/*,
    // and unknown / prototype-key /me/* subpaths pass through without redirect.
    for (const [method, passThroughUrl] of [
      ["POST", "https://give.vn/me"],
      ["POST", "https://give.vn/me/accounts"],
      ["POST", "https://give.vn/me/campaigns"],
      ["PUT", "https://give.vn/me/accounts"],
      ["GET", "https://give.vn/api/me/statements/verify-receipt"],
      ["POST", "https://give.vn/api/me/statements/verify-receipt"],
      ["GET", "https://give.vn/quan-ly"],
      ["GET", "https://give.vn/quan-ly/chien-dich"],
      ["GET", "https://give.vn/me/unknown"],
      ["GET", "https://give.vn/me/__proto__"],
      ["GET", "https://give.vn/me/constructor"],
      ["GET", `https://give.vn/me/campaigns/${campaignId}/unknown`],
    ] as const) {
      fetchMock.mockResolvedValueOnce(
        Response.json({ access_token: "at-2", refresh_token: "rt-2", expires_in: 3600, token_type: "bearer" })
      )
      const response = await proxy(
        new NextRequest(passThroughUrl, {
          method,
          headers: { cookie: "__Host-give_rt=rt-1" },
        })
      )
      expect(response.status, `${method} ${passThroughUrl}`).toBe(200)
      expect(response.headers.get("location"), `${method} ${passThroughUrl}`).toBeNull()
      expect(response.cookies.get("__Host-give_at")?.value, `${method} ${passThroughUrl}`).toBe("at-2")
    }
  })

  it("returns Edge HTTP 308 permanent redirect to /kiem-tra with query preservation and zero Set-Cookie for /kiem-tra-ai and /kiem-tra-chien-dich GET/HEAD aliases (DOS/Give#1367, DOS/Give#1394)", async () => {
    const aliasCases: ReadonlyArray<readonly [string, string]> = [
      ["https://give.vn/kiem-tra-ai", "https://give.vn/kiem-tra"],
      ["https://give.vn/kiem-tra-ai/", "https://give.vn/kiem-tra"],
      ["https://give.vn/kiem-tra-chien-dich", "https://give.vn/kiem-tra"],
      ["https://give.vn/kiem-tra-chien-dich/", "https://give.vn/kiem-tra"],
      [
        "https://give.vn/kiem-tra-ai?url=https%3A%2F%2Ffacebook.com%2Ftest&ref=zalo",
        "https://give.vn/kiem-tra?url=https%3A%2F%2Ffacebook.com%2Ftest&ref=zalo",
      ],
      [
        "https://give.vn/kiem-tra-ai?q=https%3A%2F%2Fexample.com%2Fpost&utm_source=fb",
        "https://give.vn/kiem-tra?q=https%3A%2F%2Fexample.com%2Fpost&utm_source=fb",
      ],
      ["https://give.vn/kiem-tra-chien-dich/?q=0900000000", "https://give.vn/kiem-tra?q=0900000000"],
    ]

    for (const method of ["GET", "HEAD"] as const) {
      for (const [inputUrl, expectedLocation] of aliasCases) {
        const response = await proxy(
          new NextRequest(inputUrl, {
            method,
            headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
          })
        )
        expect(response.status, `${method} ${inputUrl}`).toBe(308)
        expect(response.headers.get("location"), `${method} ${inputUrl}`).toBe(expectedLocation)
        expect(response.headers.get("set-cookie"), `${method} ${inputUrl}`).toBeNull()
        expectCookiesKept(response)
        expect(fetchMock, `${method} ${inputUrl}`).not.toHaveBeenCalled()
      }
    }

    // Non-GET/HEAD methods, canonical /kiem-tra, sibling /kiem-tra-sao-ke,
    // subpaths, and mixed-case variants pass through without redirect.
    for (const [method, passThroughUrl] of [
      ["POST", "https://give.vn/kiem-tra-ai"],
      ["POST", "https://give.vn/kiem-tra-chien-dich"],
      ["PUT", "https://give.vn/kiem-tra-ai"],
      ["GET", "https://give.vn/kiem-tra"],
      ["GET", "https://give.vn/kiem-tra/"],
      ["GET", "https://give.vn/kiem-tra-sao-ke"],
      ["GET", "https://give.vn/kiem-tra-ai/extra"],
      ["GET", "https://give.vn/kiem-tra-chien-dich/extra"],
      ["GET", "https://give.vn/Kiem-Tra-Ai"],
    ] as const) {
      fetchMock.mockResolvedValueOnce(
        Response.json({ access_token: "at-2", refresh_token: "rt-2", expires_in: 3600, token_type: "bearer" })
      )
      const response = await proxy(
        new NextRequest(passThroughUrl, {
          method,
          headers: { cookie: "__Host-give_rt=rt-1" },
        })
      )
      expect(response.status, `${method} ${passThroughUrl}`).toBe(200)
      expect(response.headers.get("location"), `${method} ${passThroughUrl}`).toBeNull()
      expect(response.cookies.get("__Host-give_at")?.value, `${method} ${passThroughUrl}`).toBe("at-2")
    }
  })

  it("returns fast Edge HTTP 404 with noindex, nofollow and zero Set-Cookie for literal or encoded wildcard segments under /chien-dich/*, /danh-muc/*, and /u/* while passing through valid paths and query wildcards (DOS/Give#1547)", async () => {
    for (const wildcardPath of [
      "/chien-dich/*",
      "/chien-dich/*/",
      "/chien-dich/*/sao-ke",
      "/chien-dich/*/sao-ke/export",
      "/chien-dich/%2A/sao-ke/export",
      "/chien-dich/foo*bar",
      "/chien-dich/%2A",
      "/chien-dich/%2a",
      "/chien-dich/%2A/bao-cao",
      "/chien-dich/%252A",
      "/chien-dich/%252a",
      "/chien-dich/%25252A",
      "/danh-muc/*",
      "/danh-muc/%2A",
      "/danh-muc/%2a/",
      "/danh-muc/%252A",
      "/u/*",
      "/u/*/",
      "/u/%2A",
      "/u/%2a/report",
      "/u/%252A",
      "/u/abc*",
    ]) {
      const response = await proxy(
        new NextRequest(`https://give.vn${wildcardPath}`, {
          headers: { cookie: "__Host-give_rt=rt-1", [EMBED_HEADER]: "1" },
        })
      )
      expect(response.status, wildcardPath).toBe(404)
      expect(response.headers.get("x-robots-tag"), wildcardPath).toBe("noindex, nofollow")
      expect(response.headers.get("content-type"), wildcardPath).toBe("text/plain; charset=utf-8")
      expect(response.headers.get("cache-control"), wildcardPath).toBe("public, max-age=300")
      expect(response.headers.get("x-content-type-options"), wildcardPath).toBe("nosniff")
      expect(response.headers.get("set-cookie"), wildcardPath).toBeNull()
      expectCookiesKept(response)
      expect(fetchMock, wildcardPath).not.toHaveBeenCalled()
    }

    // Valid slugs, bare index routes, encoded non-wildcard characters, and query-string `*` pass through.
    for (const validUrl of [
      "https://give.vn/chien-dich",
      "https://give.vn/chien-dich/",
      "https://give.vn/chien-dich/xay-truong-ban-may",
      "https://give.vn/chien-dich/xay-truong-ban-may?q=*",
      "https://give.vn/chien-dich/slug%20encoded",
      "https://give.vn/chien-dich/invalid%ZZslug",
      "https://give.vn/danh-muc",
      "https://give.vn/danh-muc/y-te",
      "https://give.vn/u/",
      "https://give.vn/u/quy-ban-may",
      "https://give.vn/u/quy-ban-may?ref=*",
      "https://give.vn/minh-bach/*",
    ]) {
      fetchMock.mockResolvedValueOnce(
        Response.json({ access_token: "at-2", refresh_token: "rt-2", expires_in: 3600, token_type: "bearer" })
      )
      const response = await proxy(
        new NextRequest(validUrl, {
          headers: { cookie: "__Host-give_rt=rt-1" },
        })
      )
      expect(response.status, validUrl).toBe(200)
      expect(response.cookies.get("__Host-give_at")?.value, validUrl).toBe("at-2")
    }
  })
})

describe("proxy matcher exclusions", { timeout: 15_000 }, () => {
  it("excludes public statement CSV exports, open transparency data exports, robots.txt, and sitemap.xml while still matching app routes", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/export",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/export?filter=out",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/export/",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/*/sao-ke/export",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/%2A/sao-ke/export",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/minh-bach/export",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/minh-bach/ledger.json",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/robots.txt",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/sitemap.xml",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/api/webhooks/tingee",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/api/speculation-rules",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/api/speculation-rules/",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/api/speculation-rules?v=1",
      })
    ).toBe(false)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/api/speculation-rules-other",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/api/speculation-rules/extra",
      })
    ).toBe(true)

    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/xay-truong-ban-may/sao-ke",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/xay-truong-ban-may/sao-ke?filter=out",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/export-other",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/export/extra",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich/xay-truong-ban-may",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/chien-dich",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/minh-bach",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/minh-bach/export/extra",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/robotsxtxt",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/sitemapxxml",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/admin",
      })
    ).toBe(true)
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://give.example/embed/test-slug",
      })
    ).toBe(true)
  })

  it("excludes ONLY the exact public opengraph-image routes and never exempts /me, /admin, /api, HTML pages, or spoofed/suffix paths (DOS/Give#396, DOS/Give#519, DOS/Give#537)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/opengraph-image",
      "https://give.example/opengraph-image/",
      "https://give.example/opengraph-image?a1b2c3d4",
      "https://give.example/minh-bach/opengraph-image",
      "https://give.example/minh-bach/opengraph-image/",
      "https://give.example/minh-bach/opengraph-image?a1b2c3d4",
      "https://give.example/doanh-nghiep/opengraph-image",
      "https://give.example/doanh-nghiep/opengraph-image/",
      "https://give.example/doanh-nghiep/opengraph-image?a1b2c3d4",
      "https://give.example/don-vi-to-chuc/opengraph-image",
      "https://give.example/don-vi-to-chuc/opengraph-image/",
      "https://give.example/don-vi-to-chuc/opengraph-image?a1b2c3d4",
      "https://give.example/trai-nghiem/opengraph-image",
      "https://give.example/trai-nghiem/opengraph-image/",
      "https://give.example/trai-nghiem/opengraph-image?a1b2c3d4",
      "https://give.example/trai-nghiem/nuoc-sach-ban-may/opengraph-image",
      "https://give.example/trai-nghiem/nuoc-sach-ban-may/opengraph-image/",
      "https://give.example/trai-nghiem/nuoc-sach-ban-may/opengraph-image?a1b2c3d4",
      "https://give.example/kiem-tra-sao-ke/opengraph-image",
      "https://give.example/kiem-tra-sao-ke/opengraph-image/",
      "https://give.example/kiem-tra-sao-ke/opengraph-image?a1b2c3d4",
      "https://give.example/nghi-dinh-93/opengraph-image",
      "https://give.example/nghi-dinh-93/opengraph-image/",
      "https://give.example/nghi-dinh-93/opengraph-image?a1b2c3d4",
      "https://give.example/gioi-thieu/opengraph-image",
      "https://give.example/gioi-thieu/opengraph-image/",
      "https://give.example/gioi-thieu/opengraph-image?a1b2c3d4",
      "https://give.example/kiem-tra/opengraph-image",
      "https://give.example/kiem-tra/opengraph-image/",
      "https://give.example/kiem-tra/opengraph-image?a1b2c3d4",
      "https://give.example/du-toan/opengraph-image",
      "https://give.example/du-toan/opengraph-image/",
      "https://give.example/du-toan/opengraph-image?a1b2c3d4",
      "https://give.example/de-xuat-csr/opengraph-image",
      "https://give.example/de-xuat-csr/opengraph-image/",
      "https://give.example/de-xuat-csr/opengraph-image?a1b2c3d4",
      "https://give.example/tro-ly/opengraph-image",
      "https://give.example/tro-ly/opengraph-image/",
      "https://give.example/tro-ly/opengraph-image?a1b2c3d4",
      "https://give.example/tao-poster-qr/opengraph-image",
      "https://give.example/tao-poster-qr/opengraph-image/",
      "https://give.example/tao-poster-qr/opengraph-image?a1b2c3d4",
      "https://give.example/tao-chien-dich/opengraph-image",
      "https://give.example/tao-chien-dich/opengraph-image/",
      "https://give.example/tao-chien-dich/opengraph-image?a1b2c3d4",
      "https://give.example/chien-dich/opengraph-image",
      "https://give.example/chien-dich/opengraph-image/",
      "https://give.example/chien-dich/opengraph-image?a1b2c3d4",
      "https://give.example/danh-muc/opengraph-image",
      "https://give.example/danh-muc/opengraph-image/",
      "https://give.example/danh-muc/opengraph-image?a1b2c3d4",
      "https://give.example/danh-muc/y-te/opengraph-image",
      "https://give.example/danh-muc/y-te/opengraph-image/",
      "https://give.example/danh-muc/y-te/opengraph-image?a1b2c3d4",
      "https://give.example/to-chuc/opengraph-image",
      "https://give.example/to-chuc/opengraph-image/",
      "https://give.example/to-chuc/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/opengraph-image",
      "https://give.example/huong-dan/opengraph-image/",
      "https://give.example/huong-dan/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/goi-von-cong-dong/opengraph-image",
      "https://give.example/huong-dan/goi-von-cong-dong/opengraph-image/",
      "https://give.example/huong-dan/goi-von-cong-dong/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/nguoi-ung-ho-goi-von/opengraph-image",
      "https://give.example/huong-dan/nguoi-ung-ho-goi-von/opengraph-image/",
      "https://give.example/huong-dan/nguoi-ung-ho-goi-von/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/kiem-tra-tu-thien/opengraph-image",
      "https://give.example/huong-dan/kiem-tra-tu-thien/opengraph-image/",
      "https://give.example/huong-dan/kiem-tra-tu-thien/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/gay-quy-nghi-dinh-93/opengraph-image",
      "https://give.example/huong-dan/gay-quy-nghi-dinh-93/opengraph-image/",
      "https://give.example/huong-dan/gay-quy-nghi-dinh-93/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/sao-ke-cong-khai/opengraph-image",
      "https://give.example/huong-dan/sao-ke-cong-khai/opengraph-image/",
      "https://give.example/huong-dan/sao-ke-cong-khai/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/tai-tro-doi-ung-csr/opengraph-image",
      "https://give.example/huong-dan/tai-tro-doi-ung-csr/opengraph-image/",
      "https://give.example/huong-dan/tai-tro-doi-ung-csr/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/ung-ho-an-toan/opengraph-image",
      "https://give.example/huong-dan/ung-ho-an-toan/opengraph-image/",
      "https://give.example/huong-dan/ung-ho-an-toan/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/tao-chien-dich-minh-bach/opengraph-image",
      "https://give.example/huong-dan/tao-chien-dich-minh-bach/opengraph-image/",
      "https://give.example/huong-dan/tao-chien-dich-minh-bach/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/lap-du-toan-giai-ngan/opengraph-image",
      "https://give.example/huong-dan/lap-du-toan-giai-ngan/opengraph-image/",
      "https://give.example/huong-dan/lap-du-toan-giai-ngan/opengraph-image?a1b2c3d4",
      "https://give.example/huong-dan/tao-poster-vietqr/opengraph-image",
      "https://give.example/huong-dan/tao-poster-vietqr/opengraph-image/",
      "https://give.example/huong-dan/tao-poster-vietqr/opengraph-image?a1b2c3d4",
      "https://give.example/u/quy-ban-may/opengraph-image",
      "https://give.example/u/quy-ban-may/opengraph-image/",
      "https://give.example/u/quy-ban-may/opengraph-image?a1b2c3d4",
      "https://give.example/u/quy-ban-may/report/opengraph-image",
      "https://give.example/u/quy-ban-may/report/opengraph-image/",
      "https://give.example/u/quy-ban-may/report/opengraph-image?a1b2c3d4",
      "https://give.example/chien-dich/xay-truong-ban-may/opengraph-image",
      "https://give.example/chien-dich/xay-truong-ban-may/opengraph-image/",
      "https://give.example/chien-dich/xay-truong-ban-may/opengraph-image?a1b2c3d4",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/opengraph-image",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/opengraph-image/",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/opengraph-image?a1b2c3d4",
      "https://give.example/chien-dich/xay-truong-ban-may/doi-ung/opengraph-image",
      "https://give.example/chien-dich/xay-truong-ban-may/doi-ung/opengraph-image/",
      "https://give.example/chien-dich/xay-truong-ban-may/doi-ung/opengraph-image?a1b2c3d4",
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao/opengraph-image",
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao/opengraph-image/",
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao/opengraph-image?a1b2c3d4",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/opengraph-image",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/opengraph-image/",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/opengraph-image?a1b2c3d4",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/",
      "https://give.example/minh-bach",
      "https://give.example/doanh-nghiep",
      "https://give.example/don-vi-to-chuc",
      "https://give.example/trai-nghiem",
      "https://give.example/trai-nghiem?du-an=bua-com-vung-cao",
      "https://give.example/trai-nghiem/?du-an=nuoc-sach-vung-cao-ban-may-demo",
      "https://give.example/kiem-tra-sao-ke",
      "https://give.example/kiem-tra",
      "https://give.example/kiem-tra/",
      "https://give.example/kiem-tra-chien-dich",
      "https://give.example/kiem-tra-chien-dich/",
      "https://give.example/nghi-dinh-93",
      "https://give.example/gioi-thieu",
      "https://give.example/kiem-tra-ai",
      "https://give.example/kiem-tra-ai/",
      "https://give.example/du-toan",
      "https://give.example/de-xuat-csr",
      "https://give.example/tro-ly",
      "https://give.example/tao-poster-qr",
      "https://give.example/u/quy-ban-may",
      "https://give.example/chien-dich/xay-truong-ban-may",
      "https://give.example/quan-ly",
      "https://give.example/quan-ly/opengraph-image",
      "https://give.example/quan-ly/chien-dich/123/opengraph-image",
      "https://give.example/me",
      "https://give.example/me/opengraph-image",
      "https://give.example/me/campaigns/123/opengraph-image",
      "https://give.example/admin",
      "https://give.example/admin/opengraph-image",
      "https://give.example/api/opengraph-image",
      "https://give.example/api/v1/opengraph-image",
      "https://give.example/embed/opengraph-image",
      "https://give.example/u/opengraph-image",
      "https://give.example/u/a/b/opengraph-image",
      "https://give.example/chien-dich",
      "https://give.example/danh-muc",
      "https://give.example/danh-muc/y-te",
      "https://give.example/to-chuc",
      "https://give.example/chien-dich/a/b/opengraph-image",
      "https://give.example/chien-dich/opengraph-image/extra",
      "https://give.example/chien-dich/opengraph-image-other",
      "https://give.example/Chien-Dich/opengraph-image",
      "https://give.example/chien-dich/Xay-Truong-Ban-May/opengraph-image",
      "https://give.example/chien-dich/..%2Fme/opengraph-image",
      "https://give.example/danh-muc/a/b/opengraph-image",
      "https://give.example/danh-muc/..%2Fme/opengraph-image",
      "https://give.example/danh-muc/Y-Te/opengraph-image",
      "https://give.example/danh-muc/y-te/opengraph-image/extra",
      "https://give.example/danh-muc/y-te/opengraph-image-other",
      "https://give.example/danh-muc/opengraph-image/extra",
      "https://give.example/danh-muc/opengraph-image-other",
      "https://give.example/Danh-Muc/opengraph-image",
      "https://give.example/to-chuc/other/opengraph-image",
      "https://give.example/to-chuc/opengraph-image/extra",
      "https://give.example/to-chuc/opengraph-image-other",
      "https://give.example/To-Chuc/opengraph-image",
      "https://give.example/huong-dan",
      "https://give.example/huong-dan/opengraph-image/extra",
      "https://give.example/huong-dan/opengraph-image-other",
      "https://give.example/Huong-Dan/opengraph-image",
      "https://give.example/huong-dan/goi-von-cong-dong",
      "https://give.example/huong-dan/Goi-Von-Cong-Dong/opengraph-image",
      "https://give.example/huong-dan/goi-von-cong-dong/opengraph-image/extra",
      "https://give.example/huong-dan/goi-von-cong-dong/opengraph-image-other",
      "https://give.example/huong-dan/nguoi-ung-ho-goi-von",
      "https://give.example/huong-dan/Nguoi-Ung-Ho-Goi-Von/opengraph-image",
      "https://give.example/huong-dan/nguoi-ung-ho-goi-von/opengraph-image/extra",
      "https://give.example/huong-dan/nguoi-ung-ho-goi-von/opengraph-image-other",
      "https://give.example/huong-dan/kiem-tra-tu-thien",
      "https://give.example/huong-dan/khong-ton-tai/opengraph-image",
      "https://give.example/huong-dan/Kiem-Tra-Tu-Thien/opengraph-image",
      "https://give.example/Huong-Dan/kiem-tra-tu-thien/opengraph-image",
      "https://give.example/huong-dan/kiem-tra-tu-thien/opengraph-image/extra",
      "https://give.example/huong-dan/kiem-tra-tu-thien/opengraph-image-other",
      "https://give.example/huong-dan/ung-ho-an-toan",
      "https://give.example/huong-dan/Ung-Ho-An-Toan/opengraph-image",
      "https://give.example/Huong-Dan/ung-ho-an-toan/opengraph-image",
      "https://give.example/huong-dan/ung-ho-an-toan/opengraph-image/extra",
      "https://give.example/huong-dan/ung-ho-an-toan/opengraph-image-other",
      "https://give.example/huong-dan/tao-chien-dich-minh-bach",
      "https://give.example/huong-dan/Tao-Chien-Dich-Minh-Bach/opengraph-image",
      "https://give.example/Huong-Dan/tao-chien-dich-minh-bach/opengraph-image",
      "https://give.example/huong-dan/tao-chien-dich-minh-bach/opengraph-image/extra",
      "https://give.example/huong-dan/tao-chien-dich-minh-bach/opengraph-image-other",
      "https://give.example/huong-dan/lap-du-toan-giai-ngan",
      "https://give.example/huong-dan/Lap-Du-Toan-Giai-Ngan/opengraph-image",
      "https://give.example/Huong-Dan/lap-du-toan-giai-ngan/opengraph-image",
      "https://give.example/huong-dan/lap-du-toan-giai-ngan/opengraph-image/extra",
      "https://give.example/huong-dan/lap-du-toan-giai-ngan/opengraph-image-other",
      "https://give.example/huong-dan/tao-poster-vietqr",
      "https://give.example/huong-dan/Tao-Poster-Vietqr/opengraph-image",
      "https://give.example/Huong-Dan/tao-poster-vietqr/opengraph-image",
      "https://give.example/huong-dan/tao-poster-vietqr/opengraph-image/extra",
      "https://give.example/huong-dan/tao-poster-vietqr/opengraph-image-other",
      "https://give.example/huong-dan/a/b/opengraph-image",
      "https://give.example/huong-dan/..%2Fme/opengraph-image",
      "https://give.example/u/Quy-Ban-May/opengraph-image",
      "https://give.example/u/..%2Fme/opengraph-image",
      "https://give.example/u/quy-ban-may/opengraph-image/extra",
      "https://give.example/u/quy-ban-may/opengraph-image-other",
      "https://give.example/chien-dich/xay-truong-ban-may/opengraph-image/extra",
      "https://give.example/minh-bach/opengraph-image/extra",
      "https://give.example/minh-bach/opengraph-image-other",
      "https://give.example/minh-bach/OPENGRAPH-IMAGE",
      "https://give.example/doanh-nghiep/opengraph-image/extra",
      "https://give.example/doanh-nghiep/opengraph-image-other",
      "https://give.example/doanh-nghiep/OPENGRAPH-IMAGE",
      "https://give.example/Doanh-Nghiep/opengraph-image",
      "https://give.example/don-vi-to-chuc/opengraph-image/extra",
      "https://give.example/don-vi-to-chuc/opengraph-image-other",
      "https://give.example/don-vi-to-chuc/OPENGRAPH-IMAGE",
      "https://give.example/Don-Vi-To-Chuc/opengraph-image",
      "https://give.example/trai-nghiem/opengraph-image/extra",
      "https://give.example/trai-nghiem/opengraph-image-other",
      "https://give.example/Trai-Nghiem/opengraph-image",
      "https://give.example/kiem-tra-sao-ke/opengraph-image/extra",
      "https://give.example/kiem-tra-sao-ke/opengraph-image-other",
      "https://give.example/kiem-tra-sao-ke/OPENGRAPH-IMAGE",
      "https://give.example/Kiem-Tra-Sao-Ke/opengraph-image",
      "https://give.example/nghi-dinh-93/opengraph-image/extra",
      "https://give.example/nghi-dinh-93/opengraph-image-other",
      "https://give.example/Nghi-Dinh-93/opengraph-image",
      "https://give.example/gioi-thieu/opengraph-image/extra",
      "https://give.example/gioi-thieu/opengraph-image-other",
      "https://give.example/gioi-thieu/OPENGRAPH-IMAGE",
      "https://give.example/Gioi-Thieu/opengraph-image",
      "https://give.example/kiem-tra/opengraph-image/extra",
      "https://give.example/kiem-tra/opengraph-image-other",
      "https://give.example/kiem-tra/OPENGRAPH-IMAGE",
      "https://give.example/Kiem-Tra/opengraph-image",
      "https://give.example/du-toan/opengraph-image/extra",
      "https://give.example/du-toan/opengraph-image-other",
      "https://give.example/du-toan/OPENGRAPH-IMAGE",
      "https://give.example/Du-Toan/opengraph-image",
      "https://give.example/de-xuat-csr/opengraph-image/extra",
      "https://give.example/de-xuat-csr/opengraph-image-other",
      "https://give.example/De-Xuat-Csr/opengraph-image",
      "https://give.example/tro-ly/opengraph-image/extra",
      "https://give.example/tro-ly/opengraph-image-other",
      "https://give.example/tro-ly/OPENGRAPH-IMAGE",
      "https://give.example/Tro-Ly/opengraph-image",
      "https://give.example/tao-poster-qr/opengraph-image/extra",
      "https://give.example/tao-poster-qr/opengraph-image-other",
      "https://give.example/tao-poster-qr/OPENGRAPH-IMAGE",
      "https://give.example/Tao-Poster-Qr/opengraph-image",
      "https://give.example/tao-chien-dich",
      "https://give.example/tao-chien-dich/opengraph-image/extra",
      "https://give.example/tao-chien-dich/opengraph-image-other",
      "https://give.example/Tao-Chien-Dich/opengraph-image",
      "https://give.example/u/quy-ban-may/report/opengraph-image/extra",
      "https://give.example/u/Quy-Ban-May/report/opengraph-image",
      "https://give.example/u/quy-ban-may/other/opengraph-image",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/opengraph-image/extra",
      "https://give.example/chien-dich/Xay-Truong-Ban-May/cap-nhat/opengraph-image",
      "https://give.example/trai-nghiem/a/b/opengraph-image",
      "https://give.example/trai-nghiem/Nuoc-Sach/opengraph-image",
      "https://give.example/trai-nghiem/nuoc-sach-ban-may/opengraph-image/extra",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/opengraph-image/extra",
      "https://give.example/chien-dich/xay-truong-ban-may/doi-ung/opengraph-image/extra",
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao/opengraph-image/extra",
      "https://give.example/chien-dich/xay-truong-ban-may/other/opengraph-image",
      "https://give.example/opengraph-image/extra",
      "https://give.example/opengraph-image-other",
      "https://give.example/OPENGRAPH-IMAGE",
      "https://give.example/Minh-Bach/opengraph-image",
      "https://give.example/u/quy-ban-may/OPENGRAPH-IMAGE",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /u/[handle]/ledger.csv routes while keeping mixed-case, report, and sibling paths matched (DOS/Give#441)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/u/quy-ban-may/ledger.csv",
      "https://give.example/u/quy-ban-may/ledger.csv/",
      "https://give.example/u/quy-ban-may/ledger.csv?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/u/quy-ban-may",
      "https://give.example/u/quy-ban-may/report",
      "https://give.example/u/Quy-Ban-May/ledger.csv",
      "https://give.example/u/quy-ban-may/LEDGER.CSV",
      "https://give.example/u/quy-ban-may/ledger.csv/extra",
      "https://give.example/u/quy-ban-may/ledger.csv-other",
      "https://give.example/u/a/b/ledger.csv",
      "https://give.example/quan-ly/ledger.csv",
      "https://give.example/me/ledger.csv",
      "https://give.example/admin/ledger.csv",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /chien-dich/[slug]/bao-cao/export routes while keeping /bao-cao and spoofed paths matched (DOS/Give#708)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao/export",
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao/export/",
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao/export?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao",
      "https://give.example/chien-dich/Xay-Truong-Ban-May/bao-cao/export",
      "https://give.example/chien-dich/xay-truong-ban-may/BAO-CAO/export",
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao/export/extra",
      "https://give.example/chien-dich/xay-truong-ban-may/bao-cao/export-other",
      "https://give.example/chien-dich/a/b/bao-cao/export",
      "https://give.example/quan-ly/bao-cao/export",
      "https://give.example/me/bao-cao/export",
      "https://give.example/admin/bao-cao/export",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /llms.txt and /llms-full.txt routes while keeping mixed-case, suffixes, and nested paths matched (DOS/Give#1504)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/llms.txt",
      "https://give.example/llms.txt/",
      "https://give.example/llms.txt?v=1",
      "https://give.example/llms.txt/?v=1",
      "https://give.example/llms-full.txt",
      "https://give.example/llms-full.txt/",
      "https://give.example/llms-full.txt?v=1",
      "https://give.example/llms-full.txt/?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/LLMS.TXT",
      "https://give.example/Llms.txt",
      "https://give.example/LLMS-FULL.TXT",
      "https://give.example/llms-Full.txt",
      "https://give.example/llms.txt/extra",
      "https://give.example/llms.txt-other",
      "https://give.example/llms-full.txt/extra",
      "https://give.example/llms-full.txt-other",
      "https://give.example/llmsxtxt",
      "https://give.example/llms-fullxtxt",
      "https://give.example/llms-other.txt",
      "https://give.example/quan-ly/llms.txt",
      "https://give.example/admin/llms-full.txt",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /chien-dich/feed.xml and /huong-dan/feed.xml routes while keeping mixed-case, suffixes, and nested paths matched (DOS/Give#1517)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/chien-dich/feed.xml",
      "https://give.example/chien-dich/feed.xml/",
      "https://give.example/chien-dich/feed.xml?v=1",
      "https://give.example/chien-dich/feed.xml/?v=1",
      "https://give.example/huong-dan/feed.xml",
      "https://give.example/huong-dan/feed.xml/",
      "https://give.example/huong-dan/feed.xml?v=1",
      "https://give.example/huong-dan/feed.xml/?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/chien-dich/FEED.XML",
      "https://give.example/Chien-Dich/feed.xml",
      "https://give.example/chien-dich/feed.xml/extra",
      "https://give.example/chien-dich/feed.xml-other",
      "https://give.example/chien-dich/feedxxml",
      "https://give.example/chien-dich/xay-truong-ban-may/feed.xml",
      "https://give.example/huong-dan/FEED.XML",
      "https://give.example/Huong-Dan/feed.xml",
      "https://give.example/huong-dan/feed.xml/extra",
      "https://give.example/huong-dan/feed.xml-other",
      "https://give.example/huong-dan/feedxxml",
      "https://give.example/huong-dan/kiem-tra-tu-thien/feed.xml",
      "https://give.example/quan-ly/feed.xml",
      "https://give.example/admin/feed.xml",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /chien-dich/feed.json and /huong-dan/feed.json routes while keeping mixed-case, suffixes, and nested paths matched (DOS/Give#1558)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/chien-dich/feed.json",
      "https://give.example/chien-dich/feed.json/",
      "https://give.example/chien-dich/feed.json?v=1",
      "https://give.example/chien-dich/feed.json/?v=1",
      "https://give.example/huong-dan/feed.json",
      "https://give.example/huong-dan/feed.json/",
      "https://give.example/huong-dan/feed.json?v=1",
      "https://give.example/huong-dan/feed.json/?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/chien-dich/FEED.JSON",
      "https://give.example/Chien-Dich/feed.json",
      "https://give.example/chien-dich/feed.json/extra",
      "https://give.example/chien-dich/feed.json-other",
      "https://give.example/chien-dich/feedxjson",
      "https://give.example/chien-dich/xay-truong-ban-may/feed.json",
      "https://give.example/huong-dan/FEED.JSON",
      "https://give.example/Huong-Dan/feed.json",
      "https://give.example/huong-dan/feed.json/extra",
      "https://give.example/huong-dan/feed.json-other",
      "https://give.example/huong-dan/feedxjson",
      "https://give.example/huong-dan/kiem-tra-tu-thien/feed.json",
      "https://give.example/quan-ly/feed.json",
      "https://give.example/admin/feed.json",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /manifest.webmanifest, /icon, /icon-512, /icon-512-maskable, and /apple-icon routes while keeping mixed-case, suffixes, and nested paths matched (DOS/Give#1525, DOS/Give#1563)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/manifest.webmanifest",
      "https://give.example/manifest.webmanifest/",
      "https://give.example/manifest.webmanifest?v=1",
      "https://give.example/manifest.webmanifest/?v=1",
      "https://give.example/icon",
      "https://give.example/icon/",
      "https://give.example/icon?a1b2c3d4",
      "https://give.example/icon/?a1b2c3d4",
      "https://give.example/icon-512",
      "https://give.example/icon-512/",
      "https://give.example/icon-512?a1b2c3d4",
      "https://give.example/icon-512/?a1b2c3d4",
      "https://give.example/icon-512-maskable",
      "https://give.example/icon-512-maskable/",
      "https://give.example/icon-512-maskable?a1b2c3d4",
      "https://give.example/icon-512-maskable/?a1b2c3d4",
      "https://give.example/apple-icon",
      "https://give.example/apple-icon/",
      "https://give.example/apple-icon?a1b2c3d4",
      "https://give.example/apple-icon/?a1b2c3d4",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/MANIFEST.WEBMANIFEST",
      "https://give.example/Manifest.webmanifest",
      "https://give.example/manifest.webmanifest/extra",
      "https://give.example/manifest.webmanifest-other",
      "https://give.example/manifestxwebmanifest",
      "https://give.example/quan-ly/manifest.webmanifest",
      "https://give.example/admin/manifest.webmanifest",
      "https://give.example/ICON",
      "https://give.example/Icon",
      "https://give.example/icon/extra",
      "https://give.example/icon-other",
      "https://give.example/icons",
      "https://give.example/quan-ly/icon",
      "https://give.example/ICON-512",
      "https://give.example/Icon-512",
      "https://give.example/icon-512/extra",
      "https://give.example/icon-512-other",
      "https://give.example/icon-512-maskable/extra",
      "https://give.example/icon-512-maskable-other",
      "https://give.example/ICON-512-MASKABLE",
      "https://give.example/Icon-512-Maskable",
      "https://give.example/icon-maskable",
      "https://give.example/quan-ly/icon-512",
      "https://give.example/admin/icon-512-maskable",
      "https://give.example/APPLE-ICON",
      "https://give.example/Apple-Icon",
      "https://give.example/apple-icon/extra",
      "https://give.example/apple-icon-other",
      "https://give.example/apple-icons",
      "https://give.example/admin/apple-icon",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /.well-known/security.txt and /opensearch.xml routes while keeping mixed-case, suffixes, and nested paths matched (DOS/Give#1590)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/.well-known/security.txt",
      "https://give.example/.well-known/security.txt/",
      "https://give.example/.well-known/security.txt?v=1",
      "https://give.example/.well-known/security.txt/?v=1",
      "https://give.example/opensearch.xml",
      "https://give.example/opensearch.xml/",
      "https://give.example/opensearch.xml?v=1",
      "https://give.example/opensearch.xml/?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/.WELL-KNOWN/security.txt",
      "https://give.example/.well-known/SECURITY.TXT",
      "https://give.example/.well-known/security.txt/extra",
      "https://give.example/.well-known/security.txt-other",
      "https://give.example/.well-known/securityxtxt",
      "https://give.example/.well-known/other",
      "https://give.example/admin/.well-known/security.txt",
      "https://give.example/OPENSEARCH.XML",
      "https://give.example/Opensearch.xml",
      "https://give.example/opensearch.xml/extra",
      "https://give.example/opensearch.xml-other",
      "https://give.example/opensearchxxml",
      "https://give.example/quan-ly/opensearch.xml",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /to-chuc/export and /to-chuc/organizers.json routes while keeping mixed-case, suffixes, and nested paths matched (DOS/Give#1602)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/to-chuc/export",
      "https://give.example/to-chuc/export/",
      "https://give.example/to-chuc/export?v=1",
      "https://give.example/to-chuc/export/?v=1",
      "https://give.example/to-chuc/organizers.json",
      "https://give.example/to-chuc/organizers.json/",
      "https://give.example/to-chuc/organizers.json?v=1",
      "https://give.example/to-chuc/organizers.json/?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/to-chuc",
      "https://give.example/To-Chuc/export",
      "https://give.example/to-chuc/EXPORT",
      "https://give.example/to-chuc/export/extra",
      "https://give.example/to-chuc/export-other",
      "https://give.example/To-Chuc/organizers.json",
      "https://give.example/to-chuc/ORGANIZERS.JSON",
      "https://give.example/to-chuc/organizers.json/extra",
      "https://give.example/to-chuc/organizers.json-other",
      "https://give.example/to-chuc/organizersxjson",
      "https://give.example/quan-ly/organizers.json",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /chien-dich/[slug]/sao-ke/ledger.json and /u/[handle]/dossier.json routes while keeping mixed-case, suffixes, and nested paths matched (DOS/Give#1614)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/ledger.json",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/ledger.json/",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/ledger.json?filter=out",
      "https://give.example/u/quy-ban-may/dossier.json",
      "https://give.example/u/quy-ban-may/dossier.json/",
      "https://give.example/u/quy-ban-may/dossier.json?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/chien-dich/Xay-Truong-Ban-May/sao-ke/ledger.json",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/LEDGER.JSON",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/ledger.json/extra",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/ledger.json-other",
      "https://give.example/chien-dich/xay-truong-ban-may/sao-ke/ledgerxjson",
      "https://give.example/u/Quy-Ban-May/dossier.json",
      "https://give.example/u/quy-ban-may/DOSSIER.JSON",
      "https://give.example/u/quy-ban-may/dossier.json/extra",
      "https://give.example/u/quy-ban-may/dossier.json-other",
      "https://give.example/u/quy-ban-may/dossierxjson",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /danh-muc/[slug]/feed.(xml|json) routes while keeping wildcards, mixed-case, suffixes, and nested paths matched (DOS/Give#1626)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/danh-muc/giao-duc/feed.xml",
      "https://give.example/danh-muc/giao-duc/feed.xml/",
      "https://give.example/danh-muc/giao-duc/feed.xml?v=1",
      "https://give.example/danh-muc/giao-duc/feed.xml/?v=1",
      "https://give.example/danh-muc/y-te-2026/feed.json",
      "https://give.example/danh-muc/y-te-2026/feed.json/",
      "https://give.example/danh-muc/y-te-2026/feed.json?v=1",
      "https://give.example/danh-muc/y-te-2026/feed.json/?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/danh-muc/feed.xml",
      "https://give.example/danh-muc/feed.json",
      "https://give.example/danh-muc/*/feed.xml",
      "https://give.example/danh-muc/%2A/feed.json",
      "https://give.example/danh-muc/%252A/feed.xml",
      "https://give.example/danh-muc/Giao-Duc/feed.xml",
      "https://give.example/danh-muc/giao-duc/FEED.XML",
      "https://give.example/danh-muc/giao-duc/feed.xml/extra",
      "https://give.example/danh-muc/giao-duc/feed.xml-other",
      "https://give.example/danh-muc/giao-duc/feedxxml",
      "https://give.example/danh-muc/giao-duc/sub/feed.xml",
      "https://give.example/danh-muc/Giao-Duc/feed.json",
      "https://give.example/danh-muc/giao-duc/FEED.JSON",
      "https://give.example/danh-muc/giao-duc/feed.json/extra",
      "https://give.example/danh-muc/giao-duc/feed.json-other",
      "https://give.example/danh-muc/giao-duc/feedxjson",
      "https://give.example/danh-muc/giao-duc/sub/feed.json",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /api/embed/[slug]/live routes from session refresh middleware (DOS/Give#1777)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/api/embed/xay-truong-ban-may/live",
      "https://give.example/api/embed/xay-truong-ban-may/live/",
      "https://give.example/api/embed/xay-truong-ban-may/live?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/api/embed/Xay-Truong/live",
      "https://give.example/api/embed/xay-truong/live/extra",
      "https://give.example/api/embed/live",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })

  it("excludes ONLY exact lowercase /chien-dich/[slug]/cap-nhat/feed.(xml|json) routes while keeping wildcards, mixed-case, suffixes, and nested paths matched (DOS/Give#1803)", async () => {
    ;(globalThis as { AsyncLocalStorage?: typeof AsyncLocalStorage }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server")

    for (const excludedUrl of [
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml/",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml?v=1",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml/?v=1",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.json",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.json/",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.json?v=1",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.json/?v=1",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: excludedUrl }), `expected excluded: ${excludedUrl}`).toBe(
        false
      )
    }

    for (const matchedUrl of [
      "https://give.example/chien-dich/cap-nhat/feed.xml",
      "https://give.example/chien-dich/cap-nhat/feed.json",
      "https://give.example/chien-dich/*/cap-nhat/feed.xml",
      "https://give.example/chien-dich/%2A/cap-nhat/feed.json",
      "https://give.example/chien-dich/%252A/cap-nhat/feed.xml",
      "https://give.example/chien-dich/Xay-Truong/cap-nhat/feed.xml",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/FEED.XML",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml/extra",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.xml-other",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feedxxml",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/sub/feed.xml",
      "https://give.example/chien-dich/Xay-Truong/cap-nhat/feed.json",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/FEED.JSON",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.json/extra",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feed.json-other",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/feedxjson",
      "https://give.example/chien-dich/xay-truong-ban-may/cap-nhat/sub/feed.json",
    ]) {
      expect(unstable_doesMiddlewareMatch({ config, url: matchedUrl }), `expected matched: ${matchedUrl}`).toBe(true)
    }
  })
})
