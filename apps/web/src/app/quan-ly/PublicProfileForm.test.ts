// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { CopyPublicProfileButton, PublicProfileForm } = await import("./PublicProfileForm")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/

function setControlValue(control: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value")
  descriptor?.set?.call(control, value)
  control.dispatchEvent(new Event("input", { bubbles: true }))
  control.dispatchEvent(new Event("change", { bubbles: true }))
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
})

describe("PublicProfileForm (/quan-ly, DOS/Give#251)", () => {
  it("renders live preview URL, existing public profile link, bio character count, and privacy note", () => {
    const html = renderToStaticMarkup(
      createElement(PublicProfileForm, {
        initialHandle: "quy-ban-may",
        initialBio: "Hỗ trợ học sinh vùng cao.",
        action: async () => null,
      })
    )
    const doc = document.createElement("div")
    doc.innerHTML = html

    expect(doc.querySelector("#handle")?.getAttribute("value")).toBe("quy-ban-may")
    expect(doc.querySelector("#handle_hint")?.textContent).toContain("give.vn/u/quy-ban-may")
    expect(doc.querySelector('a[href="/u/quy-ban-may"]')?.textContent).toBe("give.vn/u/quy-ban-may")
    expect(doc.querySelector("#bio")?.textContent).toBe("Hỗ trợ học sinh vùng cao.")
    expect(html).toContain("25/500")
    expect(html).toContain("không làm mất trạng thái xác minh")
  })

  it("shows helper copy without public link when handle is unset", () => {
    const html = renderToStaticMarkup(
      createElement(PublicProfileForm, {
        initialHandle: null,
        initialBio: null,
        action: async () => null,
      })
    )
    const doc = document.createElement("div")
    doc.innerHTML = html

    expect(doc.querySelector('a[href^="/u/"]')).toBeNull()
    expect(doc.querySelector("#handle_hint")?.textContent).toContain("Để trống nếu chưa muốn mở trang công khai")
    expect(html).toContain("0/500")
  })
})

describe("PublicProfileForm v88E live card preview, InfoTip & Decree 13 bio PII guard (DOS/Give#1228)", () => {
  it("renders borderless public card preview with badges and progressive InfoTip disclosure", () => {
    const html = renderToStaticMarkup(
      createElement(PublicProfileForm, {
        initialHandle: "quy-ban-may",
        initialBio: "Xây trường học vùng cao.",
        displayName: "Quỹ Bản Mây",
        organizerKind: "organization",
        verificationStatus: "verified",
        origin: "https://beta.give.vn",
        action: async () => null,
      })
    )
    const doc = document.createElement("div")
    doc.innerHTML = html

    const preview = doc.querySelector("[data-public-profile-preview]")
    expect(preview).not.toBeNull()
    expect(preview?.className).toContain("bg-surface")
    expect(preview?.className).not.toContain("card")
    expect(preview?.textContent).toContain("Quỹ Bản Mây")
    expect(preview?.textContent).toContain("Đã xác minh")
    expect(preview?.textContent).toContain("Tổ chức")
    expect(preview?.textContent).toContain("@quy-ban-may · beta.give.vn/u/quy-ban-may")
    expect(preview?.textContent).toContain("Xây trường học vùng cao.")

    const infoTipTrigger = doc.querySelector('[data-slot="infotip-trigger"]')
    const infoTipPopover = doc.querySelector('[data-slot="infotip-popover"]')
    expect(infoTipTrigger?.getAttribute("aria-label")).toBe("Quyền riêng tư và trạng thái xác minh hồ sơ")
    expect(infoTipPopover?.textContent).toContain("Tên pháp lý, số điện thoại và tài khoản nhận tiền")

    expect(doc.querySelector(".card .card")).toBeNull()
    expect(html).not.toMatch(RAW_PALETTE_CLASS)
  })

  it("updates [data-public-profile-preview] live as the user types handle and bio", () => {
    act(() => {
      root.render(
        createElement(PublicProfileForm, {
          initialHandle: "quy-ban-may",
          initialBio: "Giới thiệu ban đầu.",
          displayName: "Quỹ Bản Mây",
          organizerKind: "individual",
          verificationStatus: "pending",
          origin: "https://give.vn",
          action: async () => null,
        })
      )
    })

    const handleInput = container.querySelector<HTMLInputElement>("#handle")!
    const bioInput = container.querySelector<HTMLTextAreaElement>("#bio")!
    const preview = container.querySelector<HTMLElement>("[data-public-profile-preview]")!

    expect(preview.textContent).toContain("@quy-ban-may · give.vn/u/quy-ban-may")
    expect(preview.textContent).toContain("Giới thiệu ban đầu.")
    expect(preview.textContent).toContain("Cá nhân")
    expect(preview.textContent).toContain("Đang xác minh")

    act(() => {
      setControlValue(handleInput, "quy-hoc-bong-2026")
      setControlValue(bioInput, "Hỗ trợ học bổng cho học sinh miền núi.")
    })

    expect(preview.textContent).toContain("@quy-hoc-bong-2026 · give.vn/u/quy-hoc-bong-2026")
    expect(preview.textContent).toContain("Hỗ trợ học bổng cho học sinh miền núi.")

    act(() => {
      setControlValue(handleInput, "a!")
      setControlValue(bioInput, "")
    })

    expect(preview.textContent).toContain("Đường dẫn chưa hợp lệ")
    expect(preview.textContent).toContain("Chưa có phần giới thiệu ngắn.")
  })

  it.each([
    { label: "VN mobile phone", value: "Liên hệ 0901234567 để biết thêm." },
    { label: "international VN phone", value: "Hotline +84 912 345 678." },
    { label: "grouped VN landline", value: "Văn phòng 024 3812 3456." },
    { label: "bracketed VN landline", value: "Văn phòng (024) 3812 3456." },
    { label: "12-digit CCCD", value: "CCCD 001203045678 của đại diện." },
    { label: "punctuated standalone CCCD", value: "Số định danh 001203045678." },
    { label: "grouped CCCD", value: "Mã công dân 0012 0304 5678." },
    { label: "bank account number", value: "STK 19034567890123 Vietcombank." },
    { label: "Vietnamese labeled punctured account", value: "Số tài khoản: 19034567890123." },
    { label: "email address", value: "Gửi mail về organizer@example.vn nhé." },
  ])("shows non-blocking role=alert Decree 13 warning for $label and clears when removed", ({ value }) => {
    act(() => {
      root.render(
        createElement(PublicProfileForm, {
          initialHandle: "quy-ban-may",
          initialBio: "",
          action: async () => null,
        })
      )
    })

    const bioInput = container.querySelector<HTMLTextAreaElement>("#bio")!
    const submitButton = container.querySelector<HTMLButtonElement>('button[type="submit"]')!

    expect(container.querySelector('#bio_pii_warning[role="alert"]')).toBeNull()

    act(() => {
      setControlValue(bioInput, value)
    })

    const alert = container.querySelector<HTMLElement>('#bio_pii_warning[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert?.textContent).toContain("Nghị định 13")
    expect(bioInput.getAttribute("aria-describedby")).toBe("bio_hint bio_pii_warning")
    expect(submitButton.disabled).toBe(false)

    act(() => {
      setControlValue(bioInput, "Xây thư viện cộng đồng cho học sinh tiểu học.")
    })

    expect(container.querySelector('#bio_pii_warning[role="alert"]')).toBeNull()
    expect(bioInput.getAttribute("aria-describedby")).toBe("bio_hint")
  })

  it("does not raise false-positive PII alerts on formatted or unformatted >=100M VND amounts or dates", () => {
    act(() => {
      root.render(
        createElement(PublicProfileForm, {
          initialHandle: "quy-ban-may",
          initialBio: "Mục tiêu 150.000.000 đ (150000000 đ) hoàn thành trước 24/12/2026.",
          action: async () => null,
        })
      )
    })

    expect(container.querySelector('#bio_pii_warning[role="alert"]')).toBeNull()
  })

  it("CopyPublicProfileButton resolves display origin safely and copies full public URL", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })

    act(() => {
      root.render(
        createElement(CopyPublicProfileButton, {
          publicHref: "/u/quy-ban-may",
          origin: "https://give.vn",
        })
      )
    })

    const button = container.querySelector<HTMLButtonElement>("button")!
    expect(button.className).toContain("min-h-11")
    await act(async () => {
      button.click()
    })

    expect(writeText).toHaveBeenCalledWith("https://give.vn/u/quy-ban-may")

    // When configured origin is a Vercel preview alias, resolveDisplayOrigin prefers browser origin.
    act(() => {
      root.render(
        createElement(CopyPublicProfileButton, {
          publicHref: "/u/quy-ban-may",
          origin: "https://give-preview.vercel.app",
        })
      )
    })

    await act(async () => {
      button.click()
    })

    expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/u/quy-ban-may`)
  })

  it("imports Decree 13 PII detection directly from @/lib/pii-guard without route-layer indirection (DOS/Give#1271)", () => {
    const src = readFileSync(resolve(__dirname, "./PublicProfileForm.tsx"), "utf8")
    expect(src).toContain('from "@/lib/pii-guard"')
    expect(src).not.toContain("DisbursementExplainAssist")
  })

  it("wraps organizer kind badge inside a min-w-0 flex row on narrow mobile viewports (DOS/Give#1359)", () => {
    const html = renderToStaticMarkup(
      createElement(PublicProfileForm, {
        initialHandle: "quy-ban-may",
        initialBio: "Hỗ trợ học sinh vùng cao.",
        displayName: "Quỹ Bản Mây",
        organizerKind: "organization",
        verificationStatus: "verified",
        action: async () => null,
      })
    )
    const doc = document.createElement("div")
    doc.innerHTML = html

    const kindBadge = Array.from(doc.querySelectorAll("span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Tổ chức"
    )
    expect(kindBadge).toBeDefined()
    expect(kindBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(kindBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(kindBadge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )
  })
})
