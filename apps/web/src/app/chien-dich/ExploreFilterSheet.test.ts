// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DEFAULT_DISCOVERY, type Category, type DiscoveryFilters } from "@/lib/campaigns"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { DEFAULT_EXPLORE_TRUST_FILTERS, type ExploreTrustFilters } from "./explore-filters"
import { buildExploreFilterGaPayload, ExploreFilterSheet } from "./ExploreFilterSheet"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CATEGORIES: readonly Category[] = [
  {
    id: "cat-1",
    slug: "giao-duc",
    name: "Giáo dục",
    description: null,
    icon: null,
    color: null,
    applies_to: "both",
    sort_order: 1,
  },
  {
    id: "cat-2",
    slug: "y-te",
    name: "Y tế",
    description: null,
    icon: null,
    color: null,
    applies_to: "give",
    sort_order: 2,
  },
]

let host: HTMLDivElement
let root: Root
let restorePolyfills: () => void

const preventNav = (event: Event) => {
  const target = event.target as Element | null
  if (target?.closest("a") || target?.closest("form")) {
    event.preventDefault()
  }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  window.location.href = "https://give.vn/chien-dich"
  document.addEventListener("click", preventNav)
  document.addEventListener("submit", preventNav)
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  document.removeEventListener("click", preventNav)
  document.removeEventListener("submit", preventNav)
  act(() => root.unmount())
  host.remove()
  restorePolyfills()
  window.location.href = "https://give.vn/"
  Reflect.deleteProperty(window, "gtag")
  Reflect.deleteProperty(window, "dataLayer")
  vi.restoreAllMocks()
})

function renderSheet(
  filterOverrides: Partial<DiscoveryFilters> = {},
  defaultOpen = true,
  trustFilters: ExploreTrustFilters = DEFAULT_EXPLORE_TRUST_FILTERS
) {
  const filters: DiscoveryFilters = {
    ...DEFAULT_DISCOVERY,
    ...filterOverrides,
  }
  act(() => {
    root.render(
      createElement(ExploreFilterSheet, {
        filters,
        trustFilters,
        categories: CATEGORIES,
        activeCategoryName: CATEGORIES.find((c) => c.slug === filters.category)?.name ?? null,
        statusLabel: "Đang gây quỹ",
        sortLabel: "Nổi bật",
        countText: "6 dự án",
        defaultOpen,
      })
    )
  })
}

describe("ExploreFilterSheet GA4 public events (DOS/Give#769)", () => {
  it("maps internal discovery filter values to strictly allowlisted zero-PII GA4 enums and booleans", () => {
    expect(
      buildExploreFilterGaPayload({
        type: null,
        category: null,
        q: null,
        status: "live",
        sort: "featured",
      })
    ).toEqual({
      campaign_type: "all",
      status: "live",
      sort: "featured",
      has_search_query: false,
      has_category: false,
    })

    expect(
      buildExploreFilterGaPayload({
        type: "give",
        category: "y-te",
        q: "  Nguyễn Văn A 0912345678  ",
        status: "ended",
        sort: "recently_audited",
      })
    ).toEqual({
      campaign_type: "charity",
      status: "ended",
      sort: "recent_statement",
      has_search_query: true,
      has_category: true,
    })

    expect(
      buildExploreFilterGaPayload({
        type: "back",
        category: "",
        q: "   ",
        status: "prelaunch",
        sort: "ending",
      })
    ).toEqual({
      campaign_type: "creative",
      sort: "ending_soon",
      has_search_query: false,
      has_category: false,
    })

    expect(
      buildExploreFilterGaPayload({
        type: "give",
        category: "giao-duc",
        q: null,
        status: "all",
        sort: "almost_funded",
      })
    ).toEqual({
      campaign_type: "charity",
      status: "all",
      sort: "near_goal",
      has_search_query: false,
      has_category: true,
    })
  })

  it("emits explore_filter_apply with has_search_query boolean and ZERO raw search text when submitting search form", () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy

    renderSheet({ type: "give", status: "live", sort: "newest" })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const form = dialog.querySelector<HTMLFormElement>('form[role="search"]')!
    const input = form.querySelector<HTMLInputElement>("input#q")!

    input.value = "  Nguyễn Văn Bí Mật 0912345678 CCCD 079123456789 donor@give.vn  "
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })

    expect(gtagSpy).toHaveBeenCalledTimes(1)
    expect(gtagSpy).toHaveBeenCalledWith("event", "explore_filter_apply", {
      campaign_type: "charity",
      status: "live",
      sort: "newest",
      has_search_query: true,
      has_category: false,
    })

    const serialized = JSON.stringify(gtagSpy.mock.calls)
    expect(serialized).not.toContain("Nguyễn")
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("079123456789")
    expect(serialized).not.toContain("donor@give.vn")
  })

  it("emits allowlisted explore_filter_apply on status, sort, and category clicks", () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy

    // 1. Category click -> has_category: true, zero category name/slug
    renderSheet({ type: "back" })
    let dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const categoryLink = Array.from(dialog.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Giáo dục")!
    act(() => {
      categoryLink.click()
    })
    expect(gtagSpy).toHaveBeenLastCalledWith("event", "explore_filter_apply", {
      campaign_type: "creative",
      status: "live",
      sort: "featured",
      has_search_query: false,
      has_category: true,
    })
    expect(JSON.stringify(gtagSpy.mock.calls)).not.toContain("giao-duc")
    expect(JSON.stringify(gtagSpy.mock.calls)).not.toContain("Giáo dục")

    // 2. Sort click ("Mới cập nhật sao kê" -> "recent_statement")
    act(() => {
      host.querySelector<HTMLButtonElement>("[data-explore-filter-trigger]")!.click()
    })
    dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const sortLink = Array.from(dialog.querySelectorAll("a")).find(
      (a) => a.textContent?.trim() === "Mới cập nhật sao kê"
    )!
    act(() => {
      sortLink.click()
    })
    expect(gtagSpy).toHaveBeenLastCalledWith("event", "explore_filter_apply", {
      campaign_type: "creative",
      status: "live",
      sort: "recent_statement",
      has_search_query: false,
      has_category: false,
    })

    // 3. Status click ("Đã kết thúc" -> "ended")
    act(() => {
      host.querySelector<HTMLButtonElement>("[data-explore-filter-trigger]")!.click()
    })
    dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const statusLink = Array.from(dialog.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Đã kết thúc")!
    act(() => {
      statusLink.click()
    })
    expect(gtagSpy).toHaveBeenLastCalledWith("event", "explore_filter_apply", {
      campaign_type: "creative",
      status: "ended",
      sort: "featured",
      has_search_query: false,
      has_category: false,
    })
  })

  it("skips explore_filter_apply on plain close and emits default payload on reset click", () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy

    renderSheet({ type: "give", category: "y-te", q: "trường học", status: "ended", sort: "near_goal" })
    let dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const closeOnlyBtn = Array.from(dialog.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Xem 6 dự án")
    )!
    act(() => {
      closeOnlyBtn.click()
    })
    expect(gtagSpy).not.toHaveBeenCalled()

    act(() => {
      host.querySelector<HTMLButtonElement>("[data-explore-filter-trigger]")!.click()
    })
    dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const resetLink = Array.from(dialog.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Đặt lại bộ lọc")!
    act(() => {
      resetLink.click()
    })
    expect(gtagSpy).toHaveBeenCalledTimes(1)
    expect(gtagSpy).toHaveBeenCalledWith("event", "explore_filter_apply", {
      campaign_type: "charity",
      status: "live",
      sort: "featured",
      has_search_query: false,
      has_category: false,
    })
  })

  it("suppresses explore_filter_apply on restricted routes and never throws when window.gtag throws", () => {
    const gtagSpy = vi.fn()
    window.gtag = gtagSpy
    window.location.href = "https://give.vn/admin/campaigns"

    renderSheet()
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const statusLink = Array.from(dialog.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Đã kết thúc")!
    act(() => {
      statusLink.click()
    })
    expect(gtagSpy).not.toHaveBeenCalled()

    window.location.href = "https://give.vn/chien-dich"
    window.gtag = () => {
      throw new Error("Blocked")
    }
    act(() => {
      host.querySelector<HTMLButtonElement>("[data-explore-filter-trigger]")!.click()
    })
    const reopened = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const endedLink = Array.from(reopened.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Đã kết thúc")!
    expect(() => {
      act(() => {
        endedLink.click()
      })
    }).not.toThrow()
  })

  it("syncs trust quick-filters (match=1, realtime=1) into active count, hidden search inputs, toggle links, and reset (DOS/Give#1174)", () => {
    renderSheet({ type: "give", category: "y-te" }, true, { match: true, realtime: true })

    const trigger = host.querySelector<HTMLButtonElement>("[data-explore-filter-trigger]")!
    expect(trigger.textContent.replace(/\s+/g, " ").trim()).toBe("Bộ lọc(3)")

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const hiddenInputs = Array.from(dialog.querySelectorAll('form[role="search"] input[type="hidden"]')).map(
      (input) => [input.getAttribute("name"), input.getAttribute("value")]
    )
    expect(hiddenInputs).toEqual([
      ["type", "give"],
      ["category", "y-te"],
      ["match", "1"],
      ["realtime", "1"],
    ])

    const matchLink = Array.from(dialog.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Đang đối ứng 1:1")
    const realtimeLink = Array.from(dialog.querySelectorAll("a")).find(
      (a) => a.textContent?.trim() === "Đối soát tự động <60 giây"
    )
    expect(matchLink?.getAttribute("aria-current")).toBe("page")
    expect(matchLink?.getAttribute("href")).toBe("/chien-dich?type=give&category=y-te&realtime=1")
    expect(realtimeLink?.getAttribute("aria-current")).toBe("page")
    expect(realtimeLink?.getAttribute("href")).toBe("/chien-dich?type=give&category=y-te&match=1")

    const resetLink = Array.from(dialog.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Đặt lại bộ lọc")
    expect(resetLink?.getAttribute("href")).toBe("/chien-dich?type=give")
  })
})
