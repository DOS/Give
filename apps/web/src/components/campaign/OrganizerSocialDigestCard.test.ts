// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus } from "@/lib/campaigns"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { OrganizerSocialDigestCard } from "./OrganizerSocialDigestCard"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_TAILWIND_PALETTE_REGEX =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
let initialHref: string

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  initialHref = window.location.href
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.href = initialHref
  vi.restoreAllMocks()
  restorePolyfills()
})

describe("OrganizerSocialDigestCard (Give v104E — DOS/Give#1428)", () => {
  it("renders collapsed <details> by default, toggles Zalo vs Facebook cleanly, and copies exact digest in 1 click", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(OrganizerSocialDigestCard, {
          title: "Xây điểm trường mầm non Bản Mây - LH 0912345678",
          slug: "xay-truong-ban-may",
          type: "give",
          status: "live",
          raisedVnd: 125_500_000,
          goalVnd: 250_000_000,
          supportersCount: 142,
          disbursedVnd: 45_000_000,
          origin: "https://give.vn",
        })
      )
    })

    const details = container.querySelector<HTMLDetailsElement>("details[data-organizer-social-digest]")!
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    expect(details.querySelector("summary")?.textContent).toContain("Chép bản tin tiến độ cho Zalo / Facebook")

    // Expand progressive disclosure
    details.open = true

    const zaloBtn = details.querySelector<HTMLButtonElement>('[data-digest-style-btn="zalo"]')!
    const facebookBtn = details.querySelector<HTMLButtonElement>('[data-digest-style-btn="facebook"]')!
    const preview = details.querySelector<HTMLTextAreaElement>("[data-digest-preview]")!
    const copyBtn = details.querySelector<HTMLButtonElement>("[data-digest-copy-wrap] button")!

    expect(zaloBtn.getAttribute("aria-pressed")).toBe("true")
    expect(facebookBtn.getAttribute("aria-pressed")).toBe("false")
    expect(preview.readOnly).toBe(true)
    expect(preview.value).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(preview.value).toContain("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
    expect(preview.value).not.toContain("0912345678")
    expect(detectTextPiiKinds(preview.value)).toEqual([])

    // Copy Zalo digest
    await act(async () => {
      copyBtn.click()
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenLastCalledWith(preview.value)

    // Switch to Facebook style
    act(() => {
      facebookBtn.click()
    })
    expect(zaloBtn.getAttribute("aria-pressed")).toBe("false")
    expect(facebookBtn.getAttribute("aria-pressed")).toBe("true")
    expect(details.getAttribute("data-digest-style")).toBe("facebook")
    expect(preview.value).toContain("Đã nhận đối chiếu sao kê ngân hàng:")
    expect(preview.value).toContain("Xem chi tiết chiến dịch: https://give.vn/chien-dich/xay-truong-ban-may")
    expect(detectTextPiiKinds(preview.value)).toEqual([])

    // Copy Facebook digest
    await act(async () => {
      copyBtn.click()
    })
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(writeText).toHaveBeenLastCalledWith(preview.value)

    // Semantic tokens only, min-h-11 touch targets, zero nested .card .card, zero .btn-primary
    expect(container.innerHTML).not.toMatch(RAW_TAILWIND_PALETTE_REGEX)
    expect(container.querySelectorAll(".card")).toHaveLength(0)
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(copyBtn.className).toContain("min-h-11")
    expect(zaloBtn.className).toContain("min-h-11")
    expect(facebookBtn.className).toContain("min-h-11")
  })

  it("renders null for draft/pending/rejected/cancelled/suspended/failed campaigns and preserves #264 co-organizer mode without totals", () => {
    const hiddenStatuses: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "failed",
      "suspended",
      "cancelled",
    ]
    for (const status of hiddenStatuses) {
      act(() => {
        root.render(
          createElement(OrganizerSocialDigestCard, {
            title: "Chiến dịch thử nghiệm",
            slug: "chien-dich-thu-nghiem",
            type: "give",
            status,
          })
        )
      })
      expect(container.querySelector("[data-organizer-social-digest]"), status).toBeNull()
    }

    // Co-organizer view on live campaign without private financial totals
    act(() => {
      root.render(
        createElement(OrganizerSocialDigestCard, {
          title: "Chiến dịch cộng đồng",
          slug: "chien-dich-cong-dong",
          type: "give",
          status: "live",
          raisedVnd: null,
          goalVnd: 100_000_000,
          supportersCount: null,
          disbursedVnd: null,
          isCoOrganizer: true,
          origin: "https://give-git-dev-metados.vercel.app",
        })
      )
    })

    const card = container.querySelector("[data-organizer-social-digest]")!
    expect(card).not.toBeNull()
    expect(card.querySelector("[data-digest-co-organizer-badge]")?.textContent?.trim()).toBe("Đồng tổ chức")
    const preview = card.querySelector<HTMLTextAreaElement>("[data-digest-preview]")!
    expect(preview.value).not.toMatch(/(?<!\d)0[\s\u00a0]₫/)
    expect(preview.value).not.toContain("vercel.app")
    expect(preview.value).toContain("https://give.vn/chien-dich/chien-dich-cong-dong/sao-ke")
    expect(detectTextPiiKinds(preview.value)).toEqual([])
  })
})
