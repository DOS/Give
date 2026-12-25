// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/app/actions/partner-inquiry", () => ({
  submitPilotInquiry: vi.fn(),
}))

import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"
import { dispatchCsrPilotPrefill } from "@/lib/csr-funnel"
import { PARTNER_INQUIRY_SUCCESS_MESSAGE, type PartnerInquiryResult } from "@/lib/partner-inquiry"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { PilotInquiryForm, type PartnerInquiryAction } from "./PilotInquiryForm"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  clearToasts()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.history.replaceState(null, "", "/")
  clearToasts()
  restorePolyfills()
})

function setInputValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  setter?.call(element, value)
  element.dispatchEvent(new Event("input", { bubbles: true }))
  element.dispatchEvent(new Event("change", { bubbles: true }))
}

describe("PilotInquiryForm", () => {
  it("renders accessible sponsor form with autofill hints, honeypot, and Give semantic layout", () => {
    act(() => {
      root.render(createElement(PilotInquiryForm, { track: "sponsor", id: "sponsor-pilot" }))
    })

    const card = container.querySelector<HTMLElement>("#sponsor-pilot")!
    expect(card).not.toBeNull()
    expect(card.className).toContain("max-w-[640px]")
    expect(card.className).toContain("min-w-0")

    const form = card.querySelector<HTMLFormElement>("form")!
    expect(form.getAttribute("aria-labelledby")).toBe("sponsor-pilot-heading")
    expect(card.querySelector("#sponsor-pilot-heading")?.textContent).toContain("Tài trợ đối ứng CSR")

    const trackInput = form.querySelector<HTMLInputElement>('input[name="track"]')!
    expect(trackInput.type).toBe("hidden")
    expect(trackInput.value).toBe("sponsor")

    const contactInput = form.querySelector<HTMLInputElement>('input[name="contactName"]')!
    expect(contactInput.getAttribute("autocomplete")).toBe("name")
    expect(contactInput.getAttribute("aria-invalid")).toBe("false")

    const orgInput = form.querySelector<HTMLInputElement>('input[name="organization"]')!
    expect(orgInput.getAttribute("autocomplete")).toBe("organization")

    const emailInput = form.querySelector<HTMLInputElement>('input[name="email"]')!
    expect(emailInput.type).toBe("email")
    expect(emailInput.getAttribute("autocomplete")).toBe("email")
    expect(emailInput.getAttribute("spellcheck")).toBe("false")

    const phoneInput = form.querySelector<HTMLInputElement>('input[name="phone"]')!
    expect(phoneInput.type).toBe("tel")
    expect(phoneInput.getAttribute("autocomplete")).toBe("tel")

    const scaleSelect = form.querySelector<HTMLSelectElement>('select[name="scale"]')!
    const optionValues = Array.from(scaleSelect.options).map((o) => o.value)
    expect(optionValues).toEqual(["", "under_50m", "50m_200m", "200m_500m", "over_500m"])

    const honeypot = form.querySelector<HTMLInputElement>('input[name="website"]')!
    expect(honeypot.tabIndex).toBe(-1)
    expect(honeypot.getAttribute("autocomplete")).toBe("off")
    expect(honeypot.closest('[aria-hidden="true"]')?.className).toContain("sr-only")
  })

  it("renders organizer-tailored copy and goal tiers", () => {
    act(() => {
      root.render(createElement(PilotInquiryForm, { track: "organizer", id: "organizer-pilot" }))
    })

    expect(container.querySelector("#organizer-pilot-heading")?.textContent).toContain("Nhà tổ chức")
    const scaleSelect = container.querySelector<HTMLSelectElement>('select[name="scale"]')!
    expect(Array.from(scaleSelect.options).map((o) => o.value)).toEqual([
      "",
      "under_100m",
      "100m_500m",
      "over_500m",
      "recurring_program",
    ])
  })

  it("validates fields only after interaction on blur and clears errors immediately on fix", () => {
    act(() => {
      root.render(createElement(PilotInquiryForm, { track: "sponsor", id: "blur-test" }))
    })

    const emailInput = container.querySelector<HTMLInputElement>('input[name="email"]')!

    // Blurring an untouched field does not prematurely show an error.
    act(() => {
      emailInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
    })
    expect(emailInput.getAttribute("aria-invalid")).toBe("false")
    expect(container.querySelector('[data-slot="field-error"]')).toBeNull()

    // Typing an invalid value does not yell until blur.
    act(() => {
      setInputValue(emailInput, "bad@")
    })
    expect(container.querySelector('[data-slot="field-error"]')).toBeNull()

    // Leaving the edited invalid field shows the error.
    act(() => {
      emailInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
    })
    expect(emailInput.getAttribute("aria-invalid")).toBe("true")
    expect(container.querySelector('[data-slot="field-error"]')?.textContent).toContain("email")

    // Fixing the value clears the error immediately on input/change.
    act(() => {
      setInputValue(emailInput, "anh@congty.vn")
    })
    expect(emailInput.getAttribute("aria-invalid")).toBe("false")
    expect(container.querySelector('[data-slot="field-error"]')).toBeNull()
  })

  it("submits FormData including selected scale, emits one success toast + status callout, and avoids duplicate toasts on re-render", async () => {
    const mockAction = vi.fn<PartnerInquiryAction>(async () => ({
      ok: true,
      message: PARTNER_INQUIRY_SUCCESS_MESSAGE,
      submittedAt: 1_700_000_001_000,
    }))

    act(() => {
      root.render(createElement(PilotInquiryForm, { track: "sponsor", id: "submit-ok", action: mockAction }))
    })

    const form = container.querySelector<HTMLFormElement>("form")!
    act(() => {
      setInputValue(form.querySelector('input[name="contactName"]')!, "Nguyễn Minh Anh")
      setInputValue(form.querySelector('input[name="organization"]')!, "Công ty ABC")
      setInputValue(form.querySelector('input[name="email"]')!, "anh@abc.vn")
      setInputValue(form.querySelector('input[name="phone"]')!, "0912 345 678")
      setInputValue(form.querySelector('select[name="scale"]')!, "200m_500m")
      setInputValue(
        form.querySelector('textarea[name="notes"]')!,
        "Tài trợ đối ứng 1:1 cho chương trình học bổng vùng cao."
      )
    })

    const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn }))
    })

    expect(mockAction).toHaveBeenCalledTimes(1)
    const submittedFormData = mockAction.mock.calls[0]?.[1]
    expect(submittedFormData?.get("track")).toBe("sponsor")
    expect(submittedFormData?.get("scale")).toBe("200m_500m")
    expect(submittedFormData?.get("email")).toBe("anh@abc.vn")

    const status = container.querySelector<HTMLElement>('[role="status"]')!
    expect(status).not.toBeNull()
    expect(status.textContent).toContain(PARTNER_INQUIRY_SUCCESS_MESSAGE)

    // Controlled fields reset cleanly after success.
    expect(form.querySelector<HTMLInputElement>('input[name="contactName"]')!.value).toBe("")
    expect(form.querySelector<HTMLSelectElement>('select[name="scale"]')!.value).toBe("")

    // Exactly one success toast fired.
    expect(getToastsSnapshot()).toHaveLength(1)
    expect(getToastsSnapshot()[0].tone).toBe("success")

    // Re-rendering the component with the same state does NOT emit a duplicate toast.
    act(() => {
      root.render(createElement(PilotInquiryForm, { track: "sponsor", id: "submit-ok", action: mockAction }))
    })
    expect(getToastsSnapshot()).toHaveLength(1)
  })

  it("renders inline alert callout, field errors, preserves typed values, and focuses first invalid field on server error", async () => {
    const errorResult: PartnerInquiryResult = {
      ok: false,
      message: "Vui lòng kiểm tra lại các thông tin được đánh dấu bên dưới.",
      fieldErrors: {
        email: "Vui lòng nhập địa chỉ email hợp lệ (ví dụ: ten@congty.vn).",
      },
      submittedAt: 1_700_000_002_000,
    }
    const mockAction = vi.fn<PartnerInquiryAction>(async () => errorResult)

    act(() => {
      root.render(createElement(PilotInquiryForm, { track: "organizer", id: "submit-err", action: mockAction }))
    })

    const form = container.querySelector<HTMLFormElement>("form")!
    const emailInput = form.querySelector<HTMLInputElement>('input[name="email"]')!
    act(() => {
      setInputValue(form.querySelector('input[name="contactName"]')!, "Trần Quốc Bảo")
      setInputValue(form.querySelector('input[name="organization"]')!, "Quỹ Nhịp Cầu")
      setInputValue(emailInput, "bao@example.vn")
      setInputValue(form.querySelector('select[name="scale"]')!, "100m_500m")
      setInputValue(
        form.querySelector('textarea[name="notes"]')!,
        "Gây quỹ hỗ trợ điểm trường vùng cao trong mùa mưa bão."
      )
    })

    const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn }))
    })

    const alertCallout = container.querySelector<HTMLElement>('[data-slot="callout"][role="alert"]')!
    expect(alertCallout).not.toBeNull()
    expect(alertCallout.textContent).toContain("Vui lòng kiểm tra lại")

    // Field error linked and focused, and typed values preserved.
    expect(emailInput.getAttribute("aria-invalid")).toBe("true")
    expect(document.activeElement).toBe(emailInput)
    expect(form.querySelector<HTMLInputElement>('input[name="contactName"]')!.value).toBe("Trần Quốc Bảo")
    expect(getToastsSnapshot()).toHaveLength(1)
    expect(getToastsSnapshot()[0].tone).toBe("danger")
  })

  it("prefills sponsor scale and zero-PII notes from URL query params and calculator events without touching PII fields", () => {
    window.history.replaceState(
      null,
      "",
      "/doanh-nghiep?sector=nuoc-sach-moi-truong&cap=250000000&goal=150000000&ratio=1%3A1&days=45&companyName=SecretCorp&contactName=Leaked&email=leak@corp.vn&phone=0909888777#dang-ky"
    )

    act(() => {
      root.render(createElement(PilotInquiryForm, { track: "sponsor", id: "prefill-sponsor" }))
    })

    const form = container.querySelector<HTMLFormElement>("form")!
    const contactInput = form.querySelector<HTMLInputElement>('input[name="contactName"]')!
    const orgInput = form.querySelector<HTMLInputElement>('input[name="organization"]')!
    const emailInput = form.querySelector<HTMLInputElement>('input[name="email"]')!
    const phoneInput = form.querySelector<HTMLInputElement>('input[name="phone"]')!
    const scaleSelect = form.querySelector<HTMLSelectElement>('select[name="scale"]')!
    const notesTextarea = form.querySelector<HTMLTextAreaElement>('textarea[name="notes"]')!

    // Decree 13 invariant: PII query parameters are strictly ignored
    expect(contactInput.value).toBe("")
    expect(orgInput.value).toBe("")
    expect(emailInput.value).toBe("")
    expect(phoneInput.value).toBe("")

    // Non-PII scenario fields prefill scale and notes cleanly
    expect(scaleSelect.value).toBe("200m_500m")
    expect(notesTextarea.value).toContain("Nước sạch & Môi trường bền vững")
    expect(notesTextarea.value).toContain("250.000.000 ₫")
    expect(notesTextarea.value).not.toContain("SecretCorp")
    expect(notesTextarea.value).not.toContain("leak@corp.vn")

    // Live calculator prefill event updates scale and replaces untouched auto-generated notes
    act(() => {
      dispatchCsrPilotPrefill({ cap: 600_000_000, goal: 600_000_000, ratio: "1:1" })
    })
    expect(scaleSelect.value).toBe("over_500m")
    expect(notesTextarea.value).toContain("600.000.000 ₫")

    // Once the visitor types custom notes, subsequent calculator prefill updates scale without clobbering custom notes
    act(() => {
      setInputValue(notesTextarea, "Doanh nghiệp muốn tài trợ học bổng tại Lào Cai trong quý 3.")
    })
    act(() => {
      dispatchCsrPilotPrefill({ cap: 40_000_000, goal: 40_000_000, ratio: "1:1" })
    })
    expect(scaleSelect.value).toBe("under_50m")
    expect(notesTextarea.value).toBe("Doanh nghiệp muốn tài trợ học bổng tại Lào Cai trong quý 3.")
  })

  it("keeps clientErrors.notes intact on prefill when custom notes are < 10 chars (DOS/Give#810)", () => {
    act(() => {
      root.render(createElement(PilotInquiryForm, { track: "sponsor", id: "short-notes-prefill" }))
    })

    const form = container.querySelector<HTMLFormElement>("form")!
    const scaleSelect = form.querySelector<HTMLSelectElement>('select[name="scale"]')!
    const notesTextarea = form.querySelector<HTMLTextAreaElement>('textarea[name="notes"]')!

    // Visitor enters < 10-char custom notes and blurs -> validation error renders on notes
    act(() => {
      setInputValue(notesTextarea, "Ngắn")
    })
    act(() => {
      notesTextarea.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
    })
    expect(notesTextarea.getAttribute("aria-invalid")).toBe("true")
    expect(form.querySelectorAll('[data-slot="field-error"]')).toHaveLength(1)

    // Firing calculator prefill updates scale, keeps custom notes ("Ngắn"), and NEVER clears clientErrors.notes
    act(() => {
      dispatchCsrPilotPrefill({ cap: 100_000_000, goal: 100_000_000, ratio: "1:1" })
    })
    expect(scaleSelect.value).toBe("50m_200m")
    expect(notesTextarea.value).toBe("Ngắn")
    expect(notesTextarea.getAttribute("aria-invalid")).toBe("true")
    expect(form.querySelectorAll('[data-slot="field-error"]')).toHaveLength(1)

    // If the visitor clears custom notes back to "" (still invalid on blur), prefill applies autoNotes and clears error
    act(() => {
      setInputValue(notesTextarea, "")
    })
    act(() => {
      notesTextarea.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
    })
    expect(notesTextarea.getAttribute("aria-invalid")).toBe("true")

    act(() => {
      dispatchCsrPilotPrefill({ cap: 250_000_000, goal: 150_000_000, ratio: "1:1" })
    })
    expect(scaleSelect.value).toBe("200m_500m")
    expect(notesTextarea.value.length).toBeGreaterThanOrEqual(10)
    expect(notesTextarea.getAttribute("aria-invalid")).toBe("false")
    expect(form.querySelectorAll('[data-slot="field-error"]')).toHaveLength(0)
  })

  it("emits non-blocking browser-local Decree 13 PII warnings on notes only while excluding corporate contact fields (Give v98B, DOS/Give#1335)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const mockAction = vi.fn<PartnerInquiryAction>(async () => ({
      ok: true,
      message: PARTNER_INQUIRY_SUCCESS_MESSAGE,
      submittedAt: 1_700_000_009_000,
    }))

    try {
      act(() => {
        root.render(createElement(PilotInquiryForm, { track: "sponsor", id: "pii-guard-test", action: mockAction }))
      })

      const form = container.querySelector<HTMLFormElement>("form")!
      const contactInput = form.querySelector<HTMLInputElement>('input[name="contactName"]')!
      const orgInput = form.querySelector<HTMLInputElement>('input[name="organization"]')!
      const emailInput = form.querySelector<HTMLInputElement>('input[name="email"]')!
      const phoneInput = form.querySelector<HTMLInputElement>('input[name="phone"]')!
      const scaleSelect = form.querySelector<HTMLSelectElement>('select[name="scale"]')!
      const notesTextarea = form.querySelector<HTMLTextAreaElement>('textarea[name="notes"]')!
      const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
      const statusRegion = form.querySelector<HTMLElement>("[data-pilot-notes-pii-status]")!

      // Live status region is always mounted, polite, and hidden in print
      expect(statusRegion).not.toBeNull()
      expect(statusRegion.getAttribute("role")).toBe("status")
      expect(statusRegion.getAttribute("aria-live")).toBe("polite")
      expect(statusRegion.className).toContain("print:hidden")
      expect(form.querySelector("#pii-guard-test-notes-pii-warning")).toBeNull()
      expect(notesTextarea.getAttribute("aria-describedby")).toBe("pii-guard-test-notes-hint")

      // Filling structured corporate contact fields (name, org, email, phone) triggers ZERO PII warnings
      act(() => {
        setInputValue(contactInput, "Nguyễn Minh Anh")
        setInputValue(orgInput, "Công ty Cổ phần Xanh Việt")
        setInputValue(emailInput, "anh.nguyen@xanhviet.vn")
        setInputValue(phoneInput, "0912 345 678")
        setInputValue(scaleSelect, "200m_500m")
      })
      expect(form.querySelector('[data-public-pii-warning="true"]')).toBeNull()

      // Clean inquiry notes (including VND figures and dates) trigger zero warnings
      act(() => {
        setInputValue(
          notesTextarea,
          "Doanh nghiệp dự kiến tài trợ đối ứng 250.000.000 ₫ cho học bổng vùng cao ngày 15/01/2027."
        )
      })
      expect(form.querySelector("#pii-guard-test-notes-pii-warning")).toBeNull()
      expect(notesTextarea.getAttribute("aria-describedby")).toBe("pii-guard-test-notes-hint")

      // Phone, CCCD, bank account, email in notes trigger polite advisory without setting aria-invalid or echoing raw PII
      const cases: Array<{ sample: string; rawToken: string; expectedLabel: string }> = [
        {
          sample: "Nhờ gọi thêm cho anh Hùng số 0912345678 để trao đổi học bổng.",
          rawToken: "0912345678",
          expectedLabel: "Số điện thoại",
        },
        {
          sample: "Danh sách đại diện có CCCD 001203045678 phụ trách dự án.",
          rawToken: "001203045678",
          expectedLabel: "Số CCCD / CMND",
        },
        {
          sample: "Dự kiến giải ngân từ STK 19034567890123 sang quỹ đối ứng.",
          rawToken: "19034567890123",
          expectedLabel: "Số tài khoản ngân hàng",
        },
        {
          sample: "CC thêm email partner.csr@example.vn khi gửi tài liệu thí điểm.",
          rawToken: "partner.csr@example.vn",
          expectedLabel: "Địa chỉ email",
        },
      ]

      for (const tc of cases) {
        act(() => {
          setInputValue(notesTextarea, tc.sample)
        })

        const warning = form.querySelector<HTMLElement>("#pii-guard-test-notes-pii-warning")!
        expect(warning).not.toBeNull()
        expect(warning.getAttribute("data-public-pii-warning")).toBe("true")
        expect(warning.textContent).toContain(tc.expectedLabel)
        expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
        expect(warning.textContent).not.toContain(tc.rawToken)
        expect(notesTextarea.getAttribute("aria-invalid")).toBe("false")
        expect(notesTextarea.getAttribute("aria-describedby")).toBe(
          "pii-guard-test-notes-hint pii-guard-test-notes-pii-warning"
        )
        expect(submitBtn.disabled).toBe(false)
      }

      // Merging aria-describedby with a validation error keeps hint, warning, and error IDs intact
      act(() => {
        setInputValue(notesTextarea, "a@b.co")
      })
      act(() => {
        notesTextarea.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))
      })
      expect(notesTextarea.getAttribute("aria-invalid")).toBe("true")
      expect(notesTextarea.getAttribute("aria-describedby")).toBe(
        "pii-guard-test-notes-hint pii-guard-test-notes-pii-warning pii-guard-test-notes-error"
      )

      // Fixing length clears aria-invalid while keeping the non-blocking PII warning
      act(() => {
        setInputValue(notesTextarea, "Trao đổi thêm qua email partner.csr@example.vn cho kế hoạch quý 2.")
      })
      expect(notesTextarea.getAttribute("aria-invalid")).toBe("false")
      expect(notesTextarea.getAttribute("aria-describedby")).toBe(
        "pii-guard-test-notes-hint pii-guard-test-notes-pii-warning"
      )

      // Submitting with an active PII advisory succeeds non-blockingly and resets the warning cleanly
      await act(async () => {
        form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn }))
      })

      expect(mockAction).toHaveBeenCalledTimes(1)
      expect(mockAction.mock.calls[0]?.[1].get("notes")).toBe(
        "Trao đổi thêm qua email partner.csr@example.vn cho kế hoạch quý 2."
      )
      expect(notesTextarea.value).toBe("")
      expect(form.querySelector("#pii-guard-test-notes-pii-warning")).toBeNull()
      expect(notesTextarea.getAttribute("aria-describedby")).toBe("pii-guard-test-notes-hint")
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it("applies the same browser-local PII guard on organizer track notes while excluding organizer contact fields (Give v98B, DOS/Give#1335)", () => {
    act(() => {
      root.render(createElement(PilotInquiryForm, { track: "organizer", id: "organizer-pii-test" }))
    })

    const form = container.querySelector<HTMLFormElement>("form")!
    const emailInput = form.querySelector<HTMLInputElement>('input[name="email"]')!
    const phoneInput = form.querySelector<HTMLInputElement>('input[name="phone"]')!
    const notesTextarea = form.querySelector<HTMLTextAreaElement>('textarea[name="notes"]')!

    act(() => {
      setInputValue(emailInput, "organizer@quynhipcau.vn")
      setInputValue(phoneInput, "0988 123 456")
    })
    expect(form.querySelector('[data-public-pii-warning="true"]')).toBeNull()

    act(() => {
      setInputValue(notesTextarea, "Nhóm dự kiến xây điểm trường, liên hệ 0988123456.")
    })
    const warning = form.querySelector<HTMLElement>("#organizer-pii-test-notes-pii-warning")!
    expect(warning).not.toBeNull()
    expect(warning.textContent).toContain("Số điện thoại")
    expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
    expect(warning.textContent).not.toContain("0988123456")
    expect(notesTextarea.getAttribute("aria-invalid")).toBe("false")
  })
})
