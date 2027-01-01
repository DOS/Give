// @vitest-environment happy-dom
import { Writable } from "node:stream"

import { Window } from "happy-dom"
import { createElement, type ReactNode } from "react"
import { renderToPipeableStream } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { formatVnd } from "@/lib/format"
import { PLAN_CONTRIBUTIONS_MAX_ROWS } from "@/lib/monthly-plans-hub"
import { NEW_CODE_EVERY_MONTH, PLAN_ANONYMITY_WARNING, PLAN_ENDED_REASON_LABELS } from "@/lib/plans"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMP_LIVE = "22222222-2222-4222-8222-222222222221"
const CAMP_SUSP = "22222222-2222-4222-8222-222222222222"
const PLAN_ACTIVE = "44444444-4444-4444-8444-444444444441"
const PLAN_ENDED = "44444444-4444-4444-8444-444444444442"
// 10:00 on 20/11/2026 in Vietnam (UTC+07:00)
const NOW = new Date("2026-11-20T03:00:00.000Z")

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)

const requireSessionMock = vi.hoisted(() =>
  vi.fn(async () => ({
    user: { id: USER, email: "donor@example.vn", name: "Minh" },
    accessToken: "donor-jwt",
  }))
)

vi.mock("next/navigation", () => ({ redirect: redirectMock }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))
vi.mock("@/lib/auth/session", () => ({ requireSession: requireSessionMock }))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must NEVER be called in /quan-ly/dinh-ky")
  },
}))
vi.mock("../_components/MePage", () => ({
  MePage: ({ section, children }: { section: string; children: ReactNode }) =>
    createElement("main", { "data-section": section }, children),
}))
vi.mock("../dong-gop/actions", () => ({
  updatePlan: vi.fn(async () => ({ ok: true, message: "ok" })),
  cancelPlan: vi.fn(async () => ({ ok: true, message: "ok" })),
}))

const { default: MyMonthlyPlansPage, metadata } = await import("./page")

function renderAsync(node: ReactNode): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = ""
    let failed = false
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        html += chunk.toString()
        callback()
      },
    })
    const { pipe, abort } = renderToPipeableStream(node, {
      onAllReady() {
        if (!failed) pipe(sink)
      },
      onError(error) {
        failed = true
        abort()
        reject(error)
      },
    })
    sink.on("finish", () => {
      if (!failed) resolve(html)
    })
    sink.on("error", reject)
  })
}

async function render(params?: Record<string, string | string[] | undefined>) {
  const html = await renderAsync(
    await (params ? MyMonthlyPlansPage({ searchParams: Promise.resolve(params) }) : MyMonthlyPlansPage())
  )
  const win = new Window()
  win.document.body.innerHTML = html
  return { html, doc: win.document }
}

const liveCampaign = {
  slug: "bua-trua-cho-em",
  title: "Bữa trưa cho em",
  status: "live",
  ends_at: "2027-06-30T17:00:00.000Z",
}

const suspendedCampaign = {
  slug: "chien-dich-tam-dung",
  title: "Chiến dịch tạm dừng",
  status: "suspended",
  ends_at: "2027-06-30T17:00:00.000Z",
}

function makePlan(overrides: Record<string, unknown> = {}) {
  return {
    id: PLAN_ACTIVE,
    campaign_id: CAMP_LIVE,
    amount: 200_000,
    day_of_month: 5,
    status: "active",
    ended_reason: null,
    next_period: "2026-12-01",
    created_at: "2026-09-05T01:00:00.000Z",
    ended_at: null,
    campaign: liveCampaign,
    ...overrides,
  }
}

function makeContribution(overrides: Record<string, unknown> = {}) {
  return {
    id: "33333333-3333-4333-8333-333333333331",
    kind: "donation",
    campaign_id: CAMP_LIVE,
    reference_code: "GVPLAN111",
    intended_amount: 200_000,
    received_amount: 0,
    status: "awaiting_transfer",
    is_anonymous: false,
    created_at: "2026-11-05T01:00:00.000Z",
    plan_id: PLAN_ACTIVE,
    plan_period: "2026-11-01",
    campaign: { slug: liveCampaign.slug, title: liveCampaign.title, status: liveCampaign.status },
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(NOW)
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = () => ({ data: [] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("MyMonthlyPlansPage (/quan-ly/dinh-ky, DOS/Give#444)", () => {
  it("exports non-indexed metadata (noindex, nofollow)", () => {
    expect(metadata).toEqual({
      title: "Ủng hộ hằng tháng",
      robots: { index: false, follow: false },
    })
  })

  it.each(["PGRST301", "PGRST303"])(
    "redirects expired/rejected JWT (%s) cleanly to login preserving safe return_path",
    async (code) => {
      state.handler = () => ({ error: { code, message: "JWT rejected" } })
      await expect(MyMonthlyPlansPage({ searchParams: Promise.resolve({ status: "active" }) })).rejects.toThrow(
        `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent("/quan-ly/dinh-ky?status=active")}`
      )
      expect(redirectMock).toHaveBeenCalledWith(
        `/auth/login?return_path=${encodeURIComponent("/quan-ly/dinh-ky?status=active")}`
      )
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it("sanitizes unsafe ?status= values before passing return_path to requireSession", async () => {
    await render({ status: "https://evil.test/phish" })
    expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/dinh-ky")
  })

  it("renders honest VND summary, 30-day schedule with VietQR CTA, Decree 93 copy, inline controls, and per-plan timeline using dbAs ONLY", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") {
        return {
          data: [
            makePlan(),
            makePlan({
              id: PLAN_ENDED,
              campaign_id: CAMP_SUSP,
              amount: 500_000,
              status: "ended",
              ended_reason: "donor_cancelled",
              ended_at: "2026-10-20T00:00:00.000Z",
              campaign: suspendedCampaign,
            }),
          ],
        }
      }
      if (call.target === "contributions") {
        return {
          data: [
            makeContribution({
              id: "c-nov",
              reference_code: "GVNOV2026",
              status: "awaiting_transfer",
              intended_amount: 200_000,
              received_amount: 0,
              plan_period: "2026-11-01",
            }),
            makeContribution({
              id: "c-oct",
              reference_code: "GVOCT2026",
              status: "received",
              intended_amount: 200_000,
              received_amount: 200_000,
              plan_period: "2026-10-01",
              created_at: "2026-10-05T01:00:00.000Z",
            }),
            makeContribution({
              id: "c-sep",
              reference_code: "GVSEP2026",
              status: "expired",
              intended_amount: 200_000,
              received_amount: 0,
              plan_period: "2026-09-01",
              created_at: "2026-09-05T01:00:00.000Z",
            }),
            makeContribution({
              id: "c-ended-received",
              plan_id: PLAN_ENDED,
              campaign_id: CAMP_SUSP,
              reference_code: "GVEND2026",
              status: "received",
              intended_amount: 500_000,
              received_amount: 500_000,
              plan_period: "2026-10-01",
              created_at: "2026-10-02T01:00:00.000Z",
              campaign: { slug: suspendedCampaign.slug, title: suspendedCampaign.title, status: "suspended" },
            }),
          ],
        }
      }
      return { data: [] }
    }

    const { html, doc } = await render()

    // Strict caller-authenticated dbAs ONLY & explicit zero-PII columns
    expect(state.dbServiceCalls).toBe(0)
    expect(state.tokens).toEqual(["donor-jwt"])
    const plansCall = state.calls.find((c) => c.target === "donation_plans")!
    expect(plansCall.ops).toContainEqual(["eq", "contributor_user_id", USER])
    const contribCall = state.calls.find((c) => c.target === "contributions")!
    expect(contribCall.ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(contribCall.ops).toContainEqual(["not", "plan_id", "is", null])
    const selectCols = String(op(contribCall, "select")?.[0] ?? "")
    expect(selectCols).not.toContain("*")
    for (const pii of ["shipping_address", "guest_email", "guest_name", "status_token_hash"]) {
      expect(selectCols).not.toContain(pii)
    }

    // Decree 93 Art. 4.3 voluntary copy + required notices
    expect(html).toContain(NEW_CODE_EVERY_MONTH)
    expect(html).toContain(PLAN_ANONYMITY_WARNING)
    const lowerHtml = html.toLowerCase()
    for (const forbidden of ["quá hạn", "nợ", "overdue", "owed", "còn thiếu", "tự trừ"]) {
      expect(lowerHtml).not.toContain(forbidden)
    }

    // Honest VND summary: active intention = 200k; lifetime confirmed = 200k + 500k = 700k (NOT 1,100k!)
    const summarySection = doc.querySelector('section[aria-labelledby="plans-summary-heading"]')!
    expect(summarySection.textContent).toContain(formatVnd(200_000))
    expect(summarySection.textContent).toContain(formatVnd(700_000))
    expect(summarySection.textContent).toContain("2 kỳ đã khớp sao kê ngân hàng")

    // 30-day upcoming reminder schedule: Nov payable_now VietQR + 1-tap CopyButton + Dec 05 scheduled
    const scheduleSection = doc.querySelector('section[aria-labelledby="upcoming-reminders-heading"]')!
    expect(scheduleSection.querySelector('a[href="/donations/GVNOV2026"]')?.textContent).toContain("Mở mã VietQR")
    const scheduleCopyBtn = [...scheduleSection.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("mã ủng hộ GVNOV2026")
    )
    expect(scheduleCopyBtn).toBeDefined()
    expect(scheduleCopyBtn?.getAttribute("class")).toContain("min-h-11")
    expect(scheduleSection.textContent).toContain("Tháng 12/2026 · Ngày 05/12/2026")
    expect(scheduleSection.textContent).toContain("Còn 15 ngày")

    // Public statement link strictly gated on isPublicStatus + SLUG_PATTERN
    expect(doc.querySelector('a[href="/chien-dich/bua-trua-cho-em/sao-ke"]')?.textContent).toContain("Sao kê công khai")
    expect(doc.querySelector('a[href="/chien-dich/chien-dich-tam-dung/sao-ke"]')).toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/chien-dich-tam-dung"]')).toBeNull()

    // Inline edit & stop controls on active plan, absent on ended plan
    const listSection = doc.querySelector('section[aria-labelledby="plans-list-heading"]')!
    const planCards = [...listSection.querySelectorAll("ul.card > li")]
    expect(planCards).toHaveLength(2)
    expect(planCards[0].querySelector('input[name="amount"]')?.getAttribute("value")).toBe("200.000")
    expect(planCards[0].textContent).toContain("Dừng ủng hộ hằng tháng")
    expect(planCards[0].textContent).toContain("GVNOV2026")
    expect(planCards[0].textContent).toContain("GVOCT2026")
    expect(planCards[0].textContent).toContain("GVSEP2026")

    // Give v89D: HistoryRow CopyButton (min-h-11), "Xem biên nhận", and fail-closed ?q= "Đối chiếu sao kê"
    const activeHistoryRows = [...planCards[0].querySelectorAll("ol > li")]
    expect(activeHistoryRows).toHaveLength(3)

    // Payable awaiting_transfer row: CopyButton + "Mở mã VietQR", NO ?filter=in&q= statement link
    const novRow = activeHistoryRows.find((li) => li.textContent?.includes("GVNOV2026"))!
    const novCopy = [...novRow.querySelectorAll("button")].find((b) => b.textContent?.includes("mã ủng hộ GVNOV2026"))
    expect(novCopy?.getAttribute("class")).toContain("min-h-11")
    expect(novRow.querySelector('a[href="/donations/GVNOV2026"]')?.textContent).toBe("Mở mã VietQR")
    expect(novRow.querySelector('a[href*="?filter=in&q="]')).toBeNull()
    expect(novRow.querySelector('a[href*="?q="]')).toBeNull()

    // Confirmed (received) row on public campaign: CopyButton + "Xem biên nhận" + "Đối chiếu sao kê" (?filter=in&q=GVOCT2026)
    const octRow = activeHistoryRows.find((li) => li.textContent?.includes("GVOCT2026"))!
    const octCopy = [...octRow.querySelectorAll("button")].find((b) => b.textContent?.includes("mã ủng hộ GVOCT2026"))
    expect(octCopy?.getAttribute("class")).toContain("min-h-11")
    const octReceipt = octRow.querySelector('a[href="/donations/GVOCT2026"]')
    expect(octReceipt?.textContent).toBe("Xem biên nhận")
    expect(octReceipt?.getAttribute("class")).toContain("min-h-11")
    const octStatement = octRow.querySelector('a[href="/chien-dich/bua-trua-cho-em/sao-ke?q=GVOCT2026"]')
    expect(octStatement?.textContent).toBe("Đối chiếu sao kê")
    expect(octStatement?.getAttribute("class")).toContain("min-h-11")

    // Expired row on public campaign: CopyButton + "Xem chi tiết", NEVER leaks ?filter=in&q=
    const sepRow = activeHistoryRows.find((li) => li.textContent?.includes("GVSEP2026"))!
    const sepCopy = [...sepRow.querySelectorAll("button")].find((b) => b.textContent?.includes("mã ủng hộ GVSEP2026"))
    expect(sepCopy?.getAttribute("class")).toContain("min-h-11")
    expect(sepRow.querySelector('a[href="/donations/GVSEP2026"]')?.textContent).toBe("Xem chi tiết")
    expect(sepRow.querySelector('a[href*="?filter=in&q="]')).toBeNull()
    expect(sepRow.querySelector('a[href*="?q="]')).toBeNull()

    // Confirmed (received) row on non-public (suspended) campaign: "Xem biên nhận" + CopyButton, NO statement link
    const endedHistoryRows = [...planCards[1].querySelectorAll("ol > li")]
    expect(endedHistoryRows).toHaveLength(1)
    const endedRow = endedHistoryRows[0]
    const endedCopy = [...endedRow.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("mã ủng hộ GVEND2026")
    )
    expect(endedCopy?.getAttribute("class")).toContain("min-h-11")
    expect(endedRow.querySelector('a[href="/donations/GVEND2026"]')?.textContent).toBe("Xem biên nhận")
    expect(endedRow.querySelector('a[href*="/sao-ke"]')).toBeNull()
    expect(endedRow.querySelector('a[href*="?q="]')).toBeNull()

    // Global leak check: unpaid/expired/non-public codes never appear in any ?q= link
    expect(doc.querySelector('a[href*="?q=GVNOV2026"]')).toBeNull()
    expect(doc.querySelector('a[href*="?q=GVSEP2026"]')).toBeNull()
    expect(doc.querySelector('a[href*="?q=GVEND2026"]')).toBeNull()

    expect(planCards[1].textContent).toContain(PLAN_ENDED_REASON_LABELS.donor_cancelled)
    expect(planCards[1].querySelector("form")).toBeNull()

    // CSV export link (plain Vietnamese, zero "sổ cái" or "UTC+07:00" jargon)
    const csvLink = doc.querySelector('a[href="/quan-ly/dinh-ky/export"]')
    expect(csvLink?.getAttribute("download")).toBe("give-ung-ho-hang-thang.csv")
    expect(csvLink?.textContent).toContain("Tải bảng tổng hợp (CSV)")
    expect(html).not.toContain("Tải CSV sổ cái")
    expect(html).not.toContain("UTC+07:00")
    expect(scheduleSection.textContent).toContain("giờ Việt Nam")

    // Progressive disclosure: legal/anonymity notices live in a closed <details> below upcoming schedule
    const notesDetails = doc.querySelector("details[data-monthly-plan-notes-disclosure]")
    expect(notesDetails).not.toBeNull()
    expect(notesDetails?.hasAttribute("open")).toBe(false)
    expect(notesDetails?.textContent).toContain(NEW_CODE_EVERY_MONTH)
    expect(notesDetails?.textContent).toContain(PLAN_ANONYMITY_WARNING)

    // Voluntary InfoTip trigger has explicit accessible name
    const infoTipTrigger = doc.querySelector('button[data-slot="infotip-trigger"]')
    expect(infoTipTrigger?.getAttribute("aria-label")).toBe("Giải thích nguyên tắc ủng hộ hằng tháng tự nguyện")

    // Wrapped TagLink filter row uses gap-x-2 gap-y-4 for 44px touch-target clearance
    const statusFilterNav = doc.querySelector('nav[aria-label="Lọc kế hoạch hằng tháng theo trạng thái"]')
    expect(statusFilterNav?.getAttribute("class")).toContain("gap-x-2")
    expect(statusFilterNav?.getAttribute("class")).toContain("gap-y-4")
  })

  it("filters by ?status=active|ended and shows clean reset pills when filtered bucket is empty", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [makePlan()] }
      return { data: [] }
    }

    const activeView = await render({ status: "active" })
    const filteredCsvLink = activeView.doc.querySelector('a[href="/quan-ly/dinh-ky/export?status=active"]')
    expect(filteredCsvLink).not.toBeNull()
    expect(filteredCsvLink?.textContent).toContain("Tải bảng đang lọc (CSV)")
    expect(activeView.doc.querySelector('a[href="/quan-ly/dinh-ky"]')?.textContent).toContain("Xem tất cả")

    const endedEmpty = await render({ status: "ended" })
    expect(endedEmpty.doc.body.textContent).toContain("Không có kế hoạch nào ở mục “Đã dừng”.")
    const resetLinks = [...endedEmpty.doc.querySelectorAll('a[href="/quan-ly/dinh-ky"]')]
    expect(resetLinks.some((a) => a.textContent === "Xem tất cả kế hoạch")).toBe(true)
  })

  it("displays explicit truncation disclosure when contribution scan hits the 5,000-row cap", async () => {
    const oversized = Array.from({ length: PLAN_CONTRIBUTIONS_MAX_ROWS + 1 }, (_, idx) =>
      makeContribution({
        id: `33333333-3333-4333-8333-${String(PLAN_CONTRIBUTIONS_MAX_ROWS + 1 - idx).padStart(12, "0")}`,
        reference_code: `GV${String(idx).padStart(7, "2")}`,
        created_at: new Date(Date.UTC(2026, 10, 20, 0, 0, 0) - idx * 1000).toISOString(),
      })
    )
    let offset = 0
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [makePlan()] }
      if (call.target === "contributions") {
        const limit = Number(op(call, "limit")?.[0] ?? 501)
        const slice = oversized.slice(offset, offset + limit)
        offset += Math.min(limit - 1, slice.length)
        return { data: slice }
      }
      return { data: [] }
    }

    const { html } = await render()
    expect(html).toContain("Dữ liệu hiển thị đang được giới hạn")
    expect(html).toContain("5.000 lượt ủng hộ hằng tháng mới nhất")
  }, 15_000)
})

describe("MyMonthlyPlansPage Give v93C — current-month GV CopyButton & A4 @page print CSS (DOS/Give#1284)", () => {
  it("renders a screen-only 1-tap CopyButton beside current-month RefCode when payable, plus print:hidden on HistoryRow & schedule CopyButtons", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [makePlan()] }
      if (call.target === "contributions") {
        return {
          data: [
            makeContribution({
              id: "c-nov",
              reference_code: "GVNOV2026",
              status: "awaiting_transfer",
              intended_amount: 200_000,
              received_amount: 0,
              plan_period: "2026-11-01",
            }),
            makeContribution({
              id: "c-oct",
              reference_code: "GVOCT2026",
              status: "received",
              intended_amount: 200_000,
              received_amount: 200_000,
              plan_period: "2026-10-01",
              created_at: "2026-10-05T01:00:00.000Z",
            }),
          ],
        }
      }
      return { data: [] }
    }

    const { doc } = await render()

    const currentStatus = doc.querySelector("[data-current-month-status]")
    expect(currentStatus).not.toBeNull()
    expect(currentStatus?.getAttribute("class")).toContain("min-w-0")
    expect(currentStatus?.getAttribute("class")).toContain("flex-wrap")
    expect(currentStatus?.getAttribute("class")).toContain("items-center")
    expect(currentStatus?.getAttribute("class")).toContain("gap-2")

    const currentCopyBtn = currentStatus?.querySelector('button[type="button"]')
    expect(currentCopyBtn).not.toBeNull()
    expect(currentCopyBtn?.getAttribute("class")).toContain("min-h-11")
    expect(currentCopyBtn?.getAttribute("class")).toContain("px-3")
    expect(currentCopyBtn?.getAttribute("class")).toContain("text-sm")
    expect(currentCopyBtn?.getAttribute("class")).toContain("print:hidden")
    expect(currentCopyBtn?.textContent).toContain("Sao chép")
    expect(currentCopyBtn?.textContent).toContain("mã ủng hộ tháng 11/2026 GVNOV2026")

    // HistoryRow CopyButtons carry print:hidden alongside min-h-11
    const historyCopyBtns = [...doc.querySelectorAll('[data-plan-history-row] button[type="button"]')]
    expect(historyCopyBtns).toHaveLength(2)
    for (const btn of historyCopyBtns) {
      expect(btn.getAttribute("class")).toContain("min-h-11")
      expect(btn.getAttribute("class")).toContain("print:hidden")
    }

    // UpcomingScheduleSection CopyButton also carries print:hidden
    const scheduleCopyBtn = doc.querySelector('[data-upcoming-reminder-item] button[type="button"]')
    expect(scheduleCopyBtn?.getAttribute("class")).toContain("min-h-11")
    expect(scheduleCopyBtn?.getAttribute("class")).toContain("print:hidden")
    expect(state.dbServiceCalls).toBe(0)
  })

  it("trims whitespace for current-month CopyButton and omits it when reference_code is blank or not payable", async () => {
    // 1. Surrounding whitespace is trimmed for the CopyButton accessible name and payment CTA
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [makePlan()] }
      if (call.target === "contributions") {
        return {
          data: [
            makeContribution({
              id: "c-trimmed",
              reference_code: "  GVTRIM2026  ",
              status: "awaiting_transfer",
              plan_period: "2026-11-01",
            }),
          ],
        }
      }
      return { data: [] }
    }

    const trimmed = await render()
    const trimmedBtn = trimmed.doc.querySelector('[data-current-month-status] button[type="button"]')
    expect(trimmedBtn).not.toBeNull()
    expect(trimmedBtn?.querySelector(".sr-only")?.textContent).toBe(" mã ủng hộ tháng 11/2026 GVTRIM2026")
    expect(trimmed.doc.querySelector('[data-current-month-status] span[translate="no"]')?.textContent).toBe(
      "GVTRIM2026"
    )
    expect(trimmed.doc.querySelector('[data-upcoming-reminder-item] span[translate="no"]')?.textContent).toBe(
      "GVTRIM2026"
    )
    expect(trimmed.doc.querySelector('[data-plan-history-row] span[translate="no"]')?.textContent).toBe("GVTRIM2026")
    expect(
      trimmed.doc.querySelector('[data-monthly-plan-item] a[href="/donations/GVTRIM2026"]')?.textContent
    ).toContain("Chuyển khoản tháng này")
    expect(
      trimmed.doc.querySelector('[data-upcoming-reminder-item] a[href="/donations/GVTRIM2026"]')?.textContent
    ).toContain("Mở mã VietQR")

    // 2. Whitespace-only reference_code omits RefCode, CopyButton, and CTA links cleanly across all 3 surfaces
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [makePlan()] }
      if (call.target === "contributions") {
        return {
          data: [
            makeContribution({
              id: "c-blank",
              reference_code: "   ",
              status: "awaiting_transfer",
              plan_period: "2026-11-01",
            }),
          ],
        }
      }
      return { data: [] }
    }

    const blank = await render()
    const blankStatus = blank.doc.querySelector("[data-current-month-status]")
    expect(blankStatus).not.toBeNull()
    expect(blankStatus?.querySelector('button[type="button"]')).toBeNull()
    expect(blankStatus?.querySelector('span[translate="no"]')).toBeNull()
    expect(blankStatus?.textContent).not.toContain(", mã")
    const blankScheduleItem = blank.doc.querySelector("[data-upcoming-reminder-item]")
    expect(blankScheduleItem?.querySelector('span[translate="no"]')).toBeNull()
    expect(blankScheduleItem?.querySelector('button[type="button"]')).toBeNull()
    expect(blankScheduleItem?.textContent).not.toContain("Mã kỳ này:")
    expect(blankScheduleItem?.textContent).not.toContain("Give sẽ tạo mã ủng hộ mới")
    const blankHistoryRow = blank.doc.querySelector("[data-plan-history-row]")
    expect(blankHistoryRow?.querySelector('span[translate="no"]')).toBeNull()
    expect(blankHistoryRow?.querySelector('button[type="button"]')).toBeNull()
    expect(blank.doc.body.textContent).not.toContain("Chuyển khoản tháng này")
    expect(blank.doc.querySelector('[data-upcoming-reminder-item] a[href^="/donations/"]')).toBeNull()

    // 3. Non-payable states (received & suspended campaign) omit current-month CopyButton
    state.handler = (call) => {
      if (call.target === "donation_plans") {
        return {
          data: [
            makePlan(),
            makePlan({
              id: "44444444-4444-4444-8444-444444444443",
              campaign_id: CAMP_SUSP,
              campaign: suspendedCampaign,
            }),
          ],
        }
      }
      if (call.target === "contributions") {
        return {
          data: [
            makeContribution({
              id: "c-received",
              reference_code: "GVRCV2026",
              status: "received",
              received_amount: 200_000,
              plan_period: "2026-11-01",
            }),
            makeContribution({
              id: "c-susp",
              plan_id: "44444444-4444-4444-8444-444444444443",
              campaign_id: CAMP_SUSP,
              reference_code: "GVSUSP2026",
              status: "awaiting_transfer",
              plan_period: "2026-11-01",
              campaign: { slug: suspendedCampaign.slug, title: suspendedCampaign.title, status: "suspended" },
            }),
          ],
        }
      }
      return { data: [] }
    }

    const nonPayable = await render()
    const statusStrips = [...nonPayable.doc.querySelectorAll("[data-current-month-status]")]
    expect(statusStrips).toHaveLength(2)
    for (const strip of statusStrips) {
      expect(strip.querySelector('button[type="button"]')).toBeNull()
    }
  })

  it("emits static route-scoped A4 @page print CSS and hides filter/action chrome in both populated and empty states", async () => {
    function assertPrintStylesheet(doc: Awaited<ReturnType<typeof render>>["doc"]) {
      const root = doc.querySelector("[data-monthly-plans-root]")
      expect(root).not.toBeNull()
      const styleEl = root?.querySelector("style[data-monthly-plans-print-css]")
      expect(styleEl).not.toBeNull()
      const css = styleEl?.textContent ?? ""
      expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
      expect(css).toContain("@media print {")
      expect(css).toContain("[data-monthly-plans-root]")
      expect(css).toContain("background: #ffffff !important;")
      expect(css).toContain("color: #111318 !important;")
      expect(css).toContain("-webkit-print-color-adjust: exact;")
      expect(css).toContain("print-color-adjust: exact;")
      expect(css).toContain("break-after: avoid;")
      expect(css).toContain("break-inside: avoid;")
      expect(css).toContain("[data-monthly-plans-summary]")
      expect(css).toContain("[data-upcoming-reminder-item]")
      expect(css).toContain("[data-monthly-plan-header]")
      expect(css).toContain("[data-plan-history-row]")
      // Ensure multi-plan <ul> and tall multi-row plan containers are never trapped in break-inside: avoid
      expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
      expect(css).not.toContain("[data-monthly-plan-item]")
    }

    // 1. Populated state
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [makePlan()] }
      if (call.target === "contributions") {
        return {
          data: [
            makeContribution({
              id: "c-nov",
              reference_code: "GVNOV2026",
              status: "awaiting_transfer",
              plan_period: "2026-11-01",
            }),
          ],
        }
      }
      return { data: [] }
    }

    const populated = await render({ status: "active" })
    assertPrintStylesheet(populated.doc)
    expect(populated.doc.querySelector("[data-monthly-plans-summary]")).not.toBeNull()
    expect(populated.doc.querySelector("[data-upcoming-reminder-item]")).not.toBeNull()
    expect(populated.doc.querySelector("[data-monthly-plan-header]")).not.toBeNull()
    expect(populated.doc.querySelector("[data-plan-history-row]")).not.toBeNull()

    // Filter/action chrome is hidden when printing
    expect(
      populated.doc.querySelector('a[href="/quan-ly/dinh-ky/export?status=active"]')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(
      populated.doc.querySelector('nav[aria-label="Lọc kế hoạch hằng tháng theo trạng thái"]')?.getAttribute("class")
    ).toContain("print:hidden")
    expect(populated.doc.querySelector('a[href="/quan-ly/dinh-ky"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      populated.doc.querySelector('[data-monthly-plan-item] a[href="/donations/GVNOV2026"]')?.getAttribute("class")
    ).toContain("print:hidden")
    const editStopControls = populated.doc.querySelector("[data-monthly-plan-item] form")?.closest("div.border-t")
    expect(editStopControls?.getAttribute("class")).toContain("print:hidden")

    // 2. Empty state also emits the route-scoped A4 print stylesheet cleanly and hides explore CTA in print
    state.handler = () => ({ data: [] })
    const empty = await render()
    assertPrintStylesheet(empty.doc)
    expect(empty.doc.body.textContent).toContain("Bạn chưa có kế hoạch ủng hộ hằng tháng nào.")
    expect(empty.doc.querySelector('a[href="/chien-dich"]')?.getAttribute("class")).toContain("print:hidden")
  })

  it("renders a screen-hidden, print-only omitted-history note as a peer sibling of closed <details> when a plan has >12 history rows (DOS/Give#1297)", async () => {
    const buildHistory = (count: number) =>
      Array.from({ length: count }, (_, idx) => {
        const date = new Date(Date.UTC(2026, 10 - idx, 5, 1, 0, 0))
        const year = date.getUTCFullYear()
        const month = String(date.getUTCMonth() + 1).padStart(2, "0")
        return makeContribution({
          id: `c-hist-${idx}`,
          reference_code: `GVHIST${String(idx).padStart(3, "0")}`,
          status: "received",
          intended_amount: 200_000,
          received_amount: 200_000,
          plan_period: `${year}-${month}-01`,
          created_at: date.toISOString(),
        })
      })

    // 1. 14 rows => 12 inline + 2 inside closed <details class="peer"> + immediate sibling print-only note
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [makePlan()] }
      if (call.target === "contributions") return { data: buildHistory(14) }
      return { data: [] }
    }

    const withOlder = await render()
    const planItem = withOlder.doc.querySelector("[data-monthly-plan-item]")!
    const printNote = planItem.querySelector("p[data-older-history-print-note]")
    expect(printNote).not.toBeNull()
    // Must be an immediate sibling AFTER <details class="peer">, NOT inside closed <details>::details-content
    expect(printNote?.closest("details")).toBeNull()
    const peerDetails = printNote?.previousElementSibling
    expect(peerDetails?.tagName).toBe("DETAILS")
    expect(peerDetails?.hasAttribute("open")).toBe(false)
    expect(peerDetails?.getAttribute("class")).toContain("peer")
    expect(peerDetails?.querySelector("summary")?.getAttribute("class")).toContain("print:hidden")
    expect(peerDetails?.querySelectorAll("[data-plan-history-row]")).toHaveLength(2)

    const noteClasses = printNote?.getAttribute("class") ?? ""
    expect(noteClasses).toContain("hidden")
    expect(noteClasses).toContain("text-sm")
    expect(noteClasses).toContain("text-muted")
    expect(noteClasses).toContain("tabular-nums")
    expect(noteClasses).toContain("print:block")
    expect(noteClasses).toContain("print:peer-open:hidden")
    expect(printNote?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Còn 2 kỳ trước đó (mở danh sách trên give.vn/quan-ly/dinh-ky để xem hoặc in đầy đủ)."
    )

    // 2. <=12 rows => no omitted-history print note rendered
    state.handler = (call) => {
      if (call.target === "donation_plans") return { data: [makePlan()] }
      if (call.target === "contributions") return { data: buildHistory(12) }
      return { data: [] }
    }

    const withoutOlder = await render()
    expect(withoutOlder.doc.querySelector("[data-older-history-print-note]")).toBeNull()
  })

  it("wraps reminder, plan status, current-month, and history row badges inside min-w-0 rows (DOS/Give#1359)", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") {
        return {
          data: [
            makePlan(),
            makePlan({
              id: "44444444-4444-4444-8444-444444444443",
              campaign_id: CAMP_SUSP,
              campaign: suspendedCampaign,
            }),
          ],
        }
      }
      if (call.target === "contributions") {
        return {
          data: [
            makeContribution({
              id: "c-nov",
              reference_code: "GVNOVWRAP",
              status: "awaiting_transfer",
              plan_period: "2026-11-01",
            }),
            makeContribution({
              id: "c-susp",
              plan_id: "44444444-4444-4444-8444-444444444443",
              campaign_id: CAMP_SUSP,
              reference_code: "GVSUSPWRAP",
              status: "awaiting_transfer",
              plan_period: "2026-11-01",
              campaign: { slug: suspendedCampaign.slug, title: suspendedCampaign.title, status: "suspended" },
            }),
          ],
        }
      }
      return { data: [] }
    }

    const { doc } = await render()
    for (const label of [
      "Sẵn sàng chuyển khoản",
      "Đang nhắc hằng tháng",
      "Chiến dịch hiện không nhận chuyển khoản",
      "Chờ chuyển khoản",
    ]) {
      const badge = [...doc.querySelectorAll("span.rounded.font-semibold")].find(
        (el) => el.textContent?.trim() === label
      )
      expect(badge, `expected wrapped badge "${label}"`).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })
})

describe("MyMonthlyPlansPage Give v126B — .ics reminder & In / Lưu PDF buttons (DOS/Give#1667)", () => {
  it("shows both 'Thêm lịch nhắc (.ics)' and 'In / Lưu PDF' with min-h-11 and print:hidden when active plans exist", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") {
        return {
          data: [
            makePlan(),
            makePlan({
              id: PLAN_ENDED,
              campaign_id: CAMP_SUSP,
              status: "ended",
              ended_reason: "donor_cancelled",
              campaign: suspendedCampaign,
            }),
          ],
        }
      }
      return { data: [] }
    }

    const { doc, html } = await render()
    const buttons = [...doc.querySelectorAll("header button[type='button']")]
    const icsButton = buttons.find((b) => b.textContent?.includes("Thêm lịch nhắc (.ics)"))
    const printButton = buttons.find((b) => b.textContent?.includes("In / Lưu PDF"))

    expect(icsButton).toBeDefined()
    expect(icsButton?.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
    expect(printButton).toBeDefined()
    expect(printButton?.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-h-11", "print:hidden"]))
    expect(html).not.toContain("\u2014")
  })

  it("hides 'Thêm lịch nhắc (.ics)' when only ended plans exist, and hides both buttons in empty state", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") {
        return {
          data: [
            makePlan({
              id: PLAN_ENDED,
              campaign_id: CAMP_SUSP,
              status: "ended",
              ended_reason: "donor_cancelled",
              campaign: suspendedCampaign,
            }),
          ],
        }
      }
      return { data: [] }
    }

    const endedOnly = await render()
    const endedButtons = [...endedOnly.doc.querySelectorAll("header button[type='button']")]
    expect(endedButtons.find((b) => b.textContent?.includes("Thêm lịch nhắc (.ics)"))).toBeUndefined()
    expect(endedButtons.find((b) => b.textContent?.includes("In / Lưu PDF"))).toBeDefined()

    state.handler = () => ({ data: [] })
    const empty = await render()
    const emptyButtons = [...empty.doc.querySelectorAll("header button[type='button']")]
    expect(emptyButtons.find((b) => b.textContent?.includes("Thêm lịch nhắc (.ics)"))).toBeUndefined()
    expect(emptyButtons.find((b) => b.textContent?.includes("In / Lưu PDF"))).toBeUndefined()
  })

  it("hides 'Thêm lịch nhắc (.ics)' when an active plan's campaign is null (hidden/deleted)", async () => {
    state.handler = (call) => {
      if (call.target === "donation_plans") {
        return {
          data: [makePlan({ campaign: null })],
        }
      }
      return { data: [] }
    }

    const { doc } = await render()
    const buttons = [...doc.querySelectorAll("header button[type='button']")]
    expect(buttons.find((b) => b.textContent?.includes("Thêm lịch nhắc (.ics)"))).toBeUndefined()
    expect(buttons.find((b) => b.textContent?.includes("In / Lưu PDF"))).toBeDefined()
  })
})
