// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { clearToasts, DEFAULT_TOAST_DURATION, dismissToast, getToastsSnapshot, MAX_TOASTS, toast } from "./Toast"
import { Toaster } from "./Toaster"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  clearToasts()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  clearToasts()
  vi.useRealTimers()
  restorePolyfills()
})

describe("Toast store & Toaster (Radix Toast + DESIGN.md tokens)", () => {
  it("caps active toasts at MAX_TOASTS (3), supports dismissToast and clearToasts", () => {
    const id1 = toast({ title: "Thông báo 1" })
    const id2 = toast({ title: "Thông báo 2", tone: "success" })
    const id3 = toast({ title: "Thông báo 3", tone: "danger" })
    const id4 = toast({ title: "Thông báo 4" })

    expect(MAX_TOASTS).toBe(3)
    expect(DEFAULT_TOAST_DURATION).toBe(3500)
    expect(getToastsSnapshot().map((item) => item.id)).toEqual([id2, id3, id4])
    expect(getToastsSnapshot().map((item) => item.id)).not.toContain(id1)

    dismissToast(id3)
    expect(getToastsSnapshot().map((item) => item.id)).toEqual([id2, id4])

    clearToasts()
    expect(getToastsSnapshot()).toHaveLength(0)
  })

  it("renders Toaster with mobile safe-area clearance, Give semantic tokens, opacity-only motion, and close dismissal", () => {
    act(() => {
      root.render(createElement(Toaster))
    })

    const viewport = container.querySelector<HTMLElement>('[data-slot="toast-viewport"]')!
    expect(viewport).not.toBeNull()
    expect(viewport.className).toContain("bottom-[calc(88px+env(safe-area-inset-bottom))]")
    expect(viewport.className).toContain("max-h-[calc(100dvh-6rem)]")
    expect(viewport.className).toContain("inset-x-4")
    expect(viewport.className).toContain("sm:right-6")
    expect(viewport.className).toContain("sm:bottom-6")
    expect(viewport.className).toContain("print:hidden")

    act(() => {
      toast({
        title: "Đã sao chép mã ủng hộ",
        description: "Dán vào nội dung chuyển khoản.",
        tone: "success",
      })
    })

    const toastEl = container.querySelector<HTMLElement>('[data-slot="toast"]')!
    expect(toastEl).not.toBeNull()
    expect(toastEl.getAttribute("data-tone")).toBe("success")
    expect(toastEl.className).toContain("toast-surface")
    expect(toastEl.className).toContain("bg-raised")
    expect(toastEl.className).toContain("border-primary")
    expect(toastEl.className).toContain("shadow-float")
    expect(toastEl.className).toContain("rounded-md")
    expect(toastEl.className).toContain("transition-opacity")
    expect(toastEl.className).toContain("duration-150")
    expect(toastEl.className).toContain("[transition-behavior:allow-discrete]")
    expect(toastEl.className).toContain("motion-reduce:transition-none")
    expect(toastEl.className).toContain("motion-reduce:animate-none")
    // DESIGN.md 10: no scale/lift animations.
    expect(toastEl.className).not.toContain("scale-")
    expect(toastEl.className).not.toContain("translate-")

    expect(toastEl.querySelector('[data-slot="toast-title"]')?.textContent).toBe("Đã sao chép mã ủng hộ")
    expect(toastEl.querySelector('[data-slot="toast-description"]')?.textContent).toBe("Dán vào nội dung chuyển khoản.")
    expect(toastEl.querySelector("svg")).not.toBeNull()

    const closeButton = toastEl.querySelector<HTMLButtonElement>('[data-slot="toast-close"]')!
    expect(closeButton).not.toBeNull()
    expect(closeButton.getAttribute("aria-label")).toBe("Đóng thông báo")

    act(() => {
      closeButton.click()
    })

    expect(getToastsSnapshot()).toHaveLength(0)
    expect(container.querySelector('[data-slot="toast"]')).toBeNull()
  })

  it("renders danger tone styling and auto-dismisses after default 3500ms duration", () => {
    vi.useFakeTimers()

    act(() => {
      root.render(createElement(Toaster))
    })

    act(() => {
      toast({
        title: "Không sao chép được",
        tone: "danger",
      })
    })

    const toastEl = container.querySelector<HTMLElement>('[data-slot="toast"]')!
    expect(toastEl).not.toBeNull()
    expect(toastEl.getAttribute("data-tone")).toBe("danger")
    expect(toastEl.className).toContain("border-danger")

    act(() => {
      vi.advanceTimersByTime(3499)
    })
    expect(getToastsSnapshot()).toHaveLength(1)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(getToastsSnapshot()).toHaveLength(0)
    expect(container.querySelector('[data-slot="toast"]')).toBeNull()
  })
})
