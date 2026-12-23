// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildCsrEmbedIframeCode,
  buildCsrEmbedPath,
  buildCsrEmbedUrl,
  CSR_EMBED_HEIGHT_COMPACT,
  CSR_EMBED_HEIGHT_DEFAULT,
  CsrEmbedCopyPanel,
} from "@/components/partners/CsrEmbedCopyPanel"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

describe("CsrEmbedCopyPanel & pure embed helpers (DOS/Give#1176)", () => {
  let container: HTMLDivElement
  let root: Root
  let restorePolyfills: () => void

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    restorePolyfills = installRadixDomPolyfills()
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    restorePolyfills()
  })

  it("builds safe, HTML-escaped /embed/doi-ung/[slug] URLs and iframe snippets", () => {
    expect(buildCsrEmbedPath("xay-truong-ban-may")).toBe("/embed/doi-ung/xay-truong-ban-may")
    expect(buildCsrEmbedPath("xay-truong-ban-may", { theme: "dark", compact: true })).toBe(
      "/embed/doi-ung/xay-truong-ban-may?theme=dark&compact=1"
    )
    expect(buildCsrEmbedUrl("xay-truong-ban-may", { origin: "https://give.vn" })).toBe(
      "https://give.vn/embed/doi-ung/xay-truong-ban-may"
    )
    expect(buildCsrEmbedUrl("xay-truong-ban-may", { origin: "javascript:alert(1)" })).toBe(
      "/embed/doi-ung/xay-truong-ban-may"
    )

    const snippet = buildCsrEmbedIframeCode({
      slug: "xay-truong-ban-may",
      title: 'Chiến dịch "A" <script>',
      origin: "https://give.vn",
      theme: "auto",
      compact: true,
    })
    expect(snippet).toContain('src="https://give.vn/embed/doi-ung/xay-truong-ban-may?theme=auto&amp;compact=1"')
    expect(snippet).toContain('title="Tác động tài trợ đối ứng: Chiến dịch &quot;A&quot; &lt;script&gt; · Give.vn"')
    expect(snippet).toContain(`height="${CSR_EMBED_HEIGHT_COMPACT}"`)
    expect(snippet).toContain('loading="lazy"')
    expect(snippet).toContain('referrerpolicy="strict-origin-when-cross-origin"')
  })

  it("renders print:hidden panel with lazy iframe preview and switches size/theme interactively", () => {
    const html = renderToStaticMarkup(
      createElement(CsrEmbedCopyPanel, {
        slug: "xay-truong-ban-may",
        campaignTitle: "Xây trường Bản Mây",
        serverOrigin: "https://give.vn",
        fallbackOrigin: "https://give.vn",
      })
    )
    expect(html).toContain("print:hidden")
    expect(html).toContain('loading="lazy"')
    expect(html).toContain("/embed/doi-ung/xay-truong-ban-may")
    expect(html).not.toContain("<h1")

    act(() => {
      root.render(
        createElement(CsrEmbedCopyPanel, {
          slug: "xay-truong-ban-may",
          campaignTitle: "Xây trường Bản Mây",
          serverOrigin: "https://give.vn",
          fallbackOrigin: "https://give.vn",
        })
      )
    })

    const iframe = container.querySelector<HTMLIFrameElement>("[data-csr-embed-preview-frame]")!
    const textarea = container.querySelector<HTMLTextAreaElement>("[data-csr-embed-code]")!
    expect(iframe.getAttribute("src")).toBe("/embed/doi-ung/xay-truong-ban-may")
    expect(iframe.getAttribute("height")).toBe(String(CSR_EMBED_HEIGHT_DEFAULT))
    expect(textarea.value).toContain("https://give.vn/embed/doi-ung/xay-truong-ban-may")

    // Switch to compact + dark theme
    const compactBtn = container.querySelector<HTMLButtonElement>('[data-csr-embed-size="compact"]')!
    const darkBtn = container.querySelector<HTMLButtonElement>('[data-csr-embed-theme="dark"]')!
    act(() => {
      compactBtn.click()
      darkBtn.click()
    })

    expect(compactBtn.getAttribute("aria-pressed")).toBe("true")
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true")
    expect(iframe.getAttribute("src")).toBe("/embed/doi-ung/xay-truong-ban-may?theme=dark&compact=1")
    expect(iframe.getAttribute("height")).toBe(String(CSR_EMBED_HEIGHT_COMPACT))
    expect(textarea.value).toContain("theme=dark&amp;compact=1")
    expect(textarea.value).toContain(`height="${CSR_EMBED_HEIGHT_COMPACT}"`)
  })

  it("copies iframe snippet to clipboard in 1 tap and announces polite status", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(CsrEmbedCopyPanel, {
          slug: "xay-truong-ban-may",
          campaignTitle: "Xây trường Bản Mây",
          serverOrigin: "https://give.vn",
          fallbackOrigin: "https://give.vn",
        })
      )
    })

    const copyBtn = container.querySelector<HTMLButtonElement>("[data-csr-embed-copy-btn]")!
    await act(async () => {
      copyBtn.click()
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0]?.[0]).toContain("https://give.vn/embed/doi-ung/xay-truong-ban-may")
    expect(container.querySelector("[data-csr-embed-copy-status]")?.textContent).toContain("Đã sao chép mã nhúng")
  })
})
