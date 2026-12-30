// @vitest-environment happy-dom
/**
 * Page-level tests for `/embed/doi-ung/[slug]` (DOS/Give#1176):
 * - Strictly anonymous `dbAs()` ONLY (zero `dbService()`, zero `getSession()`, zero tokens).
 * - Clean `notFound()` for invalid/XSS slugs, non-public campaigns, non-`give` campaigns,
 *   and public campaigns with zero public sponsor matches.
 * - Exact `BigInt` sponsor-match accounting parity with `/chien-dich/[slug]/doi-ung`:
 *   strict separation of verified settled transfers vs pending commitments vs remaining cap,
 *   plus `"Đã chạm trần đối ứng"` and `"Chờ đối soát"` labels.
 * - `robots: { index: false, follow: true }` on valid embeds, `{ index: false, follow: false }` on 404.
 * - Compact `@container/card` layout, Give.vn branding, direct `target="_blank" rel="noopener noreferrer"`
 *   link to `/chien-dich/[slug]/doi-ung`, zero forms, zero PII, zero raw palette classes.
 */
import { Window } from "happy-dom"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType, PublicCampaign } from "@/lib/campaigns"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "77777777-7777-4777-8777-777777777777"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  dbAsTokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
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

const getSessionSpy = vi.fn(async () => {
  throw new Error("getSession must NEVER be called by /embed/doi-ung/[slug]")
})
vi.mock("@/lib/auth/session", () => ({
  getSession: getSessionSpy,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    if (token) throw new Error("/embed/doi-ung/[slug] must NEVER pass a user token to dbAs()")
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("/embed/doi-ung/[slug] must NEVER call dbService()")
  },
}))

const { default: EmbedCsrImpactPage, generateMetadata } = await import("./page")

function campaignFixture(status: CampaignStatus = "live", type: CampaignType = "give"): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type,
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Dựng lớp học kiên cố cho trẻ em vùng cao.",
    story: "Nội dung chi tiết",
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-10-01T00:00:00.000Z",
    ends_at: "2099-12-31T00:00:00.000Z",
    payment_window_days: 7,
    status,
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-10-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
  }
}

function defaultSponsorMatches() {
  return [
    {
      id: "match-fulfilled-1",
      campaign_id: CAMPAIGN_ID,
      sponsor_name: "Tập đoàn Mùa Xuân",
      sponsor_tagline: "Đồng hành giáo dục vùng cao",
      sponsor_website_url: "https://muaxuan.vn",
      sponsor_logo_url: null,
      ratio_num: 1,
      ratio_den: 1,
      match_cap_vnd: 50_000_000,
      starts_at: "2026-10-01T00:00:00.000Z",
      ends_at: "2026-10-31T23:59:59.000Z",
      status: "fulfilled",
      eligible_community_vnd: 30_000_000,
      matched_commitment_vnd: 30_000_000,
      remaining_cap_vnd: 20_000_000,
      verified_amount_vnd: 30_000_000,
      eligible_at_fulfillment_vnd: 30_000_000,
      fulfilled_at: "2026-11-01T10:00:00.000Z",
      settlement_booked_at: "2026-11-01T08:30:00.000Z",
    },
    {
      id: "match-active-2",
      campaign_id: CAMPAIGN_ID,
      sponsor_name: "Công ty Ánh Dương",
      sponsor_tagline: null,
      sponsor_website_url: null,
      sponsor_logo_url: null,
      ratio_num: 1,
      ratio_den: 1,
      match_cap_vnd: 40_000_000,
      starts_at: "2026-11-02T00:00:00.000Z",
      ends_at: null,
      status: "active",
      eligible_community_vnd: 15_000_000,
      matched_commitment_vnd: 15_000_000,
      remaining_cap_vnd: 25_000_000,
      verified_amount_vnd: null,
      eligible_at_fulfillment_vnd: null,
      fulfilled_at: null,
      settlement_booked_at: null,
    },
  ]
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html.replace(/\u00a0/g, " ")
  return win.document
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
  state.anonCalls.length = 0
  state.dbAsTokens.length = 0
  state.dbServiceCalls = 0
  getSessionSpy.mockClear()
  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture("live", "give") }
    if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: defaultSponsorMatches() }
    if (call.target === "rpc:public_organizer") {
      return { data: [{ display_name: "Quỹ Bản Mây", kind: "organization", verification_status: "verified" }] }
    }
    if (call.target === "public_campaigns") {
      return {
        data: {
          id: CAMPAIGN_ID,
          type: "give",
          asset: "VND",
          goal_amount: 100_000_000,
          pledged_amount: 0,
          paid_amount: 45_000_000,
          disbursable_amount: 45_000_000,
          disbursed_amount: 0,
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
      }
    }
    return undefined
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("/embed/doi-ung/[slug] metadata & fail-closed gating (DOS/Give#1176)", () => {
  it("sets robots { index: false, follow: true } and canonical /chien-dich/[slug]/doi-ung for valid embeds", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.title).toBe("Tác động tài trợ đối ứng 1:1: Xây trường Bản Mây")
    expect(meta.robots).toEqual({ index: false, follow: true })
    expect(meta.alternates?.canonical).toBe(`/chien-dich/${SLUG}/doi-ung`)
  })

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as CampaignStatus[])(
    "calls notFound() and returns noindex/nofollow metadata for non-public status '%s'",
    async (status) => {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture(status, "give") }
        return undefined
      }

      await expect(EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow("NEXT_NOT_FOUND")
      const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
      expect(meta.title).toBe("Không tìm thấy")
      expect(meta.robots).toEqual({ index: false, follow: false })
      expect(state.dbServiceCalls).toBe(0)
      expect(getSessionSpy).not.toHaveBeenCalled()
    }
  )

  it("calls notFound() for non-give campaigns, zero sponsor matches, or invalid/XSS slugs", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live", "back") }
      return undefined
    }
    await expect(EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow("NEXT_NOT_FOUND")

    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live", "give") }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [] }
      return undefined
    }
    await expect(EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow("NEXT_NOT_FOUND")

    state.anonCalls.length = 0
    await expect(
      EmbedCsrImpactPage({ params: Promise.resolve({ slug: 'bad"><script>alert(1)</script>' }) })
    ).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(EmbedCsrImpactPage({ params: Promise.resolve({ slug: "a".repeat(81) }) })).rejects.toThrow(
      "NEXT_NOT_FOUND"
    )
    expect(state.anonCalls).toHaveLength(0)
  })
})

describe("/embed/doi-ung/[slug] rendering, BigInt accounting & security (DOS/Give#1176)", () => {
  it("renders read-only @container/card CSR badge separating verified settled vs pending vs remaining cap with Give.vn branding", async () => {
    const html = renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(getSessionSpy).not.toHaveBeenCalled()
    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens.length).toBeGreaterThan(0)
    expect(state.dbAsTokens.every((t) => t === undefined)).toBe(true)
    expect(doc.querySelectorAll("form")).toHaveLength(0)

    const root = doc.querySelector("article[data-csr-embed-card]")!
    expect(root.getAttribute("data-embed-theme")).toBe("light")
    expect(root.className.split(/\s+/)).toContain("@container/card")
    expect(root.textContent).toContain("Give.vn")
    expect(root.textContent).toContain("Đối ứng 1:1")
    expect(doc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Đang mở đối ứng")
    expect(doc.querySelector("h1")?.textContent).toBe("Xây trường Bản Mây")
    expect(doc.querySelector("[data-csr-embed-sponsors]")?.textContent).toContain("Tập đoàn Mùa Xuân")

    // Exact BigInt accounting: 30M verified settled (NOT 30M + 15M = 45M), 15M pending, 25M remaining, 90M total cap
    expect(doc.querySelector("[data-csr-embed-verified]")?.textContent?.trim()).toBe("30.000.000 ₫")
    expect(doc.querySelector("[data-csr-embed-pending]")?.textContent?.trim()).toBe("15.000.000 ₫")
    expect(doc.querySelector("[data-csr-embed-remaining]")?.textContent?.trim()).toBe("25.000.000 ₫")
    expect(doc.querySelector("[data-csr-embed-cap]")?.textContent).toContain("90.000.000 ₫")
    const progressBar = doc.querySelector('[role="progressbar"]')
    expect(progressBar?.getAttribute("aria-valuenow")).toBe("50")
    expect(progressBar?.getAttribute("aria-label")).toBe("Tỷ lệ hạn mức đối ứng đã sử dụng")

    // Direct outbound link to /chien-dich/[slug]/doi-ung with target=_blank rel=noopener noreferrer
    const link = doc.querySelector("a[data-csr-embed-certificate-link]")!
    expect(link).not.toBeNull()
    expect(link.getAttribute("href")).toBe(`https://give.vn/chien-dich/${SLUG}/doi-ung`)
    expect(link.getAttribute("target")).toBe("_blank")
    expect(link.getAttribute("rel")).toBe("noopener noreferrer")

    // Zero raw Tailwind palette classes
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
  })

  it("renders 'Đã chạm trần đối ứng' for exhausted active round and 'Chờ đối soát' for unreconciled fulfilled round", async () => {
    const baseHandler = state.anonHandler

    // 1. Exhausted active round (remaining_cap_vnd === 0)
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...defaultSponsorMatches()[1],
              id: "exhausted-active",
              match_cap_vnd: 40_000_000,
              eligible_community_vnd: 40_000_000,
              matched_commitment_vnd: 40_000_000,
              remaining_cap_vnd: 0,
              status: "active",
              verified_amount_vnd: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const exhaustedDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(exhaustedDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Đã chạm trần đối ứng")
    expect(exhaustedDoc.querySelector("[data-csr-embed-verified]")?.textContent?.trim()).toBe("0 ₫")
    expect(exhaustedDoc.querySelector("[data-csr-embed-pending]")?.textContent?.trim()).toBe("40.000.000 ₫")
    expect(exhaustedDoc.querySelector("[data-csr-embed-remaining]")?.textContent?.trim()).toBe("0 ₫")

    // 2. Unreconciled fulfilled round (status === "fulfilled" && verified_amount_vnd === null)
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...defaultSponsorMatches()[0],
              id: "unreconciled-fulfilled",
              verified_amount_vnd: null,
            },
          ],
        }
      }
      return baseHandler(call)
    }

    const unreconciledDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(unreconciledDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Chờ đối soát")
    expect(unreconciledDoc.querySelector("[data-csr-embed-verified]")?.textContent?.trim()).toBe("0 ₫")
    expect(unreconciledDoc.querySelector("[data-csr-embed-pending]")?.textContent?.trim()).toBe("30.000.000 ₫")
  })

  it("shows 'Tạm dừng' instead of 'Đang mở đối ứng' for multi-round paused-only campaigns ([fulfilled, paused] and [paused, paused])", async () => {
    const baseHandler = state.anonHandler
    const pausedRound = {
      ...defaultSponsorMatches()[1],
      id: "paused-round-1",
      status: "paused" as const,
      remaining_cap_vnd: 25_000_000,
    }

    // 1. [fulfilled, paused]
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [defaultSponsorMatches()[0], pausedRound] }
      }
      return baseHandler(call)
    }
    const mixedPausedDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(mixedPausedDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Tạm dừng")
    expect(mixedPausedDoc.querySelector("[data-csr-embed-status]")?.textContent).not.toContain("Đang mở đối ứng")

    // 2. [paused, paused]
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [pausedRound, { ...pausedRound, id: "paused-round-2" }] }
      }
      return baseHandler(call)
    }
    const allPausedDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(allPausedDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Tạm dừng")
  })

  it("shows 'Chờ chuyển khoản' for multi-round campaigns with closed_pending_transfer alongside fulfilled or exhausted-active rounds", async () => {
    const baseHandler = state.anonHandler
    const closedPendingRound = {
      ...defaultSponsorMatches()[1],
      id: "closed-pending-1",
      status: "closed_pending_transfer" as const,
      remaining_cap_vnd: 0,
      verified_amount_vnd: null,
    }
    const exhaustedActiveRound = {
      ...defaultSponsorMatches()[1],
      id: "exhausted-active-2",
      status: "active" as const,
      remaining_cap_vnd: 0,
      verified_amount_vnd: null,
    }

    // 1. [fulfilled+verified, closed_pending_transfer]
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [defaultSponsorMatches()[0], closedPendingRound] }
      }
      return baseHandler(call)
    }
    const fulfilledAndClosedDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(fulfilledAndClosedDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Chờ chuyển khoản")

    // 2. [exhausted active, closed_pending_transfer]
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [exhaustedActiveRound, closedPendingRound] }
      }
      return baseHandler(call)
    }
    const exhaustedAndClosedDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(exhaustedAndClosedDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Chờ chuyển khoản")
  })

  it("shows 'Đã kết thúc' instead of 'Đang mở đối ứng' when campaign is closed, round ends_at passed, or payments are stopped", async () => {
    const baseHandler = state.anonHandler

    // 1. Closed campaign with active round
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("closed", "give") }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [defaultSponsorMatches()[1]] }
      return baseHandler(call)
    }
    const closedCampaignDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(closedCampaignDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Đã kết thúc")

    // 2. Live campaign with expired round ends_at
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...defaultSponsorMatches()[1],
              id: "expired-round",
              ends_at: "2020-01-01T00:00:00.000Z",
            },
          ],
        }
      }
      return baseHandler(call)
    }
    const expiredRoundDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(expiredRoundDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Đã kết thúc")

    // 3. Live campaign with payments stopped
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return { data: { id: CAMPAIGN_ID, payments_stopped_at: "2026-12-01T00:00:00.000Z" } }
      }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [defaultSponsorMatches()[1]] }
      return baseHandler(call)
    }
    const stoppedPaymentsDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(stoppedPaymentsDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Đã kết thúc")
  })

  it("shows 'Sắp mở đối ứng' and preserves remaining cap for future-start rounds or future-start campaigns", async () => {
    const baseHandler = state.anonHandler

    // 1. Active round with future starts_at
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...defaultSponsorMatches()[1],
              id: "future-round",
              starts_at: "2099-01-01T00:00:00.000Z",
              remaining_cap_vnd: 40_000_000,
              matched_commitment_vnd: 0,
            },
          ],
        }
      }
      return baseHandler(call)
    }
    const futureRoundDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(futureRoundDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Sắp mở đối ứng")
    expect(futureRoundDoc.querySelector("[data-csr-embed-remaining]")?.textContent?.trim()).toBe("40.000.000 ₫")

    // 2. Live campaign with future starts_at
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: { ...campaignFixture("live", "give"), starts_at: "2099-01-01T00:00:00.000Z" } }
      }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...defaultSponsorMatches()[1],
              id: "campaign-future-round",
              remaining_cap_vnd: 40_000_000,
              matched_commitment_vnd: 0,
            },
          ],
        }
      }
      return baseHandler(call)
    }
    const futureCampaignDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(futureCampaignDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Sắp mở đối ứng")
    expect(futureCampaignDoc.querySelector("[data-csr-embed-remaining]")?.textContent?.trim()).toBe("40.000.000 ₫")
  })

  it("keeps exact now === ends_at open (matching SQL <= p_ends_at) and closes 1ms after ends_at or on malformed ends_at (DOS/Give#1410)", async () => {
    const baseHandler = state.anonHandler
    const startsAt = "2026-01-01T00:00:00.000Z"
    const endsAt = "2026-01-31T23:59:59.000Z"
    const endsAtMs = Date.parse(endsAt)
    const boundedRound = {
      ...defaultSponsorMatches()[1],
      id: "boundary-round",
      starts_at: startsAt,
      ends_at: endsAt,
      remaining_cap_vnd: 25_000_000,
    }

    vi.useFakeTimers()
    try {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live", "give"),
              starts_at: "2025-12-01T00:00:00.000Z",
              ends_at: "2099-12-31T00:00:00.000Z",
            },
          }
        }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          return { data: [boundedRound] }
        }
        return baseHandler(call)
      }

      // Exactly at ends_at -> STILL open
      vi.setSystemTime(new Date(endsAtMs))
      const atExactEndDoc = parseDoc(
        renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      expect(atExactEndDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Đang mở đối ứng")

      // 1ms after ends_at -> ended
      vi.setSystemTime(new Date(endsAtMs + 1))
      const afterEndDoc = parseDoc(
        renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      expect(afterEndDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Đã kết thúc")
      expect(afterEndDoc.querySelector("[data-csr-embed-remaining]")?.textContent?.trim()).toBe("0 ₫")

      // Malformed ends_at fails closed to "Đã kết thúc"
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live", "give"),
              starts_at: "2025-12-01T00:00:00.000Z",
              ends_at: "2099-12-31T00:00:00.000Z",
            },
          }
        }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          return { data: [{ ...boundedRound, ends_at: "invalid-date" }] }
        }
        return baseHandler(call)
      }
      vi.setSystemTime(new Date("2026-01-15T00:00:00.000Z"))
      const invalidEndDoc = parseDoc(
        renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      expect(invalidEndDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Đã kết thúc")

      // Expired paused round does NOT count remaining cap as open accruing
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live", "give"),
              starts_at: "2025-12-01T00:00:00.000Z",
              ends_at: "2099-12-31T00:00:00.000Z",
            },
          }
        }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          return { data: [{ ...boundedRound, status: "paused", ends_at: endsAt }] }
        }
        return baseHandler(call)
      }
      vi.setSystemTime(new Date(endsAtMs + 1))
      const expiredPausedDoc = parseDoc(
        renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      expect(expiredPausedDoc.querySelector("[data-csr-embed-remaining]")?.textContent?.trim()).toBe("0 ₫")
    } finally {
      vi.useRealTimers()
    }
  })

  it("shows 'Tạm dừng' for multi-round paused campaigns with 0 remaining cap and propagates transient RPC errors while keeping metadata fail-closed", async () => {
    const baseHandler = state.anonHandler
    const pausedZeroCap = {
      ...defaultSponsorMatches()[1],
      id: "paused-zero-1",
      status: "paused" as const,
      remaining_cap_vnd: 0,
    }

    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [pausedZeroCap, { ...pausedZeroCap, id: "paused-zero-2" }] }
      }
      return baseHandler(call)
    }
    const pausedZeroDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(pausedZeroDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Tạm dừng")

    // Transient RPC error propagates instead of falsely returning 404; generateMetadata stays fail-closed
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return baseHandler(call)
    }
    await expect(EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toMatchObject({
      code: "57014",
    })
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.robots).toEqual({ index: false, follow: false })
  })

  it("propagates transient getMoneyTotals DB errors instead of showing false stopped state, while failing closed on a genuine null row (DOS/Give#1188)", async () => {
    const baseHandler = state.anonHandler

    // 1. Transient DB read error on public_campaigns propagates (no false "Đã kết thúc" / 0 ₫ remaining)
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return baseHandler(call)
    }
    await expect(EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toMatchObject({
      code: "57014",
    })
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.robots).toEqual({ index: false, follow: false })

    // 2. Genuine null row from public_campaigns still fails closed as stopped ("Đã kết thúc" & 0 ₫ remaining)
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return { data: null }
      }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [defaultSponsorMatches()[1]] }
      }
      return baseHandler(call)
    }
    const nullTotalsDoc = parseDoc(
      renderToStaticMarkup(await EmbedCsrImpactPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(nullTotalsDoc.querySelector("[data-csr-embed-status]")?.textContent?.trim()).toBe("Đã kết thúc")
    expect(nullTotalsDoc.querySelector("[data-csr-embed-remaining]")?.textContent?.trim()).toBe("0 ₫")
  })

  it("supports allowlisted theme and compact options while rejecting injected query strings", async () => {
    const compactDoc = parseDoc(
      renderToStaticMarkup(
        await EmbedCsrImpactPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ theme: "dark", compact: "1" }),
        })
      )
    )
    expect(compactDoc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("dark")
    expect(compactDoc.querySelector("h1")?.className).toContain("truncate")
    expect(compactDoc.querySelector("[data-csr-embed-verified]")?.textContent?.trim()).toBe("30.000.000 ₫")
    expect(compactDoc.querySelector("a[data-csr-embed-certificate-link]")?.getAttribute("href")).toBe(
      `https://give.vn/chien-dich/${SLUG}/doi-ung`
    )

    const injectedDoc = parseDoc(
      renderToStaticMarkup(
        await EmbedCsrImpactPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ theme: 'dark" style="background:red', compact: "yes" }),
        })
      )
    )
    expect(injectedDoc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("light")
    expect(injectedDoc.querySelector("article")?.getAttribute("style")).toBeNull()
  })
})
