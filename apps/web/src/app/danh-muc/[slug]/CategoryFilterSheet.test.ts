// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DISCOVERY_SORTS, DISCOVERY_STATUSES, type DiscoverySort, type DiscoveryStatus } from "@/lib/campaigns"
import {
  CATEGORY_HUB_TYPES,
  categoryHubHref,
  DEFAULT_CATEGORY_HUB_FILTERS,
  type CategoryHubFilters,
} from "@/lib/category-hubs"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CategoryFilterSheet } from "./CategoryFilterSheet"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let host: HTMLDivElement
let root: Root
let restorePolyfills: () => void

const preventNav = (event: Event) => {
  const target = event.target as Element | null
  if (target?.closest("a")) {
    event.preventDefault()
  }
}

function statusCompatibleSort(status: DiscoveryStatus, currentSort: DiscoverySort): DiscoverySort {
  if (status !== "live" && (currentSort === "ending_soon" || currentSort === "almost_funded")) {
    return DEFAULT_CATEGORY_HUB_FILTERS.sort
  }
  return currentSort
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  document.addEventListener("click", preventNav)
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  document.removeEventListener("click", preventNav)
  act(() => root.unmount())
  host.remove()
  restorePolyfills()
  vi.restoreAllMocks()
})

function renderSheet(
  filterOverrides: Partial<CategoryHubFilters> = {},
  {
    slug = "giao-duc",
    appliesTo = "both" as "give" | "back" | "both",
    defaultOpen = false,
    countText = "12 chiến dịch" as string | null,
  }: {
    slug?: string
    appliesTo?: "give" | "back" | "both"
    defaultOpen?: boolean
    countText?: string | null
  } = {}
) {
  const filters: CategoryHubFilters = {
    ...DEFAULT_CATEGORY_HUB_FILTERS,
    ...filterOverrides,
    ...(appliesTo !== "both" ? { type: null } : {}),
  }
  const keep = {
    type: filters.type,
    status: filters.status,
    sort: filters.sort,
  }
  const typeOption = filters.type ? (CATEGORY_HUB_TYPES.find((t) => t.value === filters.type) ?? null) : null
  const statusOption = DISCOVERY_STATUSES.find((s) => s.value === filters.status) ?? DISCOVERY_STATUSES[0]
  const sortOption = DISCOVERY_SORTS.find((s) => s.value === filters.sort) ?? DISCOVERY_SORTS[0]

  const activeCount =
    (filters.type ? 1 : 0) +
    (filters.status !== DEFAULT_CATEGORY_HUB_FILTERS.status ? 1 : 0) +
    (filters.sort !== DEFAULT_CATEGORY_HUB_FILTERS.sort ? 1 : 0)

  const description = [countText, typeOption?.label ?? null, statusOption.label, sortOption.label]
    .filter(Boolean)
    .join(" · ")

  act(() => {
    root.render(
      createElement(CategoryFilterSheet, {
        typeOptions:
          appliesTo === "both"
            ? CATEGORY_HUB_TYPES.map((tab) => ({
                href: categoryHubHref(slug, { ...keep, type: tab.value }),
                label: tab.label,
                current: filters.type === tab.value,
              }))
            : null,
        statusOptions: DISCOVERY_STATUSES.map((s) => ({
          href: categoryHubHref(slug, {
            ...keep,
            status: s.value,
            sort: statusCompatibleSort(s.value, filters.sort),
          }),
          label: s.label,
          current: s.value === filters.status,
        })),
        sortOptions: DISCOVERY_SORTS.map((s) => ({
          href: categoryHubHref(slug, { ...keep, sort: s.value }),
          label: s.label,
          current: s.value === filters.sort,
        })),
        activeCount,
        resetHref: categoryHubHref(slug),
        description,
        countText,
        defaultOpen,
      })
    )
  })
}

describe("CategoryFilterSheet (/danh-muc/[slug] mobile bottom sheet, DOS/Give#1075)", () => {
  it("renders a 44px idle trigger button and opens a Bottom Sheet with 44px links for type, status, and sort", () => {
    renderSheet()

    const trigger = host.querySelector<HTMLButtonElement>("[data-category-filter-trigger]")!
    expect(trigger).not.toBeNull()
    expect(trigger.className).toContain("min-h-11")
    expect(trigger.className).toContain("border-border")
    expect(trigger.textContent?.trim()).toBe("Bộ lọc")
    expect(host.querySelector("[data-category-filter-count]")).toBeNull()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    act(() => {
      trigger.click()
    })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.className).toContain("max-md:rounded-t-md")
    expect(dialog.className).toContain("max-md:max-h-[88dvh]")
    expect(dialog.textContent).toContain("Bộ lọc & sắp xếp")
    expect(dialog.textContent).toContain("12 chiến dịch · Đang gây quỹ · Nổi bật")
    expect(dialog.querySelector("#category-sheet-type-heading")?.textContent?.trim()).toBe("Loại chiến dịch")
    expect(dialog.querySelector("#category-sheet-status-heading")?.textContent?.trim()).toBe("Trạng thái")
    expect(dialog.querySelector("#category-sheet-sort-heading")?.textContent?.trim()).toBe("Sắp xếp")

    // 3 type + 4 status + 7 sort = 14 links, all >= 44px touch targets
    const links = Array.from(dialog.querySelectorAll<HTMLAnchorElement>("a[href]"))
    expect(links).toHaveLength(14)
    for (const link of links) {
      expect(link.className).toContain("min-h-11")
    }
    expect(dialog.textContent).not.toContain("Xoá tất cả")
  })

  it("omits 'Loại chiến dịch' section when category applies_to is not 'both'", () => {
    renderSheet({}, { slug: "y-te", appliesTo: "give", defaultOpen: true })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.querySelector("#category-sheet-type-heading")).toBeNull()
    expect(dialog.querySelector("#category-sheet-status-heading")).not.toBeNull()
    expect(dialog.querySelector("#category-sheet-sort-heading")).not.toBeNull()

    // 4 status + 7 sort = 11 links
    expect(dialog.querySelectorAll("a[href]")).toHaveLength(11)
  })

  it("shows active count badge, preserves filters in option hrefs, exposes 1-tap 'Xoá tất cả' reset, and closes on selection", () => {
    renderSheet(
      {
        type: "give",
        status: "ended",
        sort: "recently_audited",
        page: 3,
      },
      {
        slug: "giao-duc",
        appliesTo: "both",
        defaultOpen: true,
        countText: "4 chiến dịch",
      }
    )

    const trigger = host.querySelector<HTMLButtonElement>("[data-category-filter-trigger]")!
    expect(trigger.className).toContain("border-primary")
    expect(trigger.className).toContain("bg-primary-soft")
    expect(trigger.textContent?.trim()).toBe("Bộ lọc(3)")
    expect(host.querySelector("[data-category-filter-count]")?.textContent?.trim()).toBe("(3)")

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.textContent).toContain("4 chiến dịch · Từ thiện · Đã kết thúc · Mới cập nhật sao kê")

    const links = Array.from(dialog.querySelectorAll<HTMLAnchorElement>("a[href]"))
    const byText = (text: string) => links.find((a) => a.textContent?.trim() === text)

    const typeGiveLink = byText("Từ thiện")!
    expect(typeGiveLink.getAttribute("aria-current")).toBe("page")
    expect(typeGiveLink.getAttribute("href")).toBe("/danh-muc/giao-duc?type=give&status=ended&sort=recently_audited")

    const endedLink = byText("Đã kết thúc")!
    expect(endedLink.getAttribute("aria-current")).toBe("page")
    expect(endedLink.getAttribute("href")).toBe("/danh-muc/giao-duc?type=give&status=ended&sort=recently_audited")

    const newestLink = byText("Mới nhất")!
    expect(newestLink.getAttribute("href")).toBe("/danh-muc/giao-duc?type=give&status=ended&sort=newest")

    // 1-tap reset link clears all filters back to /danh-muc/giao-duc
    const resetLink = byText("Xoá tất cả")!
    expect(resetLink.getAttribute("href")).toBe("/danh-muc/giao-duc")
    expect(resetLink.className).toContain("btn-secondary")

    // Clicking an option link closes the sheet
    act(() => {
      newestLink.click()
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it("closes cleanly via footer button and falls back to 'Đóng bộ lọc' when countText is null", () => {
    renderSheet({ status: "all" }, { defaultOpen: true, countText: null })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const closeBtn = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent?.includes("Đóng bộ lọc"))!
    expect(closeBtn).not.toBeUndefined()

    act(() => {
      closeBtn.click()
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })
})
