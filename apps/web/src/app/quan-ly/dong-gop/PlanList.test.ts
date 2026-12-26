// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { formatVnd } from "@/lib/format"

vi.mock("./actions", () => ({
  updatePlan: vi.fn(async () => null),
  cancelPlan: vi.fn(async () => null),
}))

const { PlanList } = await import("./PlanList")
type MyPlan = import("./PlanList").MyPlan
type PlanDonation = import("./PlanList").PlanDonation

const NOW = new Date("2026-11-20T03:00:00.000Z")

function makePlan(overrides: Partial<MyPlan> = {}): MyPlan {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    campaign_id: "22222222-2222-4222-8222-222222222222",
    amount: 200_000,
    day_of_month: 5,
    status: "active",
    ended_reason: null,
    next_period: "2026-12-01",
    created_at: "2026-11-05T01:00:00.000Z",
    ended_at: null,
    campaign: {
      slug: "bua-trua",
      title: "Bữa trưa cho em",
      status: "live",
      ends_at: "2027-06-30T17:00:00.000Z",
      usable_account: true,
    },
    ...overrides,
  }
}

function makeDonation(overrides: Partial<PlanDonation> = {}): PlanDonation {
  return {
    campaign_id: "22222222-2222-4222-8222-222222222222",
    reference_code: "GVPLAN91D",
    intended_amount: 200_000,
    received_amount: 0,
    status: "awaiting_transfer",
    plan_id: "44444444-4444-4444-8444-444444444444",
    plan_period: "2026-11-01",
    ...overrides,
  }
}

function renderPlanList(plans: MyPlan[], donations: PlanDonation[]) {
  const html = renderToStaticMarkup(createElement(PlanList, { plans, donations, now: NOW }))
  const win = new Window()
  win.document.body.innerHTML = html
  return { html, doc: win.document }
}

describe("PlanList CurrentMonth parity (DOS/Give#1263)", () => {
  it("renders a screen-only 1-tap CopyButton next to current.reference_code when awaiting transfer and payable", () => {
    const { doc } = renderPlanList([makePlan()], [makeDonation({ reference_code: "GVWAIT91" })])

    const copyBtn = [...doc.querySelectorAll('button[type="button"]')].find((b) =>
      b.textContent?.includes("mã ủng hộ GVWAIT91")
    )
    expect(copyBtn).toBeDefined()
    expect(copyBtn?.textContent).toContain("Sao chép")
    expect(copyBtn?.className).toContain("print:hidden")
    expect(copyBtn?.className).toContain("min-h-11")
    expect(copyBtn?.className).not.toMatch(
      /\b(bg|text|border)-(white|black|gray|slate|zinc|neutral|green|emerald|red|blue|amber)-?/
    )

    const payBtn = doc.querySelector('a[href="/donations/GVWAIT91"]')
    expect(payBtn?.textContent).toBe("Chuyển khoản tháng này")
  })

  it("renders a 1-tap 'Xem biên nhận' link with encoded reference_code in the received state and omits the pay button & CopyButton", () => {
    const { doc } = renderPlanList(
      [makePlan()],
      [makeDonation({ reference_code: "GVRECV91", status: "received", received_amount: 200_000 })]
    )

    expect(doc.body.textContent).toContain(`Đã nhận ${formatVnd(200_000)}. Cảm ơn bạn!`)
    const receiptLink = doc.querySelector('a[href="/donations/GVRECV91"]')
    expect(receiptLink).not.toBeNull()
    expect(receiptLink?.textContent).toBe("Xem biên nhận")
    expect(receiptLink?.getAttribute("aria-label")).toBe("Xem biên nhận mã ủng hộ GVRECV91")
    expect(receiptLink?.className).toContain("min-h-11")
    expect(receiptLink?.className).toContain("print:hidden")
    expect(receiptLink?.className).not.toContain("btn-primary")

    // No CopyButton when already received
    expect(
      [...doc.querySelectorAll('button[type="button"]')].some((b) => b.textContent?.includes("mã ủng hộ GVRECV91"))
    ).toBe(false)
  })

  it("URL-encodes special characters in reference_code and omits CopyButton/receipt link for blank codes", () => {
    const { doc: encodedDoc } = renderPlanList(
      [makePlan()],
      [makeDonation({ reference_code: " GV/91 ", status: "received", received_amount: 100_000 })]
    )
    const encodedReceipt = encodedDoc.querySelector('a[href="/donations/GV%2F91"]')
    expect(encodedReceipt?.textContent).toBe("Xem biên nhận")

    const { doc: blankDoc } = renderPlanList(
      [makePlan()],
      [makeDonation({ reference_code: "   ", status: "awaiting_transfer" })]
    )
    expect(
      [...blankDoc.querySelectorAll('button[type="button"]')].some((b) => b.textContent?.includes("Sao chép"))
    ).toBe(false)
    expect(blankDoc.querySelector('a[href^="/donations/"]')).toBeNull()
  })

  it("omits CopyButton when campaign cannot receive transfers and keeps 'Xem trạng thái' link", () => {
    const { doc } = renderPlanList(
      [makePlan({ campaign: { slug: "bua-trua", title: "Bữa trưa cho em", status: "suspended", ends_at: null } })],
      [makeDonation({ reference_code: "GVSUSP91", status: "awaiting_transfer" })]
    )

    expect(
      [...doc.querySelectorAll('button[type="button"]')].some((b) => b.textContent?.includes("mã ủng hộ GVSUSP91"))
    ).toBe(false)
    const statusLink = doc.querySelector('a[href="/donations/GVSUSP91"]')
    expect(statusLink?.textContent).toBe("Xem trạng thái")
    expect(statusLink?.getAttribute("aria-label")).toBe("Xem trạng thái mã ủng hộ GVSUSP91")
    expect(statusLink?.className).toContain("min-h-11")
    expect(statusLink?.className).toContain("print:hidden")

    const { doc: noAccountDoc } = renderPlanList(
      [
        makePlan({
          campaign: {
            slug: "bua-trua",
            title: "Bữa trưa cho em",
            status: "live",
            ends_at: "2027-06-30T17:00:00.000Z",
            usable_account: false,
          },
        }),
      ],
      [makeDonation({ reference_code: "GVNOACCT", status: "awaiting_transfer" })]
    )
    expect(
      [...noAccountDoc.querySelectorAll('button[type="button"]')].some((b) =>
        b.textContent?.includes("mã ủng hộ GVNOACCT")
      )
    ).toBe(false)
    expect(noAccountDoc.querySelector('a[href="/donations/GVNOACCT"]')?.textContent).toBe("Xem trạng thái")
  })

  it("wraps plan status and non-payable current-month badges inside min-w-0 flex rows (DOS/Give#1359)", () => {
    const { doc } = renderPlanList(
      [makePlan({ campaign: { slug: "bua-trua", title: "Bữa trưa cho em", status: "suspended", ends_at: null } })],
      [makeDonation({ reference_code: "GVWRAP99", status: "awaiting_transfer" })]
    )

    for (const label of ["Đang nhắc hằng tháng", "Chiến dịch hiện không nhận chuyển khoản"]) {
      const badge = [...doc.querySelectorAll("span.rounded.font-semibold")].find(
        (el) => el.textContent?.trim() === label
      )
      expect(badge, `expected wrapped badge "${label}"`).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })
})
