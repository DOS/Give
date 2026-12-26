"use client"

import { startTransition, useActionState, useCallback, useId, useMemo, useRef, useState } from "react"

import { ContactText } from "@/components/ContactText"
import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Checkbox } from "@/components/ui/Checkbox"
import { ModalDialog } from "@/components/ui/ModalDialog"
import { MachineId, RefCode } from "@/components/ui/RefCode"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { toast } from "@/components/ui/Toast"
import {
  formatBigIntVnd,
  SMART_CONFIDENCE_LABELS,
  SMART_MATCH_REASON_LABELS,
  tryToBigIntVnd,
  type SerializedSmartUnmatchedItem,
} from "@/lib/unmatched-assistant"
import { MAX_BATCH_MATCH_SIZE } from "@/lib/unmatched-candidates"

import type { BatchMatchState } from "./batch-actions"

const COUNT = new Intl.NumberFormat("vi-VN")

const BATCH_AUDIT_NOTICE =
  "Thao tác này ghi nhận nhật ký kiểm toán và không thể hoàn tác. Tổng số tiền đã thanh toán của chiến dịch không thay đổi."

export interface SmartReconcileQueueProps {
  campaignId: string
  items: SerializedSmartUnmatchedItem[]
  /** Number of unmatched transactions with 1-to-1 candidate collisions in the batch. */
  batchCollisionCount?: number
  /** Number of unmatched transactions belonging to detected split-payment clusters. */
  splitClusterCount?: number
  /** Bound server action (`batchMatchTransactions.bind(null, campaignId)`). */
  action: (prevState: BatchMatchState, formData: FormData) => Promise<BatchMatchState>
}

function donorDisplayName(name: string | null, isAnonymous: boolean): string {
  if (name) return name
  return isAnonymous ? "Ẩn danh" : "Không ghi tên"
}

function safeBigIntFromStr(value: string | null | undefined): bigint {
  const parsed = tryToBigIntVnd(value)
  return parsed !== null && parsed > 0n ? parsed : 0n
}

/**
 * Smart Reconciliation Queue for `/quan-ly/chien-dich/[id]/chua-khop` (DOS/Give#688).
 *
 * Security, privacy, and money invariants:
 * - Receives exclusively RSC-safe serialized DTOs (zero `BigInt` props).
 * - Only `batchEligible`, non-blocked, non-colliding high-confidence items can be
 *   selected; selection is strictly capped at `MAX_BATCH_MATCH_SIZE` (20).
 * - Renders bank memos exclusively through Decree 13 `redactedMemo.maskedDescription`.
 * - Sums selected VND amounts strictly in `BigInt` (zero floating-point drift).
 * - Never auto-commits money: requires explicit confirmation inside a Radix
 *   `ModalDialog` submitting `confirmed="true"` to `batchMatchTransactions`.
 */
export function SmartReconcileQueue({
  campaignId,
  items,
  batchCollisionCount,
  splitClusterCount,
  action,
}: SmartReconcileQueueProps) {
  const headingId = useId()
  const modalTitleId = useId()
  const confirmTriggerRef = useRef<HTMLButtonElement>(null)

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set())
  const [confirmOpen, setConfirmOpen] = useState(false)

  const wrappedAction = useCallback(
    async (prevState: BatchMatchState, formData: FormData): Promise<BatchMatchState> => {
      const result = await action(prevState, formData)
      if (result) {
        setConfirmOpen(false)
        const settledIds = new Set(
          result.outcomes
            .filter((o) => o.status === "matched" || o.status === "already_matched")
            .map((o) => o.bankTransactionId.toLowerCase())
        )
        if (settledIds.size > 0) {
          setSelectedIds((prev) => {
            const next = new Set<string>()
            for (const id of prev) {
              if (!settledIds.has(id.toLowerCase())) next.add(id)
            }
            return next
          })
        }
        toast({
          title: result.message,
          tone: result.ok ? "success" : "danger",
        })
      }
      return result
    },
    [action]
  )

  const [actionState, formAction, pending] = useActionState<BatchMatchState, FormData>(wrappedAction, null)

  const allEligibleRows = useMemo(
    () =>
      items.filter(
        (item) =>
          item.batchEligible &&
          item.matchBlocked === null &&
          item.candidateCollision === null &&
          item.topSuggestion !== null &&
          item.txAmountVndStr !== null
      ),
    [items]
  )

  const visibleRows = useMemo(
    () => allEligibleRows.filter((item) => !dismissedIds.has(item.transactionId)),
    [allEligibleRows, dismissedIds]
  )

  const selectedRows = useMemo(
    () => visibleRows.filter((item) => selectedIds.has(item.transactionId)).slice(0, MAX_BATCH_MATCH_SIZE),
    [visibleRows, selectedIds]
  )

  const selectedRowIdSet = useMemo(() => new Set(selectedRows.map((item) => item.transactionId)), [selectedRows])

  const selectedTotalVnd = useMemo(() => {
    let sum = 0n
    for (const row of selectedRows) {
      sum += safeBigIntFromStr(row.txAmountVndStr)
    }
    return sum
  }, [selectedRows])

  const serializedPairs = useMemo(
    () =>
      JSON.stringify(
        selectedRows.map((row) => ({
          bankTransactionId: row.transactionId,
          contributionId: row.topSuggestion!.contributionId,
        }))
      ),
    [selectedRows]
  )

  const resolvedCollisionCount =
    batchCollisionCount ?? items.filter((item) => item.candidateCollision !== null && item.matchBlocked === null).length
  const resolvedSplitClusterCount =
    splitClusterCount ??
    items.filter((item) => item.matchBlocked === null && Boolean(item.topSuggestion?.splitCluster)).length

  if (
    allEligibleRows.length === 0 &&
    resolvedCollisionCount === 0 &&
    resolvedSplitClusterCount === 0 &&
    actionState === null
  ) {
    return null
  }

  const maxSelectableCount = Math.min(visibleRows.length, MAX_BATCH_MATCH_SIZE)
  const allSelectableSelected = maxSelectableCount > 0 && selectedRows.length === maxSelectableCount
  const someSelected = selectedRows.length > 0 && !allSelectableSelected
  const capReached = selectedRows.length >= MAX_BATCH_MATCH_SIZE
  const dismissedCount = allEligibleRows.length - visibleRows.length

  const handleToggleRow = (transactionId: string, nextChecked: boolean) => {
    setSelectedIds((prev) => {
      const visibleIdSet = new Set(visibleRows.map((row) => row.transactionId))
      const next = new Set<string>()
      for (const id of prev) {
        if (visibleIdSet.has(id)) next.add(id)
      }
      if (nextChecked) {
        if (next.size >= MAX_BATCH_MATCH_SIZE) return next
        next.add(transactionId)
      } else {
        next.delete(transactionId)
      }
      return next
    })
  }

  const handleSelectAll = () => {
    setSelectedIds(new Set(visibleRows.slice(0, MAX_BATCH_MATCH_SIZE).map((row) => row.transactionId)))
  }

  const handleDeselectAll = () => {
    setSelectedIds(new Set())
  }

  const handleDismissRow = (transactionId: string) => {
    setDismissedIds((prev) => {
      const next = new Set(prev)
      next.add(transactionId)
      return next
    })
    setSelectedIds((prev) => {
      if (!prev.has(transactionId)) return prev
      const next = new Set(prev)
      next.delete(transactionId)
      return next
    })
  }

  const handleRestoreDismissed = () => {
    setDismissedIds(new Set())
  }

  const nonMatchedOutcomes = actionState?.outcomes.filter((o) => o.status !== "matched") ?? []
  const matchedTotalVnd = actionState ? safeBigIntFromStr(actionState.totalMatchedVnd) : 0n
  const feedbackTone = !actionState
    ? "neutral"
    : !actionState.ok
      ? "danger"
      : actionState.failedCount > 0 || actionState.skippedCount > 0
        ? "warning"
        : "success"

  return (
    <section
      id="smart-reconcile"
      aria-labelledby={headingId}
      data-smart-reconcile-queue="true"
      data-campaign-id={campaignId}
      className="min-w-0 scroll-mt-24 space-y-6 card p-4 sm:p-6"
    >
      <div className="space-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h2 id={headingId} className="text-h2 text-balance text-fg">
            Hàng đợi khớp nhanh thông minh
          </h2>
          {visibleRows.length > 0 && (
            <Badge tone="brand" wrap className="tabular-nums">
              {COUNT.format(visibleRows.length)} gợi ý rõ ràng
            </Badge>
          )}
        </div>
        <p className="max-w-[68ch] text-sm text-muted">
          Chỉ hiển thị các giao dịch khớp chính xác số tiền, độ tin cậy cao và không có xung đột. Hệ thống không tự động
          khớp — bạn cần chọn và xác nhận trong hộp thoại kiểm tra (tối đa {MAX_BATCH_MATCH_SIZE} giao dịch mỗi đợt).
        </p>
      </div>

      {actionState && (
        <Callout
          tone={feedbackTone}
          role={actionState.ok ? "status" : "alert"}
          data-batch-feedback="true"
          title={actionState.ok ? "Kết quả khớp hàng loạt" : "Không thể hoàn tất đợt khớp hàng loạt"}
        >
          <p className="text-sm text-fg">
            <ContactText text={actionState.message} />
          </p>
          <p className="text-sm text-muted tabular-nums">
            Đã khớp: {COUNT.format(actionState.matchedCount)}
            {actionState.alreadyMatchedCount > 0
              ? ` · Đã khớp từ trước: ${COUNT.format(actionState.alreadyMatchedCount)}`
              : ""}
            {actionState.skippedCount > 0 ? ` · Bỏ qua: ${COUNT.format(actionState.skippedCount)}` : ""}
            {actionState.failedCount > 0 ? ` · Lỗi: ${COUNT.format(actionState.failedCount)}` : ""}
            {actionState.matchedCount > 0 ? ` · Tổng khớp: ${formatBigIntVnd(matchedTotalVnd)}` : ""}
          </p>
          {actionState.paidUnchanged === true && (
            <p className="text-sm text-fg">
              Xác nhận đối soát: Tổng số tiền đã thanh toán của chiến dịch không thay đổi.
            </p>
          )}
          {actionState.paidUnchanged === false && (
            <p className="text-sm text-warning">
              Lưu ý: Tổng đã thanh toán thay đổi trong lúc khớp do có giao dịch khác vừa được ghi nhận cùng lúc.
            </p>
          )}
          {nonMatchedOutcomes.length > 0 && (
            <ul className="space-y-1 border-t border-border pt-2 text-sm text-fg">
              {nonMatchedOutcomes.map((outcome) => {
                const outcomeCode = outcome.referenceCode?.trim() ?? ""
                return (
                  <li key={`${outcome.bankTransactionId}-${outcome.contributionId}`}>
                    {outcomeCode.length > 0 ? (
                      <>
                        <RefCode>{outcomeCode}</RefCode>:{" "}
                      </>
                    ) : null}
                    <ContactText text={outcome.message} />
                  </li>
                )
              })}
            </ul>
          )}
        </Callout>
      )}

      {resolvedCollisionCount > 0 && (
        <Callout tone="warning" data-queue-collision-alert="true" title="Phát hiện xung đột gợi ý 1-1">
          <p className="text-sm tabular-nums">
            Có {COUNT.format(resolvedCollisionCount)} giao dịch đang cùng trùng gợi ý lượt ủng hộ. Các giao dịch này đã
            được loại khỏi hàng đợi khớp hàng loạt — hãy đối chiếu kỹ từng giao dịch trong danh sách bên dưới.
          </p>
        </Callout>
      )}

      {resolvedSplitClusterCount > 0 && (
        <Callout tone="info" data-queue-split-alert="true" title="Phát hiện cụm giao dịch tách khoản">
          <p className="text-sm tabular-nums">
            Có {COUNT.format(resolvedSplitClusterCount)} giao dịch thuộc cụm chuyển khoản tách nhỏ cộng đúng số tiền còn
            chờ. Các giao dịch tách khoản không đưa vào khớp hàng loạt — hãy kiểm tra chi tiết ở danh sách bên dưới.
          </p>
        </Callout>
      )}

      {allEligibleRows.length > 0 && (
        <div className="space-y-4 border-t border-border pt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {visibleRows.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    disabled={allSelectableSelected || pending}
                    className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11 tabular-nums" })}
                  >
                    Chọn tất cả ({maxSelectableCount})
                  </button>
                  <button
                    type="button"
                    onClick={handleDeselectAll}
                    disabled={selectedRows.length === 0 || pending}
                    className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
                  >
                    Bỏ chọn tất cả
                  </button>
                </>
              )}
              {dismissedCount > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreDismissed}
                  disabled={pending}
                  className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 tabular-nums" })}
                >
                  Khôi phục {COUNT.format(dismissedCount)} gợi ý đã ẩn
                </button>
              )}
            </div>

            {visibleRows.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-muted tabular-nums" data-selected-summary="true">
                  Đã chọn {COUNT.format(selectedRows.length)}/{MAX_BATCH_MATCH_SIZE} · Tổng{" "}
                  <strong className="font-semibold text-fg">{formatBigIntVnd(selectedTotalVnd)}</strong>
                </p>
                <button
                  ref={confirmTriggerRef}
                  type="button"
                  disabled={selectedRows.length === 0 || pending}
                  onClick={() => setConfirmOpen(true)}
                  className={buttonClass({ variant: "primary", className: "tabular-nums" })}
                >
                  Xác nhận khớp hàng loạt ({selectedRows.length})…
                </button>
              </div>
            )}
          </div>

          {capReached && visibleRows.length > MAX_BATCH_MATCH_SIZE && (
            <p className="text-sm text-warning tabular-nums">
              Đã đạt giới hạn tối đa {MAX_BATCH_MATCH_SIZE} giao dịch cho mỗi đợt khớp hàng loạt. Hãy xác nhận đợt này
              trước khi chọn tiếp.
            </p>
          )}

          {visibleRows.length === 0 ? (
            <div className="rounded-md bg-surface p-4 text-sm text-muted">
              Bạn đã tạm ẩn toàn bộ gợi ý trong hàng đợi khớp nhanh của phiên này. Bấm &quot;Khôi phục{" "}
              {COUNT.format(dismissedCount)} gợi ý đã ẩn&quot; để hiển thị lại, hoặc đối chiếu trực tiếp ở danh sách bên
              dưới.
            </div>
          ) : (
            <Table regionLabel="Hàng đợi gợi ý khớp nhanh giao dịch chưa khớp" scrollHint>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">
                    <Checkbox
                      checked={allSelectableSelected ? true : someSelected ? "indeterminate" : false}
                      disabled={pending}
                      onCheckedChange={(checked) => {
                        if (checked === true) {
                          handleSelectAll()
                        } else {
                          handleDeselectAll()
                        }
                      }}
                      aria-label={
                        allSelectableSelected
                          ? "Bỏ chọn tất cả giao dịch trong hàng đợi"
                          : `Chọn tối đa ${maxSelectableCount} giao dịch trong hàng đợi`
                      }
                    />
                  </TableHead>
                  <TableHead>Nội dung chuyển khoản</TableHead>
                  <TableHead numeric>Số tiền</TableHead>
                  <TableHead>Lượt ủng hộ &amp; tín hiệu khớp</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row) => {
                  const suggestion = row.topSuggestion!
                  const isSelected = selectedRowIdSet.has(row.transactionId)
                  const rowDisabled = pending || (!isSelected && capReached)
                  const amountBigInt = safeBigIntFromStr(row.txAmountVndStr)
                  const name = donorDisplayName(suggestion.candidateName, suggestion.candidateIsAnonymous)
                  const trimmedCode = suggestion.referenceCode.trim()
                  const displayCode = trimmedCode || suggestion.referenceCode

                  return (
                    <TableRow
                      key={row.transactionId}
                      data-queue-tx={row.transactionId}
                      data-state={isSelected ? "selected" : undefined}
                    >
                      <TableCell>
                        <Checkbox
                          checked={isSelected}
                          disabled={rowDisabled}
                          onCheckedChange={(checked) => handleToggleRow(row.transactionId, checked === true)}
                          aria-label={`Chọn giao dịch ${formatBigIntVnd(amountBigInt)} khớp với ${displayCode}`}
                        />
                      </TableCell>
                      <TableCell className="min-w-48">
                        <div className="min-w-0 space-y-2">
                          <p className="text-fg">
                            {row.redactedMemo.maskedDescription ? (
                              <MachineId>{row.redactedMemo.maskedDescription}</MachineId>
                            ) : (
                              "—"
                            )}
                          </p>
                          {row.redactedMemo.hasRedactions && (
                            <Badge tone="neutral" wrap data-pii-masked="true">
                              Đã ẩn thông tin nhạy cảm theo NĐ13
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell numeric className="whitespace-nowrap">
                        <span className="font-semibold text-primary tabular-nums">
                          +{formatBigIntVnd(amountBigInt)}
                        </span>
                      </TableCell>
                      <TableCell className="min-w-56">
                        <div className="min-w-0 space-y-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <RefCode>{displayCode}</RefCode>
                            {trimmedCode.length > 0 && (
                              <CopyButton
                                value={trimmedCode}
                                label="Sao chép"
                                name={`mã gợi ý ${trimmedCode}`}
                                className="min-h-11 px-3 text-sm print:hidden"
                              />
                            )}
                            <Badge tone="brand" wrap>
                              {SMART_CONFIDENCE_LABELS[suggestion.confidence]}
                            </Badge>
                          </div>
                          <p className="text-sm break-words text-fg">{name}</p>
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            {suggestion.reasons.map((reason) => (
                              <Badge key={reason} tone="info" wrap>
                                {SMART_MATCH_REASON_LABELS[reason]}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleDismissRow(row.transactionId)}
                          disabled={pending}
                          className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
                          aria-label={`Bỏ qua gợi ý ${displayCode}`}
                        >
                          Bỏ qua gợi ý
                        </button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </div>
      )}

      <ModalDialog
        open={confirmOpen}
        onClose={() => {
          if (!pending) setConfirmOpen(false)
        }}
        titleId={modalTitleId}
        title={`Xác nhận khớp hàng loạt (${selectedRows.length} giao dịch)`}
        returnFocusRef={confirmTriggerRef}
      >
        <div className="mt-4 space-y-4">
          <p className="text-sm text-muted">
            Kiểm tra lại từng cặp giao dịch trước khi xác nhận. Mỗi giao dịch chỉ được khớp một lần.
          </p>

          <ul
            data-batch-confirm-list="true"
            className="max-h-64 divide-y divide-border overflow-y-auto border-y border-border"
          >
            {selectedRows.map((row) => {
              const suggestion = row.topSuggestion!
              const amountBigInt = safeBigIntFromStr(row.txAmountVndStr)
              const name = donorDisplayName(suggestion.candidateName, suggestion.candidateIsAnonymous)
              const displayCode = suggestion.referenceCode.trim() || suggestion.referenceCode

              return (
                <li
                  key={row.transactionId}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <RefCode>{displayCode}</RefCode>
                      <span className="text-sm break-words text-fg">{name}</span>
                    </div>
                    {row.redactedMemo.maskedDescription && (
                      <p className="text-sm text-muted">
                        <MachineId className="text-muted">{row.redactedMemo.maskedDescription}</MachineId>
                      </p>
                    )}
                  </div>
                  <span className="font-semibold text-primary tabular-nums">+{formatBigIntVnd(amountBigInt)}</span>
                </li>
              )
            })}
          </ul>

          <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-surface p-4">
            <span className="text-sm font-medium text-fg tabular-nums">
              Tổng số tiền khớp ({COUNT.format(selectedRows.length)} giao dịch)
            </span>
            <span className="text-h3 font-bold text-primary tabular-nums" data-batch-confirm-total="true">
              {formatBigIntVnd(selectedTotalVnd)}
            </span>
          </div>

          <Callout tone="warning">
            <p className="text-sm">{BATCH_AUDIT_NOTICE}</p>
          </Callout>

          <form
            action={formAction}
            onSubmit={(event) => {
              event.preventDefault()
              if (pending || selectedRows.length === 0) return
              const formData = new FormData(event.currentTarget)
              startTransition(() => formAction(formData))
            }}
            className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end"
          >
            <input type="hidden" name="confirmed" value="true" />
            <input type="hidden" name="pairs" value={serializedPairs} />
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              disabled={pending}
              className={buttonClass({ variant: "secondary" })}
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={pending || selectedRows.length === 0}
              className={buttonClass({ variant: "primary", className: "tabular-nums" })}
            >
              {pending ? "Đang khớp…" : `Xác nhận khớp (${selectedRows.length})`}
            </button>
          </form>
        </div>
      </ModalDialog>
    </section>
  )
}
