import { describe, expect, it } from "vitest"

import {
  buildPublicSpeculationRules,
  PUBLIC_SPECULATION_ALLOWLIST,
  PUBLIC_SPECULATION_EXCLUDED_HREFS,
  PUBLIC_SPECULATION_EXCLUDED_SELECTORS,
  SPECULATION_RULES_CACHE_CONTROL,
  SPECULATION_RULES_CONTENT_TYPE,
  SPECULATION_RULES_ENDPOINT,
  SPECULATION_RULES_HEADER_VALUE,
} from "@/lib/speculation-rules"

const ORIGIN = "https://give.vn"
const RULESET_BASE_URL = `${ORIGIN}${SPECULATION_RULES_ENDPOINT}`

function matchesHrefRule(hrefPathAndQuery: string, baseUrl: string = RULESET_BASE_URL): boolean {
  const url = new URL(hrefPathAndQuery, ORIGIN).toString()
  const allowed = PUBLIC_SPECULATION_ALLOWLIST.some((pattern) => new URLPattern(pattern, baseUrl).test(url))
  const excluded = PUBLIC_SPECULATION_EXCLUDED_HREFS.some((pattern) => new URLPattern(pattern, baseUrl).test(url))
  return allowed && !excluded
}

describe("speculation-rules (DOS/Give#758 & DOS/Give#1045)", () => {
  it("exports spec-compliant external ruleset header, MIME type, and cache constants", () => {
    expect(SPECULATION_RULES_ENDPOINT).toBe("/api/speculation-rules")
    // RFC 8941 Structured Field String must include enclosing literal double quotes.
    expect(SPECULATION_RULES_HEADER_VALUE).toBe('"/api/speculation-rules"')
    expect(SPECULATION_RULES_CONTENT_TYPE).toBe("application/speculationrules+json; charset=utf-8")
    expect(SPECULATION_RULES_CACHE_CONTROL).toBe("public, max-age=3600, stale-while-revalidate=86400")
  })

  it("builds moderate document prefetch rules ONLY with no aggressive prerender", () => {
    const rules = buildPublicSpeculationRules()
    expect(Object.keys(rules)).toEqual(["prefetch"])
    expect(rules).not.toHaveProperty("prerender")

    expect(rules.prefetch).toHaveLength(1)
    const [rule] = rules.prefetch
    expect(rule.source).toBe("document")
    expect(rule.eagerness).toBe("moderate")
    expect(rule.tag).toBe("give-public-prefetch")
    expect(rule.where.and).toContainEqual({
      not: { selector_matches: PUBLIC_SPECULATION_EXCLUDED_SELECTORS },
    })
  })

  it("uses root-relative patterns that compile identically against both site origin and /api/speculation-rules base URL", () => {
    for (const pattern of PUBLIC_SPECULATION_ALLOWLIST) {
      expect(pattern.startsWith("/"), `allowlist must be root-relative: ${pattern}`).toBe(true)
      expect(() => new URLPattern(pattern, ORIGIN), `allowlist pattern (origin): ${pattern}`).not.toThrow()
      expect(() => new URLPattern(pattern, RULESET_BASE_URL), `allowlist pattern (ruleset): ${pattern}`).not.toThrow()
    }
    for (const pattern of PUBLIC_SPECULATION_EXCLUDED_HREFS) {
      expect(pattern.startsWith("/"), `excluded must be root-relative: ${pattern}`).toBe(true)
      expect(() => new URLPattern(pattern, ORIGIN), `excluded pattern (origin): ${pattern}`).not.toThrow()
      expect(() => new URLPattern(pattern, RULESET_BASE_URL), `excluded pattern (ruleset): ${pattern}`).not.toThrow()
    }
  })

  it("explicitly lists /admin/*, /quan-ly/*, /me/*, /api/*, /auth/*, /embed/*, /start*, and /tao-chien-dich* in not.href_matches", () => {
    const rules = buildPublicSpeculationRules()
    expect(rules.prefetch[0]?.where.and).toContainEqual({
      not: {
        href_matches: expect.arrayContaining([
          "/admin",
          "/admin/*",
          "/quan-ly",
          "/quan-ly/*",
          "/me",
          "/me/*",
          "/api",
          "/api/*",
          "/auth",
          "/auth/*",
          "/embed",
          "/embed/*",
          "/tao-chien-dich",
          "/tao-chien-dich*",
          "/tao-chien-dich/*",
          "/start",
          "/start/*",
          "/u/*/ledger.csv",
          "/u/*/ledger.csv/*",
          "/u/*/report",
          "/u/*/report/*",
          "/llms.txt",
          "/llms.txt/*",
          "/llms-full.txt",
          "/llms-full.txt/*",
          "/manifest.webmanifest",
          "/manifest.webmanifest/*",
          "/.well-known/security.txt",
          "/.well-known/security.txt/*",
          "/opensearch.xml",
          "/opensearch.xml/*",
          "/icon",
          "/icon/*",
          "/icon-512",
          "/icon-512/*",
          "/icon-512-maskable",
          "/icon-512-maskable/*",
          "/apple-icon",
          "/apple-icon/*",
          "/chien-dich/feed.xml",
          "/chien-dich/feed.xml/*",
          "/chien-dich/feed.json",
          "/chien-dich/feed.json/*",
          "/huong-dan/feed.xml",
          "/huong-dan/feed.xml/*",
          "/huong-dan/feed.json",
          "/huong-dan/feed.json/*",
          "/danh-muc/*/feed.xml",
          "/danh-muc/*/feed.xml/*",
          "/danh-muc/*/feed.json",
          "/danh-muc/*/feed.json/*",
          "/to-chuc/export",
          "/to-chuc/export/*",
          "/to-chuc/organizers.json",
          "/to-chuc/organizers.json/*",
        ]),
      },
    })
  })

  it.each([
    "/",
    "/chien-dich",
    "/chien-dich?type=give&category=giao-duc",
    "/chien-dich/xay-truong-ban-may",
    "/chien-dich/xay-truong-ban-may/sao-ke",
    "/chien-dich/xay-truong-ban-may/cap-nhat",
    "/danh-muc",
    "/danh-muc/giao-duc",
    "/to-chuc",
    "/u/quy-ban-may",
    "/minh-bach",
    "/kiem-tra-sao-ke",
    "/kiem-tra",
    "/trai-nghiem",
    "/trai-nghiem/bua-com-vung-cao",
    "/trai-nghiem/nuoc-sach-ban-may",
    "/nha-sang-tao",
    "/du-toan-goi-von",
    "/bao-mat",
    "/dieu-khoan",
    "/gioi-thieu",
    "/nghi-dinh-93",
    "/huong-dan",
    "/huong-dan/goi-von-cong-dong",
    "/huong-dan/nguoi-ung-ho-goi-von",
    "/huong-dan/kiem-tra-tu-thien",
    "/huong-dan/gay-quy-nghi-dinh-93",
    "/huong-dan/sao-ke-cong-khai",
    "/huong-dan/tai-tro-doi-ung-csr",
    "/huong-dan/ung-ho-an-toan",
    "/huong-dan/tao-chien-dich-minh-bach",
    "/huong-dan/lap-du-toan-giai-ngan",
    "/huong-dan/tao-poster-vietqr",
  ])("allows conservative prefetch on public read-only route %s", (href) => {
    expect(matchesHrefRule(href, RULESET_BASE_URL)).toBe(true)
    expect(matchesHrefRule(href, ORIGIN)).toBe(true)
  })

  it.each([
    "/admin",
    "/admin/campaigns",
    "/quan-ly",
    "/quan-ly/dong-gop",
    "/me",
    "/me/contributions",
    "/api",
    "/api/speculation-rules",
    "/api/analytics/event",
    "/auth",
    "/auth/login?return_path=%2Fchien-dich",
    "/auth/logout",
    "/embed",
    "/embed/xay-truong-ban-may",
    "/tao-chien-dich",
    "/tao-chien-dich?type=give",
    "/tao-chien-dich/buoc-2",
    "/start",
    "/start/step-2",
    "/donations/GVA7K3M9P",
    "/invites/single-use-secret",
    "/plans/stop-token",
    "/email/unsubscribe",
    "/media/private/campaigns/123/cover.webp",
    "/u/quy-ban-may/ledger.csv",
    "/u/quy-ban-may/ledger.csv?year=2026",
    "/u/quy-ban-may/ledger.csv/2026",
    "/u/quy-ban-may/report",
    "/u/quy-ban-may/report/export",
    "/minh-bach/export",
    "/minh-bach/ledger.json",
    "/to-chuc/export",
    "/to-chuc/export/",
    "/to-chuc/export?v=1",
    "/to-chuc/export/extra",
    "/to-chuc/organizers.json",
    "/to-chuc/organizers.json/",
    "/to-chuc/organizers.json?v=1",
    "/to-chuc/organizers.json/extra",
    "/llms.txt",
    "/llms.txt/",
    "/llms.txt?v=1",
    "/llms-full.txt",
    "/llms-full.txt/",
    "/llms-full.txt?v=1",
    "/manifest.webmanifest",
    "/manifest.webmanifest/",
    "/manifest.webmanifest?v=1",
    "/.well-known/security.txt",
    "/.well-known/security.txt/",
    "/.well-known/security.txt?v=1",
    "/opensearch.xml",
    "/opensearch.xml/",
    "/opensearch.xml?v=1",
    "/icon",
    "/icon/",
    "/icon?a1b2c3d4",
    "/icon-512",
    "/icon-512/",
    "/icon-512?a1b2c3d4",
    "/icon-512-maskable",
    "/icon-512-maskable/",
    "/icon-512-maskable?a1b2c3d4",
    "/apple-icon",
    "/apple-icon/",
    "/apple-icon?a1b2c3d4",
    "/chien-dich/feed.xml",
    "/chien-dich/feed.xml/",
    "/chien-dich/feed.xml?v=1",
    "/chien-dich/feed.json",
    "/chien-dich/feed.json/",
    "/chien-dich/feed.json?v=1",
    "/huong-dan/feed.xml",
    "/huong-dan/feed.xml/",
    "/huong-dan/feed.xml?v=1",
    "/huong-dan/feed.json",
    "/huong-dan/feed.json/",
    "/huong-dan/feed.json?v=1",
    "/danh-muc/giao-duc/feed.xml",
    "/danh-muc/giao-duc/feed.xml/",
    "/danh-muc/giao-duc/feed.xml?v=1",
    "/danh-muc/giao-duc/feed.json",
    "/danh-muc/giao-duc/feed.json/",
    "/danh-muc/giao-duc/feed.json?v=1",
    "/chien-dich/xay-truong-ban-may/sao-ke/export",
    "/chien-dich/xay-truong-ban-may/bao-cao",
    "/chien-dich/xay-truong-ban-may/bao-cao/export",
    "/chien-dich/xay-truong-ban-may/dong-hanh",
    "/chien-dich/xay-truong-ban-may/opengraph-image",
    "/trai-nghiem/opengraph-image",
    "/huong-dan/opengraph-image",
    "/huong-dan/goi-von-cong-dong/opengraph-image",
    "/huong-dan/nguoi-ung-ho-goi-von/opengraph-image",
    "/huong-dan/kiem-tra-tu-thien/opengraph-image",
    "/huong-dan/ung-ho-an-toan/opengraph-image",
    "/huong-dan/tao-chien-dich-minh-bach/opengraph-image",
    "/huong-dan/lap-du-toan-giai-ngan/opengraph-image",
    "/huong-dan/tao-poster-vietqr/opengraph-image",
    "/huong-dan/kiem-tra-tu-thien?logout=1",
    "/huong-dan/kiem-tra-tu-thien?action=hide",
    "/huong-dan/kiem-tra-tu-thien?token=secret",
    "/huong-dan/kiem-tra-tu-thien?code=oauth123",
    "/huong-dan/kiem-tra-tu-thien?preview=1",
    "/huong-dan/kiem-tra-tu-thien?show_hidden=1",
    "/?logout=1",
    "/chien-dich/xay-truong-ban-may?logout=1",
    "/chien-dich/xay-truong-ban-may?action=hide",
    "/chien-dich/xay-truong-ban-may?token=secret",
    "/chien-dich/xay-truong-ban-may?code=oauth123",
    "/chien-dich/xay-truong-ban-may?preview=1",
    "/chien-dich/xay-truong-ban-may?show_hidden=1",
    "/chien-dich/xay-truong-ban-may?show_hidden_wishes=1",
  ])("strictly excludes private, mutating, embed, API, export, and action route %s", (href) => {
    expect(matchesHrefRule(href, RULESET_BASE_URL)).toBe(false)
    expect(matchesHrefRule(href, ORIGIN)).toBe(false)
  })
})
