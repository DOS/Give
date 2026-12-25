// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { SponsorMatchCalculator } from "@/components/partners/SponsorMatchCalculator"
import { CSR_FUNNEL_PREFILL_EVENT, type CsrFunnelScenario } from "@/lib/csr-funnel"
import { SPONSOR_SIMULATOR_ZERO_CUSTODY_DISCLAIMER } from "@/lib/partner-calculators"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

describe("SponsorMatchCalculator (DOS/Give#512)", () => {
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
    window.history.replaceState(null, "", "/")
    restorePolyfills()
  })

  it("renders default 100M 1:1 simulation in SSR with Give primitives, zero nested cards, and zero-custody disclaimer", () => {
    const html = renderToStaticMarkup(createElement(SponsorMatchCalculator))
    expect(html).toContain('data-slot="card"')
    expect(html).toContain('data-slot="progress"')
    expect(html).toContain('data-slot="separator"')
    expect(html).toContain("100.000.000")
    expect(html).toContain("200.000.000")
    expect(html).toContain("500")
    expect(html).toContain(SPONSOR_SIMULATOR_ZERO_CUSTODY_DISCLAIMER)
    // Strictly one outer Card container — zero nested bordered cards (DESIGN.md Section 1)
    expect(html.match(/data-slot="card"/g)).toHaveLength(1)
  })

  it("updates 2x impact, donor count, aria-pressed states, and accessible labels interactively", () => {
    act(() => {
      root.render(createElement(SponsorMatchCalculator))
    })

    // Default state: 100M cap, 200k average donor gift
    expect(container.querySelector("[data-sim-corporate]")?.textContent).toContain("100.000.000")
    expect(container.querySelector("[data-sim-community]")?.textContent).toContain("100.000.000")
    expect(container.querySelector("[data-sim-total]")?.textContent).toContain("200.000.000")
    // The total only shares a 3-column row from xl, so it never breaks mid-number (DOS/Give#1294).
    const totalTile = container.querySelector("[data-sim-total]")!.parentElement!
    expect(totalTile.classList.contains("sm:col-span-2")).toBe(true)
    expect(totalTile.parentElement!.classList.contains("xl:grid-cols-3")).toBe(true)
    expect(container.querySelector("[data-sim-donors]")?.textContent).toContain("500")

    // Progress bar reflects dynamic 50% / 50% split with accessible value and label
    const progressbar = container.querySelector<HTMLElement>('[role="progressbar"]')
    expect(progressbar).not.toBeNull()
    expect(progressbar?.getAttribute("aria-valuenow")).toBe("50")
    expect(progressbar?.getAttribute("aria-label")).toBe(
      "Cơ cấu nguồn lực 50% cộng đồng quyên góp và 50% doanh nghiệp đối ứng 1:1"
    )

    // Live announcements are scoped strictly to a concise sr-only summary line
    const liveRegions = [...container.querySelectorAll<HTMLElement>('[aria-live="polite"]')]
    expect(liveRegions).toHaveLength(1)
    const liveSummary = liveRegions[0]
    expect(liveSummary.hasAttribute("data-sim-live-summary")).toBe(true)
    expect(liveSummary.className).toContain("sr-only")
    expect(liveSummary.textContent).toContain("200.000.000")
    expect(liveSummary.textContent).toContain("500")

    // Groups use aria-labelledby pointing to visible labels
    const groups = [...container.querySelectorAll<HTMLElement>('[role="group"]')]
    expect(groups).toHaveLength(2)
    for (const group of groups) {
      const labelId = group.getAttribute("aria-labelledby")
      expect(labelId).toBeTruthy()
      expect(container.querySelector(`#${CSS.escape(labelId!)}`)).not.toBeNull()
    }

    // All preset buttons meet 44px touch target and use semantic tokens
    const capButtons = [...container.querySelectorAll<HTMLButtonElement>("button[data-cap-preset]")]
    const giftButtons = [...container.querySelectorAll<HTMLButtonElement>("button[data-gift-preset]")]
    expect(capButtons).toHaveLength(4)
    expect(giftButtons).toHaveLength(3)

    for (const button of [...capButtons, ...giftButtons]) {
      expect(button.className).toContain("min-h-11")
      expect(button.className).toContain("tabular-nums")
      expect(button.className).toContain("duration-150")
    }

    const cap100 = container.querySelector<HTMLButtonElement>('button[data-cap-preset="100000000"]')!
    const cap500 = container.querySelector<HTMLButtonElement>('button[data-cap-preset="500000000"]')!
    expect(cap100.getAttribute("aria-pressed")).toBe("true")
    expect(cap100.className).toContain("bg-primary-soft")
    expect(cap100.className).toContain("border-primary")
    expect(cap500.getAttribute("aria-pressed")).toBe("false")

    // Switch CSR cap to 500.000.000 ₫ -> 1.000.000.000 ₫ total impact, ~2.500 donors at 200k avg
    act(() => {
      cap500.click()
    })
    expect(cap100.getAttribute("aria-pressed")).toBe("false")
    expect(cap500.getAttribute("aria-pressed")).toBe("true")
    expect(cap500.className).toContain("bg-primary-soft")
    expect(container.querySelector("[data-sim-corporate]")?.textContent).toContain("500.000.000")
    expect(container.querySelector("[data-sim-community]")?.textContent).toContain("500.000.000")
    expect(container.querySelector("[data-sim-total]")?.textContent).toContain("1.000.000.000")
    expect(container.querySelector("[data-sim-donors]")?.textContent).toContain("2.500")

    // Switch avg donor gift to 500.000 ₫ -> ~1.000 donors while preserving 1B total impact
    const gift500k = container.querySelector<HTMLButtonElement>('button[data-gift-preset="500000"]')!
    act(() => {
      gift500k.click()
    })
    expect(gift500k.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("[data-sim-total]")?.textContent).toContain("1.000.000.000")
    expect(container.querySelector("[data-sim-donors]")?.textContent).toContain("1.000")
    expect(liveSummary.textContent).toContain("1.000.000.000")
    expect(liveSummary.textContent).toContain("1.000")

    // Zero-custody note is visible
    expect(container.querySelector("[data-sim-zero-custody-disclaimer]")?.textContent).toContain(
      SPONSOR_SIMULATOR_ZERO_CUSTODY_DISCLAIMER
    )

    // Funnel CTAs point to /doanh-nghiep?...#dang-ky and /de-xuat-csr?... with zero-PII 500M params
    const pilotCta = container.querySelector<HTMLAnchorElement>("[data-sim-pilot-cta]")!
    const proposalCta = container.querySelector<HTMLAnchorElement>("[data-sim-proposal-cta]")!
    expect(pilotCta.textContent?.trim()).toBe("Đăng ký gói thí điểm với ngân sách này →")
    expect(pilotCta.getAttribute("href")).toBe("/doanh-nghiep?cap=500000000&goal=500000000&ratio=1%3A1#dang-ky")
    expect(proposalCta.textContent?.trim()).toBe("Tạo đề xuất CSR A4 / PDF →")
    expect(proposalCta.getAttribute("href")).toBe("/de-xuat-csr?cap=500000000&goal=500000000&ratio=1%3A1")

    const receivedEvents: CsrFunnelScenario[] = []
    const listener = (event: Event) => {
      receivedEvents.push((event as CustomEvent<CsrFunnelScenario>).detail)
    }
    window.addEventListener(CSR_FUNNEL_PREFILL_EVENT, listener)
    try {
      act(() => {
        pilotCta.click()
      })
      expect(receivedEvents).toEqual([
        {
          cap: BigInt(500_000_000),
          goal: BigInt(500_000_000),
          ratio: "1:1",
        },
      ])
      expect(window.location.search).toBe("?cap=500000000&goal=500000000&ratio=1%3A1")
    } finally {
      window.removeEventListener(CSR_FUNNEL_PREFILL_EVENT, listener)
    }
  })

  it("shows neutral CIT eligibility copy with no tax amounts at default and changed budgets (DOS/Give#1208)", () => {
    act(() => {
      root.render(createElement(SponsorMatchCalculator))
    })

    const expectNeutral = () => {
      const note = container.querySelector("[data-cit-eligibility-note]")?.textContent ?? ""
      expect(note).toContain("đơn vị tư vấn thuế")
      expect(note).not.toMatch(/₫|\d\s*%/)
      expect(container.textContent).not.toMatch(/96\/2015|sau thuế|ước tính giảm/)
    }

    expectNeutral()
    act(() => {
      container.querySelector<HTMLButtonElement>('button[data-cap-preset="500000000"]')!.click()
    })
    expect(container.querySelector("[data-sim-total]")?.textContent).toContain("1.000.000.000")
    expectNeutral()
  })

  it("hydrates initial cap from ?cap= URL parameter on client mount while keeping SSR deterministic", () => {
    window.history.replaceState(null, "", "/doanh-nghiep?cap=250000000#dang-ky")
    act(() => {
      root.render(createElement(SponsorMatchCalculator))
    })

    const cap250 = container.querySelector<HTMLButtonElement>('button[data-cap-preset="250000000"]')!
    expect(cap250.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("[data-sim-corporate]")?.textContent).toContain("250.000.000")
    expect(container.querySelector("[data-sim-total]")?.textContent).toContain("500.000.000")
  })

  it("wraps the header eyebrow badge cleanly inside min-w-0 flex containers on narrow phones (DOS/Give#1324)", () => {
    act(() => {
      root.render(createElement(SponsorMatchCalculator))
    })

    const headerBadge = Array.from(container.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("Mô phỏng tài trợ đối ứng 1:1")
    )
    expect(headerBadge).toBeDefined()
    expect(headerBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    const classes = headerBadge!.className.split(/\s+/)
    expect(classes).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(classes).not.toContain("whitespace-nowrap")
  })
})
