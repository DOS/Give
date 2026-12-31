// @vitest-environment happy-dom
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import GlobalError from "./global-error"

/** Extracts the button onClick handler from the rendered GlobalError React tree. */
function findButtonOnClick(node: unknown): (() => void) | null {
  if (!node || typeof node !== "object") return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findButtonOnClick(child)
      if (found) return found
    }
    return null
  }
  const el = node as { type?: unknown; props?: { children?: unknown; onClick?: () => void } }
  if (el.type === "button" && typeof el.props?.onClick === "function") {
    return el.props.onClick
  }
  return el.props?.children ? findButtonOnClick(el.props.children) : null
}

describe("Root GlobalError fallback (DOS/Give#1163)", () => {
  it("renders a self-contained Vietnamese HTML document with resilient fallback styles, home link, and retry button", () => {
    const error = Object.assign(new Error("Internal root failure"), { digest: "abc-123" })
    const html = renderToStaticMarkup(createElement(GlobalError, { error, retry: vi.fn(), reset: vi.fn() }))

    expect(html).toContain('<html lang="vi">')
    expect(html).toContain("<title>Có lỗi xảy ra · Give</title>")
    expect(html).toContain("<style>")
    expect(html).toContain("var(--font-be-vietnam-pro, system-ui)")
    expect(html).not.toContain("var(--font-be-vietnam-pro),")
    expect(html).toContain("color-scheme: light;")
    expect(html).not.toContain("color-scheme: light dark;")
    expect(html).toContain(':root[data-theme="dark"]')
    expect(html).toMatch(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\[data-theme="system"\]/)
    expect(html).toContain("<main")
    expect(html).toContain("Có lỗi xảy ra</h1>")
    expect(html).toContain("Give đang gặp sự cố ngoài ý muốn")
    expect(html).toContain("Mã tham chiếu: abc-123")
    expect(html).not.toContain("Internal root failure")
    expect(html).toContain('aria-hidden="true"')

    const homeIdx = html.indexOf('href="/"')
    const retryIdx = html.indexOf('type="button"')
    expect(homeIdx).toBeGreaterThan(-1)
    expect(retryIdx).toBeGreaterThan(homeIdx)
    expect(html).toContain("Về trang chủ</a>")
    expect(html).toContain("Thử lại</button>")
  })

  it("omits the digest line when error.digest is absent or blank", () => {
    const htmlAbsent = renderToStaticMarkup(createElement(GlobalError, { error: new Error("boom"), retry: vi.fn() }))
    expect(htmlAbsent).not.toContain("Mã tham chiếu:")

    const blankError = Object.assign(new Error("boom"), { digest: "   " })
    const htmlBlank = renderToStaticMarkup(createElement(GlobalError, { error: blankError, retry: vi.fn() }))
    expect(htmlBlank).not.toContain("Mã tham chiếu:")
  })

  it("invokes retry() first when provided, falling back to reset() and window.location.reload()", () => {
    const retry = vi.fn()
    const reset = vi.fn()

    const withBoth = GlobalError({ error: new Error("boom"), retry, reset })
    const onClickBoth = findButtonOnClick(withBoth)
    expect(onClickBoth).toBeTypeOf("function")
    onClickBoth?.()
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()

    const withResetOnly = GlobalError({ error: new Error("boom"), reset })
    const onClickReset = findButtonOnClick(withResetOnly)
    expect(onClickReset).toBeTypeOf("function")
    onClickReset?.()
    expect(reset).toHaveBeenCalledTimes(1)

    const reload = vi.fn()
    const originalLocation = window.location
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, reload },
    })
    try {
      const withNeither = GlobalError({ error: new Error("boom") })
      const onClickNeither = findButtonOnClick(withNeither)
      expect(onClickNeither).toBeTypeOf("function")
      onClickNeither?.()
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      })
    }
  })
})
