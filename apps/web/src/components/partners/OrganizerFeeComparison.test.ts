// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { buildOrganizerFeeLaunchHref, OrganizerFeeComparison } from "@/components/partners/OrganizerFeeComparison"
import { ORGANIZER_FEE_TRANSPARENCY_NOTE } from "@/lib/partner-calculators"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

describe("OrganizerFeeComparison (DOS/Give#512)", () => {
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

  it("renders unified Give Table inside a single Card with semantic headers, tabular-nums, and bank-fee note", () => {
    const html = renderToStaticMarkup(createElement(OrganizerFeeComparison))
    expect(html).toContain('data-slot="card"')
    expect(html).toContain('data-slot="table-container"')
    expect(html).toContain('data-slot="table"')
    expect(html).toContain('data-state="selected"')
    expect(html).toContain("Give.vn")
    expect(html).toContain("0% phí nền tảng")
    expect(html).toContain("200.000.000")
    expect(html).toContain("10.000.000")
    expect(html).toContain("16.000.000")
    expect(html).toContain("190.000.000")
    expect(html).toContain("184.000.000")
    expect(html).toContain(ORGANIZER_FEE_TRANSPARENCY_NOTE)
    // Strictly one outer Card — zero nested bordered cards (DESIGN.md Section 1)
    expect(html.match(/data-slot="card"/g)).toHaveLength(1)
  })

  it("updates retained beneficiary VND across all goal presets and exposes keyboard-scrollable table region", () => {
    act(() => {
      root.render(createElement(OrganizerFeeComparison))
    })

    // Responsive scrollable table region follows modern-web-guidance
    const tableRegion = container.querySelector<HTMLElement>('[data-slot="table-container"]')!
    expect(tableRegion.getAttribute("role")).toBe("region")
    expect(tableRegion.getAttribute("tabindex")).toBe("0")
    const captionId = tableRegion.getAttribute("aria-labelledby")
    expect(captionId).toBeTruthy()
    expect(container.querySelector(`caption#${CSS.escape(captionId!)}`)?.textContent).toContain("200.000.000")

    // Semantic column and row headers
    const colHeaders = [...container.querySelectorAll('thead th[scope="col"]')]
    const rowHeaders = [...container.querySelectorAll('tbody th[scope="row"]')]
    expect(colHeaders).toHaveLength(4)
    expect(rowHeaders).toHaveLength(3)

    // Default 200M savings highlight + concise sr-only live region
    expect(container.querySelector("[data-fee-saved-range]")?.textContent).toContain("10.000.000")
    expect(container.querySelector("[data-fee-saved-range]")?.textContent).toContain("16.000.000")
    expect(container.querySelector("[data-fee-give-net]")?.textContent).toContain("200.000.000")

    const liveRegions = [...container.querySelectorAll<HTMLElement>('[aria-live="polite"]')]
    expect(liveRegions).toHaveLength(1)
    const liveSummary = liveRegions[0]
    expect(liveSummary.hasAttribute("data-fee-live-summary")).toBe(true)
    expect(liveSummary.className).toContain("sr-only")
    expect(liveSummary.textContent).toContain("10.000.000")
    expect(liveSummary.textContent).toContain("16.000.000")

    // Preset buttons meet 44px touch target and toggle aria-pressed
    const goalButtons = [...container.querySelectorAll<HTMLButtonElement>("button[data-goal-preset]")]
    expect(goalButtons).toHaveLength(4)
    for (const button of goalButtons) {
      expect(button.className).toContain("min-h-11")
      expect(button.className).toContain("tabular-nums")
      expect(button.className).toContain("duration-150")
    }

    const goal200 = container.querySelector<HTMLButtonElement>('button[data-goal-preset="200000000"]')!
    const goal1B = container.querySelector<HTMLButtonElement>('button[data-goal-preset="1000000000"]')!
    expect(goal200.getAttribute("aria-pressed")).toBe("true")
    expect(goal200.className).toContain("bg-primary-soft")
    expect(goal1B.getAttribute("aria-pressed")).toBe("false")

    // Click 1.000.000.000 ₫ -> Give.vn retains 1B, 5% loses 50M, 8% loses 80M
    act(() => {
      goal1B.click()
    })
    expect(goal200.getAttribute("aria-pressed")).toBe("false")
    expect(goal1B.getAttribute("aria-pressed")).toBe("true")
    expect(goal1B.className).toContain("bg-primary-soft")
    expect(container.querySelector("[data-fee-saved-range]")?.textContent).toContain("50.000.000")
    expect(container.querySelector("[data-fee-saved-range]")?.textContent).toContain("80.000.000")
    expect(liveSummary.textContent).toContain("50.000.000")
    expect(liveSummary.textContent).toContain("80.000.000")
    expect(container.querySelector('[data-fee-amount="give"]')?.textContent).toContain("0")
    expect(container.querySelector('[data-net-amount="give"]')?.textContent).toContain("1.000.000.000")
    expect(container.querySelector('[data-fee-amount="custodial_5"]')?.textContent).toContain("50.000.000")
    expect(container.querySelector('[data-net-amount="custodial_5"]')?.textContent).toContain("950.000.000")
    expect(container.querySelector('[data-fee-amount="custodial_8"]')?.textContent).toContain("80.000.000")
    expect(container.querySelector('[data-net-amount="custodial_8"]')?.textContent).toContain("920.000.000")

    // Switch to 50.000.000 ₫ -> 2.5M - 4M saved
    const goal50 = container.querySelector<HTMLButtonElement>('button[data-goal-preset="50000000"]')!
    act(() => {
      goal50.click()
    })
    expect(container.querySelector("[data-fee-saved-range]")?.textContent).toContain("2.500.000")
    expect(container.querySelector("[data-fee-saved-range]")?.textContent).toContain("4.000.000")
    expect(container.querySelector('[data-net-amount="custodial_5"]')?.textContent).toContain("47.500.000")
    expect(container.querySelector('[data-net-amount="custodial_8"]')?.textContent).toContain("46.000.000")
  })

  it("bridges the selected fundraising goal into /tao-chien-dich?kind=charity&goal=... and links to /du-toan (DOS/Give#809)", () => {
    expect(buildOrganizerFeeLaunchHref(200_000_000)).toBe("/tao-chien-dich?kind=charity&goal=200000000")
    expect(buildOrganizerFeeLaunchHref(1_000_000_000)).toBe("/tao-chien-dich?kind=charity&goal=1000000000")
    expect(buildOrganizerFeeLaunchHref(0)).toBe("/tao-chien-dich")
    expect(buildOrganizerFeeLaunchHref(-50_000_000)).toBe("/tao-chien-dich")

    act(() => {
      root.render(createElement(OrganizerFeeComparison))
    })

    const launchCta = container.querySelector<HTMLAnchorElement>("[data-fee-launch-cta]")!
    const budgetCta = container.querySelector<HTMLAnchorElement>("[data-fee-budget-cta]")!
    expect(launchCta).not.toBeNull()
    expect(budgetCta).not.toBeNull()
    expect(launchCta.className).toContain("btn-primary")
    expect(budgetCta.className).toContain("btn-secondary")
    expect(budgetCta.getAttribute("href")).toBe("/du-toan")
    expect(launchCta.getAttribute("href")).toBe("/tao-chien-dich?kind=charity&goal=200000000")

    act(() => {
      container.querySelector<HTMLButtonElement>('button[data-goal-preset="1000000000"]')!.click()
    })
    expect(launchCta.getAttribute("href")).toBe("/tao-chien-dich?kind=charity&goal=1000000000")

    act(() => {
      container.querySelector<HTMLButtonElement>('button[data-goal-preset="500000000"]')!.click()
    })
    expect(launchCta.getAttribute("href")).toBe("/tao-chien-dich?kind=charity&goal=500000000")

    act(() => {
      container.querySelector<HTMLButtonElement>('button[data-goal-preset="50000000"]')!.click()
    })
    expect(launchCta.getAttribute("href")).toBe("/tao-chien-dich?kind=charity&goal=50000000")
  })

  it("wraps the header badge cleanly and keeps each VND figure endpoint unbroken across narrow mobile widths (DOS/Give#1310)", () => {
    act(() => {
      root.render(createElement(OrganizerFeeComparison))
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('button[data-goal-preset="1000000000"]')!.click()
    })

    const header = container.querySelector('[data-slot="card-header"]')!
    const badge = Array.from(header.querySelectorAll("span")).find((el) =>
      el.textContent?.includes("0% phí nền tảng · Tiền về thẳng ngân hàng")
    )
    expect(badge).toBeDefined()
    expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(badge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const savedRange = container.querySelector<HTMLParagraphElement>("[data-fee-saved-range]")!
    expect(savedRange.parentElement?.parentElement?.className.split(/\s+/)).toContain("md:grid-cols-2")
    expect(savedRange.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["text-h2", "font-bold", "sm:text-figure", "tabular-nums"])
    )
    const rangeSpans = Array.from(savedRange.querySelectorAll("span"))
    expect(rangeSpans).toHaveLength(2)
    expect(rangeSpans[0].className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(rangeSpans[1].className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(rangeSpans[0].textContent).toContain("50.000.000")
    expect(rangeSpans[1].textContent).toContain("80.000.000")

    const giveNet = container.querySelector<HTMLParagraphElement>("[data-fee-give-net]")!
    expect(giveNet.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["text-h2", "font-bold", "sm:text-figure", "tabular-nums"])
    )
    const netSpan = giveNet.querySelector("span")!
    expect(netSpan).not.toBeNull()
    expect(netSpan.className.split(/\s+/)).toContain("whitespace-nowrap")
    expect(netSpan.textContent).toContain("1.000.000.000")
  })
})
