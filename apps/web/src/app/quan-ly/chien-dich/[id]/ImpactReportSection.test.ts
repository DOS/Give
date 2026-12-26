// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { IMPACT_HIGHLIGHTS_MAX } from "@/lib/transparency"

import {
  detectImpactReportPii,
  ImpactMarkdownErrorBoundary,
  ImpactReportSection,
  preloadImpactMarkdown,
  STARTER_HIGHLIGHT_CHIPS,
} from "./ImpactReportSection"
import { preloadOrganizerCoaches } from "./LazyOrganizerCoaches"

const CAMPAIGN = "33333333-3333-4333-8333-333333333333"
const noopAction = vi.fn(async () => null)

beforeAll(async () => {
  await Promise.all([preloadOrganizerCoaches(), preloadImpactMarkdown()])
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

describe("ImpactReportSection (DOS/Give#314)", () => {
  it("renders draft & publish controls for closed campaigns without a published report", () => {
    const html = renderToStaticMarkup(
      createElement(ImpactReportSection, {
        campaignStatus: "closed",
        action: noopAction,
        report: {
          campaign_id: CAMPAIGN,
          summary: "Bản nháp tổng kết",
          highlights: [{ label: "Học sinh", value: "120 em" }],
          published_at: null,
          created_at: "2026-11-20T08:00:00Z",
          updated_at: "2026-11-20T09:00:00Z",
        },
      })
    )
    expect(html).toContain("Bản nháp — chưa công khai")
    expect(html).toContain("Lưu bản nháp")
    expect(html).toContain("Công bố báo cáo")
    expect(html).toContain("120 em")
  })

  it("hides the revert-to-draft button once published", () => {
    const html = renderToStaticMarkup(
      createElement(ImpactReportSection, {
        campaignStatus: "succeeded",
        action: noopAction,
        report: {
          campaign_id: CAMPAIGN,
          summary: "Báo cáo chính thức",
          highlights: [],
          published_at: "2026-11-20T08:00:00Z",
          created_at: "2026-11-20T08:00:00Z",
          updated_at: "2026-11-20T08:00:00Z",
        },
      })
    )
    expect(html).toContain("Đã công bố")
    expect(html).toContain("Cập nhật báo cáo đã công bố")
    expect(html).not.toContain("Lưu bản nháp")
  })

  it("lazy-loads Markdown via next/dynamic (ssr: false) with a local chunk error boundary (DOS/Give#1177)", () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const src = readFileSync(resolve(__dirname, "ImpactReportSection.tsx"), "utf8")
    expect(src).toContain('from "next/dynamic"')
    expect(src).toContain("ssr: false")
    expect(src).not.toMatch(/^import\s+\{[^}]*Markdown[^}]*\}\s+from\s+["']@\/components\/Markdown["']/m)

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    function ThrowingChild(): null {
      throw new Error("ChunkLoadError")
    }
    try {
      act(() => {
        root.render(createElement(ImpactMarkdownErrorBoundary, null, createElement(ThrowingChild)))
      })
      const alert = container.querySelector('[role="alert"][data-impact-markdown-error]')
      expect(alert).not.toBeNull()
      expect(alert?.textContent).toContain("tải lại trang")
    } finally {
      consoleErrorSpy.mockRestore()
      act(() => {
        root.unmount()
      })
    }
  })

  it("shows read-only notice and renders existing report content when campaign status is non-editable", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    try {
      await act(async () => {
        root.render(
          createElement(ImpactReportSection, {
            campaignStatus: "suspended",
            action: noopAction,
            report: {
              campaign_id: CAMPAIGN,
              summary: "## Kết quả\n\nĐã bàn giao **3 phòng học**.\n\n<script>alert(1)</script>",
              highlights: [{ label: "Phòng học", value: "3 phòng" }],
              published_at: "2026-11-20T08:00:00Z",
              created_at: "2026-11-20T08:00:00Z",
              updated_at: "2026-11-20T08:00:00Z",
            },
          })
        )
      })
      const start = Date.now()
      while (container.querySelector("[data-markdown-loading]") && Date.now() - start < 5000) {
        await act(async () => {
          await new Promise((resolveFn) => setTimeout(resolveFn, 10))
        })
      }
      expect(container.textContent).toContain("chế độ chỉ đọc")
      expect(container.querySelector("textarea")).toBeNull()
      expect(container.textContent).toContain("Phòng học")
      expect(container.textContent).toContain("3 phòng")
      expect(container.textContent).toContain("3 phòng học")
      expect(container.querySelector("script")).toBeNull()
    } finally {
      act(() => {
        root.unmount()
      })
    }
  })

  it("toggles Markdown preview with a hidden input instead of a hidden required textarea, and caps highlights at 10", () => {
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(
        createElement(ImpactReportSection, {
          campaignStatus: "closed",
          action: noopAction,
          report: {
            campaign_id: CAMPAIGN,
            summary: "## Tổng kết\n\n**Hoàn thành**\n\n<script>alert(1)</script>",
            highlights: [{ label: "Học sinh", value: "120 em" }],
            published_at: null,
            created_at: "2026-11-20T08:00:00Z",
            updated_at: "2026-11-20T09:00:00Z",
          },
        })
      )
    })

    // Initially in edit mode: textarea visible, no hidden summary input.
    expect(container.querySelector("textarea#impact-summary")).not.toBeNull()
    expect(container.querySelector('input[type="hidden"][name="summary"]')).toBeNull()

    // Toggle to Markdown preview: textarea unmounted (not sr-only), hidden input preserves value.
    const previewBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Xem trước Markdown")
    )!
    act(() => {
      previewBtn.click()
    })
    expect(container.querySelector("textarea")).toBeNull()
    const hiddenSummary = container.querySelector('input[type="hidden"][name="summary"]') as HTMLInputElement | null
    expect(hiddenSummary?.value).toContain("**Hoàn thành**")
    expect(container.innerHTML).toContain("<strong>Hoàn thành</strong>")
    expect(container.querySelector("script")).toBeNull()

    // Add highlights up to IMPACT_HIGHLIGHTS_MAX (10) -> add button disappears.
    for (let i = 1; i < IMPACT_HIGHLIGHTS_MAX; i += 1) {
      const addBtn = [...container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Thêm chỉ số nổi bật")
      )
      expect(addBtn).toBeDefined()
      act(() => {
        addBtn!.click()
      })
    }
    expect(container.querySelectorAll('input[name="highlight_label"]')).toHaveLength(IMPACT_HIGHLIGHTS_MAX)
    expect(
      [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Thêm chỉ số nổi bật"))
    ).toBeUndefined()

    // Removing one row restores the add button.
    const removeBtn = container.querySelector('button[aria-label="Xóa chỉ số 1"]') as HTMLButtonElement
    act(() => {
      removeBtn.click()
    })
    expect(container.querySelectorAll('input[name="highlight_label"]')).toHaveLength(IMPACT_HIGHLIGHTS_MAX - 1)
    expect(
      [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Thêm chỉ số nổi bật"))
    ).toBeDefined()

    act(() => {
      root.unmount()
    })
  })

  it("asks window.confirm only for first-time publish and skips confirm for draft saves", async () => {
    const action = vi.fn(async () => ({ ok: true, message: "Đã lưu." }))
    const confirmSpy = vi.fn(() => false)
    const prevConfirm = window.confirm
    window.confirm = confirmSpy

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(ImpactReportSection, {
            campaignStatus: "closed",
            action,
            report: {
              campaign_id: CAMPAIGN,
              summary: "Nội dung báo cáo tổng kết",
              highlights: [],
              published_at: null,
              created_at: "2026-11-20T08:00:00Z",
              updated_at: "2026-11-20T09:00:00Z",
            },
          })
        )
      })

      const form = container.querySelector("form")!
      const draftBtn = container.querySelector('button[name="intent"][value="draft"]') as HTMLButtonElement
      const publishBtn = container.querySelector('button[name="intent"][value="publish"]') as HTMLButtonElement
      expect(draftBtn.dataset.confirm).toBeUndefined()
      expect(publishBtn.dataset.confirm).toContain("không thể chuyển lại thành bản nháp")

      // Clicking publish when user cancels confirm -> action is NOT called.
      await act(async () => {
        const ev = new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: publishBtn })
        form.dispatchEvent(ev)
      })
      expect(confirmSpy).toHaveBeenCalledTimes(1)
      expect(action).not.toHaveBeenCalled()

      // Clicking draft -> confirm is NOT called, action runs.
      await act(async () => {
        const ev = new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: draftBtn })
        form.dispatchEvent(ev)
      })
      expect(confirmSpy).toHaveBeenCalledTimes(1)
      expect(action).toHaveBeenCalledTimes(1)
    } finally {
      window.confirm = prevConfirm
      act(() => {
        root.unmount()
      })
    }
  })
})

describe("ImpactReportSection ClosingImpactAssistant integration (DOS/Give#664)", () => {
  it("hides ClosingImpactAssistant completely on read-only/locked statuses and mounts it on editable statuses", () => {
    const readOnlyHtml = renderToStaticMarkup(
      createElement(ImpactReportSection, {
        campaignId: CAMPAIGN,
        campaignTitle: "Xây phòng học",
        campaignSlug: "xay-phong-hoc",
        campaignType: "give",
        campaignStatus: "suspended",
        isOwner: true,
        ledgerSnapshot: {
          asset: "VND",
          paidVnd: "50000000",
          otherInVnd: "0",
          disbursedVnd: "45000000",
          unexplainedOutVnd: "0",
          unexplainedOutCount: 0,
          refundedVnd: "0",
        },
        action: noopAction,
        report: {
          campaign_id: CAMPAIGN,
          summary: "Báo cáo đã khóa",
          highlights: [],
          published_at: "2026-11-20T08:00:00Z",
          created_at: "2026-11-20T08:00:00Z",
          updated_at: "2026-11-20T08:00:00Z",
        },
      })
    )
    expect(readOnlyHtml).not.toContain("data-closing-impact-assistant")
    expect(readOnlyHtml).not.toContain("data-impact-reconciliation-strip")

    const editableOwnerHtml = renderToStaticMarkup(
      createElement(ImpactReportSection, {
        campaignId: CAMPAIGN,
        campaignTitle: "Xây phòng học",
        campaignSlug: "xay-phong-hoc",
        campaignType: "give",
        campaignStatus: "closed",
        isOwner: true,
        ledgerSnapshot: {
          asset: "VND",
          paidVnd: "50000000",
          otherInVnd: "0",
          disbursedVnd: "45000000",
          unexplainedOutVnd: "0",
          unexplainedOutCount: 0,
          refundedVnd: "0",
        },
        action: noopAction,
        report: null,
      })
    )
    expect(editableOwnerHtml).toContain("data-closing-impact-assistant")
    expect(editableOwnerHtml).toContain('data-impact-assistant-scope="owner"')
    expect(editableOwnerHtml).toContain("50.000.000\u00a0₫")

    const editableEditorHtml = renderToStaticMarkup(
      createElement(ImpactReportSection, {
        campaignId: CAMPAIGN,
        campaignTitle: "Xây phòng học",
        campaignSlug: "xay-phong-hoc",
        campaignType: "give",
        campaignStatus: "closed",
        isOwner: false,
        ledgerSnapshot: null,
        action: noopAction,
        report: null,
      })
    )
    expect(editableEditorHtml).toContain("data-closing-impact-assistant")
    expect(editableEditorHtml).toContain('data-impact-assistant-scope="content_only"')
    expect(editableEditorHtml).not.toContain("data-impact-reconciliation-strip")
  })

  it("keeps PII auto-masking, Markdown preview, IME composition guard, and lastSyncedRef server revalidation sync in lockstep", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    const renderWithReport = (report: {
      summary: string
      highlights: Array<{ label: string; value: string }>
      updated_at: string
    }) => {
      act(() => {
        root.render(
          createElement(ImpactReportSection, {
            campaignId: CAMPAIGN,
            campaignTitle: "Xây phòng học",
            campaignSlug: "xay-phong-hoc",
            campaignType: "give",
            campaignStatus: "closed",
            isOwner: true,
            ledgerSnapshot: {
              asset: "VND",
              paidVnd: "50000000",
              otherInVnd: "0",
              disbursedVnd: "45000000",
              unexplainedOutVnd: "0",
              unexplainedOutCount: 0,
              refundedVnd: "0",
            },
            action: noopAction,
            report: {
              campaign_id: CAMPAIGN,
              summary: report.summary,
              highlights: report.highlights,
              published_at: null,
              created_at: "2026-11-20T08:00:00Z",
              updated_at: report.updated_at,
            },
          })
        )
      })
    }

    try {
      renderWithReport({
        summary: "Báo cáo tổng kết sạch sẽ ban đầu.",
        highlights: [{ label: "Liên hệ", value: "0987654321" }],
        updated_at: "2026-11-20T09:00:00Z",
      })

      const textarea = container.querySelector<HTMLTextAreaElement>("textarea#impact-summary")!
      expect(textarea).not.toBeNull()

      // Switch highlight to clean, then verify IME composition guard on textarea#impact-summary
      const setNativeVal = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
        Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value)
        el.dispatchEvent(new Event("input", { bubbles: true }))
      }

      const highlightValInput = container.querySelector<HTMLInputElement>('input[name="highlight_value"]')!
      await act(async () => {
        setNativeVal(highlightValInput, "120 em")
      })
      expect(container.querySelector("[data-impact-pii-banner]")).toBeNull()

      // Start Vietnamese IME composition and type a phone number -> deferred until compositionend
      await act(async () => {
        textarea.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))
        setNativeVal(textarea, "Liên hệ 0912345678 để nhận 15.000.000 đ.")
      })
      expect(container.querySelector("[data-impact-pii-banner]")).toBeNull()

      await act(async () => {
        textarea.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }))
      })
      expect(container.querySelector("[data-impact-pii-banner]")).not.toBeNull()

      // Also put PII into highlight_value, switch to Markdown Preview, then click 1-click PII mask
      await act(async () => {
        setNativeVal(highlightValInput, "0987654321")
      })
      const previewBtn = [...container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Xem trước Markdown")
      )!
      await act(async () => {
        previewBtn.click()
      })
      expect(container.querySelector("textarea")).toBeNull()
      expect(container.querySelector<HTMLInputElement>('input[type="hidden"][name="summary"]')?.value).toContain(
        "0912345678"
      )

      // 1-click PII mask updates BOTH preview hidden input & rendered Markdown AND highlight input!
      await act(async () => {
        container.querySelector<HTMLButtonElement>("[data-impact-mask-pii]")!.click()
      })
      const hiddenSummary = container.querySelector<HTMLInputElement>('input[type="hidden"][name="summary"]')!
      expect(hiddenSummary.value).toContain("****5678")
      expect(hiddenSummary.value).toContain("15.000.000 đ")
      expect(hiddenSummary.value).not.toContain("0912345678")
      expect(highlightValInput.value).toContain("****4321")
      expect(highlightValInput.value).not.toContain("0987654321")

      // Server revalidation sync (updated_at changes) still updates controlled fields cleanly!
      renderWithReport({
        summary: "Bản đã lưu từ máy chủ sau revalidation.",
        highlights: [{ label: "Học sinh", value: "150 em" }],
        updated_at: "2026-11-20T10:00:00Z",
      })
      expect(container.querySelector<HTMLInputElement>('input[type="hidden"][name="summary"]')?.value).toBe(
        "Bản đã lưu từ máy chủ sau revalidation."
      )
      expect(container.querySelector<HTMLInputElement>('input[name="highlight_value"]')?.value).toBe("150 em")
    } finally {
      act(() => {
        root.unmount()
      })
    }
  })
})

describe("ImpactReportSection Give v89B — Decree 13 PII guard & starter highlight chips (DOS/Give#1237)", () => {
  const setNativeVal = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  }

  it("detects PII live in summary, highlight label, and highlight value, renders non-blocking role=alert Callout with InfoTip, and clears when removed", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(ImpactReportSection, {
            campaignStatus: "closed",
            campaignType: "give",
            action: noopAction,
            report: null,
          })
        )
      })

      // Clean initial state: no PII warning callout.
      expect(container.querySelector('[role="alert"][data-impact-report-pii-warning="true"]')).toBeNull()

      const summaryEl = container.querySelector<HTMLTextAreaElement>("textarea#impact-summary")!
      const labelEl = container.querySelector<HTMLInputElement>('input[name="highlight_label"]')!
      const valueEl = container.querySelector<HTMLInputElement>('input[name="highlight_value"]')!

      // Type phone + email in summary, CCCD in highlight label, bank account in highlight value.
      await act(async () => {
        setNativeVal(summaryEl, "Liên hệ anh Minh 0912345678 hoặc minh.nguyen@example.com để đối chiếu.")
        setNativeVal(labelEl, "CCCD 001203045678")
        setNativeVal(valueEl, "STK 19034567890123")
      })

      const alert = container.querySelector('[role="alert"][data-impact-report-pii-warning="true"]')
      expect(alert).not.toBeNull()

      const summaryField = alert?.querySelector('[data-impact-pii-field="summary"]')
      expect(summaryField?.textContent).toContain("Nội dung báo cáo tổng kết")
      expect(summaryField?.textContent).toContain("Số điện thoại")
      expect(summaryField?.textContent).toContain("Địa chỉ email")

      const labelField = alert?.querySelector('[data-impact-pii-field="highlight-label-1"]')
      expect(labelField?.textContent).toContain("Chỉ số nổi bật #1 (Tiêu đề)")
      expect(labelField?.textContent).toContain("Số CCCD / CMND")

      const valueField = alert?.querySelector('[data-impact-pii-field="highlight-value-1"]')
      expect(valueField?.textContent).toContain("Chỉ số nổi bật #1 (Giá trị)")
      expect(valueField?.textContent).toContain("Số tài khoản ngân hàng")

      // Includes <InfoTip> privacy explanation with accessible trigger label.
      const infoTipTrigger = alert?.querySelector('[data-slot="infotip-trigger"]')
      expect(infoTipTrigger?.getAttribute("aria-label")).toContain("thông tin cá nhân")
      const infoTipPopover = alert?.querySelector('[data-slot="infotip-popover"]')
      expect(infoTipPopover?.textContent).toContain("Nghị định 13/2023")
      expect(infoTipPopover?.textContent).toContain("công khai vĩnh viễn")

      // Non-blocking: draft & publish submit buttons remain enabled.
      const draftBtn = container.querySelector<HTMLButtonElement>('button[name="intent"][value="draft"]')!
      const publishBtn = container.querySelector<HTMLButtonElement>('button[name="intent"][value="publish"]')!
      expect(draftBtn.disabled).toBe(false)
      expect(publishBtn.disabled).toBe(false)

      // Removing PII clears the warning completely.
      await act(async () => {
        setNativeVal(summaryEl, "Đã bàn giao 50.000.000 ₫ cho điểm trường ngày 24/12/2026 (mã GVA7K3M9P).")
        setNativeVal(labelEl, "Tổng số tiền đã giải ngân")
        setNativeVal(valueEl, "150000000 đ")
      })
      expect(container.querySelector('[role="alert"][data-impact-report-pii-warning="true"]')).toBeNull()
    } finally {
      act(() => {
        root.unmount()
      })
    }
  })

  it("does not false-positive on clean VND amounts, dates, date ranges, or Give reference codes", () => {
    const matches = detectImpactReportPii(
      "Tổng giải ngân 150.000.000 ₫ (150000000 đ) giai đoạn 01/11/2026 - 30/11/2026 theo mã GVA7K3M9P.",
      [
        { label: "Tổng giải ngân đợt 1", value: "50.000.000 ₫" },
        { label: "Thời gian hoàn thành", value: "24/12/2026" },
        { label: "Phần quà trao tặng", value: "250 suất" },
      ]
    )
    expect(matches).toEqual([])
  })

  it("exempts bare 9–12 digit non-zero-prefixed VND amounts in give-disbursed rows while still flagging phones, CCCD, 13+ digit accounts, and bank prefixes (DOS/Give#1247)", () => {
    expect(
      detectImpactReportPii("", [
        { label: "Tổng số tiền đã giải ngân", value: "120000000" },
        { label: "  Tổng số tiền đã giải ngân  ", value: " 150000000000 " },
      ])
    ).toEqual([])

    // Leading-zero phone / CCCD still flagged in give-disbursed row.
    expect(detectImpactReportPii("", [{ label: "Tổng số tiền đã giải ngân", value: "0912345678" }])).toEqual([
      {
        fieldKey: "highlight-value-1",
        fieldLabel: "Chỉ số nổi bật #1 (Giá trị)",
        kinds: ["phone"],
      },
    ])
    expect(detectImpactReportPii("", [{ label: "Tổng số tiền đã giải ngân", value: "001203045678" }])).toEqual([
      {
        fieldKey: "highlight-value-1",
        fieldLabel: "Chỉ số nổi bật #1 (Giá trị)",
        kinds: ["cccd"],
      },
    ])

    // Round trailing-zero 84... VND amounts (e.g. 84.9B / 842B VND) are exempted as currency,
    // while real international 84... phone numbers, 13+ digit accounts, and explicit bank prefixes stay flagged.
    expect(
      detectImpactReportPii("", [
        { label: "Tổng số tiền đã giải ngân", value: "84900000000" },
        { label: "Tổng số tiền đã giải ngân", value: "842000000000" },
      ])
    ).toEqual([])
    expect(detectImpactReportPii("", [{ label: "Tổng số tiền đã giải ngân", value: "84912345678" }])).toEqual([
      {
        fieldKey: "highlight-value-1",
        fieldLabel: "Chỉ số nổi bật #1 (Giá trị)",
        kinds: ["phone"],
      },
    ])
    expect(detectImpactReportPii("", [{ label: "Tổng số tiền đã giải ngân", value: "19034567890123" }])).toEqual([
      {
        fieldKey: "highlight-value-1",
        fieldLabel: "Chỉ số nổi bật #1 (Giá trị)",
        kinds: ["bank_account"],
      },
    ])
    expect(detectImpactReportPii("", [{ label: "Tổng số tiền đã giải ngân", value: "STK 120000000" }])).toEqual([
      {
        fieldKey: "highlight-value-1",
        fieldLabel: "Chỉ số nổi bật #1 (Giá trị)",
        kinds: ["bank_account"],
      },
    ])
    expect(detectImpactReportPii("", [{ label: "Tổng số tiền đã giải ngân", value: "VCB 120000000" }])).toEqual([
      {
        fieldKey: "highlight-value-1",
        fieldLabel: "Chỉ số nổi bật #1 (Giá trị)",
        kinds: ["bank_account"],
      },
    ])

    // Other highlight labels still flag bare 9–12 digit numbers.
    expect(detectImpactReportPii("", [{ label: "Số tài khoản", value: "120000000" }])).toEqual([
      {
        fieldKey: "highlight-value-1",
        fieldLabel: "Chỉ số nổi bật #1 (Giá trị)",
        kinds: ["bank_account"],
      },
    ])
  })

  it("renders 4 plain-VN starter highlight chips per campaignType (give vs back) with min-h-11 and type=button", () => {
    expect(STARTER_HIGHLIGHT_CHIPS.give).toHaveLength(4)
    expect(STARTER_HIGHLIGHT_CHIPS.back).toHaveLength(4)

    for (const campaignType of ["give", "back"] as const) {
      const container = document.createElement("div")
      document.body.appendChild(container)
      const root = createRoot(container)
      try {
        act(() => {
          root.render(
            createElement(ImpactReportSection, {
              campaignStatus: "closed",
              campaignType,
              action: noopAction,
              report: null,
            })
          )
        })

        const chips = [...container.querySelectorAll<HTMLButtonElement>("[data-impact-starter-chip]")]
        expect(chips).toHaveLength(4)
        for (const [idx, chip] of chips.entries()) {
          expect(chip.type).toBe("button")
          expect(chip.className).toContain("min-h-11")
          expect(chip.dataset.impactStarterChip).toBe(STARTER_HIGHLIGHT_CHIPS[campaignType][idx].id)
          expect(chip.textContent).toContain(STARTER_HIGHLIGHT_CHIPS[campaignType][idx].label)
        }
      } finally {
        act(() => {
          root.unmount()
        })
      }
    }
  })

  it("populates the first empty row, never overwrites typed highlights, and enforces IMPACT_HIGHLIGHTS_MAX", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    try {
      act(() => {
        root.render(
          createElement(ImpactReportSection, {
            campaignStatus: "closed",
            campaignType: "give",
            action: noopAction,
            report: null,
          })
        )
      })

      const getChips = () => [...container.querySelectorAll<HTMLButtonElement>("[data-impact-starter-chip]")]
      const getLabels = () =>
        [...container.querySelectorAll<HTMLInputElement>('input[name="highlight_label"]')].map((el) => el.value)
      const getValues = () =>
        [...container.querySelectorAll<HTMLInputElement>('input[name="highlight_value"]')].map((el) => el.value)

      // Initial state has 1 empty row -> first chip fills row 1 in place (no extra row).
      await act(async () => {
        getChips()[0].click()
      })
      expect(getLabels()).toEqual([STARTER_HIGHLIGHT_CHIPS.give[0].label])
      expect(getValues()).toEqual([""])

      // Type a custom value in row 1, then click chip 2 -> appends row 2 without touching row 1.
      const firstValueInput = container.querySelector<HTMLInputElement>('input[name="highlight_value"]')!
      await act(async () => {
        setNativeVal(firstValueInput, "120 em")
      })
      await act(async () => {
        getChips()[1].click()
      })
      expect(getLabels()).toEqual([STARTER_HIGHLIGHT_CHIPS.give[0].label, STARTER_HIGHLIGHT_CHIPS.give[1].label])
      expect(getValues()).toEqual(["120 em", ""])

      // Add a row that has ONLY value typed (empty label) -> must NOT be overwritten by a chip.
      const addBtn = [...container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Thêm chỉ số nổi bật")
      )!
      await act(async () => {
        addBtn.click()
      })
      const valueInputs = container.querySelectorAll<HTMLInputElement>('input[name="highlight_value"]')
      await act(async () => {
        setNativeVal(valueInputs[2], "99 điểm")
      })
      await act(async () => {
        getChips()[2].click()
      })
      expect(getLabels()).toEqual([
        STARTER_HIGHLIGHT_CHIPS.give[0].label,
        STARTER_HIGHLIGHT_CHIPS.give[1].label,
        "",
        STARTER_HIGHLIGHT_CHIPS.give[2].label,
      ])
      expect(getValues()).toEqual(["120 em", "", "99 điểm", ""])

      // Already-added chip is disabled and does not duplicate rows.
      expect(getChips()[0].disabled).toBe(true)

      // Fill remaining rows up to IMPACT_HIGHLIGHTS_MAX (10) via "+ Thêm chỉ số nổi bật" -> unused chip 4 disables too.
      for (let i = 4; i < IMPACT_HIGHLIGHTS_MAX; i += 1) {
        const nextAddBtn = [...container.querySelectorAll("button")].find((b) =>
          b.textContent?.includes("Thêm chỉ số nổi bật")
        )!
        await act(async () => {
          nextAddBtn.click()
        })
        const allLabels = container.querySelectorAll<HTMLInputElement>('input[name="highlight_label"]')
        await act(async () => {
          setNativeVal(allLabels[allLabels.length - 1], `Chỉ số tùy chỉnh ${i + 1}`)
        })
      }
      expect(getLabels()).toHaveLength(IMPACT_HIGHLIGHTS_MAX)
      expect(getChips().every((chip) => chip.disabled)).toBe(true)

      // Snapshot before extra click attempt -> nothing overwritten, length stays IMPACT_HIGHLIGHTS_MAX.
      const snapshotLabels = getLabels()
      const snapshotValues = getValues()
      await act(async () => {
        getChips()[3].click()
      })
      expect(getLabels()).toEqual(snapshotLabels)
      expect(getValues()).toEqual(snapshotValues)
    } finally {
      act(() => {
        root.unmount()
      })
    }
  })

  it('upgrades "Xem trước Markdown" toggle button to min-h-11 and uses zero raw Tailwind palette classes', () => {
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      act(() => {
        root.render(
          createElement(ImpactReportSection, {
            campaignStatus: "closed",
            campaignType: "give",
            action: noopAction,
            report: null,
          })
        )
      })
      const previewBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
        b.textContent?.includes("Xem trước Markdown")
      )
      expect(previewBtn).toBeDefined()
      expect(previewBtn?.type).toBe("button")
      expect(previewBtn?.className).toContain("min-h-11")
    } finally {
      act(() => {
        root.unmount()
      })
    }

    const src = readFileSync(resolve(__dirname, "ImpactReportSection.tsx"), "utf8")
    expect(src).toContain('from "@/lib/pii-guard"')
    expect(src).not.toContain("DisbursementExplainAssist")
    expect(src).toContain("detectTextPiiKinds")
    // Zero raw Tailwind palette classes (DESIGN.md Section 4 — semantic tokens only).
    expect(src).not.toMatch(
      /\b(?:bg|text|border|ring|outline|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
    )
  })

  it("wraps published, draft, and empty impact report status badges inside a min-w-0 flex-wrap row (DOS/Give#1358)", () => {
    const cases: Array<{
      report: Parameters<typeof ImpactReportSection>[0]["report"]
      matchText: string
    }> = [
      { report: null, matchText: "Chưa có báo cáo" },
      {
        report: {
          campaign_id: "22222222-2222-4222-8222-222222222222",
          summary: "Bản nháp tổng kết",
          highlights: [],
          published_at: null,
          created_at: "2026-12-20T08:00:00.000Z",
          updated_at: "2026-12-20T09:00:00.000Z",
        },
        matchText: "Bản nháp — chưa công khai",
      },
      {
        report: {
          campaign_id: "22222222-2222-4222-8222-222222222222",
          summary: "Báo cáo đã công bố",
          highlights: [],
          published_at: "2026-12-21T09:00:00.000Z",
          created_at: "2026-12-20T08:00:00.000Z",
          updated_at: "2026-12-21T09:00:00.000Z",
        },
        matchText: "Đã công bố",
      },
    ]

    for (const c of cases) {
      const container = document.createElement("div")
      document.body.appendChild(container)
      const root = createRoot(container)
      try {
        act(() => {
          root.render(
            createElement(ImpactReportSection, {
              campaignStatus: "closed",
              campaignType: "give",
              action: noopAction,
              report: c.report,
            })
          )
        })
        const badge = Array.from(container.querySelectorAll("span.rounded.font-semibold")).find((el) =>
          el.textContent?.includes(c.matchText)
        )
        expect(badge).toBeDefined()
        const classes = badge!.className.split(/\s+/)
        expect(classes).toEqual(
          expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
        )
        expect(classes).not.toContain("whitespace-nowrap")
        expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
          expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
        )
      } finally {
        act(() => root.unmount())
        container.remove()
      }
    }
  })
})
