// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignEmailAlertActionState } from "@/app/chien-dich/[slug]/email-alert-actions"
import { INVALID_EMAIL_MESSAGE, NEUTRAL_SUBSCRIBE_MESSAGE } from "@/lib/campaign-email-alerts"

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
