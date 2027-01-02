// @vitest-environment happy-dom
/**
 * Page-level tests for `/chien-dich/[slug]/cap-nhat` (DOS/Give#457):
 * - Zero `dbService()` calls anywhere.
 * - Strict slug validation (`SLUG_PATTERN`, max length), 404 & generic noindex metadata without slug leak.
 * - Pre-launch (`approved`) monetary progress & link masking.
 * - Supporter-only locked teaser privacy (never leaks private body; JSON-LD never leaks supporter content).
 * - Expired JWT (`PGRST301` / `PGRST303`) graceful fallback to anonymous `dbAs()`.
 * - Fail-closed rethrow on DB/RPC errors for campaign, updates, and milestones.
 * - Honest VND progress (unavailable totals & non-VND currency hide progress bar cleanly without fabricating 0 ₫).
 * - Visibility filters (`all | public | supporters`), clean "Tất cả" reset, pagination & out-of-range guard.
 * - `BreadcrumbList` + `CollectionPage` JSON-LD via `safeJsonLd()` and `siteOrigin()`.
 * - Next.js 16 `error.tsx` (`{ error, retry }`) and `not-found.tsx`.
 */
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, Milestone, PublicCampaign, ViewerCampaignUpdate } from "@/lib/campaigns"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

import { CampaignUpdatesCardExportButton } from "./CampaignUpdatesCardExportButton"

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  authedHandler: null as Handler | null,
  anonCalls: [] as Call[],
  authedCalls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
  session: null as { user: { id: string; email?: string }; accessToken: string } | null,
  origin: "https://give.vn",
}))

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>()
  return { ...actual, cache: <T extends (...args: never[]) => unknown>(fn: T): T => fn }
})

vi.mock("next/navigation", () => ({
  notFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  }),
}))

vi.mock("@/lib/auth/origin", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/origin")>()
  return {
    ...actual,
    siteOrigin: (siteUrl?: string) => (siteUrl === undefined ? state.origin : actual.siteOrigin(siteUrl)),
  }
})

vi.mock("@/lib/auth/session", () => ({
  getSession: async () => state.session,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    if (token) {
      return fakeDb((call) => (state.authedHandler ?? state.anonHandler)(call), state.authedCalls)
    }
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called from /chien-dich/[slug]/cap-nhat")
  },
}))

const { default: CampaignUpdatesHubPage, generateMetadata } = await import("./page")
const { default: CampaignUpdatesErrorPage } = await import("./error")
const { default: CampaignUpdatesNotFound } = await import("./not-found")

function campaignFixture(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Dựng lớp học kiên cố cho trẻ em vùng cao.",
    story: "Câu chuyện chi tiết.",
    beneficiary_name: "Điểm trường Bản Mây",
    beneficiary_relation: "Trường học thụ hưởng",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-10-01T00:00:00.000Z",
    ends_at: "2027-01-31T00:00:00.000Z",
    payment_window_days: 7,
    status: "live",
    prelaunch_public: false,
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
    ...overrides,
  }
}

function defaultTotals(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 60_000_000,
    disbursable_amount: 60_000_000,
    disbursed_amount: 30_000_000,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 118,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function defaultMilestones(): Milestone[] {
  return [
    {
      id: "m-1",
      campaign_id: CAMPAIGN_ID,
      title: "San nền và đổ móng",
      description: "Hoàn thành nền móng bê tông.",
      target_amount: 30_000_000,
      unlock_note: "Đã ký hợp đồng thi công nền móng.",
      sort_order: 1,
    },
    {
      id: "m-2",
      campaign_id: CAMPAIGN_ID,
      title: "Lợp mái và bàn ghế",
      description: "Hoàn thiện mái tôn và nội thất.",
      target_amount: 100_000_000,
      unlock_note: "Bí mật chỉ hiện khi đạt mốc 2.",
      sort_order: 2,
    },
  ]
}

function defaultUpdates(): ViewerCampaignUpdate[] {
  return [
    {
      id: "upd-public-1",
      campaign_id: CAMPAIGN_ID,
      title: "Hoàn tất vận chuyển vật liệu lên điểm trường",
      body: "Đội thi công đã tập kết đủ xi măng và thép xây dựng.",
      visibility: "public",
      published_at: "2026-11-15T09:00:00.000Z",
      created_at: "2026-11-15T08:00:00.000Z",
      locked: false,
    },
    {
      id: "upd-supporters-1",
      campaign_id: CAMPAIGN_ID,
      title: "Báo cáo hiện trường dành riêng cho người ủng hộ",
      body: null,
      visibility: "backers",
      published_at: "2026-11-12T09:00:00.000Z",
      created_at: "2026-11-12T08:00:00.000Z",
      locked: true,
    },
  ]
}

function defaultTransparency() {
  return {
    campaign_id: CAMPAIGN_ID,
    last_statement_at: "2026-11-16T09:00:00.000Z",
    matched_incoming_total: 58_000_000,
    disbursable_total: 60_000_000,
    disbursed_total: 30_000_000,
    refunded_total: 0,
    evidence_count: 6,
    unexplained_inbound_count: 0,
    unexplained_out_count: 0,
    has_impact_report: false,
    impact_report_published_at: null,
    milestone_rollups: [
      {
        milestone_id: "m-1",
        title: "San nền và đổ móng",
        target_amount: 30_000_000,
        sort_order: 1,
        disbursed_total: 30_000_000,
        disbursement_count: 2,
        evidence_count: 4,
      },
    ],
  }
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

function extractJsonLdBlocks(html: string): Record<string, unknown>[] {
  const doc = parseDoc(html)
  const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
  return scripts.map((script) => JSON.parse(script.textContent ?? "null") as Record<string, unknown>)
}

beforeEach(() => {
  state.anonCalls.length = 0
  state.authedCalls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  state.session = null
  state.authedHandler = null
  state.origin = "https://give.vn"

  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture() }
    if (call.target === "public_campaigns") return { data: defaultTotals() }
    if (call.target === "campaign_milestones") return { data: defaultMilestones() }
    if (call.target === "rpc:list_campaign_updates_for_viewer") return { data: defaultUpdates() }
    if (call.target === "rpc:public_organizer") {
      return {
        data: [
          {
            display_name: "Quỹ Ánh Sáng Vùng Cao",
            kind: "organization",
            verification_status: "verified",
            handle: "anh-sang-vung-cao",
          },
        ],
      }
    }
    if (call.target === "rpc:campaign_transparency_summary") return { data: [defaultTransparency()] }
    return { data: null }
  }
})

describe("/chien-dich/[slug]/cap-nhat — Slug validation, 404 & noindex", () => {
  it("rejects malformed or overlong slugs before touching DB and returns generic noindex metadata", async () => {
    const badSlugs = ["UpperCase", "../secret-slug", "a".repeat(81), "bad--slug"]
    for (const bad of badSlugs) {
      await expect(CampaignUpdatesHubPage({ params: Promise.resolve({ slug: bad }) })).rejects.toThrow("NEXT_NOT_FOUND")
      const meta = await generateMetadata({ params: Promise.resolve({ slug: bad }) })
      expect(meta).toEqual({
        title: "Không tìm thấy",
        robots: { index: false, follow: false },
      })
      expect(JSON.stringify(meta)).not.toContain(bad)
    }
    expect(state.anonCalls).toHaveLength(0)
    expect(state.dbServiceCalls).toBe(0)
  })

  it.each(["draft", "in_review", "changes_requested", "suspended", "cancelled", "approved"] as CampaignStatus[])(
    "returns 404 and noindex for non-public status %s",
    async (status) => {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture({ status, prelaunch_public: false }) }
        return { data: null }
      }
      await expect(CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow(
        "NEXT_NOT_FOUND"
      )
      const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
      expect(meta).toEqual({
        title: "Không tìm thấy",
        robots: { index: false, follow: false },
      })
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it("exposes RSS 2.0 and JSON Feed 1.1 alternate discovery links for public campaigns (Give v138A, DOS/Give#1803)", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.alternates?.types).toEqual({
      "application/rss+xml": [
        {
          url: `/chien-dich/${SLUG}/cap-nhat/feed.xml`,
          title: "Cập nhật: Xây trường Bản Mây · Give.vn",
        },
      ],
      "application/feed+json": [
        {
          url: `/chien-dich/${SLUG}/cap-nhat/feed.json`,
          title: "Cập nhật: Xây trường Bản Mây · Give.vn",
        },
      ],
    })
  })
})

describe("/chien-dich/[slug]/cap-nhat — Public campaign rendering, SEO & privacy", () => {
  it("renders public journey, milestone roadmap, chronological updates, locked teaser, and safe JSON-LD", async () => {
    const html = renderToStaticMarkup(await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(state.dbServiceCalls).toBe(0)
    expect(doc.querySelector("[data-campaign-updates-hub]")).not.toBeNull()
    expect(doc.querySelector("[data-money-summary-strip]")).not.toBeNull()
    expect(html).toContain("60%")
    expect(html).toContain("San nền và đổ móng")
    expect(html).toContain("Đã giải ngân")
    expect(html).toContain("Đã ký hợp đồng thi công nền móng.")
    // Unreached milestone 2 must NOT leak unlock_note
    expect(html).not.toContain("Bí mật chỉ hiện khi đạt mốc 2.")

    // Public update renders full body; locked supporter update renders teaser + login link
    expect(doc.querySelector('[data-update-body="upd-public-1"]')?.textContent).toContain("xi măng và thép")
    const lockedTeaser = doc.querySelector('[data-update-locked-teaser="upd-supporters-1"]')
    expect(lockedTeaser).not.toBeNull()
    expect(lockedTeaser?.textContent).toContain("Nội dung dành riêng cho người ủng hộ")
    expect(lockedTeaser?.querySelector('a[href*="/auth/login?return_path="]')).not.toBeNull()

    // Navigation links back to campaign, statement, and Decree 93 report, plus A4 print button (DOS/Give#1678)
    const navActions = doc.querySelector("[data-hub-nav-actions]")
    expect(navActions?.querySelector(`a[href="/chien-dich/${SLUG}"]`)).not.toBeNull()
    expect(navActions?.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke"]`)).not.toBeNull()
    expect(navActions?.querySelector(`a[href="/chien-dich/${SLUG}/bao-cao"]`)).not.toBeNull()
    const printBtn = navActions?.querySelector("button[data-print-updates-button]")
    expect(printBtn).not.toBeNull()
    expect(printBtn?.className).toContain("min-h-11")
    expect(printBtn?.className).toContain("print:hidden")
    expect(printBtn?.className).toContain("btn-secondary")
    expect(printBtn?.textContent).toBe("In / Lưu PDF")
    expect(printBtn?.getAttribute("aria-label")).not.toContain("\u2014")

    // JSON-LD BreadcrumbList & CollectionPage
    const jsonLd = extractJsonLdBlocks(html)
    expect(jsonLd).toHaveLength(2)
    expect(jsonLd[0]["@type"]).toBe("BreadcrumbList")
    expect(jsonLd[1]["@type"]).toBe("CollectionPage")
    expect(jsonLd[1].url).toBe(`https://give.vn/chien-dich/${SLUG}/cap-nhat`)
    const collectionStr = JSON.stringify(jsonLd[1])
    expect(collectionStr).toContain("Hoàn tất vận chuyển vật liệu lên điểm trường")
    expect(collectionStr).not.toContain("Báo cáo hiện trường dành riêng cho người ủng hộ")

    // DOS/Give#677: MilestoneExecutionTracker step markers & CampaignUpdatesTimeline node markers comply with DESIGN.md Section 5 (4px radius, zero rounded-full / transition-[width])
    const milestoneStepBadge = doc.querySelector('[data-milestone-item="m-1"] span[aria-hidden="true"]')
    expect(milestoneStepBadge).not.toBeNull()
    expect(milestoneStepBadge?.className).toContain("rounded")
    expect(milestoneStepBadge?.className).not.toContain("rounded-full")

    const timelineNodeMarker = doc.querySelector('[data-update-item="upd-public-1"] > span[aria-hidden="true"]')
    expect(timelineNodeMarker).not.toBeNull()
    expect(timelineNodeMarker?.className).toContain("sm:rounded")
    expect(timelineNodeMarker?.className).not.toContain("rounded-full")

    expect(html).not.toContain("rounded-full")
    expect(html).not.toContain("transition-[width]")

    // DOS/Give#1097, #1105: mobile milestone roadmap collapses behind a native <details> summary toggle while desktop keeps full tracker with zero duplicate IDs
    const mobileRoadmap = doc.querySelector("details[data-mobile-milestone-roadmap]")
    expect(mobileRoadmap).not.toBeNull()
    expect(mobileRoadmap?.hasAttribute("open")).toBe(false)
    expect(mobileRoadmap?.className).toContain("lg:hidden")
    expect(mobileRoadmap?.className).toContain("group/mobile-roadmap")
    expect(mobileRoadmap?.querySelectorAll("[id]")).toHaveLength(0)
    expect(mobileRoadmap?.querySelector("summary")?.textContent).toContain("Lộ trình các mốc mục tiêu")
    expect(mobileRoadmap?.querySelector("summary")?.textContent).toContain("2 mốc")
    expect(mobileRoadmap?.querySelector("summary")?.textContent).toContain("Đã đạt 1/2")
    expect(mobileRoadmap?.textContent).not.toContain("Bí mật chỉ hiện khi đạt mốc 2.")

    // Unique DOM IDs and semantic tokens only
    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|amber|red)-/
    )
  })

  it("keeps MilestoneExecutionTracker.tsx and CampaignUpdatesTimeline.tsx free of rounded-full pills and transition-[width] (DOS/Give#677)", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    for (const file of ["MilestoneExecutionTracker.tsx", "CampaignUpdatesTimeline.tsx"]) {
      const src = readFileSync(resolve(dir, file), "utf8")
      expect(src).not.toMatch(/\brounded-full\b/)
      expect(src).not.toContain("transition-[width]")
    }
  })

  it("renders unlocked supporter update for signed-in verified supporter while keeping JSON-LD strictly public", async () => {
    state.session = { user: { id: "supporter-1" }, accessToken: "valid-jwt-token" }
    state.authedHandler = (call) => {
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            defaultUpdates()[0],
            {
              ...defaultUpdates()[1],
              locked: false,
              body: "NOI_DUNG_CHI_NGUOI_UNG_HO_XEM_DUOC",
            },
          ],
        }
      }
      return state.anonHandler(call)
    }

    const html = renderToStaticMarkup(await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(state.dbAsTokens).toContain("valid-jwt-token")
    expect(doc.querySelector('[data-update-body="upd-supporters-1"]')?.textContent).toContain(
      "NOI_DUNG_CHI_NGUOI_UNG_HO_XEM_DUOC"
    )
    expect(doc.querySelector('[data-update-locked-teaser="upd-supporters-1"]')).toBeNull()

    // JSON-LD must STILL exclude supporter-only updates even for authenticated viewers
    const jsonLd = extractJsonLdBlocks(html)
    expect(JSON.stringify(jsonLd)).not.toContain("NOI_DUNG_CHI_NGUOI_UNG_HO_XEM_DUOC")
    expect(JSON.stringify(jsonLd)).not.toContain("Báo cáo hiện trường dành riêng cho người ủng hộ")
  })

  it("falls back gracefully to anonymous dbAs() when viewer JWT is expired (PGRST301 / PGRST303)", async () => {
    for (const code of ["PGRST301", "PGRST303"]) {
      state.anonCalls.length = 0
      state.authedCalls.length = 0
      state.session = { user: { id: "expired-user" }, accessToken: "expired-jwt" }
      state.authedHandler = (call) => {
        if (call.target === "rpc:list_campaign_updates_for_viewer") {
          return { data: null, error: { code, message: "JWT expired" } }
        }
        return state.anonHandler(call)
      }

      const html = renderToStaticMarkup(await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) }))
      const doc = parseDoc(html)

      expect(doc.querySelector('[data-update-body="upd-public-1"]')).not.toBeNull()
      const teaser = doc.querySelector('[data-update-locked-teaser="upd-supporters-1"]')
      expect(teaser).not.toBeNull()
      // Fallback treats viewer as signed out so sign-in button is shown
      expect(teaser?.querySelector('a[href*="/auth/login?return_path="]')).not.toBeNull()
    }
  })

  it("escapes script breakouts in JSON-LD via safeJsonLd()", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: campaignFixture({ title: "Chiến dịch </script><script>alert(1)</script>" }) }
      }
      if (call.target === "campaign_milestones") return { data: [] }
      if (call.target === "rpc:list_campaign_updates_for_viewer") return { data: [] }
      return { data: null }
    }

    const html = renderToStaticMarkup(await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).not.toContain("</script><script>alert(1)</script>")
    expect(html).toContain("\\u003c/script>")
  })
})

describe("/chien-dich/[slug]/cap-nhat — Pre-launch masking & honest VND progress", () => {
  it("strictly masks raised/disbursed/milestone monetary progress and hides statement/report links on pre-launch approved campaigns", async () => {
    const futureDate = new Date(Date.now() + 7 * 86_400_000).toISOString()
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: campaignFixture({
            status: "approved",
            prelaunch_public: true,
            starts_at: futureDate,
          }),
        }
      }
      if (call.target === "campaign_milestones") return { data: defaultMilestones() }
      if (call.target === "rpc:list_campaign_updates_for_viewer") return { data: [defaultUpdates()[0]] }
      if (call.target === "public_campaigns" || call.target === "rpc:campaign_transparency_summary") {
        throw new Error("Must never query public money totals or transparency summary for pre-launch campaigns")
      }
      return { data: null }
    }

    const html = renderToStaticMarkup(await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-prelaunch-banner]")).not.toBeNull()
    expect(doc.querySelector("[data-money-summary-strip]")).toBeNull()
    expect(doc.querySelector("[data-milestone-prelaunch-note]")).not.toBeNull()
    expect(doc.querySelector("[data-milestone-progress]")).toBeNull()
    expect(doc.querySelector("[data-milestone-unlock-note]")).toBeNull()
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke"]`)).toBeNull()
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}/bao-cao"]`)).toBeNull()
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}"]`)).not.toBeNull()
    expect(doc.querySelector("[data-hub-nav-actions] button[data-print-updates-button]")).not.toBeNull()
  })

  it("hides money progress cleanly when money totals are unavailable rather than fabricating 0 ₫", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture() }
      if (call.target === "public_campaigns") return { data: null, error: { code: "57014", message: "timeout" } }
      if (call.target === "campaign_milestones") return { data: defaultMilestones() }
      if (call.target === "rpc:list_campaign_updates_for_viewer") return { data: defaultUpdates() }
      return { data: null }
    }

    const html = renderToStaticMarkup(await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-money-summary-strip]")).toBeNull()
    expect(doc.querySelector("[data-milestone-unavailable-note]")).not.toBeNull()
    expect(doc.querySelector("[data-milestone-progress]")).toBeNull()
  })

  it("handles non-VND currency honestly without labeling targets as ₫", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture() }
      if (call.target === "public_campaigns") return { data: defaultTotals({ asset: "USD" }) }
      if (call.target === "campaign_milestones") return { data: defaultMilestones() }
      if (call.target === "rpc:list_campaign_updates_for_viewer") return { data: defaultUpdates() }
      return { data: null }
    }

    const html = renderToStaticMarkup(await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(doc.querySelector("[data-money-summary-strip]")).toBeNull()
    expect(doc.querySelector("[data-milestone-nonvnd-note]")).not.toBeNull()
    expect(doc.querySelector('[data-milestone-item="m-1"]')?.textContent).toContain("USD")
    expect(doc.querySelector('[data-milestone-item="m-1"]')?.textContent).not.toContain("₫")
  })
})

describe("/chien-dich/[slug]/cap-nhat — Fail-closed error handling", () => {
  it("rethrows DB errors when loading campaign or updates instead of fabricating 0 updates", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: null, error: { code: "08006", message: "connection failed" } }
      return { data: null }
    }
    await expect(CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow()

    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture() }
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return { data: null, error: { code: "57014", message: "statement timeout" } }
      }
      if (call.target === "campaign_milestones") return { data: defaultMilestones() }
      return { data: null }
    }
    await expect(CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow()
  })
})

describe("/chien-dich/[slug]/cap-nhat — Visibility filter, reset & pagination", () => {
  it("filters updates by visibility and resets 'Tất cả' cleanly to /chien-dich/[slug]/cap-nhat", async () => {
    const html = renderToStaticMarkup(
      await CampaignUpdatesHubPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ visibility: "public" }),
      })
    )
    const doc = parseDoc(html)

    expect(doc.querySelector('[data-update-item="upd-public-1"]')).not.toBeNull()
    expect(doc.querySelector('[data-update-item="upd-supporters-1"]')).toBeNull()
    const resetLink = doc.querySelector(
      `nav[aria-label="Lọc cập nhật theo phạm vi hiển thị"] a[href="/chien-dich/${SLUG}/cap-nhat"]`
    )
    expect(resetLink?.textContent).toContain("Tất cả")
  })

  it("paginates updates cleanly and hides pagination nav on out-of-range page", async () => {
    const manyUpdates: ViewerCampaignUpdate[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `upd-${idx + 1}`,
      campaign_id: CAMPAIGN_ID,
      title: `Cập nhật số ${idx + 1}`,
      body: `Nội dung ${idx + 1}`,
      visibility: "public",
      published_at: new Date(Date.UTC(2026, 10, 20 - idx)).toISOString(),
      created_at: new Date(Date.UTC(2026, 10, 20 - idx)).toISOString(),
      locked: false,
    }))

    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture() }
      if (call.target === "public_campaigns") return { data: defaultTotals() }
      if (call.target === "campaign_milestones") return { data: defaultMilestones() }
      if (call.target === "rpc:list_campaign_updates_for_viewer") return { data: manyUpdates }
      return { data: null }
    }

    const page1Html = renderToStaticMarkup(
      await CampaignUpdatesHubPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ page: "1" }),
      })
    )
    const page1Doc = parseDoc(page1Html)
    expect(page1Doc.querySelectorAll("[data-update-item]")).toHaveLength(10)
    expect(page1Doc.querySelector("[data-updates-pagination]")).not.toBeNull()
    expect(
      page1Doc.querySelector(`[data-updates-pagination] a[href="/chien-dich/${SLUG}/cap-nhat?page=2"]`)
    ).not.toBeNull()

    const page3Html = renderToStaticMarkup(
      await CampaignUpdatesHubPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ page: "3" }),
      })
    )
    const page3Doc = parseDoc(page3Html)
    expect(page3Doc.querySelector("[data-updates-out-of-range]")).not.toBeNull()
    expect(page3Doc.querySelector("[data-updates-pagination]")).toBeNull()
  })
})

describe("/chien-dich/[slug]/cap-nhat — error.tsx, not-found.tsx, OG metadata & ShareButtons", () => {
  it("renders Next.js 16 error boundary ({ error, retry }) and not-found page cleanly (loading.tsx removed in DOS/Give#1547)", () => {
    const retry = vi.fn()
    const errHtml = renderToStaticMarkup(CampaignUpdatesErrorPage({ error: new Error("boom"), retry }))
    expect(errHtml).toContain("Không tải được nhật ký cập nhật")
    expect(errHtml).toContain("Thử lại")

    const nfHtml = renderToStaticMarkup(CampaignUpdatesNotFound())
    expect(nfHtml).toContain("Không tìm thấy trang hành trình chiến dịch")
    expect(nfHtml).toContain("/chien-dich")
  })

  it("wires /cap-nhat/opengraph-image metadata and renders 1-click ShareButtons (DOS/Give#1144)", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.openGraph).toMatchObject({
      images: [
        {
          url: `/chien-dich/${SLUG}/cap-nhat/opengraph-image`,
          width: 1200,
          height: 630,
          alt: "Xây trường Bản Mây",
        },
      ],
    })
    expect(meta.twitter).toMatchObject({
      images: [`/chien-dich/${SLUG}/cap-nhat/opengraph-image`],
    })

    const html = renderToStaticMarkup(await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)
    const shareWrapper = doc.querySelector("[data-updates-hub-share]")
    expect(shareWrapper).not.toBeNull()
    expect(shareWrapper?.querySelector("[data-share-buttons]")).not.toBeNull()
    expect(shareWrapper?.querySelector('[data-share-action="zalo"]')).not.toBeNull()
    expect(shareWrapper?.querySelector('[data-share-action="facebook"]')).not.toBeNull()
    expect(shareWrapper?.querySelector('[data-share-action="copy"]')).not.toBeNull()

    // Give v119E (DOS/Give#1592): secondary min-h-11 print:hidden 1080x1080 PNG card export button inside share wrapper
    const exportBtn = shareWrapper?.querySelector("[data-export-campaign-updates-card]")
    expect(exportBtn).not.toBeNull()
    expect(exportBtn?.className).toContain("btn-secondary")
    expect(exportBtn?.className).toContain("min-h-11")
    expect(exportBtn?.className).toContain("print:hidden")
    expect(exportBtn?.textContent).toContain("Tải thẻ tiến độ PNG (1080×1080)")
    expect(shareWrapper?.querySelector("[data-campaign-updates-card-status]")?.getAttribute("aria-live")).toBe("polite")
  })

  it("emits static route-scoped A4 portrait print CSS, hides breadcrumbs/nav/filters/share/pagination chrome, prints full milestone roadmap, and preserves campaign updates intact (Give v98D, DOS/Give#1337)", async () => {
    const html = renderToStaticMarkup(await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const root = doc.querySelector("[data-campaign-updates-hub]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-campaign-updates-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""

    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-campaign-updates-hub]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111827 !important;")
    expect(css).toContain("color-scheme: light;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("break-inside: auto !important;")
    // Multi-page campaign updates paginate smoothly across A4 pages without forcing large blank gaps (DOS/Give#1345)
    expect(css).toMatch(
      /\[data-campaign-updates-hub\] \[data-update-item\],[\s\S]*?\[data-campaign-updates-hub\] \[data-update-body\],[\s\S]*?break-inside: auto !important;/
    )
    expect(css).not.toMatch(/\[data-campaign-updates-hub\] \[data-update-item\][^{}]*\{\s*break-inside: avoid;/)
    expect(css).toContain("[data-campaign-updates-hub] [data-update-locked-teaser]")
    expect(css).toContain("[data-campaign-updates-hub] [data-hub-nav-actions]")
    expect(css).toContain("[data-campaign-updates-hub] [data-updates-hub-share]")
    expect(css).toContain("[data-campaign-updates-hub] [data-updates-pagination]")
    expect(css).toContain("[data-campaign-updates-hub] [data-mobile-milestone-roadmap]")
    expect(css).toContain("[data-campaign-updates-hub] [data-desktop-milestone-roadmap]")

    // Breadcrumbs, nav action buttons, share bar, and collapsible mobile roadmap carry print:hidden
    expect(doc.querySelector('nav[aria-label="Đường dẫn"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-hub-nav-actions]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-updates-hub-share]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("details[data-mobile-milestone-roadmap]")?.getAttribute("class")).toContain("print:hidden")

    // Desktop milestone tracker forces print:block so A4 portrait prints full roadmap without collapsing
    expect(doc.querySelector("[data-desktop-milestone-roadmap]")?.getAttribute("class")).toContain("print:block")

    // Campaign updates timeline, money summary strip, and milestone content remain intact
    expect(doc.querySelector("[data-money-summary-strip]")?.getAttribute("class") ?? "").not.toContain("print:hidden")
    expect(doc.querySelector('[data-update-body="upd-public-1"]')?.textContent).toContain("xi măng và thép")
    expect(doc.querySelector('[data-milestone-item="m-1"]')?.textContent).toContain("San nền và đổ móng")
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|amber|red)-/
    )
  })

  it("propagates campaign.display_options to CampaignUpdatesCardExportButton input and hides summary strip percent, ProgressBar, and supporter count cell (DOS/Give#1600, #1612)", async () => {
    const baseHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: campaignFixture({
            display_options: { progress_bar: false, backers_count: false, time_remaining: true },
          }),
        }
      }
      return baseHandler(call)
    }

    function findExportButtonProps(node: unknown): Record<string, unknown> | null {
      if (!node || typeof node !== "object") return null
      if (Array.isArray(node)) {
        for (const child of node) {
          const found = findExportButtonProps(child)
          if (found) return found
        }
        return null
      }
      const el = node as { type?: unknown; props?: Record<string, unknown> }
      if (el.type === CampaignUpdatesCardExportButton && el.props) return el.props
      return el.props?.children ? findExportButtonProps(el.props.children) : null
    }

    const tree = await CampaignUpdatesHubPage({ params: Promise.resolve({ slug: SLUG }) })
    const btnProps = findExportButtonProps(tree)
    expect(btnProps).not.toBeNull()
    expect((btnProps?.input as { displayOptions?: unknown })?.displayOptions).toEqual({
      progress_bar: false,
      backers_count: false,
      time_remaining: true,
    })

    const html = renderToStaticMarkup(tree)
    const doc = parseDoc(html)
    const strip = doc.querySelector("[data-money-summary-strip]")
    expect(strip).not.toBeNull()
    expect(strip?.textContent).not.toContain("60% mục tiêu")
    expect(strip?.querySelector('[role="progressbar"]')).toBeNull()
    expect(strip?.textContent).not.toContain("Người ủng hộ")
    expect(strip?.textContent).not.toContain("118")
    expect(strip?.textContent).toContain("Đã giải ngân")
    expect(strip?.textContent).toContain("Mốc đã đạt")
    expect(strip?.textContent).toContain("Cập nhật đã đăng")
    expect(strip?.querySelector("dl")?.className).toContain("sm:grid-cols-3")
    // Per-milestone progress bars and `% mục tiêu mốc` are hidden on both desktop and mobile (DOS/Give#1625).
    expect(doc.querySelectorAll('[role="progressbar"]')).toHaveLength(0)
    expect(doc.body.textContent).not.toContain("% mục tiêu mốc")
  })
})
