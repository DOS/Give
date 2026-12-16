// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/Dialog"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

const FORBIDDEN_MOTION_CLASS = /\b(?:scale-\d+|zoom-(?:in|out)|slide-(?:in|out)|animate-(?:in|out|bounce|pulse))\b/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

async function flushFocus() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function dismissOverlay(overlay: HTMLElement) {
  await flushFocus()
  act(() => {
    overlay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
    overlay.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }))
    overlay.click()
  })
  await flushFocus()
  await flushFocus()
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  restorePolyfills()
  vi.restoreAllMocks()
})

describe("Dialog primitive (DOS/Give#497)", () => {
  it("exports all shadcn/ui Dialog primitives", () => {
    for (const primitive of [
      Dialog,
      DialogTrigger,
      DialogPortal,
      DialogOverlay,
      DialogContent,
      DialogHeader,
      DialogTitle,
      DialogDescription,
      DialogFooter,
      DialogClose,
    ]) {
      expect(typeof primitive).toBe("function")
    }
  })

  it("opens via DialogTrigger, links aria-labelledby and aria-describedby, traps Tab, and restores focus on Escape", async () => {
    act(() => {
      root.render(
        createElement(
          Dialog,
          null,
          createElement(DialogTrigger, { id: "open-trigger" }, "Mở hộp thoại"),
          createElement(
            DialogContent,
            null,
            createElement(
              DialogHeader,
              null,
              createElement(DialogTitle, null, "Xác nhận thao tác"),
              createElement(DialogDescription, null, "Hành động này sẽ lưu cấu hình mới.")
            ),
            createElement(
              DialogFooter,
              null,
              createElement("button", { type: "button", id: "primary-action" }, "Đồng ý")
            )
          )
        )
      )
    })

    const trigger = container.querySelector<HTMLButtonElement>("#open-trigger")!
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    act(() => {
      trigger.focus()
      trigger.click()
    })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const overlay = document.body.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')!
    const title = dialog.querySelector<HTMLElement>('[data-slot="dialog-title"]')!
    const description = dialog.querySelector<HTMLElement>('[data-slot="dialog-description"]')!
    const primaryAction = dialog.querySelector<HTMLButtonElement>("#primary-action")!
    const closeButton = dialog.querySelector<HTMLButtonElement>('button[aria-label="Đóng"]')!

    expect(dialog).not.toBeNull()
    expect(overlay).not.toBeNull()
    expect(dialog.getAttribute("aria-modal")).toBe("true")
    expect(dialog.getAttribute("aria-labelledby")).toBe(title.id)
    expect(dialog.getAttribute("aria-describedby")).toBe(description.id)
    expect(title.textContent).toBe("Xác nhận thao tác")
    expect(description.textContent).toBe("Hành động này sẽ lưu cấu hình mới.")

    // Tab trapping cycles between the first and last focusable controls inside DialogContent
    act(() => {
      primaryAction.focus()
      primaryAction.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }))
    })
    expect(document.activeElement).toBe(closeButton)

    act(() => {
      closeButton.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }))
    })
    expect(document.activeElement).toBe(primaryAction)

    // Escape closes dialog and restores focus to DialogTrigger
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await flushFocus()

    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it("closes via built-in close button and backdrop overlay without missing-description warnings", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    function ControlledFixture() {
      const [open, setOpen] = useState(false)
      return createElement(
        Dialog,
        { open, onOpenChange: setOpen },
        createElement(DialogTrigger, { id: "controlled-trigger" }, "Mở"),
        createElement(
          DialogContent,
          { "aria-describedby": undefined },
          createElement(DialogHeader, null, createElement(DialogTitle, null, "Không có mô tả")),
          createElement(DialogFooter, null, createElement(DialogClose, { id: "custom-close" }, "Đóng lại"))
        )
      )
    }

    act(() => {
      root.render(createElement(ControlledFixture))
    })

    const trigger = container.querySelector<HTMLButtonElement>("#controlled-trigger")!

    // Open and close via built-in close icon button
    act(() => {
      trigger.click()
    })
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.getAttribute("aria-describedby")).toBeNull()
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()

    const builtInClose = dialog.querySelector<HTMLButtonElement>('button[aria-label="Đóng"]')!
    act(() => {
      builtInClose.click()
    })
    await flushFocus()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    // Re-open and close via backdrop overlay pointer click
    act(() => {
      trigger.click()
    })
    const overlay = document.body.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')!
    await dismissOverlay(overlay)

    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it("uses only Give semantic tokens, 150ms opacity-only motion, and overscroll containment (DESIGN.md 4, 5, 6, 10)", () => {
    act(() => {
      root.render(
        createElement(
          Dialog,
          { open: true },
          createElement(
            DialogContent,
            null,
            createElement(
              DialogHeader,
              null,
              createElement(DialogTitle, null, "Kiểm tra token"),
              createElement(DialogDescription, null, "Mô tả phụ")
            )
          )
        )
      )
    })

    const overlay = document.body.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')!
    const dialog = document.body.querySelector<HTMLElement>('[data-slot="dialog-content"]')!
    const grabber = dialog.querySelector<HTMLElement>('[data-slot="dialog-grabber"]')!
    const title = dialog.querySelector<HTMLElement>('[data-slot="dialog-title"]')!
    const description = dialog.querySelector<HTMLElement>('[data-slot="dialog-description"]')!
    const closeButton = dialog.querySelector<HTMLElement>('button[aria-label="Đóng"]')!

    // Semantic tokens + DESIGN.md elevation/shape/focus rules + v2 mobile Bottom Sheet
    expect(overlay.className).toContain("dialog-overlay")
    expect(overlay.className).toContain("bg-scrim")
    expect(overlay.className).toContain("overflow-hidden")
    expect(overlay.className).toContain("overscroll-contain")
    expect(overlay.className).toContain("transition-opacity")
    expect(overlay.className).toContain("duration-150")
    expect(overlay.className).toContain("starting:opacity-0")
    expect(overlay.className).toContain("[transition-behavior:allow-discrete]")
    expect(overlay.className).toContain("max-sm:items-end")
    expect(overlay.className).toContain("max-sm:p-0")
    expect(overlay.className).toContain("motion-reduce:transition-none")
    expect(overlay.className).toContain("motion-reduce:animate-none")

    expect(dialog.className).toContain("dialog-content")
    expect(dialog.className).toContain("bg-raised")
    expect(dialog.className).toContain("border-border")
    expect(dialog.className).toContain("shadow-float")
    expect(dialog.className).toContain("rounded-md")
    expect(dialog.className).toContain("max-h-[calc(100dvh-2rem)]")
    expect(dialog.className).toContain("max-sm:max-h-[88dvh]")
    expect(dialog.className).toContain("max-sm:max-w-none")
    expect(dialog.className).toContain("max-sm:rounded-t-md")
    expect(dialog.className).toContain("max-sm:rounded-b-none")
    expect(dialog.className).toContain("max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]")
    expect(dialog.className).toContain("overscroll-contain")
    expect(dialog.className).toContain("transition-opacity")
    expect(dialog.className).toContain("duration-150")
    expect(dialog.className).toContain("starting:opacity-0")
    expect(dialog.className).toContain("[transition-behavior:allow-discrete]")
    expect(dialog.className).toContain("motion-reduce:transition-none")
    expect(dialog.className).toContain("motion-reduce:animate-none")

    expect(grabber).not.toBeNull()
    expect(grabber.getAttribute("aria-hidden")).toBe("true")
    expect(grabber.className).toContain("bg-border")
    expect(grabber.className).toContain("rounded")
    expect(grabber.className).toContain("sm:hidden")
    expect(grabber.className).not.toContain("rounded-full")

    expect(title.className).toContain("text-fg")
    expect(description.className).toContain("text-muted")
    expect(closeButton.className).toContain("size-11")
    expect(closeButton.className).toContain("focus-visible:-outline-offset-4")

    for (const el of [overlay, dialog, grabber, title, description, closeButton]) {
      expect(el.className).not.toMatch(RAW_PALETTE_CLASS)
      expect(el.className).not.toMatch(FORBIDDEN_MOTION_CLASS)
    }

    const cssPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../app/globals.css")
    const css = readFileSync(cssPath, "utf8")
    expect(css).toContain("transition-property: opacity, display, overlay;")
    expect(css).toContain("transition-property: opacity, translate, display, overlay;")
    expect(css).toContain("transition-behavior: allow-discrete;")
  })
})
