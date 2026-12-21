import { formatVnd } from "./format"
import { statementHref } from "./statement"
import { formatBigIntVnd, tryToBigIntVnd, type MoneyAmountInput } from "./unmatched-assistant"
import {
  UNMATCHED_WORKBENCH_MAX_ROWS,
  unmatchedWorkbenchHref,
  type UnmatchedHealthSummary,
  type UnmatchedWorkbenchFilters,
} from "./unmatched-workbench"

/**
 * Pure priority engine for the Organizer Unmatched Reconciliation Workbench's top
 * "Việc cần làm ngay" Next-Step Priority Card (DOS/Give#1073, UX Wave 5A).
 *
 * Priority order (preserving #196/#199/#264/Decree 13 & zero auto-matching invariants):
 * 1. `batch_ready` — >= 1 high-confidence batch-eligible transactions ready for explicit
 *    ModalDialog confirmation in `#smart-reconcile`.
 * 2. `returned_review` — >= 1 admin-returned explanations needing manual re-matching
 *    (navigates to `?filter=returned#unmatched-heading`; never surfaces private return reason).
 * 3. `manual_pending` — >= 1 remaining unmatched transactions requiring manual matching
 *    (or blocked owner-mismatch review) in `#unmatched-heading`.
 * 4. `all_clear` — 0 unmatched transactions; promotes next workflow CTA to
 *    `/quan-ly/chien-dich/[id]/giai-ngan` (and public `/sao-ke` when live/public),
 *    softening certainty wording whenever `isTruncated` is true.
 */

const COUNT = new Intl.NumberFormat("vi-VN")

export type UnmatchedNextStepKind = "batch_ready" | "returned_review" | "manual_pending" | "all_clear"

export type UnmatchedNextStepTone = "brand" | "warning"

export interface UnmatchedNextStepAction {
  href: string
  label: string
}

export interface UnmatchedNextStep {
  kind: UnmatchedNextStepKind
  tone: UnmatchedNextStepTone
  badgeLabel: string
  title: string
  detail: string
  /** Optional concise secondary note (follow-up queues, collisions, blocked items, or truncation). */
  note?: string
  primary: UnmatchedNextStepAction
  secondary?: UnmatchedNextStepAction
}

export type UnmatchedNextStepHealthInput = Pick<
  UnmatchedHealthSummary,
  | "unmatchedCount"
  | "unmatchedAmountVnd"
  | "suggestedReadyCount"
  | "afterCloseCount"
  | "returnedCount"
  | "returnedAmountVnd"
  | "blockedCount"
  | "isTruncated"
  | "maxRows"
  | "totalsSource"
>

export interface ComputeUnmatchedNextStepInput {
  campaignId: string
  campaignSlug: string
  isPublic: boolean
  health: UnmatchedNextStepHealthInput
  /** Count of non-blocked, non-colliding high-confidence items eligible for SmartReconcileQueue. */
  batchEligibleCount: number
  /** Exact BigInt or integer VND sum of batch-eligible items (optional). */
  batchEligibleAmountVnd?: MoneyAmountInput | null
  /** Count of non-blocked transactions with 1-to-1 top-candidate collisions (optional). */
  collisionCount?: number
  /** Count of non-blocked transactions belonging to detected split-payment clusters (optional). */
  splitClusterCount?: number
  /** Count of admin-returned explanations that are simultaneously `matchBlocked` (optional). */
  blockedReturnedCount?: number
  /** Active URL workbench filters (avoids redundant reloads when already strictly filtered). */
  filters?: Partial<UnmatchedWorkbenchFilters>
}

function safeCount(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.trunc(value)
}

function safePositiveBigInt(value: MoneyAmountInput | null | undefined): bigint {
  if (value === null || value === undefined) return 0n
  const parsed = tryToBigIntVnd(value)
  return parsed !== null && parsed > 0n ? parsed : 0n
}

function isStrictReturnedFilter(filters?: Partial<UnmatchedWorkbenchFilters>): boolean {
  if (!filters) return false
  return filters.filter === "returned" && !filters.q?.trim()
}

function isStrictSuggestedFilter(filters?: Partial<UnmatchedWorkbenchFilters>): boolean {
  if (!filters) return false
  return filters.filter === "suggested" && !filters.q?.trim()
}

/** Computes the single highest-priority next step for the organizer's unmatched workbench. */
export function computeUnmatchedNextStep({
  campaignId,
  campaignSlug,
  isPublic,
  health,
  batchEligibleCount,
  batchEligibleAmountVnd,
  collisionCount = 0,
  splitClusterCount = 0,
  blockedReturnedCount = 0,
  filters,
}: ComputeUnmatchedNextStepInput): UnmatchedNextStep {
  const safeBatchCount = safeCount(batchEligibleCount)
  const safeBatchAmount = safePositiveBigInt(batchEligibleAmountVnd)
  const safeReturnedCount = safeCount(health.returnedCount)
  const safeReturnedAmount = safeCount(health.returnedAmountVnd)
  const safeUnmatchedCount = safeCount(health.unmatchedCount)
  const safeUnmatchedAmount = safeCount(health.unmatchedAmountVnd)
  const safeSuggestedReadyCount = safeCount(health.suggestedReadyCount)
  const safeAfterCloseCount = safeCount(health.afterCloseCount)
  const safeBlockedCount = safeCount(health.blockedCount)
  const safeCollisionCount = safeCount(collisionCount)
  const safeSplitClusterCount = safeCount(splitClusterCount)
  const inferredBlockedReturned =
    safeUnmatchedCount > 0 && safeBlockedCount >= safeUnmatchedCount ? safeReturnedCount : 0
  const safeBlockedReturnedCount = Math.min(
    safeReturnedCount,
    safeBlockedCount,
    Math.max(safeCount(blockedReturnedCount), inferredBlockedReturned)
  )
  const actionableReturnedCount = Math.max(0, safeReturnedCount - safeBlockedReturnedCount)
  const maxRows = safeCount(health.maxRows) || UNMATCHED_WORKBENCH_MAX_ROWS

  const isTruncated = Boolean(health.isTruncated)
  const plus = isTruncated ? "+" : ""
  const totalAmountPlus = isTruncated && health.totalsSource === "computed" ? "+" : ""
  const sortParam = filters?.sort ? { sort: filters.sort } : {}
  const hasNarrowingFilter = Boolean((filters?.filter && filters.filter !== "all") || filters?.q?.trim())

  const returnedFilterHref = isStrictReturnedFilter(filters)
    ? "#unmatched-heading"
    : `${unmatchedWorkbenchHref(campaignId, { ...sortParam, filter: "returned" })}#unmatched-heading`
  const clearNarrowingHref = hasNarrowingFilter
    ? `${unmatchedWorkbenchHref(campaignId, sortParam)}#unmatched-heading`
    : "#unmatched-heading"

  const blockedReturnedSuffix =
    safeBlockedReturnedCount > 0
      ? ` (gồm ${COUNT.format(safeBlockedReturnedCount)}${plus} khoản giải trình bị đưa về)`
      : ""

  if (safeBatchCount > 0) {
    const amountSuffix = safeBatchAmount > 0n ? ` (tổng ${formatBigIntVnd(safeBatchAmount)}${plus})` : ""
    const noteParts: string[] = []
    if (actionableReturnedCount > 0) {
      noteParts.push(`${COUNT.format(actionableReturnedCount)}${plus} khoản giải trình bị đưa về cần khớp lại`)
    }
    if (safeCollisionCount > 0) {
      noteParts.push(`${COUNT.format(safeCollisionCount)}${plus} khoản có xung đột gợi ý 1-1 cần đối chiếu riêng`)
    }
    if (safeBlockedCount > 0) {
      noteParts.push(`${COUNT.format(safeBlockedCount)}${plus} khoản bị chặn khớp${blockedReturnedSuffix}`)
    }

    return {
      kind: "batch_ready",
      tone: "brand",
      badgeLabel: "Sẵn sàng khớp nhanh",
      title: `Khớp nhanh ${COUNT.format(safeBatchCount)}${plus} giao dịch có độ tin cậy cao`,
      detail: `Có ${COUNT.format(safeBatchCount)}${plus} giao dịch${amountSuffix} khớp chính xác số tiền, độ tin cậy cao và không xung đột. Chọn trong hàng đợi thông minh bên dưới rồi xác nhận trong hộp thoại kiểm tra — hệ thống không tự động khớp.`,
      ...(noteParts.length > 0 ? { note: noteParts.join(" · ") } : {}),
      primary: { href: "#smart-reconcile", label: "Mở hàng đợi khớp nhanh" },
      ...(actionableReturnedCount > 0
        ? {
            secondary: {
              href: returnedFilterHref,
              label: isStrictReturnedFilter(filters)
                ? "Xem khoản bị đưa về"
                : `Lọc ${COUNT.format(actionableReturnedCount)}${plus} khoản bị đưa về`,
            },
          }
        : {}),
    }
  }

  if (actionableReturnedCount > 0) {
    const amountSuffix =
      safeReturnedAmount > 0 && safeBlockedReturnedCount === 0 ? ` (tổng ${formatVnd(safeReturnedAmount)}${plus})` : ""
    const otherUnmatchedCount = Math.max(0, safeUnmatchedCount - safeReturnedCount)
    const noteParts: string[] = []
    if (otherUnmatchedCount > 0) {
      noteParts.push(`Còn ${COUNT.format(otherUnmatchedCount)}${plus} khoản chờ khớp khác`)
    }
    if (safeBlockedCount > 0) {
      noteParts.push(`${COUNT.format(safeBlockedCount)}${plus} khoản bị chặn khớp${blockedReturnedSuffix}`)
    }

    const alreadyFiltered = isStrictReturnedFilter(filters)
    return {
      kind: "returned_review",
      tone: "warning",
      badgeLabel: "Cần khớp lại",
      title: `Khớp lại ${COUNT.format(actionableReturnedCount)}${plus} khoản giải trình bị đưa về`,
      detail: `Có ${COUNT.format(actionableReturnedCount)}${plus} khoản${amountSuffix} từng được giải trình nhầm và đã được quản trị viên đưa về chưa khớp. Hãy đối chiếu và gắn đúng lượt ủng hộ; các khoản này không thể giải trình lại là không phải tiền ủng hộ.`,
      ...(noteParts.length > 0 ? { note: noteParts.join(" · ") } : {}),
      primary: {
        href: returnedFilterHref,
        label: alreadyFiltered ? "Xem khoản bị đưa về" : "Lọc khoản bị đưa về",
      },
    }
  }

  if (safeUnmatchedCount > 0) {
    const amountSuffix = safeUnmatchedAmount > 0 ? ` (tổng ${formatVnd(safeUnmatchedAmount)}${totalAmountPlus})` : ""
    const actionableCount = Math.max(0, safeUnmatchedCount - safeBlockedCount)

    if (actionableCount === 0 && safeBlockedCount > 0) {
      return {
        kind: "manual_pending",
        tone: "warning",
        badgeLabel: "Bị chặn khớp",
        title: `Kiểm tra ${COUNT.format(safeBlockedCount)}${plus} khoản đang bị chặn khớp`,
        detail: `Hiện có ${COUNT.format(safeBlockedCount)}${plus} giao dịch${amountSuffix} chưa thể khớp tay trực tiếp vì tài khoản nhận không trùng chủ chiến dịch. Xem hướng dẫn trên từng thẻ bên dưới để liên hệ Give hỗ trợ.`,
        ...(safeReturnedCount > 0
          ? { note: `Trong đó có ${COUNT.format(safeReturnedCount)}${plus} khoản giải trình bị đưa về.` }
          : {}),
        primary: {
          href: clearNarrowingHref,
          label: hasNarrowingFilter ? "Xem tất cả giao dịch chờ khớp" : "Xem giao dịch bên dưới",
        },
      }
    }

    const noteParts: string[] = []
    if (safeCollisionCount > 0) {
      noteParts.push(`${COUNT.format(safeCollisionCount)}${plus} khoản có xung đột gợi ý 1-1`)
    }
    if (safeSplitClusterCount > 0) {
      noteParts.push(`${COUNT.format(safeSplitClusterCount)}${plus} khoản thuộc cụm chuyển tách nhỏ`)
    }
    if (safeAfterCloseCount > 0) {
      noteParts.push(`${COUNT.format(safeAfterCloseCount)}${plus} khoản tiền vào sau khi đóng`)
    }
    if (safeBlockedCount > 0) {
      noteParts.push(`${COUNT.format(safeBlockedCount)}${plus} khoản bị chặn khớp${blockedReturnedSuffix}`)
    }

    return {
      kind: "manual_pending",
      tone: "warning",
      badgeLabel: safeSuggestedReadyCount > 0 ? "Cần đối chiếu" : "Chờ khớp thủ công",
      title: `Đối chiếu thủ công ${COUNT.format(safeUnmatchedCount)}${plus} giao dịch chưa khớp`,
      detail:
        safeSuggestedReadyCount > 0
          ? `Có ${COUNT.format(safeUnmatchedCount)}${plus} khoản${amountSuffix} chưa đủ điều kiện khớp hàng loạt (trong đó ${COUNT.format(safeSuggestedReadyCount)}${plus} khoản có gợi ý độ tin cậy cao cần kiểm tra riêng). Đối chiếu từng thẻ bên dưới rồi xác nhận khớp.`
          : `Có ${COUNT.format(safeUnmatchedCount)}${plus} khoản${amountSuffix} thiếu mã ủng hộ hợp lệ cần bạn chọn lượt ủng hộ hoặc nhập mã GV thủ công ở danh sách bên dưới.`,
      ...(noteParts.length > 0 ? { note: noteParts.join(" · ") } : {}),
      primary: {
        href: clearNarrowingHref,
        label: hasNarrowingFilter ? "Xem tất cả giao dịch chờ khớp" : "Xem danh sách chờ khớp",
      },
      ...(safeSuggestedReadyCount > 0 && !isStrictSuggestedFilter(filters)
        ? {
            secondary: {
              href: `${unmatchedWorkbenchHref(campaignId, { ...sortParam, filter: "suggested" })}#unmatched-heading`,
              label: "Lọc khoản có gợi ý cao",
            },
          }
        : {}),
    }
  }

  const disbursementsHref = `/quan-ly/chien-dich/${campaignId}/giai-ngan`
  const secondaryAction: UnmatchedNextStepAction =
    isPublic && campaignSlug
      ? { href: statementHref(campaignSlug, "all"), label: "Xem sao kê công khai" }
      : { href: `/quan-ly/chien-dich/${campaignId}`, label: "Quay lại quản lý chiến dịch" }

  if (isTruncated) {
    return {
      kind: "all_clear",
      tone: "brand",
      badgeLabel: "Trong phạm vi đã tải",
      title: "Chưa ghi nhận giao dịch chờ khớp trong phạm vi đã tải",
      detail: `Trong giới hạn ${COUNT.format(maxRows)} giao dịch gần nhất đã kiểm tra, chưa thấy khoản tiền vào nào cần khớp thêm. Bạn có thể chuyển sang giải trình khoản chi hoặc tải CSV kiểm toán để rà soát kỹ hơn.`,
      note: "Kết quả chỉ phản ánh phạm vi giao dịch đã tải, chưa đại diện toàn bộ lịch sử nếu chiến dịch có lượng giao dịch lớn.",
      primary: { href: disbursementsHref, label: "Sang giải trình khoản chi" },
      secondary: secondaryAction,
    }
  }

  return {
    kind: "all_clear",
    tone: "brand",
    badgeLabel: "Đã đối soát xong",
    title: "Không còn giao dịch tiền vào chờ khớp",
    detail:
      isPublic && campaignSlug
        ? "Mọi khoản tiền vào tài khoản nhận đều đã được đối soát. Bạn có thể chuyển sang giải trình khoản chi hoặc xem lại sao kê công khai của chiến dịch."
        : "Mọi khoản tiền vào tài khoản nhận đều đã được đối soát. Bạn có thể chuyển sang giải trình khoản chi hoặc quay lại trang quản lý chiến dịch.",
    primary: { href: disbursementsHref, label: "Sang giải trình khoản chi" },
    secondary: secondaryAction,
  }
}
