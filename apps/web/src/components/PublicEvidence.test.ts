// @vitest-environment happy-dom
/**
 * Unit & accessibility tests for `PublicEvidenceList` (Give v98B, DOS/Give#1335):
 * - Signed-in report disclosure renders `PublicPiiGuardedTextarea` inside `print:hidden`
 * - Browser-local Decree 13 PII detection on phone, CCCD, bank account, and email
 * - Zero false positives on normal Vietnamese report notes (VND amounts, dates, GV codes)
 * - Strictly non-blocking: never sets `aria-invalid`, never echoes raw PII, never blocks submit
 * - Always-mounted `role="status" aria-live="polite"` live region and `aria-describedby` wiring
 * - Clean reset via `ActionForm` `resetOnSuccess` after successful submission
 * - Signed-out visitors receive the login link with no report form
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ActionResult } from "@/lib/errors"
import type { PublicEvidence } from "@/lib/statement"

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    width,
    height,
    className,
  }: {
    src: string
    alt: string
    width?: number
    height?: number
    className?: string
  }) => createElement("img", { src, alt, width, height, className }),
}))

const { PublicEvidenceList } = await import("./PublicEvidence")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const EVIDENCE_ID = "ev-11111111-1111-4111-8111-111111111111"
const sampleEvidence: PublicEvidence[] = [
  {
    id: EVIDENCE_ID,
    bank_transaction_id: "tx-11111111-1111-4111-8111-111111111111",
    kind: "receipt",
    storage_path: "campaign-1/receipt-1.jpg",
    created_at: "2026-12-20T03:00:00Z",
  },
]

let container: HTMLDivElement
let root: Root

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  setter?.call(textarea, value)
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

describe("PublicEvidenceList (Give v98B, DOS/Give#1335)", () => {
  it("returns null when there are no evidence items and renders login link when signed out", () => {
    act(() => {
      root.render(createElement(PublicEvidenceList, { evidence: [], report: null, loginHref: "/auth/login" }))
    })
    expect(container.innerHTML).toBe("")

    act(() => {
      root.render(
        createElement(PublicEvidenceList, { evidence: sampleEvidence, report: null, loginHref: "/auth/login?next=/s" })
      )
    })
    const details = container.querySelector("details")!
    expect(details.className).toContain("print:hidden")
    expect(details.querySelector("form")).toBeNull()
    expect(details.querySelector<HTMLAnchorElement>('a[href="/auth/login?next=/s"]')?.textContent).toContain(
      "Đăng nhập để báo cáo"
    )
  })

  it("emits non-blocking browser-local Decree 13 PII warnings on report reason without aria-invalid, raw PII echo, or blocking submit, and resets cleanly on success", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const reportAction = vi.fn<(evidenceId: string, state: ActionResult, form: FormData) => Promise<ActionResult>>(
      async () => ({
        ok: true,
        message: "Đã ghi nhận báo cáo ảnh chứng từ.",
      })
    )

    act(() => {
      root.render(
        createElement(PublicEvidenceList, {
          evidence: sampleEvidence,
          report: reportAction,
          loginHref: "/auth/login",
        })
      )
    })

    const details = container.querySelector<HTMLDetailsElement>("details")!
    expect(details.className).toContain("print:hidden")

    const form = details.querySelector<HTMLFormElement>("form")!
    const textarea = form.querySelector<HTMLTextAreaElement>(`textarea#report-${EVIDENCE_ID}[name="reason"]`)!
    const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    const liveRegion = form.querySelector<HTMLElement>('[role="status"][aria-live="polite"]')!

    expect(textarea).not.toBeNull()
    expect(liveRegion).not.toBeNull()
    expect(liveRegion.className).toContain("print:hidden")
    expect(form.querySelector(`#report-${EVIDENCE_ID}-pii-warning`)).toBeNull()
    expect(textarea.hasAttribute("aria-invalid")).toBe(false)

    // Clean report text including VND amounts, dates, and GV codes emits zero warnings
    act(() => {
      setTextareaValue(textarea, "Ảnh hóa đơn 150.000.000 ₫ ngày 20/12/2026 mã GVA7K3M9P bị mờ góc trên.")
    })
    expect(form.querySelector(`#report-${EVIDENCE_ID}-pii-warning`)).toBeNull()
    expect(textarea.hasAttribute("aria-describedby")).toBe(false)

    const cases: Array<{ sample: string; rawToken: string; expectedLabel: string }> = [
      {
        sample: "Ảnh lộ SĐT 0912345678 của người dân ở góc dưới.",
        rawToken: "0912345678",
        expectedLabel: "Số điện thoại",
      },
      {
        sample: "Ảnh còn hiện rõ CCCD 001203045678 chưa che.",
        rawToken: "001203045678",
        expectedLabel: "Số CCCD / CMND",
      },
      {
        sample: "Ảnh lộ STK 19034567890123 trên phiếu chuyển khoản.",
        rawToken: "19034567890123",
        expectedLabel: "Số tài khoản ngân hàng",
      },
      {
        sample: "Ảnh hiển thị email benhnhan@example.vn trên giấy ra viện.",
        rawToken: "benhnhan@example.vn",
        expectedLabel: "Địa chỉ email",
      },
    ]

    for (const testCase of cases) {
      act(() => {
        setTextareaValue(textarea, testCase.sample)
      })

      const warning = form.querySelector<HTMLElement>(`#report-${EVIDENCE_ID}-pii-warning`)!
      expect(warning).not.toBeNull()
      expect(warning.getAttribute("data-public-pii-warning")).toBe("true")
      expect(warning.textContent).toContain(testCase.expectedLabel)
      expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(warning.textContent).toContain("không hiển thị công khai")
      expect(warning.textContent).not.toContain("muốn công khai")
      expect(warning.textContent).not.toContain(testCase.rawToken)
      expect(textarea.hasAttribute("aria-invalid")).toBe(false)
      expect(textarea.getAttribute("aria-describedby")).toBe(`report-${EVIDENCE_ID}-pii-warning`)
      expect(submitBtn.disabled).toBe(false)
    }

    // Submitting while warning is active stays non-blocking and resets cleanly on success
    await act(async () => {
      form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }))
    })
    await act(async () => {
      await new Promise((resolveFn) => setTimeout(resolveFn, 10))
    })

    expect(reportAction).toHaveBeenCalledTimes(1)
    expect(reportAction.mock.calls[0]?.[0]).toBe(EVIDENCE_ID)
    expect(reportAction.mock.calls[0]?.[2].get("reason")).toBe(
      "Ảnh hiển thị email benhnhan@example.vn trên giấy ra viện."
    )
    expect(textarea.value).toBe("")
    expect(form.querySelector(`#report-${EVIDENCE_ID}-pii-warning`)).toBeNull()
    expect(textarea.hasAttribute("aria-describedby")).toBe(false)
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})
