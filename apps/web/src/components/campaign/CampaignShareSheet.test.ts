// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"
import type { CampaignPosterData } from "@/lib/viral-sharing"

import { CampaignShareSheet, CampaignShareSheetTrigger } from "./CampaignShareSheet"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const POSTER_FIXTURE: CampaignPosterData = {
  campaignId: "11111111-1111-4111-8111-111111111111",
  slug: "xay-truong-ban-may",
  path: "/chien-dich/xay-truong-ban-may",
  origin: "https://give.vn",
  type: "give",
  typeBadge: "Từ thiện",
  title: "Xây trường Bản Mây",
  organizerName: "Quỹ Bản Mây",
  organizerVerified: true,
  raisedLabel: "Đã nhận",
  raisedText: "45.000.000 ₫",
  goalText: "Mục tiêu 100.000.000 ₫",
  percent: 45,
  showProgressBar: true,
  verifiedStatementBadge: null,
  vietQr: null,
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

describe("CampaignShareSheet (DOS/Give#1032)", () => {
  it("renders a single calm 'Chia sẻ' trigger and opens a unified Bottom Sheet / Dialog containing ShareButtons, QR Poster, Ambassador Link, and Embed Widget", () => {
    act(() => {
      root.render(
        createElement(CampaignShareSheet, {
          slug: "xay-truong-ban-may",
          title: "Xây trường Bản Mây",
          path: "/chien-dich/xay-truong-ban-may",
          origin: "https://give.vn",
          campaignId: "11111111-1111-4111-8111-111111111111",
          ambassadorRef: "ab23cd45ef",
          posterData: POSTER_FIXTURE,
          showEmbed: true,
          ambassador: {
            eligible: true,
            signedIn: false,
            loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong-ban-may%3Fref%3Dab23cd45ef",
          },
        })
      )
    })

    // Closed by default: only the single Chia sẻ button is rendered inline
    const trigger = container.querySelector<HTMLButtonElement>("[data-campaign-share-trigger]")!
    expect(trigger).not.toBeNull()
    expect(trigger.textContent?.trim()).toBe("Chia sẻ")
    expect(document.body.querySelector("[data-campaign-share-sheet]")).toBeNull()

    // Open unified Share Sheet
    act(() => {
      trigger.click()
    })

    const sheet = document.body.querySelector("[data-campaign-share-sheet]")!
    expect(sheet).not.toBeNull()
    expect(sheet.className).toContain("max-sm:max-h-[88dvh]")
    expect(sheet.querySelector('[data-share-action="copy"]')).not.toBeNull()
    expect(sheet.querySelector('[data-share-action="zalo"]')).not.toBeNull()
    expect(sheet.querySelector('[data-share-action="facebook"]')).not.toBeNull()
    expect(sheet.textContent).toContain("Tải poster QR")
    expect(sheet.textContent).toContain("Tạo link kêu gọi giúp chiến dịch")
    expect(sheet.textContent).toContain("Nhúng vào website / báo chí")
    // Zero nested bordered .card inside Dialog
    expect(sheet.querySelector(".card")).toBeNull()

    // Close sheet cleanly
    const closeBtn = sheet.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
    act(() => {
      closeBtn.click()
    })
    expect(document.body.querySelector("[data-campaign-share-sheet]")).toBeNull()
  })

  it("opens the same CampaignShareSheet when clicking the compact MobileActionBar trigger", () => {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(CampaignShareSheet, {
            slug: "xay-truong-ban-may",
            title: "Xây trường Bản Mây",
            path: "/chien-dich/xay-truong-ban-may",
            origin: "https://give.vn",
            showEmbed: false,
          }),
          createElement(CampaignShareSheetTrigger)
        )
      )
    })

    const compactTrigger = container.querySelector<HTMLButtonElement>("[data-campaign-share-compact-trigger]")!
    expect(compactTrigger).not.toBeNull()
    expect(compactTrigger.getAttribute("aria-label")).toBe("Chia sẻ")

    act(() => {
      compactTrigger.click()
    })
    const sheet = document.body.querySelector("[data-campaign-share-sheet]")!
    expect(sheet).not.toBeNull()
    expect(sheet.textContent).not.toContain("Tải poster QR")
    expect(sheet.textContent).not.toContain("Nhúng vào website / báo chí")
  })
})
