/**
 * Covers the `/` home page RSC and its static metadata (DESIGN.md 8, DOS/Give#233):
 * canonical and OpenGraph metadata, empty-site rendering (keeping "Hai cách gây quỹ"
 * discovery links visible per the 2026-11-16 owner decision), live campaign hero
 * receipt and up-to-three "Đang được quan tâm" cards, and `login_error` alert banners.
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { discoveryHref, type CampaignType } from "@/lib/campaigns"
import { ALL_LINKABLE_TINGEE_BANK_BINS } from "@/lib/tingee-public-copy"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

vi.mock("server-only", () => ({}))

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.handler(call), state.calls),
}))

const { default: HomePage, generateMetadata } = await import("./page")

interface FixtureRow {
  n: number
  type?: CampaignType
  status?: string
  goal?: number
  raised?: number
  supporters?: number
  backers?: number
  lastStatementAt?: string
  coverPath?: string | null
  endsAt?: string | null
}

function campaignRow(
  n: number,
  type: CampaignType = "give",
  goal_amount = 100_000_000,
  status = "live",
  coverPath: string | null = null,
  ends_at: string | null = "2999-01-01T00:00:00.000Z"
) {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    slug: `chien-dich-${n}`,
    type,
    title: `Chiến dịch số ${n}`,
    goal_amount,
    starts_at: "2026-01-01T00:00:00.000Z",
    ends_at,
    status,
    prelaunch_public: false,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    cover: coverPath ? { storage_path: coverPath, alt: `Ảnh bìa chiến dịch ${n}` } : null,
  }
}

function totalsRow(
  id: string,
  { type = "give", goal = 100_000_000, raised = 0, supporters = 5, backers = 3 }: Omit<FixtureRow, "n"> = {}
) {
  return {
    id,
    type,
    asset: "VND",
    goal_amount: goal,
    pledged_amount: type === "back" ? raised : 0,
    paid_amount: type === "give" ? raised : 0,
    disbursable_amount: type === "give" ? raised : 0,
    disbursed_amount: 0,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: supporters,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: backers,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
  }
}

function setupHome(
  fixtures: FixtureRow[] = [],
  { almostFunded = [], recentlyAudited = [] }: { almostFunded?: FixtureRow[]; recentlyAudited?: FixtureRow[] } = {}
) {
  const bySort = {
    newest: fixtures,
    almost_funded: almostFunded,
    recently_audited: recentlyAudited,
  }
  const allFixtures = new Map<number, FixtureRow>()
  for (const f of [...fixtures, ...almostFunded, ...recentlyAudited]) {
    if (!allFixtures.has(f.n)) allFixtures.set(f.n, f)
  }
  const rowsById = new Map(
    [...allFixtures.values()].map((f) => {
      const row = campaignRow(
        f.n,
        f.type ?? "give",
        f.goal ?? 100_000_000,
        f.status ?? "live",
        f.coverPath ?? null,
        f.endsAt
      )
      return [row.id, { row, fixture: f }] as const
    })
  )

  state.handler = (call) => {
    if (call.target === "categories") {
      throw new Error("HomePage must not query categories sequentially before discovery RPCs")
    }
    if (call.target === "rpc:discover_campaigns") {
      const args = (op(call, "args")?.[0] ?? {}) as { p_sort?: keyof typeof bySort; p_limit?: number }
      const selected = bySort[args.p_sort ?? "newest"] ?? []
      return {
        data: selected.slice(0, args.p_limit).map((f) => ({
          campaign_id: `00000000-0000-4000-8000-${String(f.n).padStart(12, "0")}`,
          total_count: selected.length,
        })),
      }
    }
    if (call.target === "campaigns") {
      const ids = (op(call, "in")?.[1] as string[]) ?? []
      return { data: ids.map((id) => rowsById.get(id)?.row).filter(Boolean) }
    }
    if (call.target === "rpc:public_campaign_organizers") {
      const ids = ((op(call, "args")?.[0] as { p_campaign_ids?: string[] })?.p_campaign_ids ?? []) as string[]
      return {
        data: ids.map((id) => ({
          campaign_id: id,
          display_name: "Quỹ Mùa Xuân",
          kind: "organization",
          verification_status: "verified",
        })),
      }
    }
    if (call.target === "rpc:public_campaign_statement_freshness") {
      const ids = ((op(call, "args")?.[0] as { p_campaign_ids?: string[] })?.p_campaign_ids ?? []) as string[]
      return {
        data: ids
          .map((id) => {
            const ts = rowsById.get(id)?.fixture.lastStatementAt
            return ts ? { campaign_id: id, last_statement_at: ts } : null
          })
          .filter(Boolean),
      }
    }
    if (call.target === "public_campaigns") {
      const ids = (op(call, "in")?.[1] as string[]) ?? []
      return {
        data: ids
          .map((id) => {
            const entry = rowsById.get(id)
            return entry ? totalsRow(id, entry.fixture) : null
          })
          .filter(Boolean),
      }
    }
    return undefined
  }
}

const parser = new new Window().DOMParser()

async function renderHome(params: { login_error?: string } = {}) {
  const element = await HomePage({ searchParams: Promise.resolve(params) })
  const html = renderToStaticMarkup(element).replace(/\u00a0/g, " ")
  const doc = parser.parseFromString(html, "text/html")
  return { html, doc }
}

beforeEach(() => {
  state.calls.length = 0
  setupHome([])
  vi.stubEnv("TINGEE_CLIENT_ID", "")
  vi.stubEnv("TINGEE_SECRET_TOKEN", "")
  vi.stubEnv("TINGEE_ENABLED_BANKS", "")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("HomePage (/, DOS/Give#233)", () => {
  it("generates runtime-accurate canonical and OpenGraph metadata for Safe Mode, ACB-only, partial, and 15-bank configs (DOS/Give#886)", () => {
    // Safe Mode (default when Tingee env vars are unset)
    expect(generateMetadata()).toEqual({
      alternates: { canonical: "/" },
      openGraph: {
        type: "website",
        siteName: "Give",
        locale: "vi_VN",
        title: "Give – Gây quỹ minh bạch",
        description:
          "Gây quỹ từ thiện và dự án sáng tạo 0% phí nền tảng, đối soát sao kê công khai cho toàn bộ 47 ngân hàng NAPAS. Một sản phẩm của DOS.",
        url: "/",
      },
    })

    // Prod default (ACB only, 1 bank)
    vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
    vi.stubEnv("TINGEE_ENABLED_BANKS", "")
    const acbMeta = generateMetadata()
    expect(acbMeta.openGraph?.description).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acbMeta.openGraph?.description).not.toContain("15 ngân hàng")

    // Partial rollout (2 banks)
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416,970423")
    expect(generateMetadata().openGraph?.description).toContain("dưới 60 giây cho 2 ngân hàng")

    // Full 15-bank rollout
    vi.stubEnv("TINGEE_ENABLED_BANKS", ALL_LINKABLE_TINGEE_BANK_BINS.join(","))
    expect(generateMetadata().openGraph?.description).toBe(
      "Gây quỹ từ thiện và dự án sáng tạo 0% phí nền tảng, đối soát tự động dưới 60 giây cho 15 ngân hàng và sao kê 47 ngân hàng NAPAS. Một sản phẩm của DOS."
    )
  })

  describe("empty-site state (0 live campaigns, DOS/Give#536)", () => {
    it("renders /tao-chien-dich primary CTA + /trai-nghiem quiet link, SampleFeaturedReceipt in Hero, 6-project SampleShowcaseStrip below, and keeps 'Hai cách gây quỹ' links pointing to /chien-dich", async () => {
      const { html, doc } = await renderHome()

      expect(state.calls.some((c) => c.target === "categories")).toBe(false)
      expect(state.calls.slice(0, 3).map((c) => c.target)).toEqual([
        "rpc:discover_campaigns",
        "rpc:discover_campaigns",
        "rpc:discover_campaigns",
      ])
      const discoverCall = state.calls.find((c) => c.target === "rpc:discover_campaigns")
      expect(op(discoverCall, "args")?.[0]).toEqual({
        p_type: null,
        p_category_id: null,
        p_search: null,
        p_status: "live",
        p_sort: "newest",
        p_limit: 10,
      })

      // First section is the hero: strictly 1 primary CTA (/tao-chien-dich), quiet link (/trai-nghiem), and SampleFeaturedReceipt.
      const hero = doc.querySelector("section")!
      expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
      expect(hero.querySelector('.btn-primary[href="/tao-chien-dich"]')?.textContent.trim()).toBe(
        "Tạo chiến dịch của bạn"
      )
      const demoHeroLink = hero.querySelector('a[href="/trai-nghiem"]')
      expect(demoHeroLink?.textContent.trim()).toBe("Xem trải nghiệm mẫu")
      expect(demoHeroLink?.className).toContain("min-h-11")
      expect(demoHeroLink?.className).not.toContain("btn-primary")
      expect(html).not.toContain("Khám phá chiến dịch")

      // Hero right column renders SampleFeaturedReceipt for nuoc-sach-ban-may (never an empty void).
      expect(hero.className).toContain("bg-linear-to-b")
      expect(hero.className).toContain("from-primary-soft/40")
      const sampleReceipt = hero.querySelector("[data-sample-featured-receipt]")
      expect(sampleReceipt).toBeTruthy()
      expect(sampleReceipt!.textContent).toContain("Nước sạch Vùng cao Bản Mây (Dự án mẫu)")
      expect(sampleReceipt!.textContent).toContain("Tài khoản riêng xác minh")
      expect(sampleReceipt!.textContent).toContain("Sao kê công khai · Đối ứng CSR 1:1")
      expect(sampleReceipt!.textContent).not.toContain("Dữ liệu mẫu minh họa")
      expect(sampleReceipt!.textContent).not.toContain("Không nhận chuyển khoản thật")
      expect(sampleReceipt!.querySelector('a[href="/trai-nghiem?du-an=nuoc-sach-ban-may"]')).toBeTruthy()
      const sampleHeroImg = sampleReceipt!.querySelector("[data-sample-featured-media] img")
      expect(sampleHeroImg).toBeTruthy()
      expect(sampleHeroImg?.getAttribute("fetchpriority")).toBe("high")
      expect(decodeURIComponent(sampleHeroImg?.getAttribute("src") ?? "")).toContain(
        "/images/demo/nuoc-sach-ban-may.jpg"
      )

      // SampleShowcaseStrip replaces cold EmptyState and displays all 6 sample projects with filter tabs.
      expect(doc.querySelector("#quan-tam-heading")).toBeNull()
      expect(html).not.toContain("Chưa có chiến dịch nào đang gây quỹ")
      expect(html).not.toContain("Mẫu minh họa")
      expect(html).not.toContain("Dữ liệu mẫu minh họa")
      const sampleStrip = doc.querySelector("[data-sample-showcase-strip]")
      expect(sampleStrip).toBeTruthy()
      expect(sampleStrip!.querySelector("#du-an-mau-heading")?.textContent.trim()).toBe(
        "Khám phá các chiến dịch trên Give"
      )
      expect(sampleStrip!.querySelector("[data-sample-showcase-notice]")).toBeNull()
      const filterTabs = Array.from(sampleStrip!.querySelectorAll('[role="tab"]')).map((t) => t.textContent.trim())
      expect(filterTabs).toEqual(["Tất cả (6)", "Từ thiện (4)", "Dự án sáng tạo (2)"])
      const sampleCards = Array.from(sampleStrip!.querySelectorAll("[data-sample-card]"))
      expect(sampleCards).toHaveLength(6)
      expect(sampleCards.map((c) => c.querySelector("h3 a")?.getAttribute("href"))).toEqual([
        "/trai-nghiem?du-an=nuoc-sach-ban-may",
        "/trai-nghiem?du-an=bua-com-vung-cao",
        "/trai-nghiem?du-an=nhip-cau-dan-sinh",
        "/trai-nghiem?du-an=anh-sang-hoc-duong",
        "/trai-nghiem?du-an=ky-su-dai-viet",
        "/trai-nghiem?du-an=lang-gom-cham",
      ])
      for (const card of sampleCards) {
        const slug = card.getAttribute("data-sample-card")!
        expect(card.querySelector("h3 a")?.textContent.trim().endsWith("(Dự án mẫu)")).toBe(true)
        const img = card.querySelector(`[data-sample-cover="${slug}"] img`)
        expect(img).toBeTruthy()
        expect(decodeURIComponent(img!.getAttribute("src") ?? "")).toContain(`/images/demo/${slug}.jpg`)
      }

      // Strict semantic tokens & financial safety on 0-DB homepage
      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
      )
      expect(html).not.toMatch(/000201/)
      expect(html).not.toMatch(/\b9704\d{2}\b/)

      // Per docs/product-owner-config.md (2026-11-16 decision), "Hai cách gây quỹ" keeps its /chien-dich links.
      const ways = doc.querySelector("#hai-hinh-thuc")
      expect(ways).toBeTruthy()
      const wayLinks = Array.from(ways!.querySelectorAll("a")).map((a) => ({
        label: a.textContent.trim(),
        href: a.getAttribute("href"),
      }))
      expect(wayLinks).toEqual([
        { label: "Xem chiến dịch từ thiện", href: discoveryHref({ type: "give" }) },
        { label: "Xem dự án sáng tạo", href: discoveryHref({ type: "back" }) },
      ])
      expect(wayLinks.every((l) => l.href?.startsWith("/chien-dich"))).toBe(true)

      // Visual Money-Flow diagram (with /minh-bach charter link) and bottom organizer band render cleanly.
      // Default env has Tingee unconfigured (Safe Mode): 47 NAPAS statement-only, zero <60s claim, zero Tingee bank InfoTip.
      const trustStrip = doc.querySelector("#minh-bach")
      expect(trustStrip).toBeTruthy()
      expect(trustStrip!.querySelector("#minh-bach-heading")?.textContent.trim()).toBe(
        "Tiền đi thẳng vào tài khoản chiến dịch"
      )
      expect(hero.textContent).toContain("47 ngân hàng NAPAS")
      expect(hero.textContent).not.toContain("dưới 60 giây")
      expect(hero.textContent).not.toContain("15 ngân hàng")
      expect(trustStrip!.textContent).toContain("47 ngân hàng NAPAS")
      expect(trustStrip!.textContent).not.toContain("dưới 60 giây")
      expect(trustStrip!.textContent).not.toContain("15 ngân hàng")
      expect(trustStrip!.querySelector("#home-realtime-banks-info")).toBeNull()
      expect(html).not.toMatch(/webhook|HMAC-SHA512|sub-merchant|Master Merchant|zero-custody|BigInt/i)
      expect(trustStrip!.querySelector("[data-money-flow-diagram]")).toBeTruthy()
      expect(trustStrip!.querySelectorAll("[data-money-flow-step]")).toHaveLength(3)
      expect(trustStrip!.textContent).toContain("0% qua ví trung gian")
      const transparencyLink = trustStrip!.querySelector('a[href="/minh-bach"]')
      expect(transparencyLink?.textContent?.trim()).toBe("Tìm hiểu cách Give đối soát →")
      const organizerBand = doc.querySelector('section[aria-labelledby="to-chuc-heading"]')!
      expect(organizerBand.querySelector("#to-chuc-heading")?.textContent.trim()).toBe("Bạn có một việc cần gây quỹ?")
      expect(organizerBand.querySelectorAll(".btn-primary")).toHaveLength(1)
      expect(organizerBand.querySelector('a[href="/don-vi-to-chuc"]')?.textContent?.trim()).toBe(
        "Dành cho tổ chức gây quỹ →"
      )
      expect(organizerBand.querySelector('a[href="/doanh-nghiep"]')?.textContent?.trim()).toBe(
        "Tài trợ đối ứng CSR 1:1 →"
      )
    })

    it("gates homepage realtime copy and #home-realtime-banks-info strictly on TINGEE_ENABLED_BANKS (ACB-only, partial, and full 15 banks, DOS/Give#886)", async () => {
      // 1-bank Prod default (ACB only)
      vi.stubEnv("TINGEE_CLIENT_ID", "client_prod")
      vi.stubEnv("TINGEE_SECRET_TOKEN", "secret_prod")
      vi.stubEnv("TINGEE_ENABLED_BANKS", "")
      const acb = await renderHome()
      expect(acb.html).toContain("dưới 60 giây cho ngân hàng ACB")
      expect(acb.html).not.toContain("15 ngân hàng")
      const acbInfo = acb.doc.querySelector("#home-realtime-banks-info")
      expect(acbInfo?.getAttribute("data-slot")).toBe("infotip-popover")
      expect(acbInfo?.textContent).toContain("ACB (liên kết tài khoản thực)")
      expect(acbInfo?.textContent).not.toMatch(/tài khoản định danh|\bVA\b|TPBank|VPBank|ShinhanBank/)

      // Partial rollout (3 banks: ACB, TPBank, VPBank)
      vi.stubEnv("TINGEE_ENABLED_BANKS", "970416,970423,970432")
      const partial = await renderHome()
      expect(partial.html).toContain("dưới 60 giây cho 3 ngân hàng")
      expect(partial.html).not.toContain("15 ngân hàng")
      const partialInfo = partial.doc.querySelector("#home-realtime-banks-info")
      expect(partialInfo?.textContent).toContain("2 ngân hàng liên kết tài khoản thực (ACB, TPBank)")
      expect(partialInfo?.textContent).toContain("VPBank (cá nhân)")
      expect(partialInfo?.textContent).not.toContain("ShinhanBank")

      // Full 15-bank rollout
      vi.stubEnv("TINGEE_ENABLED_BANKS", ALL_LINKABLE_TINGEE_BANK_BINS.join(","))
      const full = await renderHome()
      expect(full.html).toContain("dưới 60 giây cho 15 ngân hàng")
      const fullInfo = full.doc.querySelector("#home-realtime-banks-info")
      expect(fullInfo?.getAttribute("data-slot")).toBe("infotip-popover")
      for (const bank of [
        "ACB",
        "TPBank",
        "PGBank",
        "Co-opBank",
        "MBBank",
        "BIDV",
        "Vietcombank (cá nhân)",
        "OCB",
        "VPBank (cá nhân)",
        "Sacombank",
        "Agribank",
        "VIB",
        "MSB",
        "HDBank",
        "ShinhanBank",
        "Techcombank",
        "VietinBank",
      ]) {
        expect(fullInfo?.textContent).toContain(bank)
      }
      expect(full.html).not.toMatch(/webhook|HMAC-SHA512|sub-merchant|Master Merchant|zero-custody|BigInt/i)
    })
  })

  describe("live campaigns state", () => {
    it("renders FeaturedReceipt for featured, up to 3 CampaignCard items in 'Đang được quan tâm', and hero CTA to /chien-dich", async () => {
      // Campaign 2 (give, 80M) is featured; remaining 4 supply 3 cards (closest-to-goal trending first, then newest).
      setupHome([
        { n: 1, type: "give", goal: 100_000_000, raised: 30_000_000, supporters: 11 },
        { n: 2, type: "give", goal: 100_000_000, raised: 80_000_000, supporters: 40 },
        { n: 3, type: "back", goal: 100_000_000, raised: 90_000_000, backers: 25 },
        { n: 4, type: "give", goal: 100_000_000, raised: 0, supporters: 0 },
        { n: 5, type: "back", goal: 100_000_000, raised: 0, backers: 0 },
      ])

      const { html, doc } = await renderHome()

      // Hero primary CTA points to /chien-dich, secondary link to /tao-chien-dich, and FeaturedReceipt shows campaign 2.
      const hero = doc.querySelector("section")!
      const heroLinks = Array.from(hero.querySelectorAll("a")).map((a) => ({
        label: a.textContent.trim(),
        href: a.getAttribute("href"),
      }))
      expect(heroLinks).toEqual([
        { label: "Khám phá chiến dịch", href: "/chien-dich" },
        { label: "Tạo chiến dịch của bạn", href: "/tao-chien-dich" },
        { label: "Chiến dịch số 2", href: "/chien-dich/chien-dich-2" },
        { label: "Xem chiến dịch & sao kê", href: "/chien-dich/chien-dich-2" },
        { label: "Xem sao kê", href: "/chien-dich/chien-dich-2/sao-ke" },
      ])
      // Strictly one primary button in the Home Hero region (DESIGN.md 6).
      expect(hero.querySelectorAll(".btn-primary")).toHaveLength(1)
      expect(html).not.toContain("Chưa có chiến dịch nào đang gây quỹ")

      // "Đang được quan tâm" shows "Xem tất cả" -> /chien-dich and caps cards at 3: #3 (90%), #1 (30%), #4 (newest).
      const interesting = doc.querySelector('section[aria-labelledby="quan-tam-heading"]')
      expect(interesting).toBeTruthy()
      const seeAll = Array.from(interesting!.querySelectorAll("a")).find((a) => a.textContent.trim() === "Xem tất cả")
      expect(seeAll?.getAttribute("href")).toBe("/chien-dich")

      const cards = Array.from(interesting!.querySelectorAll("article"))
      expect(cards).toHaveLength(3)
      // DOS/Give#601: CampaignCard <article> sits directly inside the parent grid for CSS subgrid alignment.
      for (const card of cards) {
        expect(card.parentElement?.className.split(/\s+/)).toContain("grid")
        expect(card.className.split(/\s+/)).toContain("grid-rows-subgrid")
      }
      expect(cards[2].className.split(/\s+/)).toContain("sm:max-lg:hidden")
      expect(cards.map((c) => c.querySelector("h3 a")?.getAttribute("href"))).toEqual([
        "/chien-dich/chien-dich-3",
        "/chien-dich/chien-dich-1",
        "/chien-dich/chien-dich-4",
      ])
      expect(cards[0].textContent).toContain("25 người đồng hành")
      expect(cards[1].textContent).toContain("11 người ủng hộ")
      expect(interesting!.innerHTML).not.toContain("/chien-dich/chien-dich-5")
    })

    it("omits both the empty state and 'Đang được quan tâm' when the sole live campaign is featured in the hero", async () => {
      setupHome([{ n: 1, type: "give", goal: 50_000_000, raised: 20_000_000, supporters: 4 }])

      const { html, doc } = await renderHome()

      expect(doc.querySelector('a[href="/chien-dich"]')?.textContent.trim()).toBe("Khám phá chiến dịch")
      expect(doc.querySelector('a[href="/chien-dich/chien-dich-1/sao-ke"]')).toBeTruthy()
      expect(doc.querySelector("#quan-tam-heading")).toBeNull()
      expect(doc.querySelector("#sap-dat-muc-tieu-heading")).toBeNull()
      expect(doc.querySelector("#minh-bach-sao-ke-heading")).toBeNull()
      expect(state.calls.some((c) => c.target === "rpc:public_campaign_statement_freshness")).toBe(false)
      expect(html).not.toContain("Chưa có chiến dịch nào đang gây quỹ")
    })

    it("renders dynamic 'Sắp đạt mục tiêu' and 'Minh bạch sao kê gần đây' highlight strips with verified dates, distinct aria-labels, deduplicated totals, and zero prelaunch leakage (DOS/Give#318)", async () => {
      setupHome(
        [
          { n: 1, type: "give", goal: 100_000_000, raised: 80_000_000, supporters: 20 },
          { n: 2, type: "give", goal: 100_000_000, raised: 25_000_000, supporters: 6 },
        ],
        {
          almostFunded: [
            // Campaign 1 overlaps with newest; campaign 99 is an approved prelaunch row that must be excluded.
            { n: 1, type: "give", goal: 100_000_000, raised: 80_000_000, supporters: 20 },
            { n: 11, type: "back", goal: 100_000_000, raised: 74_000_000, backers: 18 },
            { n: 99, type: "give", status: "approved", goal: 100_000_000, raised: 0 },
          ],
          recentlyAudited: [
            {
              n: 20,
              type: "give",
              status: "closed",
              goal: 50_000_000,
              raised: 50_000_000,
              supporters: 42,
              lastStatementAt: "2026-11-22T09:00:00Z",
            },
            {
              n: 21,
              type: "give",
              status: "live",
              goal: 80_000_000,
              raised: 40_000_000,
              supporters: 15,
              lastStatementAt: "2026-11-20T15:00:00Z",
            },
            {
              n: 99,
              type: "give",
              status: "approved",
              goal: 100_000_000,
              raised: 0,
              lastStatementAt: "2026-11-22T10:00:00Z",
            },
          ],
        }
      )

      const { doc } = await renderHome()

      // Verify the three discover_campaigns calls include almost_funded and recently_audited (status: all).
      const discoverArgs = state.calls
        .filter((c) => c.target === "rpc:discover_campaigns")
        .map((c) => op(c, "args")?.[0])
      expect(discoverArgs).toEqual([
        { p_status: "live", p_type: null, p_category_id: null, p_search: null, p_sort: "newest", p_limit: 10 },
        { p_status: "live", p_type: null, p_category_id: null, p_search: null, p_sort: "almost_funded", p_limit: 3 },
        { p_status: "all", p_type: null, p_category_id: null, p_search: null, p_sort: "recently_audited", p_limit: 3 },
      ])

      // public_campaigns totals IDs are deduplicated (campaign 1 asked once) and exclude prelaunch #99.
      const totalsCall = state.calls.find((c) => c.target === "public_campaigns")
      const totalsIds = op(totalsCall, "in")?.[1] as string[]
      expect(new Set(totalsIds).size).toBe(totalsIds.length)
      expect(totalsIds).not.toContain("00000000-0000-4000-8000-000000000099")

      // public_campaign_statement_freshness excludes prelaunch #99.
      const freshnessCall = state.calls.find((c) => c.target === "rpc:public_campaign_statement_freshness")
      expect(op(freshnessCall, "args")?.[0]).toEqual({
        p_campaign_ids: ["00000000-0000-4000-8000-000000000020", "00000000-0000-4000-8000-000000000021"],
      })

      // "Sắp đạt mục tiêu" strip
      const almostSection = doc.querySelector('section[aria-labelledby="sap-dat-muc-tieu-heading"]')
      expect(almostSection).toBeTruthy()
      expect(almostSection!.querySelector("#sap-dat-muc-tieu-heading")?.textContent.trim()).toBe("Sắp đạt mục tiêu")
      const almostLink = Array.from(almostSection!.querySelectorAll("a")).find(
        (a) => a.textContent.trim() === "Xem tất cả"
      )
      expect(almostLink?.getAttribute("href")).toBe("/chien-dich?sort=almost_funded")
      expect(almostLink?.getAttribute("aria-label")).toBe("Xem tất cả Sắp đạt mục tiêu")
      const almostCards = Array.from(almostSection!.querySelectorAll("article"))
      expect(almostCards).toHaveLength(2)
      expect(almostCards.map((c) => c.querySelector("h3 a")?.getAttribute("href"))).toEqual([
        "/chien-dich/chien-dich-1",
        "/chien-dich/chien-dich-11",
      ])
      expect(almostSection!.textContent).not.toContain("Sao kê mới nhất:")

      // "Minh bạch sao kê gần đây" strip
      const auditedSection = doc.querySelector('section[aria-labelledby="minh-bach-sao-ke-heading"]')
      expect(auditedSection).toBeTruthy()
      expect(auditedSection!.querySelector("#minh-bach-sao-ke-heading")?.textContent.trim()).toBe(
        "Minh bạch sao kê gần đây"
      )
      const auditedLink = Array.from(auditedSection!.querySelectorAll("a")).find(
        (a) => a.textContent.trim() === "Xem tất cả"
      )
      expect(auditedLink?.getAttribute("href")).toBe("/chien-dich?status=all&sort=recently_audited")
      expect(auditedLink?.getAttribute("aria-label")).toBe("Xem tất cả Minh bạch sao kê gần đây")
      const auditedCards = Array.from(auditedSection!.querySelectorAll("article"))
      expect(auditedCards).toHaveLength(2)
      expect(auditedCards[0].textContent).toContain("Sao kê mới nhất: 22/11/2026")
      expect(auditedCards[1].textContent).toContain("Sao kê mới nhất: 20/11/2026")
      expect(auditedSection!.textContent).not.toContain("Sắp ra mắt")
    })

    it("keeps FeaturedReceipt as the sole fetchpriority=high LCP image while lazy-loading 'Đang được quan tâm' and preserving unique cover ViewTransitions (DOS/Give#505 & #778)", async () => {
      setupHome(
        [
          { n: 1, type: "give", goal: 100_000_000, raised: 80_000_000, coverPath: "campaigns/c1/cover.webp" },
          { n: 2, type: "give", goal: 100_000_000, raised: 60_000_000, coverPath: "campaigns/c2/cover.webp" },
          { n: 3, type: "back", goal: 100_000_000, raised: 50_000_000, coverPath: "campaigns/c3/cover.webp" },
          { n: 4, type: "give", goal: 100_000_000, raised: 20_000_000, coverPath: "campaigns/c4/cover.webp" },
        ],
        {
          almostFunded: [
            { n: 2, type: "give", goal: 100_000_000, raised: 60_000_000, coverPath: "campaigns/c2/cover.webp" },
          ],
          recentlyAudited: [
            {
              n: 20,
              type: "give",
              status: "closed",
              goal: 50_000_000,
              raised: 50_000_000,
              lastStatementAt: "2026-11-22T09:00:00Z",
              coverPath: "campaigns/c20/cover.webp",
            },
          ],
        }
      )

      const { doc } = await renderHome()

      const heroImg = doc.querySelector("[data-featured-media] img")
      expect(heroImg).toBeTruthy()
      expect(heroImg?.getAttribute("fetchpriority")).toBe("high")
      expect(heroImg?.getAttribute("loading")).not.toBe("lazy")

      const interestingImgs = Array.from(doc.querySelectorAll('section[aria-labelledby="quan-tam-heading"] img'))
      expect(interestingImgs).toHaveLength(3)
      for (const img of interestingImgs) {
        expect(img.getAttribute("loading")).toBe("lazy")
        expect(img.getAttribute("fetchpriority")).toBeNull()
      }

      const belowFoldImgs = Array.from(
        doc.querySelectorAll(
          'section[aria-labelledby="sap-dat-muc-tieu-heading"] img, section[aria-labelledby="minh-bach-sao-ke-heading"] img'
        )
      )
      expect(belowFoldImgs).toHaveLength(2)
      for (const img of belowFoldImgs) {
        expect(img.getAttribute("loading")).toBe("lazy")
        expect(img.getAttribute("fetchpriority")).toBeNull()
      }

      // Primary strip keeps shared-element cover ViewTransition names with zero duplicates across secondary strips.
      const transitionEls = Array.from(doc.querySelectorAll("[data-view-transition]"))
      const transitionNames = transitionEls.map((el) => el.getAttribute("data-view-transition"))
      expect(transitionNames).toHaveLength(3)
      expect(new Set(transitionNames).size).toBe(transitionNames.length)
    })
  })

  describe("expired campaigns still marked live (DOS/Give#840)", () => {
    const EXPIRED = "2026-01-01T00:00:00.000Z"
    const cardHrefs = (doc: Awaited<ReturnType<typeof renderHome>>["doc"], headingId: string) =>
      Array.from(doc.querySelectorAll(`section[aria-labelledby="${headingId}"] article h3 a`)).map((a) =>
        a.getAttribute("href")
      )
    const limitsFor = (sort: string) =>
      state.calls
        .filter((c) => c.target === "rpc:discover_campaigns")
        .map((c) => op(c, "args")?.[0] as { p_sort: string; p_limit: number })
        .filter((args) => args.p_sort === sort)
        .map((args) => args.p_limit)

    it("keeps them out of the hero, 'Đang được quan tâm' and 'Sắp đạt mục tiêu'", async () => {
      const expired: FixtureRow = { n: 1, raised: 99_000_000, endsAt: EXPIRED }
      setupHome([expired, { n: 2, raised: 50_000_000 }, { n: 3, raised: 10_000_000, endsAt: null }], {
        almostFunded: [expired, { n: 2, raised: 50_000_000 }],
      })

      const { html, doc } = await renderHome()

      expect(doc.querySelector("section")!.innerHTML).toContain("/chien-dich/chien-dich-2/sao-ke")
      expect(cardHrefs(doc, "quan-tam-heading")).toEqual(["/chien-dich/chien-dich-3"])
      expect(cardHrefs(doc, "sap-dat-muc-tieu-heading")).toEqual(["/chien-dich/chien-dich-2"])
      expect(html).not.toContain("chien-dich-1")
      // Every row was already read, so a second read could not find more.
      expect(limitsFor("newest")).toEqual([10])
      expect(limitsFor("almost_funded")).toEqual([3])
    })

    it("reads a list once more when expired rows crowd out running campaigns", async () => {
      const expired = Array.from({ length: 10 }, (_, i): FixtureRow => ({ n: i + 1, endsAt: EXPIRED }))
      setupHome([...expired, { n: 11, raised: 5_000_000 }], {
        almostFunded: [...expired.slice(0, 2), { n: 11, raised: 5_000_000 }, { n: 12, raised: 4_000_000 }],
      })

      const { doc } = await renderHome()

      expect(limitsFor("newest")).toEqual([10, 20])
      expect(limitsFor("almost_funded")).toEqual([3, 5])
      expect(doc.querySelector("section")!.innerHTML).toContain("/chien-dich/chien-dich-11")
      expect(cardHrefs(doc, "sap-dat-muc-tieu-heading")).toEqual([
        "/chien-dich/chien-dich-11",
        "/chien-dich/chien-dich-12",
      ])
    })

    it("shows the no-campaign home page when every live row has expired", async () => {
      setupHome([{ n: 1, endsAt: EXPIRED }], { almostFunded: [{ n: 1, endsAt: EXPIRED }] })

      const { doc } = await renderHome()

      expect(doc.querySelector("[data-sample-featured-receipt]")).toBeTruthy()
      expect(doc.querySelector("#quan-tam-heading")).toBeNull()
      expect(doc.querySelector("#sap-dat-muc-tieu-heading")).toBeNull()
    })
  })

  describe("login_error alert banner", () => {
    it("omits role='alert' when login_error is absent", async () => {
      const { doc } = await renderHome()
      expect(doc.querySelector('[role="alert"]')).toBeNull()
    })

    it.each([
      ["denied", "Bạn đã hủy đăng nhập."],
      ["state", "Phiên đăng nhập đã hết hạn. Hãy thử lại."],
      ["tokens", "Không nhận được phiên đăng nhập từ DOS.Me. Hãy thử lại."],
      ["exchange", "Đăng nhập DOS.Me không thành công. Hãy thử lại."],
      ["unavailable", "Đăng nhập DOS.Me chưa được cấu hình trên môi trường này."],
    ] as const)("renders the %s alert message inside role='alert'", async (code, expectedMessage) => {
      const { doc } = await renderHome({ login_error: code })
      const alert = doc.querySelector('[role="alert"]')
      expect(alert).toBeTruthy()
      expect(alert!.textContent.trim()).toBe(expectedMessage)
    })

    it.each(["unknown_reason", "toString"])(
      "falls back to the exchange error message for unrecognized login_error %s",
      async (code) => {
        const { doc } = await renderHome({ login_error: code })
        const alert = doc.querySelector('[role="alert"]')
        expect(alert).toBeTruthy()
        expect(alert!.textContent.trim()).toBe("Đăng nhập DOS.Me không thành công. Hãy thử lại.")
      }
    )
  })

  describe("WebSite & Organization JSON-LD", () => {
    it("emits WebSite and Organization JSON-LD when siteOrigin() is configured", async () => {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn/ignored-path")

      const { doc } = await renderHome()
      const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
      expect(scripts).toHaveLength(2)
      expect(JSON.parse(scripts[0].textContent ?? "")).toStrictEqual({
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "Give",
        url: "https://give.vn",
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: "https://give.vn/chien-dich?q={search_term_string}",
          },
          "query-input": "required name=search_term_string",
        },
      })
      expect(JSON.parse(scripts[1].textContent ?? "")).toStrictEqual({
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "Give",
        url: "https://give.vn",
        logo: "https://give.vn/opengraph-image",
        contactPoint: {
          "@type": "ContactPoint",
          email: "hi@give.vn",
          contactType: "customer support",
          availableLanguage: "vi",
        },
      })
    })

    it("omits WebSite and Organization JSON-LD when siteOrigin() is unset or invalid", async () => {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
      const unsetDoc = (await renderHome()).doc
      expect(unsetDoc.querySelector('script[type="application/ld+json"]')).toBeNull()

      vi.stubEnv("NEXT_PUBLIC_SITE_URL", "not-a-url")
      const invalidDoc = (await renderHome()).doc
      expect(invalidDoc.querySelector('script[type="application/ld+json"]')).toBeNull()
    })
  })

  describe("Typography text-balance (DESIGN.md 2.3, DOS/Give#678)", () => {
    it("applies text-balance to the hero H1 and visible section H2 headings", async () => {
      setupHome([{ n: 1 }, { n: 2 }])
      const { doc } = await renderHome()

      const h1 = doc.querySelector("h1")
      expect(h1?.className.split(/\s+/)).toContain("text-balance")

      const visibleSectionH2Ids = ["quan-tam-heading", "hai-cach-heading", "minh-bach-heading", "to-chuc-heading"]
      for (const id of visibleSectionH2Ids) {
        const heading = doc.getElementById(id)
        expect(heading?.tagName).toBe("H2")
        expect(heading?.className.split(/\s+/)).toContain("text-balance")
      }
    })
  })

  describe("1:1 Sponsor Match badges on home strips (DOS/Give#901)", () => {
    it("surfaces non-interactive 'Đối ứng 1:1' badges on matched give cards, skips back campaigns with 0 RPC calls, and fails closed on RPC error", async () => {
      setupHome([
        { n: 1, type: "give", raised: 90_000_000 },
        { n: 2, type: "give", raised: 50_000_000 },
        { n: 3, type: "back", raised: 40_000_000 },
      ])
      const baseHandler = state.handler
      const matchedId = "00000000-0000-4000-8000-000000000002"
      const backId = "00000000-0000-4000-8000-000000000003"
      state.handler = (call) => {
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          const arg = (op(call, "args")?.[0] as { p_campaign_id?: string } | undefined)?.p_campaign_id
          if (arg === matchedId) {
            return {
              data: [
                {
                  id: "m-home-1",
                  campaign_id: matchedId,
                  sponsor_name: "Công ty Ánh Dương",
                  sponsor_tagline: null,
                  sponsor_website_url: null,
                  sponsor_logo_url: null,
                  ratio_num: 1,
                  ratio_den: 1,
                  match_cap_vnd: "50000000",
                  starts_at: "2026-11-01T00:00:00.000Z",
                  ends_at: null,
                  status: "active",
                  eligible_community_vnd: "10000000",
                  matched_commitment_vnd: "10000000",
                  remaining_cap_vnd: "40000000",
                  verified_amount_vnd: null,
                  eligible_at_fulfillment_vnd: null,
                  fulfilled_at: null,
                  settlement_booked_at: null,
                },
              ],
            }
          }
          return { data: [] }
        }
        return baseHandler(call)
      }

      const { doc } = await renderHome()
      const sponsorCalls = state.calls.filter((c) => c.target === "rpc:list_public_campaign_sponsor_matches")
      const queriedIds = sponsorCalls.map((c) => (op(c, "args")?.[0] as { p_campaign_id?: string })?.p_campaign_id)
      expect(queriedIds).toContain(matchedId)
      expect(queriedIds).not.toContain(backId)

      const badges = doc.querySelectorAll("[data-sponsor-match-badge]")
      expect(badges).toHaveLength(1)
      expect(badges[0].textContent).toBe("Đối ứng 1:1")

      // Fails closed cleanly on DB error without crashing `/`
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
      try {
        state.handler = (call) => {
          if (call.target === "rpc:list_public_campaign_sponsor_matches") {
            return { error: { code: "57014", message: "timeout" } }
          }
          return baseHandler(call)
        }
        const degraded = await renderHome()
        expect(degraded.doc.querySelectorAll("[data-sponsor-match-badge]")).toHaveLength(0)
        expect(degraded.html).toContain("Chiến dịch số 2")
      } finally {
        errorSpy.mockRestore()
      }
    })
  })
})
