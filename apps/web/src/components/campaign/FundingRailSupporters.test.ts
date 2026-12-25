// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { formatDate, formatVnd } from "@/lib/format"
import type { StatementRow } from "@/lib/statement"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { FUNDING_RAIL_RECENT_LIMIT, FundingRailSupporters, formatSupporterTimestamp, sanitizePublicDonationRows } =
  await import("./FundingRailSupporters")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const NOW_ISO = "2026-12-20T10:00:00Z"

const row = (overrides: Partial<StatementRow> = {}): StatementRow => ({
  id: "tx-1",
  direction: "in",
  asset: "VND",
  amount: 200_000,
  booked_at: "2026-12-20T08:00:00Z",
  booked_date_only: false,
  after_close: false,
  matched: true,
  counterparty_account_masked: null,
  explained: null,
  purpose: null,
  category: null,
  recipient: null,
  is_refund: null,
  explained_at: null,
  donor_name: "Chị Lan",
  donor_anonymous: false,
  in_explanation: null,
  in_explained_at: null,
  own_transfer_id: null,
  own_transfer_at: null,
  own_transfer_label: null,
  return_of: null,
  returned_by: null,
  returned_at: null,
  return_bank_fee: null,
  ...overrides,
})

describe("FundingRailSupporters helpers (DOS/Give#986)", () => {
  it("formats relative Vietnamese timestamps safely and respects booked_date_only", () => {
    expect(formatSupporterTimestamp("2026-12-20T09:59:45Z", false, NOW_ISO)).toBe("Vừa xong")
    expect(formatSupporterTimestamp("2026-12-20T09:35:00Z", false, NOW_ISO)).toBe("25 phút trước")
    expect(formatSupporterTimestamp("2026-12-20T07:00:00Z", false, NOW_ISO)).toBe("3 giờ trước")
    expect(formatSupporterTimestamp("2026-12-18T08:00:00Z", false, NOW_ISO)).toBe("2 ngày trước")
    // Older than 7 days falls back to DD/MM/YYYY
    expect(formatSupporterTimestamp("2026-12-01T08:00:00Z", false, NOW_ISO)).toBe(formatDate("2026-12-01T08:00:00Z"))
    // booked_date_only always uses calendar date
    expect(formatSupporterTimestamp("2026-12-20T09:59:00Z", true, NOW_ISO)).toBe(formatDate("2026-12-20T09:59:00Z"))
  })

  it("strips hidden donor names on anonymous rows in sanitizePublicDonationRows", () => {
    const sanitized = sanitizePublicDonationRows([
      row({ id: "anon", donor_name: "SECRET PERSON", donor_anonymous: true }),
      row({ id: "public", donor_name: "Anh Hùng", donor_anonymous: false }),
      row({ id: "out", direction: "out", donor_name: "Nhà cung cấp" }),
      row({ id: "unmatched", matched: false, donor_name: "Chưa khớp" }),
      row({ id: "topup", in_explanation: "organizer_top_up", donor_name: "Topup" }),
    ])
    expect(sanitized.map((r) => [r.id, r.donor_name])).toEqual([
      ["anon", null],
      ["public", "Anh Hùng"],
    ])
  })
})

describe("FundingRailSupporters rendering & Top ủng hộ dialog (DOS/Give#986)", () => {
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

  it("renders nothing when there are no public reconciled donations", () => {
    expect(renderToStaticMarkup(createElement(FundingRailSupporters, { slug: "be-an", rows: [], count: 0 }))).toBe("")

    const nonDonations: StatementRow[] = [
      row({ id: "out-1", direction: "out", matched: true }),
      row({ id: "unmatched", direction: "in", matched: false }),
      row({ id: "own", own_transfer_label: "Chuyển sang tài khoản mới" }),
      row({ id: "ret", return_of: "out-1" }),
      row({ id: "topup", in_explanation: "organizer_top_up" }),
    ]
    expect(
      renderToStaticMarkup(createElement(FundingRailSupporters, { slug: "be-an", rows: nonDonations, count: 5 }))
    ).toBe("")
  })

  it("renders up to 4 recent reconciled donations, top highlight, 'Xem tất cả' link, and hides anonymous PII", () => {
    expect(FUNDING_RAIL_RECENT_LIMIT).toBe(4)

    const withLeakedName = Object.assign(
      row({ id: "tx-anon", donor_name: "NGUYEN VAN BI MAT", donor_anonymous: true, amount: 5_000_000 }),
      { counterparty_name: "LE THI NGAN HANG" }
    )
    const rows: StatementRow[] = [
      row({ id: "tx-1", donor_name: "Người 1", amount: 100_000, booked_at: "2026-12-20T09:30:00Z" }),
      row({ id: "tx-2", donor_name: "Người 2", amount: 300_000, booked_at: "2026-12-20T08:00:00Z" }),
      withLeakedName,
      row({ id: "tx-4", donor_name: null, donor_anonymous: false, amount: 150_000, booked_at: "2026-12-19T08:00:00Z" }),
      row({ id: "tx-5", donor_name: "Người 5", amount: 2_000_000, booked_at: "2026-12-18T08:00:00Z" }),
    ]

    const html = renderToStaticMarkup(
      createElement(FundingRailSupporters, { slug: "be-an", rows, count: 14, nowIso: NOW_ISO })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")

    expect(doc.querySelectorAll("ul li")).toHaveLength(4)
    expect(html).toContain("14 lượt")
    expect(html).toContain("Người 1")
    expect(html).toContain("30 phút trước")
    expect(html).toContain("Ẩn danh")
    expect(html).toContain("Người ủng hộ")
    expect(html).not.toContain("Người 5")
    expect(html).not.toContain("NGUYEN VAN BI MAT")
    expect(html).not.toContain("LE THI NGAN HANG")

    // Highlighted top supporter shows highest recent amount (5.000.000 ₫, anonymized) with recent-window badge.
    const topCard = doc.querySelector('[data-slot="top-supporter-highlight"]')!
    expect(topCard.className.split(/\s+/)).toContain("min-w-0")
    expect(topCard.textContent).toContain("Lớn nhất gần đây")
    const topBadge = Array.from(topCard.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Lớn nhất gần đây"
    )!
    expect(topBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(topBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(topCard.textContent).not.toContain("Top ủng hộ")
    expect(topCard.textContent).toContain("Ẩn danh")
    expect(topCard.textContent).toContain(formatVnd(5_000_000))

    // Action row links to incoming statement and offers Top ủng hộ trigger button.
    const allLink = doc.querySelector('a[href="/chien-dich/be-an/sao-ke?filter=in"]')
    expect(allLink?.textContent).toBe("Xem tất cả")
    expect(doc.querySelector("button")?.textContent).toBe("Top ủng hộ")
  })

  it("opens the accessible Top ủng hộ Radix Dialog sorted by amount DESC and closes via Close button", () => {
    const rows: StatementRow[] = [
      row({ id: "tx-low", donor_name: "Anh Minh", amount: 100_000, booked_at: "2026-12-20T09:00:00Z" }),
      row({ id: "tx-top", donor_name: "Chị Thảo", amount: 3_000_000, booked_at: "2026-12-19T09:00:00Z" }),
      row({ id: "tx-mid", donor_name: "ẨN DANH THẬT", donor_anonymous: true, amount: 1_500_000 }),
    ]

    act(() => {
      root.render(createElement(FundingRailSupporters, { slug: "be-an", rows, count: 3, nowIso: NOW_ISO }))
    })

    const topButton = [...container.querySelectorAll("button")].find((b) => b.textContent === "Top ủng hộ")!
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    act(() => {
      topButton.click()
    })

    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain("Top ủng hộ gần đây")
    expect(dialog.textContent).toContain("Xếp hạng theo các lượt ủng hộ đối soát gần đây")
    const items = [...dialog.querySelectorAll("ol li")]
    expect(items).toHaveLength(3)
    expect(items[0].textContent).toContain("#1")
    expect(items[0].textContent).toContain("Chị Thảo")
    expect(items[0].textContent).toContain(formatVnd(3_000_000))
    expect(items[1].textContent).toContain("#2")
    expect(items[1].textContent).toContain("Ẩn danh")
    expect(items[1].textContent).not.toContain("ẨN DANH THẬT")
    expect(items[2].textContent).toContain("#3")
    expect(items[2].textContent).toContain("Anh Minh")

    const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
    act(() => {
      closeBtn.click()
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })
})
