// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const navState = vi.hoisted(() => ({
  pathname: "/" as string | null,
}))

vi.mock("next/navigation", () => ({
  usePathname: () => navState.pathname,
}))

interface MockScriptProps {
  id?: string
  src?: string
  strategy?: string
  children?: string
}

vi.mock("next/script", () => ({
  default: ({ id, src, strategy, children }: MockScriptProps) =>
    createElement("script", { id, src, "data-strategy": strategy }, children),
}))

import { GoogleAnalytics } from "./GoogleAnalytics"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  navState.pathname = "/"
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  Reflect.deleteProperty(window, "gtag")
  Reflect.deleteProperty(window, "dataLayer")
  vi.restoreAllMocks()
})

describe("GoogleAnalytics component (DOS/Give#744)", () => {
  it("renders next/script tags with privacy-hardened config and dispatches page_view on public routes", () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    navState.pathname = "/chien-dich/xay-truong-vung-cao"

    act(() => {
      root.render(createElement(GoogleAnalytics, { measurementId: "G-GIVEVN2026" }))
    })

    const srcScript = container.querySelector("script#give-ga4-src")
    const initScript = container.querySelector("script#give-ga4-init")
    expect(srcScript).not.toBeNull()
    expect(srcScript?.getAttribute("src")).toBe("https://www.googletagmanager.com/gtag/js?id=G-GIVEVN2026")
    expect(srcScript?.getAttribute("data-strategy")).toBe("afterInteractive")

    expect(initScript).not.toBeNull()
    expect(initScript?.getAttribute("data-strategy")).toBe("afterInteractive")
    expect(initScript?.textContent).toContain('"G-GIVEVN2026"')
    expect(initScript?.textContent).toContain("anonymize_ip: true")
    expect(initScript?.textContent).toContain("allow_google_signals: false")
    expect(initScript?.textContent).toContain("allow_ad_personalization_signals: false")
    expect(initScript?.textContent).toContain("send_page_view: false")

    expect(gtagSpy).toHaveBeenCalledTimes(1)
    expect(gtagSpy).toHaveBeenCalledWith("event", "page_view", {
      page_path: "/chien-dich/xay-truong-vung-cao",
      page_location: `${window.location.origin}/chien-dich/xay-truong-vung-cao`,
      send_to: "G-GIVEVN2026",
    })

    // Re-rendering on the same pathname does not double-count page_view.
    act(() => {
      root.render(createElement(GoogleAnalytics, { measurementId: "G-GIVEVN2026" }))
    })
    expect(gtagSpy).toHaveBeenCalledTimes(1)
  })

  it("renders nothing and fires zero events on suppressed routes", () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy

    for (const suppressedPath of [
      "/embed/xay-truong",
      "/donations/GIV-SECRET123",
      "/invites/INV-TOKEN-999",
      "/auth/callback",
      "/admin/campaigns",
      "/quan-ly/chien-dich",
      "/me/campaigns",
    ]) {
      navState.pathname = suppressedPath
      const ssrHtml = renderToStaticMarkup(createElement(GoogleAnalytics, { measurementId: "G-GIVEVN2026" }))
      expect(ssrHtml).toBe("")

      act(() => {
        root.render(createElement(GoogleAnalytics, { measurementId: "G-GIVEVN2026" }))
      })
      expect(container.innerHTML).toBe("")
      expect(gtagSpy).not.toHaveBeenCalled()
    }
  })

  it("renders nothing and fires zero events when measurementId is invalid or malicious", () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    navState.pathname = "/chien-dich"

    for (const badId of ["", "UA-123456-1", "g-lowercase", "G-123456';alert(1)//"]) {
      expect(renderToStaticMarkup(createElement(GoogleAnalytics, { measurementId: badId }))).toBe("")
      act(() => {
        root.render(createElement(GoogleAnalytics, { measurementId: badId }))
      })
      expect(container.innerHTML).toBe("")
      expect(gtagSpy).not.toHaveBeenCalled()
    }
  })

  it("suppresses page_view when navigating to a sensitive route and strips query strings on public routes", () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy

    // 1. Initial public visit
    navState.pathname = "/"
    act(() => {
      root.render(createElement(GoogleAnalytics, { measurementId: "G-GIVEVN2026" }))
    })
    expect(gtagSpy).toHaveBeenCalledTimes(1)
    expect(gtagSpy).toHaveBeenLastCalledWith("event", "page_view", {
      page_path: "/",
      page_location: `${window.location.origin}/`,
      send_to: "G-GIVEVN2026",
    })

    // 2. Client-side navigation to guest donation receipt carrying secret tracking code
    navState.pathname = "/donations/GIV-SECRET999"
    act(() => {
      root.render(createElement(GoogleAnalytics, { measurementId: "G-GIVEVN2026" }))
    })
    expect(container.innerHTML).toBe("")
    expect(gtagSpy).toHaveBeenCalledTimes(1)

    // 3. Client-side navigation to public transparency page with query/hash
    navState.pathname = "/minh-bach/?code=do-not-leak#ledger"
    act(() => {
      root.render(createElement(GoogleAnalytics, { measurementId: "G-GIVEVN2026" }))
    })
    expect(gtagSpy).toHaveBeenCalledTimes(2)
    expect(gtagSpy).toHaveBeenLastCalledWith("event", "page_view", {
      page_path: "/minh-bach",
      page_location: `${window.location.origin}/minh-bach`,
      send_to: "G-GIVEVN2026",
    })
  })
})
