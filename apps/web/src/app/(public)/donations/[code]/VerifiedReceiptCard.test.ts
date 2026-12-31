// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildDonationReceiptModel,
  NON_PUBLIC_STATEMENT_NOTE,
  NON_TAX_INVOICE_DISCLAIMER,
  RECEIPT_SHARE_HEADING,
  type DonationReceiptInput,
  type DonationReceiptModel,
} from "@/lib/donation-receipt"
import {
  DONOR_CAPTION_COPY_LABEL,
  DONOR_CAPTION_TRUST_LINE,
  DONOR_CAPTION_VERIFY_LINE,
} from "@/lib/donor-share-caption"
import { detectTextPiiKinds } from "@/lib/pii-guard"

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
    expect(article.textContent).not.toContain("?q=GVABCDEFG")
    expect(article.textContent).toContain(NON_TAX_INVOICE_DISCLAIMER)

    const dlStatementLink = article.querySelector<HTMLAnchorElement>("dl a")
    expect(dlStatementLink).not.toBeNull()
    expect(dlStatementLink?.getAttribute("href")).toBe("/chien-dich/nuoi-em/sao-ke")
    expect(dlStatementLink?.textContent).toBe("https://give.vn/chien-dich/nuoi-em/sao-ke")

    const screenStatementLink = article.querySelector<HTMLAnchorElement>(
      'a[href="/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG"]'
    )
    expect(screenStatementLink).not.toBeNull()
    expect(screenStatementLink?.textContent).toBe("Xem sao kê công khai")
    expect(screenStatementLink?.parentElement?.className).toContain("print:hidden")

    const exportBtn = article.querySelector<HTMLButtonElement>("[data-export-receipt-card]")!
    expect(exportBtn).not.toBeNull()
    expect(exportBtn.textContent).toContain("Tải ảnh biên nhận đối soát")
    expect(exportBtn.className).toContain("btn-secondary")
    expect(exportBtn.className).toContain("print:hidden")
    expect(exportBtn.closest(".print\\:hidden")).not.toBeNull()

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
    expect(container.querySelector("[data-receipt-verification-qr]")).toBeNull()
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
      expect(container.querySelector("[data-receipt-verification-qr]")).toBeNull()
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

    const betaLink = betaHost.querySelector('dl a[href="/chien-dich/nuoi-em/sao-ke"]')
    expect(betaLink?.textContent).toBe("https://beta.give.vn/chien-dich/nuoi-em/sao-ke")
    expect(betaHost.querySelector("[data-receipt-verification-qr-url]")?.textContent).toBe(
      "https://beta.give.vn/chien-dich/nuoi-em/sao-ke"
    )
    expect(betaHost.querySelector('a[href="/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG"]')?.textContent).toBe(
      "Xem sao kê công khai"
    )
    expect(betaHost.querySelector("[data-receipt-invite-caption-text]")?.textContent).toContain(
      "https://beta.give.vn/chien-dich/nuoi-em"
    )
    expect(betaHost.textContent).not.toContain("vercel.app")
    expect(errorSpy).not.toHaveBeenCalled()

    act(() => betaHydrated?.unmount())
    betaHost.remove()

    window.location.href = "https://give.vn/donations/GVABCDEFG"
    const prodReceipt = makeReceipt({ origin: "https://give.vn" })
    const prodSsrHtml = renderToString(createElement(VerifiedReceiptCard, { receipt: prodReceipt }))
    expect(prodSsrHtml).toContain("https://give.vn/chien-dich/nuoi-em/sao-ke")
    expect(prodSsrHtml).toContain("data-receipt-verification-qr")

    const prodHost = document.createElement("div")
    prodHost.innerHTML = prodSsrHtml
    const prodPreHydrationHtml = prodHost.innerHTML
    document.body.appendChild(prodHost)

    let prodHydrated: Root | undefined
    await act(async () => {
      prodHydrated = hydrateRoot(prodHost, createElement(VerifiedReceiptCard, { receipt: prodReceipt }))
    })

    const prodLink = prodHost.querySelector('dl a[href="/chien-dich/nuoi-em/sao-ke"]')
    expect(prodLink?.textContent).toBe("https://give.vn/chien-dich/nuoi-em/sao-ke")
    expect(prodHost.querySelector("[data-receipt-verification-qr-url]")?.textContent).toBe(
      "https://give.vn/chien-dich/nuoi-em/sao-ke"
    )
    expect(prodHost.querySelector('a[href="/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG"]')?.textContent).toBe(
      "Xem sao kê công khai"
    )
    expect(prodHost.querySelector("[data-receipt-invite-caption-text]")?.textContent).toContain(
      "https://give.vn/chien-dich/nuoi-em"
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
      root.render(createElement(VerifiedReceiptCard, { receipt: makeReceipt() }))
    })

    const qrBlock = container.querySelector<HTMLElement>("[data-receipt-verification-qr]")!
    expect(qrBlock).not.toBeNull()
    expect(qrBlock.className).not.toContain("print:hidden")
    expect(qrBlock.className).toContain("print:break-inside-avoid")
    expect(qrBlock.textContent).toContain("Quét để đối chiếu sao kê công khai · Không phải mã chuyển tiền")
    expect(qrBlock.querySelector("[data-receipt-verification-qr-url]")?.textContent).toBe(
      "https://give.vn/chien-dich/nuoi-em/sao-ke"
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

    expect(writeText).toHaveBeenCalledWith("GVABCDEFG")
  })

  it("renders a print:hidden viral share strip pointing only to /chien-dich/<slug> with zero PII (DOS/Give#1152)", async () => {
    window.location.href = "https://give.vn/donations/GVABCDEFG"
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
        createElement(VerifiedReceiptCard, {
          receipt: makeReceipt({
            donorName: "Nguyễn Minh",
            receivedAmount: 250_000,
            referenceCode: "GVABCDEFG",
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
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent("https://give.vn/chien-dich/nuoi-em")}`
    )
    expect(fbLink.href).not.toContain("donations")
    expect(fbLink.href).not.toContain("GVABCDEFG")
    expect(fbLink.href).not.toContain("sao-ke")

    await act(async () => {
      strip.querySelector<HTMLButtonElement>('[data-share-action="copy"]')?.click()
    })
    expect(writeText).toHaveBeenCalledWith("https://give.vn/chien-dich/nuoi-em")

    await act(async () => {
      strip.querySelector<HTMLButtonElement>('[data-share-action="zalo"]')?.click()
    })
    const zaloPayload = writeText.mock.calls[1]?.[0] as string
    expect(zaloPayload).toContain("Bữa trưa cho em")
    expect(zaloPayload).toContain("https://give.vn/chien-dich/nuoi-em")
    expect(zaloPayload).not.toContain("Nguyễn Minh")
    expect(zaloPayload).not.toContain("250")
    expect(zaloPayload).not.toContain("GVABCDEFG")
    expect(zaloPayload).not.toContain("/donations")

    await act(async () => {
      strip.querySelector<HTMLButtonElement>('[data-share-action="share"]')?.click()
    })
    expect(shareSpy).toHaveBeenCalledTimes(1)
    const shareArg = shareSpy.mock.calls[0]?.[0] as { title?: string; text?: string; url?: string }
    expect(shareArg.url).toBe("https://give.vn/chien-dich/nuoi-em")
    expect(shareArg.title).toBe("Bữa trưa cho em")
    expect(shareArg.text).toContain("Bữa trưa cho em")
    expect(`${shareArg.title} ${shareArg.text} ${shareArg.url}`).not.toContain("Nguyễn Minh")
    expect(`${shareArg.title} ${shareArg.text} ${shareArg.url}`).not.toContain("250")
    expect(`${shareArg.title} ${shareArg.text} ${shareArg.url}`).not.toContain("GVABCDEFG")
    expect(`${shareArg.title} ${shareArg.text} ${shareArg.url}`).not.toContain("/donations")
  })

  it("suppresses the viral share strip completely when campaign is non-public (DOS/Give#1152)", async () => {
    await act(async () => {
      root.render(
        createElement(VerifiedReceiptCard, {
          receipt: makeReceipt({
            campaign: { title: "Chiến dịch tạm dừng", slug: "tam-dung", status: "suspended", type: "give" },
          }),
        })
      )
    })

    expect(container.querySelector("[data-receipt-share]")).toBeNull()
    expect(container.querySelector("[data-share-buttons]")).toBeNull()
    expect(container.textContent).not.toContain(RECEIPT_SHARE_HEADING)

    await act(async () => {
      root.render(
        createElement(VerifiedReceiptCard, {
          receipt: { ...makeReceipt(), isCampaignPublic: false },
        })
      )
    })

    expect(container.querySelector("[data-receipt-share]")).toBeNull()
    expect(container.querySelector("[data-share-buttons]")).toBeNull()
    expect(container.querySelector("[data-receipt-invite-caption]")).toBeNull()
  })

  it("renders a print:hidden 1-click Decree-13-safe donor invite caption button with zero PII, amount, or receipt code (Give v105D, DOS/Give#1438)", async () => {
    window.location.href = "https://give.vn/donations/GVABCDEFG"
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    await act(async () => {
      root.render(
        createElement(VerifiedReceiptCard, {
          receipt: makeReceipt({
            donorName: "Nguyễn Minh",
            receivedAmount: 250_000,
            referenceCode: "GVABCDEFG",
            campaign: {
              title: "Bữa trưa cho em - SĐT 0912345678",
              slug: "nuoi-em",
              status: "live",
              type: "give",
            },
          }),
        })
      )
    })

    const strip = container.querySelector<HTMLElement>("[data-receipt-share]")!
    expect(strip).not.toBeNull()
    expect(strip.className).toContain("print:hidden")

    const captionBlock = strip.querySelector<HTMLElement>("[data-receipt-invite-caption]")!
    expect(captionBlock).not.toBeNull()
    expect(captionBlock.className).toContain("print:hidden")

    const captionPreview = captionBlock.querySelector<HTMLElement>("[data-receipt-invite-caption-text]")!
    expect(captionPreview).not.toBeNull()
    expect(captionPreview.textContent).toContain("Bữa trưa cho em")
    expect(captionPreview.textContent).toContain("https://give.vn/chien-dich/nuoi-em")
    expect(captionPreview.textContent).toContain(DONOR_CAPTION_TRUST_LINE)
    expect(captionPreview.textContent).toContain(DONOR_CAPTION_VERIFY_LINE)

    const copyBtn = Array.from(captionBlock.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes(DONOR_CAPTION_COPY_LABEL)
    )!
    expect(copyBtn).not.toBeNull()
    expect(copyBtn.getAttribute("type")).toBe("button")
    expect(copyBtn.className).toContain("min-h-11")
    expect(copyBtn.className).toContain("print:hidden")
    expect(copyBtn.className).not.toContain("btn-primary")
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)

    await act(async () => {
      copyBtn.click()
    })

    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = writeText.mock.calls[0]?.[0] as string
    expect(copied).toBe(captionPreview.textContent)
    expect(copied).toContain("Bữa trưa cho em")
    expect(copied).toContain("https://give.vn/chien-dich/nuoi-em")
    expect(copied).toContain(DONOR_CAPTION_TRUST_LINE)
    expect(copied).toContain(DONOR_CAPTION_VERIFY_LINE)
    expect(copied).not.toContain("Nguyễn Minh")
    expect(copied).not.toContain("250")
    expect(copied).not.toContain("GVABCDEFG")
    expect(copied).not.toContain("0912345678")
    expect(copied).not.toContain("/donations")
    expect(copied).not.toContain("/sao-ke")
    expect(detectTextPiiKinds(copied)).toEqual([])
  })
})
