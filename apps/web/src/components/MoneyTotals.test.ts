import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { formatVnd } from "@/lib/format"
import type { MoneyTotals as Totals } from "@/lib/statement"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { MoneyTotals } = await import("./MoneyTotals")

const totals: Totals = {
  campaign_id: "22222222-2222-4222-8222-222222222222",
  type: "give",
  asset: "VND",
  goal_amount: 50_000_000,
  pledged_amount: 0,
  paid_amount: 1_500_000,
  disbursable_amount: 1_500_000,
  disbursed_amount: 700_000,
  refunded_amount: 100_000,
  unexplained_out_amount: 200_000,
  unexplained_out_count: 1,
  supporters_count: 3,
  other_in_amount: 0,
  refund_owed_amount: 0,
  backers_count: 0,
  payments_stopped_at: null,
  payments_stopped_note: null,
  own_transfer_amount: 0,
}

/** The text of each figure, by its data-figure key. */
function figures(html: string): Record<string, string> {
  return Object.fromEntries([...html.matchAll(/data-figure="(\w+)">([^<]*)</g)].map((m) => [m[1], m[2]]))
}

describe("MoneyTotals", () => {
  it("shows exactly the view's values for a give campaign, without pledged", () => {
    const html = renderToStaticMarkup(createElement(MoneyTotals, { totals, statementHref: "/chien-dich/a/sao-ke" }))
    expect(figures(html)).toEqual({
      paid: formatVnd(1_500_000),
      refunded: formatVnd(100_000),
      remaining: formatVnd(700_000),
      disbursed: formatVnd(700_000),
      unexplained: formatVnd(200_000),
    })
    // The gross amount is the headline; refunded and remaining follow right below it.
    const order = ["paid", "refunded", "remaining", "disbursed"].map((k) => html.indexOf(`data-figure="${k}"`))
    expect(order).toEqual([...order].sort((x, y) => x - y))
    expect(html).toContain("1 khoản")
    expect(html).toContain('href="/chien-dich/a/sao-ke"')
  })

  it("says how much of the money in is not donations, only when there is some (DOS/Give#49)", () => {
    expect(renderToStaticMarkup(createElement(MoneyTotals, { totals }))).not.toContain("không phải tiền ủng hộ")
    const html = renderToStaticMarkup(createElement(MoneyTotals, { totals: { ...totals, other_in_amount: 500_000 } }))
    expect(figures(html).other_in).toBe(formatVnd(500_000))
    expect(html).toContain("không phải tiền ủng hộ")
    // The headline stays the gross amount in the account.
    expect(figures(html).paid).toBe(formatVnd(1_500_000))
  })

  it("says an own-account transfer is in neither paid nor spent, only when there is one (DOS/Give#84)", () => {
    expect(renderToStaticMarkup(createElement(MoneyTotals, { totals }))).not.toContain("tài khoản cũ")
    const html = renderToStaticMarkup(
      createElement(MoneyTotals, { totals: { ...totals, own_transfer_amount: 3_000_000 } })
    )
    expect(figures(html).own_transfer).toBe(formatVnd(3_000_000))
    expect(html).toContain("không phải tiền ủng hộ mới hay khoản chi")
    // The view already leaves the pair out: the figures stay what it sent.
    expect(figures(html).paid).toBe(formatVnd(1_500_000))
    expect(figures(html).disbursed).toBe(formatVnd(700_000))
  })

  it("adds pledged for a back campaign", () => {
    const html = renderToStaticMarkup(
      createElement(MoneyTotals, { totals: { ...totals, type: "back", pledged_amount: 9_000_000 } })
    )
    expect(figures(html).pledged).toBe(formatVnd(9_000_000))
  })

  it("moves inline prose explanations into an InfoTip next to the heading (DOS/Give#1189)", () => {
    const html = renderToStaticMarkup(createElement(MoneyTotals, { totals }))
    expect(html).toContain('data-slot="infotip-trigger"')
    expect(html).toContain('aria-label="Giải thích cách tính số liệu minh bạch tài chính"')
    expect(html).toContain('data-slot="infotip-popover"')
    expect(html).toContain("Give không giữ tiền")
    expect(html).toContain("Còn lại = đã nhận − đã chi − đã hoàn lại")
    expect(html).toContain(`Trong số đã chi, ${formatVnd(500_000)} đã được giải trình.`)
    // Concise KPI labels stay directly visible
    expect(html).toContain(">Đã nhận<")
    expect(html).toContain(">Còn lại<")
    expect(html).toContain(">Đã chi<")
    expect(html).toContain(">Chưa giải trình<")
    // Print-only copy preserves formula & explained total on A4 prints (since InfoTip is print:hidden)
    expect(html).toContain("data-money-totals-print-notes")
  })
})
