// @vitest-environment happy-dom
/**
 * Unit, security-gate, and SSR/component tests for printable A4/A5 offline
 * fundraising posters & ambassador standees at `/chien-dich/[slug]/ap-phich`
 * (DOS/Give#430).
 */
import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import type { MoneyTotals } from "@/lib/statement"
import { encodeQrMatrix, type CampaignPosterData } from "@/lib/viral-sharing"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

import {
  buildPosterQrSvg,
  buildPrintablePosterModel,
  campaignPosterHref,
  isPrintablePosterEligible,
  parsePosterSize,
  posterBaseOrigin,
  posterPagePrintCss,
  posterShortUrl,
  qrMatrixToSvgPath,
} from "./campaign-poster"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN_ID = "55555555-5555-4555-8555-555555555555"
const SLUG = "xay-truong-ban-may"
const FUTURE_END = "2099-12-31T23:59:59.000Z"
const PAST_START = "2020-01-01T00:00:00.000Z"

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

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must never be called from /chien-dich/[slug]/ap-phich")
  },
}))

const { default: CampaignPosterPage, generateMetadata } = await import("@/app/chien-dich/[slug]/ap-phich/page")
const { default: CampaignPosterNotFound } = await import("@/app/chien-dich/[slug]/ap-phich/not-found")
const { PrintPosterButton } = await import("@/app/chien-dich/[slug]/ap-phich/PrintPosterButton")
const { QrPosterButton } = await import("@/components/QrPosterButton")

function campaignFixture(overrides: Partial<PublicCampaign> = {}): PublicCampaign {
  return {
    id: CAMPAIGN_ID,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Dựng lớp học kiên cố cho học sinh vùng cao.",
    story: "Câu chuyện.",
    beneficiary_name: "Điểm trường Bản Mây",
    beneficiary_relation: "Trường học thụ hưởng",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: PAST_START,
    ends_at: FUTURE_END,
    payment_window_days: 7,
    status: "live",
    submitted_at: "2026-09-25T00:00:00.000Z",
    approved_at: "2026-09-28T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-09-20T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
    ...overrides,
  }
}

function totalsFixture(overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: CAMPAIGN_ID,
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 55_000_000,
    disbursable_amount: 55_000_000,
    disbursed_amount: 10_000_000,
    refunded_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 42,
    other_in_amount: 5_000_000,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function totalsDbRow(overrides: Record<string, unknown> = {}) {
  const t = totalsFixture()
  return {
    id: t.campaign_id,
    type: t.type,
    asset: t.asset,
    goal_amount: t.goal_amount,
    pledged_amount: t.pledged_amount,
    paid_amount: t.paid_amount,
    disbursable_amount: t.disbursable_amount,
    disbursed_amount: t.disbursed_amount,
    refunded_amount: t.refunded_amount,
    unexplained_out_amount: t.unexplained_out_amount,
    unexplained_out_count: t.unexplained_out_count,
    supporters_count: t.supporters_count,
    other_in_amount: t.other_in_amount,
    refund_owed_amount: t.refund_owed_amount,
    backers_count: t.backers_count,
    payments_stopped_at: t.payments_stopped_at,
    payments_stopped_note: t.payments_stopped_note,
    own_transfer_amount: t.own_transfer_amount,
    ...overrides,
  }
}

function setupAnonDb({
  campaign = campaignFixture(),
  totals = totalsDbRow() as Record<string, unknown> | null,
  totalsError = null as { message: string } | null,
  organizer = {
    display_name: "Quỹ Bản Mây",
    kind: "organization",
    verification_status: "verified",
    handle: "ban-may",
  } as Record<string, unknown> | null,
  ambassador = null as { ref_code: string; display_name: string } | null,
  ambassadorError = null as { message: string } | null,
} = {}) {
  state.anonHandler = (call) => {
    if (call.target === "campaigns") {
      return { data: campaign, error: null }
    }
    if (call.target === "public_campaigns") {
      if (totalsError) return { data: null, error: totalsError }
      return { data: totals, error: null }
    }
    if (call.target === "rpc:public_organizer") {
      return { data: organizer ? [organizer] : [], error: null }
    }
    if (call.target === "rpc:public_ambassador_ref") {
      if (ambassadorError) return { data: null, error: ambassadorError }
      return { data: ambassador ? [ambassador] : [], error: null }
    }
    return { data: null, error: null }
  }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
  state.anonCalls = []
  state.dbAsTokens = []
  state.dbServiceCalls = 0
  setupAnonDb()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("campaign-poster pure helpers (DOS/Give#430)", () => {
  it("parses ?size= fail-open with A4 default and A5 support", () => {
    expect(parsePosterSize(undefined)).toBe("a4")
    expect(parsePosterSize(null)).toBe("a4")
    expect(parsePosterSize("")).toBe("a4")
    expect(parsePosterSize("a4")).toBe("a4")
    expect(parsePosterSize("A4")).toBe("a4")
    expect(parsePosterSize("a5")).toBe("a5")
    expect(parsePosterSize("  A5  ")).toBe("a5")
    expect(parsePosterSize(["a5", "a4"])).toBe("a5")
    expect(parsePosterSize("letter")).toBe("a4")
    expect(parsePosterSize("a3")).toBe("a4")
    expect(parsePosterSize(123)).toBe("a4")
  })

  it("builds clean poster hrefs and drops invalid ref codes", () => {
    expect(campaignPosterHref(SLUG)).toBe(`/chien-dich/${SLUG}/ap-phich`)
    expect(campaignPosterHref(SLUG, { size: "a4" })).toBe(`/chien-dich/${SLUG}/ap-phich`)
    expect(campaignPosterHref(SLUG, { size: "a5" })).toBe(`/chien-dich/${SLUG}/ap-phich?size=a5`)
    expect(campaignPosterHref(SLUG, { size: "a5", refCode: "MINH2026" })).toBe(
      `/chien-dich/${SLUG}/ap-phich?ref=minh2026&size=a5`
    )
    expect(campaignPosterHref(SLUG, { size: "a4", refCode: "minh2026" })).toBe(
      `/chien-dich/${SLUG}/ap-phich?ref=minh2026`
    )
    expect(campaignPosterHref(SLUG, { size: "a5", refCode: "<script>alert(1)</script>" })).toBe(
      `/chien-dich/${SLUG}/ap-phich?size=a5`
    )
  })

  it("normalizes origin safely and formats short URLs", () => {
    expect(posterBaseOrigin(undefined)).toBe("https://give.vn")
    expect(posterBaseOrigin("https://give.vn/")).toBe("https://give.vn")
    expect(posterBaseOrigin("http://localhost:3000/foo")).toBe("http://localhost:3000")
    expect(posterBaseOrigin("javascript:alert(1)")).toBe("https://give.vn")
    expect(posterShortUrl("https://give.vn", `/chien-dich/${SLUG}?ref=minh2026`)).toBe(
      `give.vn/chien-dich/${SLUG}?ref=minh2026`
    )
    expect(posterShortUrl(undefined, `/chien-dich/${SLUG}/sao-ke`)).toBe(`give.vn/chien-dich/${SLUG}/sao-ke`)
  })

  it("run-length encodes QR matrices into crisp SVG path commands", () => {
    const synthetic = {
      size: 3,
      bits: ["110", "010", "101"].join(""),
    }
    expect(qrMatrixToSvgPath(synthetic)).toBe("M0 0h2v1h-2zM1 1h1v1h-1zM0 2h1v1h-1zM2 2h1v1h-1z")
    expect(qrMatrixToSvgPath({ size: 0, bits: "" })).toBe("")
    expect(qrMatrixToSvgPath({ size: 3, bits: "10" })).toBe("")

    const qr = buildPosterQrSvg("https://give.vn", `/chien-dich/${SLUG}`)
    expect(qr.url).toBe(`https://give.vn/chien-dich/${SLUG}`)
    expect(qr.shortUrl).toBe(`give.vn/chien-dich/${SLUG}`)
    expect(qr.size).toBeGreaterThanOrEqual(29)
    expect(qr.path.length).toBeGreaterThan(20)
    // Quiet zone (4 modules) means row 0..3 never start a dark run.
    expect(qr.path).not.toMatch(/M\d+ [0-3]h/)
  })

  it("generates scoped @page CSS for A4 and A5 without referencing .card", () => {
    const a4Css = posterPagePrintCss("a4")
    const a5Css = posterPagePrintCss("a5")
    expect(a4Css).toContain("@page { size: A4 portrait; margin: 10mm; }")
    expect(a5Css).toContain("@page { size: A5 portrait; margin: 8mm; }")
    expect(a4Css).toContain("[data-printable-poster]")
    expect(a4Css).not.toContain(".card")
    expect(a5Css).not.toContain(".card")
  })

  it("enforces strict public-live safety gate (status, totals, payments_stopped_at, dates)", () => {
    const now = new Date("2026-12-09T00:00:00.000Z")
    const live = campaignFixture({ starts_at: "2026-11-01T00:00:00.000Z", ends_at: "2026-12-31T00:00:00.000Z" })
    const totals = totalsFixture()

    expect(isPrintablePosterEligible(live, totals, now)).toBe(true)
    expect(isPrintablePosterEligible({ ...live, ends_at: null }, totals, now)).toBe(true)

    // Missing totals fails closed.
    expect(isPrintablePosterEligible(live, null, now)).toBe(false)
    expect(isPrintablePosterEligible(null, totals, now)).toBe(false)

    // Non-live statuses are all rejected.
    const blockedStatuses: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "settling",
      "succeeded",
      "failed",
      "closed",
      "suspended",
      "cancelled",
    ]
    for (const status of blockedStatuses) {
      expect(isPrintablePosterEligible({ ...live, status }, totals, now)).toBe(false)
    }

    // Halted payments on campaign or totals are rejected.
    expect(isPrintablePosterEligible({ ...live, payments_stopped_at: "2026-12-08T00:00:00.000Z" }, totals, now)).toBe(
      false
    )
    expect(isPrintablePosterEligible(live, { ...totals, payments_stopped_at: "2026-12-08T00:00:00.000Z" }, now)).toBe(
      false
    )

    // Future starts_at or expired ends_at are rejected.
    expect(isPrintablePosterEligible({ ...live, starts_at: "2026-12-10T00:00:00.000Z" }, totals, now)).toBe(false)
    expect(isPrintablePosterEligible({ ...live, ends_at: "2026-12-08T23:59:59.000Z" }, totals, now)).toBe(false)
  })

  it("builds printable model with ambassador attribution, honest raised math, and dual non-VietQR URLs", () => {
    const now = new Date("2026-12-09T01:15:00.000Z")
    const model = buildPrintablePosterModel({
      campaign: campaignFixture({ starts_at: "2026-11-01T00:00:00.000Z", ends_at: "2026-12-20T00:00:00.000Z" }),
      totals: totalsFixture({ paid_amount: 55_000_000, other_in_amount: 5_000_000, supporters_count: 42 }),
      organizer: { display_name: "Quỹ Bản Mây", verification_status: "verified" },
      ambassador: { ref_code: "MINH2026", display_name: "Nguyễn Minh" },
      size: "a5",
      origin: "https://give.vn",
      now,
    })!

    expect(model).not.toBeNull()
    expect(model.size).toBe("a5")
    // Honest raised excludes other_in_amount: 55M - 5M = 50M (50%).
    expect(model.raised).toBe(50_000_000)
    expect(model.raisedText).toBe(formatVnd(50_000_000))
    expect(model.percent).toBe(50)
    expect(model.supportersText).toBe("42 người ủng hộ")
    expect(model.organizerVerified).toBe(true)
    expect(model.verifiedStatementBadge).toBe("Sao kê đối chiếu ngân hàng")
    expect(model.ambassador).toEqual({ refCode: "minh2026", displayName: "Nguyễn Minh" })
    expect(model.primaryQr.url).toBe(`https://give.vn/chien-dich/${SLUG}?ref=minh2026`)
    expect(model.statementQr.url).toBe(`https://give.vn/chien-dich/${SLUG}/sao-ke`)
    expect(model.primaryQr.url).not.toContain("000201")
    expect(model.statementQr.url).not.toContain("ref=")
    expect(model.sizeHrefs).toEqual({
      a4: `/chien-dich/${SLUG}/ap-phich?ref=minh2026`,
      a5: `/chien-dich/${SLUG}/ap-phich?ref=minh2026&size=a5`,
    })
    expect(model.backHref).toBe(`/chien-dich/${SLUG}?ref=minh2026`)
    expect(model.snapshotAtText).toContain("09/12/2026")
  })

  it("supports back campaigns and respects display_options flags", () => {
    const now = new Date("2026-12-09T01:15:00.000Z")
    const model = buildPrintablePosterModel({
      campaign: campaignFixture({
        type: "back",
        funding_model: "all_or_nothing",
        display_options: { progress_bar: false, backers_count: false, time_remaining: false },
      }),
      totals: totalsFixture({ type: "back", pledged_amount: 75_000_000, backers_count: 19 }),
      organizer: null,
      ambassador: { ref_code: "bad-ref!", display_name: "Hacker" },
      now,
    })!

    expect(model.raisedLabel).toBe("Đã cam kết")
    expect(model.raised).toBe(75_000_000)
    expect(model.showProgressBar).toBe(false)
    expect(model.supportersText).toBeNull()
    expect(model.timeRemainingText).toBeNull()
    expect(model.ambassador).toBeNull()
    expect(model.primaryQr.url).toBe(`https://give.vn/chien-dich/${SLUG}`)
  })
})

describe("/chien-dich/[slug]/ap-phich SSR page & security gates (DOS/Give#430)", () => {
  it("renders A4 poster with strictly anonymous dbAs(), two crisp vector SVG QRs, no .card, and no raw bank info", async () => {
    const element = await CampaignPosterPage({
      params: Promise.resolve({ slug: SLUG }),
      searchParams: Promise.resolve({}),
    })
    const html = renderToStaticMarkup(element)

    expect(state.dbServiceCalls).toBe(0)
    expect(state.dbAsTokens.length).toBeGreaterThan(0)
    expect(state.dbAsTokens.every((t) => t === undefined)).toBe(true)

    const win = new Window()
    win.document.body.innerHTML = html

    const poster = win.document.querySelector("[data-printable-poster]")!
    expect(poster).not.toBeNull()
    expect(poster.getAttribute("data-poster-size")).toBe("a4")
    expect(poster.className).not.toContain("card")
    expect(poster.querySelector(".card")).toBeNull()

    const svgs = [...poster.querySelectorAll('svg[shape-rendering="crispEdges"]')]
    expect(svgs).toHaveLength(2)
    expect(svgs[0]!.querySelector("path")?.getAttribute("d")?.length).toBeGreaterThan(20)
    expect(svgs[1]!.querySelector("path")?.getAttribute("d")?.length).toBeGreaterThan(20)

    expect(html).toContain("@page { size: A4 portrait; margin: 10mm; }")
    expect(html).toContain("Xây trường Bản Mây")
    expect(html).toContain("Quỹ Bản Mây")
    expect(html).toContain("Đã xác minh")
    expect(html).toContain("Sao kê đối chiếu ngân hàng")
    expect(html).toContain("Cập nhật lúc")
    expect(html).toContain("GV…")
    expect(html).toContain("Nghị định 93/2021/NĐ-CP")
    expect(html).toContain(`give.vn/chien-dich/${SLUG}/sao-ke`)
    expect(html).not.toContain("000201")
    expect(poster.querySelector("[data-ambassador-attribution]")).toBeNull()
  })

  it("renders A5 layout and validated ?ref= ambassador attribution cleanly", async () => {
    setupAnonDb({
      ambassador: { ref_code: "minh2026", display_name: "Nguyễn Minh" },
    })

    const element = await CampaignPosterPage({
      params: Promise.resolve({ slug: SLUG }),
      searchParams: Promise.resolve({ size: "a5", ref: "MINH2026" }),
    })
    const html = renderToStaticMarkup(element)

    expect(html).toContain("@page { size: A5 portrait; margin: 8mm; }")
    expect(html).toContain('data-poster-size="a5"')
    expect(html).toContain("Kêu gọi đồng hành qua đại sứ: Nguyễn Minh")
    expect(html).toContain(`give.vn/chien-dich/${SLUG}?ref=minh2026`)
    expect(html).toContain(`/chien-dich/${SLUG}/ap-phich?ref=minh2026`)
    expect(html).toContain(`/chien-dich/${SLUG}/ap-phich?ref=minh2026&amp;size=a5`)
  })

  it("fails open on malformed, unknown, or errored ?ref= without reflecting unvalidated input", async () => {
    // 1. Malformed ref skips RPC and is never reflected
    const malformed = "<script>alert(1)</script>"
    const el1 = await CampaignPosterPage({
      params: Promise.resolve({ slug: SLUG }),
      searchParams: Promise.resolve({ ref: malformed }),
    })
    const html1 = renderToStaticMarkup(el1)
    expect(html1).not.toContain(malformed)
    expect(html1).not.toContain("alert(1)")
    expect(html1).not.toContain("data-ambassador-attribution")
    expect(state.anonCalls.some((c) => c.target === "rpc:public_ambassador_ref")).toBe(false)

    // 2. Syntactically valid but unknown ref queries RPC, gets empty, fails open without reflection
    state.anonCalls = []
    setupAnonDb({ ambassador: null })
    const el2 = await CampaignPosterPage({
      params: Promise.resolve({ slug: SLUG }),
      searchParams: Promise.resolve({ ref: "unknown99" }),
    })
    const html2 = renderToStaticMarkup(el2)
    expect(state.anonCalls.some((c) => c.target === "rpc:public_ambassador_ref")).toBe(true)
    expect(html2).not.toContain("unknown99")
    expect(html2).not.toContain("data-ambassador-attribution")

    // 3. RPC error fails open cleanly
    setupAnonDb({ ambassadorError: { message: "transient rpc failure" } })
    const el3 = await CampaignPosterPage({
      params: Promise.resolve({ slug: SLUG }),
      searchParams: Promise.resolve({ ref: "valid1234" }),
    })
    const html3 = renderToStaticMarkup(el3)
    expect(html3).toContain("Xây trường Bản Mây")
    expect(html3).not.toContain("valid1234")
  })

  it("returns 404 for invalid slugs, non-live statuses, payments_stopped_at, or failed/missing totals", async () => {
    // Invalid slug
    await expect(
      CampaignPosterPage({ params: Promise.resolve({ slug: "../bad" }), searchParams: Promise.resolve({}) })
    ).rejects.toThrow("NEXT_NOT_FOUND")
    expect(state.anonCalls).toHaveLength(0)

    // Non-live statuses
    for (const status of ["draft", "approved", "closed", "suspended", "cancelled", "succeeded"] as const) {
      setupAnonDb({ campaign: campaignFixture({ status }) })
      await expect(
        CampaignPosterPage({ params: Promise.resolve({ slug: SLUG }), searchParams: Promise.resolve({}) })
      ).rejects.toThrow("NEXT_NOT_FOUND")
    }

    // payments_stopped_at != null on totals
    setupAnonDb({ totals: totalsDbRow({ payments_stopped_at: "2026-12-08T10:00:00.000Z" }) })
    await expect(
      CampaignPosterPage({ params: Promise.resolve({ slug: SLUG }), searchParams: Promise.resolve({}) })
    ).rejects.toThrow("NEXT_NOT_FOUND")

    // Missing totals (null) fails closed
    setupAnonDb({ totals: null })
    await expect(
      CampaignPosterPage({ params: Promise.resolve({ slug: SLUG }), searchParams: Promise.resolve({}) })
    ).rejects.toThrow("NEXT_NOT_FOUND")

    // Totals query error fails closed
    setupAnonDb({ totalsError: { message: "db timeout" } })
    await expect(
      CampaignPosterPage({ params: Promise.resolve({ slug: SLUG }), searchParams: Promise.resolve({}) })
    ).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("sets robots noindex/follow and hides ineligible campaign titles in generateMetadata", async () => {
    const liveMeta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(liveMeta.title).toBe("Bản in poster: Xây trường Bản Mây")
    expect(liveMeta.robots).toEqual({ index: false, follow: true })
    expect(liveMeta.alternates?.canonical).toBe(`/chien-dich/${SLUG}/ap-phich`)

    setupAnonDb({ campaign: campaignFixture({ status: "draft", title: "Chiến dịch mật" }) })
    const draftMeta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })
    expect(draftMeta.title).toBe("Không tìm thấy")
    expect(draftMeta.robots).toEqual({ index: false, follow: true })
    expect(JSON.stringify(draftMeta)).not.toContain("Chiến dịch mật")
  })
})

describe("Poster UI components & QrPosterButton link (DOS/Give#430)", () => {
  it("triggers window.print() from PrintPosterButton for A4 and A5", () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true })
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    try {
      act(() => {
        root.render(createElement(PrintPosterButton, { size: "a4" }))
      })
      const btn = container.querySelector<HTMLButtonElement>("button")!
      expect(btn.textContent).toContain("In / Lưu PDF (A4)")
      act(() => btn.click())
      expect(printSpy).toHaveBeenCalledTimes(1)

      act(() => {
        root.render(createElement(PrintPosterButton, { size: "a5" }))
      })
      expect(btn.textContent).toContain("In / Lưu PDF (A5)")
    } finally {
      act(() => root.unmount())
      container.remove()
    }
  })

  it("renders CampaignPosterNotFound with clear copy and discovery CTA", () => {
    const html = renderToStaticMarkup(createElement(CampaignPosterNotFound))
    expect(html).toContain("Không tìm thấy bản in poster")
    expect(html).toContain("/chien-dich")
  })

  it("includes 'Mở bản in A4 sự kiện' link inside QrPosterButton modal", async () => {
    const mockCtx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "top",
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 50 })),
    }
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => mockCtx as unknown as CanvasRenderingContext2D
    )

    const posterData: CampaignPosterData = {
      campaignId: CAMPAIGN_ID,
      slug: SLUG,
      path: `/chien-dich/${SLUG}`,
      origin: "https://give.vn",
      type: "give",
      typeBadge: "Từ thiện",
      title: "Xây trường Bản Mây",
      organizerName: "Quỹ Bản Mây",
      organizerVerified: true,
      raisedLabel: "Đã nhận",
      raisedText: "50.000.000 ₫",
      goalText: "Mục tiêu 100.000.000 ₫",
      percent: 50,
      showProgressBar: true,
      verifiedStatementBadge: "Sao kê đối chiếu ngân hàng",
      vietQr: {
        qr: encodeQrMatrix(
          "00020101021138540010A00000072701240006970436011001234567890208QRIBFTTA53037045802VN6304ABCD"
        ),
        bankName: "Vietcombank",
        maskedAccount: "•••• 6789",
      },
    }

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    try {
      act(() => {
        root.render(createElement(QrPosterButton, { data: posterData }))
      })
      await act(async () => {
        container.querySelector<HTMLButtonElement>("button")!.click()
      })
      const start = Date.now()
      while (!document.querySelector('[role="dialog"]')) {
        if (Date.now() - start > 5000) {
          throw new Error("Timed out waiting for lazy QrPosterModal chunk")
        }
        await act(async () => {
          await new Promise((resolveFn) => setTimeout(resolveFn, 10))
        })
      }
      const dialog = document.querySelector('[role="dialog"]')!
      const printLink = dialog.querySelector<HTMLAnchorElement>(`a[href="/chien-dich/${SLUG}/ap-phich"]`)
      expect(printLink).not.toBeNull()
      expect(printLink!.textContent).toContain("Mở bản in A4 sự kiện")
    } finally {
      act(() => root.unmount())
      container.remove()
    }
  })
})
