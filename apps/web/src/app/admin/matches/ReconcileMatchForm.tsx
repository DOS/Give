"use client"

import Link from "next/link"
import { useState } from "react"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import { SPONSOR_NOTE_MAX, type ReconcilableBankTransaction } from "@/lib/admin-matches-workbench"
import type { ActionResult } from "@/lib/errors"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"

function formatTxLabel(tx: ReconcilableBankTransaction, matchCapVnd: number): string {
  const booked = tx.booked_date_only ? formatDate(tx.booked_at) : formatDateTime(tx.booked_at)
  const amount = formatVnd(tx.amount)
  const overCap = tx.amount > matchCapVnd ? " [Vượt hạn mức cam kết]" : ""
  const detailParts = [tx.counterparty_name, tx.description, tx.provider_tx_id].filter(Boolean)
  const detail = detailParts.join(" · ").slice(0, 100)
  return `${booked} — ${amount}${overCap}${detail ? ` — ${detail}` : ""}`
}

/**
 * Bank transfer reconciliation form for a non-self-owned reconcilable sponsor
 * match (`active` / `paused` / `closed_pending_transfer`). Warns finance staff
 * when the selected incoming transfer exceeds `match_cap_vnd` so they verify
 * before locking the irreversible settlement.
 */
export function ReconcileMatchForm({
  matchId,
  campaignSlug,
  matchCapVnd,
  matchedCommitmentVnd,
  candidates,
  action,
}: {
  matchId: string
  campaignSlug: string
  matchCapVnd: number
  matchedCommitmentVnd: number
  candidates: readonly ReconcilableBankTransaction[]
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>
}) {
  const [selectedId, setSelectedId] = useState("")
  const selectedTx = candidates.find((tx) => tx.id === selectedId) ?? null
  const anyOverCap = candidates.some((tx) => tx.amount > matchCapVnd)

  if (candidates.length === 0) {
    return (
      <Callout tone="info">
        Chưa có giao dịch tiền vào VND ở trạng thái chưa khớp nào của chiến dịch này để đối soát. Khi nhà tài trợ chuyển
        tiền và sao kê đã được nhập, giao dịch sẽ xuất hiện tại đây (hoặc kiểm tra tại{" "}
        <Link href="/admin/unmatched" className="link">
          Giao dịch chưa khớp
        </Link>{" "}
        và{" "}
        <Link href="/admin/statements" className="link">
          Sao kê
        </Link>
        ).
      </Callout>
    )
  }

  return (
    <details
      className="group/reconcile-match rounded-md border border-border bg-surface p-4"
      data-match-action="reconcile"
    >
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded text-base font-semibold text-primary underline-offset-[0.2em] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <ChevronDownIcon
            width={20}
            height={20}
            className="shrink-0 -rotate-90 transition-transform duration-150 group-open/reconcile-match:rotate-0 motion-reduce:transition-none"
          />
          <span>Đối soát chuyển khoản ngân hàng từ nhà tài trợ</span>
        </span>
        <span className="text-sm font-normal text-muted tabular-nums">({candidates.length} giao dịch)</span>
      </summary>

      <div className="mt-4 space-y-4 border-t border-border pt-4">
        <p className="text-sm text-muted">
          Chọn đúng khoản tiền vào (VND) trên sao kê ngân hàng của chiến dịch. Cam kết tích lũy hiện tại:{" "}
          <strong className="text-fg tabular-nums">{formatVnd(matchedCommitmentVnd)}</strong> / hạn mức{" "}
          <strong className="text-fg tabular-nums">{formatVnd(matchCapVnd)}</strong>.
        </p>

        {anyOverCap && !selectedTx && (
          <p className="text-sm text-muted">
            Lưu ý: giao dịch có gắn nhãn <strong>[Vượt hạn mức cam kết]</strong> có số tiền lớn hơn hạn mức đã cấu hình
            — hãy kiểm tra kỹ chứng từ chuyển khoản trước khi đối soát.
          </p>
        )}

        <ActionForm
          action={action}
          confirm="Xác nhận đối soát giao dịch ngân hàng này cho đợt tài trợ đối ứng? Sau khi hoàn tất, đợt tài trợ và liên kết giao dịch không thể hoàn tác."
          className="space-y-4"
        >
          <input type="hidden" name="campaign_slug" value={campaignSlug} />

          <Field htmlFor={`reconcile-tx-${matchId}`} label={`Giao dịch tiền vào chưa khớp (${candidates.length})`}>
            <select
              id={`reconcile-tx-${matchId}`}
              name="bank_transaction_id"
              className="field"
              required
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              <option value="">-- Chọn giao dịch ngân hàng --</option>
              {candidates.map((tx) => (
                <option key={tx.id} value={tx.id}>
                  {formatTxLabel(tx, matchCapVnd)}
                </option>
              ))}
            </select>
          </Field>

          {selectedTx && selectedTx.amount > matchCapVnd && (
            <Callout tone="warning">
              Cảnh báo vượt hạn mức: giao dịch đã chọn có số tiền{" "}
              <strong className="tabular-nums">{formatVnd(selectedTx.amount)}</strong>, lớn hơn hạn mức cam kết{" "}
              <strong className="tabular-nums">{formatVnd(matchCapVnd)}</strong>. Hãy đối chiếu lại sao kê và ủy nhiệm
              chi để chắc chắn đây đúng là khoản tài trợ đối ứng trước khi xác nhận.
            </Callout>
          )}

          <Field htmlFor={`reconcile-note-${matchId}`} label="Ghi chú đối soát (không bắt buộc)">
            <textarea
              id={`reconcile-note-${matchId}`}
              name="note"
              className="field"
              rows={2}
              maxLength={SPONSOR_NOTE_MAX}
              placeholder="Ví dụ: Đã đối chiếu UNC số 2026-889 từ Công ty Ánh Dương theo hợp đồng tài trợ."
            />
          </Field>

          <SubmitButton>Xác nhận đối soát chuyển khoản</SubmitButton>
        </ActionForm>
      </div>
    </details>
  )
}
