/**
 * Covers the home hero's `FeaturedReceipt` statement card (DESIGN.md 8, DOS/Give#233):
 * give vs back breakdowns, empty/missing totals fallback, non-donation inbound note
 * (`other_in_amount`), `display_options` toggles, and campaign/statement links.
 */
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { CardCampaign } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import type { MoneyTotals } from "@/lib/statement"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { FeaturedReceipt } = await import("./FeaturedReceipt")

const parser = new new Window().DOMParser()

function makeCampaign(overrides: Partial<CardCampaign> = {}): CardCampaign {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "bua-com-vung-cao",
    type: "give",
    title: "Bữa cơm vùng cao cho em",
    goal_amount: 100_000_000,
    ends_at: "2999-01-01T00:00:00.000Z",
    status: "live",
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    cover: null,
    ...overrides,
  }
}

function makeTotals(overrides: Partial<MoneyTotals> = {}): MoneyTotals {
  return {
    campaign_id: "11111111-1111-4111-8111-111111111111",
    type: "give",
    asset: "VND",
    goal_amount: 100_000_000,
    pledged_amount: 0,
    paid_amount: 65_000_000,
    disbursable_amount: 65_000_000,
    disbursed_amount: 20_000_000,
    refunded_amount: 5_000_000,
    unexplained_out_amount: 0,
    unexplained_out_count: 0,
    supporters_count: 18,
    other_in_amount: 0,
    refund_owed_amount: 0,
    backers_count: 0,
    payments_stopped_at: null,
    payments_stopped_note: null,
    own_transfer_amount: 0,
    ...overrides,
  }
}

function renderReceipt(campaign: CardCampaign, totals?: MoneyTotals) {
  const html = renderToStaticMarkup(createElement(FeaturedReceipt, { campaign, totals })).replace(/\u00a0/g, " ")
  const doc = parser.parseFromString(html, "text/html")
  const rows = Array.from(doc.querySelectorAll("dl > div")).map((row) => [
    row.querySelector("dt")?.textContent.trim(),
    row.querySelector("dd")?.textContent.trim(),
  ])
  return { html, doc, rows }
}

const norm = (s: string) => s.replace(/\u00a0/g, " ")

describe("FeaturedReceipt (DOS/Give#233)", () => {
  it("renders simplified give campaign summary (Đã nhận, Đã chi), progress, supporters, remaining days, and 1 clear CTA link (DOS/Give#1027)", () => {
    const { html, doc, rows } = renderReceipt(makeCampaign(), makeTotals())

    expect(html).toContain("Từ thiện")
    expect(html).toContain("Theo sao kê tài khoản nhận")
    expect(doc.querySelector("h2 a")?.getAttribute("href")).toBe("/chien-dich/bua-com-vung-cao")
    expect(doc.querySelector("h2 a")?.textContent.trim()).toBe("Bữa cơm vùng cao cho em")

    expect(rows).toEqual([
      ["Đã nhận", norm(formatVnd(65_000_000))],
      ["Đã chi", norm(formatVnd(20_000_000))],
    ])
    expect(html).not.toContain("Đã hoàn lại")
    expect(html).not.toContain("Còn lại")
    expect(html).not.toContain("không phải tiền ủng hộ")
    expect(doc.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("65")
    expect(html).toContain("65% mục tiêu")
    expect(html).toMatch(/18 người ủng hộ · Còn \d+ ngày/)

    // Strictly 2 links total: heading link + 1 clear footer CTA link (no competing "Xem sao kê" link).
    const links = Array.from(doc.querySelectorAll("a"))
    expect(links).toHaveLength(2)
    const campaignCta = links.find((a) => a.textContent.trim() === "Xem chiến dịch & sao kê →")
    expect(campaignCta?.getAttribute("href")).toBe("/chien-dich/bua-com-vung-cao")
    // DESIGN.md 6: Home Hero already owns the single primary CTA on the left, so the receipt CTA must be secondary.
    expect(campaignCta?.getAttribute("class")).toContain("btn-secondary")
    expect(campaignCta?.getAttribute("class")).not.toContain("btn-primary")
    expect(html).not.toContain("btn-primary")
    expect(doc.querySelector('a[href="/chien-dich/bua-com-vung-cao/sao-ke"]')).toBeNull()
    expect(doc.querySelector("[data-featured-receipt]")).toBeTruthy()
    expect(doc.querySelector("[data-featured-media]")).toBeTruthy()
    expect(html).toContain("Tài khoản riêng xác minh")
    expect(doc.querySelector("svg")).toBeTruthy()

    const overlayBadge = Array.from(doc.querySelectorAll("[data-featured-media] span")).find(
      (el) => el.textContent?.trim() === "Tài khoản riêng xác minh"
    )!
    expect(overlayBadge).toBeDefined()
    expect(overlayBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(overlayBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(overlayBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
  })

  it("renders high-priority 16:9 cover photography or CoverPlaceholder fallback (DOS/Give#760)", () => {
    const withCover = renderReceipt(
      makeCampaign({
        cover: { storage_path: "campaigns/bua-com/cover.webp", alt: "Học sinh dùng bữa trưa tại điểm trường" },
      }),
      makeTotals()
    )
    const media = withCover.doc.querySelector("[data-featured-media]")
    expect(media).toBeTruthy()
    expect(media?.className.split(/\s+/)).toContain("aspect-video")
    const img = media?.querySelector("img")
    expect(img).toBeTruthy()
    expect(decodeURIComponent(img?.getAttribute("src") ?? "")).toContain("/media/public/campaigns/bua-com/cover.webp")
    expect(img?.getAttribute("alt")).toBe("Học sinh dùng bữa trưa tại điểm trường")
    expect(img?.getAttribute("fetchpriority")).toBe("high")
    expect(img?.getAttribute("loading")).not.toBe("lazy")
    expect(withCover.html).toContain("Tài khoản riêng xác minh")
    expect(withCover.html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
    )

    const fallbackAlt = renderReceipt(
      makeCampaign({
        cover: { storage_path: "campaigns/bua-com/cover-2.webp", alt: null },
      }),
      makeTotals()
    )
    expect(fallbackAlt.doc.querySelector("[data-featured-media] img")?.getAttribute("alt")).toBe(
      "Bữa cơm vùng cao cho em"
    )

    const withoutCover = renderReceipt(makeCampaign({ cover: null }), makeTotals())
    expect(withoutCover.doc.querySelector("[data-featured-media] img")).toBeNull()
    expect(withoutCover.doc.querySelector("[data-featured-media] svg")).toBeTruthy()
  })

  it("explains non-donation inbound money (other_in_amount) on give campaigns and excludes it from goal progress", () => {
    const { html, doc, rows } = renderReceipt(
      makeCampaign({ goal_amount: 100_000_000 }),
      makeTotals({ paid_amount: 60_000_000, other_in_amount: 10_000_000, disbursed_amount: 0, refunded_amount: 0 })
    )

    // Gross receipt amount stays 60M, while goal progress counts only the 50M of donations.
    expect(rows[0]).toEqual(["Đã nhận", norm(formatVnd(60_000_000))])
    const otherInText = `Trong đó ${norm(formatVnd(10_000_000))} không phải tiền ủng hộ, đã được Give giải trình.`
    expect(html).toContain(otherInText)
    const otherInNote = Array.from(doc.querySelectorAll("p")).find((p) => p.textContent.trim() === otherInText)
    expect(otherInNote?.className.split(/\s+/)).toContain("tabular-nums")
    expect(doc.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("50")
    expect(html).toContain("50% mục tiêu")
  })

  it("falls back cleanly to zero figures when totals are undefined and marks expired end dates", () => {
    const { html, doc, rows } = renderReceipt(makeCampaign({ ends_at: "2020-01-01T00:00:00.000Z" }), undefined)

    const zero = norm(formatVnd(0))
    expect(rows).toEqual([
      ["Đã nhận", zero],
      ["Đã chi", zero],
    ])
    expect(html).not.toContain("không phải tiền ủng hộ")
    expect(doc.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("0")
    expect(html).toContain("0% mục tiêu")
    expect(html).toContain("0 người ủng hộ · Đã hết hạn")
    expect(doc.querySelector('a[href="/chien-dich/bua-com-vung-cao"]')).toBeTruthy()
  })

  it("renders pledged vs goal figures and backers_count for back campaigns, both with totals and without", () => {
    const backCampaign = makeCampaign({
      slug: "board-game-lich-su",
      type: "back",
      title: "Board game Lịch sử Việt",
      goal_amount: 80_000_000,
    })
    const live = renderReceipt(
      backCampaign,
      makeTotals({
        type: "back",
        goal_amount: 80_000_000,
        pledged_amount: 60_000_000,
        paid_amount: 10_000_000,
        other_in_amount: 5_000_000,
        backers_count: 42,
        supporters_count: 99,
      })
    )

    expect(live.html).toContain("Dự án")
    expect(live.html).toContain("Cam kết công khai")
    expect(live.html).toContain("Theo các cam kết đã ghi nhận")
    expect(live.rows).toEqual([
      ["Đã cam kết", norm(formatVnd(60_000_000))],
      ["Mục tiêu", norm(formatVnd(80_000_000))],
    ])
    expect(live.html).not.toContain("không phải tiền ủng hộ")
    expect(live.html).toContain("75% mục tiêu")
    expect(live.html).toMatch(/42 người đồng hành · Còn \d+ ngày/)
    expect(live.doc.querySelectorAll('a[href="/chien-dich/board-game-lich-su"]')).toHaveLength(2)

    const empty = renderReceipt(backCampaign, undefined)
    expect(empty.rows).toEqual([
      ["Đã cam kết", norm(formatVnd(0))],
      ["Mục tiêu", norm(formatVnd(80_000_000))],
    ])
    expect(empty.html).toContain("0% mục tiêu")
    expect(empty.html).toContain("0 người đồng hành")
  })

  it("respects display_options when progress_bar, backers_count, or time_remaining are hidden", () => {
    const metaOnly = renderReceipt(
      makeCampaign({
        ends_at: null,
        display_options: { progress_bar: false, backers_count: true, time_remaining: true },
      }),
      makeTotals({ supporters_count: 9 })
    )
    expect(metaOnly.doc.querySelector('[role="progressbar"]')).toBeNull()
    expect(metaOnly.html).not.toContain("% mục tiêu")
    expect(metaOnly.html).toContain("9 người ủng hộ")

    const allHidden = renderReceipt(
      makeCampaign({
        display_options: { progress_bar: false, backers_count: false, time_remaining: false },
      }),
      makeTotals({ supporters_count: 9 })
    )
    expect(allHidden.doc.querySelector('[role="progressbar"]')).toBeNull()
    expect(allHidden.html).not.toContain("% mục tiêu")
    expect(allHidden.html).not.toContain("người ủng hộ")
    expect(allHidden.html).not.toMatch(/Còn \d+ ngày/)
    expect(allHidden.doc.querySelectorAll('a[href="/chien-dich/bua-com-vung-cao"]')).toHaveLength(2)
  })
})
