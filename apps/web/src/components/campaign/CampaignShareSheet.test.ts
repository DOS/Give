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
    for (const [action, prefix, label] of [
      ["telegram", "https://t.me/share/url?url=", "Chia sẻ qua Telegram (mở thẻ mới)"],
      ["threads", "https://www.threads.net/intent/post?text=", "Chia sẻ qua Threads (mở thẻ mới)"],
      ["linkedin", "https://www.linkedin.com/sharing/share-offsite/?url=", "Chia sẻ qua LinkedIn (mở thẻ mới)"],
    ] as const) {
      const link = sheet.querySelector<HTMLAnchorElement>(`[data-share-action="${action}"]`)!
      expect(link).not.toBeNull()
      expect(link.getAttribute("href")?.startsWith(prefix)).toBe(true)
      expect(link.getAttribute("target")).toBe("_blank")
      expect(link.getAttribute("rel")).toBe("noopener noreferrer")
      expect(link.getAttribute("aria-label")).toBe(label)
      expect(link.className).toContain("min-h-11")
    }
    const captionBtn = sheet.querySelector<HTMLButtonElement>('[data-share-action="campaign-caption"]')
    expect(captionBtn).not.toBeNull()
    expect(captionBtn?.textContent?.trim()).toBe("Chép lời mời Zalo / FB")
    expect(captionBtn?.className).toContain("min-h-11")
    expect(captionBtn?.className).toContain("print:hidden")
    expect(captionBtn?.className).not.toContain("btn-primary")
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
    expect(sheet.querySelector("[data-campaign-share-csr-link]")).toBeNull()

    // Explicit campaignCaption={null} (e.g. pre-launch teaser) suppresses the live invite caption button cleanly.
    act(() => {
      root.render(
        createElement(CampaignShareSheet, {
          slug: "xay-truong-ban-may",
          title: "Xây trường Bản Mây",
          path: "/chien-dich/xay-truong-ban-may",
          origin: "https://give.vn",
          campaignCaption: null,
          showEmbed: false,
        })
      )
    })
    const activeSheet = document.body.querySelector("[data-campaign-share-sheet]")!
    expect(activeSheet.querySelector('[data-share-action="campaign-caption"]')).toBeNull()
  })

  it("renders a quiet 'Mời doanh nghiệp tài trợ 1:1' link for valid /de-xuat-csr hrefs and ignores unsafe or absent hrefs (DOS/Give#1053)", () => {
    const validHref = "/de-xuat-csr?cap=50000000&goal=100000000&ratio=1%3A1&title=X%C3%A2y+tr%C6%B0%E1%BB%9Dng&days=30"
    act(() => {
      root.render(
        createElement(CampaignShareSheet, {
          slug: "xay-truong-ban-may",
          title: "Xây trường Bản Mây",
          path: "/chien-dich/xay-truong-ban-may",
          origin: "https://give.vn",
          csrProposalHref: validHref,
        })
      )
    })

    const trigger = container.querySelector<HTMLButtonElement>("[data-campaign-share-trigger]")!
    act(() => {
      trigger.click()
    })

    const sheet = document.body.querySelector("[data-campaign-share-sheet]")!
    const csrLink = sheet.querySelector<HTMLAnchorElement>("[data-campaign-share-csr-link]")
    expect(csrLink).not.toBeNull()
    expect(csrLink?.getAttribute("href")).toBe(validHref)
    expect(csrLink?.textContent?.trim()).toBe("Mời doanh nghiệp tài trợ 1:1")
    expect(csrLink?.className).toContain("link")
    expect(csrLink?.className).toContain("min-h-11")
    expect(csrLink?.className).not.toContain("btn-primary")
    expect(sheet.querySelector(".card")).toBeNull()
    expect(sheet.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )

    // Rejects external or unsafe hrefs defensively
    for (const unsafeHref of ["https://evil.example/de-xuat-csr", "javascript:alert(1)", "/other?x=1", null]) {
      act(() => {
        root.render(
          createElement(CampaignShareSheet, {
            slug: "xay-truong-ban-may",
            title: "Xây trường Bản Mây",
            path: "/chien-dich/xay-truong-ban-may",
            origin: "https://give.vn",
            csrProposalHref: unsafeHref,
          })
        )
      })
      const activeSheet = document.body.querySelector("[data-campaign-share-sheet]")!
      expect(activeSheet.querySelector("[data-campaign-share-csr-link]")).toBeNull()
    }
  })

  it("omits the percentage from the poster-derived invite caption when the progress bar is hidden (DOS/Give#1482)", async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    })
    for (const showProgressBar of [true, false]) {
      act(() => {
        root.render(
          createElement(CampaignShareSheet, {
            key: String(showProgressBar),
            slug: POSTER_FIXTURE.slug,
            title: POSTER_FIXTURE.title,
            path: POSTER_FIXTURE.path,
            origin: "https://give.vn",
            posterData: { ...POSTER_FIXTURE, raisedVnd: 45_000_000, goalVnd: 100_000_000, showProgressBar },
          })
        )
      })
      act(() => container.querySelector<HTMLButtonElement>("[data-campaign-share-trigger]")!.click())
      await act(async () => {
        document.body.querySelector<HTMLButtonElement>('[data-share-action="campaign-caption"]')!.click()
      })
    }
    expect(copied).toHaveLength(2)
    expect(copied[0]).toContain("· 45%)")
    expect(copied[1]).toContain("mục tiêu 100.000.000 ₫)")
    expect(copied[1]).not.toContain("45%")
  })

  it("renders group-buy invite booster for live back campaigns and switches Zalo/Telegram/Messenger copy cleanly (DOS/Give#1812)", async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    })

    act(() => {
      root.render(
        createElement(CampaignShareSheet, {
          slug: "ban-phim-co-viet",
          title: "Bàn phím cơ Việt",
          path: "/chien-dich/ban-phim-co-viet",
          origin: "https://give.vn",
          ambassadorRef: "ab23cd45ef",
          groupBuy: {
            title: "Bàn phím cơ Việt",
            slug: "ban-phim-co-viet",
            campaignType: "back",
            earlyBirdAvailable: true,
          },
        })
      )
    })

    act(() => container.querySelector<HTMLButtonElement>("[data-campaign-share-trigger]")!.click())
    const sheet = document.body.querySelector("[data-campaign-share-sheet]")!
    const groupBuySection = sheet.querySelector("[data-campaign-share-group-buy]")!
    expect(groupBuySection).not.toBeNull()
    expect(groupBuySection.textContent).toContain("Rủ bạn góp chung (Gom đơn nhóm)")
    expect(groupBuySection.querySelector(".card")).toBeNull()
    expect(groupBuySection.textContent).not.toContain("\u2014")
    // Existing Zalo/Facebook share-intent row stays intact alongside Telegram/Threads/LinkedIn intents (#1806)
    expect(sheet.querySelector('[data-share-action="zalo"]')).not.toBeNull()
    expect(sheet.querySelector('[data-share-action="facebook"]')).not.toBeNull()
    expect(sheet.querySelector('[data-share-action="telegram"]')?.getAttribute("href")).toContain(
      "https://t.me/share/url?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fban-phim-co-viet"
    )
    expect(sheet.querySelector('[data-share-action="threads"]')?.getAttribute("href")).toContain(
      "https://www.threads.net/intent/post?text="
    )
    expect(sheet.querySelector('[data-share-action="linkedin"]')?.getAttribute("href")).toBe(
      "https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fban-phim-co-viet"
    )

    // Switch to Telegram and copy
    const telegramBtn = groupBuySection.querySelector<HTMLButtonElement>('[data-group-buy-channel="telegram"]')!
    expect(telegramBtn.className).toContain("min-h-11")
    act(() => telegramBtn.click())
    expect(telegramBtn.getAttribute("aria-pressed")).toBe("true")
    expect(groupBuySection.querySelector("[data-group-buy-preview]")?.textContent).toContain("[Gom đơn nhóm]")

    await act(async () => {
      groupBuySection.querySelector<HTMLButtonElement>('[data-share-action="group-buy-copy"]')!.click()
    })
    expect(copied[0]).toContain("[Gom đơn nhóm] Bàn phím cơ Việt")
    expect(copied[0]).toContain("https://give.vn/chien-dich/ban-phim-co-viet?ref=ab23cd45ef")

    // Switch to Messenger
    const messengerBtn = groupBuySection.querySelector<HTMLButtonElement>('[data-group-buy-channel="messenger"]')!
    act(() => messengerBtn.click())
    expect(groupBuySection.querySelector("[data-group-buy-preview]")?.textContent).toContain("gom đơn nhóm")

    // Hidden for give campaigns
    act(() => {
      root.render(
        createElement(CampaignShareSheet, {
          slug: "xay-truong-ban-may",
          title: "Xây trường Bản Mây",
          path: "/chien-dich/xay-truong-ban-may",
          origin: "https://give.vn",
          groupBuy: {
            title: "Xây trường Bản Mây",
            slug: "xay-truong-ban-may",
            campaignType: "give",
          },
        })
      )
    })
    expect(document.body.querySelector("[data-campaign-share-group-buy]")).toBeNull()
  })
})
