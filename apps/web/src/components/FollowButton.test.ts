// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { FollowButton, type FollowActionState } from "./FollowButton"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function render(props: Parameters<typeof FollowButton>[0]) {
  const html = renderToStaticMarkup(createElement(FollowButton, props))
  const win = new Window()
  win.document.body.innerHTML = html
  return { html, doc: win.document }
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

describe("FollowButton (DOS/Give#315 & <16ms useOptimistic DOS/Give#754)", () => {
  const noopAction = vi.fn(async (s: FollowActionState) => s)

  it("renders a login redirect link with return_path for guests (no form submit)", () => {
    const { doc } = render({
      following: false,
      count: 12,
      signedIn: false,
      loginHref: "/auth/login?return_path=%2Fchien-dich%2Fsap-ra-mat",
      action: noopAction,
      followLabel: "Nhận thông báo khi mở",
      countNoun: "người đang chờ",
      primary: true,
      full: true,
    })

    const link = doc.querySelector("a")
    expect(link?.getAttribute("href")).toBe("/auth/login?return_path=%2Fchien-dich%2Fsap-ra-mat")
    expect(link?.textContent).toContain("Nhận thông báo khi mở")
    expect(link?.className).toContain("motion-safe:active:scale-95")
    expect(doc.querySelector("form")).toBeNull()
    expect(doc.body.textContent).toContain("12 người đang chờ")
  })

  it("renders an accessible toggle form for signed-in users with aria-pressed and hidden intent", () => {
    const notFollowing = render({
      following: false,
      count: 0,
      signedIn: true,
      loginHref: "/auth/login",
      action: noopAction,
    })
    expect(notFollowing.doc.querySelector('input[name="intent"]')?.getAttribute("value")).toBe("follow")
    expect(notFollowing.doc.querySelector("button")?.getAttribute("aria-pressed")).toBe("false")
    expect(notFollowing.doc.querySelector("button")?.textContent).toContain("Theo dõi")
    expect(notFollowing.doc.body.textContent).not.toContain("người theo dõi")

    const following = render({
      following: true,
      count: 5,
      signedIn: true,
      loginHref: "/auth/login",
      action: noopAction,
      followingLabel: "Đã đăng ký nhận thông báo",
    })
    expect(following.doc.querySelector('input[name="intent"]')?.getAttribute("value")).toBe("unfollow")
    expect(following.doc.querySelector("button")?.getAttribute("aria-pressed")).toBe("true")
    expect(following.doc.querySelector("button")?.textContent).toContain("Đã đăng ký nhận thông báo")
    expect(following.doc.body.textContent).toContain("5 người theo dõi")
  })

  it("toggles aria-pressed, label, intent, and tabular-nums count without disabling button", async () => {
    const pending = createDeferred<FollowActionState>()
    const action = vi.fn((_state: FollowActionState, _form: FormData) => pending.promise)

    act(() => {
      root.render(
        createElement(FollowButton, {
          following: false,
          count: 0,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    const button = container.querySelector<HTMLButtonElement>("button")!
    expect(button.getAttribute("aria-pressed")).toBe("false")
    expect(button.textContent).toContain("Theo dõi")

    act(() => submitForm(container))

    expect(action).toHaveBeenCalledTimes(1)
    expect(action.mock.calls[0]?.[1].get("intent")).toBe("follow")
    expect(button.disabled).toBe(false)
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(button.textContent).toContain("Đang theo dõi")
    expect(button.textContent).not.toContain("Đang lưu")
    expect(container.querySelector('input[name="intent"]')?.getAttribute("value")).toBe("unfollow")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("1 người theo dõi")
    expect(button.querySelector("span")?.className).toContain("motion-safe:scale-110")

    await act(async () => {
      pending.resolve({ following: true, count: 1 })
      await pending.promise
    })

    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("1 người theo dõi")
  })

  it("coalesces rapid triple-clicks and serializes double-click follow/unfollow intents", async () => {
    const first = createDeferred<FollowActionState>()
    const action = vi.fn((_state: FollowActionState, _form: FormData) => first.promise)

    act(() => {
      root.render(
        createElement(FollowButton, {
          following: false,
          count: 8,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    const button = container.querySelector<HTMLButtonElement>("button")!

    // Triple click while Request 1 is in flight: F -> T -> F -> T
    act(() => submitForm(container))
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("9 người theo dõi")

    act(() => submitForm(container))
    expect(button.getAttribute("aria-pressed")).toBe("false")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("8 người theo dõi")

    act(() => submitForm(container))
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("9 người theo dõi")
    expect(action).toHaveBeenCalledTimes(1)

    await act(async () => {
      first.resolve({ following: true, count: 9 })
      await first.promise
    })

    // Coalesced: desired state (true) already matches server response, so zero extra requests fired!
    expect(action).toHaveBeenCalledTimes(1)
    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("9 người theo dõi")
  })

  it("rolls back optimistic state and surfaces Vietnamese alert on server or network error", async () => {
    const serverErr = createDeferred<FollowActionState>()
    const netErr = createDeferred<FollowActionState>()
    const action = vi
      .fn()
      .mockImplementationOnce(() => serverErr.promise)
      .mockImplementationOnce(() => netErr.promise)

    act(() => {
      root.render(
        createElement(FollowButton, {
          following: true,
          count: 4,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    const button = container.querySelector<HTMLButtonElement>("button")!

    // Optimistic unfollow: 4 -> 3
    act(() => submitForm(container))
    expect(button.getAttribute("aria-pressed")).toBe("false")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("3 người theo dõi")

    await act(async () => {
      serverErr.resolve({
        following: true,
        count: 4,
        error: "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
      })
      await serverErr.promise
    })

    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("4 người theo dõi")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Phiên đăng nhập đã hết. Hãy đăng nhập lại.")

    // Retry clears stale alert immediately, then rolls back on thrown network error
    act(() => submitForm(container))
    expect(button.getAttribute("aria-pressed")).toBe("false")
    expect(container.querySelector('[role="alert"]')).toBeNull()

    await act(async () => {
      netErr.reject(new Error("Network offline"))
      await Promise.resolve()
    })

    expect(button.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("4 người theo dõi")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Không thể cập nhật theo dõi lúc này. Vui lòng thử lại."
    )
  })

  it("preserves button DOM node across mid-flight RSC revalidation without snap-back or lost alerts", async () => {
    const first = createDeferred<FollowActionState>()
    const second = createDeferred<FollowActionState>()
    const action = vi
      .fn((_state: FollowActionState, _form: FormData) => first.promise)
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)

    act(() => {
      root.render(
        createElement(FollowButton, {
          following: false,
          count: 8,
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
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("8 người theo dõi")
    expect(action).toHaveBeenCalledTimes(1)

    // Request #1 resolves { following: true, count: 9 } and RSC re-renders with updated props mid-drainQueue
    await act(async () => {
      first.resolve({ following: true, count: 9 })
      await Promise.resolve()
      root.render(
        createElement(FollowButton, {
          following: true,
          count: 9,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    const buttonAfter = container.querySelector<HTMLButtonElement>("button")!
    expect(buttonAfter).toBe(buttonBefore)
    expect(buttonAfter.getAttribute("aria-pressed")).toBe("false")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("8 người theo dõi")
    expect(action).toHaveBeenCalledTimes(2)
    expect(action.mock.calls[1]?.[1].get("intent")).toBe("unfollow")

    // Request #2 fails -> rolls back to server state (true, 9) and still renders role="alert"
    await act(async () => {
      second.resolve({
        following: true,
        count: 9,
        error: "Không thể hủy theo dõi lúc này.",
      })
      await second.promise
    })

    expect(container.querySelector("button")).toBe(buttonBefore)
    expect(buttonBefore.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("9 người theo dõi")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Không thể hủy theo dõi lúc này.")

    // Subsequent idle RSC prop refresh syncs new server props while keeping button node mounted
    act(() => {
      root.render(
        createElement(FollowButton, {
          following: false,
          count: 12,
          signedIn: true,
          loginHref: "/auth/login",
          action,
        })
      )
    })

    expect(container.querySelector("button")).toBe(buttonBefore)
    expect(buttonBefore.getAttribute("aria-pressed")).toBe("false")
    expect(container.querySelector("p.tabular-nums")?.textContent).toBe("12 người theo dõi")
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  it("stops additional drainQueue iterations if component unmounts while a request is in flight", async () => {
    const first = createDeferred<FollowActionState>()
    const action = vi.fn((_state: FollowActionState, _form: FormData) => first.promise)

    act(() => {
      root.render(
        createElement(FollowButton, {
          following: false,
          count: 2,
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
      first.resolve({ following: true, count: 3 })
      await first.promise
    })

    expect(action).toHaveBeenCalledTimes(1)
  })
})
