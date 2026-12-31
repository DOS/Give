// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { THEME_STORAGE_KEY } from "@/lib/theme"

import GlobalError from "./global-error"

/** Renders GlobalError in a mounted React root and clicks the retry button. */
async function renderAndClickRetry(props: Parameters<typeof GlobalError>[0]) {
  const prevAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const host = document.createElement("div")
  document.body.appendChild(host)
  const root = createRoot(host)
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    await act(async () => {
      root.render(createElement(GlobalError, props))
    })
    const btn = host.querySelector("button")
    expect(btn).not.toBeNull()
    await act(async () => {
      btn?.click()
    })
  } finally {
    await act(async () => {
      root.unmount()
    })
    consoleError.mockRestore()
    host.remove()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = prevAct
  }
}

describe("Root GlobalError fallback (DOS/Give#1163)", () => {
  it("renders a self-contained Vietnamese HTML document with resilient fallback styles, home link, retry button, and zero SSR effect warnings", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    const error = Object.assign(new Error("Internal root failure"), { digest: "abc-123" })
    let html: string
    try {
      html = renderToStaticMarkup(createElement(GlobalError, { error, retry: vi.fn(), reset: vi.fn() }))
      expect(consoleError).not.toHaveBeenCalled()
    } finally {
      consoleError.mockRestore()
    }

    expect(html).toContain('<html lang="vi">')
    expect(html).toContain("<title>Có lỗi xảy ra · Give</title>")
    expect(html).toContain(`localStorage.getItem("${THEME_STORAGE_KEY}")`)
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

  it("invokes retry() first when provided, falling back to reset() and window.location.reload()", async () => {
    const retry = vi.fn()
    const reset = vi.fn()

    await renderAndClickRetry({ error: new Error("boom"), retry, reset })
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()

    await renderAndClickRetry({ error: new Error("boom"), reset })
    expect(reset).toHaveBeenCalledTimes(1)

    const reload = vi.fn()
    const originalLocation = window.location
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, reload },
    })
    try {
      await renderAndClickRetry({ error: new Error("boom") })
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      })
    }
  })

  it("re-applies stored theme preference onto <html> on mount so dark/system users keep their theme (DOS/Give#1600)", async () => {
    const prevAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const originalHtml = document.documentElement.dataset.theme
    try {
      for (const mode of ["dark", "system"] as const) {
        window.localStorage.setItem(THEME_STORAGE_KEY, mode)
        document.documentElement.removeAttribute("data-theme")
        const host = document.createElement("div")
        document.body.appendChild(host)
        const root = createRoot(host)
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
        try {
          await act(async () => {
            root.render(createElement(GlobalError, { error: new Error("boom"), retry: vi.fn() }))
          })
          expect(document.documentElement.dataset.theme).toBe(mode)
          await act(async () => {
            root.unmount()
          })
        } finally {
          consoleError.mockRestore()
          host.remove()
        }
      }

      window.localStorage.removeItem(THEME_STORAGE_KEY)
      document.documentElement.dataset.theme = "dark"
      const host = document.createElement("div")
      document.body.appendChild(host)
      const root = createRoot(host)
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
      try {
        await act(async () => {
          root.render(createElement(GlobalError, { error: new Error("boom"), retry: vi.fn() }))
        })
        expect(document.documentElement.dataset.theme).toBeUndefined()
        await act(async () => {
          root.unmount()
        })
      } finally {
        consoleError.mockRestore()
        host.remove()
      }
    } finally {
      window.localStorage.removeItem(THEME_STORAGE_KEY)
      if (originalHtml) {
        document.documentElement.dataset.theme = originalHtml
      } else {
        document.documentElement.removeAttribute("data-theme")
      }
      ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = prevAct
    }
  })
})
