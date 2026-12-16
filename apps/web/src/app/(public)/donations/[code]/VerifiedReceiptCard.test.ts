// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildDonationReceiptModel,
  NON_PUBLIC_STATEMENT_NOTE,
  NON_TAX_INVOICE_DISCLAIMER,
  type DonationReceiptInput,
  type DonationReceiptModel,
} from "@/lib/donation-receipt"

import { VerifiedReceiptCard } from "./VerifiedReceiptCard"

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

function makeReceipt(overrides: Partial<DonationReceiptInput> = {}): DonationReceiptModel {
  const model = buildDonationReceiptModel({
    status: "received",
    receivedAmount: 250_000,
    referenceCode: "GVABCDEFG",
    createdAt: "2026-11-10T02:15:00.000Z",
    issuedAt: "2026-11-10T03:30:00.000Z",
    viewerKind: "donor",
    donorName: "Nguyễn Minh",
    isAnonymous: false,
    campaign: {
      title: "Bữa trưa cho em",
      slug: "nuoi-em",
      status: "live",
      type: "give",
    },
    organizer: {
      displayName: "Quỹ Bữa Trưa",
      verified: true,
    },
    origin: "https://give.vn",
    ...overrides,
  })
  if (!model) throw new Error("Expected valid receipt model")
  return model
}

describe("VerifiedReceiptCard (DOS/Give#395)", () => {
  it("renders verified reconciliation fields, public statement link, disclaimer, and prints on click", async () => {
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true })

    await act(async () => {
      root.render(createElement(VerifiedReceiptCard, { receipt: makeReceipt() }))
    })

    const article = container.querySelector("article[data-verified-receipt]")!
    expect(article).not.toBeNull()
    expect(article.className).toContain("print:max-w-[180mm]")
    expect(article.className).toContain("print:break-inside-avoid")

    expect(article.textContent).toContain("Biên nhận đối soát minh bạch")
    expect(article.textContent).toContain("Đã đối soát")
    expect(article.textContent).toContain("250.000")
    expect(article.textContent).toContain("GVABCDEFG")
    expect(article.textContent).toContain("Bữa trưa cho em")
    expect(article.textContent).toContain("Quỹ Bữa Trưa")
    expect(article.textContent).toContain("Đã xác minh")
    expect(article.textContent).toContain("Nguyễn Minh")
    expect(article.textContent).toContain("https://give.vn/chien-dich/nuoi-em/sao-ke")
    expect(article.textContent).toContain(NON_TAX_INVOICE_DISCLAIMER)

    const links = Array.from(article.querySelectorAll('a[href="/chien-dich/nuoi-em/sao-ke"]'))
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

  it("omits the donor row completely for guest viewers", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedReceiptCard, {
          receipt: makeReceipt({ viewerKind: "guest", donorName: "Private Guest Name" }),
        })
      )
    })

    expect(container.textContent).not.toContain("Người ủng hộ")
    expect(container.textContent).not.toContain("Private Guest Name")
  })

  it("renders 'Ẩn danh' and never leaks donor name for anonymous signed-in donors", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedReceiptCard, {
          receipt: makeReceipt({ viewerKind: "donor", donorName: "Secret Real Name", isAnonymous: true }),
        })
      )
    })

    expect(container.textContent).toContain("Người ủng hộ")
    expect(container.textContent).toContain("Ẩn danh")
    expect(container.textContent).not.toContain("Secret Real Name")
  })

  it("withholds statement links and organizer name when campaign is non-public", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedReceiptCard, {
          receipt: makeReceipt({
            campaign: { title: "Chiến dịch tạm dừng", slug: "tam-dung", status: "suspended", type: "give" },
            organizer: { displayName: "Hidden Org", verified: true },
          }),
        })
      )
    })

    expect(container.querySelector("a")).toBeNull()
    expect(container.textContent).not.toContain("/chien-dich/tam-dung/sao-ke")
    expect(container.textContent).not.toContain("Hidden Org")
    expect(container.textContent).toContain(NON_PUBLIC_STATEMENT_NOTE)
  })

  it("renders plan period when valid and omits issuedAt row when null", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedReceiptCard, {
          receipt: makeReceipt({ planPeriod: "2026-11-01", issuedAt: null }),
        })
      )
    })

    expect(container.textContent).toContain("Kỳ ủng hộ hằng tháng")
    expect(container.textContent).toContain("Tháng 11/2026")
    expect(container.textContent).not.toContain("Xuất biên nhận lúc")
  })

  it("applies break-words to non-public prose instead of break-all", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedReceiptCard, {
          receipt: makeReceipt({
            campaign: { title: "Chiến dịch tạm dừng", slug: "tam-dung", status: "suspended", type: "give" },
          }),
        })
      )
    })

    const noteSpan = Array.from(container.querySelectorAll("span")).find((el) =>
      el.textContent?.includes(NON_PUBLIC_STATEMENT_NOTE)
    )
    expect(noteSpan?.parentElement?.className).toContain("break-words")
    expect(noteSpan?.parentElement?.className).not.toContain("break-all")
  })

  it("refuses to render if passed an ineligible zero-amount or blank-code model directly", async () => {
    for (const tampered of [
      { ...makeReceipt(), receivedAmount: 0 },
      { ...makeReceipt(), receivedAmount: 0.4 },
      { ...makeReceipt(), referenceCode: "   " },
    ]) {
      await act(async () => {
        root.render(createElement(VerifiedReceiptCard, { receipt: tampered }))
      })
      expect(container.innerHTML).toBe("")
    }

    for (const badLink of [
      { path: "javascript:alert(1)", url: "javascript:alert(1)" },
      { path: "//evil.com/chien-dich/nuoi-em/sao-ke", url: "//evil.com/chien-dich/nuoi-em/sao-ke" },
      { path: "/chien-dich/../admin/sao-ke", url: "https://give.vn/chien-dich/../admin/sao-ke" },
    ]) {
      await act(async () => {
        root.render(
          createElement(VerifiedReceiptCard, {
            receipt: { ...makeReceipt(), statementLink: badLink, nonPublicStatementNote: null },
          })
        )
      })
      expect(container.querySelector("a")).toBeNull()
      expect(container.textContent).toContain(NON_PUBLIC_STATEMENT_NOTE)
    }
  })

  it("prefers active custom host over vercel.app preview alias without hydration mismatch (DOS/Give#785)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    window.location.href = "https://beta.give.vn/donations/GVABCDEFG"

    const betaReceipt = makeReceipt({ origin: "https://give-git-dev-metados.vercel.app" })
    const betaHost = document.createElement("div")
    betaHost.innerHTML = renderToString(createElement(VerifiedReceiptCard, { receipt: betaReceipt }))
    document.body.appendChild(betaHost)

    let betaHydrated: Root | undefined
    await act(async () => {
      betaHydrated = hydrateRoot(betaHost, createElement(VerifiedReceiptCard, { receipt: betaReceipt }))
    })

    const betaLink = betaHost.querySelector('a[href="/chien-dich/nuoi-em/sao-ke"]')
    expect(betaLink?.textContent).toBe("https://beta.give.vn/chien-dich/nuoi-em/sao-ke")
    expect(betaHost.textContent).not.toContain("vercel.app")
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => betaHydrated?.unmount())
    betaHost.remove()

    window.location.href = "https://give.vn/donations/GVABCDEFG"
    const prodReceipt = makeReceipt({ origin: "https://give.vn" })
    const prodSsrHtml = renderToString(createElement(VerifiedReceiptCard, { receipt: prodReceipt }))
    expect(prodSsrHtml).toContain("https://give.vn/chien-dich/nuoi-em/sao-ke")

    const prodHost = document.createElement("div")
    prodHost.innerHTML = prodSsrHtml
    const prodPreHydrationHtml = prodHost.innerHTML
    document.body.appendChild(prodHost)

    let prodHydrated: Root | undefined
    await act(async () => {
      prodHydrated = hydrateRoot(prodHost, createElement(VerifiedReceiptCard, { receipt: prodReceipt }))
    })

    const prodLink = prodHost.querySelector('a[href="/chien-dich/nuoi-em/sao-ke"]')
    expect(prodLink?.textContent).toBe("https://give.vn/chien-dich/nuoi-em/sao-ke")
    expect(prodHost.innerHTML).toBe(prodPreHydrationHtml)
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => prodHydrated?.unmount())
    prodHost.remove()
  })
})
