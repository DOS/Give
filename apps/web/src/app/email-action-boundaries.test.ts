// @vitest-environment happy-dom
/**
 * The `error.tsx` boundaries of the two pages Give's emails link to for
 * stopping something: `/email/unsubscribe` and `/plans/stop`
 * (DOS/Give#1616, #1625). Both URLs carry a token, so nothing here may show it.
 * Neither route ships a `loading.tsx` so native no-JS `<form method="post">`
 * HTML is delivered immediately instead of streaming behind Suspense.
 */
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement, type ComponentType } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const [{ default: UnsubscribeErrorPage }, { default: PlanStopErrorPage }] = await Promise.all([
  import("./email/unsubscribe/error"),
  import("./plans/stop/error"),
])

const HERE = dirname(fileURLToPath(import.meta.url))

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring|from|via|to|fill|stroke)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

type RouteErrorComponent = ComponentType<{
  error: Error & { digest?: string }
  retry?: () => void
  reset?: () => void
}>

const ERROR_BOUNDARIES: readonly {
  route: string
  relPath: string
  Component: RouteErrorComponent
  heading: string
  /** The other way to stop when the page keeps failing. */
  fallbackHref: string
}[] = [
  {
    route: "/email/unsubscribe",
    relPath: "./email/unsubscribe/error.tsx",
    Component: UnsubscribeErrorPage,
    heading: "Không tải được trang hủy nhận email",
    fallbackHref: "mailto:hi@give.vn",
  },
  {
    route: "/plans/stop",
    relPath: "./plans/stop/error.tsx",
    Component: PlanStopErrorPage,
    heading: "Không tải được trang dừng ủng hộ hằng tháng",
    fallbackHref: "/quan-ly/dinh-ky",
  },
]

const NO_LOADING_BOUNDARY_PATHS = ["./email/unsubscribe/loading.tsx", "./plans/stop/loading.tsx"] as const

const SECRETS = ["SECRET_MESSAGE", "SECRET_DIGEST", "SECRET_STACK", "SECRET_TOKEN", "donor@example.com"] as const

function leakyError() {
  return Object.assign(new Error("SECRET_MESSAGE donor@example.com ?t=SECRET_TOKEN"), {
    digest: "SECRET_DIGEST",
    stack: "SECRET_STACK at handler (/srv/app/internal.ts:1:1)",
  })
}

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root | null

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.history.replaceState(null, "", "/?t=SECRET_TOKEN")
  container = document.createElement("div")
  document.body.append(container)
  root = null
})

afterEach(() => {
  act(() => root?.unmount())
  container.remove()
  window.history.replaceState(null, "", "/")
  vi.restoreAllMocks()
})

function render(Component: RouteErrorComponent, props: { retry?: () => void; reset?: () => void }) {
  root ??= createRoot(container)
  act(() => root?.render(createElement(Component, { error: leakyError(), ...props })))
}

function retryButton(): HTMLButtonElement {
  const buttons = container.querySelectorAll("button")
  expect(buttons).toHaveLength(1)
  return buttons[0]!
}

describe.each(ERROR_BOUNDARIES)("$route error.tsx", ({ relPath, Component, heading, fallbackHref }) => {
  it("announces the failure under one h1 and offers retry, home and another way to stop", () => {
    render(Component, { retry: vi.fn(), reset: vi.fn() })

    const alert = container.querySelector('[role="alert"]')
    const headings = alert?.querySelectorAll("h1")
    expect(headings).toHaveLength(1)
    expect(headings?.[0]?.textContent).toBe(heading)

    // `btn` carries the 44px (min-h-11) touch target of both actions.
    expect(retryButton().textContent).toBe("Thử lại")
    expect(retryButton().getAttribute("type")).toBe("button")
    expect(retryButton().className).toContain("btn-primary")
    const home = container.querySelector('a[href="/"]')
    expect(home?.textContent).toBe("Về trang chủ")
    expect(home?.className).toContain("btn-secondary")
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)

    expect(alert?.querySelector(`p a[href="${fallbackHref}"]`)).not.toBeNull()
  })

  it("calls retry when Next.js passes it, otherwise reset", () => {
    const retry = vi.fn()
    const reset = vi.fn()
    render(Component, { retry, reset })
    expect(retry).not.toHaveBeenCalled()
    act(() => retryButton().click())
    expect(retry).toHaveBeenCalledTimes(1)
    expect(reset).not.toHaveBeenCalled()

    render(Component, { reset })
    act(() => retryButton().click())
    expect(reset).toHaveBeenCalledTimes(1)
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it("shows nothing of the error or the link's token, and uses only semantic colors", () => {
    const source = readFileSync(resolve(HERE, relPath), "utf8")
    expect(source).toMatch(/^"use client"/)
    expect(source).not.toMatch(/\berror\.|\bdigest\b(?!\?)|useSearchParams|location/)

    render(Component, { reset: vi.fn() })
    for (const secret of SECRETS) expect(container.innerHTML).not.toContain(secret)
    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("hydrates its server markup without a mismatch and keeps retry working", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    const onRecoverableError = vi.fn()
    const retry = vi.fn()
    const element = createElement(Component, { error: leakyError(), retry })

    container.innerHTML = renderToString(element)
    expect(container.querySelector("h1")?.textContent).toBe(heading)
    act(() => {
      root = hydrateRoot(container, element, { onRecoverableError })
    })

    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(consoleError).not.toHaveBeenCalled()
    act(() => retryButton().click())
    expect(retry).toHaveBeenCalledTimes(1)
  })
})

describe("email stop routes omit loading.tsx for no-JS native POST forms (DOS/Give#1625)", () => {
  it.each(NO_LOADING_BOUNDARY_PATHS)("%s does not exist", (relPath) => {
    expect(existsSync(resolve(HERE, relPath))).toBe(false)
  })
})
