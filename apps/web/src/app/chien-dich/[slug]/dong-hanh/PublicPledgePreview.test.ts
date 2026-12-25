// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { PublicRewardTier } from "@/lib/pledges"

import { PublicPledgePreview } from "./PublicPledgePreview"

function assertWrappedSmBadge(el: Element | undefined | null) {
  expect(el).toBeDefined()
  expect(el).not.toBeNull()
  const classes = el!.className.split(/\s+/)
  expect(classes).toEqual(
    expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
  )
  expect(classes).not.toContain("whitespace-nowrap")
}

function makeTier(overrides: Partial<PublicRewardTier> & { id: string; title: string }): PublicRewardTier {
  return {
    campaign_id: "camp-1",
    description: "Quà tri ân người đồng hành",
    min_amount: 200_000,
    quantity_limit: 20,
    quantity_claimed: 15,
    quantity_remaining: 5,
    estimated_delivery: "2027-06-01",
    requires_shipping: true,
    shipping_note: null,
    sort_order: 1,
    is_early_bird: false,
    available_until: null,
    ...overrides,
  }
}

describe("PublicPledgePreview mobile Badge wrap + min-w-0 (DOS/Give#1348)", () => {
  it("wraps Early Bird, selected, sold-out, expired, and ambassador badges inside min-w-0 flex containers", () => {
    const html = renderToStaticMarkup(
      createElement(PublicPledgePreview, {
        campaign: {
          slug: "du-an-sach",
          title: "In sách thiếu nhi vùng cao",
          min_contribution: 50_000,
          payment_window_days: 7,
        },
        tiers: [
          makeTier({
            id: "tier-selected",
            title: "Gói Early Bird Đang Chọn",
            is_early_bird: true,
            available_until: "2027-02-01T10:00:00.000Z",
          }),
          makeTier({
            id: "tier-expired",
            title: "Gói Early Bird Hết Hạn",
            is_early_bird: true,
            available_until: "2027-01-01T10:00:00.000Z",
          }),
          makeTier({
            id: "tier-soldout",
            title: "Gói Hết Suất",
            quantity_remaining: 0,
          }),
        ],
        preselectedTierId: "tier-selected",
        requestedTierId: "tier-selected",
        accepting: true,
        activeAmbassadorRef: {
          ref_code: "MINHANH",
          display_name: "Minh Anh",
        },
        loginReturnPath: "/chien-dich/du-an-sach/dong-hanh?tier=tier-selected",
        nowIso: "2027-01-15T10:00:00.000Z",
        isRealtimeReconciled: true,
      })
    )

    const host = document.createElement("div")
    host.innerHTML = html

    for (const label of [
      "Người đồng hành lan tỏa",
      "Phần quà đã chọn",
      "Ưu đãi Early Bird",
      "Đang chọn",
      "Đã hết hạn ưu đãi",
      "Đã hết suất",
    ]) {
      const matches = Array.from(host.querySelectorAll("span")).filter((el) => el.textContent?.trim() === label)
      expect(matches.length).toBeGreaterThan(0)
      for (const badge of matches) {
        assertWrappedSmBadge(badge)
        expect(badge.parentElement?.className.split(/\s+/)).toEqual(
          expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
        )
      }
    }

    const realtimeRow = host.querySelector("[data-pledge-realtime-reconcile]")
    expect(realtimeRow?.className.split(/\s+/)).toContain("min-w-0")
  })
})
