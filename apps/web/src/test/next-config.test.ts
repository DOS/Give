import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match"
import { describe, expect, it } from "vitest"

import nextConfig from "../../next.config"

/** A glob as Next's localPatterns use it ("**" spans segments, "*" one segment). */
function globToRegExp(glob: string): RegExp {
  const source = glob
    .split("**")
    .map((part) =>
      part
        .split("*")
        .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join("[^/]*")
    )
    .join(".*")
  return new RegExp(`^${source}$`)
}

const patterns = (nextConfig.images?.localPatterns ?? []).map((p) => globToRegExp(p.pathname ?? "**"))
const optimizable = (path: string) => patterns.some((re) => re.test(path))

/** Resolves all headers Next.js applies to `pathname` in rule order (later matching rules override by key). */
async function resolveHeadersForPath(pathname: string): Promise<Map<string, string>> {
  const rules = (await nextConfig.headers?.()) ?? []
  const resolved = new Map<string, string>()
  for (const rule of rules) {
    const matcher = getPathMatch(rule.source)
    if (matcher(pathname)) {
      for (const header of rule.headers) {
        resolved.set(header.key.toLowerCase(), header.value)
      }
    }
  }
  return resolved
}

describe("image optimizer allow-list", () => {
  it("optimizes public covers and local demo covers only, never evidence (its cache would outlive a staff hide, DOS/Give#58 & #671)", () => {
    const uuid = "22222222-2222-4222-8222-222222222222"
    expect(optimizable(`/media/public/campaigns/${uuid}/${uuid}.webp`)).toBe(true)
    expect(optimizable("/images/demo/nuoc-sach-ban-may.jpg")).toBe(true)
    expect(optimizable("/images/other/foo.jpg")).toBe(false)
    expect(optimizable(`/media/public/evidence/${uuid}/${uuid}/${uuid}.webp`)).toBe(false)
    expect(optimizable(`/media/evidence/${uuid}/${uuid}/${uuid}.webp`)).toBe(false)
    expect(optimizable(`/media/private/campaigns/${uuid}/${uuid}.webp`)).toBe(false)
  })
})

describe("response headers", () => {
  const EXPECTED_PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=(), usb=()"

  it("enforces X-Frame-Options: DENY, CSP frame-ancestors 'none', and Permissions-Policy on non-embed routes while preserving /embed/* framing (DOS/Give#335 & #1163)", async () => {
    const rules = (await nextConfig.headers?.()) ?? []
    const globalIdx = rules.findIndex((r) => r.source === "/((?!embed(?:/|$)).*)")
    const embedIdx = rules.findIndex((r) => r.source === "/embed/:path*")
    expect(globalIdx).toBeGreaterThanOrEqual(0)
    expect(embedIdx).toBeGreaterThan(globalIdx)

    const liveEmbedHeaders = await resolveHeadersForPath("/embed/xay-truong-ban-may/live")
    expect(liveEmbedHeaders.get("content-security-policy")).toBe("frame-ancestors *")
    expect(liveEmbedHeaders.get("x-frame-options")).toBeUndefined()
    expect(liveEmbedHeaders.get("x-robots-tag")).toBe("noindex, nofollow")

    const badgeSvgHeaders = await resolveHeadersForPath("/embed/xay-truong-ban-may/badge.svg")
    expect(badgeSvgHeaders.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'")
    expect(badgeSvgHeaders.get("x-content-type-options")).toBe("nosniff")
    expect(badgeSvgHeaders.get("x-frame-options")).toBeUndefined()

    const doiUngEmbedHeaders = await resolveHeadersForPath("/embed/doi-ung/xay-truong-ban-may")
    expect(doiUngEmbedHeaders.get("content-security-policy")).toBe("frame-ancestors *")
    expect(doiUngEmbedHeaders.get("x-robots-tag")).toBeUndefined()

    for (const path of [
      "/",
      "/chien-dich/abc",
      "/chien-dich/embed",
      "/quan-ly",
      "/me",
      "/admin",
      "/donations/GV123",
      "/invites/tok123",
      "/embedded",
      "/llms.txt",
      "/llms-full.txt",
      "/chien-dich/feed.xml",
      "/chien-dich/feed.json",
      "/huong-dan/feed.xml",
      "/huong-dan/feed.json",
      "/danh-muc/giao-duc/feed.xml",
      "/danh-muc/giao-duc/feed.json",
      "/manifest.webmanifest",
      "/icon",
      "/icon-512",
      "/icon-512-maskable",
      "/apple-icon",
    ]) {
      const headers = await resolveHeadersForPath(path)
      expect(headers.get("x-frame-options"), path).toBe("DENY")
      expect(headers.get("x-content-type-options"), path).toBe("nosniff")
      expect(headers.get("content-security-policy"), path).toBe("frame-ancestors 'none'")
      expect(headers.get("permissions-policy"), path).toBe(EXPECTED_PERMISSIONS_POLICY)
    }

    for (const embedPath of ["/embed", "/embed/", "/embed/abc", "/embed/abc/nested"]) {
      const headers = await resolveHeadersForPath(embedPath)
      expect(headers.get("x-frame-options"), embedPath).toBeUndefined()
      expect(headers.get("content-security-policy"), embedPath).toBe("frame-ancestors *")
      expect(headers.get("permissions-policy"), embedPath).toBe(EXPECTED_PERMISSIONS_POLICY)
      expect(headers.get("x-content-type-options"), embedPath).toBe("nosniff")
      expect(headers.get("referrer-policy"), embedPath).toBe("strict-origin-when-cross-origin")
    }

    // Next.js pathToRegexp defaults to case-insensitive matching; proxy.ts explicitly
    // rejects mixed-case /Embed/* and /EMBED with 404 + X-Frame-Options: DENY.
    for (const mixedCaseEmbed of ["/Embed/abc", "/EMBED"]) {
      const headers = await resolveHeadersForPath(mixedCaseEmbed)
      expect(headers.get("x-frame-options"), mixedCaseEmbed).toBeUndefined()
      expect(headers.get("permissions-policy"), mixedCaseEmbed).toBe(EXPECTED_PERMISSIONS_POLICY)
    }

    // /media/* keeps its stricter sandbox CSP combined with frame-ancestors 'none'
    // so Next.js config headers never shadow the route handler's default-src 'none'.
    for (const mediaPath of [
      "/media/public/campaigns/1/1.webp",
      "/media/private/campaigns/1/1.webp",
      "/media/public/evidence/1/1/1.webp",
    ]) {
      const headers = await resolveHeadersForPath(mediaPath)
      expect(headers.get("content-security-policy"), mediaPath).toBe("default-src 'none'; frame-ancestors 'none'")
      expect(headers.get("x-frame-options"), mediaPath).toBe("DENY")
      expect(headers.get("permissions-policy"), mediaPath).toBe(EXPECTED_PERMISSIONS_POLICY)
    }
  })

  it("strips Referer and disables caching on /donations/* after the site-wide defaults (DOS/Give#50)", async () => {
    const rules = (await nextConfig.headers?.()) ?? []
    const globalIdx = rules.findIndex((r) => r.source === "/((?!embed(?:/|$)).*)")
    const donationsIdx = rules.findIndex((r) => r.source === "/donations/:path*")
    expect(globalIdx).toBeGreaterThanOrEqual(0)
    expect(donationsIdx).toBeGreaterThan(globalIdx)
    expect(rules[donationsIdx]?.headers).toEqual(
      expect.arrayContaining([
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "private, no-store" },
      ])
    )
    const resolved = await resolveHeadersForPath("/donations/GV123")
    expect(resolved.get("x-frame-options")).toBe("DENY")
    expect(resolved.get("referrer-policy")).toBe("no-referrer")
    expect(resolved.get("cache-control")).toBe("private, no-store")
  })

  it("strips Referer, disables caching, and sets noindex on /invites/* after the site-wide defaults (DOS/Give#253)", async () => {
    const rules = (await nextConfig.headers?.()) ?? []
    const globalIdx = rules.findIndex((r) => r.source === "/((?!embed(?:/|$)).*)")
    const invitesIdx = rules.findIndex((r) => r.source === "/invites/:path*")
    expect(globalIdx).toBeGreaterThanOrEqual(0)
    expect(invitesIdx).toBeGreaterThan(globalIdx)
    expect(rules[invitesIdx]?.headers).toEqual(
      expect.arrayContaining([
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "private, no-store" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ])
    )
    const resolved = await resolveHeadersForPath("/invites/tok123")
    expect(resolved.get("x-frame-options")).toBe("DENY")
    expect(resolved.get("x-robots-tag")).toBe("noindex, nofollow")
  })

  it("strips Referer, disables caching, and sets noindex on /email/* after the site-wide defaults (DOS/Give#1178)", async () => {
    for (const emailPath of ["/email/confirm", "/email/unsubscribe"]) {
      const resolved = await resolveHeadersForPath(emailPath)
      expect(resolved.get("x-frame-options"), emailPath).toBe("DENY")
      expect(resolved.get("referrer-policy"), emailPath).toBe("no-referrer")
      expect(resolved.get("cache-control"), emailPath).toBe("private, no-store")
      expect(resolved.get("x-robots-tag"), emailPath).toBe("noindex, nofollow")
    }
  })

  it('serves Speculation-Rules: "/api/speculation-rules" ONLY on public HTML routes and omits it on private, API, embed, static, OG, and export routes (DOS/Give#1045)', async () => {
    for (const publicHtmlPath of [
      "/",
      "/chien-dich",
      "/chien-dich/test-slug",
      "/chien-dich/test-slug/sao-ke",
      "/chien-dich/test-slug/cap-nhat",
      "/chien-dich/test-slug/ap-phich",
      "/danh-muc",
      "/danh-muc/giao-duc",
      "/trai-nghiem",
      "/trai-nghiem/bua-com-vung-cao",
      "/kiem-tra",
      "/kiem-tra-sao-ke",
      "/minh-bach",
      "/to-chuc",
      "/u/test-handle",
      "/doanh-nghiep",
      "/don-vi-to-chuc",
      "/nha-sang-tao",
      "/du-toan",
      "/du-toan-goi-von",
      "/de-xuat-csr",
      "/tro-ly",
      "/tao-poster-qr",
      "/nghi-dinh-93",
      "/huong-dan",
      "/gioi-thieu",
      "/dieu-khoan",
      "/bao-mat",
      "/lien-he",
      "/embedded",
    ]) {
      const resolved = await resolveHeadersForPath(publicHtmlPath)
      expect(resolved.get("speculation-rules"), publicHtmlPath).toBe('"/api/speculation-rules"')
    }

    for (const excludedPath of [
      "/api",
      "/api/speculation-rules",
      "/api/speculation-rules/",
      "/api/analytics/event",
      "/embed",
      "/embed/",
      "/embed/test",
      "/Embed/test",
      "/EMBED",
      "/admin",
      "/admin/campaigns",
      "/quan-ly",
      "/quan-ly/chien-dich",
      "/me",
      "/me/campaigns",
      "/auth",
      "/auth/login",
      "/donations",
      "/donations/GV123",
      "/invites",
      "/invites/tok",
      "/plans",
      "/plans/stop",
      "/email",
      "/email/unsubscribe",
      "/media",
      "/media/public/campaigns/1/1.webp",
      "/images/demo/nuoc-sach-ban-may.jpg",
      "/tao-chien-dich",
      "/tao-chien-dich/buoc-2",
      "/start",
      "/start/step-2",
      "/_next/static/chunks/app.js",
      "/_next/image",
      "/favicon.ico",
      "/robots.txt",
      "/sitemap.xml",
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
      "/llms.txt",
      "/llms.txt/",
      "/llms-full.txt",
      "/llms-full.txt/",
      "/chien-dich/feed.xml",
      "/chien-dich/feed.xml/",
      "/chien-dich/feed.json",
      "/chien-dich/feed.json/",
      "/huong-dan/feed.xml",
      "/huong-dan/feed.xml/",
      "/huong-dan/feed.json",
      "/huong-dan/feed.json/",
      "/danh-muc/giao-duc/feed.xml",
      "/danh-muc/giao-duc/feed.xml/",
      "/danh-muc/giao-duc/feed.json",
      "/danh-muc/giao-duc/feed.json/",
      "/chien-dich/test-slug/cap-nhat/feed.xml",
      "/chien-dich/test-slug/cap-nhat/feed.xml/",
      "/chien-dich/test-slug/cap-nhat/feed.json",
      "/chien-dich/test-slug/cap-nhat/feed.json/",
      "/opengraph-image",
      "/minh-bach/opengraph-image",
      "/trai-nghiem/opengraph-image",
      "/chien-dich/test-slug/opengraph-image",
      "/danh-muc/giao-duc/opengraph-image",
      "/u/test-handle/opengraph-image",
      "/minh-bach/export",
      "/minh-bach/export/",
      "/minh-bach/ledger.json",
      "/minh-bach/ledger.json/",
      "/chien-dich/test-slug/sao-ke/export",
      "/chien-dich/test-slug/sao-ke/export/",
      "/chien-dich/test-slug/bao-cao/export",
      "/chien-dich/test-slug/bao-cao/export/",
      "/u/test-handle/ledger.csv",
      "/u/test-handle/ledger.csv/",
    ]) {
      const resolved = await resolveHeadersForPath(excludedPath)
      expect(resolved.get("speculation-rules"), excludedPath).toBeUndefined()
    }
  })
})

/** Simulates Next.js redirect resolution: returns the first matching rule with interpolated destination. */
async function resolveRedirectForPath(
  pathname: string
): Promise<{ destination: string; statusCode?: number; permanent?: boolean } | null> {
  const rules = (await nextConfig.redirects?.()) ?? []
  for (const rule of rules) {
    const matcher = getPathMatch(rule.source)
    const params = matcher(pathname)
    if (!params) continue
    let destination = rule.destination
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === "string") {
        destination = destination.replaceAll(`:${key}`, value)
      }
    }
    return {
      destination,
      statusCode: "statusCode" in rule ? rule.statusCode : undefined,
      permanent: "permanent" in rule ? rule.permanent : undefined,
    }
  }
  return null
}

describe("permanent HTTP 301 redirects from legacy English public routes (DOS/Give#537)", () => {
  it("uses explicit statusCode: 301 on every redirect entry", async () => {
    const rules = (await nextConfig.redirects?.()) ?? []
    expect(rules.length).toBe(53)
    for (const rule of rules) {
      expect("statusCode" in rule ? rule.statusCode : undefined, rule.source).toBe(301)
      expect("permanent" in rule ? rule.permanent : undefined, rule.source).toBeUndefined()
    }
  })

  it.each([
    ["/campaigns", "/chien-dich"],
    ["/kham-pha", "/chien-dich"],
    ["/explore", "/chien-dich"],
    ["/campaigns/xay-truong-ban-may", "/chien-dich/xay-truong-ban-may"],
    ["/campaigns/xay-truong-ban-may/statement", "/chien-dich/xay-truong-ban-may/sao-ke"],
    ["/campaigns/xay-truong-ban-may/statement/export", "/chien-dich/xay-truong-ban-may/sao-ke/export"],
    ["/campaigns/xay-truong-ban-may/report", "/chien-dich/xay-truong-ban-may/bao-cao"],
    ["/campaigns/xay-truong-ban-may/updates", "/chien-dich/xay-truong-ban-may/cap-nhat"],
    ["/campaigns/xay-truong-ban-may/poster", "/chien-dich/xay-truong-ban-may/ap-phich"],
    ["/campaigns/xay-truong-ban-may/pledge", "/chien-dich/xay-truong-ban-may/dong-hanh"],
    ["/campaigns/xay-truong-ban-may/opengraph-image", "/chien-dich/xay-truong-ban-may/opengraph-image"],
    ["/categories", "/danh-muc"],
    ["/categories/giao-duc", "/danh-muc/giao-duc"],
    ["/organizers", "/to-chuc"],
    ["/transparency", "/minh-bach"],
    ["/transparency/export", "/minh-bach/export"],
    ["/transparency/ledger.json", "/minh-bach/ledger.json"],
    ["/transparency/opengraph-image", "/minh-bach/opengraph-image"],
    ["/start", "/tao-chien-dich"],
    ["/for-sponsors", "/doanh-nghiep"],
    ["/for-sponsors/opengraph-image", "/doanh-nghiep/opengraph-image"],
    ["/for-organizers", "/don-vi-to-chuc"],
    ["/for-organizers/opengraph-image", "/don-vi-to-chuc/opengraph-image"],
    ["/demo", "/trai-nghiem"],
    ["/demo/opengraph-image", "/trai-nghiem/opengraph-image"],
    ["/demo/statement-checker", "/kiem-tra-sao-ke"],
    ["/demo/statement-checker/opengraph-image", "/kiem-tra-sao-ke/opengraph-image"],
    ["/about", "/gioi-thieu"],
    ["/terms", "/dieu-khoan"],
    ["/dieu-khoan-su-dung", "/dieu-khoan"],
    ["/privacy", "/bao-mat"],
    ["/quyen-rieng-tu", "/bao-mat"],
    ["/chinh-sach-bao-mat", "/bao-mat"],
    ["/contact", "/lien-he"],
    ["/decree-93", "/nghi-dinh-93"],
    ["/nd-93", "/nghi-dinh-93"],
    ["/kiem-tra-ai/opengraph-image", "/kiem-tra/opengraph-image"],
    ["/ai-check", "/kiem-tra"],
    ["/scam-check", "/kiem-tra"],
    ["/check", "/kiem-tra"],
    ["/budget-planner", "/du-toan"],
    ["/budget", "/du-toan"],
    ["/csr-proposal", "/de-xuat-csr"],
    ["/sponsor-proposal", "/de-xuat-csr"],
    ["/assistant", "/tro-ly"],
    ["/ai-assistant", "/tro-ly"],
    ["/chat", "/tro-ly"],
    ["/qr-poster", "/tao-poster-qr"],
    ["/poster-qr", "/tao-poster-qr"],
    ["/vietqr-poster", "/tao-poster-qr"],
    ["/ve-give", "/gioi-thieu"],
    ["/sao-ke", "/minh-bach"],
    ["/dong-hanh", "/doanh-nghiep"],
  ])("redirects %s → %s with HTTP 301 without shadowing", async (source, expectedDestination) => {
    const match = await resolveRedirectForPath(source)
    expect(match, source).toEqual({
      destination: expectedDestination,
      statusCode: 301,
      permanent: undefined,
    })
  })

  it("never redirects canonical Vietnamese routes or preserved routes (/u/*, /me/*, /admin/*, /embed/*, /api/*)", async () => {
    for (const preserved of [
      "/",
      "/chien-dich",
      "/chien-dich/xay-truong-ban-may",
      "/chien-dich/xay-truong-ban-may/sao-ke",
      "/chien-dich/xay-truong-ban-may/sao-ke/export",
      "/chien-dich/xay-truong-ban-may/bao-cao",
      "/chien-dich/xay-truong-ban-may/cap-nhat",
      "/chien-dich/xay-truong-ban-may/ap-phich",
      "/chien-dich/xay-truong-ban-may/dong-hanh",
      "/danh-muc",
      "/danh-muc/giao-duc",
      "/to-chuc",
      "/minh-bach",
      "/minh-bach/export",
      "/minh-bach/ledger.json",
      "/tao-chien-dich",
      "/doanh-nghiep",
      "/don-vi-to-chuc",
      "/trai-nghiem",
      "/kiem-tra-sao-ke",
      "/nghi-dinh-93",
      "/nghi-dinh-93/opengraph-image",
      "/huong-dan",
      "/kiem-tra",
      "/kiem-tra/opengraph-image",
      "/du-toan",
      "/du-toan/opengraph-image",
      "/de-xuat-csr",
      "/de-xuat-csr/opengraph-image",
      "/tro-ly",
      "/tro-ly/opengraph-image",
      "/tao-poster-qr",
      "/tao-poster-qr/opengraph-image",
      "/gioi-thieu",
      "/gioi-thieu/opengraph-image",
      "/dieu-khoan",
      "/bao-mat",
      "/lien-he",
      "/quyen-rieng-tu/nested",
      "/chinh-sach-bao-mat/nested",
      "/dieu-khoan-su-dung/nested",
      "/u/quy-ban-may",
      "/u/quy-ban-may/report",
      "/u/quy-ban-may/ledger.csv",
      "/u/quy-ban-may/opengraph-image",
      "/u/dong-hanh",
      "/u/sao-ke",
      "/u/quyen-rieng-tu",
      "/u/chinh-sach-bao-mat",
      "/u/dieu-khoan-su-dung",
      "/embed/xay-truong-ban-may",
      "/quan-ly",
      "/quan-ly/chien-dich",
      "/quan-ly/chien-dich/123",
      "/me/campaigns",
      "/me/campaigns/123",
      "/admin",
      "/api/analytics/event",
      "/auth/login",
      "/donations/GV123",
      "/invites/tok123",
      "/plans/stop",
      "/email/unsubscribe",
      "/manifest.webmanifest",
      "/icon",
      "/icon-512",
      "/icon-512-maskable",
      "/apple-icon",
    ]) {
      expect(await resolveRedirectForPath(preserved), preserved).toBeNull()
    }
  })
})
