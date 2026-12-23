// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { PREFILL_DONATE_AMOUNT_EVENT, VndAmountField } from "@/components/VndAmountField"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { DonateMessageDisclosure, DonateSheet, DonateSheetTrigger, MONTHLY_PLAIN_COPY } from "./DonateSheet"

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
  it("keeps href='#ung-ho' progressive enhancement on trigger, opens the Bottom Sheet / Dialog, and preserves form inputs across the [1 lần | Hằng tháng] toggle", () => {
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
            oneTimeForm: createElement(
              "form",
              { "data-test-once": "" },
              createElement("input", { name: "public_name", "data-once-input": "" }),
              "Biểu mẫu 1 lần"
            ),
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

    const oncePanel = sheet.querySelector<HTMLElement>('[data-donate-sheet-panel="once"]')!
    const monthlyPanel = sheet.querySelector<HTMLElement>('[data-donate-sheet-panel="monthly"]')!
    expect(oncePanel.hidden).toBe(false)
    expect(monthlyPanel.hidden).toBe(true)

    // Type into once form input
    const onceInput = oncePanel.querySelector<HTMLInputElement>("[data-once-input]")!
    onceInput.value = "Minh Anh"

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
    expect(oncePanel.hidden).toBe(true)
    expect(monthlyPanel.hidden).toBe(false)
    expect(monthlyPanel.textContent).toContain(MONTHLY_PLAIN_COPY)
    expect(monthlyPanel.textContent).toContain("31/12/2026")

    // Keyboard ArrowLeft switches back to 1 lần AND preserves the typed value
    act(() => {
      tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
    })
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(oncePanel.hidden).toBe(false)
    expect(oncePanel.querySelector<HTMLInputElement>("[data-once-input]")?.value).toBe("Minh Anh")

    // Close dialog via close button
    const closeBtn = sheet.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
    act(() => {
      closeBtn.click()
    })
    expect(document.body.querySelector("[data-donate-sheet]")).toBeNull()
  })

  it("opens immediately on mount when location.hash is #ung-ho and prefills a real VndAmountField inside the portal on PREFILL_DONATE_AMOUNT_EVENT", async () => {
    window.location.hash = "#ung-ho"
    const realAmountForm = createElement(
      "form",
      { "data-test-once": "" },
      createElement(VndAmountField, {
        id: "sheet-donate-amount",
        label: "Số tiền ủng hộ (đồng)",
        presetGroupLabel: "Chọn nhanh",
        minAmount: 10_000,
        maxAmount: 100_000_000,
        prefillEvent: PREFILL_DONATE_AMOUNT_EVENT,
      })
    )

    await act(async () => {
      root.render(
        createElement(DonateSheet, {
          campaignTitle: "Xây trường Bản Mây",
          minContributionLabel: "10.000 ₫",
          oneTimeForm: realAmountForm,
        })
      )
      await Promise.resolve()
    })

    expect(document.body.querySelector("[data-donate-sheet]")).not.toBeNull()

    // Close then dispatch PREFILL_DONATE_AMOUNT_EVENT -> opens portal, prefills real VndAmountField to 250.000
    const closeBtn = document.body.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
    act(() => {
      closeBtn.click()
    })
    expect(document.body.querySelector("[data-donate-sheet]")).toBeNull()

    act(() => {
      window.dispatchEvent(new CustomEvent(PREFILL_DONATE_AMOUNT_EVENT, { detail: { amount: 250_000 } }))
    })
    const sheet = document.body.querySelector("[data-donate-sheet]")!
    expect(sheet).not.toBeNull()
    const amountInput = sheet.querySelector<HTMLInputElement>("#sheet-donate-amount")!
    expect(amountInput).not.toBeNull()
    expect(amountInput.value).toBe("250.000")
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

  it("renders DonateMessageDisclosure collapsed by default with >=44px tap target and expands on defaultMessage (DOS/Give#1190)", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(
            DonateMessageDisclosure,
            { messageId: "sheet-donate-message" },
            createElement("textarea", { id: "sheet-donate-message", name: "message" })
          )
        )
      )
    })

    const details = container.querySelector<HTMLDetailsElement>("[data-donate-message-disclosure]")!
    expect(details.open).toBe(false)
    const summary = details.querySelector("summary")!
    expect(summary.textContent).toContain("+ Thêm lời chúc gửi chiến dịch")
    expect(summary.className).toContain("min-h-11")

    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(
            DonateMessageDisclosure,
            { messageId: "sheet-donate-message", defaultMessage: "Gửi chút tấm lòng" },
            createElement("textarea", {
              id: "sheet-donate-message",
              name: "message",
              defaultValue: "Gửi chút tấm lòng",
            })
          )
        )
      )
    })
    expect(container.querySelector<HTMLDetailsElement>("[data-donate-message-disclosure]")!.open).toBe(true)
  })
})
