// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"

import { OrganizerTrustBadgeKit } from "./OrganizerTrustBadgeKit"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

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
  vi.restoreAllMocks()
})

describe("OrganizerTrustBadgeKit (Give v105C, DOS/Give#1437)", () => {
  it("renders nothing when the organizer handle is missing, reserved, invalid, or PII-bearing", () => {
    for (const handle of [null, undefined, "", "admin", "bad handle", "0901234567", "quy-001203045678"]) {
      const html = renderToStaticMarkup(
        createElement(OrganizerTrustBadgeKit, {
          handle,
          displayName: "Quỹ Bản Mây",
          isVerified: true,
        })
      )
      expect(html).toBe("")
    }
  })

  it("renders collapsed by default with 4 ready-to-copy snippets (including sandboxed iframe), safe preview anchor, 16px mono HTML/iframe fields, min-h-11 CopyButtons, zero .btn-primary, zero nested cards, and zero raw Tailwind palette classes", () => {
    act(() => {
      root.render(
        createElement(OrganizerTrustBadgeKit, {
          handle: "quy-ban-may",
          displayName: "Quỹ Bản Mây",
          isVerified: true,
          origin: "https://give.vn",
        })
      )
    })

    const details = container.querySelector<HTMLDetailsElement>("[data-trust-badge-kit]")
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)

    const summary = details?.querySelector("summary")
    expect(summary?.textContent).toContain("Huy hiệu minh bạch Give.vn (Bio & Website)")
    expect(summary?.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull()

    const previewAnchor = container.querySelector<HTMLAnchorElement>("[data-trust-badge-preview] a")
    expect(previewAnchor).not.toBeNull()
    expect(previewAnchor?.getAttribute("href")).toBe("https://give.vn/u/quy-ban-may")
    expect(previewAnchor?.getAttribute("target")).toBe("_blank")
    expect(previewAnchor?.getAttribute("rel")).toBe("noopener noreferrer")
    expect(previewAnchor?.querySelector("[data-verified-icon]")).not.toBeNull()
    expect(previewAnchor?.textContent).toContain("Huy hiệu minh bạch Give.vn · Quỹ Bản Mây (Đã xác minh)")

    const socialField = container.querySelector<HTMLTextAreaElement>('[data-trust-badge-snippet="social-bio"]')
    const emailField = container.querySelector<HTMLTextAreaElement>('[data-trust-badge-snippet="email-signature"]')
    const htmlField = container.querySelector<HTMLTextAreaElement>('[data-trust-badge-snippet="website-html"]')
    const iframeField = container.querySelector<HTMLTextAreaElement>('[data-trust-badge-snippet="website-iframe"]')

    expect(htmlField?.className).toContain("font-mono")
    expect(htmlField?.className).toContain("text-base")
    expect(htmlField?.className).not.toContain("text-sm")

    expect(iframeField?.className).toContain("font-mono")
    expect(iframeField?.className).toContain("text-base")
    expect(iframeField?.className).not.toContain("text-sm")

    expect(socialField?.value).toBe(
      "Đã xác minh · Minh bạch 0% phí · Xem sao kê công khai tại https://give.vn/u/quy-ban-may"
    )
    expect(emailField?.value).toBe(
      "Quỹ Bản Mây · Đã xác minh trên Give.vn · Hồ sơ thiện nguyện minh bạch 0% phí: https://give.vn/u/quy-ban-may/report"
    )
    expect(htmlField?.value).toContain('href="https://give.vn/u/quy-ban-may"')
    expect(htmlField?.value).toContain('target="_blank" rel="noopener noreferrer"')

    expect(iframeField?.value).toContain('src="https://give.vn/embed/ho-so/quy-ban-may"')
    expect(iframeField?.value).toContain('loading="lazy"')
    expect(iframeField?.value).toContain('referrerpolicy="no-referrer"')
    expect(iframeField?.value).toContain('sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"')
    expect(iframeField?.value).not.toContain("allow-same-origin")
    expect(iframeField?.value).not.toContain("allow-forms")

    expect(detectTextPiiKinds(socialField!.value)).toEqual([])
    expect(detectTextPiiKinds(emailField!.value)).toEqual([])
    expect(detectTextPiiKinds(htmlField!.value)).toEqual([])
    expect(detectTextPiiKinds(iframeField!.value)).toEqual([])

    const copyButtons = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter((btn) =>
      btn.textContent?.includes("Sao chép")
    )
    expect(copyButtons).toHaveLength(4)
    for (const button of copyButtons) {
      expect(button.className).toContain("min-h-11")
    }

    expect(container.querySelector(".btn-primary")).toBeNull()
    expect(container.querySelector(".card .card")).toBeNull()
    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("omits the verified icon and verified claims for unverified organizers", () => {
    act(() => {
      root.render(
        createElement(OrganizerTrustBadgeKit, {
          handle: "quy-ban-may",
          displayName: "Quỹ Bản Mây",
          isVerified: false,
          origin: "https://give.vn",
        })
      )
    })

    const previewAnchor = container.querySelector<HTMLAnchorElement>("[data-trust-badge-preview] a")
    expect(previewAnchor?.querySelector("[data-verified-icon]")).toBeNull()
    expect(previewAnchor?.textContent).toBe("Huy hiệu minh bạch Give.vn · Quỹ Bản Mây")
    expect(previewAnchor?.textContent).not.toContain("Đã xác minh")
  })

  it("resolves https://beta.give.vn from browser origin when configured origin is unset or a Vercel preview alias", () => {
    const happyDomWindow = window as unknown as { happyDOM?: { setURL: (url: string) => void } }
    const originalUrl = window.location.href
    happyDomWindow.happyDOM?.setURL("https://beta.give.vn/quan-ly")
    try {
      act(() => {
        root.render(
          createElement(OrganizerTrustBadgeKit, {
            handle: "quy-ban-may",
            displayName: "Quỹ Bản Mây",
            isVerified: false,
            origin: "https://give-preview.vercel.app",
          })
        )
      })

      const socialField = container.querySelector<HTMLTextAreaElement>('[data-trust-badge-snippet="social-bio"]')
      const emailField = container.querySelector<HTMLTextAreaElement>('[data-trust-badge-snippet="email-signature"]')
      const iframeField = container.querySelector<HTMLTextAreaElement>('[data-trust-badge-snippet="website-iframe"]')
      expect(socialField?.value).toContain("https://beta.give.vn/u/quy-ban-may")
      expect(emailField?.value).toContain("https://beta.give.vn/u/quy-ban-may/report")
      expect(iframeField?.value).toContain('src="https://beta.give.vn/embed/ho-so/quy-ban-may"')
    } finally {
      happyDomWindow.happyDOM?.setURL(originalUrl)
    }
  })

  it("copies each of the 4 snippets via 1-click CopyButton and sanitizes unsafe origins and PII/XSS displayName", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(OrganizerTrustBadgeKit, {
          handle: "quy-ban-may",
          displayName: "Quỹ <script>alert(1)</script> - 0901234567",
          isVerified: false,
          origin: "https://give-preview-abc.vercel.app",
        })
      )
    })

    const copyButtons = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter((btn) =>
      btn.textContent?.includes("Sao chép")
    )
    expect(copyButtons).toHaveLength(4)

    for (let i = 0; i < copyButtons.length; i += 1) {
      await act(async () => {
        copyButtons[i]?.click()
        await Promise.resolve()
      })
    }

    expect(writeText).toHaveBeenCalledTimes(4)
    expect(writeText).toHaveBeenNthCalledWith(
      1,
      "Minh bạch 0% phí · Xem sao kê công khai tại https://give.vn/u/quy-ban-may"
    )
    expect(writeText).toHaveBeenNthCalledWith(
      2,
      "Quỹ <script>alert(1)</script> · Hồ sơ thiện nguyện minh bạch 0% phí: https://give.vn/u/quy-ban-may/report"
    )
    const copiedHtml = writeText.mock.calls[2]?.[0] as string
    expect(copiedHtml).toContain('href="https://give.vn/u/quy-ban-may"')
    expect(copiedHtml).toContain('target="_blank" rel="noopener noreferrer"')
    expect(copiedHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(copiedHtml).not.toContain("<script>")
    expect(copiedHtml).not.toContain("0901234567")
    expect(copiedHtml).not.toContain("vercel.app")
    expect(detectTextPiiKinds(copiedHtml)).toEqual([])

    const copiedIframe = writeText.mock.calls[3]?.[0] as string
    expect(copiedIframe).toContain('src="https://give.vn/embed/ho-so/quy-ban-may"')
    expect(copiedIframe).toContain('sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"')
    expect(copiedIframe).not.toContain("allow-same-origin")
    expect(copiedIframe).toContain('referrerpolicy="no-referrer"')
    expect(copiedIframe).toContain('loading="lazy"')
    expect(copiedIframe).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(copiedIframe).not.toContain("<script>")
    expect(copiedIframe).not.toContain("0901234567")
    expect(copiedIframe).not.toContain("vercel.app")
    expect(detectTextPiiKinds(copiedIframe)).toEqual([])
  })
})
