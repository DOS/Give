// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DemoRecentDonorsCard } from "@/components/demo/DemoRecentDonorsCard"
import {
  DEMO_BANK_ACCOUNT,
  DEMO_CAMPAIGN,
  DEMO_SAMPLE_BADGE,
  getDemoCampaignBySlug,
  getDemoTopDonors,
  type DemoCampaignDataset,
} from "@/lib/demo-campaign"
import {
  buildPublicTingeeRealtimeSummary,
  SAFE_MODE_TINGEE_SUMMARY,
  type PublicTingeeRealtimeSummary,
} from "@/lib/tingee-public-copy"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { DemoMobileActionBar, DemoShowcase } from "./DemoShowcase"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const TAB_INDEX = {
  story: 0,
  simulator: 1,
  statement: 2,
  dossier: 3,
} as const

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  window.location.hash = ""
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.hash = ""
  restorePolyfills()
})

function renderShowcase(dataset: DemoCampaignDataset = DEMO_CAMPAIGN, realtimeSummary?: PublicTingeeRealtimeSummary) {
  act(() => {
    root.render(
      createElement(DemoShowcase, {
        dataset,
        ...(realtimeSummary ? { realtimeSummary } : {}),
      })
    )
  })
}

function activateTab(index: number) {
  const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  act(() => {
    tabs[index].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
    tabs[index].click()
  })
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

describe("DemoShowcase interactive 4-tab experience (DOS/Give#520, #536, #761, #912, #984 & #1032)", () => {
  it("defaults to Tab 1 Câu chuyện with desktop Sticky TOC active-section highlight and 1-click jump to the simulator tab", () => {
    renderShowcase()

    expect(container.querySelector("[data-scroll-row] [data-demo-tabs-list]")).not.toBeNull()
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs).toHaveLength(4)
    expect(tabs.map((tab) => normalizeText(tab.textContent))).toEqual([
      "Câu chuyện",
      "Ủng hộ thử",
      "Thu chi",
      "Báo cáo",
    ])
    expect(tabs[TAB_INDEX.story].getAttribute("aria-selected")).toBe("true")
    expect(tabs[TAB_INDEX.story].className).toContain("focus-visible:outline-solid")

    const storyPanel = container.querySelector("[data-demo-story-panel]")!
    expect(storyPanel).not.toBeNull()
    const tocLinks = [...storyPanel.querySelectorAll<HTMLAnchorElement>("[data-demo-toc-link]")]
    expect(tocLinks).toHaveLength(DEMO_CAMPAIGN.storySections.length)
    expect(tocLinks[0].getAttribute("aria-current")).toBe("location")

    // Clicking section 3 in the Sticky TOC updates the active highlight immediately
    act(() => {
      tocLinks[2].addEventListener("click", (e) => e.preventDefault(), { once: true })
      tocLinks[2].click()
    })
    expect(tocLinks[2].getAttribute("aria-current")).toBe("location")
    expect(tocLinks[0].getAttribute("aria-current")).toBeNull()

    // Clicking the TOC simulator button jumps straight to the Đối ứng 1:1 & VietQR tab
    const simJumpBtn = storyPanel.querySelector<HTMLButtonElement>("[data-demo-story-simulator-cta]")!
    act(() => {
      simJumpBtn.click()
    })
    expect(tabs[TAB_INDEX.simulator].getAttribute("aria-selected")).toBe("true")
    expect(container.querySelector("[data-demo-tab-overview-simulator]")).not.toBeNull()
  })

  it("renders Tab 2 with interactive CSR 1:1 simulator, cap warning, zero-custody note, and non-scannable QR stamp", () => {
    renderShowcase()
    activateTab(TAB_INDEX.simulator)

    // Default preset is 200.000 ₫ -> +200.000 ₫ -> 400.000 ₫ total
    expect(normalizeText(container.querySelector("[data-demo-sim-donation]")?.textContent)).toBe("200.000 ₫")
    expect(normalizeText(container.querySelector("[data-demo-sim-match]")?.textContent)).toBe("+200.000 ₫")
    expect(normalizeText(container.querySelector("[data-demo-sim-total]")?.textContent)).toBe("400.000 ₫")

    // Click 1.000.000 ₫ preset
    const millionBtn = container.querySelector<HTMLButtonElement>('[data-demo-sim-preset="1000000"]')!
    expect(millionBtn.className).toContain("focus-visible:outline-solid")
    act(() => {
      millionBtn.click()
    })
    expect(millionBtn.getAttribute("aria-pressed")).toBe("true")
    expect(normalizeText(container.querySelector("[data-demo-sim-donation]")?.textContent)).toBe("1.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-demo-sim-match]")?.textContent)).toBe("+1.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-demo-sim-total]")?.textContent)).toBe("2.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-demo-sim-live]")?.textContent)).toContain("2.000.000 ₫")

    // Enter amount exceeding 30.000.000 ₫ remaining cap -> triggers cappedByRemaining notice
    const simInput = container.querySelector<HTMLInputElement>('input[inputmode="numeric"]')!
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    act(() => {
      valueSetter?.call(simInput, "50000000")
      simInput.dispatchEvent(new Event("input", { bubbles: true }))
      simInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    expect(normalizeText(container.querySelector("[data-demo-sim-match]")?.textContent)).toBe("+30.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-demo-sim-total]")?.textContent)).toBe("80.000.000 ₫")
    expect(container.querySelector("[data-demo-sim-capped]")).not.toBeNull()

    // Non-scannable illustrative QR prominently stamped & fake bank info displayed
    const qrBlock = container.querySelector("[data-demo-illustrative-qr]")!
    expect(qrBlock).not.toBeNull()
    expect(normalizeText(qrBlock.textContent)).toContain(DEMO_BANK_ACCOUNT.qrStampText)
    expect(qrBlock.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(normalizeText(container.textContent)).toContain(DEMO_BANK_ACCOUNT.bankName)
    expect(normalizeText(container.textContent)).toContain(DEMO_BANK_ACCOUNT.accountNumber)
    expect(normalizeText(container.textContent)).toContain(DEMO_BANK_ACCOUNT.accountHolder)
    expect(normalizeText(container.textContent)).toContain(DEMO_BANK_ACCOUNT.sampleTransferMemo)
  })

  it("renders Updates (expandable + All Updates modal), FAQ (Radix Accordion), and Comments (with organizer replies) inside native <details> disclosures on Tab 1 (DOS/Give#984 & #1032)", () => {
    const backDataset = getDemoCampaignBySlug("ky-su-dai-viet")
    renderShowcase(backDataset)

    // Secondary disclosures live cleanly under Tab 1 Câu chuyện
    const updatesDisclosure = container.querySelector<HTMLDetailsElement>('[data-campaign-disclosure="demo-updates"]')!
    expect(updatesDisclosure).not.toBeNull()
    const updatesPanel = updatesDisclosure.querySelector("[data-demo-updates-panel]")!
    expect(updatesPanel).not.toBeNull()
    expect(updatesPanel.querySelectorAll("[data-demo-update-item]")).toHaveLength(backDataset.updates.length)
    // Back project includes supporters_only badge
    expect(normalizeText(updatesPanel.textContent)).toContain("Dành riêng người đồng hành")

    // First update expanded by default; second update expands on click
    const secondUpdateId = backDataset.updates[1].id
    expect(updatesPanel.querySelector(`[data-demo-update-body="${secondUpdateId}"]`)).toBeNull()
    const secondToggle = updatesPanel.querySelector<HTMLButtonElement>(`[data-demo-update-toggle="${secondUpdateId}"]`)!
    act(() => {
      secondToggle.click()
    })
    expect(secondToggle.getAttribute("aria-expanded")).toBe("true")
    expect(updatesPanel.querySelector(`[data-demo-update-body="${secondUpdateId}"]`)).not.toBeNull()

    // GoFundMe-style "Xem tất cả cập nhật" Dialog opens in document.body portal
    const openAllBtn = updatesPanel.querySelector<HTMLButtonElement>("[data-demo-updates-open-all]")!
    act(() => {
      openAllBtn.click()
    })
    const updatesDialog = document.body.querySelector("[data-demo-updates-dialog]")!
    expect(updatesDialog).not.toBeNull()
    expect(normalizeText(updatesDialog.textContent)).toContain(`Tất cả cập nhật (${backDataset.updates.length})`)
    expect(normalizeText(updatesDialog.textContent)).toContain(backDataset.updates[0].title)
    const closeUpdatesBtn = updatesDialog.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
    act(() => {
      closeUpdatesBtn.click()
    })
    expect(document.body.querySelector("[data-demo-updates-dialog]")).toBeNull()

    // FAQs (Radix Accordion) inside <details>
    const faqDisclosure = container.querySelector<HTMLDetailsElement>('[data-campaign-disclosure="demo-faqs"]')!
    expect(faqDisclosure).not.toBeNull()
    const faqPanel = faqDisclosure.querySelector("[data-demo-faq-panel]")!
    expect(faqPanel).not.toBeNull()
    const faqItems = [...faqPanel.querySelectorAll("[data-demo-faq-item]")]
    expect(faqItems).toHaveLength(backDataset.faqs.length)
    const secondFaqTrigger = faqItems[1].querySelector<HTMLButtonElement>('[data-slot="accordion-trigger"]')!
    expect(secondFaqTrigger.getAttribute("aria-expanded")).toBe("false")
    act(() => {
      secondFaqTrigger.click()
    })
    expect(secondFaqTrigger.getAttribute("aria-expanded")).toBe("true")

    // Comments & Organizer Replies inside <details>
    const commentsDisclosure = container.querySelector<HTMLDetailsElement>(
      '[data-campaign-disclosure="demo-comments"]'
    )!
    expect(commentsDisclosure).not.toBeNull()
    const commentsPanel = commentsDisclosure.querySelector("[data-demo-comments-panel]")!
    expect(commentsPanel).not.toBeNull()
    expect(commentsPanel.querySelectorAll("[data-demo-comment-item]")).toHaveLength(backDataset.comments.length)
    expect(commentsPanel.querySelectorAll("[data-demo-comment-reply]").length).toBeGreaterThanOrEqual(2)
    expect(commentsPanel.innerHTML).not.toContain("rounded-full")
  })

  it("wires DemoRecentDonorsCard (Top Donors modal, Xem tất cả -> Statement tab, and live simulator sync) (DOS/Give#984)", () => {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(DemoRecentDonorsCard, {
            slug: DEMO_CAMPAIGN.overview.slug,
            projectShortTitle: DEMO_CAMPAIGN.overview.shortTitle,
            isBack: false,
            initialStatementRows: DEMO_CAMPAIGN.statementRows,
          }),
          createElement("div", { id: "trai-nghiem" }, createElement(DemoShowcase, { dataset: DEMO_CAMPAIGN }))
        )
      )
    })

    const donorsCard = container.querySelector("[data-demo-donors-card]")!
    expect(donorsCard).not.toBeNull()
    const topDonor = getDemoTopDonors(DEMO_CAMPAIGN, 1)[0]
    expect(normalizeText(donorsCard.querySelector("[data-demo-top-donor-highlight]")?.textContent)).toContain(
      topDonor.name
    )
    expect(donorsCard.querySelectorAll("[data-demo-recent-donors-list] > li")).toHaveLength(3)

    // Open Top Donors Radix Dialog
    const openTopBtn = donorsCard.querySelector<HTMLButtonElement>("[data-demo-donors-open-top]")!
    act(() => {
      openTopBtn.click()
    })
    const topDialog = document.body.querySelector("[data-demo-top-donors-dialog]")!
    expect(topDialog).not.toBeNull()
    expect(normalizeText(topDialog.textContent)).toContain("Top ủng hộ")
    expect(normalizeText(topDialog.textContent)).toContain(topDonor.refCode)
    const closeTopBtn = topDialog.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
    act(() => {
      closeTopBtn.click()
    })
    expect(document.body.querySelector("[data-demo-top-donors-dialog]")).toBeNull()

    // Click "Xem tất cả" -> switches DemoShowcase directly to the Statement tab
    const viewAllBtn = donorsCard.querySelector<HTMLButtonElement>("[data-demo-donors-view-all]")!
    act(() => {
      viewAllBtn.click()
    })
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs[TAB_INDEX.statement].getAttribute("aria-selected")).toBe("true")

    // Run client-side simulation -> DemoRecentDonorsCard reflects the new GV-DEMO-901 contribution live
    activateTab(TAB_INDEX.simulator)
    const runBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!
    act(() => {
      runBtn.click()
    })
    expect(normalizeText(donorsCard.querySelector("[data-demo-recent-donors-list]")?.textContent)).toContain(
      "Người ủng hộ mô phỏng #1"
    )
  })

  it("renders a 3-column banking-app Thu chi table, hides 0-count sponsor filter chip, tucks raw memo into <details>, and supports diacritic-insensitive + amount search (DOS/Give#1183)", () => {
    renderShowcase()
    activateTab(TAB_INDEX.statement)

    // No redundant labels above filters/search or visible "Đang hiển thị X / Y" counter
    const stmtTab = container.querySelector("[data-demo-tab-statement]")!
    expect(normalizeText(stmtTab.textContent)).not.toContain("Lọc theo loại giao dịch")
    expect(stmtTab.querySelector("[data-demo-stmt-count]")).toBeNull()

    // Plain-Vietnamese filter chips (sponsor_match visible because nuoc-sach-ban-may has 1 row)
    const filterButtons = [...stmtTab.querySelectorAll<HTMLButtonElement>("[data-demo-stmt-filter]")]
    expect(filterButtons.map((btn) => normalizeText(btn.textContent).replace(/\s*\(\d+\)$/, ""))).toEqual([
      "Tất cả",
      "Tiền ủng hộ",
      "Doanh nghiệp tặng thêm",
      "Đã chi",
      "Chờ xác nhận",
    ])

    // Clean 3-column banking-app headers: Ngày, Nội dung, Số tiền
    const tableHeaders = [...stmtTab.querySelectorAll("thead th")].map((th) => normalizeText(th.textContent))
    expect(tableHeaders).toEqual(["Ngày", "Nội dung", "Số tiền"])

    // Zero stacked double badges per row; raw bank memo & ref code tucked inside closed <details>
    const rows = [...container.querySelectorAll<HTMLTableRowElement>("[data-demo-stmt-row]")]
    expect(rows).toHaveLength(DEMO_CAMPAIGN.statementRows.length)
    for (const row of rows) {
      expect(row.querySelectorAll('[data-slot="badge"]').length).toBeLessThanOrEqual(1)
      const details = row.querySelector<HTMLDetailsElement>("[data-demo-stmt-details]")
      expect(details).not.toBeNull()
      expect(details?.open).toBe(false)
    }

    // Filter to sponsor_match (1 row: GV-DEMO-008)
    const sponsorFilterBtn = container.querySelector<HTMLButtonElement>('[data-demo-stmt-filter="sponsor_match"]')!
    act(() => {
      sponsorFilterBtn.click()
    })
    expect(sponsorFilterBtn.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(1)
    expect(container.querySelector('[data-demo-stmt-row="GV-DEMO-008"]')).not.toBeNull()

    // Filter to needs_review (1 row: GV-DEMO-012)
    const reviewBtn = container.querySelector<HTMLButtonElement>('[data-demo-stmt-filter="needs_review"]')!
    act(() => {
      reviewBtn.click()
    })
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(1)
    expect(container.querySelector('[data-demo-stmt-row="GV-DEMO-012"]')).not.toBeNull()

    // Reset back to all, then search diacritic-insensitively for "do khanh linh"
    const allBtn = container.querySelector<HTMLButtonElement>('[data-demo-stmt-filter="all"]')!
    act(() => {
      allBtn.click()
    })
    const searchInput = container.querySelector<HTMLInputElement>('input[type="search"]')!
    expect(searchInput.placeholder).toBe("Tìm tên, số tiền hoặc mã...")
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    act(() => {
      valueSetter?.call(searchInput, "do khanh linh")
      searchInput.dispatchEvent(new Event("input", { bubbles: true }))
      searchInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(1)
    expect(container.querySelector('[data-demo-stmt-row="GV-DEMO-007"]')).not.toBeNull()
    expect(normalizeText(container.querySelector("[data-demo-stmt-live]")?.textContent)).toContain("1 trên 12")

    // Search by amount ("120000000") matches the 120.000.000 ₫ sponsor match row
    act(() => {
      valueSetter?.call(searchInput, "120000000")
      searchInput.dispatchEvent(new Event("input", { bubbles: true }))
      searchInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(1)
    expect(container.querySelector('[data-demo-stmt-row="GV-DEMO-008"]')).not.toBeNull()
  })

  it("renders Disbursements milestone proofs with toggleable disclosures and Dossier with clean /trai-nghiem/<slug> verification URL", () => {
    renderShowcase()

    // Tab 3: Combined Statement + Disbursements & Proofs
    activateTab(TAB_INDEX.statement)
    expect(container.querySelectorAll("[data-demo-milestone]")).toHaveLength(3)
    expect(container.querySelector('[data-demo-proof-panel="ms-1"]')).not.toBeNull()
    expect(container.querySelector('[data-demo-proof-panel="ms-2"]')).toBeNull()

    const ms2Toggle = container.querySelector<HTMLButtonElement>('[data-demo-proof-toggle="ms-2"]')!
    act(() => {
      ms2Toggle.click()
    })
    expect(ms2Toggle.getAttribute("aria-expanded")).toBe("true")
    const ms2Panel = container.querySelector('[data-demo-proof-panel="ms-2"]')!
    expect(ms2Panel).not.toBeNull()
    expect(normalizeText(ms2Panel.textContent)).toContain("CT-DEMO-02")
    expect(ms2Panel.querySelector('[data-tone="warning"]')).toBeNull()

    // Tab 8: Decree 93/2021 Dossier
    activateTab(TAB_INDEX.dossier)
    const dossier = container.querySelector("[data-demo-tab-dossier]")!
    expect(dossier).not.toBeNull()
    const dossierText = normalizeText(dossier.textContent)
    expect(dossierText).not.toContain("Bản xem trước minh họa")
    expect(dossierText).toContain("Nghị định 93/2021/NĐ-CP")
    expect(dossierText).toContain("Mục 2.1")
    expect(dossierText).toContain("180.000.000 ₫")
    expect(dossierText).toContain("120.000.000 ₫")
    expect(dossierText).toContain("300.000.000 ₫")
    expect(dossierText).toContain("210.000.000 ₫")
    expect(dossierText).toContain("90.000.000 ₫")
    expect(dossierText).toContain(DEMO_BANK_ACCOUNT.accountNumber)

    // Verification QR encodes clean /trai-nghiem/<slug> URL
    const demoQrBlock = dossier.querySelector("[data-demo-dossier-verification-qr]")!
    expect(demoQrBlock).not.toBeNull()
    expect(normalizeText(demoQrBlock.textContent)).toContain("MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN")
    expect(normalizeText(demoQrBlock.querySelector("[data-demo-dossier-verification-url]")?.textContent)).toBe(
      `https://give.vn/trai-nghiem/${encodeURIComponent(DEMO_CAMPAIGN.overview.slug)}`
    )
    const demoQrSvg = demoQrBlock.querySelector('svg[role="img"]')!
    expect(demoQrSvg).not.toBeNull()
    expect(demoQrSvg.getAttribute("shape-rendering")).toBe("crispEdges")
    expect(demoQrSvg.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
    expect(demoQrSvg.querySelector('path[fill="#111318"]')).not.toBeNull()

    const originalPrint = window.print
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })
    try {
      const scopeDetails = dossier.querySelector<HTMLDetailsElement>('[data-demo-dossier-details="scope"]')!
      const legalDetails = dossier.querySelector<HTMLDetailsElement>('[data-demo-dossier-details="legal"]')!
      expect(scopeDetails.open).toBe(false)
      expect(legalDetails.open).toBe(false)

      act(() => {
        window.dispatchEvent(new Event("beforeprint"))
      })
      expect(scopeDetails.open).toBe(true)
      expect(legalDetails.open).toBe(true)

      act(() => {
        window.dispatchEvent(new Event("afterprint"))
      })
      expect(scopeDetails.open).toBe(false)
      expect(legalDetails.open).toBe(false)

      const printBtn = dossier.querySelector<HTMLButtonElement>("[data-demo-dossier-print]")!
      expect(printBtn).not.toBeNull()
      expect(normalizeText(printBtn.textContent)).toContain("In / Lưu bản xem trước PDF (A4)")
      act(() => {
        printBtn.click()
      })
      expect(printSpy).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, "print", { value: originalPrint, configurable: true, writable: true })
    }
  })

  it("renders interactive reward tiers and dynamic transparency tabs for a back creative project (DOS/Give#536 & #984)", () => {
    const backDataset = getDemoCampaignBySlug("ky-su-dai-viet")
    renderShowcase(backDataset)

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs).toHaveLength(4)
    expect(normalizeText(tabs[TAB_INDEX.simulator].textContent)).toBe("Ủng hộ thử")

    activateTab(TAB_INDEX.simulator)
    const tierButtons = [...container.querySelectorAll<HTMLButtonElement>("[data-demo-reward-tier]")]
    expect(tierButtons).toHaveLength(3)
    expect(tierButtons[0].getAttribute("aria-pressed")).toBe("true")

    act(() => {
      tierButtons[1].click()
    })
    expect(tierButtons[1].getAttribute("aria-pressed")).toBe("true")
    expect(normalizeText(container.querySelector("[data-demo-selected-tier-summary]")?.textContent)).toContain(
      "950.000 ₫"
    )

    activateTab(TAB_INDEX.statement)
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(backDataset.statementRows.length)
    // Back project has 0 sponsor_match rows -> "Doanh nghiệp tặng thêm" chip is completely hidden
    expect(container.querySelector('[data-demo-stmt-filter="sponsor_match"]')).toBeNull()

    activateTab(TAB_INDEX.dossier)
    const dossier = container.querySelector("[data-demo-tab-dossier]")!
    const dossierText = normalizeText(dossier.textContent)
    expect(dossierText).toContain("138.000.000 ₫")
    expect(dossierText).toContain("80.000.000 ₫")
    expect(dossierText).toContain("58.000.000 ₫")
    expect(dossierText).toContain(DEMO_BANK_ACCOUNT.accountNumber)
    expect(dossier.querySelector("[data-demo-dossier-csr-cert]")).toBeNull()
    expect(dossier.querySelector("[data-demo-dossier-embed-v2]")).not.toBeNull()
    expect(dossierText).not.toContain("Chứng nhận tác động đối ứng 1:1 (A4/PDF)")
    expect(dossierText).not.toContain("Embed Widget 2.0")
    expect(dossierText).not.toContain("CSR 1:1")
    expect(dossierText).toContain("Tiện ích nhúng trang web")
  })

  it("switches DemoShowcase to the simulator tab when clicking the sticky mobile bottom CTA or hero CTA (DOS/Give#761)", () => {
    const muongTeDataset = getDemoCampaignBySlug("bua-com-vung-cao")
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement("a", { href: "#trai-nghiem", "data-demo-hero-cta": "" }, "Ủng hộ thử ngay"),
          createElement(DemoShowcase, { dataset: muongTeDataset }),
          createElement(DemoMobileActionBar, { dataset: muongTeDataset })
        )
      )
    })

    const mobileBar = container.querySelector("[data-demo-mobile-cta]")!
    expect(normalizeText(mobileBar.querySelector("[data-demo-mobile-progress-pct]")?.textContent)).toBe("83%")

    activateTab(TAB_INDEX.statement)
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs[TAB_INDEX.statement].getAttribute("aria-selected")).toBe("true")

    // Clicking sticky mobile CTA opens the simulator tab
    const mobileCta = container.querySelector<HTMLAnchorElement>("[data-demo-mobile-simulate-cta]")!
    act(() => {
      mobileCta.addEventListener("click", (e) => e.preventDefault(), { once: true })
      mobileCta.click()
    })
    expect(tabs[TAB_INDEX.simulator].getAttribute("aria-selected")).toBe("true")

    // Switch to dossier and click hero CTA -> opens the simulator tab
    activateTab(TAB_INDEX.dossier)
    const heroCta = container.querySelector<HTMLAnchorElement>("[data-demo-hero-cta]")!
    act(() => {
      heroCta.addEventListener("click", (e) => e.preventDefault(), { once: true })
      heroCta.click()
    })
    expect(tabs[TAB_INDEX.simulator].getAttribute("aria-selected")).toBe("true")
  })

  it("runs 100% client-only <60s & CSR 1:1 simulation with zero network calls, live statement/progress updates, reduced-motion markup, and clean reset (DOS/Give#912)", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    try {
      const enabledSummary = buildPublicTingeeRealtimeSummary({
        configured: true,
        enabledBankBins: ["970416", "970436"],
      })
      renderShowcase(DEMO_CAMPAIGN, enabledSummary)
      activateTab(TAB_INDEX.simulator)

      expect(normalizeText(container.querySelector("[data-demo-sample-badge]")?.textContent)).toBe(DEMO_SAMPLE_BADGE)
      expect(normalizeText(container.querySelector("[data-demo-sim-realtime-note]")?.textContent)).toContain(
        "2 ngân hàng"
      )
      expect(container.querySelector("[data-demo-sim-reset]")).toBeNull()
      expect(container.querySelector("[data-demo-sim-result]")).toBeNull()

      const preset500k = container.querySelector<HTMLButtonElement>('[data-demo-sim-preset="500000"]')!
      const runBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!
      expect(normalizeText(runBtn.textContent)).toContain("Thử mô phỏng đối soát <60 giây & đối ứng 1:1")

      act(() => {
        preset500k.click()
      })
      act(() => {
        runBtn.click()
      })

      expect(fetchSpy).not.toHaveBeenCalled()
      expect(normalizeText(container.querySelector("[data-demo-sim-raised-progress]")?.textContent)).toContain(
        "300.500.000 ₫"
      )
      expect(normalizeText(container.querySelector("[data-demo-sim-raised-progress]")?.textContent)).toContain(
        "9 lượt ủng hộ"
      )
      expect(normalizeText(container.querySelector("[data-demo-sim-match-progress]")?.textContent)).toContain(
        "20.500.000 ₫"
      )
      expect(normalizeText(container.querySelector("[data-demo-sim-match-progress]")?.textContent)).toContain(
        "29.500.000 ₫"
      )

      const resultBox = container.querySelector("[data-demo-sim-result]")!
      expect(resultBox.className).toContain("motion-reduce:transition-none")
      expect(normalizeText(resultBox.textContent)).toContain("GV-DEMO-901")
      expect(container.innerHTML).not.toMatch(/000201/)

      // Jump directly to Statement tab and verify synthetic row prepended (12 -> 13 rows)
      const jumpBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-jump-statement]")!
      act(() => {
        jumpBtn.click()
      })
      const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      expect(tabs[TAB_INDEX.statement].getAttribute("aria-selected")).toBe("true")
      expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(DEMO_CAMPAIGN.statementRows.length + 1)
      expect(container.querySelector('[data-demo-stmt-row="GV-DEMO-901"]')).not.toBeNull()

      // Return to Simulator tab and reset cleanly
      activateTab(TAB_INDEX.simulator)
      const resetBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-reset]")!
      act(() => {
        resetBtn.focus()
        resetBtn.click()
      })
      expect(document.activeElement).toBe(container.querySelector("[data-demo-sim-run]"))
      expect(container.querySelector("[data-demo-sim-result]")).toBeNull()
      expect(container.querySelector("[data-demo-sim-reset]")).toBeNull()
      expect(normalizeText(container.querySelector("[data-demo-sim-raised-progress]")?.textContent)).toContain(
        "300.000.000 ₫"
      )
      expect(normalizeText(container.querySelector("[data-demo-sim-match-progress]")?.textContent)).toContain(
        "20.000.000 ₫"
      )
      expect(normalizeText(container.querySelector("[data-demo-sim-status-live]")?.textContent)).toContain(
        "Đã đặt lại toàn bộ dữ liệu mô phỏng"
      )

      activateTab(TAB_INDEX.statement)
      expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(DEMO_CAMPAIGN.statementRows.length)
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it("highlights standalone 1:1 matching A4 certificate (/doi-ung), plain-language web embed widget, Safe Mode copy, and action links in Dossier without nested cards (DOS/Give#912, #923 & #1118)", () => {
    renderShowcase(DEMO_CAMPAIGN, SAFE_MODE_TINGEE_SUMMARY)
    activateTab(TAB_INDEX.simulator)

    const realtimeNoteText = normalizeText(container.querySelector("[data-demo-sim-realtime-note]")?.textContent)
    expect(realtimeNoteText).toBe(
      "Chiến dịch thật hiện đối soát sao kê CSV/Excel từ các ngân hàng Việt Nam và tách bạch cam kết đối ứng 1:1."
    )
    expect(realtimeNoteText).not.toContain("47 ngân hàng NAPAS")
    expect(realtimeNoteText).not.toContain("<60 giây")
    expect(normalizeText(container.textContent)).not.toContain("0% giữ hộ tiền")
    expect(normalizeText(container.textContent)).not.toContain("CSR 1:1")

    const runBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!
    expect(normalizeText(runBtn.textContent)).toBe("Thử mô phỏng đối soát sao kê & đối ứng 1:1")
    expect(normalizeText(runBtn.textContent)).not.toContain("<60 giây")
    act(() => {
      runBtn.click()
    })
    const safeResultText = normalizeText(container.querySelector("[data-demo-sim-result]")?.textContent)
    expect(safeResultText).toContain("Đã đối soát sao kê (mô phỏng)")
    expect(safeResultText).not.toContain("Khớp tự động sau")
    expect(safeResultText).not.toContain("giây")
    expect(normalizeText(container.querySelector("[data-demo-sim-status-live]")?.textContent)).not.toContain("giây")

    activateTab(TAB_INDEX.dossier)
    const dossier = container.querySelector("[data-demo-tab-dossier]")!
    expect(dossier.querySelector(".card .card")).toBeNull()
    const dossierText = normalizeText(dossier.textContent)
    expect(dossierText).not.toContain("0% giữ hộ tiền")
    expect(dossierText).not.toContain("Embed Widget 2.0")
    expect(dossierText).not.toContain("CSR 1:1")
    expect(normalizeText(dossier.querySelector("[data-demo-dossier-csr-cert]")?.textContent)).toContain("/doi-ung")
    expect(normalizeText(dossier.querySelector("[data-demo-dossier-csr-cert]")?.textContent)).toContain("A4/PDF")
    expect(normalizeText(dossier.querySelector("[data-demo-dossier-csr-cert]")?.textContent)).toContain("đối ứng 1:1")
    expect(normalizeText(dossier.querySelector("[data-demo-dossier-embed-v2]")?.textContent)).toContain(
      "Tiện ích nhúng trang web"
    )
    expect(normalizeText(dossier.querySelector("[data-demo-dossier-embed-v2]")?.textContent)).toContain(
      "Sao kê công khai · Không giữ tiền"
    )
    expect(normalizeText(dossier.querySelector("[data-demo-dossier-embed-v2]")?.textContent)).not.toContain(
      "47 ngân hàng NAPAS"
    )
    expect(normalizeText(dossier.querySelector("[data-demo-dossier-embed-v2]")?.textContent)).not.toContain(
      "Embed Widget 2.0"
    )
    const linksBox = dossier.querySelector("[data-demo-dossier-links]")!
    for (const href of ["/doanh-nghiep", "/de-xuat-csr", "/tao-chien-dich"]) {
      const link = linksBox.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)
      expect(link, href).not.toBeNull()
      expect(link?.className, href).toContain("min-h-11")
    }
  })

  it("supports client-only simulation and reset for back creative projects in both Safe Mode and realtime-enabled mode (DOS/Give#912 & #923)", () => {
    const backDataset = getDemoCampaignBySlug("ky-su-dai-viet")
    renderShowcase(backDataset, SAFE_MODE_TINGEE_SUMMARY)
    activateTab(TAB_INDEX.simulator)

    const safeRunBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!
    expect(normalizeText(safeRunBtn.textContent)).toBe("Thử mô phỏng đối soát sao kê")
    act(() => {
      safeRunBtn.click()
    })
    expect(normalizeText(container.querySelector("[data-demo-sim-result]")?.textContent)).toContain(
      "Đã đối soát sao kê (mô phỏng)"
    )

    activateTab(TAB_INDEX.statement)
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(backDataset.statementRows.length + 1)

    const stmtResetBtn = container.querySelector<HTMLButtonElement>("[data-demo-stmt-reset]")!
    act(() => {
      stmtResetBtn.click()
    })
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(backDataset.statementRows.length)

    const enabledSummary = buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: ["970416"],
    })
    activateTab(TAB_INDEX.simulator)
    renderShowcase(backDataset, enabledSummary)
    const liveRunBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!
    expect(normalizeText(liveRunBtn.textContent)).toContain("Thử mô phỏng đối soát <60 giây")
    act(() => {
      liveRunBtn.click()
    })
    expect(normalizeText(container.querySelector("[data-demo-sim-result]")?.textContent)).toMatch(
      /Khớp tự động sau \d+ giây \(mô phỏng\)/
    )
  })

  it("wraps long badges across simulator, statement, and dossier tabs cleanly inside min-w-0 flex wrappers (DOS/Give#1324)", () => {
    const expectWrappedBadgeByText = (rootEl: ParentNode, needle: string) => {
      const badge = Array.from(rootEl.querySelectorAll("span")).find(
        (el) => normalizeText(el.textContent).includes(needle) && el.className.includes("whitespace-normal")
      )
      expect(badge, `Expected wrapped badge containing "${needle}"`).toBeDefined()
      const classes = badge!.className.split(/\s+/)
      expect(classes, needle).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes, needle).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/), `${needle} parent`).toContain("min-w-0")
    }

    // Give campaign: Simulator (Safe Mode + Realtime), Statement, and Dossier
    renderShowcase(DEMO_CAMPAIGN, SAFE_MODE_TINGEE_SUMMARY)
    activateTab(TAB_INDEX.simulator)
    expectWrappedBadgeByText(container, "Doanh nghiệp tặng thêm 1:1 · Mô phỏng")
    expectWrappedBadgeByText(container, "Minh họa · Không chuyển tiền")
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!.click()
    })
    expectWrappedBadgeByText(container, "Đã đối soát sao kê (mô phỏng)")

    activateTab(TAB_INDEX.statement)
    expectWrappedBadgeByText(container, "+1 mô phỏng")

    activateTab(TAB_INDEX.dossier)
    expectWrappedBadgeByText(container, DEMO_CAMPAIGN.dossier.decreeReference)
    expectWrappedBadgeByText(container, "+1 mô phỏng")
    expectWrappedBadgeByText(container, "MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN")
    expectWrappedBadgeByText(container, "Chứng nhận A4/PDF · /doi-ung")
    expectWrappedBadgeByText(container, "Tiện ích nhúng trang web · /embed")

    // Give campaign realtime simulation badge
    const enabledSummary = buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: ["970416"],
    })
    renderShowcase(DEMO_CAMPAIGN, enabledSummary)
    activateTab(TAB_INDEX.simulator)
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!.click()
    })
    expectWrappedBadgeByText(container, "Khớp tự động sau")

    // Back campaign: reward tiers header badge + simulation badges (Safe Mode & Realtime) + Back dossier reference badge
    const backDataset = getDemoCampaignBySlug("ky-su-dai-viet")
    renderShowcase(backDataset, SAFE_MODE_TINGEE_SUMMARY)
    activateTab(TAB_INDEX.simulator)
    expectWrappedBadgeByText(container, "Chỉ chuyển tiền khi đạt mục tiêu")
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!.click()
    })
    expectWrappedBadgeByText(container, "Đã đối soát sao kê (mô phỏng)")
    activateTab(TAB_INDEX.dossier)
    expectWrappedBadgeByText(container, backDataset.dossier.decreeReference)

    renderShowcase(backDataset, enabledSummary)
    activateTab(TAB_INDEX.simulator)
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!.click()
    })
    expectWrappedBadgeByText(container, "Khớp tự động sau")
  })
})
