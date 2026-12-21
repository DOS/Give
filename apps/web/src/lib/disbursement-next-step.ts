import { campaignReportHref } from "./campaign-dossier"
import {
  disbursementWorkbenchHref,
  hasActiveDisbursementFilters,
  type DisbursementHealthSummary,
  type DisbursementWorkbenchFilters,
} from "./disbursement-workbench"
import { formatVnd } from "./format"
import {
  EXPLAIN_WITHIN_DAYS,
  explanationOverdue,
  statementHref,
  type ExplainedTransaction,
  type OutgoingTransaction,
} from "./statement"

/**
 * Pure priority engine for the Organizer Disbursement Workbench's top
 * "Việc cần làm ngay" Next-Step Priority Card (DOS/Give#1064, UX Wave 4B).
 *
 * Priority order (strictly preserving #194/#195 bank-returned separation):
 * 1. `overdue_unexplained` — pending unexplained transfers older than 7 days (`EXPLAIN_WITHIN_DAYS`).
 * 2. `pending_unexplained` — pending unexplained transfers still within 7 days.
 * 3. `missing_evidence` — explained non-returned disbursements with zero visible evidence
 *    or with at least one moderation-hidden evidence image requiring a redacted upload.
 * 4. `all_clear` — all disbursements explained with visible evidence; promotes the Decree 93
 *    A4 PDF report CTA for public campaigns (and safely falls back for non-public drafts).
 */

const COUNT = new Intl.NumberFormat("vi-VN")

export type DisbursementNextStepKind = "overdue_unexplained" | "pending_unexplained" | "missing_evidence" | "all_clear"

export type DisbursementNextStepTone = "danger" | "warning" | "brand"

export interface DisbursementNextStepAction {
  href: string
  label: string
}

export interface DisbursementNextStep {
  kind: DisbursementNextStepKind
  tone: DisbursementNextStepTone
  badgeLabel: string
  title: string
  detail: string
  /** Optional concise secondary note (follow-up gaps or bank-returned exclusion). */
  note?: string
  primary: DisbursementNextStepAction
  secondary?: DisbursementNextStepAction
  /** Most urgent pending transaction ID when pending rows are supplied, otherwise null. */
  urgentPendingId: string | null
  /** Number of non-returned explained disbursements with >=1 moderation-hidden evidence image. */
  moderationHiddenDisbursementCount: number
}

export type DisbursementNextStepHealthInput = Pick<
  DisbursementHealthSummary,
  | "overdueUnexplainedCount"
  | "overdueUnexplainedAmountVnd"
  | "pendingUnexplainedCount"
  | "pendingUnexplainedAmountVnd"
  | "returnedUnexplainedCount"
  | "explainedMissingEvidenceCount"
  | "explainedTotalCount"
  | "pendingTruncated"
  | "explainedTruncated"
>

export interface ComputeDisbursementNextStepInput {
  campaignId: string
  campaignSlug: string
  isPublic: boolean
  health: DisbursementNextStepHealthInput
  /** Pending unexplained transactions (excluding bank-returned transfers per #194). */
  pending?: readonly Pick<OutgoingTransaction, "id" | "booked_at">[]
  /** Explained transactions used to detect moderation-hidden evidence even when another image remains visible. */
  explained?: readonly Pick<ExplainedTransaction, "disbursement" | "returned">[]
  hiddenEvidenceIds?: ReadonlySet<string>
  /** Optional explicit precomputed count of non-returned explained disbursements with hidden evidence. */
  moderationHiddenDisbursementCount?: number
  /** Active URL workbench filters (avoids redundant reloads when already strictly filtered). */
  filters?: Partial<DisbursementWorkbenchFilters>
  now?: Date
}

function safeCount(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.trunc(value)
}

function parseBookedAtMs(bookedAt: string): number {
  const ms = Date.parse(bookedAt)
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY
}

/**
 * Deterministically orders pending unexplained disbursements by urgency:
 * 1. Overdue (`> EXPLAIN_WITHIN_DAYS`) before within-deadline items.
 * 2. Oldest `booked_at` first (earliest compliance deadline).
 * 3. Stable `id` tiebreaker.
 */
export function sortPendingByUrgency<T extends Pick<OutgoingTransaction, "id" | "booked_at">>(
  pending: readonly T[],
  now: Date = new Date()
): T[] {
  return [...pending].sort((a, b) => {
    const overdueA = explanationOverdue(a.booked_at, now) ? 0 : 1
    const overdueB = explanationOverdue(b.booked_at, now) ? 0 : 1
    if (overdueA !== overdueB) return overdueA - overdueB

    const msA = parseBookedAtMs(a.booked_at)
    const msB = parseBookedAtMs(b.booked_at)
    if (msA !== msB) return msA - msB

    return a.id.localeCompare(b.id)
  })
}

/**
 * Counts non-returned explained disbursements that have at least one evidence
 * image hidden by moderation (preserving #194/#195 returned-transfer separation).
 */
export function countModerationHiddenDisbursements(
  explained: readonly Pick<ExplainedTransaction, "disbursement" | "returned">[],
  hiddenEvidenceIds: ReadonlySet<string>
): number {
  if (hiddenEvidenceIds.size === 0) return 0
  let count = 0
  for (const tx of explained) {
    if (tx.returned !== null) continue
    if (tx.disbursement?.evidence?.some((item) => hiddenEvidenceIds.has(item.id))) {
      count += 1
    }
  }
  return count
}

function isStrictMissingEvidenceFilter(filters?: Partial<DisbursementWorkbenchFilters>): boolean {
  if (!filters) return false
  return filters.missing === "evidence" && !filters.kind && !filters.category && !filters.milestone
}

function hasAnyFilter(filters?: Partial<DisbursementWorkbenchFilters>): boolean {
  if (!filters) return false
  return hasActiveDisbursementFilters({
    kind: filters.kind ?? null,
    category: filters.category ?? null,
    milestone: filters.milestone ?? null,
    missing: filters.missing ?? null,
  })
}

/** Computes the single highest-priority next step for the organizer's disbursement workbench. */
export function computeDisbursementNextStep({
  campaignId,
  campaignSlug,
  isPublic,
  health,
  pending,
  explained,
  hiddenEvidenceIds,
  moderationHiddenDisbursementCount,
  filters,
  now = new Date(),
}: ComputeDisbursementNextStepInput): DisbursementNextStep {
  const overdueCount = safeCount(health.overdueUnexplainedCount)
  const pendingCount = Math.max(overdueCount, safeCount(health.pendingUnexplainedCount))
  const overdueAmount = safeCount(health.overdueUnexplainedAmountVnd)
  const pendingAmount = safeCount(health.pendingUnexplainedAmountVnd)
  const missingEvidenceCount = safeCount(health.explainedMissingEvidenceCount)
  const returnedUnexplainedCount = safeCount(health.returnedUnexplainedCount)
  const explainedTotalCount = safeCount(health.explainedTotalCount)

  const hiddenCount =
    moderationHiddenDisbursementCount !== undefined
      ? safeCount(moderationHiddenDisbursementCount)
      : explained && hiddenEvidenceIds
        ? countModerationHiddenDisbursements(explained, hiddenEvidenceIds)
        : 0

  const orderedPending = pending && pending.length > 0 ? sortPendingByUrgency(pending, now) : []
  const urgentPendingId = orderedPending[0]?.id ?? null

  const pendingPlus = health.pendingTruncated ? "+" : ""
  const explainedPlus = health.explainedTruncated ? "+" : ""

  if (overdueCount > 0) {
    const amountSuffix = overdueAmount > 0 ? ` (tổng ${formatVnd(overdueAmount)}${pendingPlus})` : ""
    const noteParts: string[] = []
    if (pendingCount > overdueCount) {
      noteParts.push(
        `Còn ${COUNT.format(pendingCount - overdueCount)}${pendingPlus} khoản khác trong hạn ${EXPLAIN_WITHIN_DAYS} ngày`
      )
    }
    if (missingEvidenceCount > 0 && hiddenCount > 0) {
      noteParts.push(
        `${COUNT.format(missingEvidenceCount)}${explainedPlus} khoản thiếu chứng từ · ${COUNT.format(hiddenCount)}${explainedPlus} khoản có ảnh bị ẩn`
      )
    } else if (missingEvidenceCount > 0) {
      noteParts.push(`${COUNT.format(missingEvidenceCount)}${explainedPlus} khoản đã giải trình thiếu chứng từ`)
    } else if (hiddenCount > 0) {
      noteParts.push(`${COUNT.format(hiddenCount)}${explainedPlus} khoản có ảnh chứng từ bị ẩn`)
    }

    return {
      kind: "overdue_unexplained",
      tone: "danger",
      badgeLabel: `Quá hạn > ${EXPLAIN_WITHIN_DAYS} ngày`,
      title: `Giải trình ngay ${COUNT.format(overdueCount)}${pendingPlus} khoản chi quá hạn`,
      detail: `Có ${COUNT.format(overdueCount)}${pendingPlus} khoản tiền ra${amountSuffix} đã vượt hạn ${EXPLAIN_WITHIN_DAYS} ngày. Khoản gấp nhất đã mở sẵn bên dưới để bạn hoàn tất ngay.`,
      ...(noteParts.length > 0 ? { note: noteParts.join(" · ") } : {}),
      primary: { href: "#pending-heading", label: "Giải trình khoản quá hạn" },
      urgentPendingId,
      moderationHiddenDisbursementCount: hiddenCount,
    }
  }

  if (pendingCount > 0) {
    const amountSuffix = pendingAmount > 0 ? ` (tổng ${formatVnd(pendingAmount)}${pendingPlus})` : ""
    const guidance =
      pendingCount > 1
        ? "Khoản ưu tiên nhất đã mở sẵn bên dưới, các khoản còn lại có thể mở từng dòng."
        : "Điền mục đích, chọn loại khoản chi và tải ảnh chứng từ bên dưới."
    const note =
      missingEvidenceCount > 0 && hiddenCount > 0
        ? `Ngoài ra còn ${COUNT.format(missingEvidenceCount)}${explainedPlus} khoản thiếu chứng từ · ${COUNT.format(hiddenCount)}${explainedPlus} khoản có ảnh bị ẩn.`
        : missingEvidenceCount > 0
          ? `Ngoài ra còn ${COUNT.format(missingEvidenceCount)}${explainedPlus} khoản đã giải trình đang thiếu ảnh chứng từ.`
          : hiddenCount > 0
            ? `Ngoài ra còn ${COUNT.format(hiddenCount)}${explainedPlus} khoản có ảnh chứng từ bị ẩn cần tải bản đã che thông tin cá nhân.`
            : undefined

    return {
      kind: "pending_unexplained",
      tone: "warning",
      badgeLabel: "Cần giải trình",
      title: `Giải trình ${COUNT.format(pendingCount)}${pendingPlus} khoản chi đang chờ`,
      detail: `Có ${COUNT.format(pendingCount)}${pendingPlus} khoản tiền ra${amountSuffix} đang trong hạn ${EXPLAIN_WITHIN_DAYS} ngày. ${guidance}`,
      ...(note ? { note } : {}),
      primary: { href: "#pending-heading", label: "Giải trình khoản ưu tiên" },
      urgentPendingId,
      moderationHiddenDisbursementCount: hiddenCount,
    }
  }

  if (missingEvidenceCount > 0 || hiddenCount > 0) {
    if (missingEvidenceCount > 0) {
      const alreadyFiltered = isStrictMissingEvidenceFilter(filters)
      const href = alreadyFiltered
        ? "#done-heading"
        : `${disbursementWorkbenchHref(campaignId, { missing: "evidence" })}#done-heading`
      const label = alreadyFiltered ? "Xem khoản thiếu chứng từ" : "Lọc khoản thiếu chứng từ"

      return {
        kind: "missing_evidence",
        tone: "warning",
        badgeLabel: hiddenCount > 0 ? "Thiếu / bị ẩn chứng từ" : "Thiếu chứng từ",
        title: hiddenCount > 0 ? "Bổ sung chứng từ thiếu hoặc bị ẩn" : "Bổ sung ảnh chứng từ còn thiếu",
        detail:
          hiddenCount > 0
            ? `Hiện có ${COUNT.format(missingEvidenceCount)}${explainedPlus} khoản thiếu chứng từ · ${COUNT.format(hiddenCount)}${explainedPlus} khoản có ảnh bị ẩn. Tải hóa đơn hoặc bản đã che kín thông tin cá nhân để hoàn thiện sao kê.`
            : `Có ${COUNT.format(missingEvidenceCount)}${explainedPlus} khoản đã giải trình chưa có ảnh chứng từ hiển thị. Tải lên hóa đơn hoặc biên nhận để sao kê công khai minh bạch hơn.`,
        primary: { href, label },
        urgentPendingId: null,
        moderationHiddenDisbursementCount: hiddenCount,
      }
    }

    const clearFiltersHref = hasAnyFilter(filters)
      ? `${disbursementWorkbenchHref(campaignId)}#done-heading`
      : "#done-heading"

    return {
      kind: "missing_evidence",
      tone: "warning",
      badgeLabel: "Ảnh bị ẩn",
      title: "Thay thế ảnh chứng từ đã bị ẩn",
      detail: `Có ${COUNT.format(hiddenCount)}${explainedPlus} khoản có ảnh chứng từ bị Give ẩn khỏi sao kê do lộ thông tin cá nhân. Hãy rà soát và tải lên bản đã che kín thông tin cá nhân.`,
      primary: { href: clearFiltersHref, label: "Xem khoản có ảnh bị ẩn" },
      urgentPendingId: null,
      moderationHiddenDisbursementCount: hiddenCount,
    }
  }

  const returnedNote =
    returnedUnexplainedCount > 0
      ? `Có ${COUNT.format(returnedUnexplainedCount)} khoản bị ngân hàng trả lại do Give xử lý riêng, không tính vào khoản chưa giải trình.`
      : undefined

  const isTruncated = Boolean(health.explainedTruncated || health.pendingTruncated)

  if (isPublic) {
    return {
      kind: "all_clear",
      tone: "brand",
      badgeLabel: isTruncated ? "Chưa thấy khoản thiếu" : "Đầy đủ hồ sơ",
      title: isTruncated
        ? "Chưa thấy khoản thiếu trong phạm vi đã tải"
        : explainedTotalCount > 0
          ? "Hồ sơ giải ngân đã đầy đủ"
          : "Chưa có khoản chi cần giải trình",
      detail: isTruncated
        ? explainedTotalCount > 0
          ? "Các khoản chi trong phạm vi đã tải đều đã giải trình đúng hạn và có chứng từ hiển thị. Do số lượng giao dịch vượt giới hạn hiển thị, hãy tải CSV kiểm toán và đối chiếu sao kê đầy đủ trước khi xem hoặc in báo cáo Nghị định 93 (PDF A4)."
          : "Trong phạm vi đã tải chưa ghi nhận khoản chi nào cần giải trình hay thiếu chứng từ. Do số lượng giao dịch vượt giới hạn hiển thị, hãy tải CSV kiểm toán và đối chiếu sao kê đầy đủ để rà soát toàn bộ lịch sử."
        : explainedTotalCount > 0
          ? "Mọi khoản chi đều đã giải trình đúng hạn và có chứng từ hiển thị. Bạn có thể xem hoặc in báo cáo Nghị định 93 (PDF A4) để lưu trữ và chia sẻ."
          : "Hiện chưa có khoản chi nào đang chờ giải trình hay thiếu chứng từ. Bạn có thể xem trước báo cáo Nghị định 93 (PDF A4) của chiến dịch.",
      ...(returnedNote ? { note: returnedNote } : {}),
      primary: {
        href: campaignReportHref(campaignSlug),
        label: "Xem / In báo cáo Nghị định 93 (PDF A4)",
      },
      secondary: {
        href: statementHref(campaignSlug, "all"),
        label: "Xem sao kê công khai",
      },
      urgentPendingId: null,
      moderationHiddenDisbursementCount: 0,
    }
  }

  return {
    kind: "all_clear",
    tone: "brand",
    badgeLabel: isTruncated ? "Chưa thấy khoản thiếu" : "Đầy đủ hồ sơ",
    title: isTruncated
      ? "Chưa thấy khoản thiếu trong phạm vi đã tải"
      : explainedTotalCount > 0
        ? "Hồ sơ giải ngân đã đầy đủ"
        : "Chưa có khoản chi cần giải trình",
    detail: isTruncated
      ? "Trong phạm vi đã tải chưa ghi nhận khoản chi quá hạn hoặc thiếu chứng từ. Do số lượng giao dịch vượt giới hạn hiển thị, hãy tải CSV kiểm toán và đối chiếu sao kê ngân hàng để rà soát toàn bộ lịch sử; hồ sơ báo cáo công khai sẽ sẵn sàng ngay khi chiến dịch được mở."
      : "Chưa có khoản chi quá hạn hoặc thiếu chứng từ. Hồ sơ báo cáo công khai sẽ sẵn sàng ngay khi chiến dịch được mở.",
    ...(returnedNote ? { note: returnedNote } : {}),
    primary: {
      href: `/quan-ly/chien-dich/${campaignId}`,
      label: "Quay lại quản lý chiến dịch",
    },
    urgentPendingId: null,
    moderationHiddenDisbursementCount: 0,
  }
}
