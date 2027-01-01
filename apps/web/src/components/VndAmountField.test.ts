// @vitest-environment happy-dom
/**
 * Unit, accessibility, paste-safety, caret, hydration, and zero-JS progressive
 * enhancement tests for `VndAmountField` (DOS/Give#357).
 */
import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString, renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { parseVnd } from "@/lib/format"
import { VND_AMOUNT_PRESETS } from "@/lib/vnd-amount"

import {
  CAMPAIGN_GOAL_PRESETS,
  computeDonateImpactPreview,
  DonateImpactPreview,
  PREFILL_DONATE_AMOUNT_EVENT,
  VndAmountField,
} from "./VndAmountField"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

function setInputValue(input: HTMLInputElement, value: string, caret: number = value.length) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  setter.call(input, value)
  input.setSelectionRange(caret, caret)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

function dispatchPaste(input: HTMLInputElement, text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (type: string) => (type === "text" ? text : "") },
  })
  input.dispatchEvent(event)
  return event
}

function dispatchDrop(input: HTMLInputElement, text: string) {
  const event = new Event("drop", { bubbles: true, cancelable: true }) as DragEvent
  Object.defineProperty(event, "dataTransfer", {
    value: { getData: (type: string) => (type === "text/plain" || type === "text" ? text : "") },
  })
  input.dispatchEvent(event)
  return event
}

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

describe("VndAmountField (DOS/Give#357)", () => {
  it("preserves zero-JS progressive enhancement in SSR markup with a single named visible input", () => {
    const html = renderToStaticMarkup(
      createElement(
        "form",
        null,
        createElement(VndAmountField, {
          id: "donate-amount",
          label: "Số tiền ủng hộ (đồng)",
          hintId: "unused-hint-id",
        })
      )
    )
    const wrapper = document.createElement("div")
    wrapper.innerHTML = html

    const namedInputs = wrapper.querySelectorAll('input[name="amount"]')
    expect(namedInputs).toHaveLength(1)
    const input = namedInputs[0] as HTMLInputElement
    expect(input.id).toBe("donate-amount")
    expect(input.type).toBe("text")
    expect(input.getAttribute("inputmode")).toBe("numeric")
    expect(input.required).toBe(true)
    // No dangling aria-describedby when hintId is given without hint
    expect(input.getAttribute("aria-describedby")).toBeNull()
    expect(wrapper.querySelector('input[type="hidden"][name="amount"]')).toBeNull()
    expect(wrapper.querySelectorAll('button[type="button"]')).toHaveLength(VND_AMOUNT_PRESETS.length)
  })

  it("selects preset chips with aria-pressed, constant font-medium, no borders, and submits exact integer VND", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "donate-amount",
            label: "Số tiền ủng hộ (đồng)",
            presetGroupLabel: "Chọn nhanh số tiền ủng hộ",
          })
        )
      )
    })

    const group = container.querySelector('[role="group"][aria-label="Chọn nhanh số tiền ủng hộ"]')!
    expect(group).toBeTruthy()
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[type="button"]')]
    expect(buttons).toHaveLength(5)
    expect(buttons.map((b) => b.textContent)).toEqual([
      "50.000\u00a0₫",
      "100.000\u00a0₫",
      "200.000\u00a0₫",
      "500.000\u00a0₫",
      "1.000.000\u00a0₫",
    ])
    // DESIGN.md: no bordered chips inside a card; constant font-medium avoids wrap jitter.
    for (const btn of buttons) {
      expect(btn.getAttribute("aria-pressed")).toBe("false")
      expect([...btn.classList]).not.toContain("border")
      expect([...btn.classList].some((cls) => cls.startsWith("border-"))).toBe(false)
      expect([...btn.classList]).toContain("font-medium")
    }

    const visibleInput = container.querySelector<HTMLInputElement>("input#donate-amount")!
    expect(visibleInput.getAttribute("name")).toBeNull()
    expect(visibleInput.getAttribute("inputmode")).toBe("numeric")

    // Tap 200.000 ₫ chip
    act(() => {
      buttons[2].click()
    })

    expect(visibleInput.value).toBe("200.000")
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "true", "false", "false"])
    expect(buttons[2].className).toContain("bg-primary-soft")
    expect(buttons[2].className).toContain("text-primary")
    expect([...buttons[2].classList]).toContain("font-medium")

    const form = container.querySelector("form")!
    const data = new FormData(form)
    expect(data.getAll("amount")).toEqual(["200000"])
  })

  it("validates paste strictly: accepts formatted VND pastes and blocks decimals/negatives with an inline alert", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "donate-amount",
            label: "Số tiền ủng hộ (đồng)",
          })
        )
      )
    })

    const form = container.querySelector("form")!
    const input = container.querySelector<HTMLInputElement>("input#donate-amount")!
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')]
    input.focus()

    // Valid paste with commas, spaces, currency symbol, and leading zeros
    act(() => {
      dispatchPaste(input, " 00500,000 ₫ ")
    })
    expect(input.value).toBe("500.000")
    expect(new FormData(form).get("amount")).toBe("500000")
    expect(buttons[3].getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector('[role="alert"]')).toBeNull()

    // Malformed decimal paste ("50.000,00") must NOT inflate 100x to 5.000.000
    input.setSelectionRange(0, input.value.length)
    act(() => {
      dispatchPaste(input, "50.000,00")
    })
    expect(input.value).toBe("500.000")
    expect(new FormData(form).get("amount")).toBe("500000")
    const alert = container.querySelector('[role="alert"]')
    expect(alert?.textContent).toContain("Không thể dán định dạng này")
    expect(input.getAttribute("aria-invalid")).toBe("true")
    expect(input.getAttribute("aria-describedby")).toBe("donate-amount-paste-error")

    // Tapping a preset clears the paste alert
    act(() => {
      buttons[1].click()
    })
    expect(input.value).toBe("100.000")
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(input.getAttribute("aria-invalid")).toBeNull()
  })

  it("preserves trailing zeros when editing the first digit of a preset and normalizes on blur", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "donate-amount",
            label: "Số tiền ủng hộ (đồng)",
          })
        )
      )
    })

    const form = container.querySelector("form")!
    const input = container.querySelector<HTMLInputElement>("input#donate-amount")!
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')]

    // Tap 200.000 ₫ then delete the leading "2"
    act(() => {
      buttons[2].click()
    })
    input.focus()
    act(() => {
      setInputValue(input, "00.000", 0)
    })
    expect(input.value).toBe("00.000")
    expect(input.selectionStart).toBe(0)
    // Zero-only never submits "0"
    expect(new FormData(form).get("amount")).toBe("")

    // Typing "3" produces 300.000 cleanly
    act(() => {
      setInputValue(input, "300.000", 1)
    })
    expect(input.value).toBe("300.000")
    expect(input.selectionStart).toBe(1)
    expect(new FormData(form).get("amount")).toBe("300000")

    // Leaving leading zeros on blur normalizes the visible field
    act(() => {
      setInputValue(input, "00.000", 0)
    })
    act(() => {
      input.blur()
    })
    expect(input.value).toBe("")
  })

  it("preserves caret synchronously and deletes across thousand separators without intercepting IME composition", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "donate-amount",
            label: "Số tiền ủng hộ (đồng)",
          })
        )
      )
    })

    const input = container.querySelector<HTMLInputElement>("input#donate-amount")!
    input.focus()

    act(() => {
      setInputValue(input, "200000", 6)
    })
    expect(input.value).toBe("200.000")
    expect(input.selectionStart).toBe(7)

    // Active IME composition: Backspace next to dot is NOT intercepted
    input.setSelectionRange(4, 4)
    const composingEvent = new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true })
    Object.defineProperty(composingEvent, "isComposing", { value: true })
    act(() => {
      input.dispatchEvent(composingEvent)
    })
    expect(composingEvent.defaultPrevented).toBe(false)
    expect(input.value).toBe("200.000")

    // Safari WebKit bug 165004: the keydown that ends a composition has isComposing=false and keyCode=229
    for (const { key, caret } of [
      { key: "Backspace", caret: 4 },
      { key: "Delete", caret: 3 },
    ]) {
      input.setSelectionRange(caret, caret)
      const safariImeEvent = new KeyboardEvent("keydown", { key, keyCode: 229, bubbles: true, cancelable: true })
      expect(safariImeEvent.isComposing).toBe(false)
      expect(safariImeEvent.keyCode).toBe(229)
      act(() => {
        input.dispatchEvent(safariImeEvent)
      })
      expect(safariImeEvent.defaultPrevented).toBe(false)
      expect(input.value).toBe("200.000")
      expect(input.selectionStart).toBe(caret)
    }

    // Desktop Backspace right after the dot: "200.|000" -> "20|.000"
    input.setSelectionRange(4, 4)
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }))
    })
    expect(input.value).toBe("20.000")
    expect(input.selectionStart).toBe(2)

    // Desktop Delete right before the dot: "20|.000" -> "2.0|00"
    input.setSelectionRange(2, 2)
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }))
    })
    expect(input.value).toBe("2.000")
    expect(input.selectionStart).toBe(3)
  })

  it("preserves pre-hydration typed input across React hydration without wiping or mutating malformed values", () => {
    const ssrEl = createElement(
      "form",
      null,
      createElement(VndAmountField, {
        id: "prehydration-valid",
        label: "Số tiền ủng hộ (đồng)",
      })
    )
    const host = document.createElement("div")
    host.innerHTML = renderToString(ssrEl)
    document.body.append(host)

    // Simulate donor typing before JS hydrates
    const preInput = host.querySelector<HTMLInputElement>("input#prehydration-valid")!
    preInput.value = "200000"

    let hydratedRoot: Root | null = null
    act(() => {
      hydratedRoot = hydrateRoot(host, ssrEl)
    })

    expect(preInput.value).toBe("200.000")
    const form = host.querySelector("form")!
    expect(new FormData(form).getAll("amount")).toEqual(["200000"])
    const chips = [...host.querySelectorAll<HTMLButtonElement>('button[type="button"]')]
    expect(chips[2].getAttribute("aria-pressed")).toBe("true")

    act(() => hydratedRoot?.unmount())
    host.remove()

    // Malformed pre-hydration input ("1.5") is forwarded untouched for server rejection, never coerced to "15"
    const ssrInvalid = createElement(
      "form",
      null,
      createElement(VndAmountField, {
        id: "prehydration-invalid",
        label: "Số tiền ủng hộ (đồng)",
      })
    )
    const hostInvalid = document.createElement("div")
    hostInvalid.innerHTML = renderToString(ssrInvalid)
    document.body.append(hostInvalid)

    const preInvalidInput = hostInvalid.querySelector<HTMLInputElement>("input#prehydration-invalid")!
    preInvalidInput.value = "1.5"

    let hydratedInvalid: Root | null = null
    act(() => {
      hydratedInvalid = hydrateRoot(hostInvalid, ssrInvalid)
    })

    expect(preInvalidInput.value).toBe("1.5")
    expect(new FormData(hostInvalid.querySelector("form")!).getAll("amount")).toEqual(["1.5"])

    act(() => hydratedInvalid?.unmount())
    hostInvalid.remove()
  })

  it("filters presets outside minAmount/maxAmount and resets cleanly on form reset", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "monthly-amount",
            label: "Số tiền mỗi tháng (đồng)",
            minAmount: 100_000,
            maxAmount: 500_000,
          })
        )
      )
    })

    const buttons = [...container.querySelectorAll<HTMLButtonElement>('button[type="button"]')]
    expect(buttons.map((b) => b.textContent)).toEqual(["100.000\u00a0₫", "200.000\u00a0₫", "500.000\u00a0₫"])

    act(() => {
      buttons[1].click()
    })
    const input = container.querySelector<HTMLInputElement>("input#monthly-amount")!
    expect(input.value).toBe("200.000")

    const form = container.querySelector("form")!
    act(() => {
      form.reset()
    })
    expect(input.value).toBe("")
    expect(new FormData(form).get("amount")).toBe("")
  })

  it("validates drag-and-drop and defends against bypassed insertFromDrop/insertFromPaste input events", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "donate-amount",
            label: "Số tiền ủng hộ (đồng)",
          })
        )
      )
    })

    const form = container.querySelector("form")!
    const input = container.querySelector<HTMLInputElement>("input#donate-amount")!
    input.focus()

    // Valid drop populates formatted value and exact integer hidden field
    act(() => {
      const ev = dispatchDrop(input, "200.000 ₫")
      expect(ev.defaultPrevented).toBe(true)
    })
    expect(input.value).toBe("200.000")
    expect(new FormData(form).get("amount")).toBe("200000")
    expect(container.querySelector('[role="alert"]')).toBeNull()

    // Invalid decimal drop ("50.000,00") is blocked without mutating amount
    input.setSelectionRange(0, input.value.length)
    act(() => {
      dispatchDrop(input, "50.000,00")
    })
    expect(input.value).toBe("200.000")
    expect(new FormData(form).get("amount")).toBe("200000")
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Không thể dán định dạng này")

    // Defense in depth: bypassed insertFromDrop reverts input.value to last valid formatted text
    const beforeInput = new Event("beforeinput", { bubbles: true }) as InputEvent
    Object.defineProperty(beforeInput, "inputType", { value: "insertFromDrop" })
    act(() => {
      input.dispatchEvent(beforeInput)
      setInputValue(input, "50.000,00")
    })
    expect(input.value).toBe("200.000")
    expect(new FormData(form).get("amount")).toBe("200000")
  })

  it("defers formatting during IME composition and formats cleanly on compositionend", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "donate-amount",
            label: "Số tiền ủng hộ (đồng)",
          })
        )
      )
    })

    const form = container.querySelector("form")!
    const input = container.querySelector<HTMLInputElement>("input#donate-amount")!
    input.focus()

    act(() => {
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))
      setInputValue(input, "200000", 6)
    })
    // While composing, DOM value is NOT rewritten out from under the IME
    expect(input.value).toBe("200000")

    act(() => {
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "200000" }))
    })
    expect(input.value).toBe("200.000")
    expect(new FormData(form).get("amount")).toBe("200000")

    // An input event flagged only by keyCode 229 is left to the IME until compositionend
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
    const imeInputEvent = new Event("input", { bubbles: true })
    Object.defineProperty(imeInputEvent, "keyCode", { value: 229 })
    act(() => {
      setter.call(input, "2000000")
      input.dispatchEvent(imeInputEvent)
    })
    expect(input.value).toBe("2000000")

    act(() => {
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "2000000" }))
    })
    expect(input.value).toBe("2.000.000")
    expect(new FormData(form).get("amount")).toBe("2000000")
  })

  it("ignores negative defaultAmount even if minAmount <= 0, and handles pre-hydration clearing of defaultAmount", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "neg-default",
            label: "Số tiền ủng hộ (đồng)",
            minAmount: -100_000,
            defaultAmount: -50_000,
          })
        )
      )
    })
    const negInput = container.querySelector<HTMLInputElement>("input#neg-default")!
    expect(negInput.value).toBe("")
    expect(new FormData(container.querySelector("form")!).get("amount")).toBe("")

    // Pre-hydration clearing of a field that rendered with defaultAmount
    const ssrWithDefault = createElement(
      "form",
      null,
      createElement(VndAmountField, {
        id: "prehydration-cleared",
        label: "Số tiền ủng hộ (đồng)",
        defaultAmount: 200_000,
      })
    )
    const host = document.createElement("div")
    host.innerHTML = renderToString(ssrWithDefault)
    document.body.append(host)

    const preInput = host.querySelector<HTMLInputElement>("input#prehydration-cleared")!
    expect(preInput.value).toBe("200.000")
    preInput.value = ""

    let hydratedRoot: Root | null = null
    act(() => {
      hydratedRoot = hydrateRoot(host, ssrWithDefault)
    })

    expect(preInput.value).toBe("")
    expect(new FormData(host.querySelector("form")!).getAll("amount")).toEqual([""])
    expect(
      [...host.querySelectorAll<HTMLButtonElement>('button[type="button"]')].every(
        (b) => b.getAttribute("aria-pressed") === "false"
      )
    ).toBe(true)

    act(() => hydratedRoot?.unmount())
    host.remove()
  })

  it("prefills #donate-amount on give:prefill-donate-amount without mutating sibling fields or accepting out-of-bounds values (DOS/Give#796)", () => {
    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement(
            "form",
            { id: "donate-form" },
            createElement(VndAmountField, {
              id: "donate-amount",
              label: "Số tiền ủng hộ (đồng)",
              minAmount: 20_000,
              maxAmount: 500_000_000,
            })
          ),
          createElement(
            "form",
            { id: "monthly-form" },
            createElement(VndAmountField, {
              id: "monthly-amount",
              label: "Số tiền mỗi tháng (đồng)",
              minAmount: 20_000,
              maxAmount: 500_000_000,
            })
          )
        )
      )
    })

    const donateInput = container.querySelector<HTMLInputElement>("input#donate-amount")!
    const monthlyInput = container.querySelector<HTMLInputElement>("input#monthly-amount")!
    const donateForm = container.querySelector<HTMLFormElement>("form#donate-form")!
    const monthlyForm = container.querySelector<HTMLFormElement>("form#monthly-form")!

    act(() => {
      window.dispatchEvent(new CustomEvent(PREFILL_DONATE_AMOUNT_EVENT, { detail: { amount: 200_000 } }))
    })
    expect(donateInput.value).toBe("200.000")
    expect(new FormData(donateForm).get("amount")).toBe("200000")
    expect(monthlyInput.value).toBe("")
    expect(new FormData(monthlyForm).get("amount")).toBe("")

    // Invalid / out-of-bounds payloads are ignored cleanly
    for (const invalid of [0, -50_000, 10_000, 600_000_000, 123.45, Number.NaN, "250000"]) {
      act(() => {
        window.dispatchEvent(new CustomEvent(PREFILL_DONATE_AMOUNT_EVENT, { detail: { amount: invalid } }))
      })
    }
    expect(donateInput.value).toBe("200.000")
    expect(new FormData(donateForm).get("amount")).toBe("200000")
  })

  it("computes and renders live 1:1 sponsor match and non-double-counted milestone progress in DonateImpactPreview (DOS/Give#796)", () => {
    const sponsor = {
      sponsorName: "Công ty Ánh Dương",
      ratioNum: 1,
      ratioDen: 1,
      matchCapVnd: 50_000_000,
      remainingCapVnd: 350_000,
    }
    const milestones = [
      { id: "m1", title: "Xong móng trường", target_amount: 10_000_000, sort_order: 1 },
      { id: "m2", title: "Lợp mái lớp học", target_amount: 10_500_000, sort_order: 2 },
    ]

    // Below minAmount -> null
    expect(
      computeDonateImpactPreview({
        amountVnd: 10_000,
        minAmount: 20_000,
        activeSponsorMatch: sponsor,
        milestones,
        raised: 10_000_000,
      })
    ).toBeNull()

    // 400.000 ₫ with raised = 10.000.000 ₫:
    // - Sponsor match capped at remaining 350.000 ₫ -> total impact 750.000 ₫
    // - Next unreached milestone is m2 (10.500.000 ₫); ledger afterRaised = 10.400.000 ₫ (NOT 10.750.000 ₫!)
    const computed = computeDonateImpactPreview({
      amountVnd: 400_000,
      minAmount: 20_000,
      activeSponsorMatch: sponsor,
      milestones,
      raised: 10_000_000,
    })
    expect(computed).toEqual({
      donationVnd: 400_000,
      sponsorMatch: {
        sponsorName: "Công ty Ánh Dương",
        ratioLabel: "1:1",
        sponsorMatchVnd: 350_000,
        totalImpactVnd: 750_000,
        cappedByRemaining: true,
      },
      nextMilestone: {
        id: "m2",
        title: "Lợp mái lớp học",
        targetAmountVnd: 10_500_000,
        remainingBeforeVnd: 500_000,
        remainingAfterVnd: 100_000,
        reachesMilestone: false,
        percentAfter: 99,
      },
    })

    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "donate-amount",
            label: "Số tiền ủng hộ (đồng)",
            minAmount: 20_000,
          }),
          createElement(DonateImpactPreview, {
            amountFieldId: "donate-amount",
            minAmount: 20_000,
            activeSponsorMatch: sponsor,
            milestones,
            raised: 10_000_000,
          })
        )
      )
    })

    const strip = container.querySelector("[data-donate-impact-preview]")!
    expect(strip.getAttribute("data-active")).toBeNull()
    expect(strip.querySelector('p[aria-live="polite"]')?.textContent).toBe("")

    // Select 500.000 ₫ preset chip -> reaches milestone m2 (10.000.000 + 500.000 = 10.500.000) and caps match at 350.000
    const presetButtons = [...container.querySelectorAll<HTMLButtonElement>('[role="group"] button[type="button"]')]
    act(() => {
      presetButtons[3].click()
    })

    const activeStrip = container.querySelector("[data-donate-impact-preview]")!
    expect(activeStrip.getAttribute("data-active")).toBe("true")
    const liveParagraph = activeStrip.querySelector('p[aria-live="polite"]')!
    expect(liveParagraph.textContent).toContain("+350.000")
    expect(liveParagraph.textContent).toContain("850.000")
    expect(liveParagraph.textContent).toContain("Đủ đạt mốc “Lợp mái lớp học”")
    // Zero-custody disclosure sits in sibling InfoTip, never inside the aria-live text node
    expect(liveParagraph.textContent).not.toContain("Khoản cam kết đối ứng chưa cộng vào tổng tiền thực nhận")
    expect(activeStrip.querySelector('[role="tooltip"]')?.textContent).toContain(
      "Khoản cam kết đối ứng chưa cộng vào tổng tiền thực nhận"
    )

    // Form reset returns preview strip to inactive empty live region
    act(() => {
      container.querySelector("form")!.reset()
    })
    expect(container.querySelector("[data-donate-impact-preview]")?.getAttribute("data-active")).toBeNull()
  })

  it("renders CAMPAIGN_GOAL_PRESETS (10tr–200tr) with min-h-11 chips and VND pastes (DOS/Give#837)", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(VndAmountField, {
            id: "goal_amount",
            name: "goal_amount",
            label: "Mục tiêu (₫)",
            presetGroupLabel: "Chọn nhanh mức mục tiêu",
            presets: CAMPAIGN_GOAL_PRESETS,
            minAmount: 10_000,
            info: "Mục tiêu gợi ý theo mẫu.",
            infoId: "goal_amount_hint",
            infoLabel: "Giải thích mục tiêu gợi ý theo mẫu",
          })
        )
      )
    })

    const form = container.querySelector("form")!
    const input = container.querySelector<HTMLInputElement>("input#goal_amount")!
    const group = container.querySelector('[role="group"][aria-label="Chọn nhanh mức mục tiêu"]')!
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[type="button"]')]

    expect(buttons.map((b) => b.textContent)).toEqual([
      "10.000.000\u00a0₫",
      "20.000.000\u00a0₫",
      "50.000.000\u00a0₫",
      "100.000.000\u00a0₫",
      "200.000.000\u00a0₫",
    ])
    for (const btn of buttons) {
      expect([...btn.classList]).toContain("min-h-11")
      expect([...btn.classList]).toContain("sm:min-h-9")
      expect([...btn.classList]).toContain("motion-reduce:transition-none")
    }

    // Forwards info/infoId to Field's InfoTip and wires aria-describedby onto #goal_amount
    expect(input.getAttribute("aria-describedby")).toBe("goal_amount_hint")
    expect(container.querySelector("#goal_amount_hint")?.getAttribute("data-slot")).toBe("infotip-popover")

    act(() => {
      buttons[2].click()
    })
    expect(input.value).toBe("50.000.000")
    expect(buttons[2].getAttribute("aria-pressed")).toBe("true")
    expect(new FormData(form).getAll("goal_amount")).toEqual(["50000000"])
    expect(parseVnd(String(new FormData(form).get("goal_amount")))).toBe(50_000_000)

    // Pasting "500.000 VND", "500.000 VNĐ", and "500.000 ₫" all sanitize and submit clean digits
    input.focus()
    for (const pasted of ["500.000 VND", "500.000 VNĐ", "500.000 ₫"]) {
      input.setSelectionRange(0, input.value.length)
      act(() => {
        dispatchPaste(input, pasted)
      })
      expect(input.value).toBe("500.000")
      const submitted = String(new FormData(form).get("goal_amount"))
      expect(submitted).toBe("500000")
      expect(parseVnd(submitted)).toBe(500_000)
    }
  })

  it("syncs controlled value and syncKey updates while preserving mid-edit leading zeros (DOS/Give#837)", () => {
    const onAmountChange = vi.fn()

    const renderControlled = (value: number | null, syncKey: number) => {
      act(() => {
        root.render(
          createElement(
            "form",
            null,
            createElement(VndAmountField, {
              id: "pledge-amount",
              label: "Số tiền cam kết (đồng)",
              minAmount: 100_000,
              value,
              syncKey,
              onAmountChange,
            })
          )
        )
      })
    }

    renderControlled(200_000, 0)
    const form = container.querySelector("form")!
    const input = container.querySelector<HTMLInputElement>("input#pledge-amount")!
    expect(input.value).toBe("200.000")
    expect(new FormData(form).get("amount")).toBe("200000")

    // User types with a stateless spy: typed value is preserved (never reverted to stale prop)
    input.focus()
    act(() => {
      setInputValue(input, "350000", 6)
    })
    expect(onAmountChange).toHaveBeenLastCalledWith(350_000)
    expect(input.value).toBe("350.000")
    expect(new FormData(form).get("amount")).toBe("350000")

    // Mid-edit leading zeros ("00.000") emit null and remain editable when echoed back by stateful parent
    act(() => {
      setInputValue(input, "00.000", 0)
    })
    expect(onAmountChange).toHaveBeenLastCalledWith(null)
    renderControlled(null, 0)
    expect(input.value).toBe("00.000")

    // External tier/template switch bumps syncKey and updates visible + hidden values cleanly
    renderControlled(500_000, 1)
    expect(input.value).toBe("500.000")
    expect(new FormData(form).get("amount")).toBe("500000")

    // External clear via syncKey bump clears to empty string
    renderControlled(null, 2)
    expect(input.value).toBe("")
    expect(new FormData(form).get("amount")).toBe("")
  })
})
