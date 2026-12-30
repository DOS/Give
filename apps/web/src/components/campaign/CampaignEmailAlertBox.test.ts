// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignEmailAlertActionState } from "@/app/chien-dich/[slug]/email-alert-actions"
import { CONFIRM_TTL_HOURS, INVALID_EMAIL_MESSAGE, NEUTRAL_SUBSCRIBE_MESSAGE } from "@/lib/campaign-email-alerts"

import { CampaignEmailAlertBox } from "./CampaignEmailAlertBox"

const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("CampaignEmailAlertBox (DOS/Give#1178)", () => {
  it("renders prelaunch and live variants with semantic tokens only, InfoTip privacy disclosure, and accessible autofill attributes", () => {
    const action = vi.fn(async (): Promise<CampaignEmailAlertActionState> => ({ status: "idle" }))

    const prelaunchHtml = renderToStaticMarkup(createElement(CampaignEmailAlertBox, { variant: "prelaunch", action }))
    const doc = new DOMParser().parseFromString(prelaunchHtml, "text/html")
    const emailInput = doc.querySelector('input[name="email"]')
    expect(prelaunchHtml).toContain("Nhận email khi mở gây quỹ (không cần tài khoản)")
    expect(prelaunchHtml).toContain("Đăng ký nhận email khi mở")
    expect(doc.querySelector('[data-slot="infotip"]')).not.toBeNull()
    expect(emailInput?.getAttribute("autocomplete")).toBe("email")
    expect(emailInput?.getAttribute("autocorrect")).toBe("off")
    expect(emailInput?.getAttribute("autocapitalize")).toBe("none")
    expect(emailInput?.getAttribute("enterkeyhint")).toBe("send")
    expect(doc.querySelector('input[name="website"]')).not.toBeNull()
    expect(doc.querySelectorAll("script")).toHaveLength(0)
    expect(prelaunchHtml).not.toMatch(RAW_PALETTE_REGEX)
    expect(prelaunchHtml).not.toContain("rounded-full")

    const liveHtml = renderToStaticMarkup(createElement(CampaignEmailAlertBox, { variant: "live", action }))
    expect(liveHtml).toContain("Nhận cập nhật chiến dịch qua email")
    expect(liveHtml).toContain("Nhận thông báo qua email")
    expect(liveHtml).toContain("card")
    expect(liveHtml).not.toMatch(RAW_PALETTE_REGEX)
  })

  it("aligns InfoTip privacy & unsubscribe disclosure with /bao-mat v1.3 (DOS/Give#1495)", () => {
    const action = vi.fn(async (): Promise<CampaignEmailAlertActionState> => ({ status: "idle" }))

    for (const variant of ["prelaunch", "live"] as const) {
      const html = renderToStaticMarkup(createElement(CampaignEmailAlertBox, { variant, action }))
      const doc = new DOMParser().parseFromString(html, "text/html")
      const privacyText = (doc.querySelector('[data-slot="infotip-popover"]')?.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim()

      expect(privacyText).toContain("qua liên kết hủy đăng ký trong mỗi thư")
      expect(privacyText).toContain(
        `sau 7 ngày kể từ khi liên kết xác nhận (hiệu lực ${CONFIRM_TTL_HOURS} giờ) hết hạn`
      )
      expect(privacyText).toContain("email đã hủy tự xóa sau 30 ngày")
      expect(privacyText).toContain("email đã xác nhận được lưu cho đến khi bạn hủy nhận hoặc yêu cầu xóa")
      expect(privacyText).not.toMatch(/1\s+cú\s+nhấp\s+chuột/i)
      expect(privacyText).not.toMatch(/tự\s+xóa\s+sau\s+7\s+ngày(?=[.,;]|$)/i)
    }
  })

  it("validates after blur/submit without premature page-load errors, clears on valid input, and displays neutral confirmation status", async () => {
    const action = vi.fn(async (): Promise<CampaignEmailAlertActionState> => ({
      status: "success",
      message: NEUTRAL_SUBSCRIBE_MESSAGE,
    }))

    act(() => {
      root.render(createElement(CampaignEmailAlertBox, { variant: "prelaunch", action }))
    })

    const input = container.querySelector<HTMLInputElement>('input[name="email"]')!
    const form = container.querySelector<HTMLFormElement>("form")!

    // No premature error on initial render
    expect(input.getAttribute("aria-invalid")).toBe("false")
    expect(container.querySelector('[role="alert"]')).toBeNull()

    // Invalid email on blur shows error
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
      setter.call(input, "bad-email")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    act(() => {
      input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
    })
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(INVALID_EMAIL_MESSAGE)
    expect(input.getAttribute("aria-invalid")).toBe("true")

    // Invalid submit blocks action and focuses input
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(action).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(input)

    // Typing a valid email clears the client error immediately
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
      setter.call(input, "lan@example.com")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(input.getAttribute("aria-invalid")).toBe("false")

    // Valid submit triggers server action and shows neutral status banner
    await act(async () => {
      const submitBtn = container.querySelector<HTMLButtonElement>('button[type="submit"]')!
      submitBtn.click()
    })
    expect(action).toHaveBeenCalledTimes(1)
    const status = container.querySelector('[data-slot="campaign-email-alert-success"]')
    expect(status?.getAttribute("role")).toBe("status")
    expect(status?.textContent).toContain(NEUTRAL_SUBSCRIBE_MESSAGE)

    // Clicking "Đăng ký bằng email khác" returns to empty form
    act(() => {
      const resetBtn = status?.querySelector<HTMLButtonElement>('button[type="button"]')
      resetBtn?.click()
    })
    expect(container.querySelector('input[name="email"]')).not.toBeNull()
  })
})

describe("CampaignEmailAlertBox pre-launch countdown & 1-click invite share (DOS/Give#1426)", () => {
  const FIXED_NOW_MS = Date.parse("2026-12-30T08:00:00.000Z")
  const THREE_DAYS_ISO = "2027-01-02T08:00:00.000Z"
  const SAME_DAY_ISO = "2026-12-30T14:00:00.000Z"
  const PAST_ISO = "2026-12-29T08:00:00.000Z"

  const origShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share")
  const origClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")

  function restoreNavigatorApis() {
    if (origShareDescriptor) {
      Object.defineProperty(navigator, "share", origShareDescriptor)
    } else {
      Reflect.deleteProperty(navigator, "share")
    }
    if (origClipboardDescriptor) {
      Object.defineProperty(navigator, "clipboard", origClipboardDescriptor)
    } else {
      Reflect.deleteProperty(navigator, "clipboard")
    }
  }

  afterEach(() => {
    restoreNavigatorApis()
    vi.useRealTimers()
  })

  it("renders server-consistent countdown badge and 1-click invite button only on prelaunch variant with semantic tokens and min-h-11 touch target", () => {
    const action = vi.fn(async (): Promise<CampaignEmailAlertActionState> => ({ status: "idle" }))

    const daysHtml = renderToStaticMarkup(
      createElement(CampaignEmailAlertBox, {
        variant: "prelaunch",
        action,
        startsAt: THREE_DAYS_ISO,
        nowMs: FIXED_NOW_MS,
        campaignTitle: "Xây trường Bản Mây",
        campaignSlug: "xay-truong-ban-may",
      })
    )
    const daysDoc = new DOMParser().parseFromString(daysHtml, "text/html")
    expect(daysDoc.querySelector('[data-slot="prelaunch-countdown-badge"]')?.textContent).toContain("Mở sau 3 ngày")
    const shareBtn = daysDoc.querySelector('[data-slot="prelaunch-invite-share-button"]')
    expect(shareBtn).not.toBeNull()
    expect(shareBtn?.textContent).toContain("Mời bạn bè đặt lịch nhận thông báo")
    expect(shareBtn?.getAttribute("class")).toContain("min-h-11")
    const statusRegion = daysDoc.querySelector('[data-slot="prelaunch-invite-share-status"]')
    expect(statusRegion?.getAttribute("role")).toBe("status")
    expect(statusRegion?.getAttribute("aria-live")).toBe("polite")
    expect(daysHtml).not.toMatch(RAW_PALETTE_REGEX)
    expect(daysHtml).not.toContain("rounded-full")

    const sameDayHtml = renderToStaticMarkup(
      createElement(CampaignEmailAlertBox, {
        variant: "prelaunch",
        action,
        startsAt: SAME_DAY_ISO,
        nowMs: FIXED_NOW_MS,
        campaignTitle: "Xây trường Bản Mây",
        campaignSlug: "xay-truong-ban-may",
      })
    )
    expect(sameDayHtml).toContain("Sắp mở trong hôm nay")

    const pastHtml = renderToStaticMarkup(
      createElement(CampaignEmailAlertBox, {
        variant: "prelaunch",
        action,
        startsAt: PAST_ISO,
        nowMs: FIXED_NOW_MS,
        campaignTitle: "Xây trường Bản Mây",
        campaignSlug: "xay-truong-ban-may",
      })
    )
    const pastDoc = new DOMParser().parseFromString(pastHtml, "text/html")
    expect(pastDoc.querySelector('[data-slot="prelaunch-countdown-badge"]')).toBeNull()

    // Omitting server nowMs defensively omits the countdown badge so render never drifts on Date.now()
    const noClockHtml = renderToStaticMarkup(
      createElement(CampaignEmailAlertBox, {
        variant: "prelaunch",
        action,
        startsAt: THREE_DAYS_ISO,
        campaignTitle: "Xây trường Bản Mây",
        campaignSlug: "xay-truong-ban-may",
      })
    )
    const noClockDoc = new DOMParser().parseFromString(noClockHtml, "text/html")
    expect(noClockDoc.querySelector('[data-slot="prelaunch-countdown-badge"]')).toBeNull()

    // Live variant NEVER renders pre-launch countdown or pre-launch invite button even if extra props are passed.
    const liveHtml = renderToStaticMarkup(
      createElement(CampaignEmailAlertBox, {
        variant: "live",
        action,
        startsAt: THREE_DAYS_ISO,
        nowMs: FIXED_NOW_MS,
        campaignTitle: "Xây trường Bản Mây",
        campaignSlug: "xay-truong-ban-may",
      })
    )
    const liveDoc = new DOMParser().parseFromString(liveHtml, "text/html")
    expect(liveDoc.querySelector('[data-slot="prelaunch-countdown-badge"]')).toBeNull()
    expect(liveDoc.querySelector('[data-slot="prelaunch-invite-share-button"]')).toBeNull()
  })

  it("uses Web Share API with in-flight guard and announces polite live-region status", async () => {
    const action = vi.fn(async (): Promise<CampaignEmailAlertActionState> => ({ status: "idle" }))
    let resolveShare!: () => void
    const shareMock = vi.fn(
      (_data?: ShareData) =>
        new Promise<void>((resolve) => {
          resolveShare = resolve
        })
    )
    const writeTextMock = vi.fn(async (_text: string) => {})
    Object.defineProperty(navigator, "share", { value: shareMock, configurable: true })
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(CampaignEmailAlertBox, {
          variant: "prelaunch",
          action,
          startsAt: THREE_DAYS_ISO,
          nowMs: FIXED_NOW_MS,
          campaignTitle: "Xây trường Bản Mây",
          campaignSlug: "xay-truong-ban-may",
        })
      )
    })

    const btn = container.querySelector<HTMLButtonElement>('[data-slot="prelaunch-invite-share-button"]')!
    act(() => {
      btn.click()
      btn.click() // second click while in-flight must be ignored
    })
    expect(shareMock).toHaveBeenCalledTimes(1)
    expect(btn.disabled).toBe(true)
    expect(shareMock.mock.calls[0]?.[0]).toMatchObject({
      url: "https://give.vn/chien-dich/xay-truong-ban-may",
    })
    expect(shareMock.mock.calls[0]?.[0]?.text).toContain("mở sau 3 ngày")
    expect(shareMock.mock.calls[0]?.[0]?.text).toContain("0% phí nền tảng")
    expect(shareMock.mock.calls[0]?.[0]?.text).not.toContain("https://give.vn/chien-dich/xay-truong-ban-may")

    await act(async () => {
      resolveShare()
    })

    expect(btn.disabled).toBe(false)
    expect(writeTextMock).not.toHaveBeenCalled()
    expect(container.querySelector('[data-slot="prelaunch-invite-share-status"]')?.textContent).toContain(
      "Đã mở chia sẻ lời mời đặt lịch."
    )
  })

  it("resets cleanly on Web Share AbortError without falling back to clipboard and allows retry", async () => {
    const action = vi.fn(async (): Promise<CampaignEmailAlertActionState> => ({ status: "idle" }))
    const abortErr = new DOMException("User cancelled share", "AbortError")
    const shareMock = vi.fn().mockRejectedValueOnce(abortErr).mockResolvedValueOnce(undefined)
    const writeTextMock = vi.fn(async (_text: string) => {})
    Object.defineProperty(navigator, "share", { value: shareMock, configurable: true })
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(CampaignEmailAlertBox, {
          variant: "prelaunch",
          action,
          startsAt: THREE_DAYS_ISO,
          nowMs: FIXED_NOW_MS,
          campaignTitle: "Xây trường Bản Mây",
          campaignSlug: "xay-truong-ban-may",
        })
      )
    })

    const btn = container.querySelector<HTMLButtonElement>('[data-slot="prelaunch-invite-share-button"]')!
    await act(async () => {
      btn.click()
    })

    expect(shareMock).toHaveBeenCalledTimes(1)
    expect(writeTextMock).not.toHaveBeenCalled()
    expect(btn.disabled).toBe(false)
    expect(container.querySelector('[data-slot="prelaunch-invite-share-status"]')?.textContent).toBe("")

    // Retry immediately works after AbortError reset
    await act(async () => {
      btn.click()
    })
    expect(shareMock).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-slot="prelaunch-invite-share-status"]')?.textContent).toContain(
      "Đã mở chia sẻ lời mời đặt lịch."
    )
  })

  it("falls back to Async Clipboard when navigator.share is unavailable or fails with a non-abort error", async () => {
    const action = vi.fn(async (): Promise<CampaignEmailAlertActionState> => ({ status: "idle" }))
    const writeTextMock = vi.fn(async (_text: string) => {})
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true })
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(CampaignEmailAlertBox, {
          variant: "prelaunch",
          action,
          startsAt: SAME_DAY_ISO,
          nowMs: FIXED_NOW_MS,
          campaignTitle: "Xây trường Bản Mây",
          campaignSlug: "xay-truong-ban-may",
        })
      )
    })

    const btn = container.querySelector<HTMLButtonElement>('[data-slot="prelaunch-invite-share-button"]')!
    await act(async () => {
      btn.click()
    })

    expect(writeTextMock).toHaveBeenCalledTimes(1)
    expect(writeTextMock.mock.calls[0]?.[0]).toContain("sắp mở trong hôm nay")
    expect(writeTextMock.mock.calls[0]?.[0]).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(container.querySelector('[data-slot="prelaunch-invite-share-status"]')?.textContent).toContain(
      "Đã sao chép lời mời để dán vào Zalo hoặc Facebook."
    )

    // Non-abort share failure also falls back to clipboard
    const nonAbortShare = vi.fn().mockRejectedValueOnce(new TypeError("Share unsupported"))
    Object.defineProperty(navigator, "share", { value: nonAbortShare, configurable: true })
    await act(async () => {
      btn.click()
    })
    expect(nonAbortShare).toHaveBeenCalledTimes(1)
    expect(writeTextMock).toHaveBeenCalledTimes(2)

    // Clipboard failure shows polite error status
    writeTextMock.mockRejectedValueOnce(new Error("Permission denied"))
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true })
    await act(async () => {
      btn.click()
    })
    expect(container.querySelector('[data-slot="prelaunch-invite-share-status"]')?.textContent).toContain(
      "Không sao chép được lời mời"
    )
  })
})
