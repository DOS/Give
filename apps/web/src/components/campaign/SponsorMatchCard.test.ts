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
    ends_at: "2099-12-31T00:00:00.000Z",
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

function unmountCurrent() {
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
}

afterEach(() => {
  unmountCurrent()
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

    unmountCurrent()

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

    unmountCurrent()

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

  it("renders neutral cap-exhausted badge and hides calculator/CTA when active round has remaining_cap_vnd <= 0 (DOS/Give#944)", () => {
    for (const remainingCap of [0, -100_000]) {
      const html = renderToStaticMarkup(
        createElement(SponsorMatchCard, {
          matches: [
            matchFixture({
              status: "active",
              match_cap_vnd: 50_000_000,
              eligible_community_vnd: 50_000_000,
              matched_commitment_vnd: 50_000_000,
              remaining_cap_vnd: remainingCap,
            }),
          ],
          campaignSlug: SLUG,
          canDonate: true,
        })
      ).replace(/\u00a0/g, " ")
      const doc = new DOMParser().parseFromString(html, "text/html")

      const badge = doc.querySelector("[data-sponsor-status-badge]")
      expect(badge?.textContent?.trim()).toBe("Đã chạm trần đối ứng")
      expect(badge?.className).toContain("bg-surface")
      expect(badge?.className).toContain("text-muted")
      expect(badge?.className).not.toContain("bg-primary-soft")

      expect(doc.body.textContent).not.toContain("Đang tài trợ đối ứng 1:1")
      expect(doc.body.textContent).not.toContain("Đang mở đối ứng")
      expect(doc.body.textContent).not.toContain("Ủng hộ ngay để kích hoạt đối ứng")
      expect(doc.querySelector("[data-sponsor-match-calculator]")).toBeNull()
      expect(doc.querySelector("[data-sponsor-verified-badge]")).toBeNull()
      expect(doc.querySelector("[data-sponsor-cap-exhausted-note]")?.textContent).toContain("đã chạm trần hạn mức")
      expect(doc.querySelector("[data-sponsor-cap-exhausted-note]")?.textContent).toContain("0 ₫")
      expect(doc.querySelector("[data-sponsor-zero-custody-disclosure]")?.textContent).toContain(
        SPONSOR_ZERO_CUSTODY_DISCLOSURE
      )
      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
      )
    }
  })

  it("renders warning 'Chờ đối soát' badge and matched_commitment_vnd for unreconciled fulfilled rounds with verified_amount_vnd === null (DOS/Give#944)", () => {
    const html = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [
          matchFixture({
            status: "fulfilled",
            match_cap_vnd: 30_000_000,
            eligible_community_vnd: 15_000_000,
            matched_commitment_vnd: 15_000_000,
            remaining_cap_vnd: 15_000_000,
            verified_amount_vnd: null,
            fulfilled_at: "2026-12-05T10:00:00.000Z",
            settlement_booked_at: null,
          }),
        ],
        campaignSlug: SLUG,
        canDonate: true,
      })
    ).replace(/\u00a0/g, " ")
    const doc = new DOMParser().parseFromString(html, "text/html")

    const badge = doc.querySelector("[data-sponsor-status-badge]")
    expect(badge?.textContent?.trim()).toBe("Chờ đối soát")
    expect(badge?.className).toContain("bg-warning-soft")
    expect(badge?.className).toContain("text-warning")

    expect(doc.querySelector("[data-sponsor-verified-badge]")).toBeNull()
    expect(doc.querySelector("[data-sponsor-match-fulfilled]")).toBeNull()
    expect(doc.querySelector("[data-sponsor-match-calculator]")).toBeNull()
    expect(doc.body.textContent).not.toContain("Đã đối soát sao kê ngân hàng")
    expect(doc.body.textContent).not.toContain("Số tiền thực chuyển qua sao kê")
    expect(doc.body.textContent).toContain("15.000.000 ₫")
    expect(doc.body.textContent).toContain("Chờ khớp sao kê")
    expect(doc.querySelector("[data-sponsor-awaiting-reconciliation-note]")?.textContent).toContain("15.000.000 ₫")
    expect(doc.querySelector("[data-sponsor-zero-custody-disclosure]")?.textContent).toContain(
      SPONSOR_ZERO_CUSTODY_DISCLOSURE
    )
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })

  it("handles mixed [exhaustedActive, openActive] plus unreconciled fulfilled in others list truthfully (DOS/Give#944)", () => {
    const html = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [
          matchFixture({
            id: "exhausted-round",
            sponsor_name: "Công ty Đợt Một Hết Trần",
            status: "active",
            match_cap_vnd: 40_000_000,
            eligible_community_vnd: 40_000_000,
            matched_commitment_vnd: 40_000_000,
            remaining_cap_vnd: 0,
          }),
          matchFixture({
            id: "open-round",
            sponsor_name: "Tập đoàn Đợt Hai Đang Mở",
            status: "active",
            match_cap_vnd: 30_000_000,
            eligible_community_vnd: 10_000_000,
            matched_commitment_vnd: 10_000_000,
            remaining_cap_vnd: 20_000_000,
          }),
          matchFixture({
            id: "unreconciled-round",
            sponsor_name: "Quỹ Chờ Đối Soát",
            status: "fulfilled",
            match_cap_vnd: 25_000_000,
            eligible_community_vnd: 18_000_000,
            matched_commitment_vnd: 18_000_000,
            remaining_cap_vnd: 7_000_000,
            verified_amount_vnd: null,
          }),
        ],
        campaignSlug: SLUG,
        canDonate: true,
      })
    ).replace(/\u00a0/g, " ")
    const doc = new DOMParser().parseFromString(html, "text/html")

    // Primary picks open active round with live calculator
    expect(doc.querySelector("#sponsor-match-heading")?.textContent).toBe("Tập đoàn Đợt Hai Đang Mở")
    expect(doc.querySelector("[data-sponsor-status-badge]")?.textContent?.trim()).toBe("Đang tài trợ đối ứng 1:1")
    expect(doc.querySelector("[data-sponsor-match-calculator]")).not.toBeNull()

    // Exhausted active secondary row shows neutral "Đã chạm trần đối ứng" (never "Đang mở đối ứng")
    const exhaustedRow = doc.querySelector('[data-sponsor-other-round="exhausted-round"]')
    expect(exhaustedRow).not.toBeNull()
    const exhaustedBadge = exhaustedRow?.querySelector("[data-sponsor-other-badge]")
    expect(exhaustedBadge?.textContent?.trim()).toBe("Đã chạm trần đối ứng")
    expect(exhaustedBadge?.className).toContain("bg-surface")
    expect(exhaustedBadge?.className).toContain("text-muted")
    expect(exhaustedBadge?.className).toContain("border-border")
    expect(exhaustedRow?.textContent).toContain("40.000.000 ₫")
    expect(exhaustedRow?.textContent).not.toContain("Đang mở đối ứng")
    expect(exhaustedRow?.querySelector('a[href*="/sao-ke"]')).toBeNull()

    // Unreconciled fulfilled secondary row shows warning "Chờ đối soát" with matched_commitment_vnd and no statement link
    const unreconciledRow = doc.querySelector('[data-sponsor-other-round="unreconciled-round"]')
    expect(unreconciledRow).not.toBeNull()
    const unreconciledBadge = unreconciledRow?.querySelector("[data-sponsor-other-badge]")
    expect(unreconciledBadge?.textContent?.trim()).toBe("Chờ đối soát")
    expect(unreconciledBadge?.className).toContain("bg-warning-soft")
    expect(unreconciledBadge?.className).toContain("text-warning")
    expect(unreconciledRow?.textContent).toContain("18.000.000 ₫")
    expect(unreconciledRow?.textContent).not.toContain("Đã đối soát")
    expect(unreconciledRow?.textContent).not.toContain("Thực chuyển sao kê")
    expect(unreconciledRow?.querySelector('a[href*="/sao-ke"]')).toBeNull()

    // No reconciled round exists at all -> non-double-count verified note must NOT appear
    expect(doc.body.textContent).not.toContain(SPONSOR_VERIFIED_NON_DOUBLE_COUNT_NOTE)
  })

  it("shows zero-custody disclosure in others footer when primary is reconciled fulfilled and secondary is unreconciled fulfilled (DOS/Give#944)", () => {
    const html = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [
          matchFixture({
            id: "reconciled-primary",
            sponsor_name: "Tập đoàn Đã Đối Soát",
            status: "fulfilled",
            match_cap_vnd: 50_000_000,
            verified_amount_vnd: 50_000_000,
            remaining_cap_vnd: 0,
            settlement_booked_at: "2026-12-01T08:00:00.000Z",
          }),
          matchFixture({
            id: "unreconciled-secondary",
            sponsor_name: "Quỹ Chờ Khớp Sao Kê",
            status: "fulfilled",
            match_cap_vnd: 20_000_000,
            matched_commitment_vnd: 12_000_000,
            remaining_cap_vnd: 8_000_000,
            verified_amount_vnd: null,
          }),
        ],
        campaignSlug: SLUG,
      })
    ).replace(/\u00a0/g, " ")

    expect(html).toContain("data-sponsor-verified-badge")
    expect(html).toContain(SPONSOR_VERIFIED_NON_DOUBLE_COUNT_NOTE)
    expect(html).toContain(SPONSOR_ZERO_CUSTODY_DISCLOSURE)
    expect(html).toContain("12.000.000 ₫")
  })

  it("wraps long primary verified and status badges cleanly inside min-w-0 flex containers on narrow phones (DOS/Give#1324)", () => {
    const verifiedHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [
          matchFixture({
            id: "reconciled-wrap",
            status: "fulfilled",
            match_cap_vnd: 50_000_000,
            verified_amount_vnd: 50_000_000,
            remaining_cap_vnd: 0,
            settlement_booked_at: "2026-12-01T08:00:00.000Z",
          }),
        ],
        campaignSlug: SLUG,
      })
    )
    const verifiedDoc = new DOMParser().parseFromString(verifiedHtml, "text/html")
    const verifiedWrap = verifiedDoc.querySelector("[data-sponsor-verified-badge]")!
    expect(verifiedWrap).not.toBeNull()
    expect(verifiedWrap.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-w-0", "max-w-full"]))
    expect(verifiedWrap.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    const verifiedBadge = verifiedWrap.querySelector("span")!
    expect(verifiedBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(verifiedBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const pendingHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [
          matchFixture({
            id: "pending-transfer-wrap",
            status: "closed_pending_transfer",
            match_cap_vnd: 50_000_000,
            matched_commitment_vnd: 50_000_000,
            remaining_cap_vnd: 0,
            verified_amount_vnd: null,
          }),
        ],
        campaignSlug: SLUG,
      })
    )
    const pendingDoc = new DOMParser().parseFromString(pendingHtml, "text/html")
    const statusBadge = pendingDoc.querySelector("[data-sponsor-status-badge]")!
    expect(statusBadge).not.toBeNull()
    expect(statusBadge.textContent).toContain("Đã chốt đợt · chờ doanh nghiệp chuyển khoản")
    expect(statusBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(statusBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(statusBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const multiRoundHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [
          matchFixture({ id: "round-active", status: "active" }),
          matchFixture({
            id: "round-other-pending",
            sponsor_name: "Công ty Đồng Hành 2",
            status: "closed_pending_transfer",
            match_cap_vnd: 20_000_000,
            matched_commitment_vnd: 20_000_000,
            remaining_cap_vnd: 0,
            verified_amount_vnd: null,
          }),
        ],
        campaignSlug: SLUG,
      })
    )
    const multiDoc = new DOMParser().parseFromString(multiRoundHtml, "text/html")
    const otherBadge = multiDoc.querySelector("[data-sponsor-other-badge]")!
    expect(otherBadge).not.toBeNull()
    expect(otherBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(otherBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(otherBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
  })

  it("hides calculator and donate CTA for expired and not-yet-started active rounds while keeping exact ends_at open (DOS/Give#1410)", () => {
    const startsAt = "2026-01-01T00:00:00.000Z"
    const endsAt = "2026-01-31T23:59:59.000Z"
    const endsAtMs = Date.parse(endsAt)
    const boundedRound = matchFixture({
      id: "round-window",
      starts_at: startsAt,
      ends_at: endsAt,
      status: "active",
      remaining_cap_vnd: 30_000_000,
    })

    // 1. After ends_at -> neutral "Đã hết thời gian đối ứng", no calculator, no donate CTA
    const expiredHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [boundedRound],
        campaignSlug: SLUG,
        canDonate: true,
        nowMs: endsAtMs + 1,
      })
    )
    const expiredDoc = new DOMParser().parseFromString(expiredHtml, "text/html")
    const expiredBadge = expiredDoc.querySelector("[data-sponsor-status-badge]")
    expect(expiredBadge?.textContent?.trim()).toBe("Đã hết thời gian đối ứng")
    expect(expiredBadge?.className).toContain("bg-surface")
    expect(expiredBadge?.className).not.toContain("bg-primary-soft")
    expect(expiredDoc.querySelector("[data-sponsor-match-calculator]")).toBeNull()
    expect(expiredHtml).not.toContain("Ủng hộ ngay để kích hoạt đối ứng")
    expect(expiredDoc.querySelector("[data-sponsor-window-ended-note]")?.textContent).toContain(
      "đã hết thời gian áp dụng"
    )
    expect(expiredDoc.querySelector("[data-sponsor-zero-custody-disclosure]")).not.toBeNull()

    // 2. Before starts_at -> info "Sắp mở đối ứng" showing start date, no calculator, no donate CTA
    const notStartedHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [boundedRound],
        campaignSlug: SLUG,
        canDonate: true,
        nowMs: Date.parse(startsAt) - 1,
      })
    )
    const notStartedDoc = new DOMParser().parseFromString(notStartedHtml, "text/html")
    const notStartedBadge = notStartedDoc.querySelector("[data-sponsor-status-badge]")
    expect(notStartedBadge?.textContent?.trim()).toBe("Sắp mở đối ứng")
    expect(notStartedBadge?.className).not.toContain("bg-primary-soft")
    expect(notStartedDoc.querySelector("[data-sponsor-match-calculator]")).toBeNull()
    expect(notStartedHtml).not.toContain("Ủng hộ ngay để kích hoạt đối ứng")
    expect(notStartedDoc.querySelector("[data-sponsor-window-not-started-note]")?.textContent).toContain("01/01/2026")

    // 3. Exactly at ends_at -> STILL open (matching SQL <= p_ends_at)
    const exactEndHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [boundedRound],
        campaignSlug: SLUG,
        canDonate: true,
        nowMs: endsAtMs,
      })
    )
    const exactEndDoc = new DOMParser().parseFromString(exactEndHtml, "text/html")
    expect(exactEndDoc.querySelector("[data-sponsor-status-badge]")?.textContent?.trim()).toBe(
      "Đang tài trợ đối ứng 1:1"
    )
    expect(exactEndDoc.querySelector("[data-sponsor-match-calculator]")).not.toBeNull()
    expect(exactEndHtml).toContain("Ủng hộ ngay để kích hoạt đối ứng")

    // 4. ends_at = null after starts_at -> STILL open
    const unboundedHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [{ ...boundedRound, ends_at: null }],
        campaignSlug: SLUG,
        canDonate: true,
        nowMs: Date.parse("2027-06-01T00:00:00.000Z"),
      })
    )
    expect(unboundedHtml).toContain("Đang tài trợ đối ứng 1:1")
    expect(unboundedHtml).toContain("Ủng hộ ngay để kích hoạt đối ứng")

    // 5. Mixed expired + scheduled + open -> open wins as primary; expired & scheduled others are honestly labeled
    const openRound = matchFixture({
      id: "round-open-2",
      sponsor_name: "Tập đoàn Đang Mở",
      starts_at: "2026-02-01T00:00:00.000Z",
      ends_at: "2026-02-28T23:59:59.000Z",
      remaining_cap_vnd: 12_000_000,
    })
    const futureRound = matchFixture({
      id: "round-future-3",
      sponsor_name: "Quỹ Sắp Mở",
      starts_at: "2026-03-01T00:00:00.000Z",
      ends_at: null,
      remaining_cap_vnd: 18_000_000,
    })
    const mixedHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [boundedRound, futureRound, openRound],
        campaignSlug: SLUG,
        canDonate: true,
        nowMs: Date.parse("2026-02-10T00:00:00.000Z"),
      })
    )
    const mixedDoc = new DOMParser().parseFromString(mixedHtml, "text/html")
    expect(mixedDoc.querySelector("#sponsor-match-heading")?.textContent?.trim()).toBe("Tập đoàn Đang Mở")
    expect(mixedDoc.querySelector("[data-sponsor-match-calculator]")).not.toBeNull()

    const expiredOther = mixedDoc.querySelector('[data-sponsor-other-round="round-window"]')
    expect(expiredOther?.querySelector("[data-sponsor-other-badge]")?.textContent?.trim()).toBe(
      "Đã hết thời gian đối ứng"
    )
    expect(expiredOther?.textContent).not.toContain("Đang mở đối ứng")

    const futureOther = mixedDoc.querySelector('[data-sponsor-other-round="round-future-3"]')
    expect(futureOther?.querySelector("[data-sponsor-other-badge]")?.textContent?.trim()).toBe("Sắp mở đối ứng")
    expect(futureOther?.textContent).not.toContain("Đang mở đối ứng")

    // 6. Malformed starts_at / ends_at fails closed without throwing RangeError
    const malformedHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [matchFixture({ id: "round-bad-date", starts_at: "not-a-date", ends_at: "also-bad" })],
        campaignSlug: SLUG,
        canDonate: true,
        nowMs: endsAtMs,
      })
    )
    const malformedDoc = new DOMParser().parseFromString(malformedHtml, "text/html")
    expect(malformedDoc.querySelector("[data-sponsor-status-badge]")?.textContent?.trim()).toBe(
      "Đã hết thời gian đối ứng"
    )
    expect(malformedDoc.querySelector("[data-sponsor-match-calculator]")).toBeNull()
    expect(malformedHtml).not.toContain("Ủng hộ ngay để kích hoạt đối ứng")
  })

  it("hides remaining cap and never labels unknown remaining_cap_known=false rounds as exhausted (DOS/Give#1424)", () => {
    const unknownPrimary = matchFixture({
      id: "round-unknown-primary",
      sponsor_name: "Quỹ Chưa Rõ Hạn Mức Còn Lại",
      status: "active",
      match_cap_vnd: 50_000_000,
      eligible_community_vnd: 10_000_000,
      matched_commitment_vnd: 10_000_000,
      remaining_cap_vnd: 0,
      remaining_cap_known: false,
      starts_at: "2026-01-01T00:00:00.000Z",
      ends_at: "2099-12-31T23:59:59.000Z",
    })

    const primaryHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [unknownPrimary],
        campaignSlug: SLUG,
        canDonate: true,
        nowMs: Date.parse("2026-06-01T00:00:00.000Z"),
      })
    ).replace(/\u00a0/g, " ")
    const primaryDoc = new DOMParser().parseFromString(primaryHtml, "text/html")

    // Must never display exhausted badge/copy or "0 ₫" remaining cap, while still failing closed on the calculator
    expect(primaryDoc.querySelector("[data-sponsor-status-badge]")?.textContent?.trim()).toBe(
      "Đang tài trợ đối ứng 1:1"
    )
    expect(primaryHtml).not.toContain("Đã chạm trần đối ứng")
    expect(primaryHtml).not.toContain("Đã chạm trần cam kết đối ứng")
    expect(primaryHtml).not.toContain("Hạn mức đối ứng còn lại")
    expect(primaryHtml).not.toContain("còn lại 0 ₫")
    expect(primaryDoc.querySelector("[data-sponsor-cap-exhausted-note]")).toBeNull()
    expect(primaryDoc.querySelector("[data-sponsor-match-calculator]")).toBeNull()
    expect(primaryDoc.querySelector("[data-sponsor-zero-custody-disclosure]")).not.toBeNull()

    // Secondary round with remaining_cap_known=false also avoids "Đã chạm trần đối ứng" and "còn lại 0 ₫"
    const openPrimary = matchFixture({
      id: "round-open-primary",
      sponsor_name: "Công ty Đang Mở",
      status: "active",
      match_cap_vnd: 30_000_000,
      remaining_cap_vnd: 20_000_000,
      starts_at: "2026-01-01T00:00:00.000Z",
      ends_at: "2099-12-31T23:59:59.000Z",
    })
    const unknownOther = matchFixture({
      id: "round-unknown-other",
      sponsor_name: "Quỹ Phụ Chưa Rõ Hạn Mức",
      status: "active",
      match_cap_vnd: 40_000_000,
      matched_commitment_vnd: 15_000_000,
      remaining_cap_vnd: 0,
      remaining_cap_known: false,
      starts_at: "2026-01-01T00:00:00.000Z",
      ends_at: "2099-12-31T23:59:59.000Z",
    })
    const multiHtml = renderToStaticMarkup(
      createElement(SponsorMatchCard, {
        matches: [openPrimary, unknownOther],
        campaignSlug: SLUG,
        canDonate: true,
        nowMs: Date.parse("2026-06-01T00:00:00.000Z"),
      })
    ).replace(/\u00a0/g, " ")
    const multiDoc = new DOMParser().parseFromString(multiHtml, "text/html")
    const otherRow = multiDoc.querySelector('[data-sponsor-other-round="round-unknown-other"]')
    expect(otherRow).not.toBeNull()
    expect(otherRow?.querySelector("[data-sponsor-other-badge]")?.textContent?.trim()).toBe("Đang mở đối ứng")
    expect(otherRow?.textContent).not.toContain("Đã chạm trần đối ứng")
    expect(otherRow?.textContent).not.toContain("còn lại 0 ₫")
    expect(otherRow?.textContent).toContain("Cam kết tạm tính:")
  })
})
