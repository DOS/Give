// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { AmbassadorActionState } from "@/app/chien-dich/[slug]/ambassador-actions"
import { AmbassadorLinkModal } from "@/components/campaign/AmbassadorLinkModal"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

afterEach(() => {
  document.body.innerHTML = ""
  vi.restoreAllMocks()
})

describe("AmbassadorLinkModal (DOS/Give#319 & #786)", () => {
  it("keeps AmbassadorLinkModal trigger free of synchronous ModalDialog, Field, and formatVnd imports", () => {
    const modalSrc = readFileSync(resolve(__dirname, "./AmbassadorLinkModal.tsx"), "utf8")
    expect(modalSrc).toContain('import dynamic from "next/dynamic"')
    expect(modalSrc).toContain("ssr: false")
    expect(modalSrc).not.toContain("@/components/ui/ModalDialog")
    expect(modalSrc).not.toContain("@/components/ui/Field")
    expect(modalSrc).not.toContain("@/lib/format")
  })

  it("renders a clean login link for guests without a modal button", () => {
    const html = renderToStaticMarkup(
      createElement(AmbassadorLinkModal, {
        campaignId: CAMPAIGN,
        slug: "xay-truong",
        origin: "https://give.vn",
        signedIn: false,
        loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
        defaultName: "",
        initialAmbassador: null,
        action: vi.fn(async (s) => s),
      })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    const link = doc.querySelector("a")
    expect(link?.getAttribute("href")).toBe("/auth/login?return_path=%2Fchien-dich%2Fxay-truong")
    expect(link?.textContent).toContain("Tạo link kêu gọi giúp chiến dịch")
    expect(doc.querySelector("button")).toBeNull()
  })

  it("renders the modal trigger button for signed-in users (create vs manage copy) without dialog markup in SSR", () => {
    const createHtml = renderToStaticMarkup(
      createElement(AmbassadorLinkModal, {
        campaignId: CAMPAIGN,
        slug: "xay-truong",
        origin: "https://give.vn",
        signedIn: true,
        loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
        defaultName: "Minh Anh",
        initialAmbassador: null,
        action: vi.fn(async (s) => s),
      })
    )
    expect(createHtml).toContain("Tạo link kêu gọi giúp chiến dịch")
    expect(createHtml).not.toContain('role="dialog"')
    expect(createHtml).not.toContain("ambassador-display-name")

    const manageHtml = renderToStaticMarkup(
      createElement(AmbassadorLinkModal, {
        campaignId: CAMPAIGN,
        slug: "xay-truong",
        origin: "https://give.vn",
        signedIn: true,
        loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
        defaultName: "Minh Anh",
        initialAmbassador: {
          ref_code: "ab23cd45ef",
          display_name: "Minh Anh KOL",
          show_on_leaderboard: true,
          matched_count: 3,
          matched_total_vnd: 900_000,
          created_at: "2026-11-22T00:00:00Z",
          updated_at: "2026-11-22T00:00:00Z",
        },
        action: vi.fn(async (s) => s),
      })
    )
    expect(manageHtml).toContain("Link kêu gọi của bạn")
    expect(manageHtml).not.toContain('role="dialog"')
  })

  it("lazy-loads AmbassadorLinkDialog on click, updates trigger copy on creation, and restores focus on Escape", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn(async (_prev: AmbassadorActionState, form: FormData): Promise<AmbassadorActionState> => ({
      ambassador: {
        ref_code: "ab23cd45ef",
        display_name: String(form.get("display_name") ?? "Minh Anh"),
        show_on_leaderboard: true,
        matched_count: 2,
        matched_total_vnd: 500_000,
        created_at: "2026-11-22T00:00:00Z",
        updated_at: "2026-11-22T00:00:00Z",
      },
      message: "Đã lưu liên kết kêu gọi.",
    }))

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(AmbassadorLinkModal, {
            campaignId: CAMPAIGN,
            slug: "xay-truong",
            origin: "https://give.vn",
            signedIn: true,
            loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
            defaultName: "Minh Anh",
            initialAmbassador: null,
            action,
          })
        )
      })

      const trigger = container.querySelector<HTMLButtonElement>("button")!
      expect(trigger.textContent).toContain("Tạo link kêu gọi giúp chiến dịch")
      expect(document.querySelector('[role="dialog"]')).toBeNull()

      await act(async () => {
        trigger.click()
      })
      const start = Date.now()
      while (!document.querySelector('[role="dialog"]')) {
        if (Date.now() - start > 5000) {
          throw new Error("Timed out waiting for lazy AmbassadorLinkDialog chunk")
        }
        await act(async () => {
          await new Promise((resolveFn) => setTimeout(resolveFn, 10))
        })
      }

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
      const input = dialog.querySelector<HTMLInputElement>("input#ambassador-display-name")!
      expect(input.defaultValue).toBe("Minh Anh")

      const form = dialog.querySelector<HTMLFormElement>("form")!
      await act(async () => {
        form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
      })

      expect(action).toHaveBeenCalledTimes(1)
      expect(dialog.textContent).toContain("https://give.vn/chien-dich/xay-truong?ref=ab23cd45ef")
      expect(trigger.textContent).toContain("Link kêu gọi của bạn")

      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
      })
      expect(document.querySelector('[role="dialog"]')).toBeNull()
      expect(document.activeElement).toBe(trigger)
    } finally {
      act(() => root.unmount())
      container.remove()
    }
  })

  it("prefers active custom host over vercel.app preview alias in ambassador share link (DOS/Give#799)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const initialHref = window.location.href
    window.location.href = "https://beta.give.vn/chien-dich/xay-truong"

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(AmbassadorLinkModal, {
            campaignId: CAMPAIGN,
            slug: "xay-truong",
            origin: "https://give-git-dev-metados.vercel.app",
            signedIn: true,
            loginHref: "/auth/login?return_path=%2Fchien-dich%2Fxay-truong",
            defaultName: "Minh Anh",
            initialAmbassador: {
              ref_code: "ab23cd45ef",
              display_name: "Minh Anh KOL",
              show_on_leaderboard: true,
              matched_count: 3,
              matched_total_vnd: 900_000,
              created_at: "2026-11-22T00:00:00Z",
              updated_at: "2026-11-22T00:00:00Z",
            },
            action: vi.fn(async (s) => s),
          })
        )
      })

      await act(async () => {
        container.querySelector<HTMLButtonElement>("button")!.click()
      })
      const start = Date.now()
      while (!document.querySelector('[role="dialog"]')) {
        if (Date.now() - start > 5000) {
          throw new Error("Timed out waiting for lazy AmbassadorLinkDialog chunk")
        }
        await act(async () => {
          await new Promise((resolveFn) => setTimeout(resolveFn, 10))
        })
      }

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
      expect(dialog.textContent).toContain("https://beta.give.vn/chien-dich/xay-truong?ref=ab23cd45ef")
      expect(dialog.textContent).not.toContain("vercel.app")
    } finally {
      window.location.href = initialHref
      act(() => root.unmount())
      container.remove()
    }
  })
})
