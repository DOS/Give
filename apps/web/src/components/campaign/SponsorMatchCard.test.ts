// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildSponsorMatchDonateHref,
  SPONSOR_VERIFIED_NON_DOUBLE_COUNT_NOTE,
  SPONSOR_ZERO_CUSTODY_DISCLOSURE,
  SponsorMatchCard,
} from "@/components/campaign/SponsorMatchCard"
import { PREFILL_DONATE_AMOUNT_EVENT } from "@/components/VndAmountField"
import type { PublicCampaignSponsorMatch } from "@/lib/sponsor-matching"

const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const SLUG = "xay-truong-ban-may"

function matchFixture(overrides: Partial<PublicCampaignSponsorMatch> = {}): PublicCampaignSponsorMatch {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    campaign_id: CAMPAIGN_ID,
    sponsor_name: "Công ty Cổ phần Ánh Dương",
    sponsor_tagline: "Đồng hành cùng trẻ em vùng cao",
    sponsor_website_url: "https://anhduong.vn/csr",
    sponsor_logo_url: "https://cdn.anhduong.vn/logo.png",
    ratio_num: 1,
    ratio_den: 1,
    match_cap_vnd: 50_000_000,
    starts_at: "2026-11-01T00:00:00.000Z",
    ends_at: "2026-12-31T00:00:00.000Z",
    status: "active",
    eligible_community_vnd: 20_000_000,
    matched_commitment_vnd: 20_000_000,
    remaining_cap_vnd: 30_000_000,
    verified_amount_vnd: null,
    eligible_at_fulfillment_vnd: null,
    fulfilled_at: null,
    settlement_booked_at: null,
    ...overrides,
  }
}

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount()
    })
    root = null
  }
  if (container) {
    container.remove()
    container = null
  }
  window.history.replaceState(null, "", "/")
})

function mount(element: ReturnType<typeof createElement>) {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root!.render(element)
  })
  return container
}

describe("SponsorMatchCard (DOS/Give#490)", () => {
  it("renders nothing when matches is empty", () => {
    expect(renderToStaticMarkup(createElement(SponsorMatchCard, { matches: [], campaignSlug: SLUG }))).toBe("")
  })

  it("renders active 1:1 card with safe external link, raw img (never next/image), interactive calculator, and zero-custody disclosure", () => {
    const el = mount(
      createElement(SponsorMatchCard, {
        matches: [matchFixture({ remaining_cap_vnd: 350_000, matched_commitment_vnd: 49_650_000 })],
        campaignSlug: SLUG,
        canDonate: true,
      })
    )

    const section = el.querySelector("#tai-tro-doi-ung")
    expect(section).not.toBeNull()
    expect(el.textContent).toContain("Công ty Cổ phần Ánh Dương")
    expect(el.textContent).toContain("Đang tài trợ đối ứng 1:1")
    expect(el.querySelector("[data-sponsor-zero-custody-disclosure]")?.textContent).toContain(
      SPONSOR_ZERO_CUSTODY_DISCLOSURE
    )

    // External link attributes
    const siteLink = el.querySelector('a[href="https://anhduong.vn/csr"]')
    expect(siteLink?.getAttribute("target")).toBe("_blank")
    expect(siteLink?.getAttribute("rel")).toBe("noopener noreferrer nofollow")

    // Logo uses raw <img> with no-referrer and never /_next/image; falls back to monogram on error
    const img = el.querySelector("img") as HTMLImageElement | null
    expect(img).not.toBeNull()
    expect(img?.getAttribute("src")).toBe("https://cdn.anhduong.vn/logo.png")
    expect(img?.getAttribute("src")).not.toContain("/_next/image")
    expect(img?.getAttribute("referrerpolicy")).toBe("no-referrer")
    expect(img?.getAttribute("loading")).toBe("lazy")

    act(() => {
      img!.dispatchEvent(new Event("error"))
    })
    expect(el.querySelector("img")).toBeNull()
    expect(el.querySelector("[data-sponsor-monogram]")?.textContent).toBe("CD")

    // Calculator default preset (200.000 ₫)
    expect(el.querySelector("[data-calc-donation]")?.textContent).toContain("200.000")
    expect(el.querySelector("[data-calc-sponsor]")?.textContent).toContain("200.000")
    expect(el.querySelector("[data-calc-total]")?.textContent).toContain("400.000")
    expect(el.querySelector("[data-calc-cap-note]")).toBeNull()

    // Click 500.000 ₫ preset -> capped strictly at remaining 350.000 ₫ and toggles aria-pressed cleanly
    const presetButtons = [...el.querySelectorAll('[role="group"] button')] as HTMLButtonElement[]
    expect(presetButtons).toHaveLength(4)
    const twoHundredBtn = presetButtons.find((b) => b.textContent?.includes("200.000")) as HTMLButtonElement
    const fiveHundredBtn = presetButtons.find((b) => b.textContent?.includes("500.000")) as HTMLButtonElement
    expect(twoHundredBtn.getAttribute("aria-pressed")).toBe("true")
    expect(twoHundredBtn.className).toContain("bg-primary-soft")
    expect(twoHundredBtn.className).toContain("min-h-11")
    expect(fiveHundredBtn.getAttribute("aria-pressed")).toBe("false")
    expect(fiveHundredBtn.className).toContain("bg-surface")
    expect(fiveHundredBtn.className).toContain("duration-150")

    act(() => {
      fiveHundredBtn.click()
    })
    expect(twoHundredBtn.getAttribute("aria-pressed")).toBe("false")
    expect(fiveHundredBtn.getAttribute("aria-pressed")).toBe("true")
    expect(fiveHundredBtn.className).toContain("bg-primary-soft")
    expect(el.querySelector("[data-calc-donation]")?.textContent).toContain("500.000")
    expect(el.querySelector("[data-calc-sponsor]")?.textContent).toContain("350.000")
    expect(el.querySelector("[data-calc-total]")?.textContent).toContain("850.000")
    expect(el.querySelector("[data-calc-cap-note]")?.textContent).toContain("350.000")

    // Custom numeric input updates live preview, clears aria-pressed, and links aria-describedby to remaining cap
    const input = el.querySelector("#sponsor-match-calc-input") as HTMLInputElement
    expect(input.getAttribute("aria-describedby")).toBe("sponsor-match-calc-cap")
    expect(el.querySelector("#sponsor-match-calc-cap")?.textContent).toContain("350.000")
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set
    act(() => {
      nativeSetter?.call(input, "250000")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(presetButtons.every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true)
    expect(el.querySelector("[data-calc-donation]")?.textContent).toContain("250.000")
    expect(el.querySelector("[data-calc-sponsor]")?.textContent).toContain("250.000")
    expect(el.querySelector("[data-calc-total]")?.textContent).toContain("500.000")
    expect(el.querySelector("[data-calc-cap-note]")).toBeNull()

    act(() => {
      nativeSetter?.call(input, "")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(el.querySelector("[data-calc-donation]")?.textContent).toContain("0")
    expect(el.querySelector("[data-calc-sponsor]")?.textContent).toContain("0")
    expect(el.querySelector("[data-calc-total]")?.textContent).toContain("0")

    // CTA points to #ung-ho and uses secondary variant so the sidebar funding box keeps the sole primary CTA
    const donateCta = el.querySelector('a[href="#ung-ho"]')
    expect(donateCta).not.toBeNull()
    expect(donateCta?.getAttribute("class")).toContain("btn-secondary")
    expect(donateCta?.getAttribute("class")).not.toContain("btn-primary")
  })

  it("omits unsafe website/logo URLs and hides calculator when paused or closed_pending_transfer while keeping zero-custody disclosure", () => {
    for (const status of ["paused", "closed_pending_transfer"] as const) {
      const html = renderToStaticMarkup(
        createElement(SponsorMatchCard, {
          matches: [
            matchFixture({
              status,
              sponsor_website_url: "javascript:alert(1)",
              sponsor_logo_url: "https://cdn.anhduong.vn/logo.svg",
            }),
          ],
          campaignSlug: SLUG,
        })
      )
      expect(html).not.toContain("javascript:")
      expect(html).not.toContain("<img")
      expect(html).toContain("data-sponsor-monogram")
      expect(html).not.toContain("data-sponsor-match-calculator")
      expect(html).toContain(SPONSOR_ZERO_CUSTODY_DISCLOSURE)
    }
  })

  it("renders verified state with green badge, cap vs verified amount, transfer date, statement link, and non-double-counting note", () => {
    const html = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [
          matchFixture({
            status: "fulfilled",
            match_cap_vnd: 50_000_000,
            verified_amount_vnd: 42_000_000,
            remaining_cap_vnd: 0,
            fulfilled_at: "2026-12-05T10:00:00.000Z",
            settlement_booked_at: "2026-12-04T09:30:00.000Z",
          }),
        ],
        campaignSlug: SLUG,
      })
    )

    expect(html).toContain("Đã đối soát sao kê ngân hàng")
    expect(html).toContain("42.000.000")
    expect(html).toContain("50.000.000")
    expect(html).toContain("04/12/2026")
    expect(html).toContain(`/chien-dich/${SLUG}/sao-ke`)
    expect(html).toContain(SPONSOR_VERIFIED_NON_DOUBLE_COUNT_NOTE)
    expect(html).not.toContain("data-sponsor-match-calculator")
    expect(html).not.toContain("data-sponsor-zero-custody-disclosure")
  })

  it("renders primary active match plus compact historical fulfilled rounds", () => {
    const html = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [
          matchFixture({
            id: "old-round",
            sponsor_name: "Tập đoàn Mùa Xuân",
            status: "fulfilled",
            match_cap_vnd: 25_000_000,
            verified_amount_vnd: 25_000_000,
            settlement_booked_at: "2026-11-10T05:00:00.000Z",
          }),
          matchFixture({
            id: "active-round",
            sponsor_name: "Công ty Cổ phần Ánh Dương",
            status: "active",
            remaining_cap_vnd: 10_000_000,
          }),
        ],
        campaignSlug: SLUG,
      })
    )

    expect(html).toContain("data-sponsor-match-others")
    expect(html).toContain("Công ty Cổ phần Ánh Dương")
    expect(html).toContain("Tập đoàn Mùa Xuân")
    expect(html).toContain("25.000.000")
    expect(html).toContain(SPONSOR_ZERO_CUSTODY_DISCLOSURE)
    expect(html).toContain(SPONSOR_VERIFIED_NON_DOUBLE_COUNT_NOTE)
  })

  it("links calculator CTA to sanitized ?amount=<vnd>#ung-ho and dispatches same-page prefill + scroll/focus on click (DOS/Give#796)", () => {
    expect(buildSponsorMatchDonateHref(200_000)).toBe("?amount=200000#ung-ho")
    expect(buildSponsorMatchDonateHref(0)).toBe("#ung-ho")
    expect(buildSponsorMatchDonateHref(-50_000)).toBe("#ung-ho")
    expect(buildSponsorMatchDonateHref(123.45)).toBe("#ung-ho")
    expect(buildSponsorMatchDonateHref(Number.NaN)).toBe("#ung-ho")
    expect(buildSponsorMatchDonateHref(10_000_000_000_000)).toBe("#ung-ho")

    const el = mount(
      createElement(
        "div",
        null,
        createElement(SponsorMatchCard, {
          matches: [matchFixture({ remaining_cap_vnd: 5_000_000 })],
          campaignSlug: SLUG,
          canDonate: true,
        }),
        createElement("section", { id: "ung-ho" }, createElement("input", { id: "donate-amount", type: "text" }))
      )
    )

    const cta = el.querySelector<HTMLAnchorElement>("[data-sponsor-match-calculator] a")!
    expect(cta.getAttribute("href")).toBe("?amount=200000#ung-ho")

    // Choosing 500.000 ₫ updates the CTA href dynamically
    const fiveHundredBtn = [...el.querySelectorAll<HTMLButtonElement>('[role="group"] button')].find((b) =>
      b.textContent?.includes("500.000")
    )!
    act(() => {
      fiveHundredBtn.click()
    })
    expect(cta.getAttribute("href")).toBe("?amount=500000#ung-ho")

    const donateSection = el.querySelector<HTMLElement>("#ung-ho")!
    const scrollSpy = vi.fn()
    donateSection.scrollIntoView = scrollSpy
    const receivedAmounts: unknown[] = []
    const onPrefill = (event: Event) => {
      receivedAmounts.push((event as CustomEvent<{ amount?: unknown }>).detail?.amount)
    }
    window.addEventListener(PREFILL_DONATE_AMOUNT_EVENT, onPrefill)

    try {
      const clickEvent = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })
      act(() => {
        cta.dispatchEvent(clickEvent)
      })
      expect(clickEvent.defaultPrevented).toBe(true)
      expect(receivedAmounts).toEqual([500_000])
      expect(scrollSpy).toHaveBeenCalledTimes(1)
      expect(document.activeElement?.id).toBe("donate-amount")

      // Modified click (Cmd/Meta-click to open in new tab) keeps native browser link behavior
      const metaClick = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, metaKey: true })
      act(() => {
        cta.dispatchEvent(metaClick)
      })
      expect(metaClick.defaultPrevented).toBe(false)
      expect(receivedAmounts).toEqual([500_000])
    } finally {
      window.removeEventListener(PREFILL_DONATE_AMOUNT_EVENT, onPrefill)
    }
  })

  it("preserves ?ref= ambassador attribution across SSR, prop, and URL fallback (DOS/Give#810)", () => {
    expect(buildSponsorMatchDonateHref(200_000, "ab23cd45ef")).toBe("?amount=200000&ref=ab23cd45ef#ung-ho")
    expect(buildSponsorMatchDonateHref(200_000, " AB23CD45EF ")).toBe("?amount=200000&ref=ab23cd45ef#ung-ho")
    expect(buildSponsorMatchDonateHref(0, "ab23cd45ef")).toBe("?ref=ab23cd45ef#ung-ho")
    expect(buildSponsorMatchDonateHref(1_000_000_000_000, "ab23cd45ef")).toBe(
      "?amount=1000000000000&ref=ab23cd45ef#ung-ho"
    )
    expect(buildSponsorMatchDonateHref(200_000, null)).toBe("?amount=200000#ung-ho")
    expect(buildSponsorMatchDonateHref(200_000, "bad-ref!")).toBe("?amount=200000#ung-ho")

    // Pre-hydration SSR markup embeds validated ?ref= directly in href with zero hydration mismatch
    const ssrHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [matchFixture({ remaining_cap_vnd: 5_000_000 })],
        campaignSlug: SLUG,
        canDonate: true,
        ambassadorRef: "ab23cd45ef",
      })
    )
    expect(ssrHtml).toContain('href="?amount=200000&amp;ref=ab23cd45ef#ung-ho"')

    // Client interactions (preset tap, 13-digit custom input, clearing input) keep ?ref= intact
    const el = mount(
      createElement(SponsorMatchCard, {
        matches: [matchFixture({ remaining_cap_vnd: 5_000_000 })],
        campaignSlug: SLUG,
        canDonate: true,
        ambassadorRef: "ab23cd45ef",
      })
    )
    const cta = el.querySelector<HTMLAnchorElement>("[data-sponsor-match-calculator] a")!
    expect(cta.getAttribute("href")).toBe("?amount=200000&ref=ab23cd45ef#ung-ho")

    const fiveHundredBtn = [...el.querySelectorAll<HTMLButtonElement>('[role="group"] button')].find((b) =>
      b.textContent?.includes("500.000")
    )!
    act(() => {
      fiveHundredBtn.click()
    })
    expect(cta.getAttribute("href")).toBe("?amount=500000&ref=ab23cd45ef#ung-ho")

    const input = el.querySelector("#sponsor-match-calc-input") as HTMLInputElement
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set
    act(() => {
      nativeSetter?.call(input, "1000000000000")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(cta.getAttribute("href")).toBe("?amount=1000000000000&ref=ab23cd45ef#ung-ho")

    act(() => {
      nativeSetter?.call(input, "")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(cta.getAttribute("href")).toBe("?ref=ab23cd45ef#ung-ho")

    act(() => {
      root?.unmount()
    })
    root = null
    container?.remove()
    container = null

    // Standalone client mount without ambassadorRef prop reads active ?ref= from window.location.search
    window.history.replaceState(null, "", `/chien-dich/${SLUG}?ref=cd45ef67ab`)
    const urlFallbackEl = mount(
      createElement(SponsorMatchCard, {
        matches: [matchFixture({ remaining_cap_vnd: 5_000_000 })],
        campaignSlug: SLUG,
        canDonate: true,
      })
    )
    const urlFallbackCta = urlFallbackEl.querySelector<HTMLAnchorElement>("[data-sponsor-match-calculator] a")!
    expect(urlFallbackCta.getAttribute("href")).toBe("?amount=200000&ref=cd45ef67ab#ung-ho")

    act(() => {
      root?.unmount()
    })
    root = null
    container?.remove()
    container = null

    // Explicit ambassadorRef={null} from server (inactive/revoked code) overrides unverified URL ?ref=
    const rejectedRefEl = mount(
      createElement(SponsorMatchCard, {
        matches: [matchFixture({ remaining_cap_vnd: 5_000_000 })],
        campaignSlug: SLUG,
        canDonate: true,
        ambassadorRef: null,
      })
    )
    const rejectedRefCta = rejectedRefEl.querySelector<HTMLAnchorElement>("[data-sponsor-match-calculator] a")!
    expect(rejectedRefCta.getAttribute("href")).toBe("?amount=200000#ung-ho")
  })
})
