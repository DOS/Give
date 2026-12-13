// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, useState, type RefObject } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PiiRedactionModal, type PiiRedactionSaveResult } from "@/components/disbursements/PiiRedactionModal"
import type { DetectedPiiRiskItem } from "@/lib/disbursement-receipt"
import type { RedactionBox, renderRedactedImageBlob } from "@/lib/pii-redaction-canvas"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
let createdUrls: string[]
let revokedUrls: string[]
let originalCreateObjectURL: typeof URL.createObjectURL | undefined
let originalRevokeObjectURL: typeof URL.revokeObjectURL | undefined
let originalImage: typeof Image | undefined

function makeImageFile(name = "hoa-don-vien-phi.jpg", type = "image/jpeg"): File {
  return new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])], name, { type })
}

async function flushUi() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function mockCanvasRect(canvas: HTMLCanvasElement, rect = { left: 100, top: 50, width: 400, height: 200 }) {
  Object.defineProperty(canvas, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: rect.left,
      top: rect.top,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      width: rect.width,
      height: rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }),
  })
  if (typeof canvas.setPointerCapture !== "function") {
    Object.defineProperty(canvas, "setPointerCapture", {
      configurable: true,
      value: vi.fn(),
    })
  }
  if (typeof canvas.releasePointerCapture !== "function") {
    Object.defineProperty(canvas, "releasePointerCapture", {
      configurable: true,
      value: vi.fn(),
    })
  }
}

function dragOnCanvas(
  canvas: HTMLCanvasElement,
  from: { clientX: number; clientY: number },
  to: { clientX: number; clientY: number },
  pointerId = 1
) {
  act(() => {
    canvas.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId,
        button: 0,
        clientX: from.clientX,
        clientY: from.clientY,
      })
    )
  })
  act(() => {
    canvas.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        pointerId,
        button: 0,
        clientX: to.clientX,
        clientY: to.clientY,
      })
    )
  })
  act(() => {
    canvas.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        pointerId,
        button: 0,
        clientX: to.clientX,
        clientY: to.clientY,
      })
    )
  })
}

function findButtonByText(text: string): HTMLButtonElement | null {
  const buttons = Array.from(document.body.querySelectorAll("button"))
  return buttons.find((btn) => (btn.textContent ?? "").includes(text)) ?? null
}

function ModalHarness({
  file,
  initialOpen = true,
  aiHints,
  initialBoxes,
  renderBlobImpl,
  triggerRef,
  onSave,
  onCloseSpy,
}: {
  file: File
  initialOpen?: boolean
  aiHints?: readonly DetectedPiiRiskItem[]
  initialBoxes?: readonly RedactionBox[]
  renderBlobImpl?: typeof renderRedactedImageBlob
  triggerRef?: RefObject<HTMLButtonElement | null>
  onSave?: (result: PiiRedactionSaveResult) => void
  onCloseSpy?: () => void
}) {
  const [open, setOpen] = useState(initialOpen)

  return createElement(
    "div",
    null,
    createElement(
      "button",
      {
        ref: triggerRef,
        id: "open-pii-modal",
        type: "button",
        onClick: () => setOpen(true),
      },
      "Mở trình che PII"
    ),
    createElement(PiiRedactionModal, {
      open,
      file,
      aiHints,
      initialBoxes,
      returnFocusRef: triggerRef,
      renderBlobImpl,
      onClose: () => {
        onCloseSpy?.()
        setOpen(false)
      },
      onSave: (result) => {
        onSave?.(result)
        setOpen(false)
      },
    })
  )
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)

  createdUrls = []
  revokedUrls = []
  originalCreateObjectURL = URL.createObjectURL
  originalRevokeObjectURL = URL.revokeObjectURL
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:pii-modal-${createdUrls.length + 1}`
    createdUrls.push(url)
    return url
  })
  URL.revokeObjectURL = vi.fn((url: string) => {
    revokedUrls.push(url)
  })

  originalImage = globalThis.Image
  class FakeImage {
    naturalWidth = 1000
    naturalHeight = 500
    width = 1000
    height = 500
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    private _src = ""

    get src() {
      return this._src
    }
    set src(value: string) {
      this._src = value
      queueMicrotask(() => {
        this.onload?.()
      })
    }
  }
  globalThis.Image = FakeImage as unknown as typeof Image
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  restorePolyfills()
  if (originalCreateObjectURL) URL.createObjectURL = originalCreateObjectURL
  if (originalRevokeObjectURL) URL.revokeObjectURL = originalRevokeObjectURL
  if (originalImage) globalThis.Image = originalImage
  vi.restoreAllMocks()
})

describe("PiiRedactionModal (DOS/Give#640)", () => {
  it("renders safely during SSR without leaking markup when closed", () => {
    const closedHtml = renderToStaticMarkup(
      createElement(PiiRedactionModal, {
        open: false,
        file: makeImageFile(),
        onClose: () => {},
        onSave: () => {},
      })
    )
    expect(closedHtml).toBe("")
  })

  it("opens Radix ModalDialog with accessible semantics, Escape dismiss, return focus, and object URL cleanup", async () => {
    const onCloseSpy = vi.fn()
    const file = makeImageFile()
    const triggerRef: RefObject<HTMLButtonElement | null> = { current: null }

    act(() => {
      root.render(createElement(ModalHarness, { file, initialOpen: false, triggerRef, onCloseSpy }))
    })
    await flushUi()

    const trigger = document.getElementById("open-pii-modal") as HTMLButtonElement
    expect(trigger).not.toBeNull()
    trigger.focus()

    act(() => {
      trigger.click()
    })
    await flushUi()

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement | null
    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute("aria-modal")).toBe("true")
    expect(dialog?.getAttribute("aria-labelledby")).toBeTruthy()

    // Every button inside the modal explicitly declares type="button"
    const modalButtons = Array.from(dialog?.querySelectorAll("button") ?? [])
    expect(modalButtons.length).toBeGreaterThan(0)
    for (const btn of modalButtons) {
      expect(btn.getAttribute("type")).toBe("button")
    }

    // Canvas disables native touch gestures for smooth mobile pointer drawing
    const canvas = dialog?.querySelector<HTMLCanvasElement>("[data-pii-canvas]")
    expect(canvas).not.toBeNull()
    expect(canvas?.style.touchAction).toBe("none")

    expect(createdUrls).toHaveLength(1)

    // Escape closes modal, revokes preview URL, and returns focus to trigger
    act(() => {
      dialog?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await flushUi()
    await flushUi()

    expect(onCloseSpy).toHaveBeenCalledTimes(1)
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(revokedUrls).toEqual(createdUrls)
    expect(document.activeElement).toBe(trigger)
  })

  it("draws redaction boxes with Pointer Events, toggles solid/pixelate, supports undo, keyboard delete, and clear all", async () => {
    const file = makeImageFile()

    act(() => {
      root.render(createElement(ModalHarness, { file, initialOpen: true }))
    })
    await flushUi()

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    const canvas = dialog.querySelector<HTMLCanvasElement>("[data-pii-canvas]")!
    mockCanvasRect(canvas, { left: 100, top: 50, width: 400, height: 200 })

    // Save button is disabled while 0 boxes exist
    const saveBtn = findButtonByText("Lưu bản đã che vào chứng từ")!
    expect(saveBtn.disabled).toBe(true)

    // Tiny accidental tap (< 1%) is ignored
    dragOnCanvas(canvas, { clientX: 120, clientY: 70 }, { clientX: 121, clientY: 71 })
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(0)

    // Draw box 1 in default "solid" mode: (140, 70) -> (260, 130) => x:0.1, y:0.1, w:0.3, h:0.3
    dragOnCanvas(canvas, { clientX: 140, clientY: 70 }, { clientX: 260, clientY: 130 })
    await flushUi()

    let chips = dialog.querySelectorAll("[data-remove-box]")
    expect(chips).toHaveLength(1)
    expect(chips[0].textContent).toContain("Xóa vùng che #1")
    expect(chips[0].textContent).toContain("Bôi đen")
    expect(saveBtn.disabled).toBe(false)

    // Switch style to "Làm mờ ô vuông" (pixelate)
    const pixelateBtn = findButtonByText("Làm mờ ô vuông")!
    act(() => {
      pixelateBtn.click()
    })
    await flushUi()
    expect(pixelateBtn.getAttribute("aria-pressed")).toBe("true")

    // Draw box 2 in pixelate mode: (300, 150) -> (460, 230)
    dragOnCanvas(canvas, { clientX: 300, clientY: 150 }, { clientX: 460, clientY: 230 })
    await flushUi()

    chips = dialog.querySelectorAll("[data-remove-box]")
    expect(chips).toHaveLength(2)
    expect(chips[1].textContent).toContain("Xóa vùng che #2")
    expect(chips[1].textContent).toContain("Làm mờ")

    // Tap inside box 1 selects it via hitTestRedactionBox
    dragOnCanvas(canvas, { clientX: 180, clientY: 95 }, { clientX: 180, clientY: 95 })
    await flushUi()
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(2)

    // Undo removes the last drawn box (#2)
    const undoBtn = findButtonByText("Hoàn tác vùng cuối")!
    act(() => {
      undoBtn.click()
    })
    await flushUi()
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(1)

    // Add another box and delete box #1 via its keyboard-accessible chip button
    dragOnCanvas(canvas, { clientX: 300, clientY: 150 }, { clientX: 460, clientY: 230 })
    await flushUi()
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(2)

    const removeFirstBtn = dialog.querySelector<HTMLButtonElement>("[data-remove-box]")!
    expect(removeFirstBtn).not.toBeNull()
    act(() => {
      removeFirstBtn.click()
    })
    await flushUi()
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(1)

    // Clear all removes remaining boxes
    const clearBtn = findButtonByText("Xóa tất cả")!
    act(() => {
      clearBtn.click()
    })
    await flushUi()
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(0)
    expect(saveBtn.disabled).toBe(true)
  })

  it("never auto-applies AI PII hints; applies them only when organizer clicks the explicit 1-tap button", async () => {
    const aiHints: DetectedPiiRiskItem[] = [
      {
        id: "pii-1",
        kind: "cccd_cmnd",
        severity: "high",
        labelVi: "Số CCCD",
        adviceVi: "Cần che kín số CCCD trước khi công khai.",
        approxBox: { x: 0.1, y: 0.2, width: 0.3, height: 0.12 },
      },
      {
        id: "pii-2",
        kind: "phone",
        severity: "high",
        labelVi: "Số điện thoại",
        adviceVi: "Cần che kín số điện thoại cá nhân.",
        approxBox: { x: 0.5, y: 0.6, width: 0.25, height: 0.1 },
      },
      {
        // Null approxBox should not produce a drawable box
        id: "pii-3",
        kind: "personal_address",
        severity: "medium",
        labelVi: "Địa chỉ nhà riêng",
        adviceVi: "Kiểm tra và che địa chỉ nếu là nhà riêng.",
        approxBox: null,
      },
    ]

    act(() => {
      root.render(createElement(ModalHarness, { file: makeImageFile(), initialOpen: true, aiHints }))
    })
    await flushUi()

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    // Zero boxes initially — NEVER auto-applied!
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(0)

    const applyHintsBtn = findButtonByText("Áp dụng khung gợi ý che PII")!
    expect(applyHintsBtn).not.toBeNull()

    act(() => {
      applyHintsBtn.click()
    })
    await flushUi()

    // 2 valid approxBox hints added (null approxBox skipped)
    const chips = dialog.querySelectorAll("[data-remove-box]")
    expect(chips).toHaveLength(2)

    // Clicking again deduplicates overlapping hints instead of duplicating boxes
    act(() => {
      applyHintsBtn.click()
    })
    await flushUi()
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(2)
  })

  it("exports redacted image 100% locally via renderBlobImpl with safe filename and zero network calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const onSave = vi.fn()
    const renderedBlob = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: "image/webp" })
    const renderBlobImpl = vi.fn<typeof renderRedactedImageBlob>(async () => ({
      blob: renderedBlob,
      mimeType: "image/webp",
      width: 1000,
      height: 500,
      appliedBoxes: 1,
    }))

    const initialBoxes: RedactionBox[] = [
      { id: "init-1", x: 0.1, y: 0.1, width: 0.3, height: 0.2, style: "solid", source: "manual" },
    ]

    act(() => {
      root.render(
        createElement(ModalHarness, {
          file: makeImageFile("biên nhận CCCD.jpg", "image/jpeg"),
          initialOpen: true,
          initialBoxes,
          renderBlobImpl,
          onSave,
        })
      )
    })
    await flushUi()

    const saveBtn = findButtonByText("Lưu bản đã che vào chứng từ")!
    expect(saveBtn.disabled).toBe(false)

    await act(async () => {
      saveBtn.click()
      await Promise.resolve()
    })
    await flushUi()

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(renderBlobImpl).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledTimes(1)

    const saved = onSave.mock.calls[0][0] as PiiRedactionSaveResult
    expect(saved.file).toBeInstanceOf(File)
    expect(saved.file.type).toBe("image/webp")
    expect(saved.file.name).toMatch(/-da-che\.webp$/)
    expect(saved.appliedBoxes).toBe(1)
    expect(saved.width).toBe(1000)
    expect(saved.height).toBe(500)
  })

  it("shows a calm Vietnamese error and preserves drawn boxes when local rendering fails", async () => {
    const onSave = vi.fn()
    const renderBlobImpl = vi.fn<typeof renderRedactedImageBlob>(async () => {
      throw new Error("Canvas bị khóa")
    })
    const initialBoxes: RedactionBox[] = [
      { id: "init-1", x: 0.1, y: 0.1, width: 0.25, height: 0.2, style: "pixelate", source: "manual" },
    ]

    act(() => {
      root.render(
        createElement(ModalHarness, {
          file: makeImageFile(),
          initialOpen: true,
          initialBoxes,
          renderBlobImpl,
          onSave,
        })
      )
    })
    await flushUi()

    const saveBtn = findButtonByText("Lưu bản đã che vào chứng từ")!
    await act(async () => {
      saveBtn.click()
      await Promise.resolve()
    })
    await flushUi()

    expect(onSave).not.toHaveBeenCalled()
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).not.toBeNull()
    expect(dialog.querySelector("[data-redaction-save-error]")?.textContent).toContain("Canvas bị khóa")
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(1)
  })

  it("maps pointer coordinates accurately on a portrait 600x1200 receipt without letterboxing drift", async () => {
    class PortraitImage {
      naturalWidth = 600
      naturalHeight = 1200
      width = 600
      height = 1200
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      private _src = ""
      get src() {
        return this._src
      }
      set src(value: string) {
        this._src = value
        queueMicrotask(() => {
          this.onload?.()
        })
      }
    }
    globalThis.Image = PortraitImage as unknown as typeof Image

    const capturedBoxes: RedactionBox[] = []
    const renderBlobImpl = vi.fn<typeof renderRedactedImageBlob>(async (_file, boxes) => {
      capturedBoxes.push(...boxes)
      return {
        blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }),
        mimeType: "image/webp",
        width: 600,
        height: 1200,
        appliedBoxes: boxes.length,
      }
    })
    const onSave = vi.fn()

    act(() => {
      root.render(
        createElement(ModalHarness, {
          file: makeImageFile("hoa-don-doc.jpg"),
          initialOpen: true,
          renderBlobImpl,
          onSave,
        })
      )
    })
    await flushUi()

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    const canvas = dialog.querySelector<HTMLCanvasElement>("[data-pii-canvas]")!
    const canvasClasses = canvas.className.split(/\s+/)
    expect(canvasClasses).toContain("w-auto")
    expect(canvasClasses).toContain("max-w-full")
    expect(canvasClasses).not.toContain("w-full")
    expect(canvasClasses).not.toContain("object-contain")
    expect(canvas.width).toBe(600)
    expect(canvas.height).toBe(1200)

    // Simulate a wider container box (400x400) where the 1:2 portrait image occupies the centered 200x400 strip (x in [100..300]).
    mockCanvasRect(canvas, { left: 0, top: 0, width: 400, height: 400 })
    // Drag from (150, 100) to (250, 300) => x: (150-100)/200 = 0.25, w: 0.5, y: 100/400 = 0.25, h: 0.5
    dragOnCanvas(canvas, { clientX: 150, clientY: 100 }, { clientX: 250, clientY: 300 })
    await flushUi()

    await act(async () => {
      findButtonByText("Lưu bản đã che vào chứng từ")!.click()
      await Promise.resolve()
    })
    await flushUi()

    expect(onSave).toHaveBeenCalledTimes(1)
    expect(capturedBoxes).toHaveLength(1)
    expect(capturedBoxes[0].x).toBeCloseTo(0.25, 3)
    expect(capturedBoxes[0].y).toBeCloseTo(0.25, 3)
    expect(capturedBoxes[0].width).toBeCloseTo(0.5, 3)
    expect(capturedBoxes[0].height).toBeCloseTo(0.5, 3)
  })

  it("ignores pointer drags before image loads and ignores late save completion after modal closes", async () => {
    class DelayedImage {
      naturalWidth = 800
      naturalHeight = 600
      width = 800
      height = 600
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      src = ""
    }
    globalThis.Image = DelayedImage as unknown as typeof Image

    let resolveRender: ((value: Awaited<ReturnType<typeof renderRedactedImageBlob>>) => void) | null = null
    const renderBlobImpl = vi.fn<typeof renderRedactedImageBlob>(
      () =>
        new Promise((resolve) => {
          resolveRender = resolve
        })
    )
    const onSave = vi.fn()
    const initialBoxes: RedactionBox[] = [
      { id: "init-1", x: 0.1, y: 0.1, width: 0.2, height: 0.2, style: "solid", source: "manual" },
    ]

    act(() => {
      root.render(
        createElement(ModalHarness, {
          file: makeImageFile(),
          initialOpen: true,
          initialBoxes,
          renderBlobImpl,
          onSave,
        })
      )
    })
    await flushUi()

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    const canvas = dialog.querySelector<HTMLCanvasElement>("[data-pii-canvas]")!
    mockCanvasRect(canvas, { left: 0, top: 0, width: 400, height: 300 })

    // Pointer drag while image has NOT finished loading must be ignored (still only 1 initial box)
    dragOnCanvas(canvas, { clientX: 50, clientY: 50 }, { clientX: 250, clientY: 200 })
    await flushUi()
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(1)

    // Start saving, then close the modal before render resolves
    act(() => {
      findButtonByText("Lưu bản đã che vào chứng từ")!.click()
    })
    await flushUi()

    act(() => {
      dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await flushUi()

    await act(async () => {
      resolveRender?.({
        blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }),
        mimeType: "image/webp",
        width: 800,
        height: 600,
        appliedBoxes: 1,
      })
      await Promise.resolve()
    })
    await flushUi()

    expect(onSave).not.toHaveBeenCalled()
  })

  it("enforces DESIGN.md semantic tokens and client-only boundary in source", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const source = readFileSync(join(dir, "PiiRedactionModal.tsx"), "utf8")
    expect(source).not.toMatch(RAW_PALETTE_CLASS)
    expect(source).not.toContain("localStorage")
    expect(source).not.toContain("sessionStorage")
    expect(source).not.toContain("dbService")
    expect(source).not.toContain("server-only")
    expect(source).not.toContain("Gửi giải trình")
  })
})
