// @vitest-environment happy-dom
/** PledgePage RSC routing, public preview, OG metadata, defaults and visibility (DOS/Give#216 & #820). */
import { act, type ComponentProps } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import type { PublicCampaign } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import { NO_REWARD, PLEDGE_STATUS_LABELS, type PublicRewardTier } from "@/lib/pledges"
import type { OwnPledge } from "@/server/pledges"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TIER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const OTHER_TIER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const UNKNOWN_TIER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const SLUG = "du-an-den"
const RETURN_PATH = `/chien-dich/${SLUG}/dong-hanh`
const SHIPPING = { recipient: "Nguyễn Lan", phone: "0901234567", address: "12 Lý Thường Kiệt, Hà Nội" }

interface MockSession {
  user: { id: string; email: string | null; name: string | null }
  accessToken: string
}

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  serviceHandler: (() => undefined) as Handler,
  serviceCalls: [] as Call[],
}))
const getSessionMock = vi.hoisted(() =>
  vi.fn(async (): Promise<MockSession | null> => ({
    user: { id: USER, email: null, name: "Lan Nguyễn" },
    accessToken: "backer-token",
  }))
)
const requireSessionMock = vi.hoisted(() => vi.fn())
const dbAsMock = vi.hoisted(() => vi.fn((_token?: string) => fakeDb((call) => state.handler(call), state.calls)))
const dbServiceMock = vi.hoisted(() => vi.fn(() => fakeDb((call) => state.serviceHandler(call), state.serviceCalls)))
const notFoundMock = vi.hoisted(() =>
  vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  })
)
const redirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>()
  return { ...actual, cache: <T extends (...args: never[]) => unknown>(fn: T): T => fn }
})
vi.mock("next/navigation", () => ({ notFound: notFoundMock, redirect: redirectMock }))
vi.mock("@/lib/auth/session", () => ({ getSession: getSessionMock, requireSession: requireSessionMock }))
vi.mock("@/lib/supabase", () => ({ dbAs: dbAsMock, dbService: dbServiceMock }))
vi.mock("./actions", () => ({ savePledge: vi.fn(async () => null), cancelPledge: vi.fn(async () => null) }))
// Keep the real form markup while observing the defaults the RSC passes across the client boundary.
vi.mock("./PledgeForm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./PledgeForm")>()
  return { ...actual, PledgeForm: vi.fn(actual.PledgeForm) }
})

const { default: PledgePage, generateMetadata } = await import("./page")
const { PledgeForm } = await import("./PledgeForm")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function campaignRow(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN,
    slug: SLUG,
    type: "back",
    funding_model: "all_or_nothing",
    category_id: null,
    title: "Dự án đèn",
    summary: null,
    story: null,
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 50_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: null,
    ends_at: "2999-01-01T00:00:00.000Z",
    payment_window_days: 7,
    status: "live",
    submitted_at: null,
    approved_at: null,
    outcome_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    category: null,
    cover: null,
    ...overrides,
  }
}

function tierRow(id = TIER, overrides: Partial<PublicRewardTier> = {}): PublicRewardTier {
  return {
    id,
    campaign_id: CAMPAIGN,
    title: "Đèn bàn",
    description: null,
    min_amount: 200_000,
    quantity_limit: null,
    quantity_claimed: 0,
    quantity_remaining: null,
    estimated_delivery: null,
    requires_shipping: false,
    shipping_note: null,
    sort_order: 0,
    is_early_bird: false,
    available_until: null,
    ...overrides,
  }
}

function pledgeRow(overrides: Partial<OwnPledge> = {}): OwnPledge {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    campaign_id: CAMPAIGN,
    kind: "pledge",
    intended_amount: 350_000,
    received_amount: 0,
    reference_code: "GVABCDEFG",
    status: "pledged",
    reward_tier_id: TIER,
    shipping_address: SHIPPING,
    public_name: "Lan",
    is_anonymous: true,
    message: "Chúc dự án thành công",
    payment_due_at: null,
    refund_due_at: null,
    fulfillment_status: null,
    fulfillment_note: null,
    fulfillment_updated_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    ...overrides,
  }
}

function setup({
  campaign = campaignRow() as PublicCampaign | null,
  tiers = [tierRow()],
  pledges = [] as OwnPledge[],
  organizerId = null as string | null,
  ambassador = null as { ref_code: string; display_name: string } | null,
} = {}) {
  state.handler = (call) => {
    if (call.target === "campaigns") return { data: campaign }
    if (call.target === "public_reward_tiers") return { data: tiers }
    if (call.target === "contributions") return { data: pledges }
    if (call.target === "rpc:managed_campaigns") return { data: organizerId ? { organizer_id: organizerId } : null }
    if (call.target === "rpc:public_ambassador_ref") return { data: ambassador ? [ambassador] : [] }
    throw new Error(`Unexpected read: ${call.target}`)
  }
}

function page(query: Record<string, string | string[] | undefined> = {}, slug = SLUG) {
  return PledgePage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) })
}

async function renderPage(query: Record<string, string | string[] | undefined> = {}, slug = SLUG) {
  const html = renderToStaticMarkup(await page(query, slug))
  return { html, doc: new DOMParser().parseFromString(html, "text/html") }
}

function formProps(): ComponentProps<typeof PledgeForm> {
  expect(PledgeForm).toHaveBeenCalledTimes(1)
  return vi.mocked(PledgeForm).mock.calls[0][0]
}

beforeEach(() => {
  vi.clearAllMocks()
  state.calls.length = 0
  state.serviceCalls.length = 0
  state.serviceHandler = () => undefined
  getSessionMock.mockResolvedValue({
    user: { id: USER, email: null, name: "Lan Nguyễn" },
    accessToken: "backer-token",
  })
  setup()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("PledgePage (/chien-dich/[slug]/dong-hanh, DOS/Give#216 & #820)", () => {
  describe("generateMetadata (DOS/Give#820)", () => {
    it("builds campaign-specific OpenGraph and Twitter cards with robots noindex and zero PII", async () => {
      setup({
        campaign: campaignRow({
          title: "Đèn năng lượng mặt trời Bản Mây",
          summary: "Thắp sáng góc học tập cho 120 học sinh vùng cao.",
        }),
      })

      const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

      expect(getSessionMock).not.toHaveBeenCalled()
      expect(requireSessionMock).not.toHaveBeenCalled()
      expect(dbAsMock).toHaveBeenCalledExactlyOnceWith()
      expect(meta.title).toBe("Đồng hành: Đèn năng lượng mặt trời Bản Mây")
      expect(meta.description).toContain("Thắp sáng góc học tập cho 120 học sinh vùng cao.")
      expect(meta.description).toContain("0 ₫ thu trước")
      expect(meta.robots).toStrictEqual({ index: false, follow: false })
      expect(meta.openGraph).toStrictEqual({
        type: "website",
        siteName: "Give",
        locale: "vi_VN",
        title: "Đồng hành: Đèn năng lượng mặt trời Bản Mây",
        description: meta.description,
        url: `/chien-dich/${SLUG}/dong-hanh`,
        images: [
          {
            url: `/chien-dich/${SLUG}/opengraph-image`,
            width: 1200,
            height: 630,
            alt: "Đèn năng lượng mặt trời Bản Mây",
          },
        ],
      })
      expect(meta.twitter).toStrictEqual({
        card: "summary_large_image",
        title: "Đồng hành: Đèn năng lượng mặt trời Bản Mây",
        description: meta.description,
        images: [`/chien-dich/${SLUG}/opengraph-image`],
      })
    })

    it("provides a concise default Vietnamese description when campaign.summary is null", async () => {
      setup({ campaign: campaignRow({ summary: null }) })
      const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

      expect(meta.title).toBe("Đồng hành: Dự án đèn")
      expect(meta.description).toContain("Dự án đèn")
      expect(meta.description).toContain("0 ₫ thu trước — chỉ thanh toán khi dự án đạt 100% mục tiêu")
      expect(meta.robots).toStrictEqual({ index: false, follow: false })
    })

    it("truncates an oversized campaign summary cleanly while keeping the 0 ₫ upfront guarantee", async () => {
      setup({ campaign: campaignRow({ summary: "A".repeat(160) }) })
      const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

      expect(meta.description).toContain(`${"A".repeat(119)}…`)
      expect(meta.description).toContain("0 ₫ thu trước")
    })

    it.each([
      { label: "invalid slug", slug: "Du-An-Sai!!", campaign: campaignRow() },
      { label: "missing campaign", slug: SLUG, campaign: null },
      { label: "draft campaign", slug: SLUG, campaign: campaignRow({ status: "draft" }) },
      { label: "in_review campaign", slug: SLUG, campaign: campaignRow({ status: "in_review" }) },
      { label: "approved campaign", slug: SLUG, campaign: campaignRow({ status: "approved" }) },
      { label: "suspended campaign", slug: SLUG, campaign: campaignRow({ status: "suspended" }) },
      { label: "cancelled campaign", slug: SLUG, campaign: campaignRow({ status: "cancelled" }) },
      { label: "give charity campaign", slug: SLUG, campaign: campaignRow({ type: "give" }) },
    ])("falls back cleanly to generic noindex metadata for $label", async ({ slug, campaign }) => {
      setup({ campaign })
      const meta = await generateMetadata({ params: Promise.resolve({ slug }) })

      expect(meta).toStrictEqual({
        title: "Ủng hộ dự án",
        robots: { index: false, follow: false },
      })
    })

    it("falls back cleanly to generic noindex metadata when the database read throws", async () => {
      state.handler = () => ({ error: { code: "XX000", message: "db down" } })
      const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

      expect(meta).toStrictEqual({
        title: "Ủng hộ dự án",
        robots: { index: false, follow: false },
      })
    })
  })

  describe("unauthenticated PublicPledgePreview (DOS/Give#820)", () => {
    beforeEach(() => {
      getSessionMock.mockResolvedValue(null)
    })

    it("renders PublicPledgePreview instead of cold-redirecting to login, with InfoTip, semantic tokens, and zero jargon", async () => {
      const { html, doc } = await renderPage()

      expect(getSessionMock).toHaveBeenCalledOnce()
      expect(requireSessionMock).not.toHaveBeenCalled()
      expect(redirectMock).not.toHaveBeenCalled()
      expect(PledgeForm).not.toHaveBeenCalled()
      expect(dbAsMock).toHaveBeenCalledExactlyOnceWith()
      expect(state.calls.map((c) => c.target)).toEqual(["campaigns", "public_reward_tiers"])

      const preview = doc.querySelector("[data-public-pledge-preview]")
      expect(preview).not.toBeNull()
      expect(doc.querySelector("h1")?.textContent).toBe("Dự án đèn")
      expect(doc.querySelector("[data-upfront-guarantee]")?.textContent).toContain(
        "0 ₫ thu trước — chỉ thanh toán khi dự án đạt 100% mục tiêu"
      )

      const infotipPopover = doc.querySelector("#pledge-upfront-guarantee-info")
      expect(doc.querySelector("[data-upfront-guarantee] #pledge-upfront-guarantee-info")).not.toBeNull()
      expect(infotipPopover?.getAttribute("data-slot")).toBe("infotip-popover")
      expect(infotipPopover?.textContent).toContain("chuyển khoản trực tiếp qua VietQR")
      expect(infotipPopover?.textContent).toContain("7 ngày")

      expect(
        doc.querySelector('[data-upfront-guarantee] [data-slot="infotip-trigger"]')?.getAttribute("aria-label")
      ).toBe("Giải thích cam kết 0 đồng thu trước khi đồng hành dự án")

      // Mobile (< lg) compact 1-line 0 ₫ thu trước strip + InfoTip; full sticky aside kept on lg:
      const mobileTerms = doc.querySelector("[data-pledge-terms-mobile]")
      expect(mobileTerms).not.toBeNull()
      expect(mobileTerms?.className).toContain("lg:hidden")
      expect(mobileTerms?.textContent).toContain("0 ₫ thu trước")
      expect(mobileTerms?.querySelector('[data-slot="infotip-trigger"]')?.getAttribute("aria-label")).toBe(
        "Xem chi tiết điều kiện cam kết 0 đồng thu trước"
      )
      expect(doc.querySelector("#pledge-terms-mobile-info")?.getAttribute("data-slot")).toBe("infotip-popover")
      expect(doc.querySelector('aside[aria-labelledby="pledge-terms"]')?.className).toContain("hidden")
      expect(doc.querySelector('aside[aria-labelledby="pledge-terms"]')?.className).toContain("lg:block")

      const primaryButtons = doc.querySelectorAll(".btn-primary")
      expect(primaryButtons).toHaveLength(1)
      const loginCta = doc.querySelector("[data-pledge-login-cta]")
      expect(loginCta?.textContent?.trim()).toBe("Đăng nhập để xác nhận cam kết")
      expect(loginCta?.getAttribute("href")).toBe(`/auth/login?return_path=${encodeURIComponent(RETURN_PATH)}`)

      const backLink = Array.from(doc.querySelectorAll(`a[href="/chien-dich/${SLUG}"]`)).find(
        (a) => a.textContent?.trim() === "Về trang dự án"
      )
      expect(backLink?.className).toContain("min-h-11")

      // Unique IDs, DESIGN.md v2 semantic tokens only, and zero leaked engineering / auth jargon
      const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|amber|red)-/
      )
      expect(doc.body.textContent).not.toMatch(/all-or-nothing|zero-custody|append-only|\bRAM\b|DOS\.Me/i)
    })

    it("highlights preselected reward tier details alongside available tiers summary and preserves ?tier= & verified ?ref= in login return_path", async () => {
      const selected = tierRow(TIER, {
        title: "Bộ đèn học năng lượng mặt trời",
        description: "Kèm tấm pin sạc và cáp nối 3m.",
        min_amount: 350_000,
        quantity_limit: 20,
        quantity_claimed: 16,
        quantity_remaining: 4,
        estimated_delivery: "2027-03-01",
        requires_shipping: true,
        is_early_bird: true,
        available_until: "2998-06-01T00:00:00.000Z",
      })
      const second = tierRow(OTHER_TIER, {
        title: "Gói tri ân lớp học",
        min_amount: 1_000_000,
        quantity_limit: null,
        quantity_remaining: null,
      })
      setup({
        tiers: [selected, second],
        ambassador: { ref_code: "ab23cd45ef", display_name: "Minh Anh KOL" },
      })

      const { doc } = await renderPage({ tier: TIER.toUpperCase(), ref: "AB23CD45EF" })

      const highlight = doc.querySelector(`[data-preselected-tier="${TIER}"]`)
      expect(highlight).not.toBeNull()
      const highlightText = highlight?.textContent?.replace(/\u00a0/g, " ") ?? ""
      expect(highlightText).toContain("Phần quà đã chọn")
      expect(highlightText).toContain("Ưu đãi Early Bird")
      expect(highlightText).toContain("Bộ đèn học năng lượng mặt trời")
      expect(highlightText).toContain("Từ 350.000 ₫")
      expect(highlightText).toContain("Dự kiến giao: Tháng 3/2027")
      expect(highlightText).toContain("Còn 4/20 suất")
      expect(highlightText).toContain("Cần địa chỉ nhận quà")

      const summary = doc.querySelector("[data-available-tiers-summary]")
      expect(summary).not.toBeNull()
      const summaryText = summary?.textContent?.replace(/\u00a0/g, " ") ?? ""
      expect(summaryText).toContain("2/2 phần quà đang mở")
      expect(summaryText).toContain("Gói tri ân lớp học")
      expect(summaryText).toContain("Ủng hộ không nhận quà")

      const switchTierLink = summary?.querySelector(
        `a[href="/chien-dich/${SLUG}/dong-hanh?tier=${OTHER_TIER}&ref=ab23cd45ef"]`
      )
      expect(switchTierLink).not.toBeNull()
      expect(switchTierLink?.className).toContain("min-h-11")

      const badge = doc.querySelector("[data-ambassador-badge]")
      expect(badge).not.toBeNull()
      expect(badge?.textContent).toContain("Người đồng hành lan tỏa")
      expect(badge?.textContent).toContain("Minh Anh KOL")

      const expectedReturnPath = `/chien-dich/${SLUG}/dong-hanh?tier=${TIER}&ref=ab23cd45ef`
      const loginCta = doc.querySelector("[data-pledge-login-cta]")
      expect(loginCta?.getAttribute("href")).toBe(`/auth/login?return_path=${encodeURIComponent(expectedReturnPath)}`)
    })

    it("rejects unverified ?ref= codes (both malformed and DB-inactive) and strips unknown/extra query params from login return_path", async () => {
      setup({ tiers: [tierRow(TIER, { quantity_remaining: 5 })], ambassador: null })

      // 1. Valid format code (`deadbeef99`) that does NOT exist as an active ambassador in DB
      const { html: unverifiedHtml, doc: unverifiedDoc } = await renderPage({
        tier: TIER,
        ref: "deadbeef99",
        utm_source: "zalo",
      })
      expect(state.calls.some((c) => c.target === "rpc:public_ambassador_ref")).toBe(true)
      expect(unverifiedDoc.querySelector("[data-ambassador-badge]")).toBeNull()
      expect(unverifiedHtml).not.toContain("deadbeef99")
      expect(unverifiedHtml).not.toContain("utm_source")
      const ctaHref = unverifiedDoc.querySelector("[data-pledge-login-cta]")?.getAttribute("href")
      expect(ctaHref).toBe(`/auth/login?return_path=${encodeURIComponent(`${RETURN_PATH}?tier=${TIER}`)}`)
      expect(unverifiedDoc.querySelector(`[data-preselected-tier="${TIER}"]`)?.textContent).toContain("Còn 5 suất")

      // 2. Malformed `?ref=` + unknown `?tier=` UUID
      state.calls.length = 0
      const { html: malformedHtml, doc: malformedDoc } = await renderPage({
        tier: UNKNOWN_TIER,
        ref: "evil!!<script>alert(1)</script>",
      })
      expect(state.calls.some((c) => c.target === "rpc:public_ambassador_ref")).toBe(false)
      expect(malformedDoc.querySelector("[data-ambassador-badge]")).toBeNull()
      expect(malformedDoc.querySelector("[data-preselected-tier]")).toBeNull()
      expect(malformedHtml).not.toContain("evil")
      expect(malformedHtml).not.toContain("<script>")
      expect(malformedDoc.querySelector("[data-pledge-login-cta]")?.getAttribute("href")).toBe(
        `/auth/login?return_path=${encodeURIComponent(RETURN_PATH)}`
      )
    })

    it.each([
      { label: "sold out", overrides: { quantity_limit: 10, quantity_remaining: 0 } },
      { label: "expired", overrides: { is_early_bird: true, available_until: "2020-01-01T00:00:00.000Z" } },
    ])("warns and omits ?tier= from login return_path when requested tier is $label", async ({ overrides }) => {
      const unavailableTier = tierRow(TIER, { title: "Gói giới hạn", ...overrides })
      const openTier = tierRow(OTHER_TIER, { title: "Gói tiêu chuẩn", min_amount: 250_000 })
      setup({ tiers: [unavailableTier, openTier] })

      const { doc } = await renderPage({ tier: TIER })
      expect(doc.querySelector("[data-preselected-tier]")).toBeNull()
      expect(doc.body.textContent).toContain("Phần quà bạn chọn hiện không còn nhận cam kết mới")
      expect(doc.body.textContent).toContain("1/2 phần quà đang mở")
      expect(doc.querySelector("[data-pledge-login-cta]")?.textContent?.trim()).toBe("Đăng nhập để xác nhận cam kết")
      expect(doc.querySelector("[data-pledge-login-cta]")?.getAttribute("href")).toBe(
        `/auth/login?return_path=${encodeURIComponent(RETURN_PATH)}`
      )
      expect(doc.body.textContent).not.toContain("DOS.Me")
    })

    it.each([null, "draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const)(
      "returns notFound for missing or non-public campaign (%s) when unauthenticated",
      async (status) => {
        setup({ campaign: status ? campaignRow({ status }) : null })
        await expect(page()).rejects.toThrow("NEXT_NOT_FOUND")
        expect(notFoundMock).toHaveBeenCalledOnce()
      }
    )

    it("redirects a give campaign to /chien-dich/[slug] cleanly when unauthenticated", async () => {
      setup({ campaign: campaignRow({ type: "give" }) })
      await expect(page()).rejects.toThrow(`NEXT_REDIRECT:/chien-dich/${SLUG}`)
      expect(redirectMock).toHaveBeenCalledWith(`/chien-dich/${SLUG}`)
    })

    it("shows closed pledge notice on non-accepting public back campaigns when unauthenticated", async () => {
      setup({ campaign: campaignRow({ status: "succeeded" }) })
      const { doc } = await renderPage({ tier: TIER })

      expect(doc.querySelector("[data-preselected-tier]")).toBeNull()
      expect(doc.body.textContent).toContain("Dự án hiện không nhận cam kết")
      expect(doc.querySelectorAll(".btn-primary")).toHaveLength(0)
      expect(doc.querySelector("[data-pledge-login-cta]")?.textContent?.trim()).toBe("Đăng nhập để xem cam kết đã tạo")
      expect(doc.querySelector("[data-pledge-login-cta]")?.getAttribute("href")).toBe(
        `/auth/login?return_path=${encodeURIComponent(RETURN_PATH)}`
      )
      expect(doc.body.textContent).not.toContain("DOS.Me")
    })
  })

  describe("routing and signed-in session", () => {
    it.each(["", "Du-an", "du--an", "-du-an", "du-an-", "du_an", "dự-án", "a".repeat(81)])(
      "rejects invalid slug %j before authenticating or reading the database",
      async (slug) => {
        await expect(page({}, slug)).rejects.toThrow("NEXT_NOT_FOUND")
        expect(notFoundMock).toHaveBeenCalledOnce()
        expect(getSessionMock).not.toHaveBeenCalled()
        expect(requireSessionMock).not.toHaveBeenCalled()
        expect(dbAsMock).not.toHaveBeenCalled()
        expect(state.calls).toEqual([])
      }
    )

    it("accepts an 80-character slug", async () => {
      const slug = "a".repeat(80)
      await page({}, slug)
      expect(getSessionMock).toHaveBeenCalledOnce()
      expect(requireSessionMock).not.toHaveBeenCalled()
      expect(op(state.calls[0], "eq")).toEqual(["slug", slug])
    })

    it.each([
      { query: {} },
      { query: { tier: TIER.toUpperCase() } },
      { query: { tier: "not-a-uuid" } },
      { query: { tier: "" } },
      { query: { tier: [TIER, OTHER_TIER] } },
    ])("reads signed-in backer data under their JWT for $query", async ({ query }) => {
      await page(query)
      expect(getSessionMock).toHaveBeenCalledOnce()
      expect(requireSessionMock).not.toHaveBeenCalled()
      expect(dbAsMock).toHaveBeenCalledWith("backer-token")
      const ownRead = state.calls.find((call) => call.target === "contributions")
      expect(ownRead?.ops).toContainEqual(["eq", "contributor_user_id", USER])
      expect(ownRead?.ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
    })

    it.each(["campaigns", "public_reward_tiers", "contributions"])(
      "redirects a rejected session from %s to login with the normalized tier return path",
      async (target) => {
        const read = state.handler
        state.handler = (call) => (call.target === target ? { error: { code: "PGRST301" } } : read(call))
        const path = `${RETURN_PATH}?tier=${TIER}`
        const login = `/auth/login?return_path=${encodeURIComponent(path)}`
        await expect(page({ tier: TIER.toUpperCase() })).rejects.toThrow(`NEXT_REDIRECT:${login}`)
        expect(redirectMock).toHaveBeenCalledWith(login)
      }
    )

    it("drops an invalid tier when returning to login for PGRST303", async () => {
      state.handler = () => ({ error: { code: "PGRST303" } })
      await expect(page({ tier: "bad" })).rejects.toThrow(
        `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent(RETURN_PATH)}`
      )
    })

    it("propagates database errors that do not reject the session", async () => {
      const error = { code: "XX000", message: "database unavailable" }
      state.handler = () => ({ error })
      await expect(page()).rejects.toBe(error)
      expect(redirectMock).not.toHaveBeenCalled()
      expect(notFoundMock).not.toHaveBeenCalled()
    })

    it.each([null, "draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const)(
      "returns notFound for a missing or non-public campaign (%s)",
      async (status) => {
        setup({ campaign: status ? campaignRow({ status }) : null })
        await expect(page()).rejects.toThrow("NEXT_NOT_FOUND")
        expect(notFoundMock).toHaveBeenCalledOnce()
        expect(state.calls.map((call) => call.target)).toEqual(["campaigns"])
      }
    )

    it("redirects a give campaign to its campaign page", async () => {
      setup({ campaign: campaignRow({ type: "give" }) })
      await expect(page()).rejects.toThrow(`NEXT_REDIRECT:/chien-dich/${SLUG}`)
      expect(redirectMock).toHaveBeenCalledWith(`/chien-dich/${SLUG}`)
      expect(state.calls.map((call) => call.target)).toEqual(["campaigns"])
    })
  })

  describe("pledge defaults", () => {
    it("uses the session name and an unselected tier for a new pledge with rewards", async () => {
      const { doc } = await renderPage()
      expect(formProps().defaults).toEqual({
        tier: "",
        amount: null,
        public_name: "Lan Nguyễn",
        anonymous: false,
        message: "",
        shipping: null,
      })
      expect(formProps().changing).toBe(false)
      expect(formProps().minContribution).toBe(20_000)
      expect(doc.querySelector('input[name="tier"]:checked')).toBeNull()
      expect(doc.querySelector('button[type="submit"]')?.textContent).toBe("Cam kết ủng hộ")
    })

    it("uses an empty display name when the session has no name", async () => {
      getSessionMock.mockResolvedValueOnce({
        user: { id: USER, email: null, name: null },
        accessToken: "backer-token",
      })
      await renderPage()
      expect(formProps().defaults.public_name).toBe("")
    })

    it("defaults to NO_REWARD when no tiers exist, even with an unknown tier query", async () => {
      setup({ tiers: [] })
      const { doc } = await renderPage({ tier: UNKNOWN_TIER })
      expect(formProps().defaults.tier).toBe(NO_REWARD)
      expect(doc.querySelector('input[name="tier"]:checked')?.getAttribute("value")).toBe(NO_REWARD)
    })

    it("preselects an existing available tier from a lowercased UUID query", async () => {
      const { doc } = await renderPage({ tier: TIER.toUpperCase() })
      expect(formProps().defaults.tier).toBe(TIER)
      expect(doc.querySelector('input[name="tier"]:checked')?.getAttribute("value")).toBe(TIER)
    })

    it.each(["unknown", "sold out"])("ignores an %s query tier for a new pledge", async (kind) => {
      setup({ tiers: [tierRow(TIER, { quantity_remaining: kind === "sold out" ? 0 : null })] })
      await renderPage({ tier: kind === "unknown" ? UNKNOWN_TIER : TIER })
      expect(formProps().defaults).toMatchObject({ tier: "", amount: null })
    })

    it.each([
      { label: "absent", query: {} },
      { label: "same", query: { tier: TIER } },
      { label: "unknown", query: { tier: UNKNOWN_TIER } },
      { label: "sold out", query: { tier: OTHER_TIER } },
    ])("preserves an open pledge's tier, amount and profile for a $label query", async ({ query }) => {
      setup({ tiers: [tierRow(), tierRow(OTHER_TIER, { quantity_remaining: 0 })], pledges: [pledgeRow()] })
      await renderPage(query)
      expect(formProps().defaults).toEqual({
        tier: TIER,
        amount: 350_000,
        public_name: "Lan",
        anonymous: true,
        message: "Chúc dự án thành công",
        shipping: SHIPPING,
      })
    })

    it("keeps an open pledge's sold-out tier as the fallback", async () => {
      setup({ tiers: [tierRow(TIER, { quantity_remaining: 0 })], pledges: [pledgeRow()] })
      await renderPage({ tier: TIER })
      expect(formProps().defaults).toMatchObject({ tier: TIER, amount: 350_000 })
    })

    it("uses NO_REWARD and empty nullable profile fields for an open pledge without a reward", async () => {
      setup({
        pledges: [
          pledgeRow({
            reward_tier_id: null,
            public_name: null,
            message: null,
            shipping_address: null,
            is_anonymous: false,
          }),
        ],
      })
      await renderPage()
      expect(formProps().defaults).toEqual({
        tier: NO_REWARD,
        amount: 350_000,
        public_name: "",
        anonymous: false,
        message: "",
        shipping: null,
      })
    })

    it("resets the amount when a query switches an open pledge to another available tier", async () => {
      setup({ tiers: [tierRow(), tierRow(OTHER_TIER)], pledges: [pledgeRow()] })
      await renderPage({ tier: OTHER_TIER })
      expect(formProps().defaults).toMatchObject({ tier: OTHER_TIER, amount: null })
    })
  })

  describe("page branches", () => {
    it.each([true, false])(
      "shows an open pledge with RefCode and cancellation only while accepting=%s",
      async (accepting) => {
        setup({ campaign: campaignRow({ status: accepting ? "live" : "settling" }), pledges: [pledgeRow()] })
        const { doc } = await renderPage()
        const title = Array.from(doc.querySelectorAll("p")).find(
          (p) => p.textContent === `Bạn đã cam kết ${formatVnd(350_000)}`
        )!
        expect(title).toBeTruthy()
        const callout = title.closest("div.rounded-md")!
        expect(callout.querySelector(".text-primary svg")).toBeTruthy()
        const code = callout.querySelector('span[translate="no"]')!
        expect(code.textContent).toBe("GVABCDEFG")
        for (const token of [
          "font-mono",
          "font-semibold",
          "tracking-wide",
          "whitespace-nowrap",
          "text-fg",
          "text-[length:max(1.125em,1rem)]",
        ])
          expect(code.classList.contains(token)).toBe(true)
        const copyBtn = Array.from(callout.querySelectorAll('button[type="button"]')).find((b) =>
          b.textContent?.includes("mã cam kết GVABCDEFG")
        )!
        expect(copyBtn).toBeTruthy()
        for (const token of ["min-h-11", "px-3", "text-sm", "print:hidden"]) {
          expect(copyBtn.classList.contains(token)).toBe(true)
        }
        expect(copyBtn.parentElement?.classList.contains("min-w-0")).toBe(true)
        const link = callout.querySelector('a[href="/quan-ly/ung-ho/GVABCDEFG"]')!
        expect(link.textContent).toBe("Xem cam kết")
        expect(Array.from(callout.querySelectorAll("button")).some((b) => b.textContent === "Hủy cam kết")).toBe(
          accepting
        )
        if (accepting) {
          expect(formProps().changing).toBe(true)
          expect(doc.body.textContent).toContain("Lưu thay đổi")
        } else {
          expect(PledgeForm).not.toHaveBeenCalled()
          expect(doc.body.textContent).toContain("Dự án hiện không nhận cam kết")
        }
      }
    )

    it("hides the form for the campaign's organizer", async () => {
      setup({ organizerId: USER })
      const { doc } = await renderPage()
      expect(PledgeForm).not.toHaveBeenCalled()
      expect(doc.querySelector("form")).toBeNull()
      expect(doc.body.textContent).toContain("Đây là dự án của bạn")
      expect(doc.body.textContent).not.toContain("Dự án hiện không nhận cam kết")
    })

    it("allows a user who is not this campaign's organizer to pledge", async () => {
      setup({ organizerId: "another-organizer" })
      await renderPage()
      expect(formProps().changing).toBe(false)
    })

    it.each(["payment_due", "partially_paid", "paid", "lapsed", "refund_due", "refunded"] as const)(
      "shows a later %s pledge with its status badge instead of a form or closed notice",
      async (status) => {
        setup({ campaign: campaignRow({ status: "settling" }), pledges: [pledgeRow({ status })] })
        const { doc } = await renderPage()
        expect(PledgeForm).not.toHaveBeenCalled()
        expect(doc.body.textContent).toContain("Bạn đã có cam kết cho dự án này")
        expect(doc.body.textContent).toContain(formatVnd(350_000))
        const badge = Array.from(doc.querySelectorAll("span.inline-flex")).find(
          (s) => s.textContent === PLEDGE_STATUS_LABELS[status]
        )
        expect(badge).toBeTruthy()
        expect(doc.querySelector('a[href="/quan-ly/ung-ho/GVABCDEFG"]')?.textContent).toBe("Xem cam kết")
        expect(doc.body.textContent).not.toContain("Hủy cam kết")
        expect(doc.body.textContent).not.toContain("Dự án hiện không nhận cam kết")
      }
    )

    it("blocks a new pledge for a later pledge even while the campaign is accepting", async () => {
      setup({ pledges: [pledgeRow({ status: "paid" })] })
      const { doc } = await renderPage()
      expect(PledgeForm).not.toHaveBeenCalled()
      expect(doc.querySelector("form")).toBeNull()
      expect(doc.body.textContent).toContain("Bạn đã có cam kết cho dự án này")
      expect(doc.body.textContent).not.toContain("Dự án hiện không nhận cam kết")
    })

    it("ignores cancelled pledges when deciding whether to render the form", async () => {
      setup({ pledges: [pledgeRow({ status: "cancelled" })] })
      const { doc } = await renderPage()
      expect(formProps().changing).toBe(false)
      expect(doc.body.textContent).not.toContain("Bạn đã có cam kết cho dự án này")
    })

    it("prefers an open pledge over an older later pledge", async () => {
      setup({ pledges: [pledgeRow({ status: "paid", reference_code: "GVOLDPAID" }), pledgeRow()] })
      const { doc } = await renderPage()
      expect(formProps().changing).toBe(true)
      expect(doc.body.textContent).not.toContain("Bạn đã có cam kết cho dự án này")
      expect(doc.body.textContent).not.toContain("GVOLDPAID")
    })

    it.each([
      { status: "settling" },
      { status: "succeeded" },
      { status: "failed" },
      { status: "closed" },
      { ends_at: "2000-01-01T00:00:00.000Z" },
      { ends_at: null },
      { starts_at: "2998-01-01T00:00:00.000Z" },
    ] satisfies Partial<PublicCampaign>[])(
      "hides the form when the campaign is not accepting: %j",
      async (overrides) => {
        setup({ campaign: campaignRow(overrides) })
        const { doc } = await renderPage()
        expect(PledgeForm).not.toHaveBeenCalled()
        expect(doc.querySelector("form")).toBeNull()
        expect(doc.body.textContent).toContain("Dự án hiện không nhận cam kết")
        expect(doc.body.textContent).not.toContain("Bạn đã có cam kết cho dự án này")
      }
    )

    it("ignores ?tier for an expired Early Bird tier (DOS/Give#317)", async () => {
      const expiredTier = tierRow(TIER, {
        title: "Early Bird Hết Hạn",
        is_early_bird: true,
        available_until: "2020-01-01T00:00:00.000Z",
        quantity_remaining: 5,
      })
      const activeTier = tierRow(OTHER_TIER, { title: "Mức Thường", min_amount: 300_000 })
      setup({ tiers: [expiredTier, activeTier], pledges: [] })
      await renderPage({ tier: TIER })
      expect(formProps().defaults.tier).toBe("")
    })

    it("reassures a backer holding an existing open pledge on an expired Early Bird tier while allowing cancel or switch (DOS/Give#317)", async () => {
      const expiredTier = tierRow(TIER, {
        title: "Early Bird Hết Hạn",
        is_early_bird: true,
        available_until: "2020-01-01T00:00:00.000Z",
        quantity_remaining: 5,
      })
      const activeTier = tierRow(OTHER_TIER, { title: "Mức Thường", min_amount: 300_000 })
      setup({ tiers: [expiredTier, activeTier], pledges: [pledgeRow({ reward_tier_id: TIER })] })
      const { doc } = await renderPage()
      expect(doc.body.textContent).toContain("vẫn giữ nguyên hiệu lực")
      expect(doc.body.textContent).toContain(
        "Bạn có thể giữ nguyên, hủy cam kết, hoặc chuyển sang một phần quà khác bên dưới."
      )
      expect(doc.querySelector('a[href="/quan-ly/ung-ho/GVABCDEFG"]')?.textContent).toBe("Xem cam kết")
      expect(doc.body.textContent).toContain("Hủy cam kết")
      expect(formProps().changing).toBe(true)
      expect(formProps().currentTierId).toBe(TIER)
      expect(formProps().defaults.tier).toBe("")
    })

    it("omits cancel/switch reassurance sentence for expired Early Bird tier once campaign stops accepting pledges (DOS/Give#331)", async () => {
      const expiredTier = tierRow(TIER, {
        title: "Early Bird Hết Hạn",
        is_early_bird: true,
        available_until: "2020-01-01T00:00:00.000Z",
        quantity_remaining: 5,
      })
      setup({
        campaign: campaignRow({ status: "settling" }),
        tiers: [expiredTier],
        pledges: [pledgeRow({ reward_tier_id: TIER })],
      })
      const { doc } = await renderPage()
      expect(doc.body.textContent).toContain("vẫn giữ nguyên hiệu lực.")
      expect(doc.body.textContent).not.toContain(
        "Bạn có thể giữ nguyên, hủy cam kết, hoặc chuyển sang một phần quà khác bên dưới."
      )
      expect(PledgeForm).not.toHaveBeenCalled()
    })

    it("shows verified ?ref= attribution note, passes hidden field, and preserves returnPath on rejected session (DOS/Give#319)", async () => {
      setup({ ambassador: { ref_code: "ab23cd45ef", display_name: "Minh Anh KOL" } })
      const { doc } = await renderPage({ tier: TIER, ref: "AB23CD45EF" })
      expect(getSessionMock).toHaveBeenCalledOnce()
      expect(requireSessionMock).not.toHaveBeenCalled()
      expect(doc.body.textContent).toContain("Bạn đang ủng hộ qua lời kêu gọi của Minh Anh KOL.")
      expect(doc.querySelector('input[name="ambassador_ref"]')?.getAttribute("value")).toBe("ab23cd45ef")

      state.handler = () => ({ error: { code: "PGRST301" } })
      const expectedPath = `/chien-dich/${SLUG}/dong-hanh?tier=${TIER}&ref=ab23cd45ef`
      await expect(page({ tier: TIER, ref: "AB23CD45EF" })).rejects.toThrow(
        `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent(expectedPath)}`
      )
    })

    it("fails open silently when ?ref= is malformed or unknown (DOS/Give#319)", async () => {
      const { doc } = await renderPage({ ref: "invalid!!<script>" })
      expect(getSessionMock).toHaveBeenCalledOnce()
      expect(requireSessionMock).not.toHaveBeenCalled()
      expect(doc.querySelector('input[name="ambassador_ref"]')).toBeNull()
      expect(doc.body.textContent).not.toContain("qua lời kêu gọi của")
      expect(state.calls.some((c) => c.target === "rpc:public_ambassador_ref")).toBe(false)
    })

    it("trims whitespace-padded open.reference_code in RefCode, CopyButton clipboard value, and detail link, and omits blank codes cleanly (DOS/Give#1311)", async () => {
      setup({ pledges: [pledgeRow({ reference_code: "  GVPAD1311  " })] })
      const element = await page()
      const html = renderToStaticMarkup(element)
      const doc = new DOMParser().parseFromString(html, "text/html")

      const title = Array.from(doc.querySelectorAll("p")).find(
        (p) => p.textContent === `Bạn đã cam kết ${formatVnd(350_000)}`
      )!
      const callout = title.closest("div.rounded-md")!
      expect(callout.querySelector('span[translate="no"]')?.textContent).toBe("GVPAD1311")
      expect(callout.querySelector('a[href="/quan-ly/ung-ho/GVPAD1311"]')?.textContent).toBe("Xem cam kết")

      // Interactive clipboard verification on mounted CopyButton
      globalThis.IS_REACT_ACT_ENVIRONMENT = true
      const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
      const writeText = vi.fn(async (_value: string) => {})
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText },
      })

      const container = document.createElement("div")
      document.body.append(container)
      const root = createRoot(container)
      try {
        act(() => {
          root.render(element)
        })
        const copyBtn = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')].find((btn) =>
          btn.textContent?.includes("mã cam kết GVPAD1311")
        )!
        expect(copyBtn).toBeDefined()
        for (const token of ["min-h-11", "px-3", "text-sm", "print:hidden"]) {
          expect(copyBtn.className).toContain(token)
        }
        await act(async () => {
          copyBtn.click()
          await Promise.resolve()
        })
        expect(writeText).toHaveBeenCalledTimes(1)
        expect(writeText).toHaveBeenCalledWith("GVPAD1311")
      } finally {
        act(() => root.unmount())
        container.remove()
        clearToasts()
        if (originalClipboard) {
          Object.defineProperty(navigator, "clipboard", originalClipboard)
        } else {
          Reflect.deleteProperty(navigator, "clipboard")
        }
      }

      // Blank reference_code omits RefCode, CopyButton, and detail link cleanly
      setup({ pledges: [pledgeRow({ reference_code: "   " })] })
      const blankRes = await renderPage()
      const blankTitle = Array.from(blankRes.doc.querySelectorAll("p")).find(
        (p) => p.textContent === `Bạn đã cam kết ${formatVnd(350_000)}`
      )!
      const blankCallout = blankTitle.closest("div.rounded-md")!
      expect(blankCallout.querySelector('span[translate="no"]')).toBeNull()
      expect(blankCallout.querySelector('a[href^="/quan-ly/ung-ho/"]')).toBeNull()
      expect(
        Array.from(blankCallout.querySelectorAll("button")).some((btn) => btn.textContent?.includes("Sao chép"))
      ).toBe(false)
      expect(blankCallout.textContent).toContain("Hủy cam kết")
    })
  })

  describe("realtime (<60s) reconciliation badge (DOS/Give#895)", () => {
    const ACC_ID = "99999999-9999-4999-8999-999999999999"

    function enableActiveTingeeLink() {
      vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
      state.serviceHandler = (call) => {
        if (call.target === "account_bindings") {
          return { data: [{ campaign_id: CAMPAIGN, receiving_account_id: ACC_ID }] }
        }
        if (call.target === "tingee_links") {
          return { data: [{ receiving_account_id: ACC_ID, bank_bin: "970416" }] }
        }
        return undefined
      }
    }

    it("surfaces RealtimeReconcileBadge with honest 0 ₫ + post-100% <60s context on unauthenticated PublicPledgePreview", async () => {
      getSessionMock.mockResolvedValue(null)
      enableActiveTingeeLink()

      const { html, doc } = await renderPage()

      const block = doc.querySelector("[data-pledge-realtime-reconcile]")
      expect(block).not.toBeNull()
      expect(block?.querySelector("[data-realtime-reconcile-badge]")?.textContent).toBe("Đối soát tự động <60 giây")
      expect(block?.textContent).toContain("Xác nhận VietQR tự động dưới 60 giây sau khi đạt 100% mục tiêu.")

      const tooltip = doc.querySelector("#pledge-preview-realtime-reconcile-info")
      expect(tooltip?.getAttribute("role")).toBe("tooltip")
      expect(tooltip?.textContent).toContain("0 ₫ thu trước")
      expect(tooltip?.textContent).toContain("dưới 60 giây")

      // Unique IDs, semantic tokens only, zero jargon, and zero leaked account IDs
      const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(html).not.toContain(ACC_ID)
      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|amber|red)-/
      )
      expect(doc.body.textContent).not.toMatch(/all-or-nothing|zero-custody|append-only|\bTingee\b/i)
      expect(state.serviceCalls.map((c) => c.target)).toEqual(["account_bindings", "tingee_links"])
    })

    it("surfaces RealtimeReconcileBadge with honest 0 ₫ + post-100% <60s context on authenticated PledgePage", async () => {
      enableActiveTingeeLink()

      const { html, doc } = await renderPage()

      const block = doc.querySelector("[data-pledge-realtime-reconcile]")
      expect(block).not.toBeNull()
      expect(block?.querySelector("[data-realtime-reconcile-badge]")?.textContent).toBe("Đối soát tự động <60 giây")
      expect(block?.textContent).toContain("0 ₫ thu trước")
      expect(block?.textContent).toContain("dưới 60 giây sau khi đạt 100% mục tiêu")

      const tooltip = doc.querySelector("#pledge-auth-realtime-reconcile-info")
      expect(tooltip?.getAttribute("role")).toBe("tooltip")
      expect(tooltip?.textContent).toContain("0 ₫ thu trước")

      const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(html).not.toContain(ACC_ID)
      expect(state.serviceCalls.map((c) => c.target)).toEqual(["account_bindings", "tingee_links"])
    })

    it("omits the badge cleanly in Safe Mode without touching dbService (both signed-in and signed-out)", async () => {
      vi.stubEnv("TINGEE_CLIENT_ID", "")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "")

      const authRes = await renderPage()
      expect(authRes.doc.querySelector("[data-pledge-realtime-reconcile]")).toBeNull()
      expect(authRes.html).not.toContain("Đối soát tự động")
      expect(dbServiceMock).not.toHaveBeenCalled()

      getSessionMock.mockResolvedValue(null)
      const guestRes = await renderPage()
      expect(guestRes.doc.querySelector("[data-pledge-realtime-reconcile]")).toBeNull()
      expect(guestRes.html).not.toContain("Đối soát tự động")
      expect(dbServiceMock).not.toHaveBeenCalled()
    })

    it("omits the badge cleanly when Tingee link is inactive or fails closed on pre-migration 42P01 error", async () => {
      vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")

      // 1. Bound account has no active Tingee link
      state.serviceHandler = (call) => {
        if (call.target === "account_bindings") {
          return { data: [{ campaign_id: CAMPAIGN, receiving_account_id: ACC_ID }] }
        }
        if (call.target === "tingee_links") return { data: [] }
        return undefined
      }
      const inactiveRes = await renderPage()
      expect(inactiveRes.doc.querySelector("[data-pledge-realtime-reconcile]")).toBeNull()

      // 2. Pre-migration 42P01 error -> fails closed without crashing /dong-hanh
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
      state.serviceHandler = (call) => {
        if (call.target === "account_bindings") {
          return { data: [{ campaign_id: CAMPAIGN, receiving_account_id: ACC_ID }] }
        }
        if (call.target === "tingee_links") {
          return { error: { code: "42P01", message: "missing table" } }
        }
        return undefined
      }
      try {
        getSessionMock.mockResolvedValue(null)
        const fallbackRes = await renderPage()
        expect(fallbackRes.doc.querySelector("[data-public-pledge-preview]")).not.toBeNull()
        expect(fallbackRes.doc.querySelector("[data-pledge-realtime-reconcile]")).toBeNull()
        expect(warnSpy).toHaveBeenCalled()
      } finally {
        warnSpy.mockRestore()
      }
    })
  })
})
