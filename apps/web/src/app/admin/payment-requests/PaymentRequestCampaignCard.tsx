import { ActionForm, SubmitButton } from "@/components/forms"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import {
  formatCollectionPercent,
  STOP_PUBLIC_NOTE_MAX,
  STOP_REASON_MAX,
  type AdminPaymentRequestItem,
} from "@/lib/admin-payment-requests-workbench"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"

import { Fact, Facts, ItemCard } from "../_components/ui"
import { setPaymentRequestsStopped } from "./actions"

const COUNT = new Intl.NumberFormat("vi-VN")

function formatStoppedDurationBadge(days: number | null): string | null {
  if (days === null) return null
  if (days === 0) return "Tạm dừng dưới 1 ngày"
  return `Đã dừng ${COUNT.format(days)} ngày`
}

/**
 * Governance card for one succeeded back campaign on `/admin/payment-requests`
 * (DOS/Give#468). Preserves all `setPaymentRequestsStopped` workflows (`stop`,
 * edit `public_note` while stopped, `resume`) while surfacing collection
 * progress, stopped duration, and quick links to campaign, transparency report,
 * and refund triage.
 */
export function PaymentRequestCampaignCard({ item }: { item: AdminPaymentRequestItem }) {
  const stopped = item.isStopped
  const stoppedDurationLabel = formatStoppedDurationBadge(item.stoppedDurationDays)

  return (
    <ItemCard>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-h3 break-words">
            <span>{item.title}</span>
            {stopped ? (
              <Badge tone="danger" wrap>
                Đã tạm dừng
              </Badge>
            ) : (
              <Badge tone="brand" wrap>
                Đang thu thanh toán
              </Badge>
            )}
            {stoppedDurationLabel && (
              <Badge tone="neutral" wrap>
                {stoppedDurationLabel}
              </Badge>
            )}
            {item.hasRefundOwed && (
              <Badge tone="warning" wrap>
                Còn nợ hoàn tiền
              </Badge>
            )}
          </h3>
          <p className="mt-1 text-sm text-muted">
            Đạt mục tiêu {formatDate(item.outcome_at)} · <span className="font-mono text-xs">{item.slug}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ButtonLink
            href={`/chien-dich/${item.slug}`}
            variant="secondary"
            size="sm"
            target="_blank"
            rel="noopener noreferrer"
          >
            Xem dự án<span className="sr-only"> (mở thẻ mới)</span>
          </ButtonLink>
          <ButtonLink
            href={`/chien-dich/${item.slug}/bao-cao`}
            variant="secondary"
            size="sm"
            target="_blank"
            rel="noopener noreferrer"
          >
            Báo cáo minh bạch<span className="sr-only"> (mở thẻ mới)</span>
          </ButtonLink>
          {item.refund_owed_amount > 0 && (
            <ButtonLink href={`/admin/refunds/${item.id}`} variant="secondary" size="sm">
              Xử lý hoàn tiền
            </ButtonLink>
          )}
        </div>
      </div>

      <div className="space-y-2 rounded-md bg-surface p-3 sm:p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="font-medium text-fg">
            Tiến độ thu thanh toán:{" "}
            <strong className="tabular-nums">{formatCollectionPercent(item.collectionProgressPercent)}</strong>
          </span>
          <span className="text-muted tabular-nums">
            Còn chờ thu: <strong className="text-fg">{formatVnd(item.unpaidAmount)}</strong>
          </span>
        </div>
        <ProgressBar
          percent={item.collectionProgressPercent}
          label={`Tiến độ thu thanh toán của ${item.title}`}
          size="md"
        />
      </div>

      <Facts columns={4}>
        <Fact label="Cam kết">
          <span className="figure">{formatVnd(item.pledged_amount)}</span>
        </Fact>
        <Fact label="Đã thanh toán">
          <span className="figure">{formatVnd(item.paid_amount)}</span>
        </Fact>
        <Fact label="Hoàn tiền còn nợ">
          <span className="figure">{formatVnd(item.refund_owed_amount)}</span>
        </Fact>
        <Fact label="Người đồng hành">
          <span className="figure">{COUNT.format(item.backers_count)}</span>
        </Fact>
      </Facts>

      {stopped ? (
        <>
          <Callout
            tone="danger"
            title={`Đã tạm dừng yêu cầu thanh toán từ ${formatDateTime(item.payments_stopped_at)}${
              item.stoppedDurationDays !== null
                ? ` (${item.stoppedDurationDays === 0 ? "dưới 1 ngày" : `${COUNT.format(item.stoppedDurationDays)} ngày`})`
                : ""
            }.`}
          >
            {item.payments_stopped_note && (
              <p className="whitespace-pre-line">Ghi chú công khai: {item.payments_stopped_note}</p>
            )}
          </Callout>
          <div className="space-y-4 border-t border-border pt-6">
            <details
              className="group/resume rounded-md border border-border bg-surface/50 p-4"
              data-payment-request-action="resume"
            >
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-primary underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden">
                <ChevronDownIcon
                  width={20}
                  height={20}
                  className="shrink-0 -rotate-90 transition-transform duration-150 group-open/resume:rotate-0 motion-reduce:transition-none"
                />
                <span>Mở lại yêu cầu thanh toán</span>
                <span className="sr-only">: {item.title}</span>
              </summary>
              <ActionForm
                action={setPaymentRequestsStopped.bind(null, item.id)}
                confirm="Mở lại yêu cầu thanh toán? Trang thanh toán hiện lại và người ủng hộ đang chờ thanh toán được báo."
                className="mt-4 max-w-160 space-y-4"
              >
                <input type="hidden" name="action" value="resume" />
                <Field htmlFor={`resume-reason-${item.id}`} label="Lý do mở lại (nội bộ)">
                  <textarea
                    id={`resume-reason-${item.id}`}
                    name="reason"
                    className="field"
                    rows={2}
                    required
                    maxLength={STOP_REASON_MAX}
                  />
                </Field>
                <SubmitButton>Mở lại yêu cầu thanh toán</SubmitButton>
              </ActionForm>
            </details>
            <details
              className="group/edit-note rounded-md border border-border bg-surface/50 p-4"
              data-payment-request-action="edit_note"
            >
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline [&::-webkit-details-marker]:hidden">
                <ChevronDownIcon
                  width={20}
                  height={20}
                  className="shrink-0 -rotate-90 transition-transform duration-150 group-open/edit-note:rotate-0 motion-reduce:transition-none"
                />
                <span>Đổi ghi chú công khai</span>
                <span className="sr-only">: {item.title}</span>
              </summary>
              <div className="mt-4 max-w-160">
                <StopForm campaign={item} />
              </div>
            </details>
          </div>
        </>
      ) : (
        <div className="border-t border-border pt-6">
          <details
            className="group/stop rounded-md border border-border bg-surface/50 p-4"
            data-payment-request-action="stop"
          >
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-danger underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden">
              <ChevronDownIcon
                width={20}
                height={20}
                className="shrink-0 -rotate-90 transition-transform duration-150 group-open/stop:rotate-0 motion-reduce:transition-none"
              />
              <span>Tạm dừng yêu cầu thanh toán</span>
              <span className="sr-only">: {item.title}</span>
            </summary>
            <div className="mt-4 max-w-160">
              <StopForm campaign={item} />
            </div>
          </details>
        </div>
      )}
    </ItemCard>
  )
}

/** Stops the payment requests, or changes the public note of a stop (no new notices then). */
function StopForm({ campaign }: { campaign: AdminPaymentRequestItem }) {
  const stopped = campaign.isStopped
  return (
    <ActionForm
      action={setPaymentRequestsStopped.bind(null, campaign.id)}
      confirm={
        stopped
          ? "Đổi ghi chú công khai của lần tạm dừng này?"
          : "Tạm dừng yêu cầu thanh toán của dự án này? Người ủng hộ đang chờ thanh toán và người tạo dự án sẽ được báo, trang dự án hiện ghi chú công khai."
      }
      className="space-y-6"
    >
      <input type="hidden" name="action" value="stop" />
      <Field
        htmlFor={`stop-reason-${campaign.id}`}
        label={stopped ? "Lý do đổi ghi chú (nội bộ)" : "Lý do tạm dừng (nội bộ, ghi vào nhật ký kiểm toán)"}
      >
        <textarea
          id={`stop-reason-${campaign.id}`}
          name="reason"
          className="field"
          rows={2}
          required
          maxLength={STOP_REASON_MAX}
          placeholder={stopped ? undefined : "Ví dụ: báo cáo gian lận, đã đối chiếu bằng chứng."}
        />
      </Field>
      <Field htmlFor={`stop-note-${campaign.id}`} label="Ghi chú công khai (người ủng hộ và trang dự án thấy)">
        <textarea
          id={`stop-note-${campaign.id}`}
          name="public_note"
          className="field"
          rows={2}
          required
          maxLength={STOP_PUBLIC_NOTE_MAX}
          defaultValue={campaign.payments_stopped_note ?? ""}
          placeholder="Ví dụ: Give đang xác minh dự án này. Đừng chuyển tiền cho tới khi có thông báo mới."
        />
      </Field>
      <SubmitButton className={stopped ? "btn-secondary" : "btn-danger"}>
        {stopped ? "Đổi ghi chú công khai" : "Tạm dừng yêu cầu thanh toán"}
      </SubmitButton>
    </ActionForm>
  )
}
