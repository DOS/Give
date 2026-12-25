// @vitest-environment happy-dom
/**
 * Unit tests for `PublicPiiGuardedInput` (Give v94D, DOS/Give#1298):
 * - Browser-local Decree 13 PII detection for phone, bank account, CCCD/CMND, and email
 * - Zero false positives on normal titles / beneficiary / milestone / tier copy including VND amounts
 * - Non-blocking: never sets `aria-invalid`, never blocks native form submission, never echoes raw PII
 * - Controlled & uncontrolled support, `aria-describedby` merging, native form reset, ref forwarding
 * - Suppressed warnings when `disabled` or `readOnly` while preserving native props and submission
 * - Zero-JS SSR render parity (`<input name="...">` submits natively)
 */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement, createRef, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PublicPiiGuardedInput } from "./PublicPiiGuardedInput"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  if (setter) {
    setter.call(input, value)
  } else {
    input.value = value
  }
  input.dispatchEvent(new Event("input", { bubbles: true }))
  input.dispatchEvent(new Event("change", { bubbles: true }))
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

describe("PublicPiiGuardedInput (Give v94D, DOS/Give#1298)", () => {
  it("triggers zero false warnings on clean campaign titles, beneficiary info, and VND amounts", () => {
    act(() => {
      root.render(
        createElement(PublicPiiGuardedInput, {
          id: "campaign-title",
          warningId: "campaign-title-pii-warning",
          surfaceLabel: "tiêu đề công khai của chiến dịch",
          name: "title",
          "aria-describedby": "campaign-title-hint",
          className: "field",
        })
      )
    })

    const input = container.querySelector<HTMLInputElement>("input#campaign-title")!
    expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
    expect(input.getAttribute("aria-describedby")).toBe("campaign-title-hint")
    expect(input.hasAttribute("aria-invalid")).toBe(false)

    // Always-mounted polite status live region exists even when clean
    const liveRegion = container.querySelector<HTMLElement>('[role="status"][aria-live="polite"]')
    expect(liveRegion).not.toBeNull()

    for (const cleanText of [
      "Xây cầu dân sinh 150.000.000 ₫ cho xã vùng cao",
      "Ủng hộ 150000000 đ mua sách giáo khoa năm học 2026-2027",
      "Các em học sinh tiểu học điểm trường Mường Lát",
      "Mã tham chiếu GVA7K3M9P — đợt 1 ngày 25/12/2026",
    ]) {
      act(() => {
        setInputValue(input, cleanText)
      })
      expect(container.querySelector('[data-public-pii-warning="true"]')).toBeNull()
      expect(input.getAttribute("aria-describedby")).toBe("campaign-title-hint")
      expect(input.hasAttribute("aria-invalid")).toBe(false)
    }
  })

  it("displays a polite non-blocking Decree 13 warning for phone, bank account, CCCD, and email without echoing raw PII or setting aria-invalid", () => {
    const onChange = vi.fn()
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(PublicPiiGuardedInput, {
            id: "milestone-title",
            warningId: "milestone-title-pii-warning",
            surfaceLabel: "tên mốc công khai trên trang chiến dịch",
            name: "title",
            required: true,
            minLength: 2,
            maxLength: 120,
            "aria-describedby": "milestone-title-hint",
            onChange,
            className: "field",
          })
        )
      )
    })

    const form = container.querySelector("form")!
    const input = form.querySelector<HTMLInputElement>("input#milestone-title")!

    const cases: Array<{ sample: string; rawPiiToken: string; expectedLabel: string }> = [
      { sample: "Liên hệ 0912345678 để nhận sách", rawPiiToken: "0912345678", expectedLabel: "Số điện thoại" },
      {
        sample: "Chuyển vào STK 19034567890123",
        rawPiiToken: "19034567890123",
        expectedLabel: "Số tài khoản ngân hàng",
      },
      { sample: "CCCD 001203045678 đại diện", rawPiiToken: "001203045678", expectedLabel: "Số CCCD / CMND" },
      {
        sample: "Nhắn qua lan.nguyen@example.com",
        rawPiiToken: "lan.nguyen@example.com",
        expectedLabel: "Địa chỉ email",
      },
    ]

    for (const { sample, rawPiiToken, expectedLabel } of cases) {
      act(() => {
        setInputValue(input, sample)
      })

      const warning = container.querySelector<HTMLElement>("#milestone-title-pii-warning")!
      expect(warning).not.toBeNull()
      expect(warning.parentElement!.getAttribute("role")).toBe("status")
      expect(warning.parentElement!.getAttribute("aria-live")).toBe("polite")
      expect(warning.textContent).toContain(expectedLabel)
      expect(warning.textContent).toContain("tên mốc công khai trên trang chiến dịch")
      expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      // Zero raw user PII echoed in the warning
      expect(warning.textContent).not.toContain(rawPiiToken)
      // Never marks input as invalid and preserves native FormData submission
      expect(input.hasAttribute("aria-invalid")).toBe(false)
      expect(input.getAttribute("aria-describedby")).toBe("milestone-title-hint milestone-title-pii-warning")
      expect(new FormData(form).get("title")).toBe(sample)
    }

    expect(onChange).toHaveBeenCalled()

    // Clearing PII removes the warning and restores aria-describedby cleanly
    act(() => {
      setInputValue(input, "Mua vật liệu đợt 1")
    })
    expect(container.querySelector("#milestone-title-pii-warning")).toBeNull()
    expect(input.getAttribute("aria-describedby")).toBe("milestone-title-hint")
  })

  it("supports controlled inputs via value + onChange", () => {
    function ControlledHarness() {
      const [val, setVal] = useState("")
      return createElement(PublicPiiGuardedInput, {
        id: "controlled-input",
        warningId: "controlled-input-pii-warning",
        surfaceLabel: "tên phần thưởng công khai trên trang dự án",
        name: "title",
        value: val,
        onChange: (e) => setVal(e.currentTarget.value),
      })
    }

    act(() => {
      root.render(createElement(ControlledHarness))
    })

    const input = container.querySelector<HTMLInputElement>("input#controlled-input")!
    expect(container.querySelector("#controlled-input-pii-warning")).toBeNull()

    act(() => {
      setInputValue(input, "Gói quà gửi về contact@example.vn")
    })
    const warning = container.querySelector("#controlled-input-pii-warning")!
    expect(warning).not.toBeNull()
    expect(warning.textContent).toContain("Địa chỉ email")
    expect(warning.textContent).not.toContain("contact@example.vn")
    expect(input.getAttribute("aria-describedby")).toBe("controlled-input-pii-warning")

    act(() => {
      setInputValue(input, "Gói quà tri ân")
    })
    expect(container.querySelector("#controlled-input-pii-warning")).toBeNull()
    expect(input.getAttribute("aria-describedby")).toBeNull()
  })

  it("suppresses warnings when disabled or readOnly while preserving native props and submission", () => {
    act(() => {
      root.render(
        createElement(
          "form",
          null,
          createElement(PublicPiiGuardedInput, {
            id: "readonly-title",
            warningId: "readonly-title-pii-warning",
            surfaceLabel: "tiêu đề công khai của chiến dịch",
            name: "readonly_title",
            readOnly: true,
            defaultValue: "Liên hệ 0912345678",
            "aria-describedby": "readonly-hint",
          }),
          createElement(PublicPiiGuardedInput, {
            id: "disabled-title",
            warningId: "disabled-title-pii-warning",
            surfaceLabel: "tiêu đề công khai của chiến dịch",
            name: "disabled_title",
            disabled: true,
            defaultValue: "Email test@example.com",
            "aria-describedby": "disabled-hint",
          })
        )
      )
    })

    const form = container.querySelector("form")!
    const readonlyInput = form.querySelector<HTMLInputElement>("input#readonly-title")!
    const disabledInput = form.querySelector<HTMLInputElement>("input#disabled-title")!

    expect(readonlyInput.readOnly).toBe(true)
    expect(disabledInput.disabled).toBe(true)
    expect(container.querySelector("#readonly-title-pii-warning")).toBeNull()
    expect(container.querySelector("#disabled-title-pii-warning")).toBeNull()
    expect(readonlyInput.getAttribute("aria-describedby")).toBe("readonly-hint")
    expect(disabledInput.getAttribute("aria-describedby")).toBe("disabled-hint")
    // Read-only inputs still participate natively in FormData submission
    expect(new FormData(form).get("readonly_title")).toBe("Liên hệ 0912345678")
  })

  it("clears the warning when the enclosing form is natively reset (ActionForm resetOnSuccess)", () => {
    vi.useFakeTimers()
    try {
      act(() => {
        root.render(
          createElement(
            "form",
            null,
            createElement(PublicPiiGuardedInput, {
              id: "new-tier-title",
              warningId: "new-tier-title-pii-warning",
              surfaceLabel: "tên phần thưởng công khai trên trang dự án",
              name: "title",
              "aria-describedby": "new-tier-title-hint",
            })
          )
        )
      })

      const form = container.querySelector("form")!
      const input = form.querySelector<HTMLInputElement>("input#new-tier-title")!

      act(() => {
        setInputValue(input, "Gọi 0987654321 nhận quà")
      })
      expect(container.querySelector("#new-tier-title-pii-warning")).not.toBeNull()

      act(() => {
        form.reset()
        vi.runAllTimers()
      })
      expect(input.value).toBe("")
      expect(container.querySelector("#new-tier-title-pii-warning")).toBeNull()
      expect(input.getAttribute("aria-describedby")).toBe("new-tier-title-hint")
    } finally {
      vi.useRealTimers()
    }
  })

  it("renders a native named input in SSR HTML for zero-JS submission and flags prefilled PII when editable", () => {
    const cleanHtml = renderToStaticMarkup(
      createElement(PublicPiiGuardedInput, {
        id: "title",
        warningId: "title_pii_warning",
        surfaceLabel: "tiêu đề công khai của chiến dịch",
        name: "title",
        required: true,
        minLength: 5,
        maxLength: 120,
        defaultValue: "Tủ sách cho em",
      })
    )
    const cleanDiv = document.createElement("div")
    cleanDiv.innerHTML = cleanHtml
    const cleanInput = cleanDiv.querySelector("input#title")!
    expect(cleanInput.getAttribute("name")).toBe("title")
    expect(cleanInput.hasAttribute("required")).toBe(true)
    expect(cleanInput.getAttribute("minlength")).toBe("5")
    expect(cleanInput.getAttribute("maxlength")).toBe("120")
    expect(cleanInput.hasAttribute("aria-invalid")).toBe(false)
    expect(cleanDiv.querySelector("#title_pii_warning")).toBeNull()

    const prefilledPiiHtml = renderToStaticMarkup(
      createElement(PublicPiiGuardedInput, {
        id: "beneficiary_name",
        warningId: "beneficiary_name_pii_warning",
        surfaceLabel: "tên người thụ hưởng công khai trên trang chiến dịch",
        name: "beneficiary_name",
        defaultValue: "Nguyễn Văn A - 0912345678",
      })
    )
    const prefilledDiv = document.createElement("div")
    prefilledDiv.innerHTML = prefilledPiiHtml
    const prefilledInput = prefilledDiv.querySelector("input#beneficiary_name")!
    expect(prefilledInput.getAttribute("aria-describedby")).toBe("beneficiary_name_pii_warning")
    expect(prefilledInput.hasAttribute("aria-invalid")).toBe(false)
    const warning = prefilledDiv.querySelector("#beneficiary_name_pii_warning")!
    expect(warning).not.toBeNull()
    expect(warning.parentElement!.getAttribute("role")).toBe("status")
    expect(warning.parentElement!.getAttribute("aria-live")).toBe("polite")
    expect(warning.textContent).toContain("Số điện thoại")
    expect(warning.textContent).not.toContain("0912345678")
  })

  it("re-attaches native form reset listener across remounts and forwards ref cleanly", () => {
    vi.useFakeTimers()
    try {
      const inputRef = createRef<HTMLInputElement>()
      const renderInForm = (formKey: string) =>
        createElement(
          "form",
          { key: formKey, "data-form-key": formKey },
          createElement(PublicPiiGuardedInput, {
            id: `guarded-${formKey}`,
            warningId: `guarded-warn-${formKey}`,
            surfaceLabel: "tiêu đề công khai của chiến dịch",
            name: "title",
            ref: inputRef,
          })
        )

      act(() => {
        root.render(renderInForm("form-a"))
      })
      expect(inputRef.current?.id).toBe("guarded-form-a")

      act(() => {
        root.render(renderInForm("form-b"))
      })
      const formB = container.querySelector<HTMLFormElement>('form[data-form-key="form-b"]')!
      const inputB = formB.querySelector<HTMLInputElement>("input#guarded-form-b")!
      expect(inputRef.current).toBe(inputB)

      act(() => {
        setInputValue(inputB, "Email: remount@example.vn")
      })
      expect(container.querySelector("#guarded-warn-form-b")).not.toBeNull()

      act(() => {
        formB.reset()
        vi.runAllTimers()
      })
      expect(inputB.value).toBe("")
      expect(container.querySelector("#guarded-warn-form-b")).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("supports custom warningMessage for non-public surfaces and carries print:hidden on the live region (DOS/Give#1335)", () => {
    act(() => {
      root.render(
        createElement(PublicPiiGuardedInput, {
          id: "internal-evidence",
          warningId: "internal-evidence-pii-warning",
          warningMessage: "Bằng chứng lưu nội bộ, không hiển thị công khai.",
          name: "evidence",
        })
      )
    })

    const liveRegion = container.querySelector<HTMLElement>('[role="status"][aria-live="polite"]')!
    expect(liveRegion.className).toContain("print:hidden")

    const input = container.querySelector<HTMLInputElement>("input#internal-evidence")!
    act(() => {
      setInputValue(input, "Email staff@example.vn")
    })

    const warning = container.querySelector<HTMLElement>("#internal-evidence-pii-warning")!
    expect(warning).not.toBeNull()
    expect(warning.textContent).toContain("Bằng chứng lưu nội bộ, không hiển thị công khai.")
    expect(warning.textContent).not.toContain("muốn công khai")
  })

  it("uses shared @/lib/pii-guard and Give semantic tokens only (zero network calls or raw Tailwind palette classes)", () => {
    const src = readFileSync(resolve(__dirname, "./PublicPiiGuardedInput.tsx"), "utf8")
    expect(src).toContain('from "@/lib/pii-guard"')
    expect(src).not.toMatch(/\bfetch\s*\(/)
    expect(src).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
  })
})
