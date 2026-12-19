// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  DEMO_BANK_ACCOUNT,
  DEMO_CAMPAIGN,
  DEMO_SAMPLE_BADGE,
  getDemoCampaignBySlug,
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

function renderShowcase(dataset?: DemoCampaignDataset, realtimeSummary?: PublicTingeeRealtimeSummary) {
  act(() => {
    root.render(
      createElement(DemoShowcase, {
        ...(dataset ? { dataset } : {}),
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

    // Tab 4 shows creative project transparency report with reconciled 138M / 80M / 58M and hides give-only CSR 1:1 cert card (DOS/Give#923)
    activateTab(3)
    const dossier = container.querySelector("[data-demo-tab-dossier]")!
    const dossierText = normalizeText(dossier.textContent)
    expect(dossierText).toContain("138.000.000 ₫")
    expect(dossierText).toContain("80.000.000 ₫")
    expect(dossierText).toContain("58.000.000 ₫")
    expect(dossierText).toContain(DEMO_BANK_ACCOUNT.accountNumber)
    expect(dossier.querySelector("[data-demo-dossier-csr-cert]")).toBeNull()
    expect(dossier.querySelector("[data-demo-dossier-embed-v2]")).not.toBeNull()
    expect(dossierText).not.toContain("Chứng nhận tác động CSR 1:1 (A4/PDF)")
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

  it("runs 100% client-only <60s & CSR 1:1 simulation with zero network calls, live statement/progress updates, reduced-motion markup, and clean reset (DOS/Give#912)", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    try {
      const enabledSummary = buildPublicTingeeRealtimeSummary({
        configured: true,
        enabledBankBins: ["970416", "970436"],
      })
      renderShowcase(DEMO_CAMPAIGN, enabledSummary)

      // Visible "Dữ liệu mẫu minh họa" badge and dynamic runtime bank scope note
      expect(normalizeText(container.querySelector("[data-demo-sample-badge]")?.textContent)).toBe(DEMO_SAMPLE_BADGE)
      expect(normalizeText(container.querySelector("[data-demo-sim-realtime-note]")?.textContent)).toContain(
        "2 ngân hàng"
      )
      expect(container.querySelector("[data-demo-sim-reset]")).toBeNull()
      expect(container.querySelector("[data-demo-sim-result]")).toBeNull()

      // Select 500.000 ₫ preset and trigger simulation
      const preset500k = container.querySelector<HTMLButtonElement>('[data-demo-sim-preset="500000"]')!
      const runBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!
      expect(normalizeText(runBtn.textContent)).toContain("Thử mô phỏng đối soát <60 giây & đối ứng 1:1")

      act(() => {
        preset500k.click()
      })
      act(() => {
        runBtn.click()
      })

      // Strictly zero network requests
      expect(fetchSpy).not.toHaveBeenCalled()

      // Live raised progress and 1:1 match progress update in real time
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

      // Result receipt shows synthetic GV-DEMO-901, sample badge, reduced-motion classes, and polite live status
      const resultBox = container.querySelector("[data-demo-sim-result]")!
      expect(resultBox).not.toBeNull()
      expect(resultBox.className).toContain("motion-reduce:transition-none")
      expect(normalizeText(resultBox.textContent)).toContain("GV-DEMO-901")
      expect(normalizeText(resultBox.textContent)).toContain(DEMO_SAMPLE_BADGE)
      expect(normalizeText(container.querySelector("[data-demo-sim-status-live]")?.textContent)).toContain(
        "GV-DEMO-901"
      )

      // Non-scannable QR invariant stays intact
      const qrBlock = container.querySelector("[data-demo-illustrative-qr]")!
      expect(normalizeText(qrBlock.textContent)).toContain(DEMO_BANK_ACCOUNT.qrStampText)
      expect(container.innerHTML).not.toMatch(/000201/)

      // Jump directly to Tab 2 statement and verify synthetic row prepended (12 -> 13 rows)
      const jumpBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-jump-statement]")!
      act(() => {
        jumpBtn.click()
      })
      const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      expect(tabs[1].getAttribute("aria-selected")).toBe("true")
      expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(DEMO_CAMPAIGN.statementRows.length + 1)
      const simRow = container.querySelector('[data-demo-stmt-row="GV-DEMO-901"]')!
      expect(simRow).not.toBeNull()
      expect(simRow.getAttribute("data-demo-stmt-simulated")).toBe("true")
      expect(normalizeText(simRow.textContent)).toContain(DEMO_SAMPLE_BADGE)

      // Return to Tab 1 and reset simulation cleanly (also restores focus to the run button)
      activateTab(0)
      const resetBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-reset]")!
      expect(resetBtn).not.toBeNull()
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

      // Statement table also returned to original 12 rows
      activateTab(1)
      expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(DEMO_CAMPAIGN.statementRows.length)
      expect(container.querySelector('[data-demo-stmt-row="GV-DEMO-901"]')).toBeNull()
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it("highlights standalone CSR 1:1 A4 certificate (/doi-ung), Embed Widget 2.0, Safe Mode copy, and action links in Tab 4 without nested cards (DOS/Give#912 & #923)", () => {
    renderShowcase(DEMO_CAMPAIGN, SAFE_MODE_TINGEE_SUMMARY)

    // Safe Mode copy in Tab 1 never claims live <60s banks and avoids duplicated "qua sao kê"
    const realtimeNoteText = normalizeText(container.querySelector("[data-demo-sim-realtime-note]")?.textContent)
    expect(realtimeNoteText).toBe(
      "Chiến dịch thật hiện đối soát sao kê CSV/Excel cho 47 ngân hàng NAPAS và tách bạch cam kết đối ứng 1:1."
    )
    expect(realtimeNoteText).not.toContain("qua sao kê")
    expect(realtimeNoteText).not.toContain("<60 giây")

    // Safe Mode walkthrough CTA & result badge omit <60s / "sau ... giây" promises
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

    // Switch to Tab 4 Dossier
    activateTab(3)
    const dossier = container.querySelector("[data-demo-tab-dossier]")!
    expect(dossier.querySelector(".card .card")).toBeNull()

    const csrCertBlock = dossier.querySelector("[data-demo-dossier-csr-cert]")!
    expect(csrCertBlock).not.toBeNull()
    expect(normalizeText(csrCertBlock.textContent)).toContain("/doi-ung")
    expect(normalizeText(csrCertBlock.textContent)).toContain("A4/PDF")
    expect(csrCertBlock.querySelector('[data-slot="infotip-trigger"]')).not.toBeNull()

    const embedBlock = dossier.querySelector("[data-demo-dossier-embed-v2]")!
    expect(embedBlock).not.toBeNull()
    expect(normalizeText(embedBlock.textContent)).toContain("Embed Widget 2.0")
    expect(normalizeText(embedBlock.textContent)).toContain("47 ngân hàng NAPAS")
    expect(embedBlock.querySelector('[data-slot="infotip-trigger"]')).not.toBeNull()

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

    // Safe Mode: omits <60s & duplicated "qua sao kê"
    expect(normalizeText(container.querySelector("[data-demo-sim-realtime-note]")?.textContent)).toBe(
      "Chiến dịch thật hiện đối soát sao kê CSV/Excel cho 47 ngân hàng NAPAS, không giữ tiền trung gian."
    )
    const safeRunBtn = container.querySelector<HTMLButtonElement>("[data-demo-sim-run]")!
    expect(normalizeText(safeRunBtn.textContent)).toBe("Thử mô phỏng đối soát sao kê")
    expect(normalizeText(safeRunBtn.textContent)).not.toContain("<60 giây")

    act(() => {
      safeRunBtn.click()
    })
    const safeResult = normalizeText(container.querySelector("[data-demo-sim-result]")?.textContent)
    expect(safeResult).toContain("GV-DEMO-901")
    expect(safeResult).toContain("Đã đối soát sao kê (mô phỏng)")
    expect(safeResult).not.toContain("Khớp tự động sau")

    activateTab(1)
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(backDataset.statementRows.length + 1)

    const stmtResetBtn = container.querySelector<HTMLButtonElement>("[data-demo-stmt-reset]")!
    act(() => {
      stmtResetBtn.click()
    })
    expect(container.querySelectorAll("[data-demo-stmt-row]")).toHaveLength(backDataset.statementRows.length)

    // Realtime-enabled mode: shows <60s CTA & "Khớp tự động sau ... giây (mô phỏng)" badge
    const enabledSummary = buildPublicTingeeRealtimeSummary({
      configured: true,
      enabledBankBins: ["970416"],
    })
    activateTab(0)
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
})
