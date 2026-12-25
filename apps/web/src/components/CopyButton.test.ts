// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"

import { CopyButton } from "./CopyButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let originalClipboardDescriptor: PropertyDescriptor | undefined

function setClipboardWriteText(writeText: (data: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
    writable: true,
  })
}

function renderCopyButton(props: ComponentProps<typeof CopyButton>) {
  act(() => {
    root.render(createElement(CopyButton, props))
  })
  return container.querySelector<HTMLButtonElement>("button")!
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  setClipboardWriteText(vi.fn().mockResolvedValue(undefined))
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "clipboard")
  }
  vi.useRealTimers()
  vi.restoreAllMocks()
  clearToasts()
})

describe("CopyButton (DOS/Give#270)", () => {
  it("renders default label, polite live region, and decorative copy icon without sr-only suffix when name is omitted", () => {
    const button = renderCopyButton({ value: "GIVE-998877" })

    expect(button.getAttribute("type")).toBe("button")
    const svg = button.querySelector("svg")!
    expect(svg.getAttribute("aria-hidden")).toBe("true")
    expect(svg.getAttribute("focusable")).toBe("false")
    expect(svg.querySelector("rect")).not.toBeNull()

    const live = button.querySelector('[aria-live="polite"]')!
    expect(live.textContent).toBe("Sao chép")
    expect(live.querySelector(".sr-only")).toBeNull()
  })

  it("copies value to clipboard, shows 'Đã chép' with checkmark icon and sr-only name, then resets after 2000ms", async () => {
    vi.useFakeTimers()
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)

    const button = renderCopyButton({
      value: "19036888999011",
      label: "Chép số",
      name: "số tài khoản",
    })
    const live = button.querySelector('[aria-live="polite"]')!
    expect(live.textContent).toBe("Chép số số tài khoản")
    expect(live.querySelector(".sr-only")?.textContent).toBe(" số tài khoản")

    await act(async () => {
      button.click()
    })

    expect(writeTextMock).toHaveBeenCalledTimes(1)
    expect(writeTextMock).toHaveBeenCalledWith("19036888999011")
    expect(live.textContent).toBe("Đã chép số tài khoản")
    expect(button.querySelector("svg rect")).toBeNull()
    expect(button.querySelector("svg path")?.getAttribute("d")).toBe("m5 12.5 4.5 4.5L19 7.5")

    act(() => {
      vi.advanceTimersByTime(1999)
    })
    expect(live.textContent).toBe("Đã chép số tài khoản")

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(live.textContent).toBe("Chép số số tài khoản")
    expect(button.querySelector("svg rect")).not.toBeNull()
  })

  it("shows 'Không chép được' without checkmark when clipboard write rejects, then resets after 2000ms", async () => {
    vi.useFakeTimers()
    const writeTextMock = vi.fn().mockRejectedValue(new Error("Denied"))
    setClipboardWriteText(writeTextMock)

    const button = renderCopyButton({
      value: "GIVE-ERR",
      name: "mã tham chiếu",
    })
    const live = button.querySelector('[aria-live="polite"]')!

    await act(async () => {
      button.click()
    })

    expect(writeTextMock).toHaveBeenCalledWith("GIVE-ERR")
    expect(live.textContent).toBe("Không chép được mã tham chiếu")
    expect(button.querySelector("svg rect")).not.toBeNull()

    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(live.textContent).toBe("Sao chép mã tham chiếu")
  })

  it("resets the 2000ms feedback timer on rapid clicks, applies semantic confirmation tokens, and cleans up on unmount", async () => {
    vi.useFakeTimers()
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)

    const button = renderCopyButton({ value: "GVA7K3M9P", name: "mã ủng hộ" })
    const live = button.querySelector('[aria-live="polite"]')!
    expect(live.getAttribute("aria-atomic")).toBe("true")

    await act(async () => {
      button.click()
    })
    expect(live.textContent).toBe("Đã chép mã ủng hộ")
    expect(button.className).toContain("border-primary")
    expect(button.className).toContain("text-primary")

    // Click again at 1200ms: the reset window extends to t = 3200ms.
    act(() => {
      vi.advanceTimersByTime(1200)
    })
    await act(async () => {
      button.click()
    })
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(live.textContent).toBe("Đã chép mã ủng hộ")

    // Unmounting clears the pending timer without leaking.
    expect(vi.getTimerCount()).toBe(1)
    act(() => {
      root.unmount()
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it("publishes success and danger toast confirmations and prevents overlapping async timer leaks (DOS/Give#503)", async () => {
    vi.useFakeTimers()
    const resolvers: Array<() => void> = []
    const writeTextMock = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve)
        })
    )
    setClipboardWriteText(writeTextMock)

    const button = renderCopyButton({ value: "GVA7K3M9P", name: "mã ủng hộ" })

    // Trigger two rapid overlapping clipboard writes.
    act(() => {
      button.click()
      button.click()
    })

    await act(async () => {
      resolvers[0]()
    })
    expect(vi.getTimerCount()).toBe(1)

    await act(async () => {
      resolvers[1]()
    })
    // Second completion clears the first timer before scheduling its own.
    expect(vi.getTimerCount()).toBe(1)
    expect(getToastsSnapshot().at(-1)).toMatchObject({
      title: "Đã sao chép mã ủng hộ",
      tone: "success",
    })

    clearToasts()
    writeTextMock.mockRejectedValueOnce(new Error("Denied"))
    await act(async () => {
      button.click()
    })
    expect(getToastsSnapshot().at(-1)).toMatchObject({
      title: "Không sao chép được mã ủng hộ",
      tone: "danger",
    })
  })

  it("uses toastLabel for global success and danger toasts while keeping sr-only name and exact clipboard value (DOS/Give#1282)", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)

    const button = renderCopyButton({
      value: "0011012345678",
      name: "số tài khoản Vietcombank 0011012345678",
      toastLabel: "số tài khoản Vietcombank (****5678)",
    })

    const live = button.querySelector('[aria-live="polite"]')!
    expect(live.querySelector(".sr-only")?.textContent).toBe(" số tài khoản Vietcombank 0011012345678")

    await act(async () => {
      button.click()
    })

    expect(writeTextMock).toHaveBeenCalledWith("0011012345678")
    const successToast = getToastsSnapshot().at(-1)
    expect(successToast).toMatchObject({
      title: "Đã sao chép số tài khoản Vietcombank (****5678)",
      tone: "success",
    })
    expect(successToast?.title).not.toContain("0011012345678")

    clearToasts()
    writeTextMock.mockRejectedValueOnce(new Error("Clipboard denied"))

    await act(async () => {
      button.click()
    })

    const dangerToast = getToastsSnapshot().at(-1)
    expect(dangerToast).toMatchObject({
      title: "Không sao chép được số tài khoản Vietcombank (****5678)",
      tone: "danger",
    })
    expect(dangerToast?.title).not.toContain("0011012345678")
  })

  it("falls back to generic toast titles without leaking name when toastLabel is explicitly blank (DOS/Give#1282)", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    setClipboardWriteText(writeTextMock)

    const button = renderCopyButton({
      value: "0011012345678",
      name: "số tài khoản Vietcombank 0011012345678",
      toastLabel: "   ",
    })

    await act(async () => {
      button.click()
    })
    expect(getToastsSnapshot().at(-1)).toMatchObject({
      title: "Đã sao chép",
      tone: "success",
    })

    clearToasts()
    writeTextMock.mockRejectedValueOnce(new Error("Denied"))
    await act(async () => {
      button.click()
    })
    expect(getToastsSnapshot().at(-1)).toMatchObject({
      title: "Không sao chép được",
      tone: "danger",
    })
  })
})
