// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { MyCampaignsFilters, MyCampaignsPortfolioSummary } from "@/lib/my-campaigns-workbench"

import { CampaignFilterBar } from "./CampaignFilterBar"

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to|decoration|accent|caret|shadow|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

const DEFAULT_FILTERS: MyCampaignsFilters = {
  status: "all",
  type: "all",
  role: "all",
  q: "",
  sort: "newest",
}

const SAMPLE_SUMMARY: MyCampaignsPortfolioSummary = {
  totalCount: 6,
  ownedCount: 4,
  editorCount: 2,
  giveCount: 4,
  backCount: 2,
  liveCount: 3,
  draftCount: 1,
  pendingCount: 1,
  changesRequestedCount: 0,
  draftAndPendingCount: 2,
  endedCount: 1,
  publicCount: 4,
  raisedAvailableCount: 4,
  totalRaisedVnd: 50_000_000,
  hasRaisedTotals: true,
  campaignsNeedingActionCount: 2,
  totalActionCount: 3,
  hasWarningActions: true,
  summaryParts: [],
}

function renderBar(overrides: Partial<MyCampaignsFilters> = {}) {
  const html = renderToStaticMarkup(
    createElement(CampaignFilterBar, {
      filters: { ...DEFAULT_FILTERS, ...overrides },
      summary: SAMPLE_SUMMARY,
    })
  )
  return new DOMParser().parseFromString(html, "text/html")
}

describe("CampaignFilterBar (/quan-ly/chien-dich, Give v126C, DOS/Give#1668)", () => {
  it("keeps primary status filter and search form visible while collapsing secondary filters into a closed <details>", () => {
    const doc = renderBar()

    // Primary status FilterNav stays visible outside <details>.
    const statusNav = doc.querySelector('nav[aria-label="Lọc theo trạng thái chiến dịch"]')
    expect(statusNav).not.toBeNull()
    expect(statusNav?.closest("details")).toBeNull()

    // Search form stays visible outside <details> with zero-JS GET semantics.
    const form = doc.querySelector('form[method="GET"][action="/quan-ly/chien-dich"][role="search"]')
    expect(form).not.toBeNull()
    expect(form?.closest("details")).toBeNull()
    expect(form?.querySelector('input#campaigns-search-q[name="q"]')?.getAttribute("type")).toBe("search")
    expect(form?.querySelector('button[type="submit"]')?.className).toContain("min-h-11")
    expect(form?.querySelector('a[href="/quan-ly/chien-dich"]')).toBeNull()

    // Secondary filters live inside a closed native <details> with no active badge.
    const details = doc.querySelector("details[data-campaigns-filters-disclosure]")
    expect(details).not.toBeNull()
    expect(details?.hasAttribute("open")).toBe(false)
    expect(details?.querySelector("[data-active-filter-count]")).toBeNull()
    const summary = details?.querySelector("summary")
    expect(summary?.className).toContain("min-h-11")
    expect(summary?.textContent).toContain("Lọc nâng cao & sắp xếp")
    expect(summary?.textContent).toContain("Loại chiến dịch, vai trò, sắp xếp")
    expect(details?.querySelector('nav[aria-label="Lọc theo loại chiến dịch"]')).not.toBeNull()
    expect(details?.querySelector('nav[aria-label="Lọc theo vai trò"]')).not.toBeNull()
    expect(details?.querySelector('nav[aria-label="Sắp xếp chiến dịch"]')).not.toBeNull()
  })

  it("keeps secondary <details> closed when only primary status or search query is active and shows reset link", () => {
    const statusDoc = renderBar({ status: "live" })
    const statusDetails = statusDoc.querySelector("details[data-campaigns-filters-disclosure]")!
    expect(statusDetails.hasAttribute("open")).toBe(false)
    expect(statusDetails.querySelector("[data-active-filter-count]")).toBeNull()
    const statusForm = statusDoc.querySelector('form[method="GET"][action="/quan-ly/chien-dich"]')!
    expect(statusForm.querySelector('input[type="hidden"][name="status"]')?.getAttribute("value")).toBe("live")
    expect(statusForm.querySelector('a[href="/quan-ly/chien-dich"]')?.textContent).toBe("Xóa bộ lọc")

    const queryDoc = renderBar({ q: "bep am" })
    const queryDetails = queryDoc.querySelector("details[data-campaigns-filters-disclosure]")!
    expect(queryDetails.hasAttribute("open")).toBe(false)
    expect(queryDetails.querySelector("[data-active-filter-count]")).toBeNull()
    const queryForm = queryDoc.querySelector('form[method="GET"][action="/quan-ly/chien-dich"]')!
    expect(queryForm.querySelector('input#campaigns-search-q[name="q"]')?.getAttribute("value")).toBe("bep am")
    expect(queryForm.querySelector("a[data-campaigns-search-clear]")?.getAttribute("href")).toBe("/quan-ly/chien-dich")
    expect(queryForm.querySelector('a[href="/quan-ly/chien-dich"].btn-ghost')?.textContent).toBe("Xóa bộ lọc")
  })

  it("auto-opens secondary <details> with active count badge and preserves all zero-JS hidden GET inputs", () => {
    const oneDoc = renderBar({ type: "give" })
    const oneDetails = oneDoc.querySelector("details[data-campaigns-filters-disclosure]")!
    expect(oneDetails.hasAttribute("open")).toBe(true)
    const oneBadge = oneDetails.querySelector("[data-active-filter-count]")
    expect(oneBadge?.getAttribute("data-active-filter-count")).toBe("1")
    expect(oneBadge?.textContent).toBe("Đang lọc (1)")

    const fullDoc = renderBar({ status: "live", type: "give", role: "editor", sort: "raised_desc", q: "truong hoc" })
    const fullDetails = fullDoc.querySelector("details[data-campaigns-filters-disclosure]")!
    expect(fullDetails.hasAttribute("open")).toBe(true)
    const fullBadge = fullDetails.querySelector("[data-active-filter-count]")
    expect(fullBadge?.getAttribute("data-active-filter-count")).toBe("3")
    expect(fullBadge?.textContent).toBe("Đang lọc (3)")
    // Badge stays wrap-safe inside a min-w-0 flex-wrap container.
    expect(fullBadge?.className).toContain("whitespace-normal")
    expect(fullBadge?.parentElement?.className).toContain("min-w-0")
    expect(fullBadge?.parentElement?.className).toContain("flex-wrap")

    const form = fullDoc.querySelector('form[method="GET"][action="/quan-ly/chien-dich"]')!
    expect(form.querySelector('input[type="hidden"][name="status"]')?.getAttribute("value")).toBe("live")
    expect(form.querySelector('input[type="hidden"][name="type"]')?.getAttribute("value")).toBe("give")
    expect(form.querySelector('input[type="hidden"][name="role"]')?.getAttribute("value")).toBe("editor")
    expect(form.querySelector('input[type="hidden"][name="sort"]')?.getAttribute("value")).toBe("raised_desc")
    expect(form.querySelector('input#campaigns-search-q[name="q"]')?.getAttribute("value")).toBe("truong hoc")
    expect(form.querySelector("a[data-campaigns-search-clear]")?.getAttribute("href")).toBe(
      "/quan-ly/chien-dich?status=live&type=give&role=editor&sort=raised_desc"
    )
    const resetLink = form.querySelector('a[href="/quan-ly/chien-dich"].btn-ghost')
    expect(resetLink?.textContent).toBe("Xóa bộ lọc")
    expect(resetLink?.className).toContain("min-h-11")
  })

  it("uses semantic tokens only, zero raw Tailwind palette classes, zero lookbehinds, and zero em-dashes", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "CampaignFilterBar.tsx")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(source).not.toContain("(?<=")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("\u2014")
  })
})
