// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { NextRequest } from "next/server"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { VERIFICATION_LABELS } from "@/lib/campaigns"
import { ORGANIZER_SCORECARD_CAMPAIGN_LIMIT } from "@/lib/organizer-scorecard"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { EMBED_HEADER, proxy } from "@/proxy"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import nextConfig from "../../../../../next.config"
import EmbedOrganizerBadgeNotFound from "../not-found"
import EmbedOrganizerBadgeErrorPage from "./error"
import EmbedOrganizerBadgeLoading from "./loading"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const LIVE_ID = "22222222-2222-4222-8222-222222222222"
const PAST_ID = "33333333-3333-4333-8333-333333333333"
const PRELAUNCH_ID = "44444444-4444-4444-8444-444444444444"
const DRAFT_ID = "55555555-5555-4555-8555-555555555555"

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

const VENDOR_OR_TECH_JARGON =
  /\b(?:supabase|vercel|postgres(?:ql)?|next\.js|payos|tingee|stack\s?trace|exception|http\s?500|digest|prisma|graphql|rls|napas|dosafe|dos\s*claw)\b/i

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("next/navigation", () => ({
  notFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  }),
}))

const getSessionSpy = vi.fn(async () => {
  throw new Error("getSession must NEVER be called by /embed/ho-so/[handle]")
})
vi.mock("@/lib/auth/session", () => ({
  getSession: getSessionSpy,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    if (token) throw new Error("embed/ho-so/[handle] must NEVER pass a user token to dbAs()")
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.serviceCalls.push({ target: "dbService", ops: [] })
    throw new Error("embed/ho-so/[handle] must NEVER use dbService()")
  },
}))

const { default: EmbedOrganizerBadgePage, generateMetadata } = await import("./page")
const { default: EmbedOrganizerBadgeRootPage } = await import("../page")
const { default: EmbedOrganizerBadgeNestedNotFoundPage } = await import("./[...rest]/page")

function profileRow(overrides: Record<string, unknown> = {}) {
  return {
    handle: "quy-ban-may",
    display_name: "Quỹ Bản Mây",
    avatar_url: "https://cdn.dos.me/avatars/ban-may.webp",
    kind: "organization",
    verification_status: "verified",
    bio: "Tiểu sử công khai nhưng không hiện trong thẻ huy hiệu",
    created_at: "2026-10-01T00:00:00Z",
    // Private fields must NEVER reach rendered HTML even if present.
    legal_name: "Công ty TNHH Pháp Lý Bí Mật",
    phone: "0909999888",
    email: "private@example.vn",
    user_id: "11111111-1111-4111-8111-111111111111",
    bank_account: "19034567890123",
    ...overrides,
  }
}

function defaultHandler(call: Call) {
  if (call.target === "rpc:public_organizer_profile") {
    return { data: [profileRow()] }
  }
  if (call.target === "rpc:list_organizer_public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          slug: "xay-truong-ban-may",
          type: "give",
          title: "Xây trường Bản Mây",
          summary: null,
          goal_amount: 100_000_000,
          ends_at: "2099-12-31T00:00:00Z",
          status: "live",
          display_options: { progress_bar: true, backers_count: true, time_remaining: true },
          cover_storage_path: null,
          cover_alt: null,
          created_at: "2026-11-10T00:00:00Z",
        },
        {
          id: PAST_ID,
          slug: "tu-sach-vung-cao",
          type: "back",
          title: "Tủ sách vùng cao",
          summary: null,
          goal_amount: 50_000_000,
          ends_at: "2026-01-01T00:00:00Z",
          status: "succeeded",
          display_options: { progress_bar: true, backers_count: true, time_remaining: true },
          cover_storage_path: null,
          cover_alt: null,
          created_at: "2026-10-05T00:00:00Z",
        },
      ],
    }
  }
  if (call.target === "public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          type: "give",
          asset: "VND",
          goal_amount: 100_000_000,
          pledged_amount: 0,
          paid_amount: 70_000_000,
          disbursable_amount: 70_000_000,
          disbursed_amount: 50_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 18,
          other_in_amount: 0,
          refund_owed_amount: 0,
          backers_count: 0,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
        {
          id: PAST_ID,
          type: "back",
          asset: "VND",
          goal_amount: 50_000_000,
          pledged_amount: 55_000_000,
          paid_amount: 55_000_000,
          disbursable_amount: 55_000_000,
          disbursed_amount: 50_000_000,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 0,
          other_in_amount: 0,
          refund_owed_amount: 0,
          backers_count: 25,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
      ],
    }
  }
  if (call.target === "campaign_impact_reports") {
    return { data: [{ campaign_id: PAST_ID }] }
  }
  return undefined
}

async function renderPage(handle: string, searchParams?: Record<string, string | string[] | undefined>) {
  const element = await EmbedOrganizerBadgePage({
    params: Promise.resolve({ handle }),
    ...(searchParams ? { searchParams: Promise.resolve(searchParams) } : {}),
  })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = new DOMParser().parseFromString(html, "text/html")
  return { html, doc }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  state.anonCalls.length = 0
  state.serviceCalls.length = 0
  getSessionSpy.mockClear()
  state.anonHandler = defaultHandler
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllEnvs()
})

describe("/embed/ho-so/[handle] fallback routes, metadata & framing headers (Give v107C, DOS/Give#1459)", () => {
  it("calls notFound() on /embed/ho-so root and /embed/ho-so/[handle]/[...rest] nested paths, and renders organizer-specific not-found.tsx", () => {
    expect(() => EmbedOrganizerBadgeRootPage()).toThrow("NEXT_NOT_FOUND")
    expect(() => EmbedOrganizerBadgeNestedNotFoundPage()).toThrow("NEXT_NOT_FOUND")

    const notFoundHtml = renderToStaticMarkup(createElement(EmbedOrganizerBadgeNotFound))
    const notFoundDoc = new DOMParser().parseFromString(notFoundHtml, "text/html")
    expect(notFoundDoc.querySelector("[data-embed-organizer-not-found]")).not.toBeNull()
    expect(notFoundDoc.querySelector("h1")?.textContent).toContain("Không tìm thấy hồ sơ người tổ chức")
    const dirLink = notFoundDoc.querySelector<HTMLAnchorElement>('a[href="https://give.vn/to-chuc"]')
    expect(dirLink).not.toBeNull()
    expect(dirLink?.getAttribute("target")).toBe("_blank")
    expect(dirLink?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(dirLink?.className).toContain("min-h-11")
    expect(notFoundHtml).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(notFoundHtml).not.toContain("rounded-full")
  })

  it("sets noindex/nofollow and canonical /u/[handle]/report for valid organizers and fails closed for missing, invalid, or DB-error cases", async () => {
    const publicMeta = await generateMetadata({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(publicMeta.title).toBe("Huy hiệu minh bạch: Quỹ Bản Mây")
    expect(publicMeta.robots).toEqual({ index: false, follow: false })
    expect(publicMeta.alternates?.canonical).toBe("/u/quy-ban-may/report")

    state.anonHandler = () => ({ data: [] })
    const missingMeta = await generateMetadata({ params: Promise.resolve({ handle: "khong-ton-tai" }) })
    expect(missingMeta).toEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })

    const badMeta = await generateMetadata({ params: Promise.resolve({ handle: "0901234567" }) })
    expect(badMeta).toEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })

    state.anonHandler = () => ({ error: new Error("DB down") })
    const errorMeta = await generateMetadata({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(errorMeta).toEqual({
      title: "Huy hiệu minh bạch",
      robots: { index: false, follow: false },
    })
  })

  it("marks /embed/ho-so/[handle] anonymous in proxy() with zero Set-Cookie, blocks mixed-case /Embed/ho-so, and preserves framing headers in next.config.ts", async () => {
    const response = await proxy(
      new NextRequest("https://give.vn/embed/ho-so/quy-ban-may", {
        headers: { cookie: "__Host-give_rt=rt-1" },
      })
    )
    expect(response.status).toBe(200)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(response.cookies.getAll()).toEqual([])
    expect(response.headers.get(`x-middleware-request-${EMBED_HEADER}`)).toBe("1")

    const mixedCase = await proxy(
      new NextRequest("https://give.vn/Embed/ho-so/quy-ban-may", {
        headers: { cookie: "__Host-give_rt=rt-1" },
      })
    )
    expect(mixedCase.status).toBe(404)
    expect(mixedCase.headers.get("x-frame-options")).toBe("DENY")
    expect(mixedCase.headers.get("content-security-policy")).toBe("frame-ancestors 'none'")
    expect(mixedCase.headers.get("x-robots-tag")).toBe("noindex, nofollow")

    const headerRules = (await nextConfig.headers?.()) ?? []
    const embedRule = headerRules.find((r) => r.source === "/embed/:path*")
    expect(embedRule).toBeDefined()
    expect(embedRule?.headers).toContainEqual({ key: "Content-Security-Policy", value: "frame-ancestors *" })
    expect(embedRule?.headers.some((h) => h.key.toLowerCase() === "x-frame-options")).toBe(false)

    const nonEmbedRule = headerRules.find((r) => r.source === "/((?!embed(?:/|$)).*)")
    expect(nonEmbedRule).toBeDefined()
    expect(nonEmbedRule?.headers).toContainEqual({ key: "X-Frame-Options", value: "DENY" })
    expect(nonEmbedRule?.headers).toContainEqual({ key: "Content-Security-Policy", value: "frame-ancestors 'none'" })
  })
})

describe("/embed/ho-so/[handle] page (Give v107C, DOS/Give#1459)", () => {
  it("renders compact high-contrast trust badge for verified organizer with zero PII, zero forms, zero sessions, safe report & /kiem-tra links, and semantic tokens only", async () => {
    const { html, doc } = await renderPage("quy-ban-may")

    expect(getSessionSpy).not.toHaveBeenCalled()
    expect(state.serviceCalls).toEqual([])
    expect(state.anonCalls.some((c) => c.target === "campaign_impact_reports")).toBe(false)
    expect(doc.querySelectorAll("form")).toHaveLength(0)
    expect(html).not.toContain("\u2014")

    // Zero PII or bank account leaks.
    expect(html).not.toContain("Công ty TNHH Pháp Lý Bí Mật")
    expect(html).not.toContain("0909999888")
    expect(html).not.toContain("private@example.vn")
    expect(html).not.toContain("11111111-1111-4111-8111-111111111111")
    expect(html).not.toContain("19034567890123")
    expect(detectTextPiiKinds(doc.body.textContent ?? "")).toEqual([])

    const article = doc.querySelector<HTMLElement>("article[data-embed-organizer-badge]")
    expect(article).not.toBeNull()
    expect(article?.getAttribute("data-embed-theme")).toBe("light")
    expect(article?.className.split(/\s+/)).toContain("@container/card")

    // Zero viewport sm: classes on embed card, zero raw palette classes, zero rounded-full, zero nested cards.
    expect(html).not.toMatch(/\bsm:/)
    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
    expect(doc.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(doc.body.textContent ?? "").not.toMatch(VENDOR_OR_TECH_JARGON)

    expect(doc.querySelectorAll("h1")).toHaveLength(1)
    expect(doc.querySelector("h1")?.textContent).toBe("Quỹ Bản Mây")
    expect(doc.body.textContent).toContain("@quy-ban-may")
    expect(doc.body.textContent).toContain("Đã xác minh")
    expect(doc.body.textContent).toContain("Tổ chức")
    expect(doc.body.textContent).toContain("Give.vn")

    expect(doc.querySelector('[data-badge-metric="public-campaigns"]')?.textContent).toBe("2 chiến dịch công khai")
    expect(doc.querySelector('[data-badge-metric="verified-raised"]')?.textContent).toBe("125.000.000 ₫")
    const explainedEl = doc.querySelector('[data-badge-metric="disbursements-explained"]')
    expect(explainedEl?.textContent).toBe("100%")
    expect(explainedEl?.className).toContain("text-primary")

    const reportLink = doc.querySelector<HTMLAnchorElement>("[data-embed-organizer-report-link]")
    expect(reportLink).not.toBeNull()
    expect(reportLink?.getAttribute("href")).toBe("https://give.vn/u/quy-ban-may/report")
    expect(reportLink?.getAttribute("target")).toBe("_blank")
    expect(reportLink?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(reportLink?.className).toContain("min-h-11")
    expect(reportLink?.textContent).toContain("Xem hồ sơ minh bạch")

    const checkerLink = doc.querySelector<HTMLAnchorElement>("[data-embed-organizer-checker-link]")
    expect(checkerLink).not.toBeNull()
    expect(checkerLink?.getAttribute("href")).toBe("https://give.vn/kiem-tra")
    expect(checkerLink?.getAttribute("target")).toBe("_blank")
    expect(checkerLink?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(checkerLink?.className).toContain("hit-area")
    expect(checkerLink?.textContent).toContain("give.vn/kiem-tra")
  })

  it("renders 'chưa có khoản chi' (never U+2014 or 0% or NaN) when public campaigns have zero disbursements, and sanitizes NEXT_PUBLIC_SITE_URL origins", async () => {
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer_profile") return { data: [profileRow()] }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              slug: "xay-truong-ban-may",
              type: "give",
              title: "Xây trường Bản Mây",
              summary: null,
              goal_amount: 100_000_000,
              ends_at: "2099-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-10T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              type: "give",
              asset: "VND",
              goal_amount: 100_000_000,
              pledged_amount: 0,
              paid_amount: 15_000_000,
              disbursable_amount: 15_000_000,
              disbursed_amount: 0,
              refunded_amount: 0,
              unexplained_out_amount: 0,
              unexplained_out_count: 0,
              supporters_count: 5,
              other_in_amount: 0,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          ],
        }
      }
      return undefined
    }

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give-pr-1459.vercel.app")
    const { html, doc } = await renderPage("quy-ban-may")
    const explainedEl = doc.querySelector('[data-badge-metric="disbursements-explained"]')
    expect(explainedEl?.textContent).toBe("chưa có khoản chi")
    expect(explainedEl?.className).toContain("text-muted")
    expect(html).not.toContain("\u2014")
    expect(html).not.toContain("NaN")
    expect(doc.querySelector<HTMLAnchorElement>("[data-embed-organizer-report-link]")?.getAttribute("href")).toBe(
      "https://give.vn/u/quy-ban-may/report"
    )
    expect(doc.querySelector<HTMLAnchorElement>("[data-embed-organizer-checker-link]")?.getAttribute("href")).toBe(
      "https://give.vn/kiem-tra"
    )

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://beta.give.vn")
    const { doc: betaDoc } = await renderPage("quy-ban-may")
    expect(betaDoc.querySelector<HTMLAnchorElement>("[data-embed-organizer-report-link]")?.getAttribute("href")).toBe(
      "https://beta.give.vn/u/quy-ban-may/report"
    )
  })

  it("never claims 'Đã xác minh' when unverified, pending, or rejected, and strips spoofed verification claims & PII from display_name", async () => {
    for (const status of ["unverified", "pending", "rejected"] as const) {
      const expectedLabel = VERIFICATION_LABELS[status]
      state.anonHandler = (call) => {
        if (call.target === "rpc:public_organizer_profile") {
          return {
            data: [
              profileRow({
                display_name: "Quỹ ABC (Đã xác minh) - Hotline 0901234567 - lienhe@abc.vn",
                verification_status: status,
                kind: "individual",
              }),
            ],
          }
        }
        if (call.target === "rpc:list_organizer_public_campaigns") return { data: [] }
        return undefined
      }

      const { html, doc } = await renderPage("quy-ban-may")
      expect(doc.querySelector("h1")?.textContent).toBe("Quỹ ABC")
      expect(doc.body.textContent).toContain(expectedLabel)
      expect(doc.body.textContent).not.toContain("Đã xác minh")
      expect(html).not.toContain("0901234567")
      expect(html).not.toContain("lienhe@abc.vn")
      expect(detectTextPiiKinds(doc.body.textContent ?? "")).toEqual([])
    }
  })

  it("falls back safely to @handle when display_name scrubs to empty PII", async () => {
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer_profile") {
        return {
          data: [
            profileRow({
              display_name: "0901234567",
              verification_status: "unverified",
            }),
          ],
        }
      }
      if (call.target === "rpc:list_organizer_public_campaigns") return { data: [] }
      return undefined
    }

    const { html, doc } = await renderPage("quy-ban-may")
    expect(doc.querySelector("h1")?.textContent).toBe("@quy-ban-may")
    expect(html).not.toContain("0901234567")
    expect(doc.querySelector('[data-badge-metric="public-campaigns"]')?.textContent).toBe(
      "Chưa có chiến dịch công khai"
    )
  })

  it("matches computeOrganizerScorecard parity: excludes draft/approved rows, excludes other_in, caps explained % at 99% when unexplained outflows exist, and discloses 100+ limit", async () => {
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer_profile") return { data: [profileRow()] }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              slug: "xay-truong-ban-may",
              type: "give",
              title: "Xây trường Bản Mây",
              summary: null,
              goal_amount: 100_000_000,
              ends_at: "2099-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-10T00:00:00Z",
            },
            {
              id: PRELAUNCH_ID,
              slug: "sap-mo",
              type: "give",
              title: "Sắp mở",
              summary: null,
              goal_amount: 30_000_000,
              starts_at: "2099-01-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              status: "approved",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-11T00:00:00Z",
            },
            {
              id: DRAFT_ID,
              slug: "nhap-bi-mat",
              type: "give",
              title: "Nháp",
              summary: null,
              goal_amount: 500_000_000,
              ends_at: null,
              status: "draft",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-12T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              type: "give",
              asset: "VND",
              goal_amount: 100_000_000,
              pledged_amount: 0,
              paid_amount: 80_000_000,
              disbursable_amount: 80_000_000,
              disbursed_amount: 100_000_000,
              refunded_amount: 0,
              unexplained_out_amount: 100_000,
              unexplained_out_count: 1,
              supporters_count: 20,
              other_in_amount: 5_000_000,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: LIVE_ID }, { campaign_id: PRELAUNCH_ID }, { campaign_id: DRAFT_ID }] }
      }
      return undefined
    }

    const { doc } = await renderPage("quy-ban-may")

    expect(
      op(
        state.anonCalls.find((c) => c.target === "public_campaigns"),
        "in"
      )
    ).toEqual(["id", [LIVE_ID]])
    expect(doc.querySelector('[data-badge-metric="public-campaigns"]')?.textContent).toBe("1 chiến dịch công khai")
    expect(doc.querySelector('[data-badge-metric="verified-raised"]')?.textContent).toBe("75.000.000 ₫")
    const explainedEl = doc.querySelector('[data-badge-metric="disbursements-explained"]')
    expect(explainedEl?.textContent).toBe("99%")
    expect(explainedEl?.className).toContain("text-warning")

    // Truncated indicator when campaign limit is reached with mixed public + pre-launch rows:
    // must report actual public count (`80+`), NEVER overstated `100+` from `approved` teasers.
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer_profile") return { data: [profileRow()] }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: Array.from({ length: ORGANIZER_SCORECARD_CAMPAIGN_LIMIT }, (_, idx) => ({
            id: `00000000-0000-4000-8000-${String(idx).padStart(12, "0")}`,
            slug: `campaign-${idx}`,
            type: "give",
            title: `Chiến dịch ${idx}`,
            summary: null,
            goal_amount: 10_000_000,
            ends_at: "2099-12-31T00:00:00Z",
            status: idx < 80 ? "live" : "approved",
            display_options: { progress_bar: true, backers_count: true, time_remaining: true },
            cover_storage_path: null,
            cover_alt: null,
            created_at: "2026-11-10T00:00:00Z",
          })),
        }
      }
      if (call.target === "public_campaigns") return { data: [] }
      return undefined
    }

    const { doc: truncatedDoc } = await renderPage("quy-ban-may")
    expect(truncatedDoc.querySelector('[data-badge-metric="public-campaigns"]')?.textContent).toBe(
      "80+ chiến dịch công khai"
    )
    expect(truncatedDoc.body.textContent).not.toContain("100+ chiến dịch công khai")
  })

  it("enforces strict query allowlists for theme and compact without CSS or attribute injection", async () => {
    const { doc: darkCompactDoc } = await renderPage("quy-ban-may", { theme: "dark", compact: "1" })
    expect(darkCompactDoc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("dark")
    expect(darkCompactDoc.body.textContent).not.toContain("Give.vn không giữ tiền")

    const { doc: autoDoc } = await renderPage("quy-ban-may", { theme: "auto", compact: "0" })
    expect(autoDoc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("auto")
    expect(autoDoc.body.textContent).toContain("Give.vn không giữ tiền")

    const { doc: injectedDoc } = await renderPage("quy-ban-may", {
      theme: 'dark" style="background:red',
      compact: "yes",
    })
    expect(injectedDoc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("light")
    expect(injectedDoc.querySelector("article")?.getAttribute("style")).toBeNull()
  })

  it.each([
    "ab",
    "bad--slug",
    "admin",
    "give",
    "report",
    "Quy-Ban-May",
    " quy-ban-may ",
    "quy ban",
    'bad"><script>',
    "0901234567",
    "001203045678",
    "quy-19034567890123",
    "quy-1903-4567-8901-23",
  ])(
    "short-circuits invalid, reserved, non-canonical, or PII-bearing handle %j via notFound() with zero DB calls",
    async (badHandle) => {
      state.anonCalls.length = 0
      await expect(renderPage(badHandle)).rejects.toThrow("NEXT_NOT_FOUND")
      expect(state.anonCalls).toEqual([])
    }
  )

  it("calls notFound() when a valid handle does not exist in Supabase", async () => {
    state.anonHandler = () => ({ data: [] })
    await expect(renderPage("khong-ton-tai")).rejects.toThrow("NEXT_NOT_FOUND")
    expect(state.anonCalls.some((c) => c.target === "rpc:public_organizer_profile")).toBe(true)
  })

  it("keeps page.tsx free of getSession, cookies, dbService, and AI SDK imports or calls", () => {
    const source = readFileSync(resolve(__dirname, "page.tsx"), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
    expect(source).not.toMatch(/getSession|cookies\(|dbService|@ai-sdk|from\s+["']ai["']/)
  })

  it("renders error.tsx fail-closed, PII-free, with retry()/reset() wiring and safe target=_blank link", () => {
    const source = readFileSync(resolve(__dirname, "error.tsx"), "utf8")
    expect(source).toMatch(/^\s*["']use client["']/)
    expect(source).not.toMatch(/error\.message|error\.stack|error\.digest/)

    const leakedError = Object.assign(new Error("SENSITIVE_PII_0912345678 Supabase Postgres stack"), {
      digest: "SECRET_DIGEST_1459",
      stack: "Error: SECRET_STACK",
    })

    const retry = vi.fn()
    const reset = vi.fn()
    act(() => {
      root.render(createElement(EmbedOrganizerBadgeErrorPage, { error: leakedError, retry, reset }))
    })

    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    expect(container.querySelector("h1")?.textContent).toContain("Không tải được huy hiệu minh bạch")

    const outboundLink = container.querySelector<HTMLAnchorElement>('a[href="https://give.vn/kiem-tra"]')
    expect(outboundLink).not.toBeNull()
    expect(outboundLink?.getAttribute("target")).toBe("_blank")
    expect(outboundLink?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(outboundLink?.className).toContain("min-h-11")

    const retryBtn = container.querySelector<HTMLButtonElement>('button[type="button"]')
    expect(retryBtn?.textContent).toBe("Thử tải lại")
    expect(retryBtn?.className).toContain("min-h-11")
    act(() => {
      retryBtn?.click()
    })
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()

    const resetOnly = vi.fn()
    act(() => {
      root.render(createElement(EmbedOrganizerBadgeErrorPage, { error: leakedError, reset: resetOnly }))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[type="button"]')?.click()
    })
    expect(resetOnly).toHaveBeenCalledTimes(1)

    const text = container.textContent ?? ""
    expect(text).not.toContain("SENSITIVE_PII_0912345678")
    expect(text).not.toContain("SECRET_DIGEST_1459")
    expect(text).not.toContain("SECRET_STACK")
    expect(text).not.toMatch(VENDOR_OR_TECH_JARGON)
    expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
  })

  it("renders loading.tsx as a pure Server Component shimmer skeleton with aria-busy and semantic tokens", () => {
    const source = readFileSync(resolve(__dirname, "loading.tsx"), "utf8")
    expect(source).not.toMatch(/["']use client["']/)

    const html = renderToStaticMarkup(createElement(EmbedOrganizerBadgeLoading))
    const wrapper = document.createElement("div")
    wrapper.innerHTML = html

    const rootEl = wrapper.firstElementChild as HTMLElement | null
    expect(rootEl?.getAttribute("role")).toBe("status")
    expect(rootEl?.getAttribute("aria-busy")).toBe("true")
    expect(rootEl?.getAttribute("aria-live")).toBe("polite")
    expect(rootEl?.querySelector(".sr-only")?.textContent).toContain("Đang tải huy hiệu minh bạch")

    const blocks = Array.from(wrapper.querySelectorAll<HTMLElement>('[data-slot="skeleton"]'))
    expect(blocks.length).toBeGreaterThanOrEqual(8)
    for (const block of blocks) {
      expect(block.className).toContain("animate-shimmer")
      expect(block.className).toContain("bg-surface")
      expect(block.className).not.toContain("animate-pulse")
    }

    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")
  })
})
