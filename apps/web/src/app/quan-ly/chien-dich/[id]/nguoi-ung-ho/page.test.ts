// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import type { RewardTier } from "@/lib/reward-tiers"
import type { MoneyTotals } from "@/lib/statement"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const OTHER_USER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TIER_EARLY = "33333333-3333-4333-8333-333333333333"
const CONTRIB_1 = "55555555-5555-4555-8555-555555555555"
const CONTRIB_2 = "66666666-6666-4666-8666-666666666666"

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
    user: { id: USER, email: "organizer@example.vn", name: "Organizer" },
    accessToken: "organizer-jwt",
  }))
)

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  redirect: redirectMock,
  usePathname: () => `/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho`,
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
    return fakeDb(() => undefined, [])
  },
}))

const { default: CampaignSupportersPage } = await import("./page")

function makeCampaign({
  organizer_id = USER,
  type = "back" as CampaignType,
  status = "live" as CampaignStatus,
  slug = "den-go-thu-cong",
} = {}) {
  return {
    id: CAMPAIGN,
    organizer_id,
    slug,
    title: "Đèn gỗ thủ công",
    type,
    funding_model: type === "give" ? "flexible" : "all_or_nothing",
    status,
  }
}

function makeTotals(overrides: Partial<MoneyTotals> = {}) {
  return {
    id: CAMPAIGN,
    campaign_id: CAMPAIGN,
    goal_amount: 10_000_000,
    pledged_amount: 5_000_000,
    paid_amount: 4_000_000,
    unmatched_in_amount: 0,
    other_in_amount: 0,
    disbursed_amount: 0,
    refunded_amount: 0,
    refund_owed_amount: 0,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 2,
    backers_count: 2,
    ...overrides,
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

function makeRawRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CONTRIB_1,
    kind: "pledge",
    reference_code: "GV7K3M9P",
    intended_amount: 500_000,
    received_amount: 500_000,
    status: "paid",
    public_name: "Nguyễn Minh",
    is_anonymous: false,
    reward_tier_id: TIER_EARLY,
    payment_due_at: null,
    fulfillment_status: "pending",
    created_at: "2026-11-10T04:00:00Z",
    refunds: [],
    ...overrides,
  }
}

async function renderPage(
  id = CAMPAIGN,
  searchParams: Record<string, string | string[] | undefined> = {}
): Promise<string> {
  const page = await CampaignSupportersPage({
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

describe("CampaignSupportersPage (DOS/Give#1086 UX Wave 6C)", () => {
  describe("owner-only #264 isolation and session guards", () => {
    it("calls notFound() for non-UUID id without querying DB", async () => {
      await expect(renderPage("not-a-uuid")).rejects.toThrow("NEXT_NOT_FOUND")
      expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/chien-dich")
      expect(state.calls).toHaveLength(0)
      expect(state.serviceUsed).toBe(false)
    })

    it("calls notFound() for foreign organizer_id using dbAs only", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ organizer_id: OTHER_USER }) }
        return undefined
      }
      await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND")
      expect(state.tokens).toEqual(["organizer-jwt"])
      expect(state.serviceUsed).toBe(false)
    })

    it("redirects to login on PGRST301", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { error: { code: "PGRST301", message: "JWT expired" } }
        return undefined
      }
      const expected = `/auth/login?return_path=${encodeURIComponent(`/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho`)}`
      await expect(renderPage()).rejects.toThrow(`NEXT_REDIRECT:${expected}`)
      expect(redirectMock).toHaveBeenCalledWith(expected)
    })
  })

  describe("Việc cần làm tiếp priority prompt, InfoTip, and collapsible filters", () => {
    it("surfaces refund_due next-step card with 1-tap filter link, uses InfoTip + plain CSV label, and keeps filter <details> closed when unfiltered", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "back", status: "live" }) }
        if (call.target === "public_campaigns") return { data: makeTotals({ refund_owed_amount: 250_000 }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          return {
            count: 2,
            data: [
              makeRawRow({
                id: CONTRIB_1,
                reference_code: "GVREFUND1",
                status: "refund_due",
                public_name: "Lê Ẩn",
                is_anonymous: true,
              }),
              makeRawRow({ id: CONTRIB_2, reference_code: "GVOK0002" }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage()
      expect(state.serviceUsed).toBe(false)

      // Plain Vietnamese export label & InfoTip progressive disclosure
      expect(html).toContain("Tải danh sách (CSV)")
      expect(html).not.toContain("Tải CSV đối soát")
      expect(html).toContain('data-slot="infotip"')
      expect(html).toContain("Quy định bảo mật danh sách người ủng hộ và file CSV tải về")

      // Anonymous masking preserved
      expect(html).toContain("Người ủng hộ ẩn danh")
      expect(html).not.toContain("Lê Ẩn")

      // Next-step card prioritizes refunds due with 1-tap filter link
      expect(html).toContain('data-supporters-next-step="refund_due"')
      expect(html).toContain("Việc cần làm tiếp")
      expect(html).toContain("Cần hoàn trả 250.000 ₫ cho người ủng hộ")
      expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho?status=refund_due"`)
      expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan"`)

      // Filter <details> is closed when no filters are active
      const detailsTag = html.match(/<details[^>]*data-supporters-filters-disclosure="true"[^>]*>/)?.[0] ?? ""
      expect(detailsTag).not.toBe("")
      expect(detailsTag).not.toMatch(/\bopen\b/)

      // Quick status TagLink row uses gap-x-2 gap-y-4 for 44px touch targets
      expect(html).toMatch(/aria-label="Lọc nhanh theo trạng thái"[^>]*gap-x-2 gap-y-4/)
    })

    it("auto-opens filter <details> when any query/status filter is active and spaces active-filter TagLink chips with gap-x-2 gap-y-4", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: makeCampaign({ type: "back", status: "succeeded" }) }
        }
        if (call.target === "public_campaigns") return { data: makeTotals({ refund_owed_amount: 0 }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") return { count: 1, data: [makeRawRow()] }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, { q: "Minh", status: "paid" })
      const detailsTag = html.match(/<details[^>]*data-supporters-filters-disclosure="true"[^>]*>/)?.[0] ?? ""
      expect(detailsTag).toMatch(/\bopen\b/)
      expect(html).toContain("Đang lọc (2)")
      expect(html).toContain("Tải danh sách đang lọc (CSV)")
      expect(html).toMatch(/aria-label="Bộ lọc đang áp dụng"[^>]*gap-x-2 gap-y-4/)

      // Succeeded back campaign with no refunds surfaces fulfillment_ready next step
      expect(html).toContain('data-supporters-next-step="fulfillment_ready"')
      expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giao-qua"`)
    })

    it("surfaces unexplained_out next step on give campaigns when disbursements are pending", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "give", status: "live" }) }
        if (call.target === "public_campaigns") {
          return { data: makeTotals({ unexplained_out_count: 2, unexplained_out_amount: 1_500_000 }) }
        }
        if (call.target === "contributions") {
          return { count: 1, data: [makeRawRow({ kind: "donation", status: "received", reward_tier_id: null })] }
        }
        return undefined
      }

      const html = await renderPage()
      expect(html).toContain('data-supporters-next-step="unexplained_out"')
      expect(html).toContain("Còn 2 khoản chi chưa giải trình (1.500.000 ₫)")
      expect(html).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan"`)
    })

    it("stays honest when roster is empty or all clear", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "give", status: "live" }) }
        if (call.target === "public_campaigns") {
          return { data: makeTotals({ supporters_count: 0, paid_amount: 0, pledged_amount: 0 }) }
        }
        if (call.target === "contributions") return { count: 0, data: [] }
        return undefined
      }

      const emptyHtml = await renderPage()
      expect(emptyHtml).toContain('data-supporters-next-step="empty"')
      expect(emptyHtml).toContain("Chưa có lượt ủng hộ nào")

      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "give", status: "live" }) }
        if (call.target === "public_campaigns") return { data: makeTotals() }
        if (call.target === "contributions") {
          return { count: 1, data: [makeRawRow({ kind: "donation", status: "received", reward_tier_id: null })] }
        }
        return undefined
      }

      const clearHtml = await renderPage()
      expect(clearHtml).toContain('data-supporters-next-step="all_clear"')
      expect(clearHtml).toContain("Danh sách người ủng hộ đang ổn định")
      expect(clearHtml).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho?status=awaiting_transfer"`)
    })

    it("makes /giai-ngan the primary CTA when refund_owed_amount > 0 is overpaid-only (zero refund_due pledges) and keeps campaign-wide title stable across filtering/paging (DOS/Give#1094)", async () => {
      // 1. Overpaid-only: totals.refund_owed_amount > 0, but campaign-wide refund_due head count is 0
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns")
          return { data: makeCampaign({ type: "back", status: "succeeded" }) }
        if (call.target === "public_campaigns") return { data: makeTotals({ refund_owed_amount: 150_000 }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
            return { count: 0 }
          }
          return {
            count: 1,
            data: [
              makeRawRow({
                id: CONTRIB_1,
                reference_code: "GVOVER001",
                status: "paid",
                intended_amount: 500_000,
                received_amount: 650_000,
              }),
            ],
          }
        }
        return undefined
      }

      const overpaidHtml = await renderPage()
      const overpaidCard =
        overpaidHtml.match(/<section[^>]*data-supporters-next-step="refund_due"[\s\S]*?<\/section>/)?.[0] ?? ""
      expect(overpaidCard).toContain("Cần hoàn trả 150.000 ₫ cho người ủng hộ")
      expect(overpaidCard).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan"`)
      expect(overpaidCard).not.toContain("?status=refund_due")
      expect(overpaidCard).not.toContain("Lọc cam kết chờ hoàn tiền")

      // 2. Campaign-wide refund_due pledges exist even when current filtered/paged view has 0 refund_due rows
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "back", status: "live" }) }
        if (call.target === "public_campaigns") return { data: makeTotals({ refund_owed_amount: 400_000 }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
            return { count: 2 }
          }
          return {
            count: 1,
            data: [makeRawRow({ id: CONTRIB_2, reference_code: "GVPAID002", status: "paid" })],
          }
        }
        return undefined
      }

      const filteredHtml = await renderPage(CAMPAIGN, { status: "paid", page: "2" })
      const filteredCard =
        filteredHtml.match(/<section[^>]*data-supporters-next-step="refund_due"[\s\S]*?<\/section>/)?.[0] ?? ""
      expect(filteredCard).toContain("Cần hoàn trả 400.000 ₫ cho người ủng hộ")
      expect(filteredCard).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho?status=refund_due"`)
      expect(filteredCard).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/giai-ngan"`)

      // 3. When totals is null (non-public campaign), uses campaign-wide refund_due count rather than current-page count
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "back", status: "draft" }) }
        if (call.target === "public_campaigns") return { data: null }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          const selectArg = op(call, "select")
          if (selectArg?.[1] && (selectArg[1] as { head?: boolean }).head) {
            return { count: 3 }
          }
          return {
            count: 1,
            data: [makeRawRow({ id: CONTRIB_2, reference_code: "GVPAID002", status: "paid" })],
          }
        }
        return undefined
      }

      const fallbackHtml = await renderPage(CAMPAIGN, { status: "paid" })
      const fallbackCard =
        fallbackHtml.match(/<section[^>]*data-supporters-next-step="refund_due"[\s\S]*?<\/section>/)?.[0] ?? ""
      expect(fallbackCard).toContain("Có 3 cam kết đang chờ hoàn tiền")
      expect(fallbackCard).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho?status=refund_due"`)
    })

    it("uses only Give semantic tokens (zero raw Tailwind palette classes) in page.tsx", () => {
      const dir = dirname(fileURLToPath(import.meta.url))
      const src = readFileSync(resolve(dir, "page.tsx"), "utf8")
      expect(src).not.toMatch(
        /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
      )
      expect(src).not.toContain("Tải CSV đối soát")
    })
  })

  describe("1-tap CopyButton & contextual statement/unmatched deep-links (DOS/Give#1250)", () => {
    it("renders CopyButton beside RefCode, ?q= statement deep-link for confirmed rows, and /chua-khop link for awaiting-transfer rows on public campaigns", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: makeCampaign({ type: "give", status: "live", slug: "den-go-thu-cong" }) }
        }
        if (call.target === "public_campaigns") return { data: makeTotals() }
        if (call.target === "contributions") {
          return {
            count: 2,
            data: [
              makeRawRow({
                id: CONTRIB_1,
                kind: "donation",
                reference_code: "GVCONF001",
                status: "received",
                intended_amount: 500_000,
                received_amount: 500_000,
                reward_tier_id: null,
              }),
              makeRawRow({
                id: CONTRIB_2,
                kind: "donation",
                reference_code: "GVAWAIT02",
                status: "awaiting_transfer",
                intended_amount: 200_000,
                received_amount: 0,
                reward_tier_id: null,
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage()
      expect(state.serviceUsed).toBe(false)

      const rows = [...html.matchAll(/<li[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0])
      expect(rows).toHaveLength(2)

      // Row 0 (confirmed): CopyButton + public ?filter=in statement deep-link, no /chua-khop link
      expect(rows[0]).toMatch(
        /<button[^>]*type="button"[^>]*min-h-11[^>]*>[\s\S]*?Sao chép mã[\s\S]*?mã đối chiếu GVCONF001/
      )
      expect(rows[0]).toContain('href="/chien-dich/den-go-thu-cong/sao-ke?filter=in"')
      expect(rows[0]).toContain("Đối chiếu sao kê")
      expect(rows[0]).not.toContain("/chua-khop")

      // Row 1 (awaiting_transfer): CopyButton + /chua-khop link, no public statement link
      expect(rows[1]).toMatch(
        /<button[^>]*type="button"[^>]*min-h-11[^>]*>[\s\S]*?Sao chép mã[\s\S]*?mã đối chiếu GVAWAIT02/
      )
      expect(rows[1]).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/chua-khop"`)
      expect(rows[1]).toContain("Kiểm tra giao dịch chưa khớp")
      expect(rows[1]).not.toContain("/sao-ke")
    })

    it("renders both ?q= statement link and /chua-khop link for partially_paid pledges on public campaigns", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: makeCampaign({ type: "back", status: "live", slug: "den-go-thu-cong" }) }
        }
        if (call.target === "public_campaigns") return { data: makeTotals() }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          return {
            count: 2,
            data: [
              makeRawRow({
                id: CONTRIB_1,
                kind: "pledge",
                reference_code: "GVPART001",
                status: "partially_paid",
                intended_amount: 500_000,
                received_amount: 200_000,
              }),
              makeRawRow({
                id: CONTRIB_2,
                kind: "pledge",
                reference_code: "GVDUE0002",
                status: "payment_due",
                intended_amount: 500_000,
                received_amount: 0,
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage()
      const rows = [...html.matchAll(/<li[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0])
      expect(rows).toHaveLength(2)

      // partially_paid has both received money and remaining payment due
      expect(rows[0]).toContain('href="/chien-dich/den-go-thu-cong/sao-ke?filter=in"')
      expect(rows[0]).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/chua-khop"`)

      // payment_due with 0 received has only /chua-khop
      expect(rows[1]).not.toContain("/sao-ke")
      expect(rows[1]).toContain(`href="/quan-ly/chien-dich/${CAMPAIGN}/chua-khop"`)
    })

    it.each([
      ["draft campaign", { status: "draft" as CampaignStatus, slug: "bi-mat-nhap" }],
      ["under_review campaign", { status: "under_review" as CampaignStatus, slug: "cho-duyet-rieng" }],
      ["public campaign with invalid slug", { status: "live" as CampaignStatus, slug: "BAD/SLUG!" }],
      ["public campaign with >80-char slug", { status: "live" as CampaignStatus, slug: "a".repeat(81) }],
    ])("never emits public statement links or leaks private/invalid slugs for %s", async (_label, overrides) => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: makeCampaign({ type: "give", ...overrides }) }
        }
        if (call.target === "public_campaigns") return { data: null }
        if (call.target === "contributions") {
          return {
            count: 1,
            data: [
              makeRawRow({
                id: CONTRIB_1,
                kind: "donation",
                reference_code: "GVPRIV001",
                status: "received",
                intended_amount: 500_000,
                received_amount: 500_000,
                reward_tier_id: null,
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage()
      expect(html).toContain("Sao chép mã")
      expect(html).toContain("mã đối chiếu GVPRIV001")
      expect(html).not.toContain("/sao-ke")
      expect(html).not.toContain("Đối chiếu sao kê")
      // The slug might leak safely in the CSV export filename (nguoi-ung-ho-bi-mat-nhap.csv),
      // but should never leak in a statement URL. We checked for statement links above.
    })

    it("accepts a valid 80-char slug for public statement deep-links (DOS/Give#1260)", async () => {
      const slug80 = "a".repeat(80)
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: makeCampaign({ type: "give", status: "live", slug: slug80 }) }
        }
        if (call.target === "public_campaigns") return { data: makeTotals() }
        if (call.target === "contributions") {
          return {
            count: 1,
            data: [
              makeRawRow({
                id: CONTRIB_1,
                kind: "donation",
                reference_code: "GVMAX80OK",
                status: "received",
                intended_amount: 500_000,
                received_amount: 500_000,
                reward_tier_id: null,
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage()
      expect(html).toContain(`href="/chien-dich/${slug80}/sao-ke?filter=in"`)
    })
  })

  describe("Give v94E route-scoped A4 @page print CSS & print:hidden controls (DOS/Give#1299)", () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    it("emits static A4 @page print CSS, repeating thead, and print:hidden on CopyButton, filters, export, and pagination across populated and empty states", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: makeCampaign({ type: "back", status: "live", slug: "den-go-thu-cong" }) }
        }
        if (call.target === "public_campaigns") return { data: makeTotals() }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          return {
            count: 60,
            data: [
              makeRawRow({
                id: CONTRIB_1,
                kind: "pledge",
                reference_code: "GVPRT0001",
                status: "paid",
                intended_amount: 500_000,
                received_amount: 500_000,
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, { status: "paid" })
      const doc = new DOMParser().parseFromString(html, "text/html")

      const root = doc.querySelector("[data-organizer-supporters-root]")
      expect(root).not.toBeNull()
      const styleEl = root?.querySelector("style[data-organizer-supporters-print-css]")
      expect(styleEl).not.toBeNull()
      const css = styleEl?.textContent ?? ""
      expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
      expect(css).toContain("@media print {")
      expect(css).toContain("[data-organizer-supporters-root]")
      expect(css).toContain("background: #ffffff !important;")
      expect(css).toContain("color: #111318 !important;")
      expect(css).toContain("-webkit-print-color-adjust: exact;")
      expect(css).toContain("print-color-adjust: exact;")
      expect(css).toContain('[data-organizer-supporters-root] > header > p:has(> a[href^="/quan-ly/"])')
      expect(css).toContain("display: table-header-group;")
      expect(css).toContain("break-inside: auto !important;")
      expect(css).toContain("[data-supporter-row]")
      expect(css).toContain("break-inside: avoid;")
      expect(css).toContain("break-after: avoid;")
      expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
      expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

      // CopyButton carries min-h-11 + print:hidden
      const copyBtn = doc.querySelector('[data-supporter-row] button[type="button"]')
      expect(copyBtn).not.toBeNull()
      expect(copyBtn?.getAttribute("class")).toContain("min-h-11")
      expect(copyBtn?.getAttribute("class")).toContain("print:hidden")
      expect(copyBtn?.textContent).toContain("mã đối chiếu GVPRT0001")

      // Export, filter disclosure, quick-filter pills, active filter chips, row links, and pagination carry print:hidden
      expect(doc.querySelector('a[download^="nguoi-ung-ho-"]')?.getAttribute("class")).toContain("print:hidden")
      expect(doc.querySelector("[data-supporters-filters-disclosure]")?.getAttribute("class")).toContain("print:hidden")
      expect(doc.querySelector('[aria-label="Lọc nhanh theo trạng thái"]')?.getAttribute("class")).toContain(
        "print:hidden"
      )
      expect(doc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')?.getAttribute("class")).toContain("print:hidden")
      expect(doc.querySelector('nav[aria-label="Phân trang danh sách người ủng hộ"]')?.getAttribute("class")).toContain(
        "print:hidden"
      )
      const statementLink = doc.querySelector(
        '[data-supporter-row] a[href="/chien-dich/den-go-thu-cong/sao-ke?filter=in"]'
      )
      expect(statementLink?.closest("div")?.getAttribute("class")).toContain("print:hidden")

      // Print-only partial-range disclosure keeps filtered/paginated printouts honest
      const printRange = doc.querySelector("[data-supporters-print-range]")
      expect(printRange).not.toBeNull()
      expect(printRange?.getAttribute("class")).toContain("hidden")
      expect(printRange?.getAttribute("class")).toContain("print:block")
      expect(printRange?.textContent).toContain("Hiện 1–1 trong 60 lượt khớp bộ lọc (trang 1 / 2)")

      // Empty state also emits static A4 print CSS and preserves owner-only isolation
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "give", status: "live" }) }
        if (call.target === "public_campaigns") return { data: makeTotals({ supporters_count: 0 }) }
        if (call.target === "contributions") return { count: 0, data: [] }
        return undefined
      }
      const emptyHtml = await renderPage()
      const emptyDoc = new DOMParser().parseFromString(emptyHtml, "text/html")
      expect(emptyDoc.querySelector("[data-organizer-supporters-root]")).not.toBeNull()
      expect(emptyDoc.querySelector("style[data-organizer-supporters-print-css]")?.textContent ?? "").toContain(
        "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
      )
      expect(html).not.toMatch(RAW_PALETTE_CLASS)
      expect(state.serviceUsed).toBe(false)
    })

    it("wraps next-step, active-filter, status, overpaid, refund-due, and fulfillment badges inside min-w-0 containers (DOS/Give#1358)", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns")
          return { data: makeCampaign({ type: "back", status: "succeeded" }) }
        if (call.target === "public_campaigns")
          return { data: makeTotals({ type: "back", refund_owed_amount: 50_000 }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          return {
            count: 1,
            data: [
              makeRawRow({
                id: "c-wrap-1",
                kind: "pledge",
                reference_code: "GVWRP0001",
                status: "paid",
                intended_amount: 200_000,
                received_amount: 250_000,
                reward_tier_id: TIER_EARLY,
                fulfillment_status: "in_progress",
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage(CAMPAIGN, { status: "paid" })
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

      assertWrapped(doc.querySelector("[data-supporters-next-step] span.rounded.font-semibold"))
      for (const substr of ["Đang lọc (1)", "Đã thanh toán", "Chuyển thừa", "Đang chuẩn bị"]) {
        const badge = Array.from(doc.querySelectorAll("span.rounded.font-semibold")).find((el) =>
          el.textContent?.includes(substr)
        )
        assertWrapped(badge)
      }
    })
  })

  describe("1-tap organizer 'Cảm ơn người ủng hộ' button (Give v123D, DOS/Give#1638)", () => {
    it("renders ThankDonorButton only for confirmed net_received > 0 rows and hides it for awaiting/refund_due/refunded rows", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: makeCampaign({ type: "give", status: "live", slug: "den-go-thu-cong" }) }
        }
        if (call.target === "public_campaigns") return { data: makeTotals() }
        if (call.target === "contributions") {
          return {
            count: 3,
            data: [
              makeRawRow({
                id: CONTRIB_1,
                kind: "donation",
                reference_code: "GVCONF001",
                status: "received",
                intended_amount: 500_000,
                received_amount: 500_000,
                public_name: "Lê Ẩn Danh",
                is_anonymous: true,
                reward_tier_id: null,
              }),
              makeRawRow({
                id: CONTRIB_2,
                kind: "donation",
                reference_code: "GVAWAIT02",
                status: "awaiting_transfer",
                intended_amount: 200_000,
                received_amount: 0,
                reward_tier_id: null,
              }),
              makeRawRow({
                id: "77777777-7777-4777-8777-777777777777",
                kind: "donation",
                reference_code: "GVREF0003",
                status: "received",
                intended_amount: 300_000,
                received_amount: 300_000,
                refunds: [{ amount: 300_000 }],
                reward_tier_id: null,
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage()
      expect(state.serviceUsed).toBe(false)

      const doc = new DOMParser().parseFromString(html, "text/html")
      const rows = Array.from(doc.querySelectorAll("[data-supporter-row]"))
      expect(rows).toHaveLength(3)

      // Row 0: confirmed received, net_received > 0 -> renders print:hidden 44px button, masks anonymous donor
      const thankBtn0 = rows[0]?.querySelector("[data-thank-donor-trigger]")
      expect(thankBtn0).not.toBeNull()
      expect(thankBtn0?.textContent).toContain("Cảm ơn người ủng hộ")
      expect(thankBtn0?.getAttribute("class")).toContain("min-h-11")
      expect(thankBtn0?.getAttribute("class")).toContain("print:hidden")
      expect(html).not.toContain("Lê Ẩn Danh")

      // Row 1: awaiting_transfer (0 received) -> no thank button
      expect(rows[1]?.querySelector("[data-thank-donor-trigger]")).toBeNull()

      // Row 2: fully refunded (net_received === 0) -> no thank button
      expect(rows[2]?.querySelector("[data-thank-donor-trigger]")).toBeNull()
    })

    it("hides ThankDonorButton for refund_due pledges and preserves strict #264 owner-only isolation", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") return { data: makeCampaign({ type: "back", status: "live" }) }
        if (call.target === "public_campaigns") return { data: makeTotals({ refund_owed_amount: 500_000 }) }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") {
          return {
            count: 2,
            data: [
              makeRawRow({
                id: CONTRIB_1,
                kind: "pledge",
                reference_code: "GVREFUND1",
                status: "refund_due",
                intended_amount: 500_000,
                received_amount: 500_000,
              }),
              makeRawRow({
                id: CONTRIB_2,
                kind: "pledge",
                reference_code: "GVPAID002",
                status: "paid",
                intended_amount: 500_000,
                received_amount: 500_000,
              }),
            ],
          }
        }
        return undefined
      }

      const html = await renderPage()
      const doc = new DOMParser().parseFromString(html, "text/html")
      const rows = Array.from(doc.querySelectorAll("[data-supporter-row]"))
      expect(rows[0]?.querySelector("[data-thank-donor-trigger]")).toBeNull()
      expect(rows[1]?.querySelector("[data-thank-donor-trigger]")).not.toBeNull()
    })
  })

  describe("Give v130B 'In / Lưu PDF' print button (DOS/Give#1711)", () => {
    it("mounts PrintSupportersButton once in PageHeader actions beside the CSV export link across populated and empty states", async () => {
      const cases: Array<{ label: string; empty: boolean }> = [
        { label: "populated", empty: false },
        { label: "empty", empty: true },
      ]

      for (const c of cases) {
        state.handler = (call) => {
          if (call.target === "rpc:managed_campaigns") {
            return { data: makeCampaign({ type: "back", status: "live", slug: "den-go-thu-cong" }) }
          }
          if (call.target === "public_campaigns") {
            return { data: makeTotals(c.empty ? { backers_count: 0, paid_amount: 0, pledged_amount: 0 } : {}) }
          }
          if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
          if (call.target === "contributions") {
            return c.empty
              ? { count: 0, data: [] }
              : {
                  count: 1,
                  data: [makeRawRow({ id: CONTRIB_1, reference_code: "GVPRT0001" })],
                }
          }
          return undefined
        }

        const html = await renderPage()
        const doc = new DOMParser().parseFromString(html, "text/html")
        const header = doc.querySelector("[data-organizer-supporters-root] > header")
        expect(header, c.label).not.toBeNull()

        const printButtons = doc.querySelectorAll("button[data-print-supporters-button]")
        expect(printButtons.length, c.label).toBe(1)
        const printBtn = header?.querySelector("button[data-print-supporters-button]") ?? null
        expect(printBtn, c.label).not.toBeNull()
        expect(printBtn?.getAttribute("type")).toBe("button")
        expect(printBtn?.getAttribute("aria-label")).toBe("In / Lưu PDF danh sách người ủng hộ")
        expect(printBtn?.className).toContain("btn-secondary")
        expect(printBtn?.className).toContain("min-h-11")
        expect(printBtn?.className).not.toContain("min-h-9")
        expect(printBtn?.className).toContain("print:hidden")
        expect(printBtn?.className).toContain("[&_svg]:shrink-0")
        expect(printBtn?.textContent).toBe("In / Lưu PDF")
        expect(printBtn?.textContent).not.toContain("\u2014")

        const icon = printBtn?.querySelector("svg")
        expect(icon?.getAttribute("aria-hidden")).toBe("true")
        expect(icon?.getAttribute("width")).toBe("16")
        expect(icon?.getAttribute("height")).toBe("16")

        const actionsContainer = printBtn?.parentElement
        expect(actionsContainer, c.label).not.toBeNull()
        const csvLink = actionsContainer?.querySelector('a[download^="nguoi-ung-ho-"]')
        expect(csvLink, c.label).not.toBeNull()
        expect(csvLink?.getAttribute("class")).toContain("print:hidden")

        const styleEl = doc.querySelector("style[data-organizer-supporters-print-css]")
        expect(styleEl, c.label).not.toBeNull()
        expect(styleEl?.textContent ?? "", c.label).toContain(
          "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
        )
        expect(styleEl?.textContent ?? "", c.label).not.toContain("data-print-active-filters")
        expect(state.serviceUsed, c.label).toBe(false)
      }
    })

    it("renders a print-only active-filters summary when filtered, masks phone/CCCD under Decree 13, and omits it when unfiltered", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: makeCampaign({ type: "back", status: "live", slug: "den-go-thu-cong" }) }
        }
        if (call.target === "public_campaigns") return { data: makeTotals() }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") return { count: 1, data: [makeRawRow()] }
        return undefined
      }

      const filteredHtml = await renderPage(CAMPAIGN, { q: "Nguyễn Minh", status: "paid", tier: TIER_EARLY })
      const filteredDoc = new DOMParser().parseFromString(filteredHtml, "text/html")
      const printSummary = filteredDoc.querySelector("p[data-print-active-filters]")
      expect(printSummary).not.toBeNull()
      expect(printSummary?.className).toContain("hidden")
      expect(printSummary?.className).toContain("break-words")
      expect(printSummary?.className).toContain("print:block")
      expect(printSummary?.textContent).toBe(
        "Đang lọc (3): Tìm: “Nguyễn Minh” · Trạng thái: Đã thanh toán · Phần thưởng: Bản sớm"
      )
      expect(printSummary?.textContent).not.toContain("\u2014")

      const piiHtml = await renderPage(CAMPAIGN, { q: "SDT 0912345678 CCCD 079095001234" })
      const piiDoc = new DOMParser().parseFromString(piiHtml, "text/html")
      const piiSummary = piiDoc.querySelector("p[data-print-active-filters]")
      expect(piiSummary).not.toBeNull()
      expect(piiSummary?.textContent).not.toContain("0912345678")
      expect(piiSummary?.textContent).not.toContain("079095001234")

      // Shared maskPrintableCampaignQuery redacts emails (including numeric local-parts) and glued phones.
      for (const query of [
        "0912345678@example.vn",
        "lan.nguyen@example.vn",
        "lan0912345678",
        "0912345678lan",
        "lan0912 345 678",
        "lan84912345678",
        "GV0912345678",
      ]) {
        const maskedHtml = await renderPage(CAMPAIGN, { q: query })
        const maskedDoc = new DOMParser().parseFromString(maskedHtml, "text/html")
        const maskedSummary = maskedDoc.querySelector("p[data-print-active-filters]")
        expect(maskedSummary, query).not.toBeNull()
        expect(maskedSummary?.textContent, query).not.toContain(query)
        expect(maskedSummary?.textContent, query).not.toContain("912345678")
        expect(maskedSummary?.textContent, query).toContain("(đã ẩn vì có thể chứa thông tin cá nhân)")
      }

      const unfilteredHtml = await renderPage()
      const unfilteredDoc = new DOMParser().parseFromString(unfilteredHtml, "text/html")
      expect(unfilteredDoc.querySelector("p[data-print-active-filters]")).toBeNull()

      const whitespaceHtml = await renderPage(CAMPAIGN, { q: "   \t  " })
      const whitespaceDoc = new DOMParser().parseFromString(whitespaceHtml, "text/html")
      expect(whitespaceDoc.querySelector("p[data-print-active-filters]")).toBeNull()

      const paddedHtml = await renderPage(CAMPAIGN, { q: "  Nguyễn Minh  " })
      const paddedDoc = new DOMParser().parseFromString(paddedHtml, "text/html")
      expect(paddedDoc.querySelector("p[data-print-active-filters]")?.textContent).toBe(
        "Đang lọc (1): Tìm: “Nguyễn Minh”"
      )
    })

    it("masks phone, email, CCCD, and STK in visible filter chip and aria-label while keeping input value, clear href, and Vietnamese keywords intact (DOS/Give#1765)", async () => {
      state.handler = (call) => {
        if (call.target === "rpc:managed_campaigns") {
          return { data: makeCampaign({ type: "back", status: "live", slug: "den-go-thu-cong" }) }
        }
        if (call.target === "public_campaigns") return { data: makeTotals() }
        if (call.target === "reward_tiers") return { data: [makeTier(TIER_EARLY, "Bản sớm", 0)] }
        if (call.target === "contributions") return { count: 0, data: [] }
        return undefined
      }

      const piiCases = [
        {
          query: "0912345678",
          expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
          forbidden: ["0912345678", "678"],
        },
        {
          query: "donor@example.vn",
          expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
          forbidden: ["donor@example.vn", "example.vn"],
        },
        {
          query: "0912345678@example.vn",
          expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
          forbidden: ["0912345678", "example.vn"],
        },
        {
          query: "CCCD 079095001234",
          expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
          forbidden: ["079095001234", "0790", "1234"],
        },
        {
          query: "STK 19034567890123",
          expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
          forbidden: ["19034567890123", "0123"],
        },
      ]

      for (const c of piiCases) {
        const html = await renderPage(CAMPAIGN, { q: c.query })
        const doc = new DOMParser().parseFromString(html, "text/html")

        const chip = doc.querySelector(`[aria-label^="Bỏ tìm kiếm "]`)
        expect(chip, c.query).not.toBeNull()
        const ariaLabel = chip?.getAttribute("aria-label") ?? ""
        const chipText = chip?.textContent ?? ""

        expect(ariaLabel, c.query).toBe(`Bỏ tìm kiếm ${c.expected}`)
        expect(chipText, c.query).toBe(`Tìm: “${c.expected}”`)
        expect(ariaLabel, c.query).not.toContain("\u2014")
        expect(chipText, c.query).not.toContain("\u2014")
        for (const secret of c.forbidden) {
          expect(ariaLabel, `${c.query} aria-label`).not.toContain(secret)
          expect(chipText, `${c.query} chip`).not.toContain(secret)
        }

        expect(chip?.getAttribute("href"), c.query).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho`)
        const input = doc.querySelector('input#roster_q[name="q"]')
        expect(input?.getAttribute("value"), c.query).toBe(c.query)
      }

      const viHtml = await renderPage(CAMPAIGN, { q: "Nguyễn Thị Hồng Nhung" })
      const viDoc = new DOMParser().parseFromString(viHtml, "text/html")
      const viChip = viDoc.querySelector(`[aria-label^="Bỏ tìm kiếm "]`)
      expect(viChip?.getAttribute("aria-label")).toBe("Bỏ tìm kiếm Nguyễn Thị Hồng Nhung")
      expect(viChip?.textContent).toBe("Tìm: “Nguyễn Thị Hồng Nhung”")
      expect(viChip?.getAttribute("href")).toBe(`/quan-ly/chien-dich/${CAMPAIGN}/nguoi-ung-ho`)
      expect(viDoc.querySelector('input#roster_q[name="q"]')?.getAttribute("value")).toBe("Nguyễn Thị Hồng Nhung")

      // Invisible-only query must omit the chip, chip group, and print summary cleanly.
      const invisibleHtml = await renderPage(CAMPAIGN, { q: "\u200b\u200c\uFEFF" })
      const invisibleDoc = new DOMParser().parseFromString(invisibleHtml, "text/html")
      expect(invisibleDoc.querySelector(`[aria-label^="Bỏ tìm kiếm "]`)).toBeNull()
      expect(invisibleDoc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')).toBeNull()
      expect(invisibleDoc.querySelector("p[data-print-active-filters]")).toBeNull()
      expect(
        invisibleDoc.querySelector("[data-supporters-filters-disclosure] summary")?.textContent ?? ""
      ).not.toContain("Đang lọc")
      expect(state.serviceUsed).toBe(false)
    })
  })
})
