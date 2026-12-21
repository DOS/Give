// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  DEFAULT_ORGANIZER_DIRECTORY,
  ORGANIZER_DIRECTORY_ACTIVITIES,
  ORGANIZER_DIRECTORY_SORTS,
  organizerDirectoryHref,
  type OrganizerDirectoryFilters,
} from "@/lib/organizer-directory"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { OrganizerFilterSheet } from "./OrganizerFilterSheet"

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
  filterOverrides: Partial<OrganizerDirectoryFilters> = {},
  {
    defaultOpen = false,
    countText = "12 người tổ chức",
    activityLabel = "Tất cả",
    sortLabel = "Minh bạch cao nhất",
  }: {
    defaultOpen?: boolean
    countText?: string | null
    activityLabel?: string
    sortLabel?: string
  } = {}
) {
  const filters: OrganizerDirectoryFilters = {
    ...DEFAULT_ORGANIZER_DIRECTORY,
    ...filterOverrides,
  }
  const keep = {
    kind: filters.kind,
    activity: filters.activity,
    verified: filters.verified,
    q: filters.q,
    sort: filters.sort,
  }
  const activeCount =
    (filters.verified ? 1 : 0) +
    (filters.activity !== DEFAULT_ORGANIZER_DIRECTORY.activity ? 1 : 0) +
    (filters.sort !== DEFAULT_ORGANIZER_DIRECTORY.sort ? 1 : 0)
  const description = [countText, filters.verified ? "Đã xác minh" : null, activityLabel, sortLabel]
    .filter(Boolean)
    .join(" · ")

  act(() => {
    root.render(
      createElement(OrganizerFilterSheet, {
        verifiedOptions: [
          { href: organizerDirectoryHref({ ...keep, verified: false }), label: "Tất cả", current: !filters.verified },
          {
            href: organizerDirectoryHref({ ...keep, verified: true }),
            label: "Đã xác minh",
            current: filters.verified,
          },
        ],
        activityOptions: ORGANIZER_DIRECTORY_ACTIVITIES.map((item) => ({
          href: organizerDirectoryHref({ ...keep, activity: item.value }),
          label: item.label,
          current: item.value === filters.activity,
        })),
        sortOptions: ORGANIZER_DIRECTORY_SORTS.map((item) => ({
          href: organizerDirectoryHref({ ...keep, sort: item.value }),
          label: item.label,
          current: item.value === filters.sort,
        })),
        activeCount,
        resetHref: organizerDirectoryHref({ kind: filters.kind, q: filters.q }),
        description,
        countText,
        defaultOpen,
      })
    )
  })
}

describe("OrganizerFilterSheet (/to-chuc mobile bottom sheet, DOS/Give#1065)", () => {
  it("renders a 44px trigger button with idle styling when default filters are active and opens on click", () => {
    renderSheet()

    const trigger = host.querySelector<HTMLButtonElement>("[data-organizer-filter-trigger]")!
    expect(trigger).not.toBeNull()
    expect(trigger.className).toContain("min-h-11")
    expect(trigger.className).toContain("border-border")
    expect(trigger.textContent?.trim()).toBe("Bộ lọc")
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    act(() => {
      trigger.click()
    })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.className).toContain("max-md:rounded-t-md")
    expect(dialog.className).toContain("max-md:max-h-[88dvh]")
    expect(dialog.textContent).toContain("Bộ lọc & sắp xếp")
    expect(dialog.textContent).toContain("12 người tổ chức · Tất cả · Minh bạch cao nhất")

    const links = Array.from(dialog.querySelectorAll<HTMLAnchorElement>("a[href]"))
    expect(links.length).toBeGreaterThanOrEqual(8)
    for (const link of links) {
      expect(link.className).toContain("min-h-11")
    }
    expect(dialog.textContent).not.toContain("Đặt lại bộ lọc")
  })

  it("counts active sheet filters (verified, activity, sort) and preserves them in option hrefs", () => {
    renderSheet(
      {
        kind: "organization",
        verified: true,
        activity: "live",
        q: "ban may",
        sort: "raised",
        page: 3,
      },
      {
        defaultOpen: true,
        activityLabel: "Đang gây quỹ",
        sortLabel: "Tiền đã nhận nhiều nhất",
        countText: "4 người tổ chức",
      }
    )

    const trigger = host.querySelector<HTMLButtonElement>("[data-organizer-filter-trigger]")!
    expect(trigger.className).toContain("border-primary")
    expect(trigger.className).toContain("bg-primary-soft")
    expect(trigger.textContent?.trim()).toBe("Bộ lọc(3)")

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.textContent).toContain("4 người tổ chức · Đã xác minh · Đang gây quỹ · Tiền đã nhận nhiều nhất")

    const links = Array.from(dialog.querySelectorAll<HTMLAnchorElement>("a[href]"))
    const byText = (text: string) => links.find((a) => a.textContent?.trim() === text)

    // Verified section preserves kind, activity, q, sort and resets page to 1
    const verifiedLink = byText("Đã xác minh")!
    expect(verifiedLink.getAttribute("aria-current")).toBe("page")
    expect(verifiedLink.getAttribute("href")).toBe(
      "/to-chuc?kind=organization&activity=live&verified=1&q=ban+may&sort=raised"
    )

    // Activity section preserves verified=1
    const liveLink = byText("Đang gây quỹ")!
    expect(liveLink.getAttribute("aria-current")).toBe("page")
    expect(liveLink.getAttribute("href")).toBe(
      "/to-chuc?kind=organization&activity=live&verified=1&q=ban+may&sort=raised"
    )

    // Sort section preserves verified=1
    const liveSortLink = byText("Đang gây quỹ nhiều nhất")!
    expect(liveSortLink.getAttribute("href")).toBe(
      "/to-chuc?kind=organization&activity=live&verified=1&q=ban+may&sort=live"
    )

    // Reset button keeps kind and search query while clearing sheet filters (verified, activity, sort)
    const resetLink = byText("Đặt lại bộ lọc")!
    expect(resetLink.getAttribute("href")).toBe("/to-chuc?kind=organization&q=ban+may")

    // Clicking an option link closes the sheet
    act(() => {
      liveSortLink.click()
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it("closes cleanly via footer button and falls back to 'Đóng bộ lọc' when countText is null", () => {
    renderSheet({ verified: true }, { defaultOpen: true, countText: null })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const closeBtn = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent?.includes("Đóng bộ lọc"))!
    expect(closeBtn).not.toBeUndefined()

    act(() => {
      closeBtn.click()
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })
})
