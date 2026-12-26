"use client"

import Link from "next/link"
import { startTransition, useActionState, useCallback, useId, useMemo, useRef, useState } from "react"

import { ContactText } from "@/components/ContactText"
import { CopyButton } from "@/components/CopyButton"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { ChevronDownIcon } from "@/components/ui/icons"
import { ModalDialog } from "@/components/ui/ModalDialog"
import { MachineId, RefCode } from "@/components/ui/RefCode"
import { toast } from "@/components/ui/Toast"
import type { ActionResult } from "@/lib/errors"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import {
  candidateLabel,
  transactionSourceLabel,
  waitsFor,
  type MatchCandidate,
  type ReturnedExplanation,
  type UnmatchedTransaction,
} from "@/lib/reconciliation"
import { inboundExplanationLabel } from "@/lib/statement"
import { supportersRosterHref } from "@/lib/supporters-roster"
import {
  formatBigIntVnd,
  SMART_CONFIDENCE_LABELS,
  SMART_MATCH_REASON_LABELS,
  tryToBigIntVnd,
  type SerializedSmartMatchSuggestion,
  type SerializedSmartUnmatchedItem,
} from "@/lib/unmatched-assistant"

const QUICK_MATCH_AUDIT_NOTICE =
  "Thao tác này ghi nhận nhật ký kiểm toán và không thể hoàn tác. Tổng số tiền đã thanh toán của chiến dịch không thay đổi."

export interface UnmatchedWorkbenchCardProps {
  campaignId?: string
  tx: UnmatchedTransaction
  candidates: MatchCandidate[]
  smartItem: SerializedSmartUnmatchedItem
  action: (state: ActionResult, form: FormData) => Promise<ActionResult>
  matchBlocked?: string | null
  returnedExplanation?: ReturnedExplanation | null
}

function donorDisplayName(name: string | null, isAnonymous: boolean): string | null {
  if (name) return name
  return isAnonymous ? "Ẩn danh" : null
}

function deltaBadgeSpec(suggestion: SerializedSmartMatchSuggestion): { tone: BadgeTone; label: string } {
  const delta = tryToBigIntVnd(suggestion.deltaVndStr)
  if (delta === 0n || suggestion.exactAmount) {
    return { tone: "brand", label: `Khớp chính xác (${suggestion.formattedDeltaVnd})` }
  }
  if (suggestion.reasons.includes("near_amount")) {
    return { tone: "warning", label: `Lệch nhỏ (${suggestion.formattedDeltaVnd})` }
  }
  if (suggestion.reasons.includes("partial_amount") || (delta !== null && delta < 0n)) {
    return { tone: "info", label: `Chuyển một phần (${suggestion.formattedDeltaVnd})` }
  }
  return { tone: "warning", label: `Chênh lệch (${suggestion.formattedDeltaVnd})` }
}

function confidenceBadgeTone(confidence: SerializedSmartMatchSuggestion["confidence"]): BadgeTone {
  if (confidence === "high") return "brand"
  if (confidence === "medium") return "info"
  return "neutral"
}

/**
 * Organizer-local unmatched bank transfer card for `/quan-ly/chien-dich/[id]/chua-khop`
 * (DOS/Give#419, upgraded in Give v34 Phase 3 DOS/Give#688).
 *
 * Security, privacy, and money invariants:
 * - Local to the organizer workbench (does NOT touch shared `UnmatchedTransaction.tsx`
 *   used by `/admin/unmatched`).
 * - Decree 13 PII masking: renders `smartItem.redactedMemo.maskedDescription`
 *   exclusively and NEVER renders raw `tx.description`.
 * - Preserves `#199` own-contribution exclusion (receives pre-filtered `candidates`),
 *   `#119`/`#148` `matchBlocked` notice (replaces match form and hides suggestions),
 *   and `#196` private admin return-reason confidentiality (never renders `reason`).
 * - Zero auto-matching: 1-click "Khớp nhanh…" opens a Radix `ModalDialog` 2-column
 *   comparison submitting directly to `matchTransaction` (no `window.confirm`),
 *   while preserving the manual fallback form for non-suggested matches.
 */
export function UnmatchedWorkbenchCard({
  campaignId,
  tx,
  candidates,
  smartItem,
  action,
  matchBlocked = null,
  returnedExplanation = null,
}: UnmatchedWorkbenchCardProps) {
  const modalTitleId = useId()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const resolvedCampaignId = campaignId !== undefined ? campaignId : tx.campaign_id
  const safeCampaignId = isUuid(resolvedCampaignId) ? resolvedCampaignId : null
  const trimmedProviderTxId = tx.provider_tx_id.trim()

  const [selectedId, setSelectedId] = useState("")
  const [codeInput, setCodeInput] = useState("")
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set())
  const [manualFallbackOpen, setManualFallbackOpen] = useState(false)
  const [confirmingSuggestion, setConfirmingSuggestion] = useState<SerializedSmartMatchSuggestion | null>(null)
  const [lastAttemptedContributionId, setLastAttemptedContributionId] = useState<string | null>(null)

  const effectiveBlocked = matchBlocked ?? smartItem.matchBlocked ?? null
  const { redactedMemo, suggestions, candidateCollision, batchEligible } = smartItem

  const wrappedQuickMatch = useCallback(
    async (prevState: ActionResult, formData: FormData): Promise<ActionResult> => {
      const contributionId = String(formData.get("contribution_id") ?? "")
      setLastAttemptedContributionId(contributionId || null)
      const result = await action(prevState, formData)
      if (result?.message) {
        toast({
          title: result.message,
          tone: result.ok ? "success" : "danger",
        })
        if (result.ok) {
          setConfirmingSuggestion(null)
          setLastAttemptedContributionId(null)
        }
      }
      return result
    },
    [action]
  )

  const [quickMatchState, quickMatchFormAction, quickMatchPending] = useActionState<ActionResult, FormData>(
    wrappedQuickMatch,
    null
  )

  const visibleSuggestions = useMemo(
    () => suggestions.filter((s) => !dismissedIds.has(s.contributionId)),
    [suggestions, dismissedIds]
  )

  const { suggestedCandidates, sameAmount, others } = useMemo(() => {
    const byId = new Map(candidates.map((c) => [c.id, c]))
    const suggested: MatchCandidate[] = []
    const suggestedSet = new Set<string>()
    for (const s of suggestions) {
      const found = byId.get(s.contributionId)
      if (found && !suggestedSet.has(found.id)) {
        suggested.push(found)
        suggestedSet.add(found.id)
      }
    }
    return {
      suggestedCandidates: suggested,
      sameAmount: candidates.filter((c) => !suggestedSet.has(c.id) && waitsFor(c, tx.amount)),
      others: candidates.filter((c) => !suggestedSet.has(c.id) && !waitsFor(c, tx.amount)),
    }
  }, [candidates, suggestions, tx.amount])

  const txAmountBigInt = tryToBigIntVnd(smartItem.txAmountVndStr)
  const formattedTxAmount = txAmountBigInt !== null ? formatBigIntVnd(txAmountBigInt) : formatVnd(tx.amount)
  const bookedLabel = tx.booked_date_only ? formatDate(tx.booked_at) : formatDateTime(tx.booked_at)
  const topConfidence = !effectiveBlocked ? (visibleSuggestions[0]?.confidence ?? null) : null
  const hasVisibleHighConfidence = !effectiveBlocked && visibleSuggestions.some((s) => s.confidence === "high")
  const dismissedCount = suggestions.length - visibleSuggestions.length

  const handleDismissSuggestion = (contributionId: string) => {
    setDismissedIds((prev) => {
      const next = new Set(prev)
      next.add(contributionId)
      return next
    })
    if (confirmingSuggestion?.contributionId === contributionId) {
      setConfirmingSuggestion(null)
      setLastAttemptedContributionId(null)
    }
  }

  const handleRestoreSuggestions = () => {
    setDismissedIds(new Set())
  }

  const confirmingRemainingDue = confirmingSuggestion
    ? (tryToBigIntVnd(confirmingSuggestion.remainingDueVndStr) ?? 0n)
    : 0n
  const confirmingDonorName = confirmingSuggestion
    ? donorDisplayName(confirmingSuggestion.candidateName, confirmingSuggestion.candidateIsAnonymous)
    : null
  const modalError =
    confirmingSuggestion &&
    quickMatchState &&
    !quickMatchState.ok &&
    lastAttemptedContributionId === confirmingSuggestion.contributionId
      ? quickMatchState.message
      : null

  const manualFallbackForm = (
    <ActionForm
      key={`manual-fallback-${tx.id}`}
      action={action}
      confirm={`Khớp giao dịch ${formattedTxAmount} với lượt ủng hộ đã chọn? Mỗi giao dịch chỉ khớp được một lần, và chưa sửa được sau khi khớp.`}
      className={
        hasVisibleHighConfidence
          ? "mt-4 grid gap-4 sm:grid-cols-[2fr_1fr_auto] sm:items-end [&>*]:min-w-0"
          : "grid gap-4 sm:grid-cols-[2fr_1fr_auto] sm:items-end [&>*]:min-w-0"
      }
    >
      <div>
        <label htmlFor={`contribution-${tx.id}`} className="label">
          Lượt ủng hộ
        </label>
        <select
          id={`contribution-${tx.id}`}
          name="contribution_id"
          className="field"
          value={selectedId}
          onChange={(event) => {
            setSelectedId(event.target.value)
            if (event.target.value) setCodeInput("")
          }}
        >
          <option value="">Chọn lượt ủng hộ…</option>
          {suggestedCandidates.length > 0 && (
            <optgroup label="Gợi ý phù hợp nhất">
              {suggestedCandidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {candidateLabel(c)}
                </option>
              ))}
            </optgroup>
          )}
          {sameAmount.length > 0 && (
            <optgroup label="Đang chờ đúng số tiền này">
              {sameAmount.map((c) => (
                <option key={c.id} value={c.id}>
                  {candidateLabel(c)}
                </option>
              ))}
            </optgroup>
          )}
          {others.length > 0 && (
            <optgroup label="Lượt ủng hộ khác">
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {candidateLabel(c)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      <div>
        <label htmlFor={`code-${tx.id}`} className="label">
          hoặc mã ủng hộ
        </label>
        <input
          id={`code-${tx.id}`}
          name="reference_code"
          className="field font-mono uppercase"
          placeholder="GV…"
          maxLength={16}
          value={codeInput}
          onChange={(event) => {
            setCodeInput(event.target.value)
            if (event.target.value.trim()) setSelectedId("")
          }}
        />
      </div>
      <SubmitButton className={buttonClass(hasVisibleHighConfidence ? { variant: "secondary" } : undefined)}>
        Khớp
      </SubmitButton>
    </ActionForm>
  )

  return (
    <li data-unmatched-tx={tx.id} className="min-w-0 space-y-6 card p-4 sm:p-6">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-h3 font-bold text-primary tabular-nums">+{formattedTxAmount}</span>
            {topConfidence !== null && (
              <Badge tone={confidenceBadgeTone(topConfidence)} wrap>
                {SMART_CONFIDENCE_LABELS[topConfidence]}
              </Badge>
            )}
            {!effectiveBlocked && batchEligible && (
              <Badge tone="brand" wrap>
                Đủ điều kiện khớp nhanh
              </Badge>
            )}
            {!effectiveBlocked && candidateCollision && (
              <Badge tone="warning" wrap>
                Xung đột gợi ý 1-1
              </Badge>
            )}
            {tx.after_close && (
              <Badge tone="warning" wrap>
                Sau khi đóng
              </Badge>
            )}
            {returnedExplanation && (
              <Badge tone="warning" wrap>
                Đưa về từ giải trình
              </Badge>
            )}
            {effectiveBlocked && (
              <Badge tone="danger" wrap>
                Không thể khớp
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted tabular-nums">
            {bookedLabel} · {transactionSourceLabel(tx.source)}
          </p>
        </div>
      </div>

      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3 [&>*]:min-w-0">
        <div>
          <dt className="text-sm text-muted">Người chuyển</dt>
          <dd className="break-words text-fg">
            {tx.counterparty_name ?? "—"}
            {tx.counterparty_account_masked && (
              <span className="text-muted tabular-nums"> ({tx.counterparty_account_masked})</span>
            )}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-sm text-muted">Mã giao dịch ngân hàng</dt>
          <dd className="flex flex-wrap items-center gap-x-2 gap-y-1 text-fg">
            <MachineId className="text-muted">{tx.provider_tx_id}</MachineId>
            {trimmedProviderTxId.length > 0 && (
              <CopyButton
                value={trimmedProviderTxId}
                label="Sao chép"
                name={`mã giao dịch ${trimmedProviderTxId}`}
                className="min-h-11 px-3 text-sm print:hidden"
              />
            )}
          </dd>
        </div>
        <div className="min-w-0 sm:col-span-3">
          <dt className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted">
            <span>Nội dung chuyển khoản</span>
            {redactedMemo.hasRedactions && (
              <Badge tone="neutral" wrap data-pii-masked="true">
                Đã ẩn thông tin nhạy cảm theo NĐ13
              </Badge>
            )}
          </dt>
          <dd className="text-fg">
            {redactedMemo.maskedDescription ? <MachineId>{redactedMemo.maskedDescription}</MachineId> : "—"}
          </dd>
        </div>
      </dl>

      {tx.after_close && (
        <p className="text-sm font-medium text-warning">Tiền vào sau khi chiến dịch đã đóng hoặc kết thúc.</p>
      )}

      {returnedExplanation && (
        <Callout tone="info" title="Khoản này từng được giải trình nhầm và đã được đưa về chưa khớp.">
          <p className="break-words">
            Trước đây khoản này được giải trình là &quot;{inboundExplanationLabel(returnedExplanation.kind)}&quot;; quản
            trị viên đưa về chưa khớp lúc{" "}
            <span className="tabular-nums">{formatDateTime(returnedExplanation.returned_at)}</span>. Hãy khớp với lượt
            ủng hộ của khoản tiền. Khoản này không giải trình lại được là &quot;không phải tiền ủng hộ&quot;.
          </p>
        </Callout>
      )}

      {quickMatchState?.ok && quickMatchState.message && (
        <Callout tone="success" role="status" data-quick-match-feedback="true" title="Đã xác nhận khớp giao dịch">
          <p className="text-sm text-fg">
            <ContactText text={quickMatchState.message} />
          </p>
        </Callout>
      )}

      {!effectiveBlocked && suggestions.length > 0 && (
        <div data-suggestions="true" className="space-y-4 border-t border-border pt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-balance text-fg">Gợi ý lượt ủng hộ phù hợp</h3>
              <p className="text-sm text-muted">
                Gợi ý chỉ để hỗ trợ đối chiếu, không tự động khớp. Bấm &quot;Khớp nhanh…&quot; để so sánh chi tiết và
                xác nhận.
              </p>
            </div>
            {dismissedCount > 0 && (
              <button
                type="button"
                onClick={handleRestoreSuggestions}
                className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 tabular-nums" })}
              >
                Khôi phục gợi ý đã ẩn ({dismissedCount})
              </button>
            )}
          </div>

          {candidateCollision && (
            <Callout tone="warning" data-collision-warning="true" title="Cảnh báo xung đột 1-1">
              <p className="text-sm">
                Cảnh báo xung đột 1-1: cùng trùng gợi ý <RefCode>{candidateCollision.referenceCode}</RefCode> với{" "}
                <span className="tabular-nums">{candidateCollision.conflictingTransactionIds.length}</span> giao dịch
                khác — hãy đối chiếu kỹ trước khi khớp.
              </p>
            </Callout>
          )}

          {visibleSuggestions.length === 0 ? (
            <div className="rounded-md bg-surface p-4 text-sm text-muted">
              Bạn đã ẩn tất cả gợi ý cho giao dịch này trong phiên làm việc hiện tại. Bạn có thể bấm &quot;Khôi phục gợi
              ý đã ẩn&quot; ở trên hoặc chọn thủ công ở biểu mẫu bên dưới.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {visibleSuggestions.map((suggestion, suggestionIndex) => {
                const donorName = donorDisplayName(suggestion.candidateName, suggestion.candidateIsAnonymous)
                const remainingDue = tryToBigIntVnd(suggestion.remainingDueVndStr) ?? 0n
                const deltaSpec = deltaBadgeSpec(suggestion)
                const splitCluster = suggestion.splitCluster
                const splitTotal = splitCluster ? (tryToBigIntVnd(splitCluster.clusterTotalVndStr) ?? 0n) : 0n
                const isPrimaryQuickMatch = suggestionIndex === 0 && suggestion.confidence === "high"
                const trimmedRefCode = suggestion.referenceCode.trim()
                const supporterCrossCheckHref =
                  safeCampaignId && trimmedRefCode.length > 0
                    ? supportersRosterHref(safeCampaignId, { q: trimmedRefCode })
                    : null

                return (
                  <li
                    key={suggestion.contributionId}
                    data-suggestion={suggestion.referenceCode}
                    className="min-w-0 space-y-3 py-4 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <RefCode>{suggestion.referenceCode}</RefCode>
                        {trimmedRefCode.length > 0 && (
                          <CopyButton
                            value={trimmedRefCode}
                            label="Sao chép"
                            name={`mã ${trimmedRefCode}`}
                            className="min-h-11 px-3 text-sm print:hidden"
                          />
                        )}
                        <Badge tone={confidenceBadgeTone(suggestion.confidence)} wrap>
                          {SMART_CONFIDENCE_LABELS[suggestion.confidence]}
                        </Badge>
                        <Badge tone={deltaSpec.tone} wrap className="tabular-nums" data-delta-badge="true">
                          {deltaSpec.label}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDismissSuggestion(suggestion.contributionId)}
                          className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
                          aria-label={`Ẩn gợi ý ${suggestion.referenceCode}`}
                        >
                          Ẩn gợi ý
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            triggerRef.current = event.currentTarget
                            setLastAttemptedContributionId(null)
                            setConfirmingSuggestion(suggestion)
                          }}
                          className={buttonClass({
                            variant: isPrimaryQuickMatch ? "primary" : "secondary",
                            className: "min-h-11",
                          })}
                        >
                          Khớp nhanh…
                        </button>
                      </div>
                    </div>

                    <p className="text-sm break-words text-fg tabular-nums">
                      Còn chờ {formatBigIntVnd(remainingDue)}
                      {donorName ? ` · ${donorName}` : ""} · Tạo lúc {formatDateTime(suggestion.candidateCreatedAt)}
                    </p>

                    {suggestion.repairedFromToken && (
                      <p className="text-sm text-muted">
                        Khôi phục từ chuỗi <MachineId>{suggestion.repairedFromToken}</MachineId> trong nội dung chuyển
                        khoản.
                      </p>
                    )}

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {suggestion.reasons.map((reason) => (
                        <Badge key={reason} tone="info" wrap>
                          {SMART_MATCH_REASON_LABELS[reason]}
                        </Badge>
                      ))}
                    </div>

                    {supporterCrossCheckHref && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                        <Link
                          href={supporterCrossCheckHref}
                          className="inline-flex min-h-11 items-center link print:hidden"
                          aria-label={`Xem người ủng hộ mã ${trimmedRefCode}`}
                        >
                          Xem người ủng hộ
                        </Link>
                      </div>
                    )}

                    {splitCluster && (
                      <Callout tone="info" data-split-cluster="true">
                        <p className="text-sm tabular-nums">
                          Gợi ý tách khoản: tổng {splitCluster.clusterSize} giao dịch ({formatBigIntVnd(splitTotal)})
                          khớp đúng số tiền còn chờ.
                        </p>
                      </Callout>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {effectiveBlocked ? (
        <div className="border-t border-border pt-6">
          <Callout tone="warning">
            <ContactText text={effectiveBlocked} />
          </Callout>
        </div>
      ) : (
        <details
          open={!hasVisibleHighConfidence || manualFallbackOpen}
          onToggle={(event) => {
            if (hasVisibleHighConfidence) {
              setManualFallbackOpen(event.currentTarget.open)
            }
          }}
          role={hasVisibleHighConfidence ? undefined : "group"}
          aria-label={hasVisibleHighConfidence ? undefined : "Khớp giao dịch thủ công"}
          data-manual-fallback-disclosure={hasVisibleHighConfidence ? "true" : undefined}
          className={
            hasVisibleHighConfidence
              ? "group/manual-fallback border-t border-border pt-4"
              : "border-t border-border pt-6"
          }
        >
          <summary
            hidden={!hasVisibleHighConfidence}
            className={
              hasVisibleHighConfidence
                ? "inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-sm font-medium text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden"
                : "hidden [&::-webkit-details-marker]:hidden"
            }
          >
            {hasVisibleHighConfidence && (
              <>
                <ChevronDownIcon
                  width={16}
                  height={16}
                  className="shrink-0 -rotate-90 text-muted transition-transform duration-150 group-open/manual-fallback:rotate-0 motion-reduce:transition-none"
                />
                <span>Chọn lượt ủng hộ khác thủ công</span>
              </>
            )}
          </summary>
          {manualFallbackForm}
        </details>
      )}

      <ModalDialog
        open={confirmingSuggestion !== null}
        onClose={() => {
          if (!quickMatchPending) {
            setConfirmingSuggestion(null)
            setLastAttemptedContributionId(null)
          }
        }}
        titleId={modalTitleId}
        title="Xác nhận khớp giao dịch nhanh"
        returnFocusRef={triggerRef}
      >
        {confirmingSuggestion && (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-muted">
              Đối chiếu thông tin giao dịch ngân hàng và lượt ủng hộ trước khi xác nhận khớp.
            </p>

            <div data-quick-match-comparison="true" className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
              <div className="space-y-3 rounded-md bg-surface p-4">
                <h3 className="text-sm font-semibold text-fg">Giao dịch ngân hàng</h3>
                <dl className="space-y-2 text-sm">
                  <div>
                    <dt className="text-muted">Thời gian</dt>
                    <dd className="text-fg tabular-nums">{bookedLabel}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Số tiền</dt>
                    <dd className="font-bold text-primary tabular-nums">+{formattedTxAmount}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Người chuyển</dt>
                    <dd className="break-words text-fg">{tx.counterparty_name ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Nội dung chuyển khoản</dt>
                    <dd className="text-fg">
                      {redactedMemo.maskedDescription ? <MachineId>{redactedMemo.maskedDescription}</MachineId> : "—"}
                    </dd>
                  </div>
                </dl>
                {redactedMemo.hasRedactions && (
                  <p className="text-sm text-muted">Đã ẩn thông tin nhạy cảm theo NĐ13.</p>
                )}
              </div>

              <div className="space-y-3 rounded-md bg-surface p-4">
                <h3 className="text-sm font-semibold text-fg">Lượt ủng hộ gợi ý</h3>
                <dl className="space-y-2 text-sm">
                  <div>
                    <dt className="text-muted">Mã ủng hộ</dt>
                    <dd>
                      <RefCode>{confirmingSuggestion.referenceCode}</RefCode>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Người ủng hộ</dt>
                    <dd className="break-words text-fg">{confirmingDonorName ?? "Không ghi tên"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Số tiền còn chờ</dt>
                    <dd className="font-semibold text-fg tabular-nums">{formatBigIntVnd(confirmingRemainingDue)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Chênh lệch</dt>
                    <dd className="font-semibold text-fg tabular-nums">{confirmingSuggestion.formattedDeltaVnd}</dd>
                  </div>
                </dl>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {confirmingSuggestion.reasons.map((reason) => (
                    <Badge key={reason} tone="info" wrap>
                      {SMART_MATCH_REASON_LABELS[reason]}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>

            {candidateCollision && candidateCollision.contributionId === confirmingSuggestion.contributionId && (
              <Callout tone="warning" data-modal-collision-warning="true">
                <p className="text-sm">
                  Cảnh báo xung đột 1-1: mã <RefCode>{candidateCollision.referenceCode}</RefCode> đang trùng gợi ý với{" "}
                  <span className="tabular-nums">{candidateCollision.conflictingTransactionIds.length}</span> giao dịch
                  khác — hãy chắc chắn đây đúng là khoản tiền của lượt ủng hộ này.
                </p>
              </Callout>
            )}

            <Callout tone="warning">
              <p className="text-sm">{QUICK_MATCH_AUDIT_NOTICE}</p>
            </Callout>

            {modalError && (
              <p role="alert" className="text-sm text-danger">
                <ContactText text={modalError} />
              </p>
            )}

            <form
              action={quickMatchFormAction}
              onSubmit={(event) => {
                event.preventDefault()
                if (quickMatchPending) return
                const formData = new FormData(event.currentTarget)
                startTransition(() => quickMatchFormAction(formData))
              }}
              className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end"
            >
              <input type="hidden" name="contribution_id" value={confirmingSuggestion.contributionId} />
              <button
                type="button"
                onClick={() => {
                  setConfirmingSuggestion(null)
                  setLastAttemptedContributionId(null)
                }}
                disabled={quickMatchPending}
                className={buttonClass({ variant: "secondary" })}
              >
                Hủy
              </button>
              <button type="submit" disabled={quickMatchPending} className={buttonClass({ variant: "primary" })}>
                {quickMatchPending ? "Đang khớp…" : "Xác nhận khớp"}
              </button>
            </form>
          </div>
        )}
      </ModalDialog>
    </li>
  )
}
