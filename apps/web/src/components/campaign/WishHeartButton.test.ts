// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { WishHeartButton, type WishHeartActionState } from "./WishHeartButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

function submitForm(parent: HTMLElement) {
  const form = parent.querySelector<HTMLFormElement>("form")
  expect(form).not.toBeNull()
  form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
}

describe("WishHeartButton (<16ms React 19 useOptimistic, DOS/Give#754)", () => {
  it("preserves plain <a> auth redirect link for guests without prefetching OAuth or rendering a form", () => {
    const noop = vi.fn(async (state: WishHeartActionState) => state)
    const html = renderToStaticMarkup(
      createElement(WishHeartButton, {
        hearted: false,
        heartCount: 14,
        signedIn: false,
        loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
        action: noop,
      })
    )
    container.innerHTML = html

    const link = container.querySelector("a")
    expect(link).not.toBeNull()
    expect(link?.getAttribute("href")).toBe("/auth/login?return_path=%2Fchien-dich%2Fxay-truong")
    expect(link?.getAttribute("aria-label")).toBe("Đăng nhập để gửi tim cho lời chúc (14 tim)")
    expect(link?.className).toContain("motion-safe:active:scale-95")
    expect(link?.className).toContain("motion-reduce:transition-none")
    expect(link?.querySelector(".tabular-nums")?.textContent).toBe("14")
    expect(container.querySelector("form")).toBeNull()
  })

  it("updates icon, aria-pressed, intent, tabular-nums count, and spring pop immediately", async () => {
    const pending = createDeferred<WishHeartActionState>()
    const action = vi.fn((_state: WishHeartActionState, _form: FormData) => pending.promise)

    act(() => {
      root.render(
        createElement(WishHeartButton, {
          hearted: false,
          heartCount: 5,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    const button = container.querySelector<HTMLButtonElement>("button")!
    expect(container.querySelector('input[name="intent"]')?.getAttribute("value")).toBe("heart")
    expect(button.getAttribute("aria-pressed")).toBe("false")
    expect(button.getAttribute("aria-label")).toBe("Gửi tim cho lời chúc (5 tim)")
    expect(button.className).toContain("motion-safe:active:scale-95")
    expect(button.className).toContain("motion-reduce:transition-none")

    // Trigger submit: optimistic UI reflects immediately (<16ms) while action is still pending
    act(() => {
      submitForm(container)
    })

    expect(action).toHaveBeenCalledTimes(1)
    expect(action.mock.calls[0]?.[1].get("intent")).toBe("heart")
    expect(button.disabled).toBe(false)
    expect(container.querySelector('input[name="intent"]')?.getAttribute("value")).toBe("unheart")
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(button.getAttribute("aria-label")).toBe("Bỏ tim lời chúc (6 tim)")
    expect(button.querySelector(".tabular-nums")?.textContent).toBe("6")
    const svg = button.querySelector("svg")
    expect(svg?.getAttribute("fill")).toBe("currentColor")
    expect(svg?.getAttribute("class")).toContain("motion-safe:scale-110")
    expect(svg?.getAttribute("class")).toContain("motion-safe:ease-spring-subtle")

    await act(async () => {
      pending.resolve({ hearted: true, heartCount: 6 })
      await pending.promise
    })

    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(button.querySelector(".tabular-nums")?.textContent).toBe("6")
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  it("coalesces rapid clicks while in flight and serializes follow-up toggles without concurrent races", async () => {
    const first = createDeferred<WishHeartActionState>()
    const second = createDeferred<WishHeartActionState>()
    const action = vi
      .fn((_state: WishHeartActionState, _form: FormData) => first.promise)
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)

    act(() => {
      root.render(
        createElement(WishHeartButton, {
          hearted: false,
          heartCount: 10,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    const button = container.querySelector<HTMLButtonElement>("button")!

    // Click 1 -> optimistic true (11), sends explicit "heart" intent
    act(() => submitForm(container))
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(button.querySelector(".tabular-nums")?.textContent).toBe("11")
    expect(action).toHaveBeenCalledTimes(1)
    expect(action.mock.calls[0]?.[1].get("intent")).toBe("heart")

    // Click 2 while first request is STILL in flight -> immediate optimistic false (10), zero concurrent call yet
    act(() => submitForm(container))
    expect(button.getAttribute("aria-pressed")).toBe("false")
    expect(button.querySelector(".tabular-nums")?.textContent).toBe("10")
    expect(action).toHaveBeenCalledTimes(1)

    // Resolve first request -> serialized drain loop now fires second request with explicit "unheart" intent
    await act(async () => {
      first.resolve({ hearted: true, heartCount: 11 })
      await Promise.resolve()
    })
    expect(action).toHaveBeenCalledTimes(2)
    expect(action.mock.calls[1]?.[1].get("intent")).toBe("unheart")

    await act(async () => {
      second.resolve({ hearted: false, heartCount: 10 })
      await second.promise
    })
    expect(button.getAttribute("aria-pressed")).toBe("false")
    expect(button.querySelector(".tabular-nums")?.textContent).toBe("10")
    expect(container.querySelector('input[name="intent"]')?.getAttribute("value")).toBe("heart")
  })

  it("rolls back optimistic state and renders Vietnamese alert on server or network error", async () => {
    const serverError = createDeferred<WishHeartActionState>()
    const networkFailure = createDeferred<WishHeartActionState>()
    const action = vi
      .fn()
      .mockImplementationOnce(() => serverError.promise)
      .mockImplementationOnce(() => networkFailure.promise)

    act(() => {
      root.render(
        createElement(WishHeartButton, {
          hearted: false,
          heartCount: 5,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    const button = container.querySelector<HTMLButtonElement>("button")!

    // 1. Server returns structured Vietnamese error
    act(() => submitForm(container))
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(button.querySelector(".tabular-nums")?.textContent).toBe("6")

    await act(async () => {
      serverError.resolve({
        hearted: false,
        heartCount: 5,
        error: "Bạn thao tác quá nhanh. Hãy thử lại sau.",
      })
      await serverError.promise
    })

    expect(button.getAttribute("aria-pressed")).toBe("false")
    expect(button.querySelector(".tabular-nums")?.textContent).toBe("5")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Bạn thao tác quá nhanh. Hãy thử lại sau.")

    // 2. Next click immediately clears stale error, then rolls back cleanly on thrown network rejection
    act(() => submitForm(container))
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector('[role="alert"]')).toBeNull()

    await act(async () => {
      networkFailure.reject(new TypeError("Failed to fetch"))
      await Promise.resolve()
    })

    expect(button.getAttribute("aria-pressed")).toBe("false")
    expect(button.querySelector(".tabular-nums")?.textContent).toBe("5")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Không thể cập nhật lượt tim lúc này. Vui lòng thử lại."
    )
  })

  it("preserves button DOM node across mid-flight RSC revalidation without snap-back or lost alerts", async () => {
    const first = createDeferred<WishHeartActionState>()
    const second = createDeferred<WishHeartActionState>()
    const action = vi
      .fn((_state: WishHeartActionState, _form: FormData) => first.promise)
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)

    act(() => {
      root.render(
        createElement(WishHeartButton, {
          hearted: false,
          heartCount: 10,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    const buttonBefore = container.querySelector<HTMLButtonElement>("button")!

    // Double-click F -> T -> F while Request #1 is in flight
    act(() => submitForm(container))
    act(() => submitForm(container))
    expect(buttonBefore.getAttribute("aria-pressed")).toBe("false")
    expect(buttonBefore.querySelector(".tabular-nums")?.textContent).toBe("10")
    expect(action).toHaveBeenCalledTimes(1)

    // Request #1 resolves { hearted: true, heartCount: 11 } and RSC re-renders with updated props mid-drainQueue
    await act(async () => {
      first.resolve({ hearted: true, heartCount: 11 })
      await Promise.resolve()
      root.render(
        createElement(WishHeartButton, {
          hearted: true,
          heartCount: 11,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    const buttonAfter = container.querySelector<HTMLButtonElement>("button")!
    expect(buttonAfter).toBe(buttonBefore)
    expect(buttonAfter.getAttribute("aria-pressed")).toBe("false")
    expect(buttonAfter.querySelector(".tabular-nums")?.textContent).toBe("10")
    expect(action).toHaveBeenCalledTimes(2)
    expect(action.mock.calls[1]?.[1].get("intent")).toBe("unheart")

    // Request #2 fails -> rolls back to server state (true, 11) and still renders role="alert"
    await act(async () => {
      second.resolve({
        hearted: true,
        heartCount: 11,
        error: "Bạn thao tác quá nhanh. Hãy thử lại sau.",
      })
      await second.promise
    })

    expect(container.querySelector("button")).toBe(buttonBefore)
    expect(buttonBefore.getAttribute("aria-pressed")).toBe("true")
    expect(buttonBefore.querySelector(".tabular-nums")?.textContent).toBe("11")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Bạn thao tác quá nhanh. Hãy thử lại sau.")

    // Subsequent idle RSC prop refresh syncs new server props while keeping button node mounted
    act(() => {
      root.render(
        createElement(WishHeartButton, {
          hearted: false,
          heartCount: 14,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    expect(container.querySelector("button")).toBe(buttonBefore)
    expect(buttonBefore.getAttribute("aria-pressed")).toBe("false")
    expect(buttonBefore.querySelector(".tabular-nums")?.textContent).toBe("14")
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  it("stops additional drainQueue iterations if component unmounts while a request is in flight", async () => {
    const first = createDeferred<WishHeartActionState>()
    const action = vi.fn((_state: WishHeartActionState, _form: FormData) => first.promise)

    act(() => {
      root.render(
        createElement(WishHeartButton, {
          hearted: false,
          heartCount: 3,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    act(() => submitForm(container))
    act(() => submitForm(container))
    expect(action).toHaveBeenCalledTimes(1)

    act(() => root.unmount())

    await act(async () => {
      first.resolve({ hearted: true, heartCount: 4 })
      await first.promise
    })

    expect(action).toHaveBeenCalledTimes(1)
  })
})
