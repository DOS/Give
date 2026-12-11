// @vitest-environment happy-dom
/**
 * Integration tests for `MonthlyForm` quick-pick VND chips, live formatting,
 * exact integer server-action submission, and zero-JS SSR fallback (DOS/Give#357).
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ActionResult } from "@/lib/errors"

const startMonthlyPlanMock = vi.hoisted(() =>
  vi.fn<(campaignId: string, state: ActionResult, form: FormData) => Promise<ActionResult>>(async () => ({
    ok: true,
    message: "ok",
  }))
)

vi.mock("./monthly-actions", () => ({ startMonthlyPlan: startMonthlyPlanMock }))

const { MonthlyForm } = await import("./MonthlyForm")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"

let container: HTMLDivElement
let root: Root

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  setter.call(input, value)
  input.setSelectionRange(value.length, value.length)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  startMonthlyPlanMock.mockClear()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("MonthlyForm quick-pick VND amounts & formatting (DOS/Give#357)", () => {
  it("submits exact integer VND amount to startMonthlyPlan when tapping a quick-pick chip", async () => {
    act(() => {
      root.render(
        createElement(MonthlyForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          defaultDay: 10,
        })
      )
    })

    const form = container.querySelector("form")!
    const presetButtons = [...form.querySelectorAll<HTMLButtonElement>('[role="group"] button[type="button"]')]
    expect(presetButtons.map((b) => b.textContent)).toEqual([
      "50.000\u00a0₫",
      "100.000\u00a0₫",
      "200.000\u00a0₫",
      "500.000\u00a0₫",
      "1.000.000\u00a0₫",
    ])

    // Tap 200.000 ₫ chip and check consent
    act(() => {
      presetButtons[2].click()
    })
    const consent = form.querySelector<HTMLInputElement>('input[name="consent"]')!
    consent.checked = true

    const visibleInput = form.querySelector<HTMLInputElement>("input#monthly-amount")!
    expect(visibleInput.value).toBe("200.000")
    expect(presetButtons[2].getAttribute("aria-pressed")).toBe("true")

    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
    })

    expect(startMonthlyPlanMock).toHaveBeenCalledTimes(1)
    const [boundId, , submitted] = startMonthlyPlanMock.mock.calls[0]
    expect(boundId).toBe(CAMPAIGN_ID)
    expect(submitted.getAll("amount")).toEqual(["200000"])
    expect(submitted.get("day_of_month")).toBe("10")
    expect(submitted.get("consent")).toBe("on")
  })

  it("formats typed custom monthly amounts and submits exact integer VND", async () => {
    act(() => {
      root.render(
        createElement(MonthlyForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Minh",
          defaultDay: 5,
        })
      )
    })

    const form = container.querySelector("form")!
    const visibleInput = form.querySelector<HTMLInputElement>("input#monthly-amount")!
    const consent = form.querySelector<HTMLInputElement>('input[name="consent"]')!
    consent.checked = true

    act(() => {
      setInputValue(visibleInput, "150,000 đ")
    })
    expect(visibleInput.value).toBe("150.000")

    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
    })

    expect(startMonthlyPlanMock).toHaveBeenCalledTimes(1)
    const [, , submitted] = startMonthlyPlanMock.mock.calls[0]
    expect(submitted.getAll("amount")).toEqual(["150000"])
  })

  it("renders a single named amount input in SSR HTML for zero-JS submission", () => {
    const html = renderToStaticMarkup(
      createElement(MonthlyForm, {
        campaignId: CAMPAIGN_ID,
        defaultName: "Lan",
        defaultDay: 5,
      })
    )
    const div = document.createElement("div")
    div.innerHTML = html

    const amountInputs = div.querySelectorAll('input[name="amount"]')
    expect(amountInputs).toHaveLength(1)
    expect(amountInputs[0].id).toBe("monthly-amount")
    expect(div.querySelector('label[for="monthly-amount"]')?.textContent).toBe("Số tiền mỗi tháng (đồng)")
  })
})
