// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  DisbursementEvidenceAiMasker,
  type DisbursementMilestoneOption,
} from "@/components/disbursements/DisbursementEvidenceAiMasker"
import { DISBURSEMENT_AI_DISCLAIMER_VI, type DisbursementAiCheckResponse } from "@/lib/disbursement-receipt"
import type { renderRedactedImageBlob } from "@/lib/pii-redaction-canvas"
import { DISBURSEMENT_CATEGORIES, EVIDENCE_KINDS } from "@/lib/statement"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const TX_ID = "33333333-3333-4333-8333-333333333333"
const MILESTONE_1 = "66666666-6666-4666-8666-666666666666"
const MILESTONE_2 = "77777777-7777-4777-8777-777777777777"

const MILESTONES: DisbursementMilestoneOption[] = [
  { id: MILESTONE_1, title: "Đợt 1: Sách giáo khoa" },
  { id: MILESTONE_2, title: "Đợt 2: Đồng phục" },
]

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
let createdUrls: string[]
let revokedUrls: string[]
let originalCreateObjectURL: typeof URL.createObjectURL | undefined
let originalRevokeObjectURL: typeof URL.revokeObjectURL | undefined
let originalImage: typeof Image | undefined

function makeImageFile(name = "hoa-don-1.jpg", sizeBytes = 4096, type = "image/jpeg"): File {
  const bytes = new Uint8Array(sizeBytes)
  bytes[0] = 0xff
  bytes[1] = 0xd8
  return new File([bytes], name, { type })
}

function makeAiSuccessResponse(overrides: Partial<DisbursementAiCheckResponse> = {}): DisbursementAiCheckResponse {
  return {
    ok: true,
    reconciliation: {
      status: "exact_match",
      txAmountVnd: "500000",
      receiptAmountVnd: "500000",
      diffVnd: "0",
      absDiffVnd: "0",
      summaryVi: "Số tiền trên hóa đơn khớp chính xác với sao kê ngân hàng (500.000 ₫).",
    },
    dateReconciliation: {
      status: "same_day",
      txDateVn: "2026-11-10",
      receiptDateVn: "2026-11-10",
      diffDays: 0,
      summaryVi: "Ngày trên hóa đơn trùng ngày ghi nhận giao dịch ngân hàng (10/11/2026).",
    },
    piiRisks: [
      {
        id: "pii-1",
        kind: "cccd_cmnd",
        severity: "high",
        labelVi: "Số CCCD / CMND hoặc giấy tờ tùy thân",
        adviceVi: "Cần che kín số CCCD trước khi đăng tải công khai theo Nghị định 13/2023.",
        approxBox: { x: 0.12, y: 0.25, width: 0.28, height: 0.08 },
      },
    ],
    suggestedCategory: "goods",
    suggestedEvidenceKind: "invoice",
    suggestedMilestoneId: MILESTONE_1,
    suggestedPurposeVi: "Mua 200 bộ sách giáo khoa lớp 3 cho trường tiểu học A",
    suggestedRecipientVi: "Nhà sách Giáo Dục",
    summaryVi: "Hóa đơn VAT rõ số tiền 500.000 ₫ và ngày lập 10/11/2026.",
    confidence: "high",
    disclaimerVi: DISBURSEMENT_AI_DISCLAIMER_VI,
    checkedAt: "2026-12-13T12:00:00.000Z",
    ...overrides,
  }
}

async function flushUi() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function selectFilesOnInput(input: HTMLInputElement, files: File[]) {
  const dt = new DataTransfer()
  for (const file of files) {
    dt.items.add(file)
  }
  input.files = dt.files
  act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

function setControlValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  act(() => {
    el.value = value
    el.dispatchEvent(new Event("input", { bubbles: true }))
    el.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

function findButton(rootEl: ParentNode, text: string): HTMLButtonElement | null {
  return Array.from(rootEl.querySelectorAll("button")).find((btn) => (btn.textContent ?? "").includes(text)) ?? null
}

function mockCanvasAndDrag(canvas: HTMLCanvasElement) {
  Object.defineProperty(canvas, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: 0,
      top: 0,
      right: 400,
      bottom: 200,
      width: 400,
      height: 200,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  })
  if (typeof canvas.setPointerCapture !== "function") {
    Object.defineProperty(canvas, "setPointerCapture", { configurable: true, value: vi.fn() })
  }
  if (typeof canvas.releasePointerCapture !== "function") {
    Object.defineProperty(canvas, "releasePointerCapture", { configurable: true, value: vi.fn() })
  }

  act(() => {
    canvas.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        clientX: 40,
        clientY: 40,
      })
    )
    canvas.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        clientX: 200,
        clientY: 120,
      })
    )
    canvas.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        button: 0,
        clientX: 200,
        clientY: 120,
      })
    )
  })
}

function ExplainFormFixture({
  idPrefix = `tx-${TX_ID}`,
  mode = "explain",
  refund = false,
  txAsset = "VND",
  fetchImpl,
  renderBlobImpl,
  dataTransferFactory,
}: {
  idPrefix?: string
  mode?: "explain" | "evidence_only"
  refund?: boolean
  txAsset?: string
  fetchImpl?: typeof fetch
  renderBlobImpl?: typeof renderRedactedImageBlob
  dataTransferFactory?: (() => DataTransfer) | null
}) {
  return createElement(
    "form",
    { id: "disbursement-form" },
    mode === "explain" &&
      createElement(
        "div",
        null,
        createElement("textarea", { id: `${idPrefix}-purpose`, name: "purpose", defaultValue: "" }),
        createElement(
          "select",
          { id: `${idPrefix}-category`, name: "category", defaultValue: "" },
          createElement("option", { value: "" }, "Chọn loại"),
          ...Object.entries(DISBURSEMENT_CATEGORIES).map(([value, label]) =>
            createElement("option", { key: value, value }, label)
          )
        ),
        createElement("input", { id: `${idPrefix}-recipient`, name: "recipient", defaultValue: "" }),
        createElement(
          "select",
          { id: `${idPrefix}-refund`, name: "refund_contribution_id", defaultValue: "" },
          createElement("option", { value: "" }, "Không phải hoàn tiền"),
          createElement("option", { value: "contrib-1" }, "GVREF001 · 500.000 ₫")
        ),
        createElement(
          "select",
          { id: `${idPrefix}-milestone`, name: "milestone_id", defaultValue: "" },
          createElement("option", { value: "" }, "Không gắn mốc"),
          ...MILESTONES.map((m) => createElement("option", { key: m.id, value: m.id }, m.title))
        )
      ),
    createElement("input", {
      id: `${idPrefix}-evidence`,
      name: "evidence",
      type: "file",
      accept: "image/jpeg,image/png,image/webp",
      multiple: true,
    }),
    createElement(
      "select",
      { id: `${idPrefix}-kind`, name: "evidence_kind", defaultValue: "receipt" },
      ...Object.entries(EVIDENCE_KINDS).map(([value, label]) => createElement("option", { key: value, value }, label))
    ),
    createElement(DisbursementEvidenceAiMasker, {
      idPrefix,
      campaignId: CAMPAIGN_ID,
      transactionId: TX_ID,
      txAsset,
      milestones: mode === "explain" ? MILESTONES : undefined,
      mode,
      refund,
      fetchImpl,
      renderBlobImpl,
      dataTransferFactory,
    })
  )
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)

  createdUrls = []
  revokedUrls = []
  originalCreateObjectURL = URL.createObjectURL
  originalRevokeObjectURL = URL.revokeObjectURL
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:evidence-${createdUrls.length + 1}`
    createdUrls.push(url)
    return url
  })
  URL.revokeObjectURL = vi.fn((url: string) => {
    revokedUrls.push(url)
  })

  originalImage = globalThis.Image
  class FakeImage {
    naturalWidth = 800
    naturalHeight = 400
    width = 800
    height = 400
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    private _src = ""
    get src() {
      return this._src
    }
    set src(value: string) {
      this._src = value
      queueMicrotask(() => {
        this.onload?.()
      })
    }
  }
  globalThis.Image = FakeImage as unknown as typeof Image
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  restorePolyfills()
  if (originalCreateObjectURL) URL.createObjectURL = originalCreateObjectURL
  if (originalRevokeObjectURL) URL.revokeObjectURL = originalRevokeObjectURL
  if (originalImage) globalThis.Image = originalImage
  vi.restoreAllMocks()
})

describe("DisbursementEvidenceAiMasker (DOS/Give#640)", () => {
  it("never calls AI on file pick, shows thumbnails + 5 ảnh / 4 MB budget, and revokes every object URL on remove/reset/unmount", async () => {
    const fetchMock = vi.fn<typeof fetch>()

    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
    })
    await flushUi()

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [
      makeImageFile("bien-nhan-1.jpg", 1024 * 200),
      makeImageFile("bien-nhan-2.png", 1024 * 300, "image/png"),
    ])
    await flushUi()

    // Zero network requests on file selection!
    expect(fetchMock).not.toHaveBeenCalled()
    expect(container.querySelectorAll("[data-queue-item]")).toHaveLength(2)
    expect(container.textContent).toContain("2 / 5 ảnh")
    expect(container.textContent).toContain("4,00 MB")
    expect(createdUrls).toHaveLength(2)

    // Remove first image -> revokes its preview URL and updates queue to 1/5
    const removeButtons = Array.from(container.querySelectorAll("button")).filter((btn) =>
      (btn.textContent ?? "").includes("Bỏ ảnh")
    )
    expect(removeButtons).toHaveLength(2)
    act(() => {
      removeButtons[0].click()
    })
    await flushUi()

    expect(container.querySelectorAll("[data-queue-item]")).toHaveLength(1)
    expect(revokedUrls).toHaveLength(1)

    // Parent form reset (ActionForm resetOnSuccess) clears queue and revokes remaining URL
    const form = document.getElementById("disbursement-form") as HTMLFormElement
    act(() => {
      form.dispatchEvent(new Event("reset", { bubbles: true }))
    })
    await flushUi()

    expect(container.querySelectorAll("[data-queue-item]")).toHaveLength(0)
    expect(revokedUrls).toEqual(createdUrls)
  })

  it("redacts PII 100% locally offline, marks 'Đã che cục bộ', and replaces native input FileList for ActionForm FormData submission", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    const renderedBlob = new Blob([new Uint8Array([9, 8, 7, 6])], { type: "image/webp" })
    const renderBlobImpl = vi.fn<typeof renderRedactedImageBlob>(async () => ({
      blob: renderedBlob,
      mimeType: "image/webp",
      width: 800,
      height: 400,
      appliedBoxes: 1,
    }))

    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock, renderBlobImpl }))
    })
    await flushUi()

    const form = document.getElementById("disbursement-form") as HTMLFormElement
    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("cccd-benh-nhan.jpg", 4096)])
    await flushUi()

    // Open local PII redaction modal
    const maskBtn = findButton(container, "Che thông tin cá nhân (NĐ 13)")!
    expect(maskBtn).not.toBeNull()
    act(() => {
      maskBtn.click()
    })
    await flushUi()

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).not.toBeNull()
    const canvas = dialog.querySelector<HTMLCanvasElement>("[data-pii-canvas]")!
    mockCanvasAndDrag(canvas)
    await flushUi()

    const saveBtn = findButton(dialog, "Lưu bản đã che vào chứng từ")!
    await act(async () => {
      saveBtn.click()
      await Promise.resolve()
    })
    await flushUi()

    // Zero network requests; badge updated; native input FileList updated with redacted file
    expect(fetchMock).not.toHaveBeenCalled()
    expect(container.textContent).toContain("Đã che cục bộ")
    expect(fileInput.files).toHaveLength(1)
    expect(fileInput.files?.[0].name).toMatch(/-da-che\.webp$/)

    // Verify FormData(form) submits the redacted File verbatim
    const submitted = new FormData(form).getAll("evidence")
    expect(submitted).toHaveLength(1)
    expect((submitted[0] as File).name).toMatch(/-da-che\.webp$/)
  })

  it("provides a 1-tap download fallback and revokes fallback URL when DataTransfer is unavailable", async () => {
    const renderedBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/webp" })
    const renderBlobImpl = vi.fn<typeof renderRedactedImageBlob>(async () => ({
      blob: renderedBlob,
      mimeType: "image/webp",
      width: 800,
      height: 400,
      appliedBoxes: 1,
    }))

    act(() => {
      root.render(
        createElement(ExplainFormFixture, {
          renderBlobImpl,
          dataTransferFactory: null,
        })
      )
    })
    await flushUi()

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("anh-goc.jpg", 4096)])
    await flushUi()

    act(() => {
      findButton(container, "Che thông tin cá nhân (NĐ 13)")!.click()
    })
    await flushUi()

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    mockCanvasAndDrag(dialog.querySelector<HTMLCanvasElement>("[data-pii-canvas]")!)
    await flushUi()

    await act(async () => {
      findButton(dialog, "Lưu bản đã che vào chứng từ")!.click()
      await Promise.resolve()
    })
    await flushUi()

    const downloadLink = container.querySelector<HTMLAnchorElement>("a[download]")
    expect(downloadLink).not.toBeNull()
    expect(downloadLink?.textContent).toContain("Tải ảnh đã che xuống thiết bị")
    expect(downloadLink?.getAttribute("download")).toMatch(/-da-che\.webp$/)
    // Truthful fallback badge: never shows green "Đã che cục bộ" when original unredacted file is still in native input
    expect(container.querySelector("[data-redacted-sync-warning]")?.textContent).toContain("Chưa thay tệp tải lên")
    expect(container.querySelector("[data-redacted-badge]")).toBeNull()

    // Unmount revokes all created URLs including fallback download URL
    act(() => {
      root.unmount()
    })
    expect(new Set(revokedUrls)).toEqual(new Set(createdUrls))
  })

  it("runs opt-in 1-click AI check with exact FormData fields, renders BigInt + Vietnam date + PII badges, and opens PII modal with non-auto-applied hints", async () => {
    const captured: { url: string; formData: FormData | null } = { url: "", formData: null }
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      captured.url = String(input)
      captured.formData = init?.body instanceof FormData ? init.body : null
      return new Response(JSON.stringify(makeAiSuccessResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })

    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
    })
    await flushUi()

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("hoa-don-sgk.jpg", 4096)])
    await flushUi()

    const aiBtn = findButton(container, "Đọc hóa đơn & đối chiếu AI")!
    expect(aiBtn).not.toBeNull()
    expect(aiBtn.className).not.toContain("btn-primary")

    await act(async () => {
      aiBtn.click()
      await Promise.resolve()
    })
    await flushUi()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(captured.url).toBe("/api/campaigns/disbursement-ai-check")
    expect(captured.formData?.get("campaignId")).toBe(CAMPAIGN_ID)
    expect(captured.formData?.get("transactionId")).toBe(TX_ID)
    expect(captured.formData?.get("image")).toBeInstanceOf(File)

    const panel = container.querySelector("[data-ai-result-panel]")!
    expect(panel).not.toBeNull()
    expect(panel.textContent).toContain("Khớp chính xác")
    expect(panel.textContent).toContain("500.000 ₫")
    expect(panel.textContent).toContain("Cùng ngày")
    expect(panel.textContent).toContain("10/11/2026")
    expect(panel.textContent).toContain("Số CCCD")

    // Clicking "Mở công cụ che ngay" opens modal with AI hint button (NOT auto-applied)
    const openMaskFromPiiBtn = findButton(panel, "Mở công cụ che ngay")!
    expect(openMaskFromPiiBtn).not.toBeNull()
    act(() => {
      openMaskFromPiiBtn.click()
    })
    await flushUi()

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).not.toBeNull()
    expect(dialog.querySelectorAll("[data-remove-box]")).toHaveLength(0)
    expect(findButton(dialog, "Áp dụng khung gợi ý che PII")).not.toBeNull()
  })

  it("supports explicit Apply/Undo on explain fields and protects manual organizer edits from ever being wiped", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(makeAiSuccessResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })

    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
    })
    await flushUi()

    const purposeEl = document.getElementById(`tx-${TX_ID}-purpose`) as HTMLTextAreaElement
    const categoryEl = document.getElementById(`tx-${TX_ID}-category`) as HTMLSelectElement
    const recipientEl = document.getElementById(`tx-${TX_ID}-recipient`) as HTMLInputElement
    const milestoneEl = document.getElementById(`tx-${TX_ID}-milestone`) as HTMLSelectElement
    const kindEl = document.getElementById(`tx-${TX_ID}-kind`) as HTMLSelectElement

    setControlValue(purposeEl, "Bản nháp ban đầu của người tổ chức")

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("hoa-don.jpg", 4096)])
    await flushUi()

    await act(async () => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
      await Promise.resolve()
    })
    await flushUi()

    // Nothing auto-applied before clicking!
    expect(purposeEl.value).toBe("Bản nháp ban đầu của người tổ chức")
    expect(categoryEl.value).toBe("")

    // Apply purpose -> updates DOM and enables Undo
    const purposeRow = container.querySelector('[data-suggestion-row="purpose"]')!
    act(() => {
      findButton(purposeRow, "Áp dụng")!.click()
    })
    await flushUi()
    expect(purposeEl.value).toBe("Mua 200 bộ sách giáo khoa lớp 3 cho trường tiểu học A")
    expect(purposeRow.textContent).toContain("Đã áp dụng")

    // Undo restores exact previous manual draft
    act(() => {
      findButton(purposeRow, "Hoàn tác")!.click()
    })
    await flushUi()
    expect(purposeEl.value).toBe("Bản nháp ban đầu của người tổ chức")

    // Apply again, then organizer manually edits -> "Đã áp dụng" & "Hoàn tác" clear immediately!
    act(() => {
      findButton(purposeRow, "Áp dụng")!.click()
    })
    await flushUi()
    expect(findButton(purposeRow, "Hoàn tác")).not.toBeNull()

    setControlValue(purposeEl, "Người tổ chức tự sửa lại mục đích")
    await flushUi()
    expect(purposeRow.textContent).not.toContain("Đã áp dụng")
    expect(findButton(purposeRow, "Hoàn tác")).toBeNull()

    // Re-applying now snapshots the organizer's manual edit so Undo restores it (never loses manual edit!)
    act(() => {
      findButton(purposeRow, "Áp dụng")!.click()
    })
    await flushUi()
    expect(purposeEl.value).toBe("Mua 200 bộ sách giáo khoa lớp 3 cho trường tiểu học A")
    act(() => {
      findButton(purposeRow, "Hoàn tác")!.click()
    })
    await flushUi()
    expect(purposeEl.value).toBe("Người tổ chức tự sửa lại mục đích")

    // Apply category, recipient, milestone, and evidence kind
    act(() => {
      findButton(container.querySelector('[data-suggestion-row="category"]')!, "Áp dụng")!.click()
      findButton(container.querySelector('[data-suggestion-row="recipient"]')!, "Áp dụng")!.click()
      findButton(container.querySelector('[data-suggestion-row="milestone"]')!, "Áp dụng")!.click()
      findButton(container.querySelector('[data-suggestion-row="kind"]')!, "Áp dụng")!.click()
    })
    await flushUi()

    expect(categoryEl.value).toBe("goods")
    expect(recipientEl.value).toBe("Nhà sách Giáo Dục")
    expect(milestoneEl.value).toBe(MILESTONE_1)
    expect(kindEl.value).toBe("invoice")
  })

  it("enforces strict explainSchema refund invariant: blocks category and milestone apply when refund is selected", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(makeAiSuccessResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })

    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
    })
    await flushUi()

    const categoryEl = document.getElementById(`tx-${TX_ID}-category`) as HTMLSelectElement
    const milestoneEl = document.getElementById(`tx-${TX_ID}-milestone`) as HTMLSelectElement
    setControlValue(categoryEl, "refund")

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("hoan-tien.jpg", 4096)])
    await flushUi()

    await act(async () => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
      await Promise.resolve()
    })
    await flushUi()

    const categoryRow = container.querySelector('[data-suggestion-row="category"]')!
    const milestoneRow = container.querySelector('[data-suggestion-row="milestone"]')!

    const categoryApplyBtn = findButton(categoryRow, "Áp dụng")!
    const milestoneApplyBtn = findButton(milestoneRow, "Áp dụng")!

    expect(categoryApplyBtn.disabled).toBe(true)
    expect(milestoneApplyBtn.disabled).toBe(true)

    act(() => {
      categoryApplyBtn.click()
      milestoneApplyBtn.click()
    })
    await flushUi()

    expect(categoryEl.value).toBe("refund")
    expect(milestoneEl.value).toBe("")
  })

  it("in mode='evidence_only', shows BigInt + date + PII + kind apply only, and never renders explain-only fields", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(makeAiSuccessResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })

    act(() => {
      root.render(
        createElement(ExplainFormFixture, {
          idPrefix: `add-${TX_ID}`,
          mode: "evidence_only",
          fetchImpl: fetchMock,
        })
      )
    })
    await flushUi()

    const fileInput = document.getElementById(`add-${TX_ID}-evidence`) as HTMLInputElement
    const kindEl = document.getElementById(`add-${TX_ID}-kind`) as HTMLSelectElement
    selectFilesOnInput(fileInput, [makeImageFile("bo-sung.jpg", 4096)])
    await flushUi()

    await act(async () => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
      await Promise.resolve()
    })
    await flushUi()

    const panel = container.querySelector("[data-ai-result-panel]")!
    expect(panel).not.toBeNull()
    expect(panel.textContent).toContain("Khớp chính xác")
    expect(panel.textContent).toContain("Cùng ngày")
    expect(panel.querySelector('[data-suggestion-row="purpose"]')).toBeNull()
    expect(panel.querySelector('[data-suggestion-row="category"]')).toBeNull()
    expect(panel.querySelector('[data-suggestion-row="recipient"]')).toBeNull()
    expect(panel.querySelector('[data-suggestion-row="milestone"]')).toBeNull()

    const kindRow = panel.querySelector('[data-suggestion-row="kind"]')!
    expect(kindRow).not.toBeNull()
    act(() => {
      findButton(kindRow, "Áp dụng loại chứng từ")!.click()
    })
    await flushUi()
    expect(kindEl.value).toBe("invoice")
  })

  it("supports AbortController cancellation, ignores stale responses, and aborts on unmount", async () => {
    const state: { signal: AbortSignal | null; resolveFirst: ((res: Response) => void) | null } = {
      signal: null,
      resolveFirst: null,
    }

    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      state.signal = init?.signal ?? null
      return new Promise<Response>((resolve) => {
        state.resolveFirst = resolve
      })
    })

    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
    })
    await flushUi()

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("hoa-don-cham.jpg", 4096)])
    await flushUi()

    act(() => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
    })
    await flushUi()

    const cancelBtn = findButton(container, "Hủy kiểm tra")!
    expect(cancelBtn).not.toBeNull()

    act(() => {
      cancelBtn.click()
    })
    await flushUi()

    expect(state.signal?.aborted).toBe(true)

    // Stale late resolution after cancel MUST be ignored
    await act(async () => {
      state.resolveFirst?.(
        new Response(JSON.stringify(makeAiSuccessResponse()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      await Promise.resolve()
    })
    await flushUi()
    expect(container.querySelector("[data-ai-result-panel]")).toBeNull()

    // Start another check and unmount -> signal must abort
    act(() => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
    })
    await flushUi()
    const secondSignal = state.signal
    expect(secondSignal?.aborted).toBe(false)

    act(() => {
      root.unmount()
    })
    expect(secondSignal?.aborted).toBe(true)
  })

  it("handles 429 Retry-After, 401/403/413/415/502/503, malformed JSON, and network errors calmly while keeping local PII redaction usable", async () => {
    const scenarios: Array<{
      name: string
      handler: () => Promise<Response>
      expectedText: string
      unexpectedText?: string
    }> = [
      {
        name: "429 Retry-After",
        handler: async () =>
          new Response(JSON.stringify({ error: "rate_limited" }), {
            status: 429,
            headers: { "Content-Type": "application/json", "Retry-After": "45" },
          }),
        expectedText: "45 giây",
      },
      {
        name: "429 global daily cap",
        handler: async () =>
          new Response(
            JSON.stringify({
              ok: false,
              code: "RATE_LIMITED",
              error: "Hệ thống đã đạt hạn mức đọc hóa đơn AI trong ngày. Vui lòng thử lại vào ngày mai.",
            }),
            {
              status: 429,
              headers: { "Content-Type": "application/json", "Retry-After": "43200" },
            }
          ),
        expectedText: "hạn mức",
        unexpectedText: "43200 giây",
      },
      {
        name: "401 unauthorized",
        handler: async () => new Response(JSON.stringify({}), { status: 401 }),
        expectedText: "Phiên đăng nhập đã hết hạn",
      },
      {
        name: "403 forbidden",
        handler: async () => new Response(JSON.stringify({}), { status: 403 }),
        expectedText: "không có quyền kiểm tra",
      },
      {
        name: "413 payload too large",
        handler: async () => new Response(JSON.stringify({}), { status: 413 }),
        expectedText: "4 MB",
      },
      {
        name: "415 unsupported media type",
        handler: async () => new Response(JSON.stringify({}), { status: 415 }),
        expectedText: "JPEG, PNG hoặc WebP",
      },
      {
        name: "503 unavailable",
        handler: async () => new Response(JSON.stringify({}), { status: 503 }),
        expectedText: "tạm thời gián đoạn",
      },
      {
        name: "malformed JSON",
        handler: async () => new Response("<html>not json</html>", { status: 200 }),
        expectedText: "không đúng định dạng",
      },
      {
        name: "network error",
        handler: async () => {
          throw new TypeError("Failed to fetch")
        },
        expectedText: "Không thể kết nối",
      },
    ]

    for (const scenario of scenarios) {
      const fetchMock = vi.fn<typeof fetch>(scenario.handler)

      act(() => {
        root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
      })
      await flushUi()

      const purposeEl = document.getElementById(`tx-${TX_ID}-purpose`) as HTMLTextAreaElement
      setControlValue(purposeEl, "Nội dung người tổ chức đã nhập")

      const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
      selectFilesOnInput(fileInput, [makeImageFile("hoa-don-err.jpg", 4096)])
      await flushUi()

      await act(async () => {
        findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
        await Promise.resolve()
      })
      await flushUi()

      expect(container.textContent, scenario.name).toContain(scenario.expectedText)
      if (scenario.unexpectedText) {
        expect(container.textContent, scenario.name).not.toContain(scenario.unexpectedText)
      }
      // User form input is preserved
      expect(purposeEl.value, scenario.name).toBe("Nội dung người tổ chức đã nhập")
      // Local PII redaction remains enabled & clickable even after AI error
      const maskBtn = findButton(container, "Che thông tin cá nhân (NĐ 13)")!
      expect(maskBtn.disabled, scenario.name).toBe(false)

      // Clean reset between scenarios
      act(() => {
        root.render(null)
      })
      await flushUi()
    }
  })

  it("rejects malformed 200 payloads strictly via DisbursementAiCheckResponseSchema", async () => {
    const base = makeAiSuccessResponse()
    const malformedPayloads: Array<{ name: string; payload: unknown }> = [
      {
        name: "numeric txAmountVnd",
        payload: { ...base, reconciliation: { ...base.reconciliation, txAmountVnd: 500000 } },
      },
      {
        name: "numeric suggestedMilestoneId",
        payload: { ...base, suggestedMilestoneId: 123 },
      },
      {
        name: "object suggestedPurposeVi",
        payload: { ...base, suggestedPurposeVi: { text: "Mua sách" } },
      },
      {
        name: "refund suggestedCategory",
        payload: { ...base, suggestedCategory: "refund" },
      },
    ]

    for (const testCase of malformedPayloads) {
      const fetchMock = vi.fn<typeof fetch>(async () => {
        return new Response(JSON.stringify(testCase.payload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      })

      act(() => {
        root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
      })
      await flushUi()

      const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
      selectFilesOnInput(fileInput, [makeImageFile("malformed.jpg", 4096)])
      await flushUi()

      await act(async () => {
        findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
        await Promise.resolve()
      })
      await flushUi()

      expect(container.querySelector("[data-ai-result-panel]"), testCase.name).toBeNull()
      expect(container.querySelector("[data-ai-error]")?.textContent, testCase.name).toContain("không đúng định dạng")

      act(() => {
        root.render(null)
      })
      await flushUi()
    }
  })

  it("auto-clears AI-applied milestone on switching to refund, preserves manual milestone with reminder, and re-enables Apply when switching back to goods", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(makeAiSuccessResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })

    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
    })
    await flushUi()

    const categoryEl = document.getElementById(`tx-${TX_ID}-category`) as HTMLSelectElement
    const milestoneEl = document.getElementById(`tx-${TX_ID}-milestone`) as HTMLSelectElement
    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("hoa-don-moc.jpg", 4096)])
    await flushUi()

    await act(async () => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
      await Promise.resolve()
    })
    await flushUi()

    // (a) Apply milestone via AI -> switch category to "refund" auto-clears AI-applied milestone
    act(() => {
      findButton(container.querySelector('[data-suggestion-row="milestone"]')!, "Áp dụng")!.click()
    })
    await flushUi()
    expect(milestoneEl.value).toBe(MILESTONE_1)

    setControlValue(categoryEl, "refund")
    await flushUi()
    expect(milestoneEl.value).toBe("")
    expect(container.querySelector("[data-masker-status]")?.textContent).toContain(
      "Đã bỏ mốc mục tiêu đã áp dụng từ AI"
    )
    expect(findButton(container.querySelector('[data-suggestion-row="milestone"]')!, "Hoàn tác")).toBeNull()
    expect(findButton(container.querySelector('[data-suggestion-row="milestone"]')!, "Áp dụng")!.disabled).toBe(true)

    // (b) Switch "refund" -> "goods" re-enables category & milestone Apply
    setControlValue(categoryEl, "goods")
    await flushUi()
    expect(findButton(container.querySelector('[data-suggestion-row="category"]')!, "Áp dụng")!.disabled).toBe(false)
    expect(findButton(container.querySelector('[data-suggestion-row="milestone"]')!, "Áp dụng")!.disabled).toBe(false)

    // (c) Manually selected milestone is NOT silently wiped on switching to refund; reminder shown instead
    setControlValue(milestoneEl, MILESTONE_2)
    await flushUi()
    setControlValue(categoryEl, "refund")
    await flushUi()
    expect(milestoneEl.value).toBe(MILESTONE_2)
    expect(container.querySelector("[data-refund-guard-note]")?.textContent).toContain("Không gắn mốc")
  })

  it("transitions PII danger callout to calm redacted confirmation, suppresses stale AI hints on reopen, and aborts in-flight AI check on save", async () => {
    const renderedBlob = new Blob([new Uint8Array([7, 7, 7])], { type: "image/webp" })
    const renderBlobImpl = vi.fn<typeof renderRedactedImageBlob>(async () => ({
      blob: renderedBlob,
      mimeType: "image/webp",
      width: 800,
      height: 400,
      appliedBoxes: 1,
    }))

    let callCount = 0
    const inFlight: { signal: AbortSignal | null } = { signal: null }
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      callCount += 1
      if (callCount === 1) {
        return Promise.resolve(
          new Response(JSON.stringify(makeAiSuccessResponse()), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        )
      }
      inFlight.signal = init?.signal ?? null
      return new Promise<Response>(() => {})
    })

    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock, renderBlobImpl }))
    })
    await flushUi()

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("cccd-goc.jpg", 4096)])
    await flushUi()

    await act(async () => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
      await Promise.resolve()
    })
    await flushUi()

    // Start a second AI check (in-flight) and redact the same file -> saving must abort the in-flight check
    act(() => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
    })
    await flushUi()
    expect(inFlight.signal?.aborted).toBe(false)

    act(() => {
      findButton(container, "Mở công cụ che ngay")!.click()
    })
    await flushUi()

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    mockCanvasAndDrag(dialog.querySelector<HTMLCanvasElement>("[data-pii-canvas]")!)
    await flushUi()

    await act(async () => {
      findButton(dialog, "Lưu bản đã che vào chứng từ")!.click()
      await Promise.resolve()
    })
    await flushUi()

    // In-flight AI check was aborted
    expect(inFlight.signal?.aborted).toBe(true)

    // Stale danger callout replaced with calm confirmation banner, header annotated, suggestions preserved
    const panel = container.querySelector("[data-ai-result-panel]")!
    expect(panel.textContent).toContain("(từ bản trước khi che)")
    expect(panel.querySelector("[data-ai-pii-redacted-notice]")).not.toBeNull()
    expect(panel.textContent).toContain("500.000 ₫")
    expect(panel.querySelector('[data-suggestion-row="purpose"]')).not.toBeNull()

    // Reopening modal on the already-redacted file passes editingAiHints = undefined (no stale hint button!)
    act(() => {
      findButton(panel, "Mở công cụ che để chỉnh thêm")!.click()
    })
    await flushUi()
    const reopenedDialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    expect(reopenedDialog).not.toBeNull()
    expect(findButton(reopenedDialog, "Áp dụng khung gợi ý che PII")).toBeNull()
  })

  it("handles DataTransfer removal fallback truthfully: keeps multi-file queue intact on failure, clears single file via input.value=''", async () => {
    act(() => {
      root.render(createElement(ExplainFormFixture, { dataTransferFactory: null }))
    })
    await flushUi()

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement

    // 2 files: removing 1 cannot sync without DataTransfer -> keeps both items, does not revoke URL, warns organizer
    selectFilesOnInput(fileInput, [makeImageFile("a.jpg", 2048), makeImageFile("b.jpg", 2048)])
    await flushUi()
    expect(container.querySelectorAll("[data-queue-item]")).toHaveLength(2)
    const urlsBeforeRemove = createdUrls.length

    act(() => {
      findButton(container, "Bỏ ảnh")!.click()
    })
    await flushUi()
    expect(container.querySelectorAll("[data-queue-item]")).toHaveLength(2)
    expect(revokedUrls).toHaveLength(0)
    expect(createdUrls).toHaveLength(urlsBeforeRemove)
    expect(container.querySelector("[data-ai-error]")?.textContent).toContain("chọn lại các ảnh muốn giữ")

    // 1 file: removing the only file falls back to input.value = "" and succeeds cleanly
    selectFilesOnInput(fileInput, [makeImageFile("only.jpg", 2048)])
    await flushUi()
    expect(container.querySelectorAll("[data-queue-item]")).toHaveLength(1)

    act(() => {
      findButton(container, "Bỏ ảnh")!.click()
    })
    await flushUi()
    expect(container.querySelectorAll("[data-queue-item]")).toHaveLength(0)
  })

  it("renders non-VND empty copy for USD transactions, formats >MAX_SAFE_INTEGER BigInt VND strings, and hydrates pre-selected files on mount", async () => {
    const hugeVnd = "9007199254740993"
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify(
          makeAiSuccessResponse({
            reconciliation: {
              status: "exact_match",
              txAmountVnd: hugeVnd,
              receiptAmountVnd: hugeVnd,
              diffVnd: "0",
              absDiffVnd: "0",
              summaryVi: "Khớp chính xác số tiền lớn.",
            },
            suggestedPurposeVi: null,
            suggestedCategory: null,
            suggestedRecipientVi: null,
            suggestedMilestoneId: null,
            suggestedEvidenceKind: null,
          })
        ),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    })

    act(() => {
      root.render(createElement(ExplainFormFixture, { txAsset: "USD", fetchImpl: fetchMock }))
    })
    await flushUi()

    expect(container.querySelector("[data-masker-empty-hint]")?.textContent).toContain(
      "giao dịch USD không tự động đối chiếu số tiền VNĐ"
    )

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("big-vnd.jpg", 4096)])
    await flushUi()

    await act(async () => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
      await Promise.resolve()
    })
    await flushUi()

    // Exact BigInt formatting above Number.MAX_SAFE_INTEGER (no float precision loss to ...992!)
    expect(container.textContent).toContain("9.007.199.254.740.993 ₫")
    // Empty suggestions container is hidden when all suggestions are null and not in refund mode
    expect(container.querySelector("[data-ai-suggestions]")).toBeNull()

    // Verify pre-hydration files: unmount masker, pre-populate a native input, then mount masker
    act(() => {
      root.unmount()
    })
    const hostForm = document.createElement("form")
    const preInput = document.createElement("input")
    preInput.id = `tx-${TX_ID}-evidence`
    preInput.type = "file"
    const dt = new DataTransfer()
    dt.items.add(makeImageFile("pre-hydrated.jpg", 2048))
    preInput.files = dt.files
    const mountPoint = document.createElement("div")
    hostForm.append(preInput, mountPoint)
    container.append(hostForm)

    root = createRoot(mountPoint)
    act(() => {
      root.render(
        createElement(DisbursementEvidenceAiMasker, {
          idPrefix: `tx-${TX_ID}`,
          campaignId: CAMPAIGN_ID,
          transactionId: TX_ID,
          mode: "explain",
        })
      )
    })
    await flushUi()

    expect(mountPoint.querySelectorAll("[data-queue-item]")).toHaveLength(1)
    expect(mountPoint.textContent).toContain("pre-hydrated.jpg")
  })

  it("enforces DESIGN.md semantic tokens, zero nested .card, zero .btn-primary, explicit type='button', and client-only boundary", async () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const source = readFileSync(join(dir, "DisbursementEvidenceAiMasker.tsx"), "utf8")

    expect(source).not.toMatch(RAW_PALETTE_CLASS)
    expect(source).not.toMatch(/variant\s*=\s*["']primary["']/)
    expect(source).not.toContain("localStorage")
    expect(source).not.toContain("sessionStorage")
    expect(source).not.toContain("dbService")
    expect(source).not.toContain("server-only")
    expect(source).not.toContain("Gửi giải trình")

    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(makeAiSuccessResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })
    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
    })
    await flushUi()

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("hoa-don.jpg", 4096)])
    await flushUi()

    await act(async () => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
      await Promise.resolve()
    })
    await flushUi()

    const masker = container.querySelector("[data-disbursement-ai-masker]")!
    expect(masker.querySelector(".card")).toBeNull()
    expect(masker.querySelector(".btn-primary")).toBeNull()

    const allButtons = Array.from(masker.querySelectorAll("button"))
    expect(allButtons.length).toBeGreaterThan(0)
    for (const btn of allButtons) {
      expect(btn.getAttribute("type")).toBe("button")
    }
  })

  it("renders DOSafe document-forgery authenticity badge, tamper region count, and expandable technical details (DOS/Give#985)", async () => {
    const responseWithForgery = makeAiSuccessResponse({
      forgeryCheck: {
        serviceStatus: "ok",
        overallStatus: "warning",
        tone: "danger",
        badgeLabelVi: "Cảnh báo nghi vấn chỉnh sửa",
        headlineVi: "Cảnh báo: Hệ thống phát hiện dấu hiệu nghi vấn chỉnh sửa trên chứng từ",
        summaryVi: "Phát hiện vùng sửa chữ số trên tổng tiền.",
        checks: [
          {
            key: "authenticity",
            labelVi: "Xác thực tính nguyên vẹn chứng từ",
            status: "fail",
            detailVi: "Cảnh báo nghi vấn chỉnh sửa tại 2 vùng trên ảnh chứng từ.",
          },
        ],
        dosafe: {
          verdict: "REJECT",
          finalScore: 0.91,
          layerScores: { classical: 0.45, vlmSemantic: 0.93, ttd: 0.88 },
          extractedHints: {
            amountVnd: "15000000",
            dateVn: "2026-12-10",
            bankHint: "Vietcombank",
            accountLast4: "4321",
            referenceCodes: [],
          },
          fieldChecks: { font_consistency: false },
          reasons: ["[TTD] Vùng chữ số tổng tiền có độ tương phản bất thường"],
          reasoningVi: "Vùng số tiền có dấu hiệu bị chỉnh sửa thủ công.",
          tamperRegions: [
            { x: 100, y: 200, w: 80, h: 30, score: 0.91 },
            { x: 120, y: 240, w: 60, h: 25, score: 0.84 },
          ],
        },
        disclaimerVi:
          "Kết quả xác thực tính nguyên vẹn chứng từ tự động chỉ mang tính chất sàng lọc hỗ trợ tham khảo, KHÔNG thay thế sao kê gốc từ ngân hàng.",
      },
    })

    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(responseWithForgery), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })

    act(() => {
      root.render(createElement(ExplainFormFixture, { fetchImpl: fetchMock }))
    })
    await flushUi()

    const fileInput = document.getElementById(`tx-${TX_ID}-evidence`) as HTMLInputElement
    selectFilesOnInput(fileInput, [makeImageFile("nghi-van.jpg", 4096)])
    await flushUi()

    await act(async () => {
      findButton(container, "Đọc hóa đơn & đối chiếu AI")!.click()
      await Promise.resolve()
    })
    await flushUi()

    const forgeryBlock = container.querySelector("[data-ai-forgery-check]")!
    expect(forgeryBlock).not.toBeNull()
    expect(forgeryBlock.textContent).toContain("Cảnh báo nghi vấn chỉnh sửa")
    const forgeryBadge = forgeryBlock.querySelector("[data-forgery-status]")!
    expect(forgeryBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(forgeryBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(forgeryBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    const amountBadge = container.querySelector("[data-amount-status]")!
    expect(amountBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(amountBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    const dateBadge = container.querySelector("[data-date-status]")!
    expect(dateBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(dateBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(forgeryBlock.textContent).toContain("Vùng số tiền có dấu hiệu bị chỉnh sửa thủ công.")
    expect(forgeryBlock.querySelector("[data-forgery-tamper-count]")?.textContent).toContain("2 vùng")
    const details = forgeryBlock.querySelector("[data-forgery-details]")!
    expect(details).not.toBeNull()
    expect(details.textContent).toContain("91%")
    expect(details.textContent).toContain("93%")
    expect(details.textContent).toContain("Vùng chữ số tổng tiền có độ tương phản bất thường")
    // Zero vendor jargon (DOSafe, DOS Claw, NAPAS) in visible text or accessible labels (DOS/Give#1119)
    expect(forgeryBlock.textContent).toContain("Xác thực tính nguyên vẹn chứng từ")
    expect(details.querySelector("summary")?.textContent?.trim()).toBe("Xem chi tiết phân tích kỹ thuật")
    expect(container.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b/i)
    for (const el of forgeryBlock.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label")).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b/i)
    }
  })
})
