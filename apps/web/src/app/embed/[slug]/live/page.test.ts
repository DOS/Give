// @vitest-environment happy-dom
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { buildLiveOverlayPayload } from "@/lib/live-overlay"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

import EmbedLiveOverlayError from "./error"
import { LiveOverlayClient } from "./LiveOverlayClient"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
}))

vi.mock("next/navigation", () => ({
  notFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  }),
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    if (token) throw new Error("embed/[slug]/live must NEVER pass a user token")
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    throw new Error("embed/[slug]/live must NEVER call dbService()")
  },
}))

const { default: EmbedLiveOverlayPage, generateMetadata } = await import("./page")

function campaignFixture(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: null,
    title: "Xây trường Bản Mây",
    summary: "Tóm tắt",
    story: "Chi tiết",
    beneficiary_name: null,
    beneficiary_relation: null,
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: "2026-11-01T00:00:00.000Z",
    ends_at: "2099-12-31T00:00:00.000Z",
    payment_window_days: 7,
    status: "live",
    prelaunch_public: false,
    submitted_at: null,
    approved_at: null,
    outcome_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-11T00:00:00.000Z",
    category: null,
    cover: null,
    ...overrides,
  }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  state.anonCalls.length = 0
  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture() }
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
    if (call.target === "public_statement") {
      return {
        data: [
          {
            id: "tx-1",
            direction: "in",
            asset: "VND",
            amount: 500_000,
            booked_at: "2027-01-01T11:55:00.000Z",
            booked_date_only: false,
            matched: true,
            donor_name: "Minh Anh",
            donor_anonymous: false,
            in_explanation: null,
            own_transfer_label: null,
            return_of: null,
          },
        ],
      }
    }
    if (call.target === "rpc:list_public_campaign_sponsor_matches") {
      return {
        data: [
          {
            id: "m-1",
            campaign_id: CAMPAIGN_ID,
            sponsor_name: "Doanh nghiệp Xanh",
            sponsor_tagline: null,
            sponsor_website_url: null,
            sponsor_logo_url: null,
            ratio_num: 1,
            ratio_den: 1,
            match_cap_vnd: 50_000_000,
            starts_at: "2026-11-01T00:00:00.000Z",
            ends_at: null,
            status: "active",
            eligible_community_vnd: 10_000_000,
            matched_commitment_vnd: 10_000_000,
            remaining_cap_vnd: 40_000_000,
            verified_amount_vnd: null,
            eligible_at_fulfillment_vnd: null,
            fulfilled_at: null,
            settlement_booked_at: null,
          },
        ],
      }
    }
    return undefined
  }
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("/embed/[slug]/live page & invariants (DOS/Give#1777)", () => {
  it("has NO loading.tsx at or above /embed/[slug]/live/ (#1547), zero raw palette classes, zero em-dashes, and zero lookbehinds", () => {
    expect(existsSync(resolve(__dirname, "./loading.tsx"))).toBe(false)
    expect(existsSync(resolve(__dirname, "../loading.tsx"))).toBe(false)
    expect(existsSync(resolve(__dirname, "../../loading.tsx"))).toBe(false)
    for (const file of ["page.tsx", "LiveOverlayClient.tsx", "error.tsx"]) {
      const src = readFileSync(resolve(__dirname, file), "utf8")
      expect(src, file).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
      expect(src, file).not.toContain("\u2014")
      expect(src, file).not.toMatch(/\(\?<[=!]/)
      expect(src, file).not.toContain("rounded-full")
    }
  })

  it("sets noindex/nofollow metadata and hides private campaigns", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(meta.robots).toEqual({ index: false, follow: false })
    expect(meta.title).toContain("Xây trường Bản Mây")

    state.anonHandler = () => ({ data: campaignFixture({ status: "draft" }) })
    const hidden = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(hidden.robots).toEqual({ index: false, follow: false })
    expect(hidden.title).toBe("Không tìm thấy")
  })

  it("renders transparent bar, light goal, and dark toast layouts cleanly with matching badge", async () => {
    const barHtml = renderToStaticMarkup(
      await EmbedLiveOverlayPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ theme: "transparent", layout: "bar", poll: "15" }),
      })
    )
    expect(barHtml).toContain('data-embed-theme="transparent"')
    expect(barHtml).toContain('data-live-overlay-layout="bar"')
    expect(barHtml).toContain('data-live-overlay-poll="15"')
    expect(barHtml).toContain("background-color:transparent")
    expect(barHtml).toContain("Đối ứng 1:1")
    expect(barHtml).toContain("Minh Anh")
    expect(barHtml).toContain("45.000.000")
    expect(barHtml).toContain("18 người ủng hộ")
    expect(barHtml).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)

    const goalHtml = renderToStaticMarkup(
      await EmbedLiveOverlayPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ theme: "light", layout: "goal", goal: "0" }),
      })
    )
    expect(goalHtml).toContain('data-embed-theme="light"')
    expect(goalHtml).toContain('data-live-overlay-layout="goal"')
    expect(goalHtml).not.toContain('role="progressbar"')

    const toastHtml = renderToStaticMarkup(
      await EmbedLiveOverlayPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ theme: "dark", layout: "toast" }),
      })
    )
    expect(toastHtml).toContain('data-embed-theme="dark"')
    expect(toastHtml).toContain('data-live-overlay-layout="toast"')
    expect(toastHtml).toContain("Minh Anh")
  })

  it.each<CampaignStatus>(["draft", "in_review", "approved", "suspended", "cancelled"])(
    "calls notFound() for non-public status %s",
    async (status) => {
      state.anonHandler = () => ({ data: campaignFixture({ status, prelaunch_public: true }) })
      await expect(EmbedLiveOverlayPage({ params: Promise.resolve({ slug: SLUG }) })).rejects.toThrow("NEXT_NOT_FOUND")
    }
  )
})

describe("LiveOverlayClient polling, visibility, errors, and reduced motion", () => {
  const initialPayload = buildLiveOverlayPayload({
    slug: SLUG,
    title: "Xây trường Bản Mây",
    type: "give",
    status: "live",
    asset: "VND",
    totalRaisedVnd: 10_000_000,
    goalAmountVnd: 100_000_000,
    donorCount: 5,
    updatedAt: "2027-01-01T12:00:00.000Z",
    recentDonationRows: [
      {
        id: "tx-1",
        direction: "in",
        asset: "VND",
        amount: 200_000,
        booked_at: "2027-01-01T11:59:00.000Z",
        booked_date_only: false,
        matched: true,
        donor_name: "Lan",
        donor_anonymous: false,
        in_explanation: null,
        own_transfer_label: null,
        return_of: null,
      },
      {
        id: "tx-2",
        direction: "in",
        asset: "VND",
        amount: 300_000,
        booked_at: "2027-01-01T11:58:00.000Z",
        booked_date_only: false,
        matched: true,
        donor_name: "Hùng",
        donor_anonymous: false,
        in_explanation: null,
        own_transfer_label: null,
        return_of: null,
      },
    ],
  })

  it("polls on schedule, updates UI on valid JSON, and fails silently on network errors", async () => {
    vi.useFakeTimers()
    const updatedPayload = { ...initialPayload, totalRaisedVnd: 25_000_000, donorCount: 9 }
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify(updatedPayload), { status: 200 }))
      .mockRejectedValueOnce(new Error("offline"))

    await act(async () => {
      root.render(
        createElement(LiveOverlayClient, {
          initialPayload,
          options: { theme: "transparent", layout: "bar", poll: 15, showGoal: true },
        })
      )
    })

    expect(container.textContent).toContain("10.000.000")
    expect(fetchSpy).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/embed/${SLUG}/live`,
      expect.objectContaining({ method: "GET", credentials: "omit" })
    )
    expect(container.textContent).toContain("25.000.000")
    expect(container.textContent).toContain("9 người ủng hộ")

    // Next poll fails silently without losing last valid state.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(container.textContent).toContain("25.000.000")
  })

  it("pauses polling when document.hidden is true and respects prefers-reduced-motion rotation", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }))

    const originalHidden = Object.getOwnPropertyDescriptor(document, "hidden")
    let hidden = false
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })

    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }))

    try {
      await act(async () => {
        root.render(
          createElement(LiveOverlayClient, {
            initialPayload,
            options: { theme: "dark", layout: "toast", poll: 15, showGoal: true },
          })
        )
      })

      // Reduced motion keeps ticker stationary instead of cycling.
      expect(container.textContent).toContain("Lan")
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })
      expect(container.textContent).toContain("Lan")

      // Hidden document skips polling; resuming after >= pollIntervalMs fetches immediately.
      hidden = true
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"))
        await vi.advanceTimersByTimeAsync(30_000)
      })
      expect(fetchSpy).not.toHaveBeenCalled()

      hidden = false
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"))
      })
      expect(fetchSpy).toHaveBeenCalledTimes(1)
    } finally {
      if (originalHidden) Object.defineProperty(document, "hidden", originalHidden)
      vi.unstubAllGlobals()
    }
  })

  it("clears overlay on authoritative 404, recovers on 200, and resets ticker label on new donation", async () => {
    vi.useFakeTimers()
    const newerPayload = {
      ...initialPayload,
      totalRaisedVnd: 15_000_000,
      recentDonations: [
        {
          id: "tx-3",
          displayName: "Thảo",
          amountVnd: 5_000_000,
          bookedAt: "2027-01-01T12:01:00.000Z",
          bookedDateOnly: false,
        },
        ...initialPayload.recentDonations,
      ],
    }

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "not_found" }), { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(newerPayload), { status: 200 }))

    await act(async () => {
      root.render(
        createElement(LiveOverlayClient, {
          initialPayload,
          options: { theme: "transparent", layout: "bar", poll: 15, showGoal: true },
        })
      )
    })

    expect(container.textContent).toContain("Mới nhất:")
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(container.textContent).toContain("Gần đây:")
    expect(container.textContent).toContain("Hùng")

    // 404 clears totals, donor names, and TRỰC TIẾP badge immediately.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(container.querySelector("[data-live-overlay-unavailable]")).not.toBeNull()
    expect(container.textContent).not.toContain("10.000.000")
    expect(container.textContent).not.toContain("TRỰC TIẾP")

    // Subsequent 200 restores overlay and resets ticker to newest donation.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(container.querySelector("[data-live-overlay-unavailable]")).toBeNull()
    expect(container.textContent).toContain("Mới nhất:")
    expect(container.textContent).toContain("Thảo")
    expect(container.textContent).toContain("15.000.000")
  })

  it("resets the 5s rotation timer when a new donation arrives mid-interval", async () => {
    vi.useFakeTimers()
    const newerPayload = {
      ...initialPayload,
      recentDonations: [
        {
          id: "tx-new",
          displayName: "Thảo",
          amountVnd: 1_000_000,
          bookedAt: "2027-01-01T12:01:00.000Z",
          bookedDateOnly: false,
        },
        ...initialPayload.recentDonations,
      ],
    }

    let resolveFetch!: (res: Response) => void
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      () =>
        new Promise<Response>((resolveFn) => {
          resolveFetch = resolveFn
        })
    )

    await act(async () => {
      root.render(
        createElement(LiveOverlayClient, {
          initialPayload,
          options: { theme: "transparent", layout: "toast", poll: 15, showGoal: true },
        })
      )
    })

    // Fire the 15s poll and delay its resolution 4s into a 5s rotation window (only 1s left on old timer).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(19_000)
    })
    await act(async () => {
      resolveFetch(new Response(JSON.stringify(newerPayload), { status: 200 }))
    })
    expect(container.textContent).toContain("Thảo")

    // Without resetting the interval, it would tick at +1s. With reset, Thảo stays visible through +4.5s.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_500)
    })
    expect(container.textContent).toContain("Thảo")

    // Once the full 5s completes, rotation advances to the next donation.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(container.textContent).toContain("Lan")
  })

  it("reschedules polling when the 10s timeout aborts strictly after fetch() resolves", async () => {
    vi.useFakeTimers()
    const secondPayload = { ...initialPayload, totalRaisedVnd: 30_000_000 }
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(async (_input, init) => {
        const signal = init?.signal
        return {
          status: 200,
          ok: true,
          json: () =>
            new Promise((resolveFn) => {
              signal?.addEventListener("abort", () => resolveFn(secondPayload), { once: true })
            }),
        } as unknown as Response
      })
      .mockResolvedValueOnce(new Response(JSON.stringify(secondPayload), { status: 200 }))

    await act(async () => {
      root.render(
        createElement(LiveOverlayClient, {
          initialPayload,
          options: { theme: "transparent", layout: "bar", poll: 15, showGoal: true },
        })
      )
    })

    // Fire the first poll at 15s; fetch() resolves immediately while json() waits until the 10s abort.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // At +10s, timeout aborts after fetch() resolved and the abort listener resolves json() without throwing.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    // Aborted timed-out response must NOT overwrite state yet.
    expect(container.textContent).toContain("10.000.000")

    // Polling MUST still reschedule and fire again 15s later (recovery without visibilitychange).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(container.textContent).toContain("30.000.000")
  })

  it("does not let a stale aborted request clear a newer request's 10s timeout", async () => {
    vi.useFakeTimers()
    const originalHidden = Object.getOwnPropertyDescriptor(document, "hidden")
    let hidden = false
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })

    let rejectA!: (err: unknown) => void
    let signalB: AbortSignal | undefined
    const recoveredPayload = { ...initialPayload, totalRaisedVnd: 40_000_000 }
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(
        () =>
          new Promise<Response>((_resolve, reject) => {
            rejectA = reject
          })
      )
      .mockImplementationOnce(
        (_input, init) =>
          new Promise<Response>((_resolve, reject) => {
            signalB = init?.signal ?? undefined
            signalB?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true })
          })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(recoveredPayload), { status: 200 }))

    try {
      await act(async () => {
        root.render(
          createElement(LiveOverlayClient, {
            initialPayload,
            options: { theme: "transparent", layout: "bar", poll: 15, showGoal: true },
          })
        )
      })

      // Start request A at 15s, then hide + show tab to abort A and start B before A settles.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000)
      })
      expect(fetchSpy).toHaveBeenCalledTimes(1)

      hidden = true
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"))
        await vi.advanceTimersByTimeAsync(15_000)
      })
      hidden = false
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"))
      })
      expect(fetchSpy).toHaveBeenCalledTimes(2)

      // Now settle stale request A; it MUST NOT cancel request B's 10s abort timeout.
      await act(async () => {
        rejectA(new DOMException("Aborted", "AbortError"))
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })
      expect(signalB?.aborted).toBe(true)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000)
      })
      expect(fetchSpy).toHaveBeenCalledTimes(3)
      expect(container.textContent).toContain("40.000.000")
    } finally {
      if (originalHidden) Object.defineProperty(document, "hidden", originalHidden)
    }
  })

  it("renders transparent auto-retrying error.tsx without leaking error details", async () => {
    vi.useFakeTimers()
    const retry = vi.fn()
    const reset = vi.fn()
    const secret = Object.assign(new Error("SECRET_LIVE_ERR"), { digest: "DIGEST_SECRET" })

    await act(async () => {
      root.render(createElement(EmbedLiveOverlayError, { error: secret, retry, reset }))
    })
    expect(container.querySelector("[data-live-overlay-error]")?.getAttribute("data-embed-theme")).toBe("transparent")
    expect(container.textContent).not.toContain("SECRET_LIVE_ERR")
    expect(container.textContent).not.toContain("DIGEST_SECRET")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
