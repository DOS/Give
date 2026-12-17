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

  it("places day, anonymity, and message helper copy inside InfoTip disclosures (DOS/Give#837)", async () => {
    act(() => {
      root.render(
        createElement(MonthlyForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          defaultDay: 15,
        })
      )
    })

    const form = container.querySelector("form")!
    expect(form.querySelectorAll(".hint")).toHaveLength(0)

    // 1. Day selector uses Field InfoTip
    const daySelect = form.querySelector<HTMLSelectElement>("select#monthly-day")!
    expect(daySelect.getAttribute("aria-describedby")).toBe("monthly-day-info")
    const dayInfo = form.querySelector("#monthly-day-info")!
    expect(dayInfo.getAttribute("data-slot")).toBe("infotip-popover")
    expect(dayInfo.getAttribute("role")).toBe("tooltip")
    expect(dayInfo.textContent).toContain("Từ ngày 1 đến 28")

    // 2. Anonymous checkbox uses sibling InfoTip (#monthly-anonymous-hint) outside <label>
    const anonCheckbox = form.querySelector<HTMLInputElement>("input#monthly-anonymous")!
    expect(anonCheckbox.getAttribute("aria-describedby")).toBe("monthly-anonymous-hint")
    const anonInfo = form.querySelector("#monthly-anonymous-hint")!
    expect(anonInfo.getAttribute("data-slot")).toBe("infotip-popover")
    expect(anonInfo.getAttribute("role")).toBe("tooltip")
    expect(anonInfo.textContent).toContain("mỗi tháng một lần")

    const anonTrigger = anonInfo.parentElement!.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
    expect(anonTrigger.closest("label")).toBeNull()
    expect(anonCheckbox.checked).toBe(false)
    act(() => {
      anonTrigger.click()
    })
    expect(anonCheckbox.checked).toBe(false)

    // 3. Message textarea uses Field InfoTip + Vietnamese placeholder matching DonateForm
    const messageArea = form.querySelector<HTMLTextAreaElement>("textarea#monthly-message")!
    expect(messageArea.getAttribute("aria-describedby")).toBe("monthly-message-info")
    expect(messageArea.getAttribute("placeholder")).toContain("Ví dụ:")
    const messageInfo = form.querySelector("#monthly-message-info")!
    expect(messageInfo.getAttribute("data-slot")).toBe("infotip-popover")
    expect(messageInfo.textContent).toContain("Tường lời chúc")

    // 4. Pasting "500.000 VND" into #monthly-amount formats cleanly and submits "500000"
    const amountInput = form.querySelector<HTMLInputElement>("input#monthly-amount")!
    amountInput.focus()
    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: { getData: (type: string) => (type === "text" ? "500.000 VND" : "") },
    })
    act(() => {
      amountInput.dispatchEvent(pasteEvent)
    })
    expect(amountInput.value).toBe("500.000")

    const consent = form.querySelector<HTMLInputElement>('input[name="consent"]')!
    consent.checked = true
    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
    })
    expect(startMonthlyPlanMock).toHaveBeenCalledTimes(1)
    expect(startMonthlyPlanMock.mock.calls[0][2].getAll("amount")).toEqual(["500000"])
  })
})
