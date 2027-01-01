// @vitest-environment happy-dom
import { Writable } from "node:stream"

import { Window } from "happy-dom"
import { act, createElement, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { renderToPipeableStream } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import {
  BACKER_PLEDGES_MAX_ROWS,
  BACKER_PLEDGES_PAGE_SIZE,
  buildBackerPledgeItems,
  paginateBackerPledges,
  summarizeBackerPledges,
} from "@/lib/backer-pledges-hub"
import { formatVnd } from "@/lib/format"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import { BackerPledgesList } from "./BackerPledgesList"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const USER = "11111111-1111-4111-8111-111111111111"
const CAMP_SUCCEEDED = "22222222-2222-4222-8222-222222222221"
const CAMP_STOPPED = "22222222-2222-4222-8222-222222222222"
const CAMP_SUSPENDED = "22222222-2222-4222-8222-222222222223"
const TIER_EARLY = "33333333-3333-4333-8333-333333333331"
const NOW = new Date("2026-12-09T03:00:00.000Z")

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
    user: { id: USER, email: "backer@example.vn", name: "Lan" },
    accessToken: "backer-jwt",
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
    throw new Error("dbService must NEVER be called in /quan-ly/ung-ho")
  },
}))
vi.mock("../_components/MePage", () => ({
  MePage: ({ section, children }: { section: string; children: ReactNode }) =>
    createElement("main", { "data-section": section }, children),
}))

const { default: MyBackerPledgesPage, dynamic, metadata } = await import("./page")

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
    await (params ? MyBackerPledgesPage({ searchParams: Promise.resolve(params) }) : MyBackerPledgesPage())
  )
  const win = new Window()
  win.document.body.innerHTML = html
  return { html, doc: win.document }
}

function makeDbPledge(overrides: Record<string, unknown> = {}) {
  return {
    id: "44444444-4444-4444-8444-444444444441",
    kind: "pledge",
    campaign_id: CAMP_SUCCEEDED,
    reference_code: "GVPLG0001",
    intended_amount: 500_000,
    received_amount: 500_000,
    status: "paid",
    is_anonymous: false,
    payment_due_at: "2026-12-01T17:00:00.000Z",
    refund_due_at: null,
    fulfillment_status: "in_progress",
    fulfillment_note: "Đang đóng gói đợt 1",
    fulfillment_updated_at: "2026-12-07T03:00:00.000Z",
    reward_tier_id: TIER_EARLY,
    created_at: "2026-11-20T03:00:00.000Z",
    campaign: {
      slug: "boardgame-viet",
      title: "Boardgame Việt",
      status: "succeeded",
      type: "back",
      asset: "VND",
      ends_at: "2026-11-30T17:00:00.000Z",
      payments_stopped_at: null,
    },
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

describe("MyBackerPledgesPage (/quan-ly/ung-ho, DOS/Give#453)", () => {
  it("exports force-dynamic and noindex/nofollow metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(metadata).toEqual({
      title: "Cam kết & phần quà của tôi",
      robots: { index: false, follow: false },
    })
  })

  it.each(["PGRST301", "PGRST303"])(
    "redirects expired/rejected JWT (%s) cleanly to login preserving safe return_path",
    async (code) => {
      state.handler = () => ({ error: { code, message: "JWT rejected" } })
      await expect(
        MyBackerPledgesPage({ searchParams: Promise.resolve({ status: "paid", survey: "pending" }) })
      ).rejects.toThrow(
        `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent("/quan-ly/ung-ho?status=paid&survey=pending")}`
      )
      expect(redirectMock).toHaveBeenCalledWith(
        `/auth/login?return_path=${encodeURIComponent("/quan-ly/ung-ho?status=paid&survey=pending")}`
      )
      expect(state.dbServiceCalls).toBe(0)
    }
  )

  it("sanitizes untrusted query params before passing return_path to requireSession", async () => {
    await render({ status: "https://evil.test/x", fulfillment: "evil", survey: "bad", page: "abc" })
    expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/ung-ho")
  })

  it("fails closed by rethrowing non-auth DB errors to error.tsx (never renders fake 0 ₫)", async () => {
    state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })
    await expect(MyBackerPledgesPage()).rejects.toMatchObject({ code: "57014" })
    expect(state.dbServiceCalls).toBe(0)
  })

  it("renders empty portfolio state cleanly when backer has no pledges", async () => {
    const { doc } = await render()
    expect(doc.body.textContent).toContain("Bạn chưa có cam kết dự án sáng tạo nào.")
    expect(doc.querySelector('a[href="/chien-dich?type=back"]')).not.toBeNull()
    expect(doc.querySelector('nav[aria-label="Phân trang cam kết"]')).toBeNull()
  })

  it("renders KPI summary strip, survey banner, VietQR CTA (suppressed on stop), fulfillment badges, and gated public links using dbAs ONLY", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: [
            makeDbPledge({
              id: "p-paid-survey",
              reference_code: "GVPAID001",
              status: "paid",
              intended_amount: 500_000,
              received_amount: 500_000,
              fulfillment_status: "in_progress",
              fulfillment_note: "Đang đóng gói đợt 1",
            }),
            makeDbPledge({
              id: "p-due-ok",
              campaign_id: "22222222-2222-4222-8222-222222222229",
              reference_code: "GVDUE0002",
              status: "payment_due",
              intended_amount: 300_000,
              received_amount: 0,
              payment_due_at: "2026-12-20T17:00:00.000Z",
              fulfillment_status: null,
              reward_tier_id: null,
              campaign: {
                slug: "phim-ngan",
                title: "Phim ngắn độc lập",
                status: "succeeded",
                type: "back",
                asset: "VND",
                ends_at: "2026-11-30T17:00:00.000Z",
                payments_stopped_at: null,
              },
            }),
            makeDbPledge({
              id: "p-due-stopped",
              campaign_id: CAMP_STOPPED,
              reference_code: "GVSTOP003",
              status: "payment_due",
              intended_amount: 700_000,
              received_amount: 0,
              payment_due_at: "2026-12-20T17:00:00.000Z",
              fulfillment_status: null,
              reward_tier_id: null,
              campaign: {
                slug: "du-an-tam-dung-thu",
                title: "Dự án tạm dừng thu",
                status: "succeeded",
                type: "back",
                asset: "VND",
                ends_at: "2026-11-30T17:00:00.000Z",
                payments_stopped_at: "2026-12-05T00:00:00.000Z",
              },
            }),
            makeDbPledge({
              id: "p-susp",
              campaign_id: CAMP_SUSPENDED,
              reference_code: "GVSUSP004",
              status: "pledged",
              intended_amount: 200_000,
              received_amount: 200_000, // non-paid MUST NOT count toward confirmed VND
              fulfillment_status: null,
              reward_tier_id: null,
              campaign: {
                slug: "bi-tam-dung",
                title: "Dự án bị tạm dừng",
                status: "suspended",
                type: "back",
                asset: "VND",
                ends_at: "2026-12-30T17:00:00.000Z",
                payments_stopped_at: null,
              },
            }),
          ],
        }
      }
      if (call.target === "reward_tiers") {
        return {
          data: [
            {
              id: TIER_EARLY,
              title: "Bộ Boardgame Bản Sớm",
              estimated_delivery: "2027-03-01",
              requires_shipping: true,
            },
          ],
        }
      }
      if (call.target === "campaign_surveys") {
        return {
          data: [
            {
              id: "s-1",
              campaign_id: CAMP_SUCCEEDED,
              title: "Chọn ngôn ngữ hộp game",
              intro: null,
              questions: [{ id: "lang", label: "Ngôn ngữ", type: "text", required: true }],
              published_at: "2026-12-02T00:00:00.000Z",
              closed_at: null,
              created_at: "2026-12-02T00:00:00.000Z",
              updated_at: "2026-12-02T00:00:00.000Z",
            },
          ],
        }
      }
      if (call.target === "pledge_survey_responses") return { data: [] }
      return { data: [] }
    }

    const { doc, html } = await render()

    expect(state.tokens).toEqual(["backer-jwt"])
    expect(state.dbServiceCalls).toBe(0)

    const contribCall = state.calls.find((c) => c.target === "contributions")!
    expect(contribCall.ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(contribCall.ops).toContainEqual(["eq", "kind", "pledge"])
    const select = String(op(contribCall, "select")?.[0] ?? "")
    expect(select).not.toContain("*")
    for (const pii of [
      "shipping_address",
      "guest_email",
      "guest_name",
      "status_token_hash",
      "organizer_id",
      "review_note",
    ]) {
      expect(select).not.toContain(pii)
    }

    // Honest VND KPI: strictly 500.000 ₫ from paid row, never including non-paid rows
    expect(html).toContain(formatVnd(500_000))
    // Pending survey banner with direct #khao-sat link
    expect(doc.body.textContent).toContain("Bạn có 1 khảo sát nhận quà đang chờ trả lời.")
    expect(doc.querySelector('a[href="/quan-ly/ung-ho/GVPAID001#khao-sat"]')).not.toBeNull()
    // Reward tier & fulfillment note rendered
    expect(doc.body.textContent).toContain("Bộ Boardgame Bản Sớm")
    expect(doc.body.textContent).toContain("Đang đóng gói đợt 1")
    // VietQR CTA rendered for payable GVDUE0002, suppressed for stopped GVSTOP003
    const vietQrLinks = [...doc.querySelectorAll("a")].filter((a) => a.textContent?.includes("Thanh toán VietQR"))
    expect(vietQrLinks.map((a) => a.getAttribute("href"))).toEqual(["/quan-ly/ung-ho/GVDUE0002"])
    expect(doc.body.textContent).toContain("Đừng chuyển tiền khi yêu cầu thanh toán đang tạm dừng")
    // Public link gating: public campaign linked, suspended campaign NOT linked
    expect(doc.querySelector('a[href="/chien-dich/boardgame-viet"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/bi-tam-dung"]')).toBeNull()

    // Give v89E (DOS/Give#1240): confirmed paid row deep-links to ?q= with "Đối chiếu sao kê",
    // unpaid public rows keep bare "Sao kê công khai", and suspended campaign omits statement links.
    const verifyLink = doc.querySelector('a[href="/chien-dich/boardgame-viet/sao-ke?q=GVPAID001"]')
    expect(verifyLink?.textContent?.trim()).toBe("Đối chiếu sao kê")
    expect(verifyLink?.getAttribute("class")).toContain("min-h-11")

    const dueStatementLink = doc.querySelector('a[href="/chien-dich/phim-ngan/sao-ke"]')
    expect(dueStatementLink?.textContent?.trim()).toBe("Sao kê công khai")
    expect(doc.querySelector('a[href="/chien-dich/phim-ngan/sao-ke?q=GVDUE0002"]')).toBeNull()

    const stoppedStatementLink = doc.querySelector('a[href="/chien-dich/du-an-tam-dung-thu/sao-ke"]')
    expect(stoppedStatementLink?.textContent?.trim()).toBe("Sao kê công khai")
    expect(doc.querySelector('a[href="/chien-dich/du-an-tam-dung-thu/sao-ke?q=GVSTOP003"]')).toBeNull()
    expect(doc.querySelector('a[href*="/chien-dich/bi-tam-dung/sao-ke"]')).toBeNull()

    // Give v89E + v94C: every pledge row renders a min-h-11 print:hidden 1-tap CopyButton beside <RefCode>.
    const pledgeRows = [...doc.querySelectorAll('ul[aria-label="Danh sách cam kết của tôi"] > li')]
    expect(pledgeRows).toHaveLength(4)
    for (const [index, code] of ["GVPAID001", "GVDUE0002", "GVSTOP003", "GVSUSP004"].entries()) {
      const row = pledgeRows[index]
      const copyBtn = [...row.querySelectorAll("button")].find((btn) => btn.textContent?.includes(`mã cam kết ${code}`))
      expect(copyBtn).toBeDefined()
      expect(copyBtn?.getAttribute("class")).toContain("min-h-11")
      expect(copyBtn?.getAttribute("class")).toContain("print:hidden")
    }

    // Give v89E: InfoTip beside summary heading explains the all-or-nothing flow without nesting in <p> or <h2>.
    const infoTipTrigger = doc.querySelector(
      '[data-slot="infotip-trigger"][aria-label="Cách hoạt động của cam kết dự án sáng tạo"]'
    )
    expect(infoTipTrigger).not.toBeNull()
    expect(infoTipTrigger?.closest("p")).toBeNull()
    expect(infoTipTrigger?.closest("h2")).toBeNull()
    const infoTipPopoverId = infoTipTrigger?.getAttribute("popovertarget")
    expect(infoTipPopoverId).toBeTruthy()
    const infoTipPopover = infoTipPopoverId ? doc.getElementById(infoTipPopoverId) : null
    expect(infoTipPopover?.textContent).toContain("đủ 100% mục tiêu")
    expect(infoTipPopover?.textContent).toContain("VietQR")
    expect(infoTipPopover?.textContent).toContain("khảo sát")
    expect(infoTipPopover?.textContent).toContain("giao quà")

    // Zero extra DB queries beyond the 4 existing tables (contributions, reward_tiers, campaign_surveys, pledge_survey_responses).
    expect(state.calls.map((c) => c.target)).toEqual([
      "contributions",
      "reward_tiers",
      "campaign_surveys",
      "pledge_survey_responses",
    ])

    // Plain-Vietnamese CSV export button (zero "Tải CSV danh mục" jargon)
    const csvLink = doc.querySelector('a[href="/quan-ly/ung-ho/export"]')
    expect(csvLink?.textContent).toContain("Tải danh sách cam kết (CSV)")
    expect(html).not.toContain("Tải CSV danh mục")

    // 4 primary quick-action tabs + collapsed secondary filter disclosure by default
    const quickNav = doc.querySelector('nav[aria-label="Lọc nhanh cam kết"]')
    expect(quickNav).not.toBeNull()
    const quickLabels = [...(quickNav?.querySelectorAll("a") ?? [])].map((a) => a.textContent?.trim() ?? "")
    expect(quickLabels).toHaveLength(4)
    expect(quickLabels[0]).toContain("Tất cả")
    expect(quickLabels[1]).toContain("Cần thanh toán")
    expect(quickLabels[2]).toContain("Cần điền khảo sát")
    expect(quickLabels[3]).toContain("Đang giao quà")

    const details = doc.querySelector("details[data-pledges-filters-disclosure]")
    expect(details).not.toBeNull()
    expect(details?.hasAttribute("open")).toBe(false)
    for (const label of ["Lọc theo trạng thái cam kết", "Lọc theo tình trạng giao quà", "Lọc theo khảo sát nhận quà"]) {
      const nav = details?.querySelector(`nav[aria-label="${label}"]`)
      expect(nav?.getAttribute("class")).toContain("gap-x-2")
      expect(nav?.getAttribute("class")).toContain("gap-y-4")
    }
  })

  it("keeps secondary filter panel closed on primary quick-action tabs and auto-opens when a secondary filter is active", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return { data: [makeDbPledge()] }
      }
      return { data: [] }
    }

    // Primary quick-action tab stays collapsed
    const payTab = await render({ status: "awaiting_payment" })
    expect(payTab.doc.querySelector("details[data-pledges-filters-disclosure]")?.hasAttribute("open")).toBe(false)
    expect(payTab.doc.querySelector('a[href="/quan-ly/ung-ho/export?status=awaiting_payment"]')?.textContent).toContain(
      "Tải danh sách đang lọc (CSV)"
    )

    // Secondary filter auto-opens the <details> disclosure with active count badge
    const secondary = await render({ status: "paid" })
    const secondaryDetails = secondary.doc.querySelector("details[data-pledges-filters-disclosure]")
    expect(secondaryDetails?.hasAttribute("open")).toBe(true)
    const activeFilterBadge = secondaryDetails?.querySelector("[data-active-filter-count]")
    expect(activeFilterBadge?.textContent).toContain("Đang lọc (1)")
    expect(activeFilterBadge?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(activeFilterBadge?.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(activeFilterBadge?.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )

    // Pledge row fulfillment/survey/stopped badges wrap inside min-w-0 rows (DOS/Give#1359)
    const rowBadge = secondary.doc.querySelector(
      'ul[aria-label="Danh sách cam kết của tôi"] li > div > div > span:nth-of-type(2)'
    )
    expect(rowBadge).not.toBeNull()
    expect(rowBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(rowBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )

    // Combined filters also auto-open with count 2
    const combined = await render({ status: "awaiting_payment", survey: "pending" })
    const combinedDetails = combined.doc.querySelector("details[data-pledges-filters-disclosure]")
    expect(combinedDetails?.hasAttribute("open")).toBe(true)
    expect(combinedDetails?.querySelector("[data-active-filter-count]")?.textContent).toContain("Đang lọc (2)")
  })

  it("discloses non-VND paid pledges explicitly without mixing them into VND total", async () => {
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: [
            makeDbPledge({
              id: "p-vnd",
              reference_code: "GVVND0001",
              status: "paid",
              intended_amount: 500_000,
              received_amount: 500_000,
              reward_tier_id: null,
            }),
            makeDbPledge({
              id: "p-usdt",
              campaign_id: "22222222-2222-4222-8222-222222222299",
              reference_code: "GVUSD0002",
              status: "paid",
              intended_amount: 100,
              received_amount: 100,
              reward_tier_id: null,
              campaign: {
                slug: "du-an-usdt",
                title: "Dự án USDT",
                status: "succeeded",
                type: "back",
                asset: "USDT",
                ends_at: null,
                payments_stopped_at: null,
              },
            }),
          ],
        }
      }
      return { data: [] }
    }

    const { doc, html } = await render()
    expect(html).toContain(formatVnd(500_000))
    expect(doc.body.textContent).toContain("Chưa cộng 1 cam kết bằng USDT")
  })

  it("renders clean Tất cả reset to /quan-ly/ung-ho and hides pagination on empty/out-of-range pages", async () => {
    const totalItems = BACKER_PLEDGES_PAGE_SIZE + 5
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: Array.from({ length: totalItems }, (_, i) =>
            makeDbPledge({
              id: `44444444-4444-4444-8444-${String(totalItems - i).padStart(12, "0")}`,
              campaign_id: `22222222-2222-4222-8222-${String(i).padStart(12, "0")}`,
              reference_code: `GVPG${String(i).padStart(5, "0")}`,
              reward_tier_id: null,
              fulfillment_status: "delivered",
              created_at: new Date(Date.UTC(2026, 11, 9, 0, 0, 0) - i * 1000).toISOString(),
            })
          ),
        }
      }
      return { data: [] }
    }

    // Page 1 shows pagination <nav>
    const page1 = await render({ status: "paid" })
    expect(page1.doc.querySelector('a[href="/quan-ly/ung-ho"]')?.textContent).toContain("Tất cả")
    const nav1 = page1.doc.querySelector('nav[aria-label="Phân trang cam kết"]')
    expect(nav1).not.toBeNull()
    expect(nav1?.textContent).toContain("Trang 1 / 2")

    // Out-of-range page=9 shows friendly recovery EmptyState and NO pagination <nav>
    const outOfRange = await render({ status: "paid", page: "9" })
    expect(outOfRange.doc.body.textContent).toContain("Trang 9 không có cam kết nào.")
    expect(outOfRange.doc.querySelector('a[href="/quan-ly/ung-ho?status=paid&page=2"]')).not.toBeNull()
    expect(outOfRange.doc.querySelector('nav[aria-label="Phân trang cam kết"]')).toBeNull()

    // Empty filtered result on page=9 shows empty filter state (NOT out-of-range) and NO pagination <nav>
    const emptyFilter = await render({ status: "refund", page: "9" })
    expect(emptyFilter.doc.body.textContent).toContain("Không có cam kết nào khớp bộ lọc hiện tại.")
    expect(emptyFilter.doc.querySelector('nav[aria-label="Phân trang cam kết"]')).toBeNull()
  })

  it("shows truncation banner only when scanned pledges exceed the 5,000-row cap", async () => {
    const setupRows = (count: number) => {
      const all = Array.from({ length: count }, (_, idx) =>
        makeDbPledge({
          id: `44444444-4444-4444-8444-${String(count - idx).padStart(12, "0")}`,
          campaign_id: `22222222-2222-4222-8222-${String(idx).padStart(12, "0")}`,
          reference_code: `GV${String(idx).padStart(7, "0")}`,
          reward_tier_id: null,
          status: "pledged",
          fulfillment_status: null,
          created_at: new Date(Date.UTC(2026, 11, 9, 0, 0, 0) - idx * 1000).toISOString(),
        })
      )
      let offset = 0
      state.handler = (call) => {
        if (call.target === "contributions") {
          const limit = Number(op(call, "limit")?.[0] ?? 501)
          const slice = all.slice(offset, offset + limit)
          offset += Math.min(limit - 1, slice.length)
          return { data: slice }
        }
        return { data: [] }
      }
    }

    setupRows(BACKER_PLEDGES_MAX_ROWS)
    const exact = await render()
    expect(exact.doc.body.textContent).not.toContain("Dữ liệu hiển thị đang được giới hạn")

    setupRows(BACKER_PLEDGES_MAX_ROWS + 1)
    const truncated = await render()
    expect(truncated.doc.body.textContent).toContain("Dữ liệu hiển thị đang được giới hạn")
  }, 15_000)

  it("emits static route-scoped A4 @page print CSS with dark-on-white ink, break protection, and print:hidden controls across populated and empty states (DOS/Give#1285)", async () => {
    // 1) Empty state still wraps content in [data-backer-pledges-root] and emits A4 @page print CSS
    const empty = await render()
    const emptyRoot = empty.doc.querySelector("[data-backer-pledges-root]")
    expect(emptyRoot).not.toBeNull()
    const emptyStyle = emptyRoot?.querySelector("style[data-backer-pledges-print-css]")
    expect(emptyStyle).not.toBeNull()
    const emptyCss = emptyStyle?.textContent ?? ""
    expect(emptyCss).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(emptyCss).toContain("@media print")
    expect(emptyCss).toContain("background: #ffffff !important;")
    expect(emptyCss).toContain("color: #111318 !important;")
    expect(emptyCss).toContain("print-color-adjust: exact;")
    expect(empty.doc.querySelector('a[href="/chien-dich?type=back"]')?.getAttribute("class")).toContain("print:hidden")
    expect(empty.doc.querySelector('a[href="/quan-ly/ung-ho/export"]')?.getAttribute("class")).toContain("print:hidden")
    expect(state.dbServiceCalls).toBe(0)

    // 2) Populated state enforces multi-page list splitting, item/heading break protection, and hidden filters/actions/copy buttons
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "contributions") {
        return {
          data: [
            makeDbPledge({
              id: "p-print-1",
              reference_code: "GVPRT0001",
              status: "payment_due",
              intended_amount: 400_000,
              received_amount: 0,
              payment_due_at: "2026-12-20T17:00:00.000Z",
              fulfillment_status: null,
              reward_tier_id: null,
            }),
            makeDbPledge({
              id: "p-print-2",
              reference_code: "GVPRT0002",
              status: "paid",
              intended_amount: 500_000,
              received_amount: 500_000,
              fulfillment_status: "in_progress",
              reward_tier_id: TIER_EARLY,
            }),
          ],
        }
      }
      if (call.target === "reward_tiers") {
        return {
          data: [{ id: TIER_EARLY, title: "Gói in A4", estimated_delivery: "2027-03-01", requires_shipping: true }],
        }
      }
      if (call.target === "campaign_surveys") {
        return {
          data: [
            {
              id: "s-print",
              campaign_id: CAMP_SUCCEEDED,
              title: "Khảo sát in A4",
              intro: null,
              questions: [{ id: "size", label: "Size", type: "text", required: true }],
              published_at: "2026-12-02T00:00:00.000Z",
              closed_at: null,
              created_at: "2026-12-02T00:00:00.000Z",
              updated_at: "2026-12-02T00:00:00.000Z",
            },
          ],
        }
      }
      return { data: [] }
    }

    const populated = await render()
    const rootEl = populated.doc.querySelector("[data-backer-pledges-root]")
    expect(rootEl).not.toBeNull()
    const printStyle = rootEl?.querySelector("style[data-backer-pledges-print-css]")
    expect(printStyle).not.toBeNull()
    const css = printStyle?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain('ul[aria-label="Danh sách cam kết của tôi"]')
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain('ul[aria-label="Danh sách cam kết của tôi"] > li')
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("[data-backer-pledges-root] button")
    expect(css).toContain("[data-pledges-filters-disclosure]")
    expect(css).toContain('ul[aria-label="Danh sách cam kết của tôi"] > li > div + div')

    // Interactive CSV export and summary filter quick-links carry print:hidden
    expect(populated.doc.querySelector('a[href="/quan-ly/ung-ho/export"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    const vietQrFilterLink = populated.doc.querySelector('a[href="/quan-ly/ung-ho?status=awaiting_payment"]')
    expect(vietQrFilterLink?.closest("dd")?.getAttribute("class")).toContain("print:hidden")
    const surveyFilterLink = populated.doc.querySelector('a[href="/quan-ly/ung-ho?survey=pending"]')
    expect(surveyFilterLink?.closest("dd")?.getAttribute("class")).toContain("print:hidden")

    // Owner isolation & shipping privacy invariants untouched
    expect(state.dbServiceCalls).toBe(0)
    const contribCall = state.calls.find((c) => c.target === "contributions")!
    expect(contribCall.ops).toContainEqual(["eq", "contributor_user_id", USER])
    expect(String(op(contribCall, "select")?.[0] ?? "")).not.toContain("shipping_address")
  })

  it("trims pledge.reference_code in RefCode and CopyButton (value + accessible name), adds print:hidden, and omits blank codes cleanly (DOS/Give#1297)", async () => {
    const paddedRow = makeDbPledge({
      id: "p-padded",
      reference_code: "  GVPAD0001  ",
      status: "paid",
      reward_tier_id: null,
    })
    const blankRow = makeDbPledge({
      id: "p-blank",
      campaign_id: CAMP_STOPPED,
      reference_code: "   ",
      status: "pledged",
      received_amount: 0,
      reward_tier_id: null,
      fulfillment_status: null,
      fulfillment_note: null,
      fulfillment_updated_at: null,
    })

    // 1. SSR check via MyBackerPledgesPage
    state.handler = (call) => {
      if (call.target === "contributions") return { data: [paddedRow, blankRow] }
      return { data: [] }
    }
    const { doc } = await render()
    const listRows = [...doc.querySelectorAll('ul[aria-label="Danh sách cam kết của tôi"] > li')]
    expect(listRows).toHaveLength(2)

    const paddedLi = listRows[0]
    expect(paddedLi.querySelector('span[translate="no"].font-mono.font-semibold')?.textContent).toBe("GVPAD0001")
    const paddedCopyBtn = paddedLi.querySelector('button[type="button"]')
    expect(paddedCopyBtn).not.toBeNull()
    expect(paddedCopyBtn?.getAttribute("class")).toContain("min-h-11")
    expect(paddedCopyBtn?.getAttribute("class")).toContain("print:hidden")
    expect(paddedCopyBtn?.querySelector(".sr-only")?.textContent).toBe(" mã cam kết GVPAD0001")

    const blankLi = listRows[1]
    expect(blankLi.querySelector('span[translate="no"].font-mono.font-semibold')).toBeNull()
    expect(blankLi.querySelector('button[type="button"]')).toBeNull()
    expect(blankLi.textContent).not.toContain("· Tạo lúc")
    expect(blankLi.textContent).toContain("Tạo lúc")

    // 2. Interactive clipboard copy check via BackerPledgesList verifies CopyButton writes trimmed code
    vi.useRealTimers()
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    const filters = { status: "all" as const, fulfillment: "all" as const, survey: "all" as const, page: 1 }
    const items = buildBackerPledgeItems({
      pledges: [paddedRow as never, blankRow as never],
      tiersById: new Map(),
      openSurveysByCampaignId: new Map(),
      respondedContributionIds: new Set(),
      now: NOW,
    })
    const summary = summarizeBackerPledges(items)
    const pageSlice = paginateBackerPledges(items, 1)

    try {
      act(() => {
        root.render(createElement(BackerPledgesList, { summary, filters, pageSlice }))
      })
      const btn = container.querySelector<HTMLButtonElement>('ul[aria-label="Danh sách cam kết của tôi"] button')!
      expect(btn).not.toBeNull()
      expect(btn.className).toContain("print:hidden")
      await act(async () => {
        btn.click()
      })
      expect(writeText).toHaveBeenCalledTimes(1)
      expect(writeText).toHaveBeenCalledWith("GVPAD0001")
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
  })

  it("mounts PrintBackerPledgesButton in PageHeader actions beside CSV export across empty and populated states (DOS/Give#1701)", async () => {
    // 1. Empty state still exposes the 1-tap print button beside the CSV download link
    const empty = await render()
    const emptyBtn = empty.doc.querySelector("header button[data-print-backer-pledges-button]")
    expect(emptyBtn).not.toBeNull()
    expect(emptyBtn?.getAttribute("type")).toBe("button")
    expect(emptyBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF danh sách cam kết và phần quà")
    expect(emptyBtn?.textContent).toBe("In / Lưu PDF")
    expect(emptyBtn?.getAttribute("class")).toContain("min-h-11")
    expect(emptyBtn?.getAttribute("class")).toContain("print:hidden")
    expect(emptyBtn?.getAttribute("class")).toContain("[&_svg]:shrink-0")
    expect(emptyBtn?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")
    expect(emptyBtn?.nextElementSibling?.getAttribute("href")).toBe("/quan-ly/ung-ho/export")
    expect(empty.doc.querySelector("[data-print-active-filters]")).toBeNull()

    // 2. Populated unfiltered state keeps button mounted and omits active-filters print summary
    state.handler = (call) => (call.target === "contributions" ? { data: [makeDbPledge()] } : { data: [] })
    const unfiltered = await render()
    const popBtn = unfiltered.doc.querySelector("header button[data-print-backer-pledges-button]")
    expect(popBtn).not.toBeNull()
    expect(popBtn?.nextElementSibling?.getAttribute("href")).toBe("/quan-ly/ung-ho/export")
    expect(unfiltered.doc.querySelector("[data-print-active-filters]")).toBeNull()

    // 3. Populated filtered state renders hidden print:block active-filters summary with exact labels
    const filtered = await render({ status: "paid", fulfillment: "shipped", survey: "pending" })
    expect(filtered.doc.querySelector("header button[data-print-backer-pledges-button]")).not.toBeNull()
    const summary = filtered.doc.querySelector("[data-print-active-filters]")
    expect(summary).not.toBeNull()
    expect(summary?.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "print:block"]))
    expect(summary?.textContent).toBe(
      "Đang lọc (3): Trạng thái: Đã thanh toán · Giao quà: Đã gửi đi · Khảo sát: Cần trả lời khảo sát"
    )
    expect(summary?.textContent).not.toContain("\u2014")
  })
})
