// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SelectAll } from "@/components/SelectAll"
import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import { FULFILLMENT_BATCH_MAX, type FulfillmentPledge } from "@/lib/fulfillment"
import type { RewardTier } from "@/lib/reward-tiers"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const OTHER_USER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TIER_EARLY = "33333333-3333-4333-8333-333333333333"
const TIER_DELUXE = "44444444-4444-4444-8444-444444444444"
const PLEDGE_1 = "55555555-5555-4555-8555-555555555555"
const PLEDGE_2 = "66666666-6666-4666-8666-666666666666"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  calls: [] as Call[],
  serviceCalls: [] as Call[],
  tokens: [] as (string | undefined)[],
  serviceUsed: false,
}))

const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  })
)

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)

const requireSessionMock = vi.hoisted(() =>
  vi.fn(async () => ({
    user: { id: USER, email: "creator@example.vn", name: "Creator" },
    accessToken: "creator-jwt",
  }))
)

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  redirect: redirectMock,
  usePathname: () => `/quan-ly/chien-dich/${CAMPAIGN}/giao-qua`,
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => ({ user: { id: USER, email: "creator@example.vn", name: null }, accessToken: "tok" })),
  requireSession: requireSessionMock,
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.serviceUsed = true
    return fakeDb((call) => state.serviceHandler(call), state.serviceCalls)
  },
}))

const { default: FulfillmentPage } = await import("./page")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function makeCampaign({
  organizer_id = USER,
  type = "back" as CampaignType,
  status = "succeeded" as CampaignStatus,
} = {}) {
  return {
    id: CAMPAIGN,
    organizer_id,
    slug: "den-go-thu-cong",
    title: "Đèn gỗ thủ công",
    type,
    funding_model: type === "give" ? "flexible" : "all_or_nothing",
    status,
  }
}

function makeTier(id: string, title: string, sort_order: number): RewardTier {
  return {
    id,
    campaign_id: CAMPAIGN,
    title,
    description: null,
    min_amount: 200_000,
    quantity_limit: null,
    quantity_claimed: 1,
    estimated_delivery: "2027-03-01",
    requires_shipping: true,
    shipping_note: null,
    status: "active",
    sort_order,
    retired_at: null,
    is_early_bird: false,
    available_until: null,
  }
}

function makePledge(overrides: Partial<FulfillmentPledge> & { id: string; reference_code: string }): FulfillmentPledge {
  return {
    public_name: "Nguyễn Minh",
    is_anonymous: false,
    intended_amount: 350_000,
    received_amount: 350_000,
    reward_tier_id: TIER_EARLY,
    shipping_address: null,
    fulfillment_status: null,
    fulfillment_note: null,
    fulfillment_updated_at: null,
    created_at: "2026-11-10T04:00:00Z",
    ...overrides,
  }
}

async function renderPage(
  id = CAMPAIGN,
  searchParams: Record<string, string | string[] | undefined> = {}
): Promise<string> {
  const page = await FulfillmentPage({
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve(searchParams),
  })
  return renderToStaticMarkup(page).replace(/\u00a0/g, " ")
}

beforeEach(() => {
  notFoundMock.mockClear()
  redirectMock.mockClear()
  requireSessionMock.mockClear()
  state.calls.length = 0
  state.serviceCalls.length = 0
  state.tokens.length = 0
  state.serviceUsed = false
  state.serviceHandler = () => undefined
})

describe("FulfillmentPage (DOS/Give#217)", () => {
  describe("session and route guards", () => {
    it("calls requireSession with a safe fallback returnPath and triggers notFound() on non-UUID id without querying DB", async () => {
      await expect(renderPage("not-a-uuid")).rejects.toThrow("NEXT_NOT_FOUND")
      expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/chien-dich")
      expect(notFoundMock).toHaveBeenCalledTimes(1)
      expect(state.calls).toHaveLength(0)
    })

    it.each([
      ["PGRST301 on campaign lookup", "rpc:managed_campaigns", "PGRST301"],
      ["PGRST303 on contributions lookup", "contributions", "PGRST303"],
    ] as const)("redirects to login with safe return_path on %s", async (_label, failingTarget, code) => {
      state.handler = (call) => {
        if (call.target === failingTarget) return { error: { code, message: "JWT expired" } }
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "campaign_surveys") return { data: null }
        return { data: [], count: 0 }
      }

      const expectedUrl = `/auth/login?return_path=${encodeURIComponent(`/quan-ly/chien-dich/${CAMPAIGN}/giao-qua`)}`
      await expect(renderPage(CAMPAIGN)).rejects.toThrow(`NEXT_REDIRECT:${expectedUrl}`)
      expect(redirectMock).toHaveBeenCalledWith(expectedUrl)
      expect(state.serviceUsed).toBe(false)
    })

    it.each([
      ["missing campaign", () => null],
      ["foreign organizer_id", () => makeCampaign({ organizer_id: OTHER_USER })],
      ["give campaign", () => makeCampaign({ type: "give", status: "closed" })],
    ])("calls notFound() on %s", async (_case, getRow) => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: getRow() }
        return undefined
      }

      await expect(renderPage(CAMPAIGN)).rejects.toThrow("NEXT_NOT_FOUND")
      expect(requireSessionMock).toHaveBeenCalledWith(`/quan-ly/chien-dich/${CAMPAIGN}/giao-qua`)
      expect(state.tokens).toEqual(["creator-jwt"])
      expect(state.serviceUsed).toBe(false)
      expect(notFoundMock).toHaveBeenCalledTimes(1)
    })
  })

  describe("when !canUpdateFulfillment(campaign)", () => {
    it.each([
      ["live", "Đang gây quỹ"],
      ["failed", "Không đạt mục tiêu"],
    ] as const)(
      "skips both listCampaignTiers and listFulfillmentPledges for a %s back campaign and renders the status Callout",
      async (status, badgeLabel) => {
        state.handler = (call) => {
          if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status }) }
          return undefined
        }

        const html = await renderPage()
        expect(state.serviceUsed).toBe(false)
        expect(state.calls.map((c) => c.target)).toEqual(["rpc:managed_campaigns"])
        expect(html).toContain("Chỉ cập nhật giao quà được khi dự án đã gây quỹ thành công.")
        expect(html).toContain(`>${badgeLabel}<`)
        expect(html).not.toContain('aria-label="Lọc người ủng hộ"')
        expect(html).not.toContain("data-print-fulfillment-button")
        expect(html).not.toContain("In / Lưu PDF danh sách tiến độ giao quà")
      }
    )
  })

  describe("succeeded back campaign", () => {
    it("renders the GET filter form, omits 'Bỏ lọc' when unfiltered, and shows level-2 unfiltered EmptyState", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") {
          return {
            data: [makeTier(TIER_DELUXE, "Bản đặc biệt", 2), makeTier(TIER_EARLY, "Bản sớm", 1)],
          }
        }
        if (call.target === "contributions") return { data: [], count: 0 }
        return undefined
      }

      const html = await renderPage()
      expect(state.calls.map((c) => c.target)).toContain("contributions")
      expect(html).toMatch(/<form[^>]*aria-label="Lọc người ủng hộ"[^>]*method="get"/)
      expect(html).toContain('name="tier"')
      expect(html).toContain('name="status"')
      // Tiers inside the filter select are ordered via sortTiers (Bản sớm before Bản đặc biệt).
      expect(html.indexOf("Bản sớm")).toBeLessThan(html.indexOf("Bản đặc biệt"))
      expect(html).toContain('<option value="none">Không nhận quà</option>')
      expect(html).toContain('<option value="none">Chưa cập nhật</option>')
      expect(html).not.toContain(">Bỏ lọc<")
      expect(html).toMatch(/<h2[^>]*>Chưa có người ủng hộ nào thanh toán đủ\.<\/h2>/)
    })

    it("shows 'Bỏ lọc' and the filtered level-2 EmptyState when a valid tier or status filter matches nothing", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") return { data: [], count: 0 }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, { tier: TIER_EARLY, status: "shipped" })
      expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua"`)
      expect(html).toContain(">Bỏ lọc<")
      expect(html).toMatch(/<h2[^>]*>Không có lượt ủng hộ nào khớp bộ lọc\.<\/h2>/)
    })

    it("renders FULFILLMENT_BATCH_MAX batch summary, RefCode, formatted shippingLines <address>, and per-row controls", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          return {
            count: 620,
            data: [
              makePledge({
                id: PLEDGE_1,
                reference_code: "GVBK1001",
                public_name: "Trần Thu Hà",
                intended_amount: 450_000,
                reward_tier_id: TIER_EARLY,
                shipping_address: {
                  address: "12 Lê Lợi, Quận 1, TP.HCM",
                  recipient: "Trần Thu Hà",
                  phone: "0901234567",
                  note: "Giao giờ hành chính",
                },
                fulfillment_status: "shipped",
                fulfillment_note: "GHN-8899",
                fulfillment_updated_at: "2026-11-15T08:30:00Z",
              }),
              makePledge({
                id: PLEDGE_2,
                reference_code: "GVBK1002",
                public_name: null,
                is_anonymous: true,
                intended_amount: 100_000,
                reward_tier_id: null,
                shipping_address: null,
                fulfillment_status: null,
                fulfillment_note: null,
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage()

      expect(html).toContain(`Hiện 1–2 trong 620 lượt ủng hộ (tối đa ${FULFILLMENT_BATCH_MAX} mỗi trang).`)
      expect(html).toContain("1 chưa cập nhật.")
      expect(html).toContain("1 đã gửi đi")
      expect(html).toContain('aria-label="Phân trang người ủng hộ"')
      expect(html).toContain("Trang 1 / 2 (620 lượt ủng hộ)")
      expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?page=2"`)
      expect(html).toContain(">Trang sau<")
      expect(html).not.toContain(">Trang trước<")

      // Exclude <li> items inside anything else if any; the pledge list has 2 <li> items.
      const rows = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
      expect(rows).toHaveLength(2)

      // Row 0: tier title, RefCode (translate="no" font-mono, DESIGN.md 3), ordered shippingLines <address>, and row controls.
      expect(rows[0]).toContain("Trần Thu Hà")
      expect(rows[0]).toContain("Bản sớm")
      expect(rows[0]).toContain("450.000 ₫")
      expect(rows[0]).toMatch(/<span[^>]*translate="no"[^>]*font-mono[^>]*>GVBK1001<\/span>/)
      expect(rows[0]).toMatch(
        /<button[^>]*type="button"[^>]*min-h-11[^>]*>[\s\S]*?Sao chép mã[\s\S]*?mã cam kết GVBK1001/
      )
      expect(rows[0]).toContain("<address")
      const addrRecipient = rows[0].indexOf("Người nhận: Trần Thu Hà")
      const addrPhone = rows[0].indexOf("Số điện thoại: 0901234567")
      const addrStreet = rows[0].indexOf("Địa chỉ: 12 Lê Lợi, Quận 1, TP.HCM")
      const addrExtra = rows[0].indexOf("Giao giờ hành chính")
      expect(addrRecipient).toBeGreaterThan(-1)
      expect(addrRecipient).toBeLessThan(addrPhone)
      expect(addrPhone).toBeLessThan(addrStreet)
      expect(addrStreet).toBeLessThan(addrExtra)
      expect(rows[0]).toContain("Ghi chú: GHN-8899")
      expect(rows[0]).toContain(`name="contribution_id" value="${PLEDGE_1}"`)
      expect(rows[0]).toContain(`name="status_${PLEDGE_1}"`)
      expect(rows[0]).toContain(`name="note_${PLEDGE_1}"`)
      expect(rows[0]).toMatch(
        new RegExp(
          `<button[^>]*value="${PLEDGE_1}"[^>]*name="only"[^>]*>Lưu cho người này<span class="sr-only"> \\(GVBK1001\\)</span></button>`
        )
      )

      // Row 1: fallback supporter label, anonymous hint, no-reward copy, no <address>, and row controls.
      expect(rows[1]).toContain("Người ủng hộ")
      expect(rows[1]).toContain("(ẩn danh trên trang công khai)")
      expect(rows[1]).toContain("Không nhận quà")
      expect(rows[1]).toMatch(/<span[^>]*translate="no"[^>]*font-mono[^>]*>GVBK1002<\/span>/)
      expect(rows[1]).toMatch(
        /<button[^>]*type="button"[^>]*min-h-11[^>]*>[\s\S]*?Sao chép mã[\s\S]*?mã cam kết GVBK1002/
      )
      expect(rows[1]).not.toContain("<address")
      expect(rows[1]).toContain(`name="status_${PLEDGE_2}"`)
      expect(rows[1]).toContain(`name="note_${PLEDGE_2}"`)
      expect(rows[1]).toMatch(
        new RegExp(
          `<button[^>]*value="${PLEDGE_2}"[^>]*name="only"[^>]*>Lưu cho người này<span class="sr-only"> \\(GVBK1002\\)</span></button>`
        )
      )
    })

    it("paginates 500+ filtered backers across pages while preserving tier/status filters and handling exhausted page > 1", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          return {
            count: 501,
            data: [
              makePledge({
                id: PLEDGE_2,
                reference_code: "GVBK1501",
                fulfillment_status: "shipped",
              }),
            ],
          }
        }
        return undefined
      }

      const page2Html = await renderPage(CAMPAIGN, { tier: TIER_EARLY, status: "shipped", page: "2" })
      const contribCall = state.calls.find((c) => c.target === "contributions")
      expect(op(contribCall, "range")).toEqual([500, 999])
      expect(page2Html).toContain(
        `Hiện 501–501 trong 501 lượt ủng hộ khớp bộ lọc (tối đa ${FULFILLMENT_BATCH_MAX} mỗi trang).`
      )
      expect(page2Html).toContain("Trang 2 / 2 (501 lượt ủng hộ)")
      expect(page2Html).toContain(
        `href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?tier=${TIER_EARLY}&amp;status=shipped"`
      )
      expect(page2Html).toContain(">Trang trước<")
      expect(page2Html).not.toContain(">Trang sau<")

      // When page 2 becomes empty after moving backers out of a filtered status, Trang trước stays available.
      state.calls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          return op(call, "range")
            ? { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
            : { count: 500 }
        }
        return undefined
      }
      const emptyPage2Html = await renderPage(CAMPAIGN, { status: "none", page: "2" })
      expect(emptyPage2Html).toContain("Trang này không còn lượt ủng hộ nào.")
      expect(emptyPage2Html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?status=none"`)
      expect(emptyPage2Html).toContain(">Trang trước<")
    })

    it("shows the live-campaign survey draft shortcut without extra DB queries", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "live" }) }
        return undefined
      }
      const html = await renderPage()
      expect(state.calls.map((c) => c.target)).toEqual(["rpc:managed_campaigns"])
      expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/khao-sat"`)
      expect(html).toContain("Soạn trước khảo sát người ủng hộ")
    })

    it("renders survey bar, response count, filtered CSV download link, and inline backer survey answers", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "campaign_surveys") {
          return {
            data: {
              id: "77777777-7777-4777-8777-777777777777",
              campaign_id: CAMPAIGN,
              title: "Khảo sát kích cỡ áo",
              intro: null,
              questions: [
                { id: "size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M", "L"] },
                { id: "engrave", label: "Tên khắc", type: "text", required: false },
              ],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: null,
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-12T00:00:00Z",
            },
          }
        }
        if (call.target === "pledge_survey_responses") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
            return { count: 1 }
          }
          return {
            data: [
              {
                id: "resp-1",
                survey_id: "77777777-7777-4777-8777-777777777777",
                campaign_id: CAMPAIGN,
                contribution_id: PLEDGE_1,
                answers: { size: "L", engrave: "Minh" },
                submitted_at: "2026-11-13T04:00:00Z",
                updated_at: "2026-11-13T04:00:00Z",
              },
            ],
          }
        }
        if (call.target === "contributions") {
          return {
            count: 2,
            data: [
              makePledge({ id: PLEDGE_1, reference_code: "GVBK1001" }),
              makePledge({ id: PLEDGE_2, reference_code: "GVBK1002" }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, { tier: TIER_EARLY, status: "pending" })
      expect(state.serviceUsed).toBe(false)
      expect(html).toContain("Khảo sát kích cỡ áo")
      expect(html).toContain("Đang mở khảo sát")
      expect(html).toContain("Quản lý khảo sát")
      expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/khao-sat"`)
      expect(html).toContain(
        `href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/export?tier=${TIER_EARLY}&amp;status=pending"`
      )
      expect(html).toContain("Tải CSV giao quà &amp; khảo sát")

      const rows = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
      expect(rows).toHaveLength(2)
      expect(rows[0]).toContain("Đã trả lời khảo sát")
      expect(rows[0]).toContain("Kích cỡ áo:")
      expect(rows[0]).toContain(">L<")
      expect(rows[0]).toContain("Tên khắc:")
      expect(rows[0]).toContain(">Minh<")
      expect(rows[1]).toContain("Chưa trả lời khảo sát")
    })

    it("renders campaign-wide Fulfillment Health KPI strip, 1-click filter pills, ?q= & ?survey= filters, and filter-preserving packing-slips link (DOS/Give#420)", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "campaign_surveys") {
          return {
            data: {
              id: "77777777-7777-4777-8777-777777777777",
              campaign_id: CAMPAIGN,
              title: "Khảo sát kích cỡ áo",
              intro: null,
              questions: [
                { id: "size", label: "Kích cỡ áo", type: "choice", required: true, options: ["S", "M", "L"] },
              ],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: null,
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-12T00:00:00Z",
            },
          }
        }
        if (call.target === "pledge_survey_responses") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
            return { count: 75 }
          }
          return {
            data: [
              {
                id: "resp-1",
                survey_id: "77777777-7777-4777-8777-777777777777",
                campaign_id: CAMPAIGN,
                contribution_id: PLEDGE_1,
                answers: { size: "L" },
                submitted_at: "2026-11-13T04:00:00Z",
                updated_at: "2026-11-13T04:00:00Z",
              },
            ],
          }
        }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
            const isOp = op(call, "is")
            if (isOp?.[0] === "fulfillment_status" && isOp[1] === null) return { count: 10 }
            const statusEq = call.ops.find(([n, col]) => n === "eq" && col === "fulfillment_status")
            const bucketCounts: Record<string, number> = {
              pending: 5,
              in_progress: 15,
              shipped: 20,
              delivered: 45,
              issue: 5,
            }
            return { count: bucketCounts[String(statusEq?.[2])] ?? 0 }
          }
          return {
            count: 2,
            data: [
              makePledge({ id: PLEDGE_1, reference_code: "GVBK1001", public_name: "Trần Thu Hà" }),
              makePledge({ id: PLEDGE_2, reference_code: "GVBK1002", public_name: "Trần Minh Quân" }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, {
        tier: TIER_EARLY,
        status: "in_progress",
        q: "tran",
        survey: "missing",
      })

      expect(state.serviceUsed).toBe(false)

      // Campaign-wide KPI strip (100 total paid pledges: 45% delivered, 75% survey response rate)
      expect(html).toContain("data-fulfillment-health")
      expect(html).toContain("Tổng 100 lượt đã thanh toán đủ")
      expect(html).toContain('data-slot="progress"')
      expect(html).toContain('role="progressbar"')
      expect(html).toContain('aria-label="Tỷ lệ giao quà hoàn tất"')
      expect(html).toContain('aria-valuenow="45"')
      expect(html).toContain("motion-reduce:transition-none")
      expect(html).not.toContain("transition-[width]")
      expect(html).not.toContain("rounded-full")
      expect(html).toContain("45 / 100 lượt đã giao")
      expect(html).toContain("75%")
      expect(html).toContain("75 đã trả lời · 25 chưa trả lời")

      // 1-click filter pills in health strip — "Tất cả" clears BOTH status and survey
      expect(html).toContain('aria-label="Lọc nhanh theo tình trạng giao quà"')
      expect(html).toContain(
        `href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?tier=${TIER_EARLY}&amp;q=tran">Tất cả (100)`
      )
      expect(html).toContain("Chưa cập nhật (10)")
      expect(html).toContain("Đã gửi đi (20)")
      expect(html).toContain("Có vấn đề (5)")
      expect(html).toContain("Chưa trả lời khảo sát (25)")
      expect(html).toContain("Đã trả lời khảo sát (75)")

      // Search & survey controls + active filter chips
      expect(html).toContain('name="q"')
      expect(html).toContain('value="tran"')
      expect(html).toContain('name="survey"')
      expect(html).toContain('aria-label="Bộ lọc đang áp dụng"')
      expect(html).toContain("Đang lọc (4):")

      // Packing slips link preserves active filters (tier, status, q, survey)
      expect(html).toContain("In phiếu đóng gói (A4)")
      expect(html).toContain(
        `href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/phieu-dong-goi?tier=${TIER_EARLY}&amp;status=in_progress&amp;q=tran&amp;survey=missing"`
      )

      // ?q=tran + ?survey=missing keeps ONLY PLEDGE_2 (PLEDGE_1 answered the survey)
      const rows = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => m[0])
      expect(rows).toHaveLength(1)
      expect(rows[0]).toContain("GVBK1002")
      expect(rows[0]).toContain("Trần Minh Quân")
    })

    it("appends '+' to total and totalPages when filtered scan hits WORKBENCH_SCAN_MAX_ROWS", async () => {
      let scanBatch = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "campaign_surveys") return { data: null }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) return { count: 0 }
          const batchIdx = scanBatch++
          const start = batchIdx * 500
          return {
            data: Array.from({ length: 501 }, (_, i) => {
              const n = start + i + 1
              return makePledge({
                id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
                reference_code: `GVBK${String(n).padStart(5, "0")}`,
                created_at: `2026-11-01T00:00:${String(n % 60).padStart(2, "0")}Z`,
              })
            }),
          }
        }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, { q: "GVBK" })
      expect(html).toContain("5000+ lượt ủng hộ khớp bộ lọc")
      expect(html).toContain("Trang 1 / 10+ (5000+ lượt ủng hộ)")
    })

    it("renders a print-only active-filters summary before #fulfillment-list with Decree-13-masked q, and omits it when unfiltered or stale (DOS/Give#1731)", async () => {
      let surveyPublished = true
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "campaign_surveys") {
          return {
            data: surveyPublished
              ? {
                  id: "77777777-7777-4777-8777-777777777777",
                  campaign_id: CAMPAIGN,
                  title: "Khảo sát kích cỡ",
                  intro: null,
                  questions: [],
                  published_at: "2026-11-12T00:00:00Z",
                  closed_at: null,
                  created_at: "2026-11-11T00:00:00Z",
                  updated_at: "2026-11-12T00:00:00Z",
                }
              : null,
          }
        }
        if (call.target === "pledge_survey_responses") return { count: 0, data: [] }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) return { count: 1, data: null }
          return { count: 1, data: [makePledge({ id: PLEDGE_1, reference_code: "GVBK1001" })] }
        }
        return undefined
      }

      // 1. Unfiltered omits the summary completely.
      const unfilteredDoc = new DOMParser().parseFromString(await renderPage(), "text/html")
      expect(unfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()

      // 2. All-default / forged / whitespace params omit the summary.
      const forgedDoc = new DOMParser().parseFromString(
        await renderPage(CAMPAIGN, { tier: "not-a-uuid", status: "bogus", survey: "bogus", q: "   " }),
        "text/html"
      )
      expect(forgedDoc.querySelector("p[data-print-active-filters]")).toBeNull()

      // 3. Unpublished survey ignores ?survey=missing and omits the summary.
      surveyPublished = false
      const unpublishedSurveyDoc = new DOMParser().parseFromString(
        await renderPage(CAMPAIGN, { survey: "missing" }),
        "text/html"
      )
      expect(unpublishedSurveyDoc.querySelector("p[data-print-active-filters]")).toBeNull()

      // 4. Stale UUID tier falls back to a non-empty label with no trailing colon.
      const staleTierDoc = new DOMParser().parseFromString(
        await renderPage(CAMPAIGN, { tier: "99999999-9999-4999-8999-999999999999" }),
        "text/html"
      )
      const staleSummary = staleTierDoc.querySelector("p[data-print-active-filters]")
      expect(staleSummary?.textContent).toBe("Đang lọc (1): Phần thưởng: Phần thưởng đã chọn")
      expect(staleSummary?.textContent?.trim().endsWith(":")).toBe(false)

      // 5. Full active filter summary sits right before #fulfillment-list with print-only classes.
      surveyPublished = true
      const filteredDoc = new DOMParser().parseFromString(
        await renderPage(CAMPAIGN, {
          q: "GVBK1001",
          tier: TIER_EARLY,
          status: "in_progress",
          survey: "missing",
        }),
        "text/html"
      )
      const summary = filteredDoc.querySelector("p[data-print-active-filters]")
      expect(summary).not.toBeNull()
      expect(summary?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["hidden", "text-sm", "break-words", "text-muted", "tabular-nums", "print:block"])
      )
      expect(summary?.nextElementSibling?.id).toBe("fulfillment-list")
      expect(summary?.textContent).toBe(
        "Đang lọc (4): Tìm: “GVBK1001” · Phần thưởng: Bản sớm · Tình trạng: Đang chuẩn bị · Chưa trả lời khảo sát"
      )
      expect(summary?.textContent).not.toContain("\u2014")
      expect(filteredDoc.querySelector("style[data-organizer-fulfillment-print-css]")?.textContent ?? "").not.toContain(
        "data-print-active-filters"
      )

      // 6. None/answered filter variants render clear non-empty Vietnamese labels.
      const noneDoc = new DOMParser().parseFromString(
        await renderPage(CAMPAIGN, { tier: "none", status: "none", survey: "answered" }),
        "text/html"
      )
      expect(noneDoc.querySelector("p[data-print-active-filters]")?.textContent).toBe(
        "Đang lọc (3): Phần thưởng: Không nhận quà · Tình trạng: Chưa cập nhật · Đã trả lời khảo sát"
      )

      // 7. Free-text q is redacted for Decree 13 PII safety (phone + CCCD + email + glued/intl phones).
      const piiDoc = new DOMParser().parseFromString(
        await renderPage(CAMPAIGN, { q: "SDT 0912345678 CCCD 079095001234" }),
        "text/html"
      )
      const piiSummary = piiDoc.querySelector("p[data-print-active-filters]")
      expect(piiSummary).not.toBeNull()
      expect(piiSummary?.textContent).not.toContain("0912345678")
      expect(piiSummary?.textContent).not.toContain("079095001234")
      expect(piiSummary?.textContent).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")

      for (const email of ["donor@example.com", "0912345678@example.vn"]) {
        const emailDoc = new DOMParser().parseFromString(await renderPage(CAMPAIGN, { q: email }), "text/html")
        const emailText = emailDoc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
        expect(emailText).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")
        expect(emailText).not.toContain(email)
        expect(emailText).not.toContain(email.split("@")[0])
        expect(emailText).not.toContain(email.split("@")[1])
        expect(emailText).not.toContain("0912345678")
      }

      for (const glued of ["lan0912345678", "GV0912345678", "0912345678lan"]) {
        const gluedDoc = new DOMParser().parseFromString(await renderPage(CAMPAIGN, { q: glued }), "text/html")
        const gluedText = gluedDoc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
        expect(gluedText).not.toContain("0912345678")
        expect(gluedText).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")
      }

      const intlDoc = new DOMParser().parseFromString(await renderPage(CAMPAIGN, { q: "+84.912.345.678" }), "text/html")
      const intlText = intlDoc.querySelector("p[data-print-active-filters]")?.textContent ?? ""
      expect(intlText).not.toContain("+84.912.345.678")
      expect(intlText).not.toContain("912.345.678")
      expect(intlText).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")

      // 7b. Screen filter chip and aria-label mask PII while keeping search input raw (DOS/Give#1762).
      const rawPhone = "0912345678"
      const rawEmail = "donor@example.com"
      const rawQuery = `${rawPhone} ${rawEmail}`
      const chipDoc = new DOMParser().parseFromString(await renderPage(CAMPAIGN, { q: rawQuery }), "text/html")
      const chipGroup = chipDoc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')
      expect(chipGroup).not.toBeNull()
      const qChip = chipGroup!.querySelector("a")
      expect(qChip).not.toBeNull()
      const chipAria = qChip!.getAttribute("aria-label") ?? ""
      const chipText = qChip!.textContent ?? ""
      expect(chipAria).toContain("Bỏ tìm kiếm ")
      expect(chipAria).not.toContain(rawPhone)
      expect(chipAria).not.toContain(rawEmail)
      expect(chipAria).not.toContain("donor")
      expect(chipText).toContain("Tìm: “")
      expect(chipText).not.toContain(rawPhone)
      expect(chipText).not.toContain(rawEmail)
      expect(chipText).not.toContain("donor")
      expect(chipDoc.querySelector("#filter_q")?.getAttribute("value")).toBe(rawQuery)

      // 8. Locked campaign state never renders the print filter summary.
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "live" }) }
        return undefined
      }
      const lockedDoc = new DOMParser().parseFromString(
        await renderPage(CAMPAIGN, { status: "in_progress", q: "GVBK1001" }),
        "text/html"
      )
      expect(lockedDoc.querySelector("p[data-print-active-filters]")).toBeNull()
      expect(state.serviceUsed).toBe(false)
    })

    it("uses Progress primitive with zero transition-[width] or rounded-full regressions in page.tsx (DOS/Give#677)", () => {
      const dir = dirname(fileURLToPath(import.meta.url))
      const src = readFileSync(resolve(dir, "page.tsx"), "utf8")
      expect(src).not.toContain("transition-[width]")
      expect(src).not.toMatch(/\brounded-full\b/)
      expect(src).toContain('from "@/components/ui/Progress"')
    })

    it("surfaces Việc cần làm tiếp priority prompt, InfoTip in PageHeader, collapsible <details> filters, and gap-x-2 gap-y-4 chip spacing (DOS/Give#1086)", async () => {
      // 1. Unfiltered campaign with missing survey & issues -> issue wins priority, <details> starts closed
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "campaign_surveys") {
          return {
            data: {
              id: "77777777-7777-4777-8777-777777777777",
              campaign_id: CAMPAIGN,
              title: "Khảo sát kích cỡ",
              intro: null,
              questions: [],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: null,
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-12T00:00:00Z",
            },
          }
        }
        if (call.target === "pledge_survey_responses") return { count: 2, data: [] }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
            const isOp = op(call, "is")
            if (isOp?.[0] === "fulfillment_status" && isOp[1] === null) return { count: 1 }
            const statusEq = call.ops.find(([n, col]) => n === "eq" && col === "fulfillment_status")
            const bucketCounts: Record<string, number> = {
              pending: 2,
              in_progress: 0,
              shipped: 0,
              delivered: 2,
              issue: 1,
            }
            return { count: bucketCounts[String(statusEq?.[2])] ?? 0 }
          }
          return { count: 1, data: [makePledge({ id: PLEDGE_1, reference_code: "GVBK1001" })] }
        }
        return undefined
      }

      const unfilteredHtml = await renderPage()
      expect(unfilteredHtml).toContain('data-slot="infotip"')
      expect(unfilteredHtml).toContain("Quy định hiển thị ghi chú giao quà và quyền riêng tư")
      expect(unfilteredHtml).toContain("Việc cần làm tiếp")
      expect(unfilteredHtml).toContain('data-fulfillment-next-step="issue"')
      expect(unfilteredHtml).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?status=issue"`)
      const closedDetails =
        unfilteredHtml.match(/<details[^>]*data-fulfillment-filters-disclosure="true"[^>]*>/)?.[0] ?? ""
      expect(closedDetails).not.toBe("")
      expect(closedDetails).not.toMatch(/\bopen\b/)
      expect(unfilteredHtml).toMatch(/aria-label="Lọc nhanh theo tình trạng giao quà"[^>]*gap-x-2 gap-y-4/)

      // 2. Active filter auto-opens <details>, active-filter chips use gap-x-2 gap-y-4,
      // and next-step card jumps to #fulfillment-list instead of repeating ?status=issue (DOS/Give#1094)
      const filteredHtml = await renderPage(CAMPAIGN, { status: "issue" })
      const openDetails = filteredHtml.match(/<details[^>]*data-fulfillment-filters-disclosure="true"[^>]*>/)?.[0] ?? ""
      expect(openDetails).toMatch(/\bopen\b/)
      expect(filteredHtml).toMatch(/aria-label="Bộ lọc đang áp dụng"[^>]*gap-x-2 gap-y-4/)
      expect(filteredHtml).toContain('id="fulfillment-list"')
      const filteredIssueCard =
        filteredHtml.match(/<section[^>]*data-fulfillment-next-step="issue"[\s\S]*?<\/section>/)?.[0] ?? ""
      expect(filteredIssueCard).toContain('href="#fulfillment-list"')
      expect(filteredIssueCard).toContain("Xem lượt có vấn đề bên dưới")
      expect(filteredIssueCard).not.toContain("?status=issue")

      // 2a. Combined narrowing filter (?status=issue&q=khong-ton-tai) keeps the clean ?status=issue filter CTA
      const narrowedIssueHtml = await renderPage(CAMPAIGN, { status: "issue", q: "khong-ton-tai" })
      const narrowedIssueCard =
        narrowedIssueHtml.match(/<section[^>]*data-fulfillment-next-step="issue"[\s\S]*?<\/section>/)?.[0] ?? ""
      expect(narrowedIssueCard).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?status=issue"`)
      expect(narrowedIssueCard).not.toContain('href="#fulfillment-list"')

      // 2b. When already filtered to ?survey=missing (and zero issues), next-step card jumps to #fulfillment-list
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "campaign_surveys") {
          return {
            data: {
              id: "77777777-7777-4777-8777-777777777777",
              campaign_id: CAMPAIGN,
              title: "Khảo sát kích cỡ",
              intro: null,
              questions: [],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: null,
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-12T00:00:00Z",
            },
          }
        }
        if (call.target === "pledge_survey_responses") return { count: 1, data: [] }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
            const statusEq = call.ops.find(([n, col]) => n === "eq" && col === "fulfillment_status")
            return { count: statusEq?.[2] === "pending" ? 3 : 0 }
          }
          return { count: 1, data: [makePledge({ id: PLEDGE_1, reference_code: "GVBK1001" })] }
        }
        return undefined
      }
      const filteredSurveyHtml = await renderPage(CAMPAIGN, { survey: "missing" })
      const filteredSurveyCard =
        filteredSurveyHtml.match(/<section[^>]*data-fulfillment-next-step="survey_missing"[\s\S]*?<\/section>/)?.[0] ??
        ""
      expect(filteredSurveyCard).toContain('href="#fulfillment-list"')
      expect(filteredSurveyCard).toContain("Xem danh sách chưa trả lời bên dưới")
      expect(filteredSurveyCard).not.toContain("?survey=missing")
      expect(filteredSurveyCard).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/khao-sat"`)

      // 3. All-delivered campaign shows honest 100% all_clear next-step card
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "campaign_surveys") return { data: null }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
            const statusEq = call.ops.find(([n, col]) => n === "eq" && col === "fulfillment_status")
            return { count: statusEq?.[2] === "delivered" ? 3 : 0 }
          }
          return {
            count: 1,
            data: [makePledge({ id: PLEDGE_1, reference_code: "GVBK1001", fulfillment_status: "delivered" })],
          }
        }
        return undefined
      }
      const clearHtml = await renderPage()
      expect(clearHtml).toContain('data-fulfillment-next-step="all_clear"')
      expect(clearHtml).toContain("Đã giao quà xong cho toàn bộ người ủng hộ")

      // 4. Zero raw Tailwind palette classes in page.tsx
      const dir = dirname(fileURLToPath(import.meta.url))
      const src = readFileSync(resolve(dir, "page.tsx"), "utf8")
      expect(src).not.toMatch(
        /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
      )
    })

    it("renders CarrierExportPanel when open === true with readiness attributes and omits it when locked (DOS/Give#1811)", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "campaign_surveys") return { data: null }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) return { count: 2, data: null }
          return {
            count: 2,
            data: [
              makePledge({
                id: PLEDGE_1,
                reference_code: "GVBK1001",
                shipping_address: {
                  recipient: "Trần Thu Hà",
                  phone: "0901234567",
                  address: "12 Lê Lợi, Quận 1, TP.HCM",
                },
              }),
              makePledge({
                id: PLEDGE_2,
                reference_code: "GVBK1002",
                shipping_address: null,
              }),
            ],
          }
        }
        return undefined
      }

      const openHtml = await renderPage()
      expect(openHtml).toContain("data-fulfillment-carrier-export")
      expect(openHtml).toContain('data-carrier-export-button="ghtk"')
      expect(openHtml).toContain('data-carrier-export-button="ghn"')
      expect(openHtml).toContain('data-carrier-export-button="vtp"')
      expect(openHtml).toContain(`id="pledge-row-${PLEDGE_1}"`)
      expect(openHtml).toContain('data-shipping-readiness="ready"')
      expect(openHtml).toContain('data-shipping-readiness="missing_address"')
      expect(openHtml).toContain("TP. Hồ Chí Minh")
      expect(openHtml).toContain("Thiếu địa chỉ giao hàng")
      expect(openHtml).toContain("data-fulfillment-carrier-export")
      expect(state.serviceUsed).toBe(false)

      // Locked campaign skips CarrierExportPanel
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "live" }) }
        return undefined
      }
      const lockedHtml = await renderPage()
      const lockedDoc = new DOMParser().parseFromString(lockedHtml, "text/html")
      expect(lockedDoc.querySelector("[data-fulfillment-carrier-export]")).toBeNull()

      // Missing/deleted tier with recorded shipping address stays exportable (not silently dropped as no_shipping)
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [] }
        if (call.target === "campaign_surveys") return { data: null }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) return { count: 1, data: null }
          return {
            count: 2,
            data: [
              makePledge({
                id: PLEDGE_1,
                reference_code: "GVBKORPH",
                reward_tier_id: TIER_DELUXE,
                shipping_address: {
                  recipient: "Trần Thu Hà",
                  phone: "0901234567",
                  address: "12 Lê Lợi, Quận 1, TP.HCM",
                },
              }),
              makePledge({
                id: PLEDGE_2,
                reference_code: "GVBKORMISS",
                reward_tier_id: TIER_DELUXE,
                shipping_address: null,
              }),
            ],
          }
        }
        return undefined
      }
      const orphanTierHtml = await renderPage()
      expect(orphanTierHtml).toContain('data-shipping-readiness="ready"')
      expect(orphanTierHtml).toContain('data-shipping-readiness="missing_address"')
    })
  })
})

describe("FulfillmentForm bulk save reset (DOS/Give#241)", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("resets checked rows, SelectAll, and #bulk_note after a successful bulk save, while keeping them on failure", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
      if (call.target === "contributions") {
        return {
          count: 2,
          data: [
            makePledge({ id: PLEDGE_1, reference_code: "GVBK1001" }),
            makePledge({ id: PLEDGE_2, reference_code: "GVBK1002" }),
          ],
        }
      }
      return undefined
    }

    const pageElement = await FulfillmentPage({
      params: Promise.resolve({ id: CAMPAIGN }),
      searchParams: Promise.resolve({}),
    })
    await act(async () => {
      root.render(pageElement)
    })

    const master = container.querySelector<HTMLInputElement>("fieldset label input[type='checkbox']")!
    const boxes = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="contribution_id"]')]
    const bulkStatus = container.querySelector<HTMLSelectElement>("#bulk_status")!
    const bulkNote = container.querySelector<HTMLInputElement>("#bulk_note")!
    const bulkSubmit = [...container.querySelectorAll<HTMLButtonElement>('button[type="submit"]')].find((b) =>
      b.textContent?.includes("Cập nhật những người đã chọn")
    )!

    expect(boxes).toHaveLength(2)

    // 1. Failed bulk update keeps selection and #bulk_note intact.
    state.serviceHandler = () => ({ error: { message: "network_error" } })
    act(() => {
      master.click()
      bulkStatus.value = "shipped"
      bulkNote.value = "GHN-BATCH-1"
    })
    expect(master.checked).toBe(true)
    expect(boxes.map((b) => b.checked)).toEqual([true, true])

    await act(async () => {
      bulkSubmit.click()
    })
    expect(master.checked).toBe(true)
    expect(boxes.map((b) => b.checked)).toEqual([true, true])
    expect(bulkNote.value).toBe("GHN-BATCH-1")

    // 2. Successful bulk update clears SelectAll, row checkboxes, and #bulk_note.
    state.serviceCalls.length = 0
    state.serviceHandler = () => ({ data: 2 })
    await act(async () => {
      bulkSubmit.click()
    })

    expect(state.serviceCalls).toHaveLength(1)
    expect(op(state.serviceCalls[0], "args")).toEqual([
      {
        p_actor_id: USER,
        p_campaign_id: CAMPAIGN,
        p_contribution_ids: [PLEDGE_1, PLEDGE_2],
        p_status: "shipped",
        p_note: "GHN-BATCH-1",
      },
    ])
    expect(master.checked).toBe(false)
    expect(boxes.map((b) => b.checked)).toEqual([false, false])
    expect(bulkNote.value).toBe("")

    // 3. Ticking only PLEDGE_2 afterwards submits ONLY PLEDGE_2 with an empty note and never re-submits PLEDGE_1.
    state.serviceCalls.length = 0
    state.serviceHandler = () => ({ data: 1 })
    act(() => {
      boxes[1].click()
      bulkStatus.value = "in_progress"
    })
    await act(async () => {
      bulkSubmit.click()
    })

    expect(state.serviceCalls).toHaveLength(1)
    expect(op(state.serviceCalls[0], "args")).toEqual([
      {
        p_actor_id: USER,
        p_campaign_id: CAMPAIGN,
        p_contribution_ids: [PLEDGE_2],
        p_status: "in_progress",
        p_note: null,
      },
    ])

    // 4. Re-rendering with refreshed RSC props remounts row status/note controls with the saved values while keeping checkboxes unchecked.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
      if (call.target === "contributions") {
        return {
          count: 2,
          data: [
            makePledge({
              id: PLEDGE_1,
              reference_code: "GVBK1001",
              fulfillment_status: "shipped",
              fulfillment_note: "GHN-BATCH-1",
              fulfillment_updated_at: "2026-11-18T10:00:00Z",
            }),
            makePledge({
              id: PLEDGE_2,
              reference_code: "GVBK1002",
              fulfillment_status: "in_progress",
              fulfillment_note: null,
              fulfillment_updated_at: "2026-11-18T10:01:00Z",
            }),
          ],
        }
      }
      return undefined
    }
    const refreshedElement = await FulfillmentPage({
      params: Promise.resolve({ id: CAMPAIGN }),
      searchParams: Promise.resolve({}),
    })
    await act(async () => {
      root.render(refreshedElement)
    })

    expect(container.querySelector<HTMLSelectElement>(`select[name="status_${PLEDGE_1}"]`)?.value).toBe("shipped")
    expect(container.querySelector<HTMLInputElement>(`input[name="note_${PLEDGE_1}"]`)?.value).toBe("GHN-BATCH-1")
    expect(container.querySelector<HTMLSelectElement>(`select[name="status_${PLEDGE_2}"]`)?.value).toBe("in_progress")
    expect(container.querySelector<HTMLInputElement>(`input[name="note_${PLEDGE_2}"]`)?.value).toBe("")
    expect(
      [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="contribution_id"]')].map(
        (b) => b.checked
      )
    ).toEqual([false, false])
  })

  it("emits static route-scoped A4 @page print CSS and hides CopyButton, inline update controls, bulk fieldset, filters, and pagination in print (DOS/Give#1299)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
      if (call.target === "campaign_surveys") return { data: null }
      if (call.target === "contributions") {
        if (op(call, "select")?.[1] && (op(call, "select")?.[1] as { head?: boolean }).head) {
          return { data: null, count: FULFILLMENT_BATCH_MAX + 5 }
        }
        return {
          count: FULFILLMENT_BATCH_MAX + 5,
          data: [
            makePledge({
              id: PLEDGE_1,
              reference_code: "GVFUL0001",
              reward_tier_id: TIER_EARLY,
              fulfillment_status: "in_progress",
              fulfillment_note: "Đang đóng gói",
            }),
          ],
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await FulfillmentPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ status: "in_progress" }),
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")

    const root = doc.querySelector("[data-organizer-fulfillment-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-organizer-fulfillment-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-organizer-fulfillment-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain('[data-organizer-fulfillment-root] > header > p:has(> a[href^="/quan-ly/"])')
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("[data-fulfillment-row]")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain("break-after: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    // Must never hide the outer <form> that wraps the printable pledge <ul>
    expect(css).not.toContain("[data-organizer-fulfillment-root] form")

    // CopyButton carries min-h-11 + print:hidden
    const copyBtn = doc.querySelector('[data-fulfillment-row] button[type="button"]')
    expect(copyBtn).not.toBeNull()
    expect(copyBtn?.getAttribute("class")).toContain("min-h-11")
    expect(copyBtn?.getAttribute("class")).toContain("print:hidden")
    expect(copyBtn?.textContent).toContain("mã cam kết GVFUL0001")

    // Inline row controls, checkbox hit area, bulk fieldset, filters, survey/export action bar, and pagination carry print:hidden
    expect(doc.querySelector("[data-fulfillment-row-controls]")?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('[data-fulfillment-row] input[type="checkbox"]')?.closest("label")?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector("fieldset")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("[data-fulfillment-filters-disclosure]")?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector('[aria-label="Lọc nhanh theo tình trạng giao quà"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )
    expect(doc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')?.getAttribute("class")).toContain("print:hidden")
    expect(
      doc.querySelector('[data-fulfillment-survey-bar] a[download^="giao-qua-"]')?.closest("div")?.getAttribute("class")
    ).toContain("print:hidden")
    expect(doc.querySelector('nav[aria-label="Phân trang người ủng hộ"]')?.getAttribute("class")).toContain(
      "print:hidden"
    )

    // Locked (live) state also emits static A4 print CSS and hides pre-draft survey CTA in print
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "live" }) }
      return undefined
    }
    const lockedHtml = renderToStaticMarkup(
      await FulfillmentPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({}),
      })
    )
    const lockedDoc = new DOMParser().parseFromString(lockedHtml, "text/html")
    expect(lockedDoc.querySelector("[data-organizer-fulfillment-root]")).not.toBeNull()
    expect(lockedDoc.querySelector("style[data-organizer-fulfillment-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )
    expect(
      lockedDoc.querySelector(`a[href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/khao-sat"]`)?.getAttribute("class")
    ).toContain("print:hidden")
    expect(lockedDoc.querySelector("[data-print-fulfillment-button]")).toBeNull()
    expect(html).not.toMatch(RAW_PALETTE_CLASS)
    expect(state.serviceUsed).toBe(false)
  })

  it("renders PrintFulfillmentButton once in PageHeader only when open === true, distinct from In phiếu đóng gói (A4) (DOS/Give#1712)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
      if (call.target === "campaign_surveys") return { data: null }
      if (call.target === "contributions") {
        const selectArg = op(call, "select")
        if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) return { data: null, count: 1 }
        return { count: 1, data: [makePledge({ id: PLEDGE_1, reference_code: "GVFULPRINT" })] }
      }
      return undefined
    }

    const html = await renderPage()
    const doc = new DOMParser().parseFromString(html, "text/html")

    const printButtons = doc.querySelectorAll("button[data-print-fulfillment-button]")
    expect(printButtons).toHaveLength(1)
    const printBtn = printButtons[0]
    expect(printBtn.closest("header")).not.toBeNull()
    expect(printBtn.getAttribute("type")).toBe("button")
    expect(printBtn.getAttribute("aria-label")).toBe("In / Lưu PDF danh sách tiến độ giao quà")
    expect(printBtn.textContent).toBe("In / Lưu PDF")
    expect(printBtn.className).toContain("min-h-11")
    expect(printBtn.className).toContain("print:hidden")
    expect(printBtn.className).toContain("[&_svg]:shrink-0")

    // Existing packing slips link stays untouched with a distinct accessible name.
    const packingLink = doc.querySelector(
      `[data-fulfillment-survey-bar] a[href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/phieu-dong-goi"]`
    )
    expect(packingLink).not.toBeNull()
    expect(packingLink?.textContent?.trim()).toBe("In phiếu đóng gói (A4)")
    expect(packingLink?.textContent?.trim()).not.toBe(printBtn.getAttribute("aria-label"))
    expect(packingLink?.getAttribute("aria-label")).not.toBe(printBtn.getAttribute("aria-label"))

    // Locked state keeps PrintFulfillmentButton absent.
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "live" }) }
      return undefined
    }
    const lockedHtml = await renderPage()
    const lockedDoc = new DOMParser().parseFromString(lockedHtml, "text/html")
    expect(lockedDoc.querySelectorAll("button[data-print-fulfillment-button]")).toHaveLength(0)
    expect(state.serviceUsed).toBe(false)
  })

  it("wraps next-step, survey state, active-filter, fulfillment status, and survey response badges inside min-w-0 containers (DOS/Give#1358)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
      if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
      if (call.target === "campaign_surveys") {
        return {
          data: {
            id: "survey-1",
            campaign_id: CAMPAIGN,
            title: "Khảo sát cỡ áo",
            intro: null,
            questions: [{ id: "q1", label: "Cỡ áo", type: "text", required: true }],
            published_at: "2026-11-12T00:00:00Z",
            closed_at: null,
            updated_at: "2026-11-12T00:00:00Z",
          },
        }
      }
      if (call.target === "pledge_survey_responses") return { data: [], count: 0 }
      if (call.target === "contributions") {
        return {
          count: 1,
          data: [
            makePledge({
              id: PLEDGE_1,
              reference_code: "GVFULWRAP",
              reward_tier_id: TIER_EARLY,
              fulfillment_status: "in_progress",
            }),
          ],
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await FulfillmentPage({
        params: Promise.resolve({ id: CAMPAIGN }),
        searchParams: Promise.resolve({ status: "in_progress" }),
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")

    const assertWrapped = (el: Element | undefined | null) => {
      expect(el).toBeDefined()
      expect(el).not.toBeNull()
      const classes = el!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(el!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }

    assertWrapped(doc.querySelector("[data-fulfillment-next-step] span.rounded.font-semibold"))
    for (const label of ["Đang mở khảo sát", "Đang lọc (1)", "Đang chuẩn bị", "Chưa trả lời khảo sát"]) {
      const badge = Array.from(doc.querySelectorAll("span.rounded.font-semibold")).find(
        (el) => el.textContent?.trim() === label
      )
      assertWrapped(badge)
    }
  })
})

describe("SelectAll (DOS/Give#217)", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("checks and clears every checkbox with matching name in its own <form> without affecting other names or other forms", () => {
    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement(
            "form",
            { id: "target-form" },
            createElement(SelectAll, { name: "contribution_id", label: "Chọn tất cả trong danh sách" }),
            createElement("input", { id: "row-1", type: "checkbox", name: "contribution_id", defaultChecked: false }),
            createElement("input", { id: "row-2", type: "checkbox", name: "contribution_id", defaultChecked: true }),
            createElement("input", { id: "other-check", type: "checkbox", name: "keep_me", defaultChecked: true }),
            createElement("input", { id: "other-unchecked", type: "checkbox", name: "skip_me", defaultChecked: false })
          ),
          createElement(
            "form",
            { id: "sibling-form" },
            createElement("input", {
              id: "sibling-row-1",
              type: "checkbox",
              name: "contribution_id",
              defaultChecked: false,
            }),
            createElement("input", {
              id: "sibling-row-2",
              type: "checkbox",
              name: "contribution_id",
              defaultChecked: true,
            })
          )
        )
      )
    })

    const master = container.querySelector<HTMLInputElement>("#target-form label input[type='checkbox']")!
    const row1 = container.querySelector<HTMLInputElement>("#row-1")!
    const row2 = container.querySelector<HTMLInputElement>("#row-2")!
    const otherCheck = container.querySelector<HTMLInputElement>("#other-check")!
    const otherUnchecked = container.querySelector<HTMLInputElement>("#other-unchecked")!
    const siblingRow1 = container.querySelector<HTMLInputElement>("#sibling-row-1")!
    const siblingRow2 = container.querySelector<HTMLInputElement>("#sibling-row-2")!

    expect(master.checked).toBe(false)
    expect(row1.checked).toBe(false)
    expect(row2.checked).toBe(true)

    // Toggle ON: ticks all contribution_id checkboxes inside #target-form only.
    act(() => {
      master.click()
    })

    expect(master.checked).toBe(true)
    expect(row1.checked).toBe(true)
    expect(row2.checked).toBe(true)
    expect(otherCheck.checked).toBe(true)
    expect(otherUnchecked.checked).toBe(false)
    expect(siblingRow1.checked).toBe(false)
    expect(siblingRow2.checked).toBe(true)

    // Toggle OFF: clears all contribution_id checkboxes inside #target-form only.
    act(() => {
      master.click()
    })

    expect(master.checked).toBe(false)
    expect(row1.checked).toBe(false)
    expect(row2.checked).toBe(false)
    expect(otherCheck.checked).toBe(true)
    expect(otherUnchecked.checked).toBe(false)
    expect(siblingRow1.checked).toBe(false)
    expect(siblingRow2.checked).toBe(true)
  })

  it("does not throw when rendered outside a <form>", () => {
    act(() => {
      root.render(createElement(SelectAll, { name: "contribution_id", label: "Độc lập" }))
    })
    const box = container.querySelector<HTMLInputElement>("input[type='checkbox']")!
    expect(() => {
      act(() => {
        box.click()
      })
    }).not.toThrow()
    expect(box.checked).toBe(true)
  })
})
