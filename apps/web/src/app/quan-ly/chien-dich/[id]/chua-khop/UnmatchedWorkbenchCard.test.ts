// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import type { ActionResult } from "@/lib/errors"
import type { MatchCandidate, UnmatchedTransaction } from "@/lib/reconciliation"
import type { SerializedSmartMatchSuggestion, SerializedSmartUnmatchedItem } from "@/lib/unmatched-assistant"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

const { UnmatchedWorkbenchCard } = await import("./UnmatchedWorkbenchCard")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const ACCOUNT_ID = "33333333-3333-4333-8333-333333333333"
const TX_ID = "44444444-4444-4444-8444-444444444401"
const CAND_1_ID = "55555555-5555-4555-8555-555555555501"
const CAND_2_ID = "55555555-5555-4555-8555-555555555502"

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

function makeTx(overrides: Partial<UnmatchedTransaction> = {}): UnmatchedTransaction {
  return {
    id: TX_ID,
    campaign_id: CAMPAIGN_ID,
    receiving_account_id: ACCOUNT_ID,
    provider_tx_id: "FT-9901",
    asset: "VND",
    amount: 200_000,
    booked_at: "2026-11-10T04:00:00.000Z",
    booked_date_only: false,
    // Intentionally contains raw PII to verify the component NEVER renders tx.description directly.
    description: "UNG HO GVA7K3M9P SDT 0912345678 CCCD 079095001234",
    counterparty_name: "NGUYEN VAN AN",
    counterparty_account_masked: "****1234",
    source: "statement_import",
    after_close: false,
    ...overrides,
  }
}

function makeCandidate(overrides: Partial<MatchCandidate> = {}): MatchCandidate {
  return {
    id: CAND_1_ID,
    kind: "donation",
    reference_code: "GVA7K3M9P",
    intended_amount: 200_000,
    received_amount: 0,
    refunded_amount: 0,
    status: "awaiting_transfer",
    public_name: "Nguyễn Văn An",
    guest_name: null,
    is_anonymous: false,
    created_at: "2026-11-10T03:00:00.000Z",
    contributor_user_id: null,
    ...overrides,
  }
}

function makeSuggestion(overrides: Partial<SerializedSmartMatchSuggestion> = {}): SerializedSmartMatchSuggestion {
  return {
    contributionId: CAND_1_ID,
    referenceCode: "GVA7K3M9P",
    candidateKind: "donation",
    candidateStatus: "awaiting_transfer",
    candidateName: "Nguyễn Văn An",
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

function makeSmartItem(overrides: Partial<SerializedSmartUnmatchedItem> = {}): SerializedSmartUnmatchedItem {
  const suggestion = overrides.topSuggestion === undefined ? makeSuggestion() : overrides.topSuggestion
  return {
    transactionId: TX_ID,
    txAmountVndStr: "200000",
    matchBlocked: null,
    redactedMemo: {
      maskedDescription: "UNG HO GVA7K3M9P SDT [SĐT đã ẩn] CCCD [CCCD đã ẩn]",
      piiRedactions: 2,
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

describe("UnmatchedWorkbenchCard (DOS/Give#688)", () => {
  it("renders Decree 13 masked memo instead of raw tx.description, shows NĐ13 badge, deltaVnd, splitCluster, and collision warnings", () => {
    const splitSuggestion = makeSuggestion({
      contributionId: CAND_2_ID,
      referenceCode: "GV3K4M5N6",
      candidateName: "Trần Thị Bình",
      remainingDueVndStr: "500000",
      exactAmount: false,
      deltaVndStr: "-300000",
      formattedDeltaVnd: "-300.000 ₫",
      reasons: ["split_cluster", "partial_amount", "name_match"],
      splitCluster: {
        transactionIds: [TX_ID, "44444444-4444-4444-8444-444444444402"],
        peerTransactionIds: ["44444444-4444-4444-8444-444444444402"],
        clusterTotalVndStr: "500000",
        clusterSize: 2,
        basis: "counterparty_name",
      },
    })
    const smartItem = makeSmartItem({
      suggestions: [makeSuggestion(), splitSuggestion],
      batchEligible: false,
      candidateCollision: {
        contributionId: CAND_1_ID,
        referenceCode: "GVA7K3M9P",
        transactionIds: [TX_ID, "44444444-4444-4444-8444-444444444499"],
        conflictingTransactionIds: ["44444444-4444-4444-8444-444444444499"],
      },
    })

    act(() => {
      root.render(
        createElement(
          "ul",
          null,
          createElement(UnmatchedWorkbenchCard, {
            tx: makeTx(),
            candidates: [makeCandidate(), makeCandidate({ id: CAND_2_ID, reference_code: "GV3K4M5N6" })],
            smartItem,
            action: vi.fn(async () => null),
          })
        )
      )
    })

    const card = container.querySelector<HTMLLIElement>(`li[data-unmatched-tx="${TX_ID}"]`)!
    const text = normalizedText(card)

    // Decree 13 masking: raw phone & CCCD must NEVER appear in the rendered card
    expect(text).toContain("UNG HO GVA7K3M9P SDT [SĐT đã ẩn] CCCD [CCCD đã ẩn]")
    expect(text).toContain("Đã ẩn thông tin nhạy cảm theo NĐ13")
    expect(text).not.toContain("0912345678")
    expect(text).not.toContain("079095001234")

    // Long NĐ13 & match-reason badges wrap cleanly on narrow mobile cards (DOS/Give#1325)
    const piiBadge = card.querySelector<HTMLElement>('[data-pii-masked="true"]')!
    expect(piiBadge).not.toBeNull()
    expect(piiBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(piiBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(piiBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const exactAmountReasonBadge = Array.from(card.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Khớp chính xác số tiền chờ nhận"
    )
    expect(exactAmountReasonBadge).toBeDefined()
    expect(exactAmountReasonBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(exactAmountReasonBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(exactAmountReasonBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    // Delta badges, split-cluster callout, and 1-to-1 collision warning
    expect(text).toContain("Khớp chính xác (0 ₫)")
    expect(text).toContain("Chuyển một phần (-300.000 ₫)")
    expect(text).toContain("Gợi ý tách khoản: tổng 2 giao dịch (500.000 ₫) khớp đúng số tiền còn chờ.")
    expect(text).toContain("Cảnh báo xung đột 1-1")

    // Manual fallback form stays intact
    expect(card.querySelector(`select[name="contribution_id"]`)).not.toBeNull()
    expect(card.querySelector(`input[name="reference_code"]`)).not.toBeNull()

    // Zero raw palette classes
    for (const el of card.querySelectorAll("*")) {
      expect(el.getAttribute("class") ?? "").not.toMatch(RAW_PALETTE_CLASS)
    }
  })

  it("opens 2-column Radix ModalDialog on 'Khớp nhanh…' and submits directly to matchTransaction without window.confirm", async () => {
    const originalConfirm = window.confirm
    const confirmSpy = vi.fn(() => false)
    window.confirm = confirmSpy
    const actionSpy = vi.fn(async (_prev: ActionResult, formData: FormData): Promise<ActionResult> => {
      expect(formData.get("contribution_id")).toBe(CAND_1_ID)
      expect(formData.get("reference_code")).toBeNull()
      return { ok: true, message: "Đã khớp giao dịch 200.000 ₫ với lượt ủng hộ GVA7K3M9P." }
    })

    try {
      act(() => {
        root.render(
          createElement(
            "ul",
            null,
            createElement(UnmatchedWorkbenchCard, {
              tx: makeTx(),
              candidates: [makeCandidate()],
              smartItem: makeSmartItem(),
              action: actionSpy,
            })
          )
        )
      })

      const quickBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Khớp nhanh…")
      )!
      expect(quickBtn).toBeDefined()

      act(() => {
        quickBtn.click()
      })

      const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
      expect(dialog).not.toBeNull()
      const dialogText = normalizedText(dialog)

      expect(dialogText).toContain("Xác nhận khớp giao dịch nhanh")
      expect(dialogText).toContain("Giao dịch ngân hàng")
      expect(dialogText).toContain("Lượt ủng hộ gợi ý")
      expect(dialogText).toContain("Nội dung chuyển khoản")
      expect(dialogText).not.toContain("Nội dung (đã che PII)")
      expect(dialogText).toContain("GVA7K3M9P")
      expect(dialogText).toContain("Nguyễn Văn An")
      expect(dialogText).toContain("+200.000 ₫")
      expect(dialogText).toContain("0 ₫")
      expect(dialogText).toContain("Trùng mã ủng hộ GV")
      const modalReasonBadge = Array.from(dialog.querySelectorAll("span")).find(
        (el) => el.textContent?.trim() === "Khớp chính xác số tiền chờ nhận"
      )
      expect(modalReasonBadge).toBeDefined()
      expect(modalReasonBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
      expect(modalReasonBadge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(modalReasonBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(dialogText).toContain("Thao tác này ghi nhận nhật ký kiểm toán và không thể hoàn tác.")
      // Decree 13: raw PII must NEVER appear inside the modal either
      expect(dialogText).toContain("[SĐT đã ẩn]")
      expect(dialogText).not.toContain("0912345678")
      expect(dialogText).not.toContain("079095001234")

      const confirmBtn = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!
      await act(async () => {
        confirmBtn.click()
      })
      await flushAsync()

      expect(confirmSpy).not.toHaveBeenCalled()
      expect(actionSpy).toHaveBeenCalledTimes(1)
      expect(document.body.querySelector('[role="dialog"]')).toBeNull()
      expect(normalizedText(container.querySelector('[data-quick-match-feedback="true"]')!)).toContain(
        "Đã khớp giao dịch 200.000 ₫ với lượt ủng hộ GVA7K3M9P."
      )
    } finally {
      window.confirm = originalConfirm
    }
  })

  it("supports session-local suggestion dismissal and restoration without DB writes", () => {
    const actionSpy = vi.fn(async () => null)

    act(() => {
      root.render(
        createElement(
          "ul",
          null,
          createElement(UnmatchedWorkbenchCard, {
            tx: makeTx(),
            candidates: [makeCandidate()],
            smartItem: makeSmartItem(),
            action: actionSpy,
          })
        )
      )
    })

    expect(container.querySelector('[data-suggestion="GVA7K3M9P"]')).not.toBeNull()

    const dismissBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Ẩn gợi ý GVA7K3M9P"]')!
    act(() => {
      dismissBtn.click()
    })

    expect(actionSpy).not.toHaveBeenCalled()
    expect(container.querySelector('[data-suggestion="GVA7K3M9P"]')).toBeNull()
    expect(normalizedText(container)).toContain("Bạn đã ẩn tất cả gợi ý cho giao dịch này")

    const restoreBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Khôi phục gợi ý đã ẩn (1)")
    )!
    act(() => {
      restoreBtn.click()
    })

    expect(container.querySelector('[data-suggestion="GVA7K3M9P"]')).not.toBeNull()
  })

  it("hides suggestions and match form when matchBlocked is set (#119/#148)", () => {
    const blockedMsg = "Tài khoản nhận không khớp. Liên hệ hi@give.vn để hỗ trợ."
    act(() => {
      root.render(
        createElement(
          "ul",
          null,
          createElement(UnmatchedWorkbenchCard, {
            tx: makeTx(),
            candidates: [makeCandidate()],
            smartItem: makeSmartItem({
              matchBlocked: blockedMsg,
              suggestions: [],
              topSuggestion: null,
              batchEligible: false,
            }),
            action: vi.fn(async () => null),
            matchBlocked: blockedMsg,
          })
        )
      )
    })

    const card = container.querySelector<HTMLLIElement>(`li[data-unmatched-tx="${TX_ID}"]`)!
    expect(card.querySelector('[data-suggestions="true"]')).toBeNull()
    expect(card.querySelector("form")).toBeNull()
    expect(normalizedText(card)).toContain("Không thể khớp")
    expect(card.innerHTML).toContain("mailto:hi@give.vn")
  })

  it("gates modal 1-to-1 collision callout to colliding suggestion and clears stale errors", async () => {
    const runnerUp = makeSuggestion({
      contributionId: CAND_2_ID,
      referenceCode: "GV3K4M5N6",
      candidateName: "Trần Thị Bình",
      confidence: "medium",
      score: 50,
      reasons: ["exact_amount"],
    })
    const smartItem = makeSmartItem({
      suggestions: [makeSuggestion(), runnerUp],
      batchEligible: false,
      candidateCollision: {
        contributionId: CAND_1_ID,
        referenceCode: "GVA7K3M9P",
        transactionIds: [TX_ID, "44444444-4444-4444-8444-444444444499"],
        conflictingTransactionIds: ["44444444-4444-4444-8444-444444444499"],
      },
    })
    const actionSpy = vi.fn(async (): Promise<ActionResult> => {
      return { ok: false, message: "Giao dịch vừa được xử lý ở phiên khác." }
    })

    act(() => {
      root.render(
        createElement(
          "ul",
          null,
          createElement(UnmatchedWorkbenchCard, {
            tx: makeTx(),
            candidates: [makeCandidate(), makeCandidate({ id: CAND_2_ID, reference_code: "GV3K4M5N6" })],
            smartItem,
            action: actionSpy,
          })
        )
      )
    })

    // 1. Open modal for non-colliding runner-up #2 -> no collision warning inside modal
    const runnerUpRow = container.querySelector<HTMLElement>('[data-suggestion="GV3K4M5N6"]')!
    const runnerUpQuickBtn = Array.from(runnerUpRow.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Khớp nhanh…")
    )!
    act(() => {
      runnerUpQuickBtn.click()
    })
    let dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.querySelector('[data-modal-collision-warning="true"]')).toBeNull()
    expect(normalizedText(dialog)).not.toContain("Cảnh báo xung đột 1-1")

    // Trigger a failure inside modal, then close and re-open -> stale error must be cleared
    await act(async () => {
      dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
    })
    await flushAsync()
    expect(normalizedText(dialog)).toContain("Giao dịch vừa được xử lý ở phiên khác.")

    const cancelBtn = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Hủy")!
    act(() => {
      cancelBtn.click()
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    act(() => {
      runnerUpQuickBtn.click()
    })
    dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(normalizedText(dialog)).not.toContain("Giao dịch vừa được xử lý ở phiên khác.")

    // Close runner-up modal and open colliding top suggestion #1 -> collision warning MUST show
    const closeBtn = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Hủy")!
    act(() => {
      closeBtn.click()
    })
    const topRow = container.querySelector<HTMLElement>('[data-suggestion="GVA7K3M9P"]')!
    const topQuickBtn = Array.from(topRow.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Khớp nhanh…")
    )!
    act(() => {
      topQuickBtn.click()
    })
    dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.querySelector('[data-modal-collision-warning="true"]')).not.toBeNull()
    expect(normalizedText(dialog)).toContain("Cảnh báo xung đột 1-1")
  })

  it("collapses manual fallback form inside <details> when a high-confidence suggestion is visible, and opens it when dismissed or absent (DOS/Give#1073)", () => {
    const actionSpy = vi.fn(async () => null)

    // 1. High-confidence suggestion visible -> collapsed inside <details> + primary "Khớp nhanh…"
    act(() => {
      root.render(
        createElement(
          "ul",
          null,
          createElement(UnmatchedWorkbenchCard, {
            tx: makeTx(),
            candidates: [makeCandidate()],
            smartItem: makeSmartItem(),
            action: actionSpy,
          })
        )
      )
    })

    const card = container.querySelector<HTMLLIElement>(`li[data-unmatched-tx="${TX_ID}"]`)!
    const details = card.querySelector<HTMLDetailsElement>('details[data-manual-fallback-disclosure="true"]')
    expect(details).not.toBeNull()
    expect(details!.open).toBe(false)
    expect(normalizedText(details!.querySelector("summary")!)).toContain("Chọn lượt ủng hộ khác thủ công")
    expect(details!.querySelector('select[name="contribution_id"]')).not.toBeNull()
    expect(details!.querySelector('input[name="reference_code"]')).not.toBeNull()

    const quickBtn = Array.from(card.querySelectorAll("button")).find((b) => b.textContent?.includes("Khớp nhanh…"))!
    expect(quickBtn.className).toContain("btn-primary")

    // Dismissing the high-confidence suggestion exposes the manual fallback form directly (uncollapsed)
    const dismissBtn = card.querySelector<HTMLButtonElement>('button[aria-label="Ẩn gợi ý GVA7K3M9P"]')!
    act(() => {
      dismissBtn.click()
    })
    expect(card.querySelector('details[data-manual-fallback-disclosure="true"]')).toBeNull()
    expect(card.querySelector('select[name="contribution_id"]')).not.toBeNull()
    expect(card.querySelector('input[name="reference_code"]')).not.toBeNull()

    // Restoring re-collapses the manual fallback inside <details>
    const restoreBtn = Array.from(card.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Khôi phục gợi ý đã ẩn (1)")
    )!
    act(() => {
      restoreBtn.click()
    })
    expect(card.querySelector('details[data-manual-fallback-disclosure="true"]')).not.toBeNull()

    // 2. Medium-only suggestion (no high-confidence) -> manual form stays open directly without <details>
    const mediumOnly = makeSuggestion({ confidence: "medium", score: 50, reasons: ["exact_amount"] })
    act(() => {
      root.render(
        createElement(
          "ul",
          null,
          createElement(UnmatchedWorkbenchCard, {
            tx: makeTx(),
            candidates: [makeCandidate()],
            smartItem: makeSmartItem({
              suggestions: [mediumOnly],
              topSuggestion: mediumOnly,
              topConfidence: "medium",
              batchEligible: false,
            }),
            action: actionSpy,
          })
        )
      )
    })
    expect(card.querySelector('details[data-manual-fallback-disclosure="true"]')).toBeNull()
    expect(card.querySelector('select[name="contribution_id"]')).not.toBeNull()
    expect(card.querySelector('input[name="reference_code"]')).not.toBeNull()
  })

  it("preserves manual ActionForm error state and DOM identity across suggestion dismiss and restore (DOS/Give#1083)", async () => {
    const originalConfirm = window.confirm
    const confirmSpy = vi.fn(() => true)
    window.confirm = confirmSpy
    const actionSpy = vi.fn(async (): Promise<ActionResult> => {
      return { ok: false, message: "Mã ủng hộ không tồn tại trong chiến dịch này." }
    })

    try {
      act(() => {
        root.render(
          createElement(
            "ul",
            null,
            createElement(UnmatchedWorkbenchCard, {
              tx: makeTx(),
              candidates: [makeCandidate()],
              smartItem: makeSmartItem(),
              action: actionSpy,
            })
          )
        )
      })

      const card = container.querySelector<HTMLLIElement>(`li[data-unmatched-tx="${TX_ID}"]`)!
      const formBefore = card.querySelector<HTMLFormElement>("form")!
      expect(formBefore).not.toBeNull()

      // Expand the collapsed manual fallback <details> and submit a failing manual match
      const details = card.querySelector<HTMLDetailsElement>('details[data-manual-fallback-disclosure="true"]')!
      act(() => {
        details.open = true
        details.dispatchEvent(new Event("toggle"))
      })

      const submitBtn = formBefore.querySelector<HTMLButtonElement>('button[type="submit"]')!
      await act(async () => {
        submitBtn.click()
      })
      await flushAsync()

      expect(confirmSpy).toHaveBeenCalledTimes(1)
      expect(actionSpy).toHaveBeenCalledTimes(1)
      expect(normalizedText(formBefore.querySelector('[role="alert"]')!)).toContain(
        "Mã ủng hộ không tồn tại trong chiến dịch này."
      )

      // Dismiss the high-confidence suggestion -> same <form> stays mounted and error message survives
      const dismissBtn = card.querySelector<HTMLButtonElement>('button[aria-label="Ẩn gợi ý GVA7K3M9P"]')!
      act(() => {
        dismissBtn.click()
      })
      expect(card.querySelector('details[data-manual-fallback-disclosure="true"]')).toBeNull()
      const formAfterDismiss = card.querySelector<HTMLFormElement>("form")!
      expect(formAfterDismiss).toBe(formBefore)
      expect(normalizedText(formAfterDismiss.querySelector('[role="alert"]')!)).toContain(
        "Mã ủng hộ không tồn tại trong chiến dịch này."
      )

      // Restore the suggestion -> same <form> stays mounted and error message still survives
      const restoreBtn = Array.from(card.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Khôi phục gợi ý đã ẩn (1)")
      )!
      act(() => {
        restoreBtn.click()
      })
      expect(card.querySelector('details[data-manual-fallback-disclosure="true"]')).not.toBeNull()
      const formAfterRestore = card.querySelector<HTMLFormElement>("form")!
      expect(formAfterRestore).toBe(formBefore)
      expect(normalizedText(formAfterRestore.querySelector('[role="alert"]')!)).toContain(
        "Mã ủng hộ không tồn tại trong chiến dịch này."
      )
    } finally {
      window.confirm = originalConfirm
    }
  })

  it("copies provider_tx_id and suggested GV reference codes in 1 tap and links to owner-scoped /nguoi-ung-ho?q= (DOS/Give#1264)", async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })
    const actionSpy = vi.fn(async () => null)

    try {
      act(() => {
        root.render(
          createElement(
            "ul",
            null,
            createElement(UnmatchedWorkbenchCard, {
              campaignId: CAMPAIGN_ID,
              tx: makeTx({ provider_tx_id: "  FT-9901  " }),
              candidates: [makeCandidate()],
              smartItem: makeSmartItem(),
              action: actionSpy,
            })
          )
        )
      })

      const card = container.querySelector<HTMLLIElement>(`li[data-unmatched-tx="${TX_ID}"]`)!

      // 1. Bank transaction reference CopyButton
      const bankCopyBtn = Array.from(card.querySelectorAll("button")).find((b) =>
        normalizedText(b).includes("mã giao dịch FT-9901")
      )!
      expect(bankCopyBtn).toBeDefined()
      expect(bankCopyBtn.getAttribute("type")).toBe("button")
      expect(bankCopyBtn.className).toContain("min-h-11")
      expect(normalizedText(bankCopyBtn)).toContain("Sao chép")

      await act(async () => {
        bankCopyBtn.click()
      })
      await flushAsync()
      expect(writeText).toHaveBeenCalledWith("FT-9901")

      // 2. Suggested GV code CopyButton
      const suggestionRow = card.querySelector<HTMLElement>('[data-suggestion="GVA7K3M9P"]')!
      const refCopyBtn = Array.from(suggestionRow.querySelectorAll("button")).find((b) =>
        normalizedText(b).includes("mã GVA7K3M9P")
      )!
      expect(refCopyBtn).toBeDefined()
      expect(refCopyBtn.getAttribute("type")).toBe("button")
      expect(refCopyBtn.className).toContain("min-h-11")

      await act(async () => {
        refCopyBtn.click()
      })
      await flushAsync()
      expect(writeText).toHaveBeenCalledWith("GVA7K3M9P")

      // 3. Contextual owner-scoped supporter cross-check link
      const supporterLink = suggestionRow.querySelector<HTMLAnchorElement>(
        `a[href="/quan-ly/chien-dich/${CAMPAIGN_ID}/nguoi-ung-ho?q=GVA7K3M9P"]`
      )!
      expect(supporterLink).not.toBeNull()
      expect(supporterLink.textContent?.trim()).toBe("Xem người ủng hộ")
      expect(supporterLink.getAttribute("aria-label")).toBe("Xem người ủng hộ mã GVA7K3M9P")
      expect(supporterLink.className).toContain("min-h-11")
      expect(supporterLink.className).toContain("print:hidden")

      // Copying never triggers automatic matching and Decree 13 masking stays intact
      expect(actionSpy).not.toHaveBeenCalled()
      expect(normalizedText(card)).not.toContain("0912345678")
      expect(normalizedText(card)).not.toContain("079095001234")

      for (const el of card.querySelectorAll("*")) {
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

  it("URL-encodes special characters in supporter cross-check links and fails closed on invalid campaignId or blank provider_tx_id (DOS/Give#1264)", () => {
    const specialCode = "GV+A&B=1#x"
    const specialSuggestion = makeSuggestion({ referenceCode: specialCode })

    act(() => {
      root.render(
        createElement(
          "ul",
          null,
          createElement(UnmatchedWorkbenchCard, {
            campaignId: CAMPAIGN_ID,
            tx: makeTx({ provider_tx_id: "   " }),
            candidates: [makeCandidate({ reference_code: specialCode })],
            smartItem: makeSmartItem({
              suggestions: [specialSuggestion],
              topSuggestion: specialSuggestion,
            }),
            action: vi.fn(async () => null),
          })
        )
      )
    })

    const card = container.querySelector<HTMLLIElement>(`li[data-unmatched-tx="${TX_ID}"]`)!
    // Blank/whitespace provider_tx_id does not render a broken copy button
    const bankCopyBtn = Array.from(card.querySelectorAll("button")).find((b) =>
      normalizedText(b).includes("mã giao dịch")
    )
    expect(bankCopyBtn).toBeUndefined()

    // Special characters in referenceCode are properly URL-encoded
    const encodedLink = card.querySelector<HTMLAnchorElement>(
      `a[href="/quan-ly/chien-dich/${CAMPAIGN_ID}/nguoi-ung-ho?q=${encodeURIComponent(specialCode)}"]`
    )
    expect(encodedLink).not.toBeNull()

    // Invalid / traversal campaignId fails closed and emits NO cross-check link
    act(() => {
      root.render(
        createElement(
          "ul",
          null,
          createElement(UnmatchedWorkbenchCard, {
            campaignId: "../other-campaign",
            tx: makeTx(),
            candidates: [makeCandidate()],
            smartItem: makeSmartItem(),
            action: vi.fn(async () => null),
          })
        )
      )
    })

    expect(card.querySelector('a[href*="nguoi-ung-ho"]')).toBeNull()
  })

  it("wraps transaction status, confidence, and delta badges inside min-w-0 flex-wrap rows (DOS/Give#1358)", () => {
    const suggestion = makeSuggestion()
    act(() => {
      root.render(
        createElement(
          "ul",
          null,
          createElement(UnmatchedWorkbenchCard, {
            campaignId: CAMPAIGN_ID,
            tx: makeTx({ after_close: true }),
            candidates: [makeCandidate()],
            smartItem: makeSmartItem({
              batchEligible: true,
              suggestions: [suggestion],
              topSuggestion: suggestion,
              topConfidence: "high",
            }),
            returnedExplanation: {
              kind: "own_transfer",
              reason: "Chuyển nhầm",
              returned_at: "2026-12-20T09:00:00.000Z",
            },
            action: vi.fn(async () => null),
          })
        )
      )
    })

    const card = container.querySelector<HTMLLIElement>(`li[data-unmatched-tx="${TX_ID}"]`)!
    for (const label of [
      "Độ tin cậy cao",
      "Đủ điều kiện khớp nhanh",
      "Sau khi đóng",
      "Đưa về từ giải trình",
      "Khớp chính xác (0 ₫)",
    ]) {
      const badge = Array.from(card.querySelectorAll("span.rounded.font-semibold")).find(
        (el) => el.textContent?.replace(/\u00a0/g, " ").trim() === label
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
    }
  })
})
