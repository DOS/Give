import { Window } from "happy-dom"
import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildPublicSpeculationRules,
  PUBLIC_SPECULATION_ALLOWLIST,
  PUBLIC_SPECULATION_EXCLUDED_HREFS,
  PUBLIC_SPECULATION_EXCLUDED_SELECTORS,
  SpeculationRules,
} from "@/components/layout/SpeculationRules"
import { EMBED_HEADER } from "@/lib/embed"

const layoutState = vi.hoisted(() => ({
  headers: new Headers(),
}))

vi.mock("next/font/google", () => ({
  Be_Vietnam_Pro: () => ({ variable: "--font-be-vietnam-pro" }),
}))

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => layoutState.headers),
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => null),
}))

vi.mock("@/lib/notices", () => ({
  countUnreadNotices: vi.fn(async () => 0),
  unreadBadge: () => null,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: vi.fn(() => ({})),
}))

vi.mock("@/components/layout/SiteHeader", () => ({
  SiteHeader: () => createElement("header", null, "SiteHeader"),
}))

vi.mock("@/components/layout/SiteFooter", () => ({
  SiteFooter: () => createElement("footer", null, "SiteFooter"),
}))

vi.mock("@/components/layout/RingBoxScroll", () => ({
  RingBoxScroll: () => createElement("div", { "data-ring-box": true }),
}))

const { default: RootLayout } = await import("@/app/layout")

const ORIGIN = "https://give.vn"

function matchesHrefRule(hrefPathAndQuery: string): boolean {
  const url = new URL(hrefPathAndQuery, ORIGIN).toString()
  const allowed = PUBLIC_SPECULATION_ALLOWLIST.some((pattern) => new URLPattern(pattern, ORIGIN).test(url))
  const excluded = PUBLIC_SPECULATION_EXCLUDED_HREFS.some((pattern) => new URLPattern(pattern, ORIGIN).test(url))
  return allowed && !excluded
}

describe("SpeculationRules (DOS/Give#758)", () => {
  beforeEach(() => {
    layoutState.headers = new Headers()
  })

  it("renders a valid <script type='speculationrules'> with moderate prefetch ONLY and no aggressive prerender", () => {
    const html = renderToStaticMarkup(createElement(SpeculationRules))
    const doc = new Window().document
    doc.body.innerHTML = html

    const script = doc.querySelector('script[type="speculationrules"]')
    expect(script).not.toBeNull()

    const parsed = JSON.parse(script!.textContent ?? "")
    expect(parsed).toStrictEqual(buildPublicSpeculationRules())
    expect(Object.keys(parsed)).toEqual(["prefetch"])
    expect(parsed).not.toHaveProperty("prerender")

    expect(parsed.prefetch).toHaveLength(1)
    const [rule] = parsed.prefetch
    expect(rule.source).toBe("document")
    expect(rule.eagerness).toBe("moderate")
    expect(rule.tag).toBe("give-public-prefetch")
    expect(rule.where.and).toContainEqual({
      not: { selector_matches: PUBLIC_SPECULATION_EXCLUDED_SELECTORS },
    })
  })

  it("compiles every allowlist and exclusion pattern cleanly under WHATWG URLPattern", () => {
    for (const pattern of PUBLIC_SPECULATION_ALLOWLIST) {
      expect(() => new URLPattern(pattern, ORIGIN), `allowlist pattern: ${pattern}`).not.toThrow()
    }
    for (const pattern of PUBLIC_SPECULATION_EXCLUDED_HREFS) {
      expect(() => new URLPattern(pattern, ORIGIN), `excluded pattern: ${pattern}`).not.toThrow()
    }
  })

  it("explicitly lists /admin/*, /quan-ly/*, /me/*, /api/*, /auth/*, /embed/*, and /tao-chien-dich* in not.href_matches", () => {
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
          "/u/*/ledger.csv",
          "/u/*/ledger.csv/*",
          "/u/*/report",
          "/u/*/report/*",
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
    "/kiem-tra-ai",
    "/trai-nghiem",
    "/bao-mat",
    "/dieu-khoan",
    "/gioi-thieu",
    "/nghi-dinh-93",
  ])("allows conservative prefetch on public read-only route %s", (href) => {
    expect(matchesHrefRule(href)).toBe(true)
  })

  it.each([
    "/admin",
    "/admin/campaigns",
    "/quan-ly",
    "/quan-ly/dong-gop",
    "/me",
    "/me/contributions",
    "/api",
    "/api/analytics/event",
    "/auth",
    "/auth/login?return_path=%2Fchien-dich",
    "/auth/logout",
    "/embed",
    "/embed/xay-truong-ban-may",
    "/tao-chien-dich",
    "/tao-chien-dich?type=give",
    "/tao-chien-dich/buoc-2",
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
    "/chien-dich/xay-truong-ban-may/sao-ke/export",
    "/chien-dich/xay-truong-ban-may/bao-cao",
    "/chien-dich/xay-truong-ban-may/dong-hanh",
    "/chien-dich/xay-truong-ban-may/opengraph-image",
    "/?logout=1",
    "/chien-dich/xay-truong-ban-may?logout=1",
    "/chien-dich/xay-truong-ban-may?action=hide",
    "/chien-dich/xay-truong-ban-may?token=secret",
    "/chien-dich/xay-truong-ban-may?code=oauth123",
    "/chien-dich/xay-truong-ban-may?preview=1",
    "/chien-dich/xay-truong-ban-may?show_hidden=1",
    "/chien-dich/xay-truong-ban-may?show_hidden_wishes=1",
  ])("strictly excludes private, mutating, embed, API, export, and action route %s", (href) => {
    expect(matchesHrefRule(href)).toBe(false)
  })

  it("mounts SpeculationRules on normal RootLayout routes and NEVER injects it on /embed/* layouts", async () => {
    const normalHtml = renderToStaticMarkup(
      await RootLayout({ children: createElement("div", null, "PublicPage") as ReactNode })
    )
    const normalDoc = new Window().document
    normalDoc.documentElement.innerHTML = normalHtml
    expect(normalDoc.querySelectorAll('script[type="speculationrules"]')).toHaveLength(1)

    layoutState.headers = new Headers({ [EMBED_HEADER]: "1" })
    const embedHtml = renderToStaticMarkup(
      await RootLayout({ children: createElement("div", null, "EmbedWidget") as ReactNode })
    )
    const embedDoc = new Window().document
    embedDoc.documentElement.innerHTML = embedHtml
    expect(embedDoc.querySelector('script[type="speculationrules"]')).toBeNull()
    expect(embedHtml).not.toContain("speculationrules")
  })
})
