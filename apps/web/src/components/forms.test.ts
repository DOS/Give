// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"
import type { ActionResult } from "@/lib/errors"

import { ActionForm, SubmitButton } from "./forms"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  clearToasts()
  vi.restoreAllMocks()
})

describe("ActionForm toast & inline feedback (DOS/Give#503)", () => {
  it("renders inline status message and publishes a success toast on ok ActionResult", async () => {
    const action = vi.fn(async (): Promise<ActionResult> => ({
      ok: true,
      message: "Đã lưu thay đổi.",
    }))

    act(() => {
      root.render(
        createElement(
          ActionForm,
          { action, resetOnSuccess: true } as unknown as ComponentProps<typeof ActionForm>,
          createElement("input", { name: "note", defaultValue: "Ghi chú ban đầu" }),
          createElement(SubmitButton, {} as ComponentProps<typeof SubmitButton>, "Lưu")
        )
      )
    })

    const form = container.querySelector<HTMLFormElement>("form")!
    const input = container.querySelector<HTMLInputElement>('input[name="note"]')!
    input.value = "Ghi chú mới"

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })

    expect(action).toHaveBeenCalledTimes(1)
    const status = container.querySelector<HTMLParagraphElement>('p[role="status"]')!
    expect(status).not.toBeNull()
    expect(status.textContent).toBe("Đã lưu thay đổi.")
    expect(status.className).toContain("text-primary")
    expect(input.value).toBe("Ghi chú ban đầu")

    expect(getToastsSnapshot()).toHaveLength(1)
    expect(getToastsSnapshot()[0]).toMatchObject({
      title: "Đã lưu thay đổi.",
      tone: "success",
    })
  })

  it("renders inline alert message and publishes a danger toast on error ActionResult", async () => {
    const action = vi.fn(async (): Promise<ActionResult> => ({
      ok: false,
      message: "Vui lòng kiểm tra lại thông tin.",
    }))

    act(() => {
      root.render(
        createElement(
          ActionForm,
          { action } as unknown as ComponentProps<typeof ActionForm>,
          createElement("input", { name: "title", defaultValue: "Chiến dịch" }),
          createElement(SubmitButton, {} as ComponentProps<typeof SubmitButton>, "Gửi")
        )
      )
    })

    const form = container.querySelector<HTMLFormElement>("form")!

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })

    const alert = container.querySelector<HTMLParagraphElement>('p[role="alert"]')!
    expect(alert).not.toBeNull()
    expect(alert.textContent).toBe("Vui lòng kiểm tra lại thông tin.")
    expect(alert.className).toContain("text-danger")

    expect(getToastsSnapshot()).toHaveLength(1)
    expect(getToastsSnapshot()[0]).toMatchObject({
      title: "Vui lòng kiểm tra lại thông tin.",
      tone: "danger",
    })
  })
})
