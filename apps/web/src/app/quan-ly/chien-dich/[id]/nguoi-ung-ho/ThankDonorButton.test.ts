// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { OrganizerThankDonorInput } from "@/lib/organizer-thank-donor"

import { ThankDonorButton, ThankDonorErrorBoundary } from "./ThankDonorButton"
import { ThankDonorModal } from "./ThankDonorModal"

const BASE_INPUT: OrganizerThankDonorInput = {
  campaignTitle: "Xây thư viện vùng cao 2026",
  campaignSlug: "xay-thu-vien-vung-cao",
  campaignType: "give",
  campaignIsPublic: true,
  donorName: "Nguyễn Minh",
  isAnonymous: false,
  amountVnd: 500_000,
  dateIso: "2026-11-10T04:00:00Z",
  origin: "https://give.vn",
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

describe("ThankDonorButton & ThankDonorModal (Give v123D, DOS/Give#1638)", () => {
  afterEach(() => {
    document.body.innerHTML = ""
    vi.restoreAllMocks()
  })

  it("lazy-loads ThankDonorModal via next/dynamic, uses semantic tokens only, and has zero U+2014 or lookbehinds", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const buttonSrc = readFileSync(resolve(dir, "ThankDonorButton.tsx"), "utf8")
    const modalSrc = readFileSync(resolve(dir, "ThankDonorModal.tsx"), "utf8")

    expect(buttonSrc).toContain('import dynamic from "next/dynamic"')
    expect(buttonSrc).toContain("ssr: false")
    expect(buttonSrc).toContain("./ThankDonorModal")
    // Ensure ThankDonorButton keeps zero runtime imports from organizer-thank-donor so next/dynamic isolates it.
    const thankDonorImports = buttonSrc
      .split("\n")
      .filter((line) => line.startsWith("import ") && line.includes("@/lib/organizer-thank-donor"))
    expect(thankDonorImports.length).toBeGreaterThan(0)
    for (const line of thankDonorImports) {
      expect(line).toMatch(/^import type /)
    }
    expect(modalSrc).toContain('role="img"')
    expect(modalSrc).not.toContain("onCopy={() => setStatus(")

    for (const src of [buttonSrc, modalSrc]) {
      expect(src).not.toMatch(RAW_PALETTE_CLASS)
      expect(src).not.toContain("\u2014")
      expect(src).not.toContain("(?<=")
      expect(src).not.toContain("(?<!")
    }
  })

  it("renders accessible 44px print:hidden trigger without eagerly mounting modal", () => {
    const html = renderToStaticMarkup(createElement(ThankDonorButton, { input: BASE_INPUT }))
    expect(html).toContain("Cảm ơn người ủng hộ")
    expect(html).toContain("min-h-11")
    expect(html).toContain("print:hidden")
    expect(html).toContain("data-thank-donor-trigger")
    expect(html).not.toContain("data-thank-donor-canvas")
    expect(html).not.toContain("data-thank-donor-caption")
  })

  it("renders ErrorBoundary fallback without U+2014 on chunk failure", async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    const Crash = () => {
      throw new Error("chunk load failed")
    }
    await act(async () => {
      root.render(createElement(ThankDonorErrorBoundary, null, createElement(Crash)))
    })
    expect(container.innerHTML).toContain('role="alert"')
    expect(container.innerHTML).toContain("data-thank-donor-error")
    expect(container.textContent).not.toContain("\u2014")
    await act(async () => {
      root.unmount()
    })
    spy.mockRestore()
  })

  it("toggles hide-amount inside ThankDonorModal and strictly hides VND from caption and summary", async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    const triggerRef = { current: null }

    await act(async () => {
      root.render(
        createElement(ThankDonorModal, {
          open: true,
          onClose: () => {},
          input: BASE_INPUT,
          returnFocusRef: triggerRef,
        })
      )
    })

    const captionBefore = (document.querySelector("[data-thank-donor-caption]") as HTMLTextAreaElement)?.value ?? ""
    const amountBefore = document.querySelector("[data-thank-donor-amount]")?.textContent ?? ""
    expect(captionBefore).toContain("500.000")
    expect(amountBefore).toContain("500.000")

    const checkbox = document.querySelector("[data-thank-donor-hide-amount]") as HTMLInputElement
    expect(checkbox).not.toBeNull()
    await act(async () => {
      checkbox.click()
    })

    const captionAfter = (document.querySelector("[data-thank-donor-caption]") as HTMLTextAreaElement)?.value ?? ""
    const amountAfter = document.querySelector("[data-thank-donor-amount]")?.textContent ?? ""
    expect(captionAfter).not.toContain("500.000")
    expect(captionAfter).not.toContain("₫")
    expect(amountAfter).toContain("Số tiền được ẩn để bảo vệ quyền riêng tư")
    expect(document.body.textContent).not.toContain("\u2014")

    await act(async () => {
      root.unmount()
    })
  })

  it("forces anonymous donor name to 'Người ủng hộ ẩn danh' inside ThankDonorModal", async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    const triggerRef = { current: null }

    await act(async () => {
      root.render(
        createElement(ThankDonorModal, {
          open: true,
          onClose: () => {},
          input: { ...BASE_INPUT, isAnonymous: true, donorName: "Lê Bí Mật" },
          returnFocusRef: triggerRef,
        })
      )
    })

    expect(document.querySelector("[data-thank-donor-name]")?.textContent).toBe("Người ủng hộ ẩn danh")
    expect((document.querySelector("[data-thank-donor-caption]") as HTMLTextAreaElement)?.value).toContain(
      "Người ủng hộ ẩn danh"
    )
    expect(document.body.textContent).not.toContain("Lê Bí Mật")

    await act(async () => {
      root.unmount()
    })
  })
})
