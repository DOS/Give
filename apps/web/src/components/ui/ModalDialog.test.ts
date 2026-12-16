// @vitest-environment happy-dom
import { act, createElement, useEffect, useState, type ComponentProps, type RefObject } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ModalDialog } from "@/components/ui/ModalDialog"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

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

function ModalFixture({
  initialOpen = false,
  onCloseSpy,
  triggerRef,
}: {
  initialOpen?: boolean
  onCloseSpy?: () => void
  triggerRef: RefObject<HTMLButtonElement | null>
}) {
  const [open, setOpen] = useState(initialOpen)

  return createElement(
    "div",
    null,
    createElement(
      "button",
      {
        ref: triggerRef,
        id: "open-modal",
        type: "button",
        onClick: () => setOpen(true),
      },
      "Mở hộp thoại"
    ),
    createElement(
      ModalDialog,
      {
        open,
        onClose: () => {
          onCloseSpy?.()
          setOpen(false)
        },
        titleId: "poster-modal-title",
        title: "Tải poster QR",
        returnFocusRef: triggerRef,
      } as ComponentProps<typeof ModalDialog>,
      createElement("p", { className: "mt-2 text-sm text-muted" }, "Nội dung hộp thoại"),
      createElement(
        "button",
        {
          id: "modal-action",
          type: "button",
          onClick: () => setOpen(false),
        },
        "Xong"
      )
    )
  )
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

describe("ModalDialog (DOS/Give#497)", () => {
  it("renders safely on the server when closed or open without leaking markup", () => {
    const closedHtml = renderToStaticMarkup(
      createElement(
        ModalDialog,
        { open: false, onClose: () => {}, titleId: "ssr-title", title: "Tiêu đề" } as ComponentProps<
          typeof ModalDialog
        >,
        createElement("p", null, "Nội dung")
      )
    )
    expect(closedHtml).toBe("")

    const openHtml = renderToStaticMarkup(
      createElement(
        ModalDialog,
        { open: true, onClose: () => {}, titleId: "ssr-title", title: "Tiêu đề" } as ComponentProps<typeof ModalDialog>,
        createElement("p", null, "Nội dung")
      )
    )
    expect(openHtml).toBe("")
  })

  it("opens with titleId / aria-labelledby, focuses the 44px close button, traps Tab, and restores focus to returnFocusRef on Escape", async () => {
    const onCloseSpy = vi.fn()
    const triggerRef: RefObject<HTMLButtonElement | null> = { current: null }
    act(() => {
      root.render(createElement(ModalFixture, { onCloseSpy, triggerRef }))
    })

    const trigger = container.querySelector<HTMLButtonElement>("#open-modal")!
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    act(() => {
      trigger.focus()
      trigger.click()
    })

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    const overlay = document.body.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')!
    const heading = dialog.querySelector<HTMLHeadingElement>("h2#poster-modal-title")!
    const closeBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Đóng"]')!
    const actionBtn = dialog.querySelector<HTMLButtonElement>("#modal-action")!

    expect(dialog).not.toBeNull()
    expect(dialog.getAttribute("aria-modal")).toBe("true")
    expect(dialog.getAttribute("aria-labelledby")).toBe("poster-modal-title")
    expect(heading.textContent).toBe("Tải poster QR")
    expect(document.activeElement).toBe(closeBtn)

    // Semantic token & DESIGN.md v2 mobile Bottom Sheet compliance
    const grabber = dialog.querySelector<HTMLElement>('[data-slot="dialog-grabber"]')!
    expect(grabber).not.toBeNull()
    expect(grabber.getAttribute("aria-hidden")).toBe("true")
    expect(grabber.className).toContain("bg-border")
    expect(grabber.className).toContain("sm:hidden")
    expect(dialog.className).toContain("bg-raised")
    expect(dialog.className).toContain("border-border")
    expect(dialog.className).toContain("rounded-md")
    expect(dialog.className).toContain("shadow-float")
    expect(dialog.className).toContain("overscroll-contain")
    expect(dialog.className).toContain("max-sm:max-h-[88dvh]")
    expect(dialog.className).toContain("max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]")
    expect(overlay.className).toContain("bg-scrim")
    expect(overlay.className).toContain("max-sm:items-end")
    expect(closeBtn.className).toContain("size-11")
    expect(closeBtn.className).toContain("focus-visible:-outline-offset-4")
    expect(dialog.className).not.toMatch(RAW_PALETTE_CLASS)
    expect(overlay.className).not.toMatch(RAW_PALETTE_CLASS)

    // Tab trap cycles inside modal
    act(() => {
      closeBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }))
    })
    expect(document.activeElement).toBe(actionBtn)

    act(() => {
      actionBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }))
    })
    expect(document.activeElement).toBe(closeBtn)

    // Escape closes and returns focus to returnFocusRef
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await flushFocus()

    expect(onCloseSpy).toHaveBeenCalledTimes(1)
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it("dismisses via close button and backdrop overlay, restoring focus to returnFocusRef each time", async () => {
    const onCloseSpy = vi.fn()
    const triggerRef: RefObject<HTMLButtonElement | null> = { current: null }
    act(() => {
      root.render(createElement(ModalFixture, { onCloseSpy, triggerRef }))
    })

    const trigger = container.querySelector<HTMLButtonElement>("#open-modal")!

    // Dismiss via close button
    act(() => {
      trigger.click()
    })
    const closeBtn = document.body.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Đóng"]')!
    act(() => {
      closeBtn.click()
    })
    await flushFocus()

    expect(onCloseSpy).toHaveBeenCalledTimes(1)
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    // Dismiss via backdrop overlay pointer interaction
    act(() => {
      trigger.click()
    })
    const overlay = document.body.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')!
    await dismissOverlay(overlay)

    expect(onCloseSpy).toHaveBeenCalledTimes(2)
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it("mounts children synchronously on first open commit so parent useEffect([open]) sees mounted DOM", () => {
    const seenWidths: number[] = []

    function CanvasInModalFixture() {
      const [open, setOpen] = useState(false)

      useEffect(() => {
        if (!open) return
        const canvas = document.body.querySelector<HTMLCanvasElement>("#modal-preview-canvas")
        if (!canvas) return
        canvas.width = 1080
        seenWidths.push(canvas.width)
      }, [open])

      return createElement(
        "div",
        null,
        createElement("button", { id: "open-canvas", type: "button", onClick: () => setOpen(true) }, "Mở"),
        createElement(
          ModalDialog,
          { open, onClose: () => setOpen(false), titleId: "canvas-title", title: "Xem trước" } as ComponentProps<
            typeof ModalDialog
          >,
          createElement("canvas", { id: "modal-preview-canvas" })
        )
      )
    }

    act(() => {
      root.render(createElement(CanvasInModalFixture))
    })

    act(() => {
      container.querySelector<HTMLButtonElement>("#open-canvas")!.click()
    })

    expect(seenWidths).toEqual([1080])
    expect(document.body.querySelector<HTMLCanvasElement>("#modal-preview-canvas")?.width).toBe(1080)
  })
})
