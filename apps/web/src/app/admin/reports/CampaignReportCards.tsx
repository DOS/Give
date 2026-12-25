import type { ReactNode } from "react"

import { StatusBadge, TypeBadge, VerificationBadge } from "@/components/badges"
import { StatusHistory, type CampaignStatusEvent } from "@/components/campaign/StatusHistory"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import { MachineId } from "@/components/ui/RefCode"
import {
  formatReportAge,
  MODERATION_NOTE_MAX,
  REPORT_ACTION_LABELS,
  REPORT_REASON_LABELS,
  REPORT_STATUS_LABELS,
  type AdminReportResolvedItem,
  type AdminReportsSlaBucket,
  type AdminReportUnresolvedItem,
  type CampaignReportActionTaken,
  type ReportedCampaign,
} from "@/lib/admin-reports-workbench"
import { formatDateTime } from "@/lib/format"
import { STOP_PUBLIC_NOTE_MAX } from "@/lib/payment-requests"

import { Fact, Facts, ItemActions, ItemCard } from "../_components/ui"
import { moderateCampaignReports } from "./actions"

const ACTION_TONES: Record<CampaignReportActionTaken, BadgeTone> = {
  asked_organizer: "warning",
  dismissed: "neutral",
  suspended: "danger",
  stopped_payment_requests: "danger",
}

const SLA_TONES: Record<AdminReportsSlaBucket, BadgeTone> = {
  urgent: "danger",
  warning: "warning",
  fresh: "info",
}

function slaBadgeLabel(item: AdminReportUnresolvedItem): string | null {
  if (item.waitHours === null) return null
  const age = formatReportAge(item.waitHours)
  switch (item.slaBucket) {
    case "urgent":
      return `Quá hạn SLA · ${age}`
    case "warning":
      return `Chờ xử lý · ${age}`
    case "fresh":
      return `Mới · ${age}`
  }
}

export function CampaignHeading({
  campaign,
  fallbackId,
  extraBadges,
}: {
  campaign: ReportedCampaign | null
  fallbackId: string
  extraBadges?: ReactNode
}) {
  const hasBadges = Boolean(campaign || extraBadges)
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1 basis-64">
        {hasBadges && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {campaign && (
              <>
                <TypeBadge type={campaign.type} />
                <StatusBadge status={campaign.status} />
                {campaign.payments_stopped_at && (
                  <Badge tone="danger" wrap>
                    Đã tạm dừng thanh toán
                  </Badge>
                )}
              </>
            )}
            {extraBadges}
          </div>
        )}
        <h3 className="mt-2 text-h3 break-words">{campaign ? campaign.title : <MachineId>{fallbackId}</MachineId>}</h3>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ButtonLink
          href={`/admin/ai-screening?campaignId=${encodeURIComponent(campaign?.id ?? fallbackId)}`}
          variant="secondary"
          className="min-h-11"
        >
          Thẩm định AI<span className="sr-only">: {campaign ? campaign.title : fallbackId}</span>
        </ButtonLink>
        {campaign && (
          <ButtonLink
            href={`/chien-dich/${campaign.slug}`}
            variant="secondary"
            target="_blank"
            rel="noopener noreferrer"
          >
            Xem chiến dịch<span className="sr-only">: {campaign.title} (mở thẻ mới)</span>
          </ButtonLink>
        )}
      </div>
    </div>
  )
}

export function UnresolvedCampaignCard({
  item,
  selfId,
  statusEvents,
}: {
  item: AdminReportUnresolvedItem
  selfId: string
  statusEvents: readonly CampaignStatusEvent[]
}) {
  const { campaign, reports, open_count, awaiting_count, canSuspend, canStopPayments, isEnforcementEligible } = item
  const organizer = campaign?.organizer ?? null
  const own = campaign?.organizer_id === selfId
  const slaLabel = slaBadgeLabel(item)

  const countsText = [
    open_count > 0 ? `${open_count} chờ xem xét` : null,
    awaiting_count > 0 ? `${awaiting_count} chờ người tổ chức phản hồi` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const noteHintId = `note-hint-${item.campaign_id}`
  const inquiryAndDismissForm = (
    <ActionForm action={moderateCampaignReports.bind(null, item.campaign_id)} className="space-y-6" resetOnSuccess>
      <Field
        htmlFor={`note-${item.campaign_id}`}
        hintId={noteHintId}
        label={open_count > 0 ? "Câu hỏi gửi người tổ chức hoặc lý do bác bỏ" : "Lý do bác bỏ (lưu nhật ký kiểm toán)"}
        hint={
          open_count > 0
            ? "Người tổ chức chỉ nhận câu hỏi của bạn, không biết ai báo cáo hay nội dung người báo cáo viết."
            : "Tất cả báo cáo đang mở đều đã được gửi câu hỏi cho người tổ chức."
        }
      >
        <textarea
          id={`note-${item.campaign_id}`}
          aria-describedby={noteHintId}
          name="reason"
          rows={2}
          required
          maxLength={MODERATION_NOTE_MAX}
          placeholder={
            open_count > 0
              ? "Ví dụ: Đề nghị bổ sung giấy xác nhận của bệnh viện trước ngày…"
              : "Ví dụ: Người tổ chức đã bổ sung chứng từ hợp lệ."
          }
          className="field"
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        {open_count > 0 && (
          <SubmitButton name="action" value="ask_organizer" className="btn-primary">
            Hỏi người tổ chức
          </SubmitButton>
        )}
        <SubmitButton name="action" value="dismiss" className="btn-secondary">
          Bác bỏ báo cáo
        </SubmitButton>
      </div>
    </ActionForm>
  )

  return (
    <ItemCard>
      <CampaignHeading
        campaign={campaign}
        fallbackId={item.campaign_id}
        extraBadges={
          slaLabel ? (
            <Badge tone={SLA_TONES[item.slaBucket]} wrap>
              {slaLabel}
            </Badge>
          ) : undefined
        }
      />

      <Facts columns={3}>
        <Fact label="Báo cáo chưa chốt">{countsText}</Fact>
        <Fact label="Báo cáo sớm nhất">{formatDateTime(item.earliestReportAt ?? reports[0].created_at)}</Fact>
        <Fact label="Người tổ chức">
          {organizer ? (
            <span className="flex flex-wrap items-center gap-2">
              {organizer.display_name} ({organizer.legal_name},{" "}
              {organizer.kind === "organization" ? "tổ chức" : "cá nhân"})
              <VerificationBadge status={organizer.verification_status} />
            </span>
          ) : (
            "—"
          )}
        </Fact>
      </Facts>

      {campaign?.status === "suspended" && (
        <Callout tone="danger">
          <p className="max-w-[68ch] break-words whitespace-pre-line">
            Chiến dịch này đã ở trạng thái tạm dừng{campaign.review_note ? `: ${campaign.review_note}` : "."}
          </p>
        </Callout>
      )}
      {campaign?.payments_stopped_at && (
        <Callout
          tone="danger"
          title={`Đã tạm dừng yêu cầu thanh toán từ ${formatDateTime(campaign.payments_stopped_at)}.`}
        >
          {campaign.payments_stopped_note && (
            <p className="max-w-[68ch] break-words whitespace-pre-line">
              Ghi chú công khai: {campaign.payments_stopped_note}
            </p>
          )}
        </Callout>
      )}

      <div>
        <p className="font-semibold text-fg">Nội dung báo cáo ({reports.length})</p>
        <ul className="mt-3 divide-y divide-border border-t border-border">
          {reports.map((report) => (
            <li key={report.id} className="space-y-1 py-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-fg">
                  {REPORT_REASON_LABELS[report.reason_code] ?? report.reason_code}
                </span>
                <Badge tone={report.status === "awaiting_organizer" ? "warning" : "info"} wrap>
                  {REPORT_STATUS_LABELS[report.status]}
                </Badge>
                <span className="text-muted">{formatDateTime(report.created_at)}</span>
              </div>
              <p className="max-w-[68ch] break-words whitespace-pre-line text-fg">
                {report.details ?? <span className="text-muted">(không ghi chi tiết)</span>}
              </p>
              {report.status === "awaiting_organizer" && report.resolution_note && (
                <p className="max-w-[68ch] text-sm break-words whitespace-pre-line text-muted">
                  Đã hỏi người tổ chức ({formatDateTime(report.handled_at)}): {report.resolution_note}
                </p>
              )}
            </li>
          ))}
        </ul>
      </div>

      <StatusHistory events={statusEvents} campaignTitle={campaign?.title ?? item.campaign_id} />

      {own ? (
        <Callout tone="warning">Đây là chiến dịch của bạn; một kiểm duyệt viên khác cần xử lý các báo cáo này.</Callout>
      ) : isEnforcementEligible && campaign ? (
        <ItemActions>
          {inquiryAndDismissForm}
          {canSuspend ? (
            <SuspendForm campaign={campaign} />
          ) : canStopPayments ? (
            <StopPaymentRequestsForm campaign={campaign} />
          ) : null}
        </ItemActions>
      ) : (
        <div className="space-y-4 border-t border-border pt-6">
          <div className="max-w-160">{inquiryAndDismissForm}</div>
          {campaign && (
            <p className="max-w-[68ch] text-sm text-muted">
              Chiến dịch đã kết thúc gây quỹ nên không còn tạm dừng được; bạn vẫn có thể hỏi người tổ chức hoặc bác bỏ
              báo cáo.
            </p>
          )}
        </div>
      )}
    </ItemCard>
  )
}

function SuspendForm({ campaign }: { campaign: ReportedCampaign }) {
  const alreadySuspended = campaign.status === "suspended"
  return (
    <details className="group/suspend" data-report-action="suspend">
      <summary
        className={`inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden ${
          alreadySuspended ? "text-fg hover:text-primary" : "text-danger"
        }`}
      >
        <ChevronDownIcon
          width={20}
          height={20}
          className="shrink-0 -rotate-90 transition-transform duration-150 group-open/suspend:rotate-0 motion-reduce:transition-none"
        />
        <span>{alreadySuspended ? "Chốt theo trạng thái tạm dừng" : "Tạm dừng chiến dịch"}</span>
        <span className="sr-only">: {campaign.title}</span>
      </summary>
      <ActionForm
        action={moderateCampaignReports.bind(null, campaign.id)}
        confirm={
          alreadySuspended
            ? undefined
            : "Tạm dừng chiến dịch này? Chiến dịch sẽ ẩn khỏi trang công khai ngay và các báo cáo đang mở được đánh dấu đã xử lý."
        }
        className="mt-4 space-y-6"
      >
        <input type="hidden" name="action" value="suspend" />
        <Field
          htmlFor={`suspend-reason-${campaign.id}`}
          label={
            alreadySuspended
              ? "Ghi chú chốt báo cáo theo trạng thái tạm dừng"
              : "Lý do tạm dừng (người tổ chức thấy trên trang quản lý)"
          }
        >
          <textarea
            id={`suspend-reason-${campaign.id}`}
            name="reason"
            rows={2}
            required
            maxLength={MODERATION_NOTE_MAX}
            placeholder="Ví dụ: Chưa đối chiếu được giấy tờ xác nhận của đơn vị thụ hưởng."
            className="field"
          />
        </Field>
        <SubmitButton className={alreadySuspended ? "btn-secondary" : "btn-danger"}>
          {alreadySuspended ? "Chốt theo trạng thái tạm dừng" : "Tạm dừng chiến dịch"}
        </SubmitButton>
      </ActionForm>
    </details>
  )
}

function StopPaymentRequestsForm({ campaign }: { campaign: ReportedCampaign }) {
  const stopped = !!campaign.payments_stopped_at
  return (
    <details className="group/stop-payments" data-report-action="stop_payment_requests">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-danger underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden">
        <ChevronDownIcon
          width={20}
          height={20}
          className="shrink-0 -rotate-90 transition-transform duration-150 group-open/stop-payments:rotate-0 motion-reduce:transition-none"
        />
        <span>{stopped ? "Cập nhật tạm dừng thanh toán" : "Tạm dừng yêu cầu thanh toán"}</span>
        <span className="sr-only">: {campaign.title}</span>
      </summary>
      <ActionForm
        action={moderateCampaignReports.bind(null, campaign.id)}
        confirm={
          stopped
            ? "Cập nhật ghi chú công khai của lần tạm dừng này và chốt các báo cáo đang mở?"
            : "Tạm dừng yêu cầu thanh toán của dự án này? Người ủng hộ đang chờ thanh toán và người tạo dự án sẽ được báo, trang dự án hiện ghi chú công khai."
        }
        className="mt-4 space-y-6"
      >
        <input type="hidden" name="action" value="stop_payment_requests" />
        <Field htmlFor={`stop-reason-${campaign.id}`} label="Lý do tạm dừng (nội bộ, ghi vào nhật ký kiểm toán)">
          <textarea
            id={`stop-reason-${campaign.id}`}
            name="reason"
            rows={2}
            required
            maxLength={MODERATION_NOTE_MAX}
            placeholder="Ví dụ: Có báo cáo gian lận, đang đối chiếu bằng chứng với người tạo dự án."
            className="field"
          />
        </Field>
        <Field htmlFor={`stop-note-${campaign.id}`} label="Ghi chú công khai (người ủng hộ và trang dự án thấy)">
          <textarea
            id={`stop-note-${campaign.id}`}
            name="public_note"
            rows={2}
            required
            maxLength={STOP_PUBLIC_NOTE_MAX}
            defaultValue={campaign.payments_stopped_note ?? ""}
            placeholder="Ví dụ: Give đang xác minh dự án này. Đừng chuyển tiền cho tới khi có thông báo mới."
            className="field"
          />
        </Field>
        <SubmitButton className="btn-danger">
          {stopped ? "Cập nhật tạm dừng thanh toán" : "Tạm dừng yêu cầu thanh toán"}
        </SubmitButton>
      </ActionForm>
    </details>
  )
}

export function ResolvedCampaignCard({ item }: { item: AdminReportResolvedItem }) {
  const { campaign, latest, reports } = item
  const action = latest.action_taken
  return (
    <ItemCard>
      <CampaignHeading
        campaign={campaign}
        fallbackId={item.campaign_id}
        extraBadges={
          action ? (
            <Badge tone={ACTION_TONES[action]} wrap>
              {REPORT_ACTION_LABELS[action]}
            </Badge>
          ) : undefined
        }
      />
      <Facts columns={2}>
        <Fact label="Xử lý gần nhất">{formatDateTime(latest.handled_at)}</Fact>
        <Fact label="Số báo cáo đã chốt (trong 50 gần nhất)">{reports.length}</Fact>
        {latest.resolution_note && (
          <Fact label="Ghi chú kiểm duyệt" wide>
            <p className="max-w-[68ch] break-words whitespace-pre-line">{latest.resolution_note}</p>
          </Fact>
        )}
      </Facts>
    </ItemCard>
  )
}
