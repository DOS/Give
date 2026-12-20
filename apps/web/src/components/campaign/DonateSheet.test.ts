// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { DonateSheet, DonateSheetTrigger, MONTHLY_PLAIN_COPY } from "./DonateSheet"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  window.location.hash = ""
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.location.hash = ""
  restorePolyfills()
})

describe("DonateSheet & DonateSheetTrigger (DOS/Give#1032)", () => {
  it("keeps href='#ung-ho' progressive enhancement on trigger and opens the in-place Bottom Sheet / Dialog with [1 lần | Hằng tháng] toggle", () => {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(DonateSheetTrigger, { label: "Ủng hộ", full: true }),
          createElement(DonateSheet, {
            campaignTitle: "Xây trường Bản Mây",
            minContributionLabel: "10.000 ₫",
            monthlyEndDateLabel: "31/12/2026",
            oneTimeForm: createElement("form", { "data-test-once": "" }, "Biểu mẫu 1 lần"),
            monthlyForm: createElement("form", { "data-test-monthly": "" }, "Biểu mẫu hằng tháng"),
          })
        )
      )
    })

    // Zero-JS href preserved on trigger
    const trigger = container.querySelector<HTMLAnchorElement>('[data-donate-sheet-trigger="once"]')!
    expect(trigger).not.toBeNull()
    expect(trigger.getAttribute("href")).toBe("#ung-ho")
    expect(trigger.textContent?.trim()).toBe("Ủng hộ")
    expect(document.body.querySelector("[data-donate-sheet]")).toBeNull()

    // Clicking trigger intercepts default jump and opens dialog in place
    act(() => {
      trigger.click()
    })
    const sheet = document.body.querySelector("[data-donate-sheet]")!
    expect(sheet).not.toBeNull()
    expect(sheet.className).toContain("max-sm:max-h-[88dvh]")
    expect(sheet.className).toContain("max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]")
    expect(sheet.querySelector("[data-test-once]")).not.toBeNull()
    expect(sheet.querySelector("[data-test-monthly]")).toBeNull()

    // Toggle to Hằng tháng
    const tabs = [...sheet.querySelectorAll<HTMLButtonElement>('[data-donate-mode-toggle] [role="tab"]')]
    expect(tabs).toHaveLength(2)
    expect(tabs[0].textContent?.trim()).toBe("1 lần")
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(tabs[1].textContent?.trim()).toBe("Hằng tháng")
    expect(tabs[1].getAttribute("aria-selected")).toBe("false")

    act(() => {
      tabs[1].click()
    })
    expect(tabs[1].getAttribute("aria-selected")).toBe("true")
    expect(sheet.querySelector("[data-test-monthly]")).not.toBeNull()
    expect(sheet.textContent).toContain(MONTHLY_PLAIN_COPY)
    expect(sheet.textContent).toContain("31/12/2026")

    // Keyboard ArrowLeft switches back to 1 lần
    act(() => {
      tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
    })
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(sheet.querySelector("[data-test-once]")).not.toBeNull()

    // Close dialog via close button
    const closeBtn = sheet.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
    act(() => {
      closeBtn.click()
    })
    expect(document.body.querySelector("[data-donate-sheet]")).toBeNull()
  })

  it("omits the [1 lần | Hằng tháng] toggle when monthly giving is disabled and intercepts delegated #ung-ho anchors", () => {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement("a", { href: "#ung-ho", "data-inline-cta": "" }, "Ủng hộ ngay"),
          createElement(DonateSheet, {
            campaignTitle: "Xây trường Bản Mây",
            minContributionLabel: "10.000 ₫",
            oneTimeForm: createElement("form", { "data-test-once": "" }, "Biểu mẫu 1 lần"),
          })
        )
      )
    })

    // Delegated click on any #ung-ho anchor opens the sheet
    const inlineAnchor = container.querySelector<HTMLAnchorElement>("[data-inline-cta]")!
    act(() => {
      inlineAnchor.click()
    })
    const sheet = document.body.querySelector("[data-donate-sheet]")!
    expect(sheet).not.toBeNull()
    expect(sheet.querySelector("[data-donate-mode-toggle]")).toBeNull()
    expect(sheet.querySelector("[data-test-once]")).not.toBeNull()
  })

  it("does not intercept modifier clicks (Cmd/Ctrl+click) on DonateSheetTrigger", () => {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(DonateSheetTrigger, { label: "Ủng hộ" }),
          createElement(DonateSheet, {
            campaignTitle: "Xây trường Bản Mây",
            minContributionLabel: "10.000 ₫",
            oneTimeForm: createElement("form", null, "Biểu mẫu 1 lần"),
          })
        )
      )
    })

    const trigger = container.querySelector<HTMLAnchorElement>('[data-donate-sheet-trigger="once"]')!
    act(() => {
      trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true, button: 0 }))
    })
    expect(document.body.querySelector("[data-donate-sheet]")).toBeNull()
  })
})
