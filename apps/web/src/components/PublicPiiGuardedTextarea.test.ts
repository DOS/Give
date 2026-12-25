// @vitest-environment happy-dom
/**
 * Unit tests for `PublicPiiGuardedTextarea` (Give v90C, DOS/Give#1249):
 * - Browser-local Decree 13 PII detection for phone, bank account, CCCD/CMND, and email
 * - Zero false positives on normal donor wishes / comments including VND amounts
 * - `aria-describedby` merging without clobbering existing `hintId` / `infoId`
 * - Native form reset clearing stale PII warnings
 * - Zero-JS SSR render parity (`<textarea name="...">` works natively)
 */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement, createRef } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { mergeAriaDescribedBy, PublicPiiGuardedTextarea } from "./PublicPiiGuardedTextarea"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  if (setter) {
    setter.call(textarea, value)
  } else {
    textarea.value = value
  }
  textarea.dispatchEvent(new Event("input", { bubbles: true }))
  textarea.dispatchEvent(new Event("change", { bubbles: true }))
}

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

describe("mergeAriaDescribedBy", () => {
  it("merges warningId without clobbering existing tokens or duplicating IDs", () => {
    expect(mergeAriaDescribedBy(undefined, undefined)).toBeUndefined()
    expect(mergeAriaDescribedBy("comment-new-hint", undefined)).toBe("comment-new-hint")
    expect(mergeAriaDescribedBy(undefined, "comment-new-pii-warning")).toBe("comment-new-pii-warning")
    expect(mergeAriaDescribedBy("comment-new-hint", "comment-new-pii-warning")).toBe(
      "comment-new-hint comment-new-pii-warning"
    )
    expect(mergeAriaDescribedBy("hint-1   info-1", "warn-1")).toBe("hint-1 info-1 warn-1")
    expect(mergeAriaDescribedBy("hint-1 warn-1", "warn-1")).toBe("hint-1 warn-1")
  })
})

describe("PublicPiiGuardedTextarea (Give v90C, DOS/Give#1249)", () => {
  it("triggers zero false warnings on normal wishes and comments including VND amounts", () => {
    act(() => {
      root.render(
        createElement(PublicPiiGuardedTextarea, {
          id: "donate-message",
          warningId: "donate-message-pii-warning",
          surfaceLabel: "lời chúc công khai",
          name: "message",
          "aria-describedby": "donate-message-info",
          className: "field",
        })
      )
    })

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea#donate-message")!
    expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
    expect(textarea.getAttribute("aria-describedby")).toBe("donate-message-info")

    for (const cleanText of [
      "Chúc chiến dịch sớm đạt 50.000.000 ₫",
      "Ủng hộ 150000000 đ xây trường cho các em nhỏ vùng cao!",
      "Cảm ơn nhóm đã minh bạch sao kê ngày 24/12/2026.",
      "Mã ủng hộ GVA7K3M9P — chúc mọi người nhiều sức khỏe.",
    ]) {
      act(() => {
        setTextareaValue(textarea, cleanText)
      })
      expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
      expect(textarea.getAttribute("aria-describedby")).toBe("donate-message-info")
    }
  })

  it("displays an inline plain-VN Decree 13 status warning for phone, bank account, CCCD, and email", () => {
    const onChange = vi.fn()
    act(() => {
      root.render(
        createElement(PublicPiiGuardedTextarea, {
          id: "comment-new-body",
          warningId: "comment-new-pii-warning",
          surfaceLabel: "bình luận công khai",
          name: "body",
          "aria-describedby": "comment-new-hint",
          onChange,
          className: "field",
        })
      )
    })

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea#comment-new-body")!

    const cases: Array<{ sample: string; expectedLabel: string }> = [
      { sample: "Liên hệ mình qua số 0912345678 nhé", expectedLabel: "Số điện thoại" },
      { sample: "Chuyển vào STK 19034567890123 giúp mình", expectedLabel: "Số tài khoản ngân hàng" },
      { sample: "CCCD 001203045678 của em mình", expectedLabel: "Số CCCD / CMND" },
      { sample: "Gửi hóa đơn về lan.nguyen@example.com nha", expectedLabel: "Địa chỉ email" },
    ]

    for (const { sample, expectedLabel } of cases) {
      act(() => {
        setTextareaValue(textarea, sample)
      })

      const warning = container.querySelector<HTMLElement>("#comment-new-pii-warning")!
      expect(warning).not.toBeNull()
      expect(warning.parentElement!.getAttribute("role")).toBe("status")
      expect(warning.parentElement!.getAttribute("aria-live")).toBe("polite")
      expect(warning.textContent).toContain(expectedLabel)
      expect(warning.textContent).toContain("bình luận công khai")
      expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(textarea.getAttribute("aria-describedby")).toBe("comment-new-hint comment-new-pii-warning")
    }

    expect(onChange).toHaveBeenCalled()

    // Clearing PII removes the warning and restores aria-describedby cleanly
    act(() => {
      setTextareaValue(textarea, "Chúc chiến dịch thành công tốt đẹp!")
    })
    expect(container.querySelector("#comment-new-pii-warning")).toBeNull()
    expect(textarea.getAttribute("aria-describedby")).toBe("comment-new-hint")
  })

  it("clears the warning when the enclosing form is natively reset (ActionForm resetOnSuccess)", async () => {
    vi.useFakeTimers()
    try {
      act(() => {
        root.render(
          createElement(
            "form",
            null,
            createElement(PublicPiiGuardedTextarea, {
              id: "comment-reply-1",
              warningId: "comment-reply-pii-warning-1",
              surfaceLabel: "phản hồi công khai",
              name: "body",
              "aria-describedby": "comment-reply-hint-1",
            })
          )
        )
      })

      const form = container.querySelector("form")!
      const textarea = form.querySelector<HTMLTextAreaElement>("textarea#comment-reply-1")!

      act(() => {
        setTextareaValue(textarea, "Gọi mình số 0987654321")
      })
      expect(container.querySelector("#comment-reply-pii-warning-1")).not.toBeNull()

      act(() => {
        form.reset()
        vi.runAllTimers()
      })
      expect(textarea.value).toBe("")
      expect(container.querySelector("#comment-reply-pii-warning-1")).toBeNull()
      expect(textarea.getAttribute("aria-describedby")).toBe("comment-reply-hint-1")
    } finally {
      vi.useRealTimers()
    }
  })

  it("renders a native named textarea in SSR HTML for zero-JS submission and flags prefilled PII", () => {
    const cleanHtml = renderToStaticMarkup(
      createElement(PublicPiiGuardedTextarea, {
        id: "donate-message",
        warningId: "donate-message-pii-warning",
        surfaceLabel: "lời chúc công khai",
        name: "message",
        rows: 3,
        maxLength: 500,
        "aria-describedby": "donate-message-info",
      })
    )
    const cleanDiv = document.createElement("div")
    cleanDiv.innerHTML = cleanHtml
    const cleanTextarea = cleanDiv.querySelector("textarea#donate-message")!
    expect(cleanTextarea.getAttribute("name")).toBe("message")
    expect(cleanTextarea.getAttribute("aria-describedby")).toBe("donate-message-info")
    expect(cleanDiv.querySelector("#donate-message-pii-warning")).toBeNull()

    const prefilledPiiHtml = renderToStaticMarkup(
      createElement(PublicPiiGuardedTextarea, {
        id: "comment-edit-42",
        warningId: "comment-edit-pii-warning-42",
        surfaceLabel: "bình luận công khai",
        name: "body",
        defaultValue: "Liên hệ 0912345678 hoặc test@example.com",
        "aria-describedby": "comment-edit-hint-42",
      })
    )
    const prefilledDiv = document.createElement("div")
    prefilledDiv.innerHTML = prefilledPiiHtml
    const prefilledTextarea = prefilledDiv.querySelector("textarea#comment-edit-42")!
    expect(prefilledTextarea.getAttribute("aria-describedby")).toBe("comment-edit-hint-42 comment-edit-pii-warning-42")
    const warning = prefilledDiv.querySelector("#comment-edit-pii-warning-42")!
    expect(warning).not.toBeNull()
    expect(warning.parentElement!.getAttribute("role")).toBe("status")
    expect(warning.parentElement!.getAttribute("aria-live")).toBe("polite")
  })

  it("re-attaches native form reset listener reliably across remounts and forwards ref (DOS/Give#1260)", () => {
    vi.useFakeTimers()
    try {
      const textareaRef = createRef<HTMLTextAreaElement>()
      const renderInForm = (formKey: string) =>
        createElement(
          "form",
          { key: formKey, "data-form-key": formKey },
          createElement(PublicPiiGuardedTextarea, {
            id: `guarded-${formKey}`,
            warningId: `guarded-warn-${formKey}`,
            surfaceLabel: "bình luận công khai",
            name: "body",
            ref: textareaRef,
          })
        )

      act(() => {
        root.render(renderInForm("form-a"))
      })
      expect(textareaRef.current?.id).toBe("guarded-form-a")

      // Remount inside a brand-new <form> element
      act(() => {
        root.render(renderInForm("form-b"))
      })
      const formB = container.querySelector<HTMLFormElement>('form[data-form-key="form-b"]')!
      const textareaB = formB.querySelector<HTMLTextAreaElement>("textarea#guarded-form-b")!
      expect(textareaRef.current).toBe(textareaB)

      act(() => {
        setTextareaValue(textareaB, "Email: remount@example.vn")
      })
      expect(container.querySelector("#guarded-warn-form-b")).not.toBeNull()

      act(() => {
        formB.reset()
        vi.runAllTimers()
      })
      expect(textareaB.value).toBe("")
      expect(container.querySelector("#guarded-warn-form-b")).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("supports custom warningMessage for non-public surfaces and carries print:hidden on the live region (DOS/Give#1335)", () => {
    act(() => {
      root.render(
        createElement(PublicPiiGuardedTextarea, {
          id: "internal-reason",
          warningId: "internal-reason-pii-warning",
          warningMessage: "Lưu nội bộ, không hiển thị công khai.",
          name: "reason",
        })
      )
    })

    const liveRegion = container.querySelector<HTMLElement>('[role="status"][aria-live="polite"]')!
    expect(liveRegion.className).toContain("print:hidden")

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea#internal-reason")!
    act(() => {
      setTextareaValue(textarea, "Liên hệ 0912345678")
    })

    const warning = container.querySelector<HTMLElement>("#internal-reason-pii-warning")!
    expect(warning).not.toBeNull()
    expect(warning.textContent).toContain("Lưu nội bộ, không hiển thị công khai.")
    expect(warning.textContent).not.toContain("muốn công khai")
  })

  it("imports shared PII detection from @/lib/pii-guard without route-layer coupling (DOS/Give#1260)", () => {
    const src = readFileSync(resolve(__dirname, "./PublicPiiGuardedTextarea.tsx"), "utf8")
    expect(src).toContain('from "@/lib/pii-guard"')
    expect(src).not.toContain("DisbursementExplainAssist")
  })
})
