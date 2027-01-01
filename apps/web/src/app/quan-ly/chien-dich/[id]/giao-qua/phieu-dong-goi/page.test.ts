// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import type { FulfillmentPledge } from "@/lib/fulfillment"
import { PACKING_SLIPS_BATCH_MAX } from "@/lib/fulfillment-workbench"
import type { RewardTier } from "@/lib/reward-tiers"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import { PrintPackingSlipsButton } from "./PrintPackingSlipsButton"

const USER = "11111111-1111-4111-8111-111111111111"
const OTHER_USER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TIER_EARLY = "33333333-3333-4333-8333-333333333333"
const TIER_DELUXE = "44444444-4444-4444-8444-444444444444"
const PLEDGE_1 = "55555555-5555-4555-8555-555555555555"
const PLEDGE_2 = "66666666-6666-4666-8666-666666666666"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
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
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: requireSessionMock,
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.serviceUsed = true
    return fakeDb(() => undefined, state.calls)
  },
}))

const { default: PackingSlipsPage, dynamic, metadata } = await import("./page")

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

function makeTier(id: string, title: string, sort_order: number, requires_shipping = true): RewardTier {
  return {
    id,
    campaign_id: CAMPAIGN,
    title,
    description: null,
    min_amount: 200_000,
    quantity_limit: null,
    quantity_claimed: 1,
    estimated_delivery: "2027-03-01",
    requires_shipping,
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
    public_name: "Trần Thu Hà",
    is_anonymous: false,
    intended_amount: 450_000,
    received_amount: 450_000,
    reward_tier_id: TIER_EARLY,
    shipping_address: {
      recipient: "Trần Thu Hà",
      phone: "0901234567",
      address: "12 Lê Lợi, Quận 1, TP.HCM",
      note: "Giao giờ hành chính",
    },
    fulfillment_status: "in_progress",
    fulfillment_note: "Hộp quà xanh",
    fulfillment_updated_at: "2026-11-15T08:30:00Z",
    created_at: "2026-11-10T04:00:00Z",
    ...overrides,
  }
}

async function renderPage(
  id = CAMPAIGN,
  searchParams: Record<string, string | string[] | undefined> = {}
): Promise<string> {
  const page = await PackingSlipsPage({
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
  state.tokens.length = 0
  state.serviceUsed = false
})

describe("PackingSlipsPage (DOS/Give#420)", () => {
  it("exports dynamic='force-dynamic' and noindex/nofollow robots metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })

  describe("security & owner-only guards (#264)", () => {
    it("calls requireSession with safe fallback returnPath and triggers notFound() on invalid UUID without querying DB", async () => {
      await expect(renderPage("bad-id")).rejects.toThrow("NEXT_NOT_FOUND")
      expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/chien-dich")
      expect(notFoundMock).toHaveBeenCalledTimes(1)
      expect(state.calls).toHaveLength(0)
      expect(state.serviceUsed).toBe(false)
    })

    it.each([
      ["PGRST301 on campaign lookup", "rpc:managed_campaigns", "PGRST301"],
      ["PGRST303 on contributions lookup", "contributions", "PGRST303"],
    ] as const)("redirects to login with safe return_path on %s", async (_label, failingTarget, code) => {
      state.handler = (call) => {
        if (call.target === failingTarget) return { error: { code, message: "JWT expired" } }
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 1)] }
        if (call.target === "campaign_surveys") return { data: null }
        return { data: [], count: 0 }
      }

      const expectedUrl = `/auth/login?return_path=${encodeURIComponent(
        `/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/phieu-dong-goi`
      )}`
      await expect(renderPage(CAMPAIGN)).rejects.toThrow(`NEXT_REDIRECT:${expectedUrl}`)
      expect(redirectMock).toHaveBeenCalledWith(expectedUrl)
      expect(state.serviceUsed).toBe(false)
    })

    it.each([
      ["missing campaign", () => null],
      ["foreign organizer_id (co-organizer/other user)", () => makeCampaign({ organizer_id: OTHER_USER })],
      ["give campaign", () => makeCampaign({ type: "give", status: "closed" })],
    ])("returns 404 via notFound() on %s using dbAs only", async (_label, getRow) => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: getRow() }
        return undefined
      }

      await expect(renderPage(CAMPAIGN)).rejects.toThrow("NEXT_NOT_FOUND")
      expect(state.tokens).toEqual(["creator-jwt"])
      expect(state.serviceUsed).toBe(false)
      expect(notFoundMock).toHaveBeenCalledTimes(1)
    })

    it.each([
      ["live", "Đang gây quỹ"],
      ["failed", "Không đạt mục tiêu"],
    ] as const)("locks packing slips with zero pledge queries when campaign status is %s", async (status, label) => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status }) }
        return undefined
      }

      const html = await renderPage()
      expect(state.serviceUsed).toBe(false)
      expect(state.calls.map((c) => c.target)).toEqual(["rpc:managed_campaigns"])
      expect(html).toContain("Chỉ in phiếu đóng gói được khi dự án đã gây quỹ thành công.")
      expect(html).toContain(`>${label}<`)
      expect(html).not.toContain("data-shipping-manifest")
      expect(html).not.toContain("data-packing-slips-print-css")
    })
  })

  describe("A4 packing slips, shipping manifest, privacy & batch cap", () => {
    it("renders privacy notice, shipping manifest, A4 slips with RefCode/shippingLines/survey answers/checklists, and zero PII in links", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") {
          return {
            data: [makeTier(TIER_DELUXE, "Bản đặc biệt", 2), makeTier(TIER_EARLY, "Bản sớm", 1)],
          }
        }
        if (call.target === "campaign_surveys") {
          return {
            data: {
              id: "surv-1",
              campaign_id: CAMPAIGN,
              title: "Khảo sát chọn màu",
              intro: null,
              questions: [
                { id: "color", label: "Màu gỗ", type: "choice", required: true, options: ["Sồi", "Óc chó"] },
                { id: "engrave", label: "Tên khắc", type: "text", required: false },
              ],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: null,
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-12T00:00:00Z",
            },
          }
        }
        if (call.target === "contributions") {
          return {
            count: 2,
            data: [
              makePledge({ id: PLEDGE_1, reference_code: "GVBK1001", reward_tier_id: TIER_EARLY }),
              makePledge({
                id: PLEDGE_2,
                reference_code: "GVBK1002",
                public_name: null,
                is_anonymous: true,
                reward_tier_id: TIER_DELUXE,
                shipping_address: null,
                fulfillment_status: null,
                fulfillment_note: null,
              }),
            ],
          }
        }
        if (call.target === "pledge_survey_responses") {
          return {
            data: [
              {
                id: "resp-1",
                survey_id: "surv-1",
                campaign_id: CAMPAIGN,
                contribution_id: PLEDGE_1,
                answers: { color: "Óc chó", engrave: "Thu Hà" },
                submitted_at: "2026-11-13T04:00:00Z",
                updated_at: "2026-11-13T04:00:00Z",
              },
            ],
          }
        }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, { tier: TIER_EARLY, status: "in_progress" })
      expect(state.serviceUsed).toBe(false)

      // Contributions query strictly enforces paid pledges + active tier & fulfillment_status filters
      const contribCall = state.calls.find((c) => c.target === "contributions")
      expect(contribCall).toBeDefined()
      const eqOps = contribCall!.ops.filter(([name]) => name === "eq").map(([, col, val]) => [col, val])
      expect(eqOps).toContainEqual(["campaign_id", CAMPAIGN])
      expect(eqOps).toContainEqual(["kind", "pledge"])
      expect(eqOps).toContainEqual(["status", "paid"])
      expect(eqOps).toContainEqual(["reward_tier_id", TIER_EARLY])
      expect(eqOps).toContainEqual(["fulfillment_status", "in_progress"])

      // Privacy warning & print button
      expect(html).toContain("data-privacy-notice")
      expect(html).toContain("Không chụp màn hình, đăng công khai hoặc chia sẻ")
      expect(html).toContain("Chi tiết quy định bảo mật thông tin giao quà")
      expect(html).toContain("In / Lưu phiếu đóng gói (A4 PDF)")

      // Pre-print readiness strip with 1-click remediation links back to /giao-qua (DOS/Give#1109)
      expect(html).toContain("data-preprint-readiness")
      expect(html).toContain("Cần bổ sung thông tin")
      expect(html).toContain("1 / 2")
      expect(html).toContain('data-readiness-fix="address"')
      expect(html).toContain(
        `href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?tier=${TIER_EARLY}&amp;status=in_progress"`
      )
      expect(html).toContain('data-readiness-fix="survey"')
      expect(html).toContain(
        `href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?tier=${TIER_EARLY}&amp;status=in_progress&amp;survey=missing"`
      )

      // Shipping Manifest summary & accessible Table region (DOS/Give#675)
      expect(html).toContain("data-shipping-manifest")
      expect(html).toContain("overflow-x-auto print:overflow-visible")
      expect(html).toContain('role="region"')
      expect(html).toContain('tabindex="0"')
      expect(html).toContain('aria-label="Bảng tổng hợp soạn hàng theo phần thưởng"')
      expect(html).toContain('data-slot="table-container"')
      expect(html).toContain("Bảng tổng hợp soạn hàng (A4)")
      expect(html.indexOf("Bản sớm")).toBeLessThan(html.indexOf("Bản đặc biệt"))
      expect(html).toContain("1 phiếu cần vận chuyển nhưng chưa có địa chỉ.")
      expect(html).toContain("1 phiếu chưa có phản hồi khảo sát.")

      // Individual packing slips
      expect(html).toContain('data-packing-slip="GVBK1001"')
      expect(html).toContain('data-packing-slip="GVBK1002"')
      expect(html).toMatch(/<span[^>]*translate="no"[^>]*font-mono[^>]*>GVBK1001<\/span>/)
      expect(html).toContain("Người nhận: Trần Thu Hà")
      expect(html).toContain("Số điện thoại: 0901234567")
      expect(html).toContain("Địa chỉ: 12 Lê Lợi, Quận 1, TP.HCM")
      expect(html).toContain("Giao giờ hành chính")
      expect(html).toContain("Màu gỗ:")
      expect(html).toContain(">Óc chó<")
      expect(html).toContain("Tên khắc:")
      expect(html).toContain(">Thu Hà<")
      expect(html).toContain("Hộp quà xanh")
      expect(html).toContain("Kiểm tra đóng gói")
      expect(html).toContain("Chưa trả lời khảo sát")
      expect(html).toContain("Chưa có địa chỉ giao hàng")

      // No shipping PII appears inside any href attribute
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])
      for (const href of hrefs) {
        expect(href).not.toContain("0901234567")
        expect(href).not.toContain("Lê Lợi")
      }
    })

    it("caps printable slips at PACKING_SLIPS_BATCH_MAX with explicit batch notice and filter-preserving pagination", async () => {
      const batchPledges = Array.from({ length: 120 }, (_, i) =>
        makePledge({
          id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
          reference_code: `GVBK${String(2001 + i)}`,
        })
      )
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 1)] }
        if (call.target === "contributions") return { count: 240, data: batchPledges }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, { tier: TIER_EARLY, page: "1" })
      const slips = [...html.matchAll(/data-packing-slip="[^"]+"/g)]
      expect(slips).toHaveLength(PACKING_SLIPS_BATCH_MAX)
      expect(html).toContain("data-batch-cap-notice")
      expect(html).toContain(`Giới hạn ${PACKING_SLIPS_BATCH_MAX} phiếu mỗi đợt in`)
      expect(html).toContain("Đợt 1 / 3")
      expect(html).toContain(
        `href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua/phieu-dong-goi?tier=${TIER_EARLY}&amp;page=2"`
      )
      expect(html).toContain(">Đợt sau<")
      expect(html).not.toContain(">Đợt trước<")
    })

    it("shows empty state and disables print button when no paid pledges match active filters", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 1)] }
        if (call.target === "contributions") return { count: 0, data: [] }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, { q: "KHONGCO" })
      expect(html).toContain("Không có lượt ủng hộ đã thanh toán nào khớp bộ lọc.")
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*In \/ Lưu phiếu đóng gói \(A4 PDF\)/)
      expect(html).toContain("data-packing-slips-print-css")
    })

    it("renders scan-truncated notice, printed A4 manifest caveat, '+' total labels, and consistent batch-cap pages", async () => {
      let scanBatch = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 1)] }
        if (call.target === "campaign_surveys") return { data: null }
        if (call.target === "contributions") {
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

      const html = await renderPage(CAMPAIGN, { q: "GVBK", page: "1" })
      expect(html).toContain("data-scan-truncated-notice")
      expect(html).toContain("data-manifest-truncated-caveat")
      expect(html).toContain("Đợt 1 / 50+ · Phiếu 1–100 / 5.000+")
      expect(html).toContain("tổng số 5.000+ lượt ủng hộ (Đợt 1 / 50+)")
      expect(html).toContain("Đợt 1 / 50+ (5.000+ phiếu)")

      // Out-of-range page > totalPages keeps batch-cap notice consistent with pagination denominator
      state.calls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 1)] }
        if (call.target === "campaign_surveys") return { data: null }
        if (call.target === "contributions") {
          return op(call, "range")
            ? { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
            : { count: 240 }
        }
        return undefined
      }
      const emptyPageHtml = await renderPage(CAMPAIGN, { page: "5" })
      expect(emptyPageHtml).toContain("tổng số 240 lượt ủng hộ (Đợt 5 / 5)")
      expect(emptyPageHtml).toContain("Đợt 5 / 5 (240 phiếu)")
    })

    it("shows 'Sẵn sàng in' readiness badge without remediation links when all slips have addresses and survey responses", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 1)] }
        if (call.target === "campaign_surveys") return { data: null }
        if (call.target === "contributions") {
          return {
            count: 1,
            data: [makePledge({ id: PLEDGE_1, reference_code: "GVBK3001", reward_tier_id: TIER_EARLY })],
          }
        }
        return undefined
      }

      const html = await renderPage(CAMPAIGN)
      expect(html).toContain("data-preprint-readiness")
      expect(html).toContain(">Sẵn sàng in<")
      expect(html).toContain("1 / 1")
      expect(html).not.toContain('data-readiness-fix="address"')
      expect(html).not.toContain('data-readiness-fix="survey"')
    })

    it("treats closed surveys as informational for pre-print readiness while keeping missing-survey count visible", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 1)] }
        if (call.target === "campaign_surveys") {
          return {
            data: {
              id: "surv-closed",
              campaign_id: CAMPAIGN,
              title: "Khảo sát đã đóng",
              intro: null,
              questions: [{ id: "color", label: "Màu gỗ", type: "choice", required: true, options: ["Sồi", "Óc chó"] }],
              published_at: "2026-11-12T00:00:00Z",
              closed_at: "2026-11-20T00:00:00Z",
              created_at: "2026-11-11T00:00:00Z",
              updated_at: "2026-11-20T00:00:00Z",
            },
          }
        }
        if (call.target === "contributions") {
          return {
            count: 2,
            data: [
              makePledge({ id: PLEDGE_1, reference_code: "GVBK4001", reward_tier_id: TIER_EARLY }),
              makePledge({ id: PLEDGE_2, reference_code: "GVBK4002", reward_tier_id: TIER_EARLY }),
            ],
          }
        }
        if (call.target === "pledge_survey_responses") {
          return {
            data: [
              {
                id: "resp-closed-1",
                survey_id: "surv-closed",
                campaign_id: CAMPAIGN,
                contribution_id: PLEDGE_1,
                answers: { color: "Sồi" },
                submitted_at: "2026-11-13T04:00:00Z",
                updated_at: "2026-11-13T04:00:00Z",
              },
            ],
          }
        }
        return undefined
      }

      const html = await renderPage(CAMPAIGN)
      expect(html).toContain("data-preprint-readiness")
      expect(html).toContain(">Sẵn sàng in<")
      expect(html).not.toContain(">Cần bổ sung thông tin<")
      expect(html).toMatch(/data-readiness-metric="ready"[\s\S]*?<dd[^>]*>2 \/ 2<\/dd>/)
      expect(html).toContain('data-readiness-metric="missing-survey"')
      expect(html).toMatch(/data-readiness-metric="missing-survey"[\s\S]*?<dd[^>]*text-fg[^>]*>1<\/dd>/)
      expect(html).toContain("Chưa trả lời khảo sát")
    })

    it("renders route-scoped A4 @page print CSS, multi-page splittable shipping manifest, and screen-only min-h-11 GV CopyButtons (DOS/Give#1272)", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") {
          return {
            data: [makeTier(TIER_EARLY, "Bản sớm", 1), makeTier(TIER_DELUXE, "Bản đặc biệt", 2)],
          }
        }
        if (call.target === "campaign_surveys") return { data: null }
        if (call.target === "contributions") {
          return {
            count: 3,
            data: [
              makePledge({ id: PLEDGE_1, reference_code: "GVBK5001", reward_tier_id: TIER_EARLY }),
              makePledge({ id: PLEDGE_2, reference_code: "  GVBK5002  ", reward_tier_id: TIER_DELUXE }),
              makePledge({
                id: "77777777-7777-4777-8777-777777777777",
                reference_code: "   ",
                reward_tier_id: TIER_EARLY,
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage(CAMPAIGN)
      const doc = document.implementation.createHTMLDocument()
      doc.body.innerHTML = html

      // Route-scoped static A4 @page + @media print CSS inside [data-packing-slips-root]
      const rootEl = doc.querySelector("[data-packing-slips-root]")
      expect(rootEl).not.toBeNull()
      const printStyle = rootEl?.querySelector("style[data-packing-slips-print-css]")
      expect(printStyle).not.toBeNull()
      const css = printStyle?.textContent ?? ""
      expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
      expect(css).toContain("@media print")
      expect(css).toContain("display: table-header-group;")
      expect(css).toContain("background: #ffffff !important;")
      expect(css).toContain("color: #111318 !important;")
      expect(css).toContain("[data-shipping-manifest]")
      expect(css).toContain("break-inside: auto !important;")
      expect(css).toContain("[data-packing-slip]")
      expect(css).toContain("break-inside: avoid;")

      // Multi-tier manifest section MUST NOT wrap whole container in print:break-inside-avoid or .card
      const manifest = doc.querySelector("section[data-shipping-manifest]")
      expect(manifest).not.toBeNull()
      expect(manifest?.className).not.toContain("print:break-inside-avoid")
      expect(manifest?.classList.contains("card")).toBe(false)
      expect(manifest?.className).toContain("print:break-inside-auto")

      // Individual manifest body rows and packing slips keep break-inside-avoid protection
      const manifestRows = Array.from(manifest?.querySelectorAll("tbody tr") ?? [])
      expect(manifestRows).toHaveLength(2)
      for (const row of manifestRows) {
        expect(row.className).toContain("print:break-inside-avoid")
      }

      // Slip 1 & Slip 2 render screen-only (min-h-11 print:hidden) disambiguated CopyButtons; blank Slip 3 omits CopyButton
      const slip1 = doc.querySelector('li[data-packing-slip="GVBK5001"]')
      const slip1Copy = slip1?.querySelector('button[type="button"]')
      expect(slip1Copy).not.toBeNull()
      expect(slip1Copy?.className).toContain("min-h-11")
      expect(slip1Copy?.className).toContain("print:hidden")
      expect(slip1Copy?.textContent).toContain("Sao chép")
      expect(slip1Copy?.textContent).toContain("mã phiếu GVBK5001")
      expect(slip1?.className).toContain("print:break-inside-avoid")

      const slip2 = doc.querySelector('li[data-packing-slip="  GVBK5002  "]')
      const slip2Copy = slip2?.querySelector('button[type="button"]')
      expect(slip2Copy).not.toBeNull()
      expect(slip2Copy?.className).toContain("min-h-11")
      expect(slip2Copy?.className).toContain("print:hidden")
      expect(slip2Copy?.textContent).toContain("mã phiếu GVBK5002")

      const blankSlip = doc.querySelector('li[data-packing-slip="   "]')
      expect(blankSlip).not.toBeNull()
      expect(blankSlip?.querySelector('button[type="button"]')).toBeNull()

      // Semantic DESIGN.md tokens only (zero raw Tailwind palette classes)
      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
      )

      // Preprint readiness & per-slip fulfillment badges wrap inside min-w-0 containers while preserving print border tokens (DOS/Give#1358)
      const readinessBadge = doc.querySelector("[data-preprint-readiness] span.rounded.font-semibold")
      const slipBadge = doc.querySelector('li[data-packing-slip="GVBK5001"] span.rounded.font-semibold')
      for (const badge of [readinessBadge, slipBadge]) {
        expect(badge).not.toBeNull()
        const classes = badge!.className.split(/\s+/)
        expect(classes).toEqual(
          expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
        )
        expect(classes).not.toContain("whitespace-nowrap")
        expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
          expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
        )
      }
      expect(slipBadge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["print:border", "print:border-border", "print:bg-bg", "print:text-fg"])
      )
    })

    it("masks PII in printed manifest filter summary while preserving raw q in navigation hrefs (DOS/Give#1750)", async () => {
      const cases = [
        {
          q: "0912345678@example.vn",
          expected: "Từ khóa: “(đã ẩn vì có thể chứa thông tin cá nhân)”",
          forbidden: ["0912345678", "example.vn"],
        },
        {
          q: "lan0912345678",
          expected: "Từ khóa: “(đã ẩn vì có thể chứa thông tin cá nhân)”",
          forbidden: ["0912345678", "912345678", "678"],
        },
        {
          q: "GV0912345678",
          expected: "Từ khóa: “(đã ẩn vì có thể chứa thông tin cá nhân)”",
          forbidden: ["0912345678", "912345678", "678"],
        },
        {
          q: "+84.912.345.678",
          expected: "Từ khóa: “(đã ẩn vì có thể chứa thông tin cá nhân)”",
          forbidden: ["+84.912.345.678", "912.345.678", "678"],
        },
        {
          q: "STK 079095001234",
          expected: "Từ khóa: “(đã ẩn vì có thể chứa thông tin cá nhân)”",
          forbidden: ["079095001234", "0790", "1234"],
        },
      ] as const

      for (const { q, expected, forbidden } of cases) {
        state.calls.length = 0
        state.handler = (call) => {
          if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
          if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 1)] }
          if (call.target === "campaign_surveys") return { data: null }
          if (call.target === "contributions") {
            return {
              count: 1,
              data: [
                makePledge({
                  id: PLEDGE_1,
                  reference_code: "GVBK6001",
                  public_name: q,
                  reward_tier_id: TIER_EARLY,
                }),
              ],
            }
          }
          return undefined
        }

        const html = await renderPage(CAMPAIGN, { q })
        const doc = document.implementation.createHTMLDocument()
        doc.body.innerHTML = html
        const manifest = doc.querySelector("section[data-shipping-manifest]")
        expect(manifest, q).not.toBeNull()
        const filterLine = Array.from(manifest!.querySelectorAll("p")).find((el) =>
          (el.textContent ?? "").startsWith("Bộ lọc:")
        )
        expect(filterLine?.textContent, q).toBe(`Bộ lọc: ${expected}`)
        const manifestText = manifest!.textContent ?? ""
        for (const leak of forbidden) {
          expect(manifestText, `${q} leaked ${leak}`).not.toContain(leak)
        }

        // Raw q stays only in navigation hrefs back to /giao-qua.
        const backLink = Array.from(doc.querySelectorAll("a[href]")).find((a) =>
          (a.getAttribute("href") ?? "").startsWith(`/quan-ly/chien-dich/${CAMPAIGN}/giao-qua?`)
        )
        expect(backLink, q).toBeDefined()
        const backUrl = new URL(backLink!.getAttribute("href")!, "https://give.vn")
        expect(backUrl.searchParams.get("q"), q).toBe(q)
      }

      // Whitespace-only q is omitted from the printed manifest filter summary.
      state.calls.length = 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ status: "succeeded" }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 1)] }
        if (call.target === "campaign_surveys") return { data: null }
        if (call.target === "contributions") {
          return {
            count: 1,
            data: [makePledge({ id: PLEDGE_1, reference_code: "GVBK6002", reward_tier_id: TIER_EARLY })],
          }
        }
        return undefined
      }
      const wsHtml = await renderPage(CAMPAIGN, { q: "   \t  " })
      const wsDoc = document.implementation.createHTMLDocument()
      wsDoc.body.innerHTML = wsHtml
      const wsManifestText = wsDoc.querySelector("section[data-shipping-manifest]")?.textContent ?? ""
      expect(wsManifestText).not.toContain("Từ khóa:")
      expect(wsManifestText).not.toContain("Bộ lọc:")
    })
  })
})

describe("PrintPackingSlipsButton", () => {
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
    vi.restoreAllMocks()
  })

  it("calls window.print() when clicked and respects disabled state", () => {
    const originalPrint = window.print
    const printMock = vi.fn()
    Object.defineProperty(window, "print", { value: printMock, configurable: true, writable: true })

    try {
      act(() => {
        root.render(createElement(PrintPackingSlipsButton))
      })
      const btn = container.querySelector<HTMLButtonElement>("button")!
      expect(btn.disabled).toBe(false)
      act(() => {
        btn.click()
      })
      expect(printMock).toHaveBeenCalledTimes(1)

      act(() => {
        root.render(createElement(PrintPackingSlipsButton, { disabled: true }))
      })
      expect(btn.disabled).toBe(true)
    } finally {
      Object.defineProperty(window, "print", { value: originalPrint, configurable: true, writable: true })
    }
  })
})
