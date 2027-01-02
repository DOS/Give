// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { PublicRewardTier } from "@/lib/pledges"

import {
  CampaignPrelaunchVipPanel,
  formatPrelaunchVipCountdown,
  selectPrelaunchPreviewTiers,
} from "./CampaignPrelaunchVipPanel"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

// 2026-12-30 10:00:00 Asia/Ho_Chi_Minh (UTC+7)
const NOW_MS = Date.parse("2026-12-30T03:00:00.000Z")

function tierFixture(overrides: Partial<PublicRewardTier> = {}): PublicRewardTier {
  return {
    id: "tier-1",
    campaign_id: "camp-1",
    title: "Gói Đồng Hành",
    description: "Quà tri ân",
    min_amount: 500_000,
    quantity_limit: null,
    quantity_claimed: 0,
    quantity_remaining: null,
    estimated_delivery: "2027-06-01",
    requires_shipping: true,
    shipping_note: null,
    sort_order: 2,
    is_early_bird: false,
    available_until: null,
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
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe("CampaignPrelaunchVipPanel (DOS/Give#1812, Give v139E)", () => {
  it("computes Vietnam-calendar countdown cleanly including midnight boundary and launch day", () => {
    const future = formatPrelaunchVipCountdown("2027-01-02T05:30:00.000Z", NOW_MS)
    expect(future).not.toBeNull()
    expect(future?.days).toBe(3)
    expect(future?.hours).toBe(2)
    expect(future?.minutes).toBe(30)
    expect(future?.isToday).toBe(false)
    expect(future?.headline).toBe("Mở sau 3 ngày")
    expect(future?.detail).toBe("Còn 3 ngày 2 giờ 30 phút")
    expect(future?.launchDateText).toBe("02/01/2027")

    // 50 hours remaining across 3 Vietnam calendar days (23:00 30/12 -> 01:00 02/01 VN)
    const fiftyHours = formatPrelaunchVipCountdown("2027-01-01T18:00:00.000Z", Date.parse("2026-12-30T16:00:00.000Z"))
    expect(fiftyHours?.days).toBe(3)
    expect(fiftyHours?.headline).toBe("Mở sau 3 ngày")
    expect(fiftyHours?.detail).toBe("Còn 2 ngày 2 giờ")

    // Crosses Vietnam midnight (2026-12-31 00:30 VN) -> 1 calendar day, 14h30m elapsed
    const nextVnDay = formatPrelaunchVipCountdown("2026-12-30T17:30:00.000Z", NOW_MS)
    expect(nextVnDay?.isToday).toBe(false)
    expect(nextVnDay?.days).toBe(1)
    expect(nextVnDay?.headline).toBe("Mở sau 1 ngày")
    expect(nextVnDay?.detail).toBe("Còn 14 giờ 30 phút")

    // Same Vietnam calendar day (2026-12-30 21:00 VN)
    const sameDay = formatPrelaunchVipCountdown("2026-12-30T14:00:00.000Z", NOW_MS)
    expect(sameDay?.isToday).toBe(true)
    expect(sameDay?.headline).toBe("Sắp mở trong hôm nay")

    // Past / invalid timestamps return null
    expect(formatPrelaunchVipCountdown("2026-12-30T02:59:59.000Z", NOW_MS)).toBeNull()
    expect(formatPrelaunchVipCountdown("not-a-date", NOW_MS)).toBeNull()
    expect(formatPrelaunchVipCountdown(null, NOW_MS)).toBeNull()
  })

  it("prioritizes Early Bird and quantity-limited tiers first and caps at 3 items", () => {
    const tiers = [
      tierFixture({ id: "unlimited", title: "Gói Cơ Bản", sort_order: 0 }),
      tierFixture({ id: "limited-2", title: "Gói Giới Hạn 2", quantity_limit: 50, sort_order: 3 }),
      tierFixture({
        id: "eb-limited",
        title: "Super Early Bird",
        is_early_bird: true,
        quantity_limit: 20,
        sort_order: 4,
      }),
      tierFixture({ id: "eb-open", title: "Early Bird", is_early_bird: true, sort_order: 5 }),
      tierFixture({ id: "limited-1", title: "Gói Giới Hạn 1", quantity_limit: 10, sort_order: 1 }),
    ]

    const selected = selectPrelaunchPreviewTiers(tiers, 3)
    expect(selected.map((t) => t.id)).toEqual(["eb-limited", "eb-open", "limited-1"])
  })

  it("renders VIP countdown, Early Bird email CTA, calendar reminder, and read-only tier preview without pledge links", () => {
    const tiers = [
      tierFixture({
        id: "eb-1",
        title: "Super Early Bird",
        min_amount: 399_000,
        is_early_bird: true,
        quantity_limit: 30,
        available_until: "2027-01-10T16:59:00.000Z",
      }),
      tierFixture({ id: "std-1", title: "Gói Tiêu Chuẩn", min_amount: 599_000, quantity_limit: 100, sort_order: 1 }),
      tierFixture({ id: "std-2", title: "Gói Combo", min_amount: 999_000, sort_order: 2 }),
      tierFixture({ id: "std-3", title: "Gói Doanh Nghiệp", min_amount: 2_500_000, sort_order: 3 }),
    ]

    const html = renderToStaticMarkup(
      createElement(CampaignPrelaunchVipPanel, {
        slug: "ban-phim-co-viet",
        title: "Bàn phím cơ thủ công Việt",
        status: "approved",
        goalAmount: 150_000_000,
        startsAt: "2027-01-03T03:00:00.000Z",
        endsAt: "2027-02-02T03:00:00.000Z",
        nowMs: NOW_MS,
        origin: "https://give.vn",
        ambassadorDisplayName: "Minh Anh",
        tiers,
        showCalendarReminder: true,
        emailAlertAction: async () => ({ status: "idle" as const }),
      })
    )

    expect(html).toContain("Sắp ra mắt · Early Bird VIP")
    expect(html).toContain("Minh Anh")
    expect(html).toContain("Mở sau 4 ngày")
    expect(html).toContain("Dự kiến mở ngày")
    expect(html).toContain("03/01/2027")
    expect(html).toContain("Đặt gạch nhận thông báo mở suất Early Bird")
    expect(html).toContain("campaign-calendar-reminder-button")
    expect(html).toContain("Thêm lịch nhắc (.ics)")
    expect(html).toContain("Xem trước các suất Early Bird")
    expect(html).toContain("Super Early Bird")
    expect(html).toContain("Giới hạn 30 suất")
    expect(html).toContain("Và 1 mức quà khác sẽ mở khi dự án ra mắt.")
    // Read-only preview: zero pledge CTAs, zero VietQR, zero U+2014 em-dashes
    expect(html).not.toContain("/dong-hanh")
    expect(html).not.toContain("VietQR")
    expect(html).not.toContain("\u2014")
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
    // Semantic button emphasis on the primary Early Bird waitlist CTA
    expect(html).toContain("btn-primary")
    expect(html).not.toContain("prelaunch-countdown-badge")
    expect(html).not.toContain("prelaunch-invite-share-button")
  })

  it("refreshes the countdown softly every minute after hydration without crashing", () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW_MS)

    act(() => {
      root.render(
        createElement(CampaignPrelaunchVipPanel, {
          slug: "den-ngu-go",
          title: "Đèn ngủ gỗ",
          status: "approved",
          goalAmount: 50_000_000,
          startsAt: "2026-12-30T05:05:00.000Z", // 2h5m away (same VN day)
          nowMs: NOW_MS,
          showCalendarReminder: false,
          emailAlertAction: async () => ({ status: "idle" as const }),
        })
      )
    })

    expect(container.querySelector('[data-slot="prelaunch-vip-countdown"]')?.textContent).toContain("Còn 2 giờ 5 phút")

    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(container.querySelector('[data-slot="prelaunch-vip-countdown"]')?.textContent).toContain("Còn 2 giờ 4 phút")
  })
})
