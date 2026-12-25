import { AccountStatusBadge, StatusBadge, VerificationBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import { SWAP_PUBLIC_NOTE_MAX, SWAP_REASON_MAX, SWAP_STATUS_LABELS, type SwapForReview } from "@/lib/account-swaps"
import type { AdminAccountSwapWorkbenchItem } from "@/lib/admin-swaps-workbench"
import { bankLabel } from "@/lib/banks"
import { formatDate, formatDateTime } from "@/lib/format"

import { Fact, Facts, ItemCard } from "../_components/ui"
import { decideAccountSwap } from "./actions"

const COUNT = new Intl.NumberFormat("vi-VN")

const SWAP_TONES: Record<SwapForReview["status"], BadgeTone> = {
  pending: "warning",
  approved: "brand",
  rejected: "danger",
  cancelled: "neutral",
}

function AccountLine({ account }: { account: NonNullable<SwapForReview["old_binding"]>["account"] }) {
  if (!account) return <dd className="mt-1 text-fg">—</dd>
  return (
    <dd className="mt-1 flex flex-wrap items-center gap-2 text-fg">
      <span className="min-w-0 break-words">
        {bankLabel(account.bank_bin)} · <span className="tabular-nums">{account.account_number}</span> ·{" "}
        {account.account_name}
      </span>
      <AccountStatusBadge status={account.verification_status} />
    </dd>
  )
}

/**
 * Single account-swap governance card for `/admin/account-swaps` (DOS/Give#479).
 * Preserves 100% of the four-eyes `own` callout, `approvalBlock` warning, and
 * `decideAccountSwap` approve/reject server action forms verbatim.
 */
export function SwapGovernanceCard({ item }: { item: AdminAccountSwapWorkbenchItem }) {
  const { swap, oldTransactions, blockReason, own, isPending, isBlockedPending, isReadyToApprove, pendingWaitDays } =
    item
  const campaign = swap.campaign
  const organizer = swap.new_account?.organizer ?? null
  const swapContextLabel = campaign ? campaign.title : swap.campaign_id

  return (
    <ItemCard>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-h3 break-words">
          {campaign ? (
            <>
              {campaign.title}
              <StatusBadge status={campaign.status} />
            </>
          ) : (
            swap.campaign_id
          )}
        </h3>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {isPending && pendingWaitDays !== null && (
            <Badge tone={pendingWaitDays >= 3 ? "warning" : "neutral"} wrap className="tabular-nums">
              {pendingWaitDays === 0 ? "Mới gửi hôm nay" : `Chờ ${COUNT.format(pendingWaitDays)} ngày`}
            </Badge>
          )}
          {isPending && own && (
            <Badge tone="warning" wrap>
              Kiểm tra bốn mắt
            </Badge>
          )}
          {isPending && !own && isBlockedPending && (
            <Badge tone="danger" wrap>
              Bị chặn duyệt
            </Badge>
          )}
          {isReadyToApprove && (
            <Badge tone="brand" wrap>
              Sẵn sàng duyệt
            </Badge>
          )}
          <Badge tone={SWAP_TONES[swap.status]} wrap>
            {SWAP_STATUS_LABELS[swap.status]}
          </Badge>
        </div>
      </div>

      <Facts columns={2}>
        <Fact label="Người tổ chức" wide>
          {organizer ? (
            <span className="flex flex-wrap items-center gap-2">
              {organizer.display_name} (tên pháp lý: {organizer.legal_name})
              <VerificationBadge status={organizer.verification_status} />
            </span>
          ) : (
            "—"
          )}
        </Fact>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Tài khoản cũ</dt>
          <AccountLine account={swap.old_binding?.account ?? null} />
          {swap.old_binding && (
            <dd className="mt-1 text-sm text-muted">
              Gắn từ {formatDate(swap.old_binding.bound_at)}
              {swap.old_binding.released_at ? `, ngừng lúc ${formatDateTime(swap.old_binding.released_at)}` : ""}
              {oldTransactions !== null && ` · ${oldTransactions} giao dịch đã ghi nhận`}
            </dd>
          )}
          {swap.old_binding?.account?.review_note && (
            <dd className="mt-1 text-sm text-muted">Ghi chú tài chính: {swap.old_binding.account.review_note}</dd>
          )}
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Tài khoản mới</dt>
          <AccountLine account={swap.new_account} />
        </div>
        <Fact label={`Lý do người tổ chức đưa ra (gửi ${formatDateTime(swap.created_at)})`} wide>
          <span className="whitespace-pre-line">{swap.reason}</span>
        </Fact>
        {swap.status !== "pending" && (
          <Fact label={`${SWAP_STATUS_LABELS[swap.status]} lúc ${formatDateTime(swap.decided_at)}`} wide>
            {swap.decision_note ?? "—"}
            {swap.public_note && <span className="block text-muted">Công khai: {swap.public_note}</span>}
          </Fact>
        )}
      </Facts>

      {swap.status === "pending" &&
        (own ? (
          <Callout tone="warning">Đây là chiến dịch của bạn; một nhân viên khác cần xử lý.</Callout>
        ) : (
          <div className="space-y-4 border-t border-border pt-6">
            {blockReason ? (
              <Callout tone="warning">Chưa duyệt được: {blockReason}</Callout>
            ) : (
              <details
                className="group/approve rounded-md border border-border bg-surface/50 p-4"
                data-swap-action="approve"
              >
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-primary underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden">
                  <ChevronDownIcon
                    width={20}
                    height={20}
                    className="shrink-0 -rotate-90 transition-transform duration-150 group-open/approve:rotate-0 motion-reduce:transition-none"
                  />
                  <span>Duyệt yêu cầu đổi tài khoản</span>
                  <span className="sr-only">: {swapContextLabel}</span>
                </summary>
                <ActionForm
                  action={decideAccountSwap.bind(null, swap.id)}
                  confirm="Duyệt đổi tài khoản? Tài khoản cũ ngừng nhận cho chiến dịch và bị khóa ngay; tài khoản mới bắt đầu nhận. Không hoàn tác được."
                  className="mt-4 max-w-160 space-y-6"
                >
                  <input type="hidden" name="decision" value="approved" />
                  <Field
                    htmlFor={`approve-note-${swap.id}`}
                    label="Căn cứ duyệt (người tổ chức thấy; là lý do khóa tài khoản cũ)"
                  >
                    <textarea
                      id={`approve-note-${swap.id}`}
                      name="note"
                      className="field"
                      rows={2}
                      required
                      maxLength={SWAP_REASON_MAX}
                    />
                  </Field>
                  <Field htmlFor={`public-note-${swap.id}`} label="Ghi chú công khai (không bắt buộc)">
                    <input
                      id={`public-note-${swap.id}`}
                      name="public_note"
                      className="field"
                      maxLength={SWAP_PUBLIC_NOTE_MAX}
                      placeholder="Ví dụ: Ngân hàng đã đóng tài khoản cũ."
                    />
                  </Field>
                  <SubmitButton>Duyệt đổi tài khoản</SubmitButton>
                </ActionForm>
              </details>
            )}
            <details
              className="group/reject rounded-md border border-border bg-surface/50 p-4"
              data-swap-action="reject"
            >
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-danger underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden">
                <ChevronDownIcon
                  width={20}
                  height={20}
                  className="shrink-0 -rotate-90 transition-transform duration-150 group-open/reject:rotate-0 motion-reduce:transition-none"
                />
                <span>Từ chối yêu cầu đổi tài khoản</span>
                <span className="sr-only">: {swapContextLabel}</span>
              </summary>
              <ActionForm
                action={decideAccountSwap.bind(null, swap.id)}
                confirm="Từ chối yêu cầu đổi tài khoản này?"
                className="mt-4 max-w-160 space-y-4"
              >
                <input type="hidden" name="decision" value="rejected" />
                <Field htmlFor={`reject-note-${swap.id}`} label="Từ chối">
                  <textarea
                    id={`reject-note-${swap.id}`}
                    name="note"
                    className="field"
                    rows={2}
                    required
                    maxLength={SWAP_REASON_MAX}
                    placeholder="Lý do (người tổ chức sẽ thấy)"
                  />
                </Field>
                <SubmitButton className="btn-danger">Từ chối</SubmitButton>
              </ActionForm>
            </details>
          </div>
        ))}
    </ItemCard>
  )
}
