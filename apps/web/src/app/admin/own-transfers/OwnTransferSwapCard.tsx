import { StatusBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import { MachineId } from "@/components/ui/RefCode"
import type { AdminOwnTransferOutLeg, AdminOwnTransferSwapItem } from "@/lib/admin-swaps-workbench"
import { bankLabel } from "@/lib/banks"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { OWN_TRANSFER_REASON_MAX, type SwapTransfers, type TransferLeg } from "@/lib/own-transfers"

import { Fact, Facts, ItemCard } from "../_components/ui"
import { markOwnTransfer } from "./actions"

const COUNT = new Intl.NumberFormat("vi-VN")

function accountText(account: SwapTransfers["old_account"]): string {
  if (!account) return "—"
  return `${bankLabel(account.bank_bin)} · ${account.account_number} · ${account.account_name}`
}

export function bookedText(leg: Pick<TransferLeg, "booked_at" | "booked_date_only">): string {
  return leg.booked_date_only ? formatDate(leg.booked_at) : formatDateTime(leg.booked_at)
}

function shorten(text: string, max = 60): string {
  const chars = [...text]
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : text
}

function optionText(leg: TransferLeg): string {
  const from = leg.counterparty_name ?? "không rõ người chuyển"
  const note = leg.description ? ` · ${shorten(leg.description)}` : ""
  return `${bookedText(leg)} · ${formatVnd(leg.amount)} · ${from}${note}`
}

/**
 * Single approved-swap own-transfer reconciliation card for `/admin/own-transfers`
 * (DOS/Give#479). Preserves 100% of the four-eyes `own` callout, `pairCandidates`,
 * `sentElsewhere` warning, waiting-for-statement info callout, and
 * `markOwnTransfer` server action form verbatim.
 */
export function OwnTransferSwapCard({ item }: { item: AdminOwnTransferSwapItem }) {
  const { swap, own, legs, openLegsCount, openExposureVnd, sentElsewhereLegsCount } = item
  const campaign = swap.campaign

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
          <Badge tone="neutral" wrap className="tabular-nums">
            {COUNT.format(openLegsCount)} khoản · {formatVnd(openExposureVnd)}
          </Badge>
          {sentElsewhereLegsCount > 0 && (
            <Badge tone="warning" wrap className="tabular-nums">
              {COUNT.format(sentElsewhereLegsCount)} cảnh báo ngoài TK mới
            </Badge>
          )}
          {own && (
            <Badge tone="warning" wrap>
              Kiểm tra bốn mắt
            </Badge>
          )}
        </div>
      </div>

      <Facts columns={2}>
        <Fact label="Tài khoản cũ">
          <span className="tabular-nums">{accountText(swap.old_account)}</span>
        </Fact>
        <Fact label="Tài khoản mới">
          <span className="tabular-nums">{accountText(swap.new_account)}</span>
        </Fact>
        <Fact label="Đổi tài khoản lúc">{formatDateTime(swap.decided_at)}</Fact>
        <Fact label="Tiền vào chưa khớp ở tài khoản mới">{swap.ins.length} giao dịch</Fact>
      </Facts>

      {own ? (
        <Callout tone="warning">Đây là chiến dịch của bạn; một nhân viên khác cần đối chiếu.</Callout>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {legs.map((leg) => (
            <OutLeg key={leg.out.id} leg={leg} />
          ))}
        </ul>
      )}
    </ItemCard>
  )
}

function OutLeg({ leg }: { leg: AdminOwnTransferOutLeg }) {
  const { out, candidates, isSentElsewhere } = leg
  const selectId = `in-${out.id}`
  const reasonId = `reason-${out.id}`

  return (
    <li className="space-y-4 pt-6 [&:not(:last-child)]:pb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="text-sm text-muted">{bookedText(out)} · Tiền ra khỏi tài khoản cũ</p>
            {candidates.length > 0 ? (
              <Badge tone="brand" wrap className="tabular-nums">
                {COUNT.format(candidates.length)} ứng viên
              </Badge>
            ) : (
              <Badge tone="neutral" wrap>
                Chờ sao kê TK mới
              </Badge>
            )}
            {isSentElsewhere && (
              <Badge tone="warning" wrap>
                Ngoài TK mới
              </Badge>
            )}
          </div>
          <p className="break-words text-fg">
            {out.counterparty_name ?? "Không rõ người nhận"}
            {out.counterparty_account_masked && (
              <span className="ml-2 text-sm text-muted tabular-nums">TK {out.counterparty_account_masked}</span>
            )}
          </p>
          {out.description && (
            <p className="break-words">
              <MachineId className="text-muted">{out.description}</MachineId>
            </p>
          )}
        </div>
        <p className="shrink-0 font-semibold text-fg tabular-nums">−{formatVnd(out.amount)}</p>
      </div>

      {isSentElsewhere && candidates.length > 0 && (
        <Callout tone="warning">
          Khoản tiền ra này chuyển tới tài khoản {out.counterparty_account_masked}, không phải tài khoản mới của chiến
          dịch. Có thể đây là chi tiêu thật; chỉ đánh dấu khi sao kê cho thấy tiền đã vào tài khoản mới.
        </Callout>
      )}
      {candidates.length === 0 ? (
        <Callout tone="info">
          Chưa có khoản tiền vào cùng số tiền ở tài khoản mới. Sao kê của tài khoản mới có thể chưa được tải lên; nếu
          đây là chi tiêu thật, người tổ chức giải trình như một khoản chi.
        </Callout>
      ) : (
        <details
          className="group/pair rounded-md border border-border bg-surface/50 p-4"
          data-own-transfer-action="pair"
        >
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-primary underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/pair:rotate-0 motion-reduce:transition-none"
            />
            <span>Đối chiếu và đánh dấu cặp chuyển số dư ({COUNT.format(candidates.length)} ứng viên)</span>
            <span className="sr-only">
              : {bookedText(out)} −{formatVnd(out.amount)}
            </span>
          </summary>
          <ActionForm
            action={markOwnTransfer.bind(null, out.id)}
            confirm={`Đánh dấu khoản ${formatVnd(out.amount)} này và khoản tiền vào đã chọn là tiền chuyển sang tài khoản mới của chiến dịch? Không hoàn tác được.`}
            className="mt-4 max-w-[640px] space-y-6"
          >
            <Field
              htmlFor={selectId}
              label="Khoản tiền vào tương ứng ở tài khoản mới"
              hint="Chỉ hiện các khoản cùng số tiền, gần ngày nhất ở trên."
            >
              <select id={selectId} name="in_transaction_id" className="field" required defaultValue="">
                <option value="" disabled>
                  Chọn một khoản tiền vào
                </option>
                {candidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {optionText(candidate)}
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor={reasonId} label="Căn cứ đã kiểm tra (không công khai; người tổ chức chiến dịch xem được)">
              <textarea
                id={reasonId}
                name="reason"
                className="field"
                rows={2}
                required
                maxLength={OWN_TRANSFER_REASON_MAX}
                placeholder="Ví dụ: sao kê hai tài khoản cùng ngày, người tổ chức báo chuyển số dư"
              />
            </Field>
            <SubmitButton>Đánh dấu cặp này</SubmitButton>
          </ActionForm>
        </details>
      )}
    </li>
  )
}
