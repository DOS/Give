// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CampaignStatus } from "@/lib/campaigns"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { OrganizerFaqReplyKit } from "./OrganizerFaqReplyKit"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border(?:-[trblxyse])?|ring|outline|divide|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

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
  vi.restoreAllMocks()
  restorePolyfills()
})

describe("OrganizerFaqReplyKit (Give v106D — DOS/Give#1449)", () => {
  it("renders nothing when slug is missing, invalid, PII-bearing, or status is ineligible", () => {
    for (const slug of [null, undefined, "", "bad slug", "../admin", "0901234567", "quy-001203045678"]) {
      const html = renderToStaticMarkup(
        createElement(OrganizerFaqReplyKit, {
          slug,
          campaignTitle: "Xây điểm trường Bản Mây",
          status: "live",
        })
      )
      expect(html).toBe("")
    }

    const hiddenStatuses: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "failed",
      "suspended",
      "cancelled",
    ]
    for (const status of hiddenStatuses) {
      const html = renderToStaticMarkup(
        createElement(OrganizerFaqReplyKit, {
          slug: "xay-truong-ban-may",
          campaignTitle: "Xây điểm trường Bản Mây",
          status,
        })
      )
      expect(html, status).toBe("")
    }
  })

  it("renders collapsed native <details> with zero headings in <summary>, 4 accessible templates, min-h-11 CopyButtons, print:hidden, zero nested cards, zero .btn-primary, and zero raw Tailwind palette classes", () => {
    act(() => {
      root.render(
        createElement(OrganizerFaqReplyKit, {
          slug: "xay-truong-ban-may",
          campaignTitle: "Xây điểm trường Bản Mây",
          campaignType: "give",
          status: "live",
          origin: "https://give.vn",
        })
      )
    })

    const details = container.querySelector<HTMLDetailsElement>("details[data-organizer-faq-reply-kit]")
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)
    expect(details?.className).toContain("print:hidden")

    const summary = details?.querySelector("summary")
    expect(summary?.textContent).toContain("Mẫu trả lời nhanh câu hỏi người ủng hộ")
    expect(summary?.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull()
    expect(summary?.querySelector("a, button")).toBeNull()

    const items = container.querySelectorAll<HTMLLIElement>("ol > li[data-faq-reply-item]")
    expect(items).toHaveLength(4)

    const textareas = Array.from(container.querySelectorAll<HTMLTextAreaElement>("textarea[data-faq-reply-text]"))
    expect(textareas).toHaveLength(4)
    for (const textarea of textareas) {
      expect(textarea.readOnly).toBe(true)
      expect(textarea.id).toBeTruthy()
      const label = container.querySelector<HTMLLabelElement>(`label[for="${textarea.id}"]`)
      expect(label).not.toBeNull()
      expect(detectTextPiiKinds(textarea.value)).toEqual([])
    }

    const copyButtons = Array.from(container.querySelectorAll<HTMLButtonElement>("[data-faq-reply-copy-wrap] button"))
    expect(copyButtons).toHaveLength(4)
    const accessibleNames = new Set(copyButtons.map((btn) => btn.textContent?.trim()))
    expect(accessibleNames.size).toBe(4)
    for (const btn of copyButtons) {
      expect(btn.className).toContain("min-h-11")
    }

    expect(container.querySelector(".btn-primary")).toBeNull()
    expect(container.querySelector(".card .card")).toBeNull()
    expect(container.innerHTML).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("copies exact Decree-13-safe replies in 1 click and sanitizes unsafe origins and PII-bearing titles", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    act(() => {
      root.render(
        createElement(OrganizerFaqReplyKit, {
          slug: "xay-truong-ban-may",
          campaignTitle: "Xây điểm trường (0901) 234 567 - 090\u200b123\u200b4567 - org@example.vn",
          campaignType: "give",
          status: "live",
          origin: "https://0901234567.give.vn",
          isCoOrganizer: true,
        })
      )
    })

    expect(container.querySelector("[data-faq-co-organizer-badge]")?.textContent?.trim()).toBe("Đồng tổ chức")

    const copyButtons = Array.from(container.querySelectorAll<HTMLButtonElement>("[data-faq-reply-copy-wrap] button"))
    const textareas = Array.from(container.querySelectorAll<HTMLTextAreaElement>("textarea[data-faq-reply-text]"))
    expect(copyButtons).toHaveLength(4)

    for (let i = 0; i < copyButtons.length; i += 1) {
      await act(async () => {
        copyButtons[i]?.click()
        await Promise.resolve()
      })
      const copied = writeText.mock.calls[i]?.[0] as string
      expect(copied).toBe(textareas[i]?.value)
      expect(copied).not.toContain("0901234567")
      expect(copied).not.toContain("234 567")
      expect(copied).not.toContain("org@example.vn")
      expect(detectTextPiiKinds(copied)).toEqual([])
    }

    expect(writeText).toHaveBeenCalledTimes(4)
    expect(writeText.mock.calls[0]?.[0]).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(writeText.mock.calls[0]?.[0]).toContain("https://give.vn/kiem-tra")
    expect(writeText.mock.calls[1]?.[0]).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(writeText.mock.calls[2]?.[0]).toContain("không đăng ảnh biên lai")
    expect(writeText.mock.calls[3]?.[0]).toContain("chứng từ")
  })

  it("resolves https://beta.give.vn from browser origin when server origin is unset or a Vercel preview alias", () => {
    const happyDomWindow = window as unknown as { happyDOM?: { setURL: (url: string) => void } }
    const originalUrl = window.location.href
    happyDomWindow.happyDOM?.setURL("https://beta.give.vn/quan-ly/chien-dich/123")
    try {
      act(() => {
        root.render(
          createElement(OrganizerFaqReplyKit, {
            slug: "xay-truong-ban-may",
            campaignTitle: "Xây điểm trường Bản Mây",
            status: "live",
            origin: "https://give-preview.vercel.app",
          })
        )
      })

      const statementTextarea = container.querySelector<HTMLTextAreaElement>(
        'textarea[data-faq-reply-text="public-statement"]'
      )
      expect(statementTextarea?.value).toContain("https://beta.give.vn/chien-dich/xay-truong-ban-may/sao-ke")
      expect(statementTextarea?.value).toContain("https://give.vn/kiem-tra")
    } finally {
      happyDomWindow.happyDOM?.setURL(originalUrl)
    }
  })
})
