"use client"

import { useState } from "react"

import { ContactText } from "@/components/ContactText"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { MachineId, RefCode } from "@/components/ui/RefCode"
import type { ActionResult } from "@/lib/errors"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import {
  candidateLabel,
  transactionSourceLabel,
  waitsFor,
  type MatchCandidate,
  type ReturnedExplanation,
  type UnmatchedTransaction,
} from "@/lib/reconciliation"
import { inboundExplanationLabel } from "@/lib/statement"
import { CANDIDATE_CONFIDENCE_LABELS, CANDIDATE_REASON_LABELS, type RankedCandidate } from "@/lib/unmatched-workbench"

/**
 * Organizer-local unmatched bank transfer card for `/me/campaigns/[id]/unmatched`
 * (DOS/Give#419).
 *
 * Security, privacy, and money invariants:
 * - Local to the organizer workbench (does NOT touch shared `UnmatchedTransaction.tsx`
 *   used by `/admin/unmatched`).
 * - Preserves `#199` own-contribution exclusion (receives pre-filtered `candidates`),
 *   `#119`/`#148` `matchBlocked` notice (replaces match form and hides suggestions),
 *   and `#196` private admin return-reason confidentiality (never renders `reason`).
 * - Zero auto-matching: clicking a ranked suggestion only selects the candidate in
 *   the form dropdown; manual organizer submission and confirmation remain mandatory.
 */
export function UnmatchedWorkbenchCard({
  tx,
  candidates,
  suggestions,
  action,
  matchBlocked = null,
  returnedExplanation = null,
}: {
  tx: UnmatchedTransaction
  candidates: MatchCandidate[]
  suggestions: RankedCandidate[]
  action: (state: ActionResult, form: FormData) => Promise<ActionResult>
  matchBlocked?: string | null
  returnedExplanation?: ReturnedExplanation | null
}) {
  const [selectedId, setSelectedId] = useState("")
  const [codeInput, setCodeInput] = useState("")

  const suggestedIds = new Set(suggestions.map((s) => s.candidate.id))
  const sameAmount = candidates.filter((c) => !suggestedIds.has(c.id) && waitsFor(c, tx.amount))
  const others = candidates.filter((c) => !suggestedIds.has(c.id) && !waitsFor(c, tx.amount))
  const topConfidence = !matchBlocked ? (suggestions[0]?.confidence ?? null) : null

  return (
    <li data-unmatched-tx={tx.id} className="min-w-0 space-y-6 card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-h3 font-bold text-primary tabular-nums">+{formatVnd(tx.amount)}</span>
            {topConfidence === "high" && <Badge tone="brand">{CANDIDATE_CONFIDENCE_LABELS.high}</Badge>}
            {topConfidence === "medium" && <Badge tone="info">Có gợi ý khớp</Badge>}
            {tx.after_close && <Badge tone="warning">Sau khi đóng</Badge>}
            {returnedExplanation && <Badge tone="warning">Đưa về từ giải trình</Badge>}
            {matchBlocked && <Badge tone="danger">Không thể khớp</Badge>}
          </div>
          <p className="text-sm text-muted">
            {tx.booked_date_only ? formatDate(tx.booked_at) : formatDateTime(tx.booked_at)} ·{" "}
            {transactionSourceLabel(tx.source)}
          </p>
        </div>
      </div>

      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3 [&>*]:min-w-0">
        <div>
          <dt className="text-sm text-muted">Người chuyển</dt>
          <dd className="break-words text-fg">
            {tx.counterparty_name ?? "—"}
            {tx.counterparty_account_masked && <span className="text-muted"> ({tx.counterparty_account_masked})</span>}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-sm text-muted">Mã giao dịch ngân hàng</dt>
          <dd className="text-fg">
            <MachineId className="text-muted">{tx.provider_tx_id}</MachineId>
          </dd>
        </div>
        <div className="sm:col-span-3">
          <dt className="text-sm text-muted">Nội dung chuyển khoản</dt>
          <dd className="text-fg">{tx.description ? <MachineId>{tx.description}</MachineId> : "—"}</dd>
        </div>
      </dl>

      {tx.after_close && (
        <p className="text-sm font-medium text-warning">Tiền vào sau khi chiến dịch đã đóng hoặc kết thúc.</p>
      )}

      {returnedExplanation && (
        <Callout tone="info" title="Khoản này từng được giải trình nhầm và đã được đưa về chưa khớp.">
          <p className="break-words">
            Trước đây khoản này được giải trình là &quot;{inboundExplanationLabel(returnedExplanation.kind)}&quot;; quản
            trị viên đưa về chưa khớp lúc {formatDateTime(returnedExplanation.returned_at)}. Hãy khớp với lượt ủng hộ
            của khoản tiền. Khoản này không giải trình lại được là &quot;không phải tiền ủng hộ&quot;.
          </p>
        </Callout>
      )}

      {!matchBlocked && suggestions.length > 0 && (
        <div data-suggestions className="space-y-3 border-t border-border pt-6">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-fg">Gợi ý lượt ủng hộ phù hợp</h3>
            <p className="text-sm text-muted">
              Gợi ý chỉ để hỗ trợ đối chiếu, không tự động khớp. Bấm chọn để điền sẵn vào biểu mẫu rồi bấm Khớp để xác
              nhận.
            </p>
          </div>
          <ul className="divide-y divide-border">
            {suggestions.map((item) => {
              const { candidate, confidence, reasons } = item
              const isSelected = selectedId === candidate.id
              const donorName =
                candidate.public_name ?? candidate.guest_name ?? (candidate.is_anonymous ? "Ẩn danh" : null)
              return (
                <li
                  key={candidate.id}
                  data-suggestion={candidate.reference_code}
                  className="min-w-0 space-y-2 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <RefCode>{candidate.reference_code}</RefCode>
                      <Badge tone={confidence === "high" ? "brand" : confidence === "medium" ? "info" : "neutral"}>
                        {CANDIDATE_CONFIDENCE_LABELS[confidence]}
                      </Badge>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(candidate.id)
                        setCodeInput("")
                      }}
                      className={buttonClass({ variant: "secondary", size: "sm" })}
                      aria-pressed={isSelected}
                    >
                      {isSelected ? "Đã chọn" : "Chọn gợi ý"}
                    </button>
                  </div>
                  <p className="text-sm break-words text-fg tabular-nums">
                    {formatVnd(candidate.intended_amount)}
                    {donorName ? ` · ${donorName}` : ""} · Tạo lúc {formatDateTime(candidate.created_at)}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {reasons.map((reason) => (
                      <Badge key={reason} tone="info">
                        {CANDIDATE_REASON_LABELS[reason]}
                      </Badge>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {matchBlocked ? (
        <div className="border-t border-border pt-6">
          <Callout tone="warning">
            <ContactText text={matchBlocked} />
          </Callout>
        </div>
      ) : (
        <ActionForm
          action={action}
          confirm={`Khớp giao dịch ${formatVnd(tx.amount)} với lượt ủng hộ đã chọn? Mỗi giao dịch chỉ khớp được một lần, và chưa sửa được sau khi khớp.`}
          className="grid gap-4 border-t border-border pt-6 sm:grid-cols-[2fr_1fr_auto] sm:items-end [&>*]:min-w-0"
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
              {suggestions.length > 0 && (
                <optgroup label="Gợi ý phù hợp nhất">
                  {suggestions.map((s) => (
                    <option key={s.candidate.id} value={s.candidate.id}>
                      {candidateLabel(s.candidate)}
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
          <SubmitButton className={buttonClass()}>Khớp</SubmitButton>
        </ActionForm>
      )}
    </li>
  )
}
