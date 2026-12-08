// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildPledgeReceiptModel,
  NON_PUBLIC_STATEMENT_NOTE,
  NON_TAX_INVOICE_DISCLAIMER,
  OVERPAYMENT_BALANCE_UNAVAILABLE_NOTE,
  type PledgeReceiptInput,
  type PledgeReceiptModel,
} from "@/lib/pledge-receipt"

import { VerifiedPledgeReceiptCard } from "./VerifiedPledgeReceiptCard"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

function makeReceipt(overrides: Partial<PledgeReceiptInput> = {}): PledgeReceiptModel {
  const model = buildPledgeReceiptModel({
    status: "paid",
    intendedAmount: 350_000,
    receivedAmount: 350_000,
    referenceCode: "GVBK2345",
    createdAt: "2026-11-10T02:15:00.000Z",
    issuedAt: "2026-11-10T03:30:00.000Z",
    backerName: "Nguyễn Minh",
    isAnonymous: false,
    hasRewardTier: true,
    rewardTierTitle: "Bản sớm",
    estimatedDelivery: "2027-03-01",
    balance: { refundedAmount: 0, refundOwedAmount: 0 },
    campaign: {
      title: "Đèn gỗ thủ công",
      slug: "den-go",
      status: "succeeded",
      type: "back",
    },
    organizer: {
      displayName: "Xưởng Đèn Gỗ",
      verified: true,
    },
    origin: "https://give.vn",
    ...overrides,
  })
  if (!model) throw new Error("Expected valid pledge receipt model")
  return model
}

describe("VerifiedPledgeReceiptCard (DOS/Give#406)", () => {
  it("renders verified reconciliation fields, public statement link, disclaimer, and prints on click", async () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true })

    await act(async () => {
      root.render(createElement(VerifiedPledgeReceiptCard, { receipt: makeReceipt() }))
    })

    const article = container.querySelector("article[data-verified-receipt]")!
    expect(article).not.toBeNull()
    expect(article.className).toContain("print:max-w-[180mm]")
    expect(article.className).toContain("print:break-inside-avoid")

    expect(article.textContent).toContain("Biên nhận đối soát minh bạch")
    expect(article.textContent).toContain("Đã đối soát")
    expect(article.textContent).toContain("350.000")
    expect(article.textContent).toContain("GVBK2345")
    expect(article.textContent).toContain("Đèn gỗ thủ công")
    expect(article.textContent).toContain("Bản sớm")
    expect(article.textContent).toContain("Tháng 3/2027")
    expect(article.textContent).toContain("Xưởng Đèn Gỗ")
    expect(article.textContent).toContain("Đã xác minh")
    expect(article.textContent).toContain("Nguyễn Minh")
    expect(article.textContent).toContain("https://give.vn/campaigns/den-go/statement")
    expect(article.textContent).toContain(NON_TAX_INVOICE_DISCLAIMER)

    const links = Array.from(article.querySelectorAll('a[href="/campaigns/den-go/statement"]'))
    expect(links.length).toBeGreaterThanOrEqual(1)

    const button = article.querySelector("button")!
    expect(button).not.toBeNull()
    expect(button.getAttribute("type")).toBe("button")
    expect(button.textContent).toContain("In / Lưu biên nhận PDF")
    expect(button.parentElement?.className).toContain("print:hidden")

    await act(async () => {
      button.click()
    })

    expect(printSpy).toHaveBeenCalledTimes(1)
  })

  it("honestly discloses pledged, verified received, refunded, refund-owed, and net amounts when overpaid", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedPledgeReceiptCard, {
          receipt: makeReceipt({
            intendedAmount: 350_000,
            receivedAmount: 500_000,
            balance: { refundedAmount: 100_000, refundOwedAmount: 50_000 },
          }),
        })
      )
    })

    const article = container.querySelector("article[data-verified-receipt]")!
    expect(article.querySelector("[data-refund-disclosure]")).not.toBeNull()
    expect(article.textContent).toContain("Số tiền cam kết")
    expect(article.textContent).toContain("350.000")
    expect(article.textContent).toContain("Số tiền đã đối soát")
    expect(article.textContent).toContain("500.000")
    expect(article.textContent).toContain("Đã hoàn lại")
    expect(article.textContent).toContain("100.000")
    expect(article.textContent).toContain("Còn phải hoàn lại")
    expect(article.textContent).toContain("50.000")
    expect(article.textContent).toContain("Đóng góp ròng sau hoàn tiền")
  })

  it("shows honest unavailable-balance notice when overpaid and balance is null", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedPledgeReceiptCard, {
          receipt: makeReceipt({
            intendedAmount: 350_000,
            receivedAmount: 500_000,
            balance: null,
          }),
        })
      )
    })

    expect(container.textContent).toContain(OVERPAYMENT_BALANCE_UNAVAILABLE_NOTE)
    expect(container.textContent).not.toContain("Đã hoàn lại")
    expect(container.textContent).not.toContain("Còn phải hoàn lại")
    expect(container.textContent).not.toContain("Đóng góp ròng sau hoàn tiền")
  })

  it("renders 'Ẩn danh' and never leaks backer name when anonymous", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedPledgeReceiptCard, {
          receipt: makeReceipt({ backerName: "Secret Real Name", isAnonymous: true }),
        })
      )
    })

    expect(container.textContent).toContain("Người đồng hành")
    expect(container.textContent).toContain("Ẩn danh")
    expect(container.textContent).not.toContain("Secret Real Name")
  })

  it("withholds statement links and organizer name when campaign is non-public and keeps break-words on prose", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedPledgeReceiptCard, {
          receipt: makeReceipt({
            campaign: { title: "Dự án tạm dừng", slug: "tam-dung", status: "suspended", type: "back" },
            organizer: { displayName: "Hidden Org", verified: true },
          }),
        })
      )
    })

    expect(container.querySelector("a")).toBeNull()
    expect(container.textContent).not.toContain("/campaigns/tam-dung/statement")
    expect(container.textContent).not.toContain("Hidden Org")
    expect(container.textContent).toContain(NON_PUBLIC_STATEMENT_NOTE)

    const noteSpan = Array.from(container.querySelectorAll("span")).find((el) =>
      el.textContent?.includes(NON_PUBLIC_STATEMENT_NOTE)
    )
    expect(noteSpan?.parentElement?.className).toContain("break-words")
    expect(noteSpan?.parentElement?.className).not.toContain("break-all")
  })

  it("upgrades relative statement URL with browser origin via useSyncExternalStore when origin is omitted", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedPledgeReceiptCard, {
          receipt: makeReceipt({ origin: undefined }),
        })
      )
    })

    const link = container.querySelector('a[href="/campaigns/den-go/statement"]')
    expect(link).not.toBeNull()
    expect(link?.textContent).toBe(`${window.location.origin}/campaigns/den-go/statement`)
  })

  it("refuses to render tampered zero-amount, fractional, blank-code, or blank-title models and blocks unsafe statement links", async () => {
    for (const tampered of [
      { ...makeReceipt(), receivedAmount: 0 },
      { ...makeReceipt(), receivedAmount: 0.4 },
      { ...makeReceipt(), referenceCode: "   " },
      { ...makeReceipt(), campaignTitle: "   " },
    ]) {
      await act(async () => {
        root.render(createElement(VerifiedPledgeReceiptCard, { receipt: tampered }))
      })
      expect(container.innerHTML).toBe("")
    }

    for (const badLink of [
      { path: "javascript:alert(1)", url: "javascript:alert(1)" },
      { path: "//evil.com/campaigns/den-go/statement", url: "//evil.com/campaigns/den-go/statement" },
      { path: "/campaigns/../admin/statement", url: "https://give.vn/campaigns/../admin/statement" },
    ]) {
      await act(async () => {
        root.render(
          createElement(VerifiedPledgeReceiptCard, {
            receipt: { ...makeReceipt(), statementLink: badLink, nonPublicStatementNote: null },
          })
        )
      })
      expect(container.querySelector("a")).toBeNull()
      expect(container.textContent).toContain(NON_PUBLIC_STATEMENT_NOTE)
    }
  })
})
