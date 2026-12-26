// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import type { SerializedSmartMatchSuggestion, SerializedSmartUnmatchedItem } from "@/lib/unmatched-assistant"
import { MAX_BATCH_MATCH_SIZE } from "@/lib/unmatched-candidates"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import type { BatchMatchState } from "./batch-actions"
import { SmartReconcileQueue } from "./SmartReconcileQueue"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

function makeUuid(prefix: string, index: number): string {
  return `${prefix}-1111-4111-8111-${String(index).padStart(12, "0")}`
}

function makeSuggestion(
  index: number,
  overrides: Partial<SerializedSmartMatchSuggestion> = {}
): SerializedSmartMatchSuggestion {
  const codeSuffix = String(index).padStart(7, "2")
  return {
    contributionId: makeUuid("cccccccc", index),
    referenceCode: `GV${codeSuffix}`,
    candidateKind: "donation",
    candidateStatus: "awaiting_transfer",
    candidateName: `Nguyễn Văn ${index}`,
    candidateIsAnonymous: false,
    candidateCreatedAt: "2026-11-10T03:00:00.000Z",
    intendedAmountVndStr: "200000",
    receivedAmountVndStr: "0",
    refundedAmountVndStr: "0",
    score: 165,
    confidence: "high",
    reasons: ["exact_code", "exact_amount", "name_match", "date_close"],
    exactAmount: true,
    remainingDueVndStr: "200000",
    deltaVndStr: "0",
    formattedDeltaVnd: "0 ₫",
    timeDiffMs: 3_600_000,
    repairedFromToken: null,
    splitCluster: null,
    ...overrides,
  }
}

function makeItem(index: number, overrides: Partial<SerializedSmartUnmatchedItem> = {}): SerializedSmartUnmatchedItem {
  const suggestion = overrides.topSuggestion === undefined ? makeSuggestion(index) : overrides.topSuggestion
  return {
    transactionId: makeUuid("aaaaaaaa", index),
    txAmountVndStr: "200000",
    matchBlocked: null,
    redactedMemo: {
      maskedDescription: `UNG HO ${suggestion?.referenceCode ?? "GV2222222"} [SĐT đã ẩn]`,
      piiRedactions: 1,
      hasRedactions: true,
    },
    suggestions: suggestion ? [suggestion] : [],
    topSuggestion: suggestion,
    topConfidence: suggestion?.confidence ?? null,
    candidateCollision: null,
    batchEligible: true,
    ...overrides,
  }
}

function normalizedText(node: ParentNode): string {
  return (node.textContent ?? "").replace(/\u00a0/g, " ")
}

async function flushAsync() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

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
  restorePolyfills()
  clearToasts()
  vi.restoreAllMocks()
})

describe("SmartReconcileQueue (DOS/Give#688)", () => {
  it("renders nothing when there are no batch-eligible items and no collision or split alerts", () => {
    const ineligible = makeItem(1, { batchEligible: false, topConfidence: "medium" })
    act(() => {
      root.render(
        createElement(SmartReconcileQueue, {
          campaignId: CAMPAIGN_ID,
          items: [ineligible],
          action: vi.fn(async () => null),
        })
      )
    })
    expect(container.innerHTML).toBe("")
  })

  it("renders nothing when an item has topSuggestion: null and splitClusterCount is omitted", () => {
    const noSuggestion = makeItem(1, {
      batchEligible: false,
      topSuggestion: null,
      suggestions: [],
      topConfidence: null,
    })
    act(() => {
      root.render(
        createElement(SmartReconcileQueue, {
          campaignId: CAMPAIGN_ID,
          items: [noSuggestion],
          action: vi.fn(async () => null),
        })
      )
    })
    expect(container.innerHTML).toBe("")
  })

  it("filters only batchEligible rows into Table, surfaces collision/split alerts, masks PII, and uses semantic tokens", () => {
    const eligible = makeItem(1, { txAmountVndStr: "350000" })
    const blocked = makeItem(2, { batchEligible: true, matchBlocked: "Tài khoản nhận không khớp" })
    const colliding = makeItem(3, {
      batchEligible: false,
      candidateCollision: {
        contributionId: makeUuid("cccccccc", 3),
        referenceCode: "GV2222223",
        transactionIds: [makeUuid("aaaaaaaa", 3), makeUuid("aaaaaaaa", 4)],
        conflictingTransactionIds: [makeUuid("aaaaaaaa", 4)],
      },
    })

    act(() => {
      root.render(
        createElement(SmartReconcileQueue, {
          campaignId: CAMPAIGN_ID,
          items: [eligible, blocked, colliding],
          batchCollisionCount: 2,
          splitClusterCount: 1,
          action: vi.fn(async () => null),
        })
      )
    })

    const section = container.querySelector<HTMLElement>('[data-smart-reconcile-queue="true"]')!
    expect(section).not.toBeNull()
    expect(section.id).toBe("smart-reconcile")
    expect(section.className).toContain("scroll-mt-24")
    expect(section.className).not.toMatch(RAW_PALETTE_CLASS)

    const region = section.querySelector<HTMLElement>(
      '[role="region"][aria-label="Hàng đợi gợi ý khớp nhanh giao dịch chưa khớp"]'
    )
    expect(region).not.toBeNull()

    const rows = section.querySelectorAll("tbody tr[data-queue-tx]")
    expect(rows).toHaveLength(1)
    expect(rows[0].getAttribute("data-queue-tx")).toBe(eligible.transactionId)

    const text = normalizedText(section)
    expect(text).toContain("Hàng đợi khớp nhanh thông minh")
    expect(text).toContain("+350.000 ₫")
    expect(text).toContain("GV2222221")
    expect(text).toContain("Nguyễn Văn 1")
    expect(text).toContain("Trùng mã ủng hộ GV")
    expect(text).toContain("Khớp chính xác số tiền chờ nhận")
    expect(text).toContain("Đã ẩn thông tin nhạy cảm theo NĐ13")
    expect(text).toContain("Phát hiện xung đột gợi ý 1-1")
    expect(text).toContain("Phát hiện cụm giao dịch tách khoản")

    // Long NĐ13 & match-reason badges wrap cleanly inside table cells on narrow viewports (DOS/Give#1325)
    const piiBadge = section.querySelector<HTMLElement>('[data-pii-masked="true"]')!
    expect(piiBadge).not.toBeNull()
    expect(piiBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(piiBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(piiBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const exactAmountReasonBadge = Array.from(section.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Khớp chính xác số tiền chờ nhận"
    )
    expect(exactAmountReasonBadge).toBeDefined()
    expect(exactAmountReasonBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(exactAmountReasonBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(exactAmountReasonBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    // Zero raw palette classes anywhere inside the rendered queue
    for (const el of section.querySelectorAll("*")) {
      expect(el.getAttribute("class") ?? "").not.toMatch(RAW_PALETTE_CLASS)
    }
  })

  it("caps batch selection at MAX_BATCH_MATCH_SIZE (20) and sums selected totals strictly in BigInt", () => {
    // Include amounts that exercise exact BigInt arithmetic (> 10 trillion VND total when summed)
    const items = Array.from({ length: MAX_BATCH_MATCH_SIZE + 2 }, (_, idx) =>
      makeItem(idx + 1, { txAmountVndStr: "1000000000001" })
    )

    act(() => {
      root.render(
        createElement(SmartReconcileQueue, { campaignId: CAMPAIGN_ID, items, action: vi.fn(async () => null) })
      )
    })

    const selectAllBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(`Chọn tất cả (${MAX_BATCH_MATCH_SIZE})`)
    )!
    expect(selectAllBtn).toBeDefined()

    act(() => {
      selectAllBtn.click()
    })

    const summary = container.querySelector('[data-selected-summary="true"]')!
    // 20 * 1_000_000_000_001n = 20_000_000_000_020n -> "20.000.000.000.020 ₫"
    expect(normalizedText(summary)).toContain("Đã chọn 20/20")
    expect(normalizedText(summary)).toContain("20.000.000.000.020 ₫")

    const checkboxes = container.querySelectorAll<HTMLButtonElement>('tbody [data-slot="checkbox"]')
    expect(checkboxes).toHaveLength(MAX_BATCH_MATCH_SIZE + 2)
    expect(checkboxes[0].getAttribute("aria-checked")).toBe("true")
    expect(checkboxes[MAX_BATCH_MATCH_SIZE - 1].getAttribute("aria-checked")).toBe("true")
    expect(checkboxes[MAX_BATCH_MATCH_SIZE].getAttribute("aria-checked")).toBe("false")
    expect(checkboxes[MAX_BATCH_MATCH_SIZE].disabled).toBe(true)
    expect(checkboxes[MAX_BATCH_MATCH_SIZE + 1].disabled).toBe(true)

    const deselectAllBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Bỏ chọn tất cả")
    )!
    act(() => {
      deselectAllBtn.click()
    })
    expect(normalizedText(summary)).toContain("Đã chọn 0/20")
    expect(checkboxes[MAX_BATCH_MATCH_SIZE].disabled).toBe(false)
  })

  it("dismisses a suggestion locally without calling the server action and allows restoring it", () => {
    const actionSpy = vi.fn(async (): Promise<BatchMatchState> => null)
    const items = [makeItem(1), makeItem(2)]

    act(() => {
      root.render(createElement(SmartReconcileQueue, { campaignId: CAMPAIGN_ID, items, action: actionSpy }))
    })

    // Select row 1, then dismiss row 1
    const firstCheckbox = container.querySelectorAll<HTMLButtonElement>('tbody [data-slot="checkbox"]')[0]
    act(() => {
      firstCheckbox.click()
    })
    expect(normalizedText(container.querySelector('[data-selected-summary="true"]')!)).toContain("Đã chọn 1/20")

    const dismissBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Bỏ qua gợi ý GV2222221"]')!
    act(() => {
      dismissBtn.click()
    })

    expect(actionSpy).not.toHaveBeenCalled()
    expect(container.querySelectorAll("tbody tr[data-queue-tx]")).toHaveLength(1)
    expect(normalizedText(container.querySelector('[data-selected-summary="true"]')!)).toContain("Đã chọn 0/20")

    const restoreBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Khôi phục 1 gợi ý đã ẩn")
    )!
    act(() => {
      restoreBtn.click()
    })
    expect(container.querySelectorAll("tbody tr[data-queue-tx]")).toHaveLength(2)
  })

  it("opens Radix ModalDialog, submits confirmed='true' + JSON pairs without window.confirm, and renders post-action feedback", async () => {
    const originalConfirm = window.confirm
    const confirmSpy = vi.fn(() => false)
    window.confirm = confirmSpy
    const item1 = makeItem(1, { txAmountVndStr: "250000" })
    const item2 = makeItem(2, { txAmountVndStr: "150000" })

    const actionSpy = vi.fn(async (_prev: BatchMatchState, formData: FormData): Promise<BatchMatchState> => {
      expect(formData.get("confirmed")).toBe("true")
      const pairs = JSON.parse(String(formData.get("pairs"))) as {
        bankTransactionId: string
        contributionId: string
      }[]
      expect(pairs).toEqual([
        { bankTransactionId: item1.transactionId, contributionId: item1.topSuggestion!.contributionId },
        { bankTransactionId: item2.transactionId, contributionId: item2.topSuggestion!.contributionId },
      ])
      return {
        ok: true,
        message: "Đã khớp 1/2 giao dịch, tổng 250.000 ₫ (bỏ qua: 1).",
        matchedCount: 1,
        alreadyMatchedCount: 0,
        skippedCount: 1,
        failedCount: 0,
        totalMatchedVnd: "250000",
        paidUnchanged: true,
        outcomes: [
          {
            bankTransactionId: item1.transactionId.toUpperCase(),
            contributionId: item1.topSuggestion!.contributionId,
            status: "matched",
            message: "Đã khớp 250.000 ₫ với GV2222221.",
            referenceCode: "GV2222221",
            amountVnd: "250000",
          },
          {
            bankTransactionId: item2.transactionId,
            contributionId: item2.topSuggestion!.contributionId,
            status: "skipped",
            message: "Lượt ủng hộ không còn chờ nhận tiền. Liên hệ hi@give.vn nếu cần hỗ trợ.",
            referenceCode: "GV2222222",
          },
        ],
      }
    })

    try {
      act(() => {
        root.render(
          createElement(SmartReconcileQueue, { campaignId: CAMPAIGN_ID, items: [item1, item2], action: actionSpy })
        )
      })

      const selectAllBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Chọn tất cả (2)")
      )!
      act(() => {
        selectAllBtn.click()
      })

      const openModalBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Xác nhận khớp hàng loạt (2)…")
      )!
      act(() => {
        openModalBtn.click()
      })

      const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
      expect(dialog).not.toBeNull()
      const dialogText = normalizedText(dialog)
      expect(dialogText).toContain("Xác nhận khớp hàng loạt (2 giao dịch)")
      expect(dialogText).toContain("GV2222221")
      expect(dialogText).toContain("GV2222222")
      expect(dialogText).toContain("400.000 ₫")
      expect(dialogText).toContain(
        "Thao tác này ghi nhận nhật ký kiểm toán và không thể hoàn tác. Tổng số tiền đã thanh toán của chiến dịch không thay đổi."
      )
      expect(dialog.querySelector('p span[translate="no"].font-mono')).not.toBeNull()

      const submitBtn = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!
      await act(async () => {
        submitBtn.click()
      })
      await flushAsync()

      expect(confirmSpy).not.toHaveBeenCalled()
      expect(actionSpy).toHaveBeenCalledTimes(1)
      expect(document.body.querySelector('[role="dialog"]')).toBeNull()

      // Settled item1 (even with uppercase UUID in outcome) is deselected while skipped item2 remains selected
      expect(normalizedText(container.querySelector('[data-selected-summary="true"]')!)).toContain("Đã chọn 1/20")

      const feedback = container.querySelector<HTMLElement>('[data-batch-feedback="true"]')!
      expect(feedback).not.toBeNull()
      const feedbackText = normalizedText(feedback)
      expect(feedbackText).toContain("Đã khớp: 1")
      expect(feedbackText).toContain("Bỏ qua: 1")
      expect(feedbackText).toContain("250.000 ₫")
      expect(feedbackText).toContain("Tổng số tiền đã thanh toán của chiến dịch không thay đổi.")
      expect(feedbackText).toContain("Lượt ủng hộ không còn chờ nhận tiền.")
      expect(feedback.innerHTML).toContain("mailto:hi@give.vn")
    } finally {
      window.confirm = originalConfirm
    }
  })

  it("renders a 1-tap GV CopyButton per suggestion row, copies trimmed code without toggling selection or submitting, and omits blank codes (DOS/Give#1283)", async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })
    const actionSpy = vi.fn(async (): Promise<BatchMatchState> => null)

    const paddedItem = makeItem(1, {
      topSuggestion: makeSuggestion(1, { referenceCode: "  GV2222221  " }),
    })
    const blankItem = makeItem(2, {
      topSuggestion: makeSuggestion(2, { referenceCode: "   " }),
    })
    const emptyItem = makeItem(3, {
      topSuggestion: makeSuggestion(3, { referenceCode: "" }),
    })

    try {
      act(() => {
        root.render(
          createElement(SmartReconcileQueue, {
            campaignId: CAMPAIGN_ID,
            items: [paddedItem, blankItem, emptyItem],
            action: actionSpy,
          })
        )
      })

      const section = container.querySelector<HTMLElement>('[data-smart-reconcile-queue="true"]')!
      const rows = section.querySelectorAll<HTMLTableRowElement>("tbody tr[data-queue-tx]")
      expect(rows).toHaveLength(3)

      // Row 1 (padded code): renders trimmed <RefCode> + min-h-11 print:hidden CopyButton with disambiguated Vietnamese accessible name
      const paddedRow = rows[0]
      const refCodeEl = paddedRow.querySelector<HTMLElement>('span[translate="no"].font-mono.font-semibold')!
      expect(refCodeEl).not.toBeNull()
      expect(refCodeEl.textContent).toBe("GV2222221")
      expect(paddedRow.querySelector<HTMLButtonElement>('button[aria-label="Bỏ qua gợi ý GV2222221"]')).not.toBeNull()
      const copyBtn = Array.from(paddedRow.querySelectorAll("button")).find((b) =>
        normalizedText(b).includes("mã gợi ý GV2222221")
      )!
      expect(copyBtn).toBeDefined()
      expect(copyBtn.getAttribute("type")).toBe("button")
      expect(copyBtn.className).toContain("min-h-11")
      expect(copyBtn.className).toContain("px-3")
      expect(copyBtn.className).toContain("text-sm")
      expect(copyBtn.className).toContain("print:hidden")
      expect(normalizedText(copyBtn)).toContain("Sao chép")
      expect(copyBtn.parentElement?.className).toContain("min-w-0")

      const rowCheckbox = paddedRow.querySelector<HTMLButtonElement>('[data-slot="checkbox"]')!
      expect(rowCheckbox.getAttribute("aria-checked")).toBe("false")
      expect(rowCheckbox.getAttribute("aria-label")?.replace(/\u00a0/g, " ")).toBe(
        "Chọn giao dịch 200.000 ₫ khớp với GV2222221"
      )

      await act(async () => {
        copyBtn.click()
      })
      await flushAsync()

      // Copies trimmed GV code, never toggles selection, never opens confirm dialog, never calls action
      expect(writeText).toHaveBeenCalledTimes(1)
      expect(writeText).toHaveBeenCalledWith("GV2222221")
      expect(rowCheckbox.getAttribute("aria-checked")).toBe("false")
      expect(normalizedText(container.querySelector('[data-selected-summary="true"]')!)).toContain("Đã chọn 0/20")
      expect(document.body.querySelector('[role="dialog"]')).toBeNull()
      expect(actionSpy).not.toHaveBeenCalled()

      // Confirm modal also renders trimmed <RefCode> when padded row is selected
      act(() => {
        rowCheckbox.click()
      })
      const openModalBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Xác nhận khớp hàng loạt (1)…")
      )!
      act(() => {
        openModalBtn.click()
      })
      const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
      expect(dialog.querySelector('span[translate="no"].font-mono.font-semibold')?.textContent).toBe("GV2222221")
      const cancelBtn = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Hủy")!
      act(() => {
        cancelBtn.click()
      })

      // Rows 2 & 3 (whitespace-only & empty codes): omit CopyButton entirely while preserving row controls
      for (const blankRow of [rows[1], rows[2]]) {
        const blankCopyBtn = Array.from(blankRow.querySelectorAll("button")).find((b) =>
          normalizedText(b).includes("mã gợi ý")
        )
        expect(blankCopyBtn).toBeUndefined()
        expect(blankRow.querySelector('[data-slot="checkbox"]')).not.toBeNull()
        expect(blankRow.querySelector('[data-pii-masked="true"]')).not.toBeNull()
      }

      // Zero raw palette classes anywhere inside the queue
      for (const el of section.querySelectorAll("*")) {
        expect(el.getAttribute("class") ?? "").not.toMatch(RAW_PALETTE_CLASS)
      }
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard)
      } else {
        Reflect.deleteProperty(navigator, "clipboard")
      }
    }
  })

  it("wraps queue count and confidence badges inside min-w-0 flex-wrap rows (DOS/Give#1358)", () => {
    act(() => {
      root.render(
        createElement(SmartReconcileQueue, {
          campaignId: CAMPAIGN_ID,
          items: [makeItem(1)],
          action: vi.fn(async () => null),
        })
      )
    })

    const countBadge = Array.from(container.querySelectorAll("span.rounded.font-semibold")).find((el) =>
      el.textContent?.includes("gợi ý rõ ràng")
    )
    const confidenceBadge = Array.from(container.querySelectorAll("span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Độ tin cậy cao"
    )
    for (const badge of [countBadge, confidenceBadge]) {
      expect(badge).toBeDefined()
      const classes = badge!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })
})
