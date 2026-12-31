// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RECEIPT_SHARE_HEADING } from "@/lib/donation-receipt"
import {
  DONOR_CAPTION_COPY_LABEL,
  DONOR_CAPTION_TRUST_LINE,
  DONOR_CAPTION_VERIFY_LINE,
} from "@/lib/donor-share-caption"
import { detectTextPiiKinds } from "@/lib/pii-guard"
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
let initialHref: string

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  initialHref = window.location.href
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.href = initialHref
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
    expect(article.textContent).toContain("https://give.vn/chien-dich/den-go/sao-ke")
    expect(article.textContent).not.toContain("?q=GVBK2345")
    expect(article.textContent).toContain(NON_TAX_INVOICE_DISCLAIMER)

    const dlStatementLink = article.querySelector<HTMLAnchorElement>("dl a")
    expect(dlStatementLink).not.toBeNull()
    expect(dlStatementLink?.getAttribute("href")).toBe("/chien-dich/den-go/sao-ke")
    expect(dlStatementLink?.textContent).toBe("https://give.vn/chien-dich/den-go/sao-ke")

    const screenStatementLink = article.querySelector<HTMLAnchorElement>(
      'a[href="/chien-dich/den-go/sao-ke?q=GVBK2345"]'
    )
    expect(screenStatementLink).not.toBeNull()
    expect(screenStatementLink?.textContent).toBe("Xem sao kê công khai")
    expect(screenStatementLink?.parentElement?.className).toContain("print:hidden")

    const exportButton = article.querySelector<HTMLButtonElement>("[data-export-pledge-receipt-card]")!
    expect(exportButton).not.toBeNull()
    expect(exportButton.textContent).toContain("Tải ảnh biên nhận đồng hành")
    expect(exportButton.className).toContain("btn-secondary")
    expect(exportButton.className).toContain("min-h-11")
    expect(exportButton.className).toContain("print:hidden")
    expect(exportButton.closest(".print\\:hidden")).not.toBeNull()

    const printButton = Array.from(article.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("In / Lưu biên nhận PDF")
    )!
    expect(printButton).not.toBeNull()
    expect(printButton.getAttribute("type")).toBe("button")
    expect(printButton.className).toContain("btn-primary")
    expect(printButton.closest(".print\\:hidden")).not.toBeNull()
    expect(article.querySelectorAll(".btn-primary")).toHaveLength(1)

    await act(async () => {
      printButton.click()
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
    expect(container.querySelector("[data-receipt-verification-qr]")).toBeNull()
    expect(container.textContent).not.toContain("/chien-dich/tam-dung/sao-ke")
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

    const link = container.querySelector('dl a[href="/chien-dich/den-go/sao-ke"]')
    expect(link).not.toBeNull()
    expect(link?.textContent).toBe(`${window.location.origin}/chien-dich/den-go/sao-ke`)
    expect(container.querySelector("[data-receipt-verification-qr-url]")?.textContent).toBe(
      `${window.location.origin}/chien-dich/den-go/sao-ke`
    )
    expect(container.querySelector('a[href="/chien-dich/den-go/sao-ke?q=GVBK2345"]')?.textContent).toBe(
      "Xem sao kê công khai"
    )
  })

  it("prefers active custom host over vercel.app preview alias without hydration mismatch (DOS/Give#785)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/quan-ly/ung-ho/GVBK2345"

    const betaReceipt = makeReceipt({ origin: "https://give-git-dev-metados.vercel.app" })
    const betaHost = document.createElement("div")
    betaHost.innerHTML = renderToString(createElement(VerifiedPledgeReceiptCard, { receipt: betaReceipt }))
    document.body.appendChild(betaHost)

    let betaHydrated: Root | undefined
    await act(async () => {
      betaHydrated = hydrateRoot(betaHost, createElement(VerifiedPledgeReceiptCard, { receipt: betaReceipt }))
    })

    const betaLink = betaHost.querySelector('dl a[href="/chien-dich/den-go/sao-ke"]')
    expect(betaLink?.textContent).toBe("https://beta.give.vn/chien-dich/den-go/sao-ke")
    expect(betaHost.querySelector("[data-receipt-verification-qr-url]")?.textContent).toBe(
      "https://beta.give.vn/chien-dich/den-go/sao-ke"
    )
    expect(betaHost.querySelector('a[href="/chien-dich/den-go/sao-ke?q=GVBK2345"]')?.textContent).toBe(
      "Xem sao kê công khai"
    )
    expect(betaHost.querySelector("[data-receipt-invite-caption-text]")?.textContent).toContain(
      "https://beta.give.vn/chien-dich/den-go"
    )
    expect(betaHost.textContent).not.toContain("vercel.app")
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => betaHydrated?.unmount())
    betaHost.remove()

    window.location.href = "https://give.vn/quan-ly/ung-ho/GVBK2345"
    const prodReceipt = makeReceipt({ origin: "https://give.vn" })
    const prodSsrHtml = renderToString(createElement(VerifiedPledgeReceiptCard, { receipt: prodReceipt }))
    expect(prodSsrHtml).toContain("https://give.vn/chien-dich/den-go/sao-ke")
    expect(prodSsrHtml).toContain("data-receipt-verification-qr")

    const prodHost = document.createElement("div")
    prodHost.innerHTML = prodSsrHtml
    const prodPreHydrationHtml = prodHost.innerHTML
    document.body.appendChild(prodHost)

    let prodHydrated: Root | undefined
    await act(async () => {
      prodHydrated = hydrateRoot(prodHost, createElement(VerifiedPledgeReceiptCard, { receipt: prodReceipt }))
    })

    const prodLink = prodHost.querySelector('dl a[href="/chien-dich/den-go/sao-ke"]')
    expect(prodLink?.textContent).toBe("https://give.vn/chien-dich/den-go/sao-ke")
    expect(prodHost.querySelector("[data-receipt-verification-qr-url]")?.textContent).toBe(
      "https://give.vn/chien-dich/den-go/sao-ke"
    )
    expect(prodHost.querySelector('a[href="/chien-dich/den-go/sao-ke?q=GVBK2345"]')?.textContent).toBe(
      "Xem sao kê công khai"
    )
    expect(prodHost.querySelector("[data-receipt-invite-caption-text]")?.textContent).toContain(
      "https://give.vn/chien-dich/den-go"
    )
    expect(prodHost.innerHTML).toBe(prodPreHydrationHtml)
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => prodHydrated?.unmount())
    prodHost.remove()
  })

  it("renders a crisp monochrome vector verification QR and screen-only 1-tap CopyButton (DOS/Give#1225)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    await act(async () => {
      root.render(createElement(VerifiedPledgeReceiptCard, { receipt: makeReceipt() }))
    })

    const qrBlock = container.querySelector<HTMLElement>("[data-receipt-verification-qr]")!
    expect(qrBlock).not.toBeNull()
    expect(qrBlock.className).not.toContain("print:hidden")
    expect(qrBlock.className).toContain("print:break-inside-avoid")
    expect(qrBlock.textContent).toContain("Quét để đối chiếu sao kê công khai · Không phải mã chuyển tiền")
    expect(qrBlock.querySelector("[data-receipt-verification-qr-url]")?.textContent).toBe(
      "https://give.vn/chien-dich/den-go/sao-ke"
    )
    expect(qrBlock.querySelector("[data-receipt-verification-qr-url]")?.textContent).not.toContain("?q=")

    const svg = qrBlock.querySelector("svg")!
    expect(svg).not.toBeNull()
    expect(svg.getAttribute("shape-rendering")).toBe("crispEdges")
    expect(svg.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
    const qrPath = svg.querySelector('path[fill="#111318"]')
    expect(qrPath).not.toBeNull()
    expect(qrPath?.getAttribute("d")?.length).toBeGreaterThan(20)

    const copyButton = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("mã đối chiếu")
    )!
    expect(copyButton).not.toBeNull()
    expect(copyButton.className).toContain("print:hidden")
    expect(copyButton.className).toContain("min-h-11")
    expect(copyButton.className).not.toContain("btn-primary")

    await act(async () => {
      copyButton.click()
    })

    expect(writeText).toHaveBeenCalledWith("GVBK2345")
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
      { path: "//evil.com/chien-dich/den-go/sao-ke", url: "//evil.com/chien-dich/den-go/sao-ke" },
      { path: "/chien-dich/../admin/sao-ke", url: "https://give.vn/chien-dich/../admin/sao-ke" },
    ]) {
      await act(async () => {
        root.render(
          createElement(VerifiedPledgeReceiptCard, {
            receipt: { ...makeReceipt(), statementLink: badLink, nonPublicStatementNote: null },
          })
        )
      })
      expect(container.querySelector("a")).toBeNull()
      expect(container.querySelector("[data-receipt-verification-qr]")).toBeNull()
      expect(container.textContent).toContain(NON_PUBLIC_STATEMENT_NOTE)
    }
  })

  it("renders a print:hidden viral share strip pointing only to /chien-dich/<slug> with zero PII (DOS/Give#1152)", async () => {
    window.location.href = "https://give.vn/quan-ly/ung-ho/GVBK2345"
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    const shareSpy = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "share", {
      value: shareSpy,
      configurable: true,
    })

    await act(async () => {
      root.render(
        createElement(VerifiedPledgeReceiptCard, {
          receipt: makeReceipt({
            backerName: "Nguyễn Minh",
            intendedAmount: 350_000,
            receivedAmount: 350_000,
            referenceCode: "GVBK2345",
          }),
        })
      )
    })

    const strip = container.querySelector("[data-receipt-share]")!
    expect(strip).not.toBeNull()
    expect(strip.className).toContain("print:hidden")
    expect(strip.querySelector("h3")?.textContent).toBe(RECEIPT_SHARE_HEADING)
    expect(strip.querySelector("[data-share-buttons]")).not.toBeNull()

    const fbLink = strip.querySelector<HTMLAnchorElement>('[data-share-action="facebook"]')!
    expect(fbLink).not.toBeNull()
    expect(fbLink.href).toBe(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent("https://give.vn/chien-dich/den-go")}`
    )
    expect(fbLink.href).not.toContain("quan-ly")
    expect(fbLink.href).not.toContain("GVBK2345")
    expect(fbLink.href).not.toContain("sao-ke")

    await act(async () => {
      strip.querySelector<HTMLButtonElement>('[data-share-action="copy"]')?.click()
    })
    expect(writeText).toHaveBeenCalledWith("https://give.vn/chien-dich/den-go")

    await act(async () => {
      strip.querySelector<HTMLButtonElement>('[data-share-action="zalo"]')?.click()
    })
    const zaloPayload = writeText.mock.calls[1]?.[0] as string
    expect(zaloPayload).toContain("Đèn gỗ thủ công")
    expect(zaloPayload).toContain("https://give.vn/chien-dich/den-go")
    expect(zaloPayload).not.toContain("Nguyễn Minh")
    expect(zaloPayload).not.toContain("350")
    expect(zaloPayload).not.toContain("GVBK2345")
    expect(zaloPayload).not.toContain("/quan-ly")

    await act(async () => {
      strip.querySelector<HTMLButtonElement>('[data-share-action="share"]')?.click()
    })
    expect(shareSpy).toHaveBeenCalledTimes(1)
    const shareArg = shareSpy.mock.calls[0]?.[0] as { title?: string; text?: string; url?: string }
    expect(shareArg.url).toBe("https://give.vn/chien-dich/den-go")
    expect(shareArg.title).toBe("Đèn gỗ thủ công")
    expect(shareArg.text).toContain("Đèn gỗ thủ công")
    expect(`${shareArg.title} ${shareArg.text} ${shareArg.url}`).not.toContain("Nguyễn Minh")
    expect(`${shareArg.title} ${shareArg.text} ${shareArg.url}`).not.toContain("350")
    expect(`${shareArg.title} ${shareArg.text} ${shareArg.url}`).not.toContain("GVBK2345")
    expect(`${shareArg.title} ${shareArg.text} ${shareArg.url}`).not.toContain("/quan-ly")
  })

  it("suppresses the viral share strip completely when campaign is non-public (DOS/Give#1152)", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedPledgeReceiptCard, {
          receipt: makeReceipt({
            campaign: { title: "Dự án tạm dừng", slug: "tam-dung", status: "suspended", type: "back" },
          }),
        })
      )
    })

    expect(container.querySelector("[data-receipt-share]")).toBeNull()
    expect(container.querySelector("[data-share-buttons]")).toBeNull()
    expect(container.textContent).not.toContain(RECEIPT_SHARE_HEADING)

    await act(async () => {
      root.render(
        createElement(VerifiedPledgeReceiptCard, {
          receipt: { ...makeReceipt(), isCampaignPublic: false },
        })
      )
    })

    expect(container.querySelector("[data-receipt-share]")).toBeNull()
    expect(container.querySelector("[data-share-buttons]")).toBeNull()
  })

  it("wraps verified status badge inside a min-w-0 header row while preserving print classes (DOS/Give#1359)", async () => {
    await act(async () => {
      root.render(createElement(VerifiedPledgeReceiptCard, { receipt: makeReceipt() }))
    })

    const article = container.querySelector("article[data-verified-receipt]")!
    const statusBadge = Array.from(article.querySelectorAll("span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Đã đối soát"
    )
    expect(statusBadge).toBeDefined()
    expect(statusBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining([
        "h-auto",
        "min-h-6",
        "py-0.5",
        "leading-snug",
        "max-w-full",
        "whitespace-normal",
        "print:border",
      ])
    )
    expect(statusBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(statusBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )
  })

  it("renders a print:hidden 1-click Decree-13-safe back-project invite caption with zero PII, amount, or receipt code (Give v105D, DOS/Give#1438)", async () => {
    window.location.href = "https://give.vn/quan-ly/ung-ho/GVBK2345"
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    await act(async () => {
      root.render(
        createElement(VerifiedPledgeReceiptCard, {
          receipt: makeReceipt({
            backerName: "Nguyễn Minh",
            intendedAmount: 350_000,
            receivedAmount: 350_000,
            referenceCode: "GVBK2345",
          }),
        })
      )
    })

    const captionBlock = container.querySelector<HTMLElement>("[data-receipt-invite-caption]")!
    expect(captionBlock).not.toBeNull()
    expect(captionBlock.className).toContain("print:hidden")

    const copyBtn = Array.from(captionBlock.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes(DONOR_CAPTION_COPY_LABEL)
    )!
    expect(copyBtn).not.toBeNull()
    expect(copyBtn.className).toContain("min-h-11")
    expect(copyBtn.className).toContain("print:hidden")
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)

    await act(async () => {
      copyBtn.click()
    })

    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = writeText.mock.calls[0]?.[0] as string
    expect(copied).toContain('đồng hành cùng dự án "Đèn gỗ thủ công"')
    expect(copied).toContain("https://give.vn/chien-dich/den-go")
    expect(copied).toContain(DONOR_CAPTION_TRUST_LINE)
    expect(copied).toContain(DONOR_CAPTION_VERIFY_LINE)
    expect(copied).not.toContain("Nguyễn Minh")
    expect(copied).not.toContain("350")
    expect(copied).not.toContain("GVBK2345")
    expect(copied).not.toContain("/quan-ly")
    expect(detectTextPiiKinds(copied)).toEqual([])
  })
})
