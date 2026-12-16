// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DEMO_BANK_ACCOUNT, DEMO_CAMPAIGN, getDemoCampaignBySlug, type DemoCampaignDataset } from "@/lib/demo-campaign"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { DemoMobileActionBar, DemoShowcase } from "./DemoShowcase"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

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
  restorePolyfills()
})

function renderShowcase(dataset?: DemoCampaignDataset) {
  act(() => {
    root.render(createElement(DemoShowcase, dataset ? { dataset } : undefined))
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

describe("DemoShowcase interactive 4-tab experience (DOS/Give#520, #536 & #761)", () => {
  it("renders Tab 1 with ScrollRow tab bar, interactive CSR 1:1 simulator, cap warning, zero-custody note, and non-scannable QR stamp", () => {
    renderShowcase()

    expect(container.querySelector("[data-scroll-row] [data-demo-tabs-list]")).not.toBeNull()
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs).toHaveLength(4)
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(tabs[0].className).toContain("focus-visible:outline-solid")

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

  it("filters Tab 2 statement rows by category pills and Vietnamese diacritic-insensitive search", () => {
    renderShowcase()
    activateTab(1)

    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(DEMO_CAMPAIGN.statementRows.length)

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
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    act(() => {
      valueSetter?.call(searchInput, "do khanh linh")
      searchInput.dispatchEvent(new Event("input", { bubbles: true }))
      searchInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(1)
    expect(container.querySelector('[data-demo-stmt-row="GV-DEMO-007"]')).not.toBeNull()
    expect(normalizeText(container.querySelector("[data-demo-stmt-live]")?.textContent)).toContain("1 trên 12")
  })

  it("renders Tab 3 milestone disbursement proofs with toggleable disclosures and Tab 4 Decree 93 dossier", () => {
    renderShowcase()

    // Tab 3: Disbursements & Proofs
    activateTab(2)
    expect(container.querySelectorAll("[data-demo-milestone]")).toHaveLength(3)
    // Milestone 1 open by default; Milestone 2 closed until clicked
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

    // Tab 4: Decree 93/2021 Dossier
    activateTab(3)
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

    // Tab 4 illustrative verification QR (vector SVG, clearly stamped non-payment) + A4 print button (DOS/Give#648)
    const demoQrBlock = dossier.querySelector("[data-demo-dossier-verification-qr]")!
    expect(demoQrBlock).not.toBeNull()
    expect(normalizeText(demoQrBlock.textContent)).toContain("MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN")
    expect(normalizeText(demoQrBlock.querySelector("[data-demo-dossier-verification-url]")?.textContent)).toBe(
      `https://give.vn/trai-nghiem?du-an=${encodeURIComponent(DEMO_CAMPAIGN.overview.slug)}`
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

  it("renders interactive reward tiers and dynamic transparency tabs for a back creative project (DOS/Give#536)", () => {
    const backDataset = getDemoCampaignBySlug("ky-su-dai-viet")
    renderShowcase(backDataset)

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs).toHaveLength(4)
    expect(normalizeText(tabs[0].textContent)).toContain("Gói quà tri ân")

    // 3 reward tiers displayed; clicking tier 2 updates selected summary & QR amount preview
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

    // Tab 2 shows all 8 statement rows for ky-su-dai-viet
    activateTab(1)
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(backDataset.statementRows.length)

    // Tab 4 shows creative project transparency report with reconciled 138M / 80M / 58M
    activateTab(3)
    const dossierText = normalizeText(container.querySelector("[data-demo-tab-dossier]")?.textContent)
    expect(dossierText).toContain("138.000.000 ₫")
    expect(dossierText).toContain("80.000.000 ₫")
    expect(dossierText).toContain("58.000.000 ₫")
    expect(dossierText).toContain(DEMO_BANK_ACCOUNT.accountNumber)
  })

  it("returns DemoShowcase from Tab 3 back to Tab 1 overview when clicking the sticky mobile bottom CTA or hero CTA (DOS/Give#761)", () => {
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
    expect(mobileBar).not.toBeNull()
    expect(normalizeText(mobileBar.querySelector("[data-demo-mobile-progress-pct]")?.textContent)).toBe("83%")

    // Switch to Tab 3 (disbursements)
    activateTab(2)
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs[2].getAttribute("aria-selected")).toBe("true")
    expect(tabs[0].getAttribute("aria-selected")).toBe("false")

    // Clicking sticky mobile CTA returns to Tab 1 (overview simulator)
    const mobileCta = container.querySelector<HTMLAnchorElement>("[data-demo-mobile-simulate-cta]")!
    act(() => {
      mobileCta.addEventListener("click", (e) => e.preventDefault(), { once: true })
      mobileCta.click()
    })
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")

    // Switch to Tab 4 (dossier) and click hero CTA -> returns to Tab 1
    activateTab(3)
    expect(tabs[3].getAttribute("aria-selected")).toBe("true")
    const heroCta = container.querySelector<HTMLAnchorElement>("[data-demo-hero-cta]")!
    act(() => {
      heroCta.addEventListener("click", (e) => e.preventDefault(), { once: true })
      heroCta.click()
    })
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
  })
})
