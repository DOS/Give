// @vitest-environment happy-dom
/**
 * Integration tests for `DonateForm` quick-pick VND chips, live formatting,
 * exact integer server-action submission, and zero-JS SSR fallback (DOS/Give#357).
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ActionResult } from "@/lib/errors"

const donateMock = vi.hoisted(() =>
  vi.fn<(campaignId: string, state: ActionResult, form: FormData) => Promise<ActionResult>>(async () => ({
    ok: true,
    message: "ok",
  }))
)

vi.mock("@/app/(public)/donations/actions", () => ({ donate: donateMock }))

const { DonateForm } = await import("./DonateForm")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"

let container: HTMLDivElement
let root: Root

function dispatchPaste(input: HTMLInputElement, text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (type: string) => (type === "text" ? text : "") },
  })
  input.dispatchEvent(event)
  return event
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  donateMock.mockClear()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("DonateForm quick-pick VND amounts & formatting (DOS/Give#357)", () => {
  it("submits exact integer VND amount to donate action when selecting a quick-pick chip", async () => {
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          signedIn: true,
          ambassadorRef: "ab23cd45ef",
          ambassadorDisplayName: "CLB Sinh viên Xanh",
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

    // Tap 500.000 ₫ chip
    act(() => {
      presetButtons[3].click()
    })

    const visibleInput = form.querySelector<HTMLInputElement>("input#donate-amount")!
    expect(visibleInput.value).toBe("500.000")
    expect(presetButtons[3].getAttribute("aria-pressed")).toBe("true")

    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
    })

    expect(donateMock).toHaveBeenCalledTimes(1)
    const [boundId, , submitted] = donateMock.mock.calls[0]
    expect(boundId).toBe(CAMPAIGN_ID)
    expect(submitted.getAll("amount")).toEqual(["500000"])
    expect(submitted.get("public_name")).toBe("Lan")
    expect(submitted.get("ambassador_ref")).toBe("ab23cd45ef")
  })

  it("submits exact integer VND amount when user pastes formatted text with symbols", async () => {
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Minh",
          signedIn: false,
        })
      )
    })

    const form = container.querySelector("form")!
    const visibleInput = form.querySelector<HTMLInputElement>("input#donate-amount")!

    act(() => {
      dispatchPaste(visibleInput, "001.250.000 ₫")
    })
    expect(visibleInput.value).toBe("1.250.000")

    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
    })

    expect(donateMock).toHaveBeenCalledTimes(1)
    const [, , submitted] = donateMock.mock.calls[0]
    expect(submitted.getAll("amount")).toEqual(["1250000"])
  })

  it("renders a single named amount input in SSR HTML for zero-JS submission", () => {
    const html = renderToStaticMarkup(
      createElement(DonateForm, {
        campaignId: CAMPAIGN_ID,
        defaultName: "Lan",
        signedIn: false,
      })
    )
    const div = document.createElement("div")
    div.innerHTML = html

    const amountInputs = div.querySelectorAll('input[name="amount"]')
    expect(amountInputs).toHaveLength(1)
    expect(amountInputs[0].id).toBe("donate-amount")
    expect(div.querySelector('label[for="donate-amount"]')?.textContent).toBe("Số tiền ủng hộ (đồng)")
  })

  it("filters quick-pick presets below an explicit minAmount", () => {
    act(() => {
      root.render(
        createElement(DonateForm, {
          campaignId: CAMPAIGN_ID,
          defaultName: "Lan",
          signedIn: true,
          minAmount: 200_000,
        })
      )
    })

    const buttons = [...container.querySelectorAll<HTMLButtonElement>('[role="group"] button[type="button"]')]
    expect(buttons.map((b) => b.textContent)).toEqual(["200.000\u00a0₫", "500.000\u00a0₫", "1.000.000\u00a0₫"])
  })
})
