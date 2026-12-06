// @vitest-environment happy-dom
/**
 * Unit, accessibility, caret, and progressive-enhancement tests for
 * `VndAmountField` (DOS/Give#357).
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { VND_AMOUNT_PRESETS } from "@/lib/vnd-amount"

import { VndAmountField } from "./VndAmountField"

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
    expect(wrapper.querySelector('input[type="hidden"][name="amount"]')).toBeNull()
    expect(wrapper.querySelectorAll('button[type="button"]')).toHaveLength(VND_AMOUNT_PRESETS.length)
  })

  it("selects preset chips with aria-pressed and submits exact integer VND via hidden input when hydrated", () => {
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
    // DESIGN.md: no bordered chips inside a card; semantic surface/primary-soft tokens only.
    for (const btn of buttons) {
      expect(btn.getAttribute("aria-pressed")).toBe("false")
      expect([...btn.classList]).not.toContain("border")
      expect([...btn.classList].some((cls) => cls.startsWith("border-"))).toBe(false)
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

    const form = container.querySelector("form")!
    const data = new FormData(form)
    expect(data.getAll("amount")).toEqual(["200000"])
  })

  it("formats live custom input, syncs matching preset state, and handles pasted strings with dots/commas/₫/spaces/leading zeros", () => {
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

    // Paste with commas, spaces, currency symbol, and leading zeros
    act(() => {
      setInputValue(input, " 00500,000 ₫ ")
    })
    expect(input.value).toBe("500.000")
    expect(new FormData(form).get("amount")).toBe("500000")
    expect(buttons[3].getAttribute("aria-pressed")).toBe("true")

    // Edit to a custom non-preset amount
    act(() => {
      setInputValue(input, "350000")
    })
    expect(input.value).toBe("350.000")
    expect(new FormData(form).get("amount")).toBe("350000")
    expect(buttons.every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true)

    // Leading zeros only clears to empty
    act(() => {
      setInputValue(input, "000")
    })
    expect(input.value).toBe("")
    expect(new FormData(form).get("amount")).toBe("")
  })

  it("preserves caret on mid-string edits and deletes cleanly across thousand separators on Backspace/Delete", () => {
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

    // Backspace right after the dot: "200.|000" -> "20|.000"
    input.setSelectionRange(4, 4)
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }))
    })
    expect(input.value).toBe("20.000")
    expect(input.selectionStart).toBe(2)

    // Delete right before the dot: "20|.000" -> "2.0|00"
    input.setSelectionRange(2, 2)
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }))
    })
    expect(input.value).toBe("2.000")
    expect(input.selectionStart).toBe(3)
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
})
