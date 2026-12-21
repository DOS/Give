import { describe, expect, it } from "vitest"

import {
  computeDisbursementNextStep,
  countModerationHiddenDisbursements,
  sortPendingByUrgency,
  type DisbursementNextStepHealthInput,
} from "./disbursement-next-step"
import type { ExplainedTransaction, OutgoingTransaction } from "./statement"

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_SLUG = "quy-vi-tre-em"
const NOW = new Date("2026-12-20T12:00:00Z")

function baseHealth(overrides: Partial<DisbursementNextStepHealthInput> = {}): DisbursementNextStepHealthInput {
  return {
    overdueUnexplainedCount: 0,
    overdueUnexplainedAmountVnd: 0,
    pendingUnexplainedCount: 0,
    pendingUnexplainedAmountVnd: 0,
    returnedUnexplainedCount: 0,
    explainedMissingEvidenceCount: 0,
    explainedTotalCount: 0,
    pendingTruncated: false,
    explainedTruncated: false,
    ...overrides,
  }
}

function pendingTx(id: string, booked_at: string): Pick<OutgoingTransaction, "id" | "booked_at"> {
  return { id, booked_at }
}

function explainedTx(
  evidenceIds: string[],
  returned: ExplainedTransaction["returned"] = null
): Pick<ExplainedTransaction, "disbursement" | "returned"> {
  return {
    returned,
    disbursement: {
      purpose: "Mua vật phẩm",
      category: "goods",
      recipient: null,
      is_refund: false,
      refund_contribution_id: null,
      milestone_id: null,
      explained_at: "2026-12-10T00:00:00Z",
      evidence: evidenceIds.map((id) => ({
        id,
        storage_path: `disbursements/c/t/${id}.webp`,
        kind: "receipt" as const,
        created_at: "2026-12-10T00:00:00Z",
      })),
    },
  }
}

describe("sortPendingByUrgency", () => {
  it("puts overdue transfers first, then oldest booked_at, with deterministic id tiebreak without mutating input", () => {
    const input = [
      pendingTx("tx-recent-b", "2026-12-19T10:00:00Z"),
      pendingTx("tx-overdue-newer", "2026-12-11T10:00:00Z"),
      pendingTx("tx-overdue-oldest-b", "2026-12-01T10:00:00Z"),
      pendingTx("tx-overdue-oldest-a", "2026-12-01T10:00:00Z"),
      pendingTx("tx-recent-a", "2026-12-18T10:00:00Z"),
      pendingTx("tx-invalid-date", "not-a-date"),
    ]
    const snapshot = input.map((tx) => tx.id)

    const sorted = sortPendingByUrgency(input, NOW)

    expect(sorted.map((tx) => tx.id)).toEqual([
      "tx-overdue-oldest-a",
      "tx-overdue-oldest-b",
      "tx-overdue-newer",
      "tx-recent-a",
      "tx-recent-b",
      "tx-invalid-date",
    ])
    // Does not mutate caller array.
    expect(input.map((tx) => tx.id)).toEqual(snapshot)
  })
})

describe("countModerationHiddenDisbursements", () => {
  it("counts non-returned explained disbursements with >=1 hidden evidence image and ignores bank-returned transfers", () => {
    const rows = [
      explainedTx(["ev-hidden-1"]),
      explainedTx(["ev-visible-1", "ev-hidden-2"]),
      explainedTx(["ev-visible-2"]),
      explainedTx(["ev-hidden-returned"], {
        amount: 200_000,
        booked_at: "2026-12-12T00:00:00Z",
        linked_at: "2026-12-13T00:00:00Z",
      }),
    ]
    const hidden = new Set(["ev-hidden-1", "ev-hidden-2", "ev-hidden-returned"])

    expect(countModerationHiddenDisbursements(rows, hidden)).toBe(2)
    expect(countModerationHiddenDisbursements(rows, new Set())).toBe(0)
  })

  it("handles missing disbursement or evidence arrays defensively without throwing", () => {
    const malformed = [
      { returned: null, disbursement: null },
      { returned: null, disbursement: { evidence: undefined } },
      explainedTx(["ev-hidden-1"]),
    ] as unknown as Pick<ExplainedTransaction, "disbursement" | "returned">[]

    expect(countModerationHiddenDisbursements(malformed, new Set(["ev-hidden-1"]))).toBe(1)
  })
})

describe("computeDisbursementNextStep", () => {
  it("prioritizes overdue (>7 days) unexplained transfers above pending and missing evidence", () => {
    const step = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        overdueUnexplainedCount: 2,
        overdueUnexplainedAmountVnd: 1_500_000,
        pendingUnexplainedCount: 3,
        pendingUnexplainedAmountVnd: 2_000_000,
        explainedMissingEvidenceCount: 4,
      }),
      pending: [
        pendingTx("tx-recent", "2026-12-19T00:00:00Z"),
        pendingTx("tx-oldest-overdue", "2026-12-02T00:00:00Z"),
        pendingTx("tx-newer-overdue", "2026-12-10T00:00:00Z"),
      ],
      now: NOW,
    })

    expect(step.kind).toBe("overdue_unexplained")
    expect(step.tone).toBe("danger")
    expect(step.badgeLabel).toBe("Quá hạn > 7 ngày")
    expect(step.title).toContain("2 khoản chi quá hạn")
    expect(step.detail.replace(/\u00a0/g, " ")).toContain("1.500.000 ₫")
    expect(step.note).toContain("Còn 1 khoản khác trong hạn 7 ngày")
    expect(step.note).toContain("4 khoản đã giải trình thiếu chứng từ")
    expect(step.primary).toEqual({ href: "#pending-heading", label: "Giải trình khoản quá hạn" })
    expect(step.urgentPendingId).toBe("tx-oldest-overdue")
  })

  it("picks pending_unexplained when pending transfers exist within 7 days (none overdue)", () => {
    const step = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        pendingUnexplainedCount: 2,
        pendingUnexplainedAmountVnd: 750_000,
        explainedMissingEvidenceCount: 1,
      }),
      pending: [pendingTx("tx-later", "2026-12-19T00:00:00Z"), pendingTx("tx-earlier", "2026-12-16T00:00:00Z")],
      now: NOW,
    })

    expect(step.kind).toBe("pending_unexplained")
    expect(step.tone).toBe("warning")
    expect(step.badgeLabel).toBe("Cần giải trình")
    expect(step.title).toContain("2 khoản chi đang chờ")
    expect(step.detail.replace(/\u00a0/g, " ")).toContain("750.000 ₫")
    expect(step.detail).toContain("Khoản ưu tiên nhất đã mở sẵn")
    expect(step.note).toContain("1 khoản đã giải trình đang thiếu ảnh chứng từ")
    expect(step.primary).toEqual({ href: "#pending-heading", label: "Giải trình khoản ưu tiên" })
    expect(step.urgentPendingId).toBe("tx-earlier")
  })

  it("picks missing_evidence when no pending items remain and explained disbursements lack visible evidence", () => {
    const step = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        explainedMissingEvidenceCount: 3,
        explainedTotalCount: 5,
      }),
    })

    expect(step.kind).toBe("missing_evidence")
    expect(step.tone).toBe("warning")
    expect(step.badgeLabel).toBe("Thiếu chứng từ")
    expect(step.primary).toEqual({
      href: `/quan-ly/chien-dich/${CAMPAIGN_ID}/giai-ngan?missing=evidence#done-heading`,
      label: "Lọc khoản thiếu chứng từ",
    })
    expect(step.urgentPendingId).toBeNull()
  })

  it("avoids redundant reload when already strictly filtered to ?missing=evidence", () => {
    const step = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        explainedMissingEvidenceCount: 2,
        explainedTotalCount: 4,
      }),
      filters: { missing: "evidence", kind: null, category: null, milestone: null },
    })

    expect(step.kind).toBe("missing_evidence")
    expect(step.primary).toEqual({ href: "#done-heading", label: "Xem khoản thiếu chứng từ" })
  })

  it("surfaces moderation-hidden evidence both when all images were hidden and when another visible image remains", () => {
    // Case A: zero visible images AND moderation-hidden image (including disjoint counts where hidden > missing)
    const both = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({ explainedMissingEvidenceCount: 1, explainedTotalCount: 3 }),
      explained: [explainedTx(["ev-hidden-1"]), explainedTx(["ev-ok-1", "ev-hidden-2"]), explainedTx(["ev-ok-2"])],
      hiddenEvidenceIds: new Set(["ev-hidden-1", "ev-hidden-2"]),
    })
    expect(both.kind).toBe("missing_evidence")
    expect(both.badgeLabel).toBe("Thiếu / bị ẩn chứng từ")
    expect(both.moderationHiddenDisbursementCount).toBe(2)
    expect(both.detail).toContain("1 khoản thiếu chứng từ · 2 khoản có ảnh bị ẩn")
    expect(both.detail).not.toContain("trong đó")
    expect(both.primary.href).toBe(`/quan-ly/chien-dich/${CAMPAIGN_ID}/giai-ngan?missing=evidence#done-heading`)

    // Case B: still has 1 visible image + 1 hidden image (missingEvidenceCount === 0) -> must NOT link to ?missing=evidence (would match 0 rows)
    const hiddenOnly = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({ explainedMissingEvidenceCount: 0, explainedTotalCount: 1 }),
      explained: [explainedTx(["ev-ok", "ev-hidden-2"])],
      hiddenEvidenceIds: new Set(["ev-hidden-2"]),
      filters: { kind: "expense" },
    })
    expect(hiddenOnly.kind).toBe("missing_evidence")
    expect(hiddenOnly.badgeLabel).toBe("Ảnh bị ẩn")
    expect(hiddenOnly.title).toBe("Thay thế ảnh chứng từ đã bị ẩn")
    expect(hiddenOnly.moderationHiddenDisbursementCount).toBe(1)
    expect(hiddenOnly.primary).toEqual({
      href: `/quan-ly/chien-dich/${CAMPAIGN_ID}/giai-ngan#done-heading`,
      label: "Xem khoản có ảnh bị ẩn",
    })
  })

  it("returns all_clear with Decree 93 A4 PDF report CTA for public campaigns and respects #194 bank-returned separation", () => {
    const step = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        explainedTotalCount: 4,
        returnedUnexplainedCount: 2,
      }),
    })

    expect(step.kind).toBe("all_clear")
    expect(step.tone).toBe("brand")
    expect(step.badgeLabel).toBe("Đầy đủ hồ sơ")
    expect(step.title).toBe("Hồ sơ giải ngân đã đầy đủ")
    expect(step.primary).toEqual({
      href: `/chien-dich/${CAMPAIGN_SLUG}/bao-cao`,
      label: "Xem / In báo cáo Nghị định 93 (PDF A4)",
    })
    expect(step.secondary).toEqual({
      href: `/chien-dich/${CAMPAIGN_SLUG}/sao-ke`,
      label: "Xem sao kê công khai",
    })
    expect(step.note).toContain("2 khoản bị ngân hàng trả lại")
  })

  it("omits Decree 93 PDF report CTA on all_clear for non-public campaign statuses", () => {
    const step = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: false,
      health: baseHealth({ explainedTotalCount: 0 }),
    })

    expect(step.kind).toBe("all_clear")
    expect(step.primary).toEqual({
      href: `/quan-ly/chien-dich/${CAMPAIGN_ID}`,
      label: "Quay lại quản lý chiến dịch",
    })
    expect(step.secondary).toBeUndefined()
    expect(step.primary.href).not.toContain("/bao-cao")
    expect(step.detail).not.toContain("Xem / In báo cáo Nghị định 93 (PDF)")
  })

  it("appends '+' suffixes honestly when paginated scans hit the 5,000-row cap", () => {
    const overdue = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        overdueUnexplainedCount: 5_000,
        overdueUnexplainedAmountVnd: 50_000_000,
        pendingUnexplainedCount: 5_000,
        pendingTruncated: true,
      }),
    })
    expect(overdue.title).toContain("5.000+ khoản chi quá hạn")
    expect(overdue.detail.replace(/\u00a0/g, " ")).toContain("50.000.000 ₫+")

    const missing = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        explainedMissingEvidenceCount: 5_000,
        explainedTruncated: true,
      }),
    })
    expect(missing.detail).toContain("5.000+ khoản")
  })

  it("reports missing-evidence and hidden-evidence counts separately in overdue and pending notes when both are non-zero", () => {
    const overdue = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        overdueUnexplainedCount: 1,
        pendingUnexplainedCount: 1,
        explainedMissingEvidenceCount: 2,
      }),
      moderationHiddenDisbursementCount: 3,
    })
    expect(overdue.note).toContain("2 khoản thiếu chứng từ · 3 khoản có ảnh bị ẩn")

    const pending = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        pendingUnexplainedCount: 1,
        explainedMissingEvidenceCount: 2,
      }),
      moderationHiddenDisbursementCount: 3,
    })
    expect(pending.note).toContain("2 khoản thiếu chứng từ · 3 khoản có ảnh bị ẩn")
  })

  it("softens all_clear copy and suggests CSV export when explained or pending scans are truncated, and omits '+' on returnedNote", () => {
    const publicTruncatedExplained = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        explainedTotalCount: 5_000,
        explainedTruncated: true,
        returnedUnexplainedCount: 2,
      }),
    })
    expect(publicTruncatedExplained.kind).toBe("all_clear")
    expect(publicTruncatedExplained.badgeLabel).toBe("Chưa thấy khoản thiếu")
    expect(publicTruncatedExplained.title).toBe("Chưa thấy khoản thiếu trong phạm vi đã tải")
    expect(publicTruncatedExplained.title).not.toContain("đã đầy đủ")
    expect(publicTruncatedExplained.detail).toContain("CSV")
    expect(publicTruncatedExplained.note).toContain("Có 2 khoản bị ngân hàng trả lại")
    expect(publicTruncatedExplained.note).not.toContain("2+")

    const publicTruncatedPendingEmptyExplained = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: true,
      health: baseHealth({
        explainedTotalCount: 0,
        pendingTruncated: true,
        returnedUnexplainedCount: 3,
      }),
    })
    expect(publicTruncatedPendingEmptyExplained.kind).toBe("all_clear")
    expect(publicTruncatedPendingEmptyExplained.badgeLabel).toBe("Chưa thấy khoản thiếu")
    expect(publicTruncatedPendingEmptyExplained.title).toBe("Chưa thấy khoản thiếu trong phạm vi đã tải")
    expect(publicTruncatedPendingEmptyExplained.detail).toContain("CSV")
    expect(publicTruncatedPendingEmptyExplained.note).toContain("Có 3 khoản bị ngân hàng trả lại")
    expect(publicTruncatedPendingEmptyExplained.note).not.toContain("3+")

    const draftTruncatedPending = computeDisbursementNextStep({
      campaignId: CAMPAIGN_ID,
      campaignSlug: CAMPAIGN_SLUG,
      isPublic: false,
      health: baseHealth({
        explainedTotalCount: 0,
        pendingTruncated: true,
        returnedUnexplainedCount: 4,
      }),
    })
    expect(draftTruncatedPending.kind).toBe("all_clear")
    expect(draftTruncatedPending.badgeLabel).toBe("Chưa thấy khoản thiếu")
    expect(draftTruncatedPending.title).toBe("Chưa thấy khoản thiếu trong phạm vi đã tải")
    expect(draftTruncatedPending.detail).toContain("CSV")
    expect(draftTruncatedPending.note).toContain("Có 4 khoản bị ngân hàng trả lại")
    expect(draftTruncatedPending.note).not.toContain("4+")
  })
})
