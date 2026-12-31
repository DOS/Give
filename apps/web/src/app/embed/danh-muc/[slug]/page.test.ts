// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { NextRequest } from "next/server"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Category, ListedCampaign } from "@/lib/campaigns"
import { containsGvCode } from "@/lib/give-share-origin"
import type { OpenTransparencyLedger } from "@/lib/open-transparency-ledger"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import type { MoneyTotals } from "@/lib/statement"
import { EMBED_HEADER, proxy } from "@/proxy"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

import nextConfig from "../../../../../next.config"
import EmbedCategoryNotFound from "../not-found"
import EmbedCategoryErrorPage from "./error"
import EmbedCategoryLoading from "./loading"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

class NotFoundError extends Error {
  constructor() {
    super("NEXT_NOT_FOUND")
  }
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/iu

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\s|\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
  /\b(?:supabase|vercel|postgres(?:ql)?|next\.js|payos|prisma|graphql|rls)\b/i,
]

const RUNTIME_ERROR_LEAK_REGEX = /\b(?:stack\s?trace|exception|http\s?500|digest)\b/i

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  dbAsArgs: [] as unknown[][],
  dbServiceCalled: false,
  categories: [] as Category[],
  categoriesThrow: false,
  campaigns: [] as ListedCampaign[],
  totals: new Map<string, MoneyTotals>(),
  totalsThrow: false,
  totalsThrowOnCall: null as number | null,
  totalsCallCount: 0,
  totalsRequestedIds: [] as string[],
  listLimits: [] as number[],
  listThrowOnCall: null as number | null,
  ledger: null as OpenTransparencyLedger | null,
}))

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFoundError()
  },
}))

const getSessionSpy = vi.fn(async () => {
  throw new Error("getSession must NEVER be called by /embed/danh-muc/[slug]")
})
vi.mock("@/lib/auth/session", () => ({
  getSession: getSessionSpy,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (...args: unknown[]) => {
    state.dbAsArgs.push(args)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalled = true
    throw new Error("/embed/danh-muc/[slug] must NEVER use dbService()")
  },
}))

vi.mock("@/lib/campaigns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/campaigns")>()
  return {
    ...actual,
    loadCachedPublicCategories: async () => {
      if (state.categoriesThrow) throw new Error("DB_UNAVAILABLE")
      return state.categories
    },
    listPublicCampaigns: async (_db: unknown, _filters: unknown, _cats: unknown, limit: number) => {
      state.listLimits.push(limit)
      if (state.listThrowOnCall === state.listLimits.length) throw new Error("LIST_TOP_UP_UNAVAILABLE")
      return {
        campaigns: state.campaigns.slice(0, limit),
        total: state.campaigns.length,
      }
    },
  }
})

vi.mock("@/lib/statement", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/statement")>()
  return {
    ...actual,
    listMoneyTotals: async (_db: unknown, ids: readonly string[]) => {
      state.totalsCallCount += 1
      state.totalsRequestedIds = [...ids]
      if (state.totalsThrow || state.totalsThrowOnCall === state.totalsCallCount) {
        throw new Error("TOTALS_UNAVAILABLE")
      }
      return state.totals
    },
  }
})

vi.mock("@/lib/open-transparency-ledger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/open-transparency-ledger")>()
  return {
    ...actual,
    loadOpenTransparencyLedger: async () => state.ledger,
  }
})

const { default: EmbedCategoryPage, generateMetadata } = await import("./page")
const { default: EmbedCategoryRootPage } = await import("../page")
const { default: EmbedCategoryNestedNotFoundPage } = await import("./[...rest]/page")

const ACTIVE_CATEGORIES: Category[] = [
  {
    id: "cat-1",
    slug: "giao-duc",
    name: "Giáo dục",
    description: "Hỗ trợ học bổng và xây dựng trường học vùng cao minh bạch từng đồng.",
    icon: null,
    color: null,
    applies_to: "both",
    sort_order: 1,
  },
]

function makeCampaign(overrides: Partial<ListedCampaign> = {}): ListedCampaign {
  return {
    id: "camp-1",
    slug: "xay-truong-ban-may",
    type: "give",
    title: "Xây điểm trường Bản Mây",
    goal_amount: 100_000_000,
    starts_at: "2026-10-01T00:00:00Z",
    ends_at: "2999-01-01T00:00:00Z",
    status: "live",
    prelaunch_public: false,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    cover: null,
    organizer: {
      display_name: "Quỹ Bản Mây",
      kind: "organization",
      verification_status: "verified",
      handle: "quy-ban-may",
    },
    ...overrides,
  }
}

function makeTotals(overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: "camp-1",
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 75_000_000,
    disbursable_amount: 75_000_000,
    other_in_amount: 0,
    disbursed_amount: 50_000_000,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    refunded_amount: 0,
    refund_owed_amount: 0,
    supporters_count: 42,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function makeLedger(overrides: Partial<OpenTransparencyLedger> = {}): OpenTransparencyLedger {
  return {
    schemaVersion: "1.0",
    generatedAt: "2026-12-31T01:00:00.000Z",
    limit: 5000,
    isTruncated: false,
    summary: {
      publicCampaignCount: 5,
      liveCampaignCount: 3,
      giveCampaignCount: 4,
      backCampaignCount: 1,
      totalVerifiedInflowVnd: 250_000_000,
      totalDisbursedVnd: 150_000_000,
      totalExplainedOutVnd: 150_000_000,
      totalUnexplainedOutVnd: 0,
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      totalRefundedVnd: 0,
      totalRefundOwedVnd: 0,
      totalSupportersCount: 120,
      totalBackersCount: 15,
      totalContributorsCount: 135,
      publishedImpactReportCount: 2,
      excludedNonVndCampaignCount: 0,
    },
    byType: [],
    byCategory: [
      {
        key: "giao-duc",
        label: "Giáo dục",
        campaignCount: 5,
        liveCampaignCount: 3,
        verifiedInflowVnd: 250_000_000,
        disbursedVnd: 150_000_000,
        explainedOutVnd: 150_000_000,
        unexplainedOutVnd: 0,
        unexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        refundedVnd: 0,
        contributorsCount: 135,
        publishedImpactReportCount: 2,
        excludedNonVndCampaignCount: 0,
      },
    ],
    campaigns: [],
    ...overrides,
  }
}

async function renderPage(slug: string, searchParams?: Record<string, string | string[] | undefined>) {
  const element = await EmbedCategoryPage({
    params: Promise.resolve({ slug }),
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
  state.calls.length = 0
  state.dbAsArgs.length = 0
  state.dbServiceCalled = false
  state.categories = ACTIVE_CATEGORIES
  state.categoriesThrow = false
  state.campaigns = [
    makeCampaign({ id: "camp-1", slug: "xay-truong-ban-may", title: "Xây điểm trường Bản Mây" }),
    makeCampaign({ id: "camp-2", slug: "hoc-bong-vung-cao", title: "Học bổng vùng cao 2026" }),
    makeCampaign({ id: "camp-3", slug: "thu-vien-ban-xa", title: "Thư viện bản xa" }),
    makeCampaign({ id: "camp-4", slug: "cap-sach-den-truong", title: "Cặp sách đến trường" }),
  ]
  state.totals = new Map([
    ["camp-1", makeTotals({ campaign_id: "camp-1", paid_amount: 75_000_000 })],
    ["camp-2", makeTotals({ campaign_id: "camp-2", paid_amount: 50_000_000 })],
    ["camp-3", makeTotals({ campaign_id: "camp-3", paid_amount: 25_000_000 })],
  ])
  state.totalsRequestedIds = []
  state.totalsThrow = false
  state.totalsThrowOnCall = null
  state.totalsCallCount = 0
  state.listLimits = []
  state.listThrowOnCall = null
  state.ledger = makeLedger()
  getSessionSpy.mockClear()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllEnvs()
})

describe("/embed/danh-muc/[slug] metadata, proxy, framing headers & 404 boundaries (Give v114D, DOS/Give#1538)", () => {
  it("sets noindex/nofollow and canonical /danh-muc/[slug] while handling invalid/unknown/error safely", async () => {
    const validMeta = await generateMetadata({ params: Promise.resolve({ slug: "giao-duc" }) })
    expect(validMeta.robots).toEqual({ index: false, follow: false })
    expect(validMeta.alternates?.canonical).toBe("/danh-muc/giao-duc")
    expect(validMeta.title).toContain("Giáo dục")
    const serialized = JSON.stringify(validMeta)
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(serialized).not.toMatch(pattern)
    }
    expect(serialized).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)

    // Unknown slug does not leak slug text
    const unknownMeta = await generateMetadata({ params: Promise.resolve({ slug: "bi-mat-khong-ton-tai" }) })
    expect(unknownMeta).toStrictEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
    expect(JSON.stringify(unknownMeta)).not.toContain("bi-mat-khong-ton-tai")

    // Malformed slug does not query DB
    const badMeta = await generateMetadata({ params: Promise.resolve({ slug: "../etc/passwd" }) })
    expect(badMeta).toStrictEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })

    // Categories error returns safe fallback metadata
    state.categoriesThrow = true
    const errorMeta = await generateMetadata({ params: Promise.resolve({ slug: "giao-duc" }) })
    expect(errorMeta).toStrictEqual({
      title: "Thẻ minh bạch danh mục",
      robots: { index: false, follow: false },
    })
  })

  it("bypasses auth anonymously in proxy() with zero Set-Cookie, blocks mixed-case /Embed/danh-muc/*, and preserves frame-ancestors * in next.config.ts", async () => {
    const response = await proxy(
      new NextRequest("https://give.vn/embed/danh-muc/giao-duc?variant=compact&theme=dark", {
        headers: { cookie: "__Host-give_rt=rt-1" },
      })
    )
    expect(response.status).toBe(200)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(response.cookies.getAll()).toEqual([])
    expect(response.headers.get(`x-middleware-request-${EMBED_HEADER}`)).toBe("1")

    const mixedCase = await proxy(
      new NextRequest("https://give.vn/Embed/danh-muc/giao-duc", {
        headers: { cookie: "__Host-give_rt=rt-1" },
      })
    )
    expect(mixedCase.status).toBe(404)
    expect(mixedCase.headers.get("x-frame-options")).toBe("DENY")
    expect(mixedCase.headers.get("content-security-policy")).toBe("frame-ancestors 'none'")
    expect(mixedCase.headers.get("x-robots-tag")).toBe("noindex, nofollow")

    const headerRules = (await nextConfig.headers?.()) ?? []
    const embedRule = headerRules.find((r) => r.source === "/embed/:path*")
    expect(embedRule?.headers).toContainEqual({ key: "Content-Security-Policy", value: "frame-ancestors *" })
    expect(embedRule?.headers.some((h) => h.key.toLowerCase() === "x-frame-options")).toBe(false)
  })

  it("calls notFound() on bare /embed/danh-muc, extra /[...rest] segments, and unknown/inactive/malformed slugs, and renders category 404 card", async () => {
    expect(() => EmbedCategoryRootPage()).toThrow(NotFoundError)
    expect(() => EmbedCategoryNestedNotFoundPage()).toThrow(NotFoundError)
    await expect(renderPage("khong-ton-tai")).rejects.toThrow(NotFoundError)
    await expect(renderPage("BAD_SLUG")).rejects.toThrow(NotFoundError)
    await expect(renderPage("__proto__")).rejects.toThrow(NotFoundError)

    const notFoundHtml = renderToStaticMarkup(createElement(EmbedCategoryNotFound))
    const notFoundDoc = new DOMParser().parseFromString(notFoundHtml, "text/html")
    expect(notFoundDoc.querySelector("article[data-embed-category-not-found]")).not.toBeNull()
    const link = notFoundDoc.querySelector<HTMLAnchorElement>("a")
    expect(link?.getAttribute("href")).toBe("https://give.vn/danh-muc")
    expect(link?.getAttribute("target")).toBe("_blank")
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(link?.className).toContain("min-h-11")
    expect(notFoundHtml).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(notFoundHtml).not.toContain("rounded-full")
  })
})

describe("/embed/danh-muc/[slug] page rendering, Decree 13 safety & honesty invariants (Give v114D, DOS/Give#1538)", () => {
  it("renders live category stats and top 3 live campaigns in standard mode, top 2 in compact mode, with strictly anonymous dbAs() and safe outbound links", async () => {
    const { html, doc } = await renderPage("giao-duc")
    expect(state.dbServiceCalled).toBe(false)
    expect(state.dbAsArgs.every((args) => args.length === 0)).toBe(true)
    expect(getSessionSpy).not.toHaveBeenCalled()
    expect(doc.querySelectorAll("form")).toHaveLength(0)

    const article = doc.querySelector("article[data-embed-category-widget]")
    expect(article?.getAttribute("data-embed-theme")).toBe("light")
    expect(article?.getAttribute("data-embed-category-widget")).toBe("live")
    expect(article?.getAttribute("data-embed-category-variant")).toBe("standard")

    expect(doc.querySelector("h1")?.textContent?.trim()).toBe("Giáo dục")
    expect(doc.querySelector('[data-embed-category-metric="public-campaigns"]')?.textContent?.trim()).toBe("5")
    expect(doc.querySelector('[data-embed-category-metric="verified-inflow"]')?.textContent?.trim()).toBe(
      "250.000.000 ₫"
    )
    expect(doc.querySelector('[data-embed-category-metric="disbursements-explained"]')?.textContent?.trim()).toBe(
      "100%"
    )
    expect(doc.querySelector('[data-embed-category-metric="contributors"]')?.textContent?.trim()).toBe("135")

    // Standard mode shows top 3 live campaigns
    const campaignLinks = [...doc.querySelectorAll<HTMLAnchorElement>("a[data-embed-category-campaign-link]")]
    expect(campaignLinks).toHaveLength(3)
    expect(campaignLinks[0]?.getAttribute("href")).toBe("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(campaignLinks[0]?.getAttribute("target")).toBe("_blank")
    expect(campaignLinks[0]?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(campaignLinks[0]?.textContent).toContain("Xây điểm trường Bản Mây")
    expect(campaignLinks[0]?.textContent).toContain("75.000.000 ₫ đã nhận · 75%")

    const hubLink = doc.querySelector<HTMLAnchorElement>("a[data-embed-category-hub-link]")
    expect(hubLink?.textContent).toContain("Khám phá trên Give.vn")
    expect(hubLink?.getAttribute("href")).toBe("https://give.vn/danh-muc/giao-duc")
    expect(hubLink?.getAttribute("target")).toBe("_blank")
    expect(hubLink?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(hubLink?.className).toContain("min-h-11")

    const checkerLink = doc.querySelector<HTMLAnchorElement>("a[data-embed-category-checker-link]")
    expect(checkerLink?.getAttribute("href")).toBe("https://give.vn/kiem-tra")
    expect(checkerLink?.getAttribute("target")).toBe("_blank")
    expect(checkerLink?.getAttribute("rel")).toBe("noopener noreferrer")

    expect(detectTextPiiKinds(doc.body.textContent ?? "")).toEqual([])
    expect(containsGvCode(html)).toBe(false)
    expect(html).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(html).not.toContain("rounded-full")

    // Compact + dark mode shows top 2 live campaigns and dark theme
    const compactDark = await renderPage("giao-duc", { variant: "compact", theme: "dark" })
    expect(compactDark.doc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("dark")
    expect(compactDark.doc.querySelector("article")?.getAttribute("data-embed-category-variant")).toBe("compact")
    expect(compactDark.doc.querySelectorAll("a[data-embed-category-campaign-link]")).toHaveLength(2)

    // Auto & malformed query params fall back cleanly
    const autoRender = await renderPage("giao-duc", { theme: "auto" })
    expect(autoRender.doc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("auto")
    const malformedRender = await renderPage("giao-duc", { variant: "huge", theme: "neon-evil" })
    expect(malformedRender.doc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("light")
    expect(malformedRender.doc.querySelector("article")?.getAttribute("data-embed-category-variant")).toBe("standard")
  })

  it("scrubs Decree 13 PII from campaign titles and excludes pre-launch (approved) & expired campaigns from list and totals queries", async () => {
    state.campaigns = [
      makeCampaign({
        id: "camp-pre",
        slug: "sap-ra-mat",
        title: "Chiến dịch sắp ra mắt",
        status: "approved",
        prelaunch_public: true,
      }),
      makeCampaign({
        id: "camp-expired",
        slug: "da-het-han",
        title: "Chiến dịch đã hết hạn",
        status: "live",
        ends_at: "2020-01-01T00:00:00Z",
      }),
      makeCampaign({
        id: "camp-pii",
        slug: "hoc-bong-an-toan",
        title: "Học bổng vùng cao - SĐT 0912345678 STK 19034567890123 GVA7K3M9P",
        status: "live",
      }),
      makeCampaign({
        id: "camp-nonvnd",
        slug: "du-an-usd",
        title: "Dự án hỗ trợ thiết bị",
        status: "live",
        display_options: { progress_bar: false, backers_count: true, time_remaining: true },
      }),
    ]
    state.totals = new Map([
      ["camp-pre", makeTotals({ campaign_id: "camp-pre", paid_amount: 99_000_000 })],
      ["camp-pii", makeTotals({ campaign_id: "camp-pii", paid_amount: 30_000_000 })],
      ["camp-nonvnd", makeTotals({ campaign_id: "camp-nonvnd", asset: "USD", paid_amount: 500 })],
    ])

    const { html, doc } = await renderPage("giao-duc")
    expect(state.totalsRequestedIds).toEqual(["camp-pii", "camp-nonvnd"])
    expect(html).not.toContain("sap-ra-mat")
    expect(html).not.toContain("da-het-han")
    expect(html).not.toContain("99.000.000 ₫")
    expect(html).not.toContain("0912345678")
    expect(html).not.toContain("19034567890123")
    expect(html).not.toContain("GVA7K3M9P")
    expect(html).toContain("Học bổng vùng cao")
    expect(html).not.toContain("500 ₫")
    expect(html).toContain("Đang gây quỹ")
    expect(detectTextPiiKinds(doc.body.textContent ?? "")).toEqual([])
    expect(containsGvCode(html)).toBe(false)
  })

  it("distinguishes back campaign pledges ('đã cam kết') from give receipts ('đã nhận'), hides progress % when progress_bar is false, excludes payments_stopped_at campaigns, and degrades cleanly on totals failure", async () => {
    state.campaigns = [
      makeCampaign({
        id: "camp-stopped",
        slug: "tam-dung-nhan-tien",
        title: "Chiến dịch tạm dừng nhận tiền",
        type: "give",
      }),
      makeCampaign({
        id: "camp-back",
        slug: "du-an-sach-sang-tao",
        title: "Dự án sách sáng tạo",
        type: "back",
        goal_amount: 100_000_000,
      }),
      makeCampaign({
        id: "camp-no-bar",
        slug: "quy-hoc-bong-an-thanh-tien-do",
        title: "Quỹ học bổng ẩn thanh tiến độ",
        type: "give",
        goal_amount: 100_000_000,
        display_options: { progress_bar: false, backers_count: true, time_remaining: true },
      }),
      makeCampaign({
        id: "camp-backfill",
        slug: "diem-truong-bo-sung",
        title: "Điểm trường bổ sung",
        type: "give",
        goal_amount: 50_000_000,
      }),
    ]
    state.totals = new Map([
      [
        "camp-stopped",
        makeTotals({
          campaign_id: "camp-stopped",
          paid_amount: 40_000_000,
          payments_stopped_at: "2026-12-01T00:00:00Z",
        }),
      ],
      [
        "camp-back",
        makeTotals({
          campaign_id: "camp-back",
          type: "back",
          paid_amount: 0,
          pledged_amount: 60_000_000,
          backers_count: 18,
          supporters_count: 0,
        }),
      ],
      [
        "camp-no-bar",
        makeTotals({
          campaign_id: "camp-no-bar",
          type: "give",
          paid_amount: 35_000_000,
        }),
      ],
      [
        "camp-backfill",
        makeTotals({
          campaign_id: "camp-backfill",
          type: "give",
          paid_amount: 25_000_000,
        }),
      ],
    ])

    const { html, doc } = await renderPage("giao-duc")
    const links = [...doc.querySelectorAll<HTMLAnchorElement>("a[data-embed-category-campaign-link]")]
    expect(links).toHaveLength(3)
    expect(html).not.toContain("tam-dung-nhan-tien")
    expect(links[0]?.textContent).toContain("Dự án sách sáng tạo")
    expect(links[0]?.textContent).toContain("60.000.000 ₫ đã cam kết · 60%")
    expect(links[0]?.textContent).not.toContain("đã nhận")
    expect(links[1]?.textContent).toContain("35.000.000 ₫ đã nhận")
    expect(links[1]?.textContent).not.toContain("35%")
    expect(links[2]?.textContent).toContain("Điểm trường bổ sung")
    expect(links[2]?.textContent).toContain("25.000.000 ₫ đã nhận · 50%")

    // Fail closed when listMoneyTotals throws: never show stopped/unverified rows as active
    state.totalsThrow = true
    const degraded = await renderPage("giao-duc")
    const degradedLinks = [...degraded.doc.querySelectorAll<HTMLAnchorElement>("a[data-embed-category-campaign-link]")]
    expect(degradedLinks).toHaveLength(0)
    expect(degraded.html).not.toContain("tam-dung-nhan-tien")
    expect(degraded.html).not.toContain("du-an-sach-sang-tao")
    expect(degraded.doc.querySelector("[data-embed-category-campaigns-unavailable]")?.textContent).toContain(
      "tạm thời chưa tải được"
    )
    const degradedCompact = await renderPage("giao-duc", { variant: "compact" })
    expect(degradedCompact.doc.querySelectorAll("a[data-embed-category-campaign-link]")).toHaveLength(0)
    expect(degradedCompact.doc.querySelector("[data-embed-category-campaigns-unavailable]")?.textContent).toContain(
      "tạm thời chưa tải được"
    )
  })

  it("tops up once when expired/stopped filtering drops below campaignLimit and rawPage.total > rawPage.campaigns.length", async () => {
    const expiredOrStopped = Array.from({ length: 7 }, (_, i) =>
      makeCampaign({
        id: `camp-drop-${i + 1}`,
        slug: `da-dung-${i + 1}`,
        title: `Đã dừng ${i + 1}`,
        ends_at: i < 4 ? "2020-01-01T00:00:00Z" : "2999-01-01T00:00:00Z",
      })
    )
    const activeRows = Array.from({ length: 3 }, (_, i) =>
      makeCampaign({
        id: `camp-active-${i + 1}`,
        slug: `dang-chay-${i + 1}`,
        title: `Đang chạy ${i + 1}`,
      })
    )
    // Total = 10 > initialLimit (3 + 6 = 9): first fetch sees 7 dropped + 2 active; top-up pulls the 10th row.
    state.campaigns = [...expiredOrStopped, ...activeRows]
    state.totals = new Map([
      ...expiredOrStopped.slice(4).map(
        (c) =>
          [
            c.id,
            makeTotals({
              campaign_id: c.id,
              payments_stopped_at: "2026-12-01T00:00:00Z",
            }),
          ] as const
      ),
      ...activeRows.map((c) => [c.id, makeTotals({ campaign_id: c.id, paid_amount: 10_000_000 })] as const),
    ])

    const { doc, html } = await renderPage("giao-duc")
    expect(state.listLimits).toEqual([9, 10])
    const links = [...doc.querySelectorAll<HTMLAnchorElement>("a[data-embed-category-campaign-link]")]
    expect(links).toHaveLength(3)
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://give.vn/chien-dich/dang-chay-1",
      "https://give.vn/chien-dich/dang-chay-2",
      "https://give.vn/chien-dich/dang-chay-3",
    ])
    expect(html).not.toContain("da-dung-")

    // If only the second listMoneyTotals call fails during top-up, keep verified first-page rows
    state.listLimits = []
    state.totalsCallCount = 0
    state.totalsThrowOnCall = 2
    const secondTotalsFail = await renderPage("giao-duc")
    expect(state.listLimits).toEqual([9, 10])
    const keptAfterTotalsFail = [
      ...secondTotalsFail.doc.querySelectorAll<HTMLAnchorElement>("a[data-embed-category-campaign-link]"),
    ]
    expect(keptAfterTotalsFail).toHaveLength(2)
    expect(keptAfterTotalsFail.map((a) => a.getAttribute("href"))).toEqual([
      "https://give.vn/chien-dich/dang-chay-1",
      "https://give.vn/chien-dich/dang-chay-2",
    ])
    expect(secondTotalsFail.doc.querySelector("[data-embed-category-campaigns-unavailable]")).toBeNull()

    // If the top-up listPublicCampaigns call fails, preserve verified first-page rows instead of throwing
    state.listLimits = []
    state.totalsCallCount = 0
    state.totalsThrowOnCall = null
    state.listThrowOnCall = 2
    const secondListFail = await renderPage("giao-duc")
    expect(state.listLimits).toEqual([9, 10])
    const keptAfterListFail = [
      ...secondListFail.doc.querySelectorAll<HTMLAnchorElement>("a[data-embed-category-campaign-link]"),
    ]
    expect(keptAfterListFail).toHaveLength(2)
    expect(keptAfterListFail.map((a) => a.getAttribute("href"))).toEqual([
      "https://give.vn/chien-dich/dang-chay-1",
      "https://give.vn/chien-dich/dang-chay-2",
    ])
    expect(secondListFail.doc.querySelector("[data-embed-category-campaigns-unavailable]")).toBeNull()
  })

  it("shows degraded unavailable notice instead of false empty state when 0 first-page rows survive and top-up fails", async () => {
    const expiredRows = Array.from({ length: 9 }, (_, i) =>
      makeCampaign({
        id: `camp-exp-${i + 1}`,
        slug: `het-han-${i + 1}`,
        title: `Hết hạn ${i + 1}`,
        ends_at: "2020-01-01T00:00:00Z",
      })
    )
    const activeExtra = makeCampaign({
      id: "camp-extra-1",
      slug: "dang-chay-extra",
      title: "Đang chạy mới",
    })
    state.campaigns = [...expiredRows, activeExtra]
    state.totals = new Map([[activeExtra.id, makeTotals({ campaign_id: activeExtra.id, paid_amount: 5_000_000 })]])

    // 1. Top-up listPublicCampaigns throws (standard & compact)
    state.listLimits = []
    state.totalsCallCount = 0
    state.totalsThrowOnCall = null
    state.listThrowOnCall = 2
    const listFailStd = await renderPage("giao-duc")
    expect(state.listLimits).toEqual([9, 10])
    expect(listFailStd.doc.querySelector("[data-embed-category-campaigns-unavailable]")).not.toBeNull()
    expect(listFailStd.doc.querySelector("[data-embed-category-empty-campaigns]")).toBeNull()
    expect(listFailStd.html).toContain("tạm thời chưa tải được")

    state.listLimits = []
    state.totalsCallCount = 0
    state.totalsThrowOnCall = null
    state.listThrowOnCall = 2
    const listFailCompact = await renderPage("giao-duc", { variant: "compact" })
    expect(listFailCompact.doc.querySelector("[data-embed-category-campaigns-unavailable]")).not.toBeNull()
    expect(listFailCompact.html).toContain("tạm thời chưa tải được")

    // 2. Top-up listMoneyTotals throws when 0 first-page rows survived
    state.campaigns = [
      ...Array.from({ length: 9 }, (_, i) =>
        makeCampaign({
          id: `camp-stopped-${i + 1}`,
          slug: `tam-dung-${i + 1}`,
          title: `Tạm dừng ${i + 1}`,
        })
      ),
      activeExtra,
    ]
    state.totals = new Map([
      ...state.campaigns.slice(0, 9).map(
        (c) =>
          [
            c.id,
            makeTotals({
              campaign_id: c.id,
              payments_stopped_at: "2026-12-01T00:00:00Z",
            }),
          ] as const
      ),
      [activeExtra.id, makeTotals({ campaign_id: activeExtra.id, paid_amount: 5_000_000 })],
    ])
    state.listLimits = []
    state.listThrowOnCall = null
    state.totalsCallCount = 0
    state.totalsThrowOnCall = 2
    const totalsFailStd = await renderPage("giao-duc")
    expect(state.listLimits).toEqual([9, 10])
    expect(totalsFailStd.doc.querySelector("[data-embed-category-campaigns-unavailable]")).not.toBeNull()
    expect(totalsFailStd.doc.querySelector("[data-embed-category-empty-campaigns]")).toBeNull()
    expect(totalsFailStd.html).toContain("tạm thời chưa tải được")
  })

  it("shows listIncomplete notice instead of false empty state when top-up succeeds with 0 active rows and more rows remain", async () => {
    const expiredRows = Array.from({ length: 20 }, (_, i) =>
      makeCampaign({
        id: `camp-inc-${i + 1}`,
        slug: `het-han-inc-${i + 1}`,
        title: `Hết hạn inc ${i + 1}`,
        ends_at: "2020-01-01T00:00:00Z",
      })
    )
    // Total = 20 > topUpLimit (9 + 9 = 18): both initial fetch and top-up return 0 active rows.
    state.campaigns = expiredRows
    state.totals = new Map()
    state.listLimits = []
    state.totalsCallCount = 0
    state.totalsThrowOnCall = null
    state.listThrowOnCall = null

    const std = await renderPage("giao-duc")
    expect(state.listLimits).toEqual([9, 18])
    expect(std.doc.querySelector("[data-embed-category-campaigns-incomplete]")).not.toBeNull()
    expect(std.doc.querySelector("[data-embed-category-empty-campaigns]")).toBeNull()
    expect(std.doc.querySelector("[data-embed-category-campaigns-unavailable]")).toBeNull()
    expect(std.html).toContain("Chưa hiển thị hết các chiến dịch trong danh mục này")

    state.listLimits = []
    const compact = await renderPage("giao-duc", { variant: "compact" })
    expect(compact.doc.querySelector("[data-embed-category-campaigns-incomplete]")).not.toBeNull()
    expect(compact.doc.querySelector("[data-embed-category-empty-campaigns]")).toBeNull()
    expect(compact.html).toContain("Xem danh sách chiến dịch đầy đủ trên Give.vn.")
  })

  it("caps explained % at <= 99%, surfaces combined caveats in both variants, clamps malformed numbers, and never fabricates 0 ₫ when unavailable, empty, or all non-VND", async () => {
    // 1. Combined unexplained + truncated + non-VND caveats in both standard and compact
    state.ledger = makeLedger({
      isTruncated: true,
      byCategory: [
        {
          ...makeLedger().byCategory[0],
          disbursementsExplainedPercent: 100,
          disbursedVnd: 200_000_000,
          explainedOutVnd: 199_900_000,
          unexplainedOutCount: 2,
          excludedNonVndCampaignCount: 1,
        },
      ],
    })
    const combinedStandard = await renderPage("giao-duc")
    expect(
      combinedStandard.doc.querySelector('[data-embed-category-metric="disbursements-explained"]')?.textContent?.trim()
    ).toBe("99%")
    expect(combinedStandard.html).not.toContain("100%")
    const standardNote = combinedStandard.doc.querySelector("[data-embed-category-note]")?.textContent ?? ""
    expect(standardNote).toContain("Còn 2 khoản chi chưa giải trình công khai")
    expect(standardNote).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(standardNote).toContain("1 chiến dịch ngoài VND")

    const combinedCompact = await renderPage("giao-duc", { variant: "compact", theme: "dark" })
    expect(
      combinedCompact.doc.querySelector('[data-embed-category-metric="disbursements-explained"]')?.textContent?.trim()
    ).toBe("99%")
    const compactNote = combinedCompact.doc.querySelector("[data-embed-category-note]")?.textContent ?? ""
    expect(compactNote).toContain("Còn 2 khoản chưa giải trình")
    expect(compactNote).toContain("5.000 chiến dịch")
    expect(compactNote).toContain("1 chiến dịch ngoài VND")

    // 2. Negative / NaN values clamp cleanly to 0 without NaN or minus sign
    state.ledger = makeLedger({
      byCategory: [
        {
          ...makeLedger().byCategory[0],
          verifiedInflowVnd: Number.NaN,
          contributorsCount: -5,
        },
      ],
    })
    const clamped = await renderPage("giao-duc")
    expect(clamped.doc.querySelector('[data-embed-category-metric="verified-inflow"]')?.textContent?.trim()).toBe("0 ₫")
    expect(clamped.doc.querySelector('[data-embed-category-metric="contributors"]')?.textContent?.trim()).toBe("0")
    expect(clamped.html).not.toContain("NaN")
    expect(clamped.html).not.toContain("-5")

    // 3. All non-VND category never fabricates 0 ₫
    state.campaigns = []
    state.ledger = makeLedger({
      byCategory: [
        {
          ...makeLedger().byCategory[0],
          campaignCount: 2,
          verifiedInflowVnd: 0,
          disbursedVnd: 0,
          explainedOutVnd: 0,
          disbursementsExplainedPercent: null,
          excludedNonVndCampaignCount: 2,
        },
      ],
    })
    const allNonVnd = await renderPage("giao-duc")
    expect(allNonVnd.doc.querySelector('[data-embed-category-metric="verified-inflow"]')).toBeNull()
    expect(allNonVnd.html).not.toContain("0 ₫")
    expect(allNonVnd.doc.querySelector("dl")?.className).not.toContain("@md/card:grid-cols-4")

    // 4. Unavailable ledger (null) fails honestly without fabricating 0 ₫
    state.ledger = null
    const unavailable = await renderPage("giao-duc", { theme: "dark" })
    expect(unavailable.doc.querySelector("article")?.getAttribute("data-embed-category-widget")).toBe("unavailable")
    expect(unavailable.doc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("dark")
    expect(unavailable.html).toContain("Give.vn không giữ tiền hộ")
    expect(unavailable.html).toContain("0% phí")
    expect(unavailable.html).not.toContain("0 ₫")

    // 5. Empty category (0 campaigns in live ledger) fails honestly without fabricating 0 ₫
    state.ledger = makeLedger({ byCategory: [] })
    const empty = await renderPage("giao-duc", { variant: "compact" })
    expect(empty.doc.querySelector("article")?.getAttribute("data-embed-category-widget")).toBe("empty")
    expect(empty.html).not.toContain("0 ₫")
    expect(empty.doc.querySelector("a[data-embed-category-hub-link]")?.textContent).toContain("Khám phá trên Give.vn")
  })

  it("renders accessible loading.tsx shimmer and fail-closed error.tsx boundary without leaking error internals", () => {
    const loadingHtml = renderToStaticMarkup(createElement(EmbedCategoryLoading))
    const loadingDoc = new DOMParser().parseFromString(loadingHtml, "text/html")
    const statusEl = loadingDoc.querySelector('[role="status"]')
    expect(statusEl).not.toBeNull()
    expect(statusEl?.getAttribute("aria-busy")).toBe("true")
    expect(loadingHtml).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(loadingHtml).not.toContain("rounded-full")

    const retryMock = vi.fn()
    const resetMock = vi.fn()
    const secretError = Object.assign(new Error("INTERNAL_DB_SECRET_STACK_TRACE"), { digest: "DIGEST_999" })

    act(() => {
      root.render(
        createElement(EmbedCategoryErrorPage, {
          error: secretError,
          retry: retryMock,
          reset: resetMock,
        })
      )
    })

    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    expect(container.textContent).toContain("Không tải được thẻ danh mục")
    expect(container.textContent).toContain("0% phí")
    expect(container.textContent).not.toContain("INTERNAL_DB_SECRET_STACK_TRACE")
    expect(container.textContent).not.toContain("DIGEST_999")
    expect(container.textContent).not.toMatch(RUNTIME_ERROR_LEAK_REGEX)
    expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    const retryBtn = container.querySelector<HTMLButtonElement>("button")!
    expect(retryBtn.className).toContain("min-h-11")
    act(() => {
      retryBtn.click()
    })
    expect(retryMock).toHaveBeenCalledTimes(1)
    expect(resetMock).not.toHaveBeenCalled()

    act(() => {
      root.render(
        createElement(EmbedCategoryErrorPage, {
          error: secretError,
          reset: resetMock,
        })
      )
    })
    act(() => {
      container.querySelector<HTMLButtonElement>("button")!.click()
    })
    expect(resetMock).toHaveBeenCalledTimes(1)
  })

  it("keeps all /embed/danh-muc source files strictly anonymous, semantic-token-only, jargon-free, em-dash-free, and #1208-neutral", () => {
    const files = ["page.tsx", "loading.tsx", "error.tsx", "[...rest]/page.tsx", "../page.tsx", "../not-found.tsx"]
    for (const rel of files) {
      const source = readFileSync(resolve(__dirname, rel), "utf8")
      expect(source).not.toContain("\u2014")
      const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
      const withoutImports = withoutComments.replace(/^\s*import[\s\S]*?from\s+["'][^"']+["']\s*$/gm, "")
      expect(withoutComments).not.toContain("dbService")
      expect(withoutComments).not.toContain("getSession")
      expect(withoutComments).not.toMatch(/from\s+["']next\/headers["']/)
      expect(withoutComments).not.toMatch(/\bcookies\s*\(|\bheaders\s*\(/)
      expect(withoutComments).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

      for (const pattern of BANNED_JARGON_PATTERNS) {
        expect(withoutImports).not.toMatch(pattern)
      }
      expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
    }
  })
})
