import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { PublicRewardTier } from "@/lib/pledges"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { findMostPopularTierId, RewardTierComparisonMatrix } = await import("./RewardTierComparisonMatrix")

const makeTier = (overrides: Partial<PublicRewardTier> = {}): PublicRewardTier => ({
  id: "11111111-1111-4111-8111-111111111111",
  campaign_id: "22222222-2222-4222-8222-222222222222",
  title: "Gói Tiêu chuẩn",
  description: "1 hộp game",
  min_amount: 490_000,
  quantity_limit: 50,
  quantity_claimed: 12,
  quantity_remaining: 38,
  estimated_delivery: "2027-01-01",
  requires_shipping: true,
  shipping_note: null,
  sort_order: 0,
  is_early_bird: false,
  available_until: null,
  ...overrides,
})

describe("RewardTierComparisonMatrix (DOS/Give#1809)", () => {
  it("returns null for empty tiers and identifies the highest claimed tier when > 0", () => {
    expect(findMostPopularTierId([])).toBeNull()
    expect(
      findMostPopularTierId([
        { id: "a", quantity_claimed: 0, sort_order: 0 },
        { id: "b", quantity_claimed: 0, sort_order: 1 },
      ])
    ).toBeNull()
    expect(
      findMostPopularTierId([
        { id: "a", quantity_claimed: 15, sort_order: 1 },
        { id: "b", quantity_claimed: 24, sort_order: 2 },
        { id: "c", quantity_claimed: 24, sort_order: 0 },
      ])
    ).toBe("c")
    expect(RewardTierComparisonMatrix({ tiers: [], slug: "ky-su", open: true, closedNote: "Đã đóng." })).toBeNull()
  })

  it("renders responsive semantic table and mobile stacked cards with Early Bird, Phổ biến nhất, min-h-11 CTAs, and zero em-dashes", () => {
    const now = new Date("2026-12-01T00:00:00.000Z")
    const tiers = [
      makeTier({ id: "t1", title: "Gói Tiêu chuẩn", quantity_claimed: 45, quantity_remaining: 5, sort_order: 0 }),
      makeTier({
        id: "t2",
        title: "Gói Early Bird Combo",
        min_amount: 950_000,
        quantity_limit: 20,
        quantity_claimed: 12,
        quantity_remaining: 8,
        is_early_bird: true,
        available_until: "2026-12-10T10:00:00.000Z",
        sort_order: 1,
      }),
      makeTier({
        id: "t3",
        title: "Gói Hết Suất",
        min_amount: 2_500_000,
        quantity_limit: 10,
        quantity_claimed: 10,
        quantity_remaining: 0,
        requires_shipping: false,
        sort_order: 2,
      }),
    ]

    const html = renderToStaticMarkup(
      createElement(RewardTierComparisonMatrix, {
        tiers,
        slug: "ky-su-dai-viet",
        open: true,
        closedNote: "Đã đóng.",
        now,
        ambassadorRef: "ambassador12",
      })
    )

    expect(html).toContain("So sánh gói quà")
    expect(html).toContain("<table")
    expect(html).toContain('role="region"')
    expect(html).toContain("Phổ biến nhất")
    expect(html).toContain("Early Bird")
    expect(html).toContain("Ưu đãi đến")
    expect(html).toContain("Hết suất")
    expect(html).toContain("Cần địa chỉ")
    expect(html).toContain("Không cần giao")
    expect(html).toContain("min-h-11")
    expect(html).toContain("ref=ambassador12")
    expect(html).not.toContain("rounded-full")
    expect(html).not.toContain("\u2014")
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })
})
