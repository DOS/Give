// @vitest-environment happy-dom
/**
 * Accessibility and responsive table checks for `/minh-bach` OpenLedgerSection
 * (DOS/Give#675).
 */
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { OpenTransparencyLedger } from "@/lib/open-transparency-ledger"

import { OpenLedgerSection } from "./OpenLedgerSection"

const SAMPLE_LEDGER: OpenTransparencyLedger = {
  schemaVersion: "1.0",
  generatedAt: "2026-12-10T09:00:00.000Z",
  limit: 5000,
  isTruncated: false,
  summary: {
    publicCampaignCount: 2,
    liveCampaignCount: 1,
    giveCampaignCount: 1,
    backCampaignCount: 1,
    totalVerifiedInflowVnd: 15000000,
    totalDisbursedVnd: 10000000,
    totalExplainedOutVnd: 10000000,
    totalUnexplainedOutVnd: 0,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    totalRefundedVnd: 0,
    totalRefundOwedVnd: 0,
    totalSupportersCount: 12,
    totalBackersCount: 8,
    totalContributorsCount: 20,
    publishedImpactReportCount: 1,
    excludedNonVndCampaignCount: 0,
  },
  byType: [
    {
      key: "give",
      label: "Từ thiện (Give)",
      campaignCount: 1,
      liveCampaignCount: 1,
      verifiedInflowVnd: 10000000,
      disbursedVnd: 6000000,
      explainedOutVnd: 6000000,
      unexplainedOutVnd: 0,
      unexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      refundedVnd: 0,
      contributorsCount: 12,
      publishedImpactReportCount: 1,
      excludedNonVndCampaignCount: 0,
    },
  ],
  byCategory: [
    {
      key: "giao-duc",
      label: "Giáo dục",
      campaignCount: 2,
      liveCampaignCount: 1,
      verifiedInflowVnd: 15000000,
      disbursedVnd: 10000000,
      explainedOutVnd: 10000000,
      unexplainedOutVnd: 0,
      unexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
      refundedVnd: 0,
      contributorsCount: 20,
      publishedImpactReportCount: 1,
      excludedNonVndCampaignCount: 0,
    },
  ],
  campaigns: [],
}

describe("OpenLedgerSection responsive category table (DOS/Give#675)", () => {
  it("renders category breakdown inside an accessible Table region with tabular-nums numeric columns", () => {
    const html = renderToStaticMarkup(createElement(OpenLedgerSection, { ledger: SAMPLE_LEDGER }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const wrapper = doc.querySelector<HTMLElement>("[data-open-ledger-categories]")
    expect(wrapper).not.toBeNull()

    const container = wrapper!.querySelector<HTMLElement>('[data-slot="table-container"]')!
    expect(container).not.toBeNull()
    expect(container.getAttribute("role")).toBe("region")
    expect(container.getAttribute("tabindex")).toBe("0")
    expect(container.getAttribute("aria-label")).toBe("Bảng phân bổ sổ cái công khai theo danh mục")
    expect(container.className).toContain("overflow-x-auto")
    expect(container.className).toContain("print:overflow-visible")
    expect(container.querySelector('[data-slot="table-scroll-hint"]')).not.toBeNull()

    const headerCells = [...container.querySelectorAll('thead th[data-slot="table-head"]')]
    expect(headerCells).toHaveLength(6)
    for (const head of headerCells.slice(1)) {
      expect(head.className).toContain("text-right")
      expect(head.className).toContain("tabular-nums")
    }

    const row = container.querySelector<HTMLTableRowElement>('tbody tr[data-category-row="giao-duc"]')!
    expect(row).not.toBeNull()
    expect(row.querySelector('th[scope="row"]')?.textContent).toContain("Giáo dục")

    const numericCells = [...row.querySelectorAll('td[data-slot="table-cell"]')]
    expect(numericCells).toHaveLength(5)
    for (const cell of numericCells) {
      expect(cell.className).toContain("text-right")
      expect(cell.className).toContain("tabular-nums")
    }
  })

  it("preserves CSV/JSON open-data downloads and moves raw JSON auditor guidance into InfoTip (DOS/Give#1096)", () => {
    const html = renderToStaticMarkup(createElement(OpenLedgerSection, { ledger: SAMPLE_LEDGER }))
    const doc = new DOMParser().parseFromString(html, "text/html")

    const csvLink = doc.querySelector<HTMLAnchorElement>('a[data-open-ledger-download="csv"]')
    const jsonLink = doc.querySelector<HTMLAnchorElement>('a[data-open-ledger-download="json"]')
    expect(csvLink?.getAttribute("href")).toBe("/minh-bach/export")
    expect(csvLink?.hasAttribute("download")).toBe(true)
    expect(jsonLink?.getAttribute("href")).toBe("/minh-bach/ledger.json")
    expect(jsonLink?.getAttribute("rel")).toBe("noopener noreferrer")

    const introParagraph = doc.querySelector("section#du-lieu-mo p")?.textContent ?? ""
    expect(introParagraph).not.toContain("JSON")

    const jsonInfoPopover = doc.querySelector("#open-ledger-json-info")
    expect(jsonInfoPopover?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(jsonInfoPopover?.textContent).toContain("Dữ liệu JSON")
    expect(jsonInfoPopover?.textContent).toContain("kiểm toán viên")

    const trigger = doc.querySelector('[data-slot="infotip-trigger"]')
    expect((trigger?.getAttribute("aria-label") ?? "").length).toBeGreaterThan(10)
    expect(doc.body.textContent ?? "").not.toMatch(/\bNAPAS\b|DOSafe/i)

    // Unavailable state fails cleanly without fabricating 0 ₫ while keeping download links
    const unavailableHtml = renderToStaticMarkup(createElement(OpenLedgerSection, { ledger: null }))
    const unavailableDoc = new DOMParser().parseFromString(unavailableHtml, "text/html")
    expect(unavailableDoc.querySelector('[data-open-ledger="unavailable"]')).not.toBeNull()
    expect(unavailableDoc.querySelector("[data-open-ledger-unavailable]")).not.toBeNull()
    expect(unavailableDoc.querySelector('a[data-open-ledger-download="csv"]')?.getAttribute("href")).toBe(
      "/minh-bach/export"
    )
    expect(unavailableDoc.querySelector('a[data-open-ledger-download="json"]')?.getAttribute("href")).toBe(
      "/minh-bach/ledger.json"
    )
  })
})
