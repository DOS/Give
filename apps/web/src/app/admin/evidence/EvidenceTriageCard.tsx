import Image from "next/image"
import Link from "next/link"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import {
  EVIDENCE_STATUS_LABELS,
  type AdminEvidenceItem,
  type EvidenceModerationStatus,
} from "@/lib/admin-evidence-workbench"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { EVIDENCE_KINDS } from "@/lib/statement"

import { moderateEvidence } from "./actions"

const STATUS_BADGE_TONES: Record<EvidenceModerationStatus, BadgeTone> = {
  reported: "warning",
  hidden: "danger",
  active: "brand",
}

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Single evidence triage card for `/admin/evidence` (DOS/Give#456).
 *
 * - Strictly renders evidence previews through the validated `/media/evidence`
 *   (for reported/hidden/moderated items) or `/media/public/evidence` (for
 *   unreported, unmoderated active public items) route — never raw public
 *   storage URLs or unvalidated paths.
 * - Preserves 100% of the existing `moderateEvidence` hide/unhide server action
 *   and `give.audit_log` trail.
 * - Displays zero reporter identity (only anonymous report reasons and times).
 */
export function EvidenceTriageCard({ item }: { item: AdminEvidenceItem }) {
  const kindLabel = EVIDENCE_KINDS[item.kind] ?? item.kind
  const statusLabel = EVIDENCE_STATUS_LABELS[item.status]
  const bookedLabel = item.transactionBookedAt
    ? item.transactionBookedDateOnly
      ? formatDate(item.transactionBookedAt)
      : formatDateTime(item.transactionBookedAt)
    : null

  return (
    <li className="flex min-w-0 flex-col gap-6 card p-4 sm:flex-row sm:p-6">
      {item.previewUrl ? (
        <a
          href={item.previewUrl}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 self-start rounded"
          aria-label={`${kindLabel}: mở ảnh cỡ đầy đủ trong thẻ mới`}
        >
          <Image
            src={item.previewUrl}
            alt={kindLabel}
            width={192}
            height={192}
            unoptimized
            className="h-48 w-48 rounded border border-border bg-surface object-contain"
          />
        </a>
      ) : (
        <div
          role="img"
          aria-label="Đường dẫn ảnh chứng từ không hợp lệ"
          className="flex h-48 w-48 shrink-0 items-center justify-center self-start rounded border border-border bg-surface p-4 text-center text-sm text-muted"
        >
          Không thể xem trước ảnh do đường dẫn chưa hợp lệ
        </div>
      )}

      <div className="min-w-0 flex-1 space-y-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_BADGE_TONES[item.status]}>{statusLabel}</Badge>
            <Badge>{kindLabel}</Badge>
            {item.openReportCount > 0 && (
              <Badge tone="danger" className="tabular-nums">
                {COUNT.format(item.openReportCount)} báo cáo mở
              </Badge>
            )}
          </div>

          <p className="text-sm text-muted">
            Tải lên {formatDateTime(item.uploadedAt)}
            {item.statementPath && item.campaignTitle && (
              <>
                {" · "}
                <Link href={item.statementPath} className="link" target="_blank">
                  {item.campaignTitle}
                  <span className="sr-only"> (mở thẻ mới)</span>
                </Link>
              </>
            )}
          </p>

          {(bookedLabel || item.transactionAmountVnd !== null || item.transactionAsset) && (
            <p className="text-sm text-muted tabular-nums">
              Giao dịch chi: {bookedLabel ?? "Chưa rõ ngày hạch toán"}
              {item.transactionAmountVnd !== null
                ? ` · ${formatVnd(item.transactionAmountVnd)}`
                : item.transactionAsset && item.transactionAsset !== "VND"
                  ? ` · Đơn vị ngoài VND (${item.transactionAsset})`
                  : ""}
            </p>
          )}
        </div>

        {item.isHidden && (
          <Callout tone="danger">
            Đang ẩn từ {formatDateTime(item.moderatedAt)}
            {item.moderationReason ? `: ${item.moderationReason}` : ""}
          </Callout>
        )}

        {item.reports.length > 0 && (
          <div>
            <p className="font-semibold text-fg">{COUNT.format(item.reports.length)} báo cáo đang mở</p>
            <ul className="mt-2 list-disc space-y-1 pl-6 text-fg">
              {item.reports.map((report) => (
                <li key={report.id} className="break-words">
                  {report.reason ?? <span className="text-muted">(không ghi lý do)</span>}{" "}
                  <span className="text-sm text-muted">{formatDateTime(report.created_at)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {item.isHidden ? (
          <div className="border-t border-border pt-4">
            <details className="group/show-evidence" data-evidence-action="show">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline [&::-webkit-details-marker]:hidden">
                <ChevronDownIcon
                  width={20}
                  height={20}
                  className="shrink-0 -rotate-90 transition-transform duration-150 group-open/show-evidence:rotate-0 motion-reduce:transition-none"
                />
                <span>Hiện lại ảnh chứng từ</span>
                <span className="sr-only">: {kindLabel}</span>
              </summary>
              <ActionForm
                action={moderateEvidence.bind(null, item.evidenceId)}
                confirm="Hiện lại ảnh chứng từ này trên sao kê công khai?"
                className="mt-4 max-w-160 space-y-4"
              >
                <Field
                  htmlFor={`reason-${item.evidenceId}`}
                  label="Lý do hiện lại (không bắt buộc, lưu nhật ký kiểm toán)"
                  hint="Ví dụ: Đã đối chiếu lại, ảnh không chứa thông tin cá nhân cần che theo NĐ 13/2023."
                >
                  <input id={`reason-${item.evidenceId}`} name="reason" maxLength={500} className="field" />
                </Field>
                <SubmitButton name="decision" value="show" className="btn-secondary">
                  Hiện lại ảnh
                </SubmitButton>
              </ActionForm>
            </details>
          </div>
        ) : (
          <div className="space-y-4 border-t border-border pt-4">
            <ActionForm action={moderateEvidence.bind(null, item.evidenceId)} className="max-w-160 space-y-3">
              <Field
                htmlFor={`keep-reason-${item.evidenceId}`}
                label="Ghi chú khi giữ ảnh (không bắt buộc)"
                hint="Lưu nhật ký kiểm toán nếu cần giải thích lý do bác bỏ báo cáo."
              >
                <input id={`keep-reason-${item.evidenceId}`} name="reason" maxLength={500} className="field" />
              </Field>
              <SubmitButton name="decision" value="show" className="btn-secondary">
                Giữ ảnh
              </SubmitButton>
            </ActionForm>

            <details className="group/hide-evidence" data-evidence-action="hide">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-danger underline-offset-[0.2em] hover:underline [&::-webkit-details-marker]:hidden">
                <ChevronDownIcon
                  width={20}
                  height={20}
                  className="shrink-0 -rotate-90 transition-transform duration-150 group-open/hide-evidence:rotate-0 motion-reduce:transition-none"
                />
                <span>Ẩn ảnh chứng từ</span>
                <span className="sr-only">: {kindLabel}</span>
              </summary>
              <ActionForm
                action={moderateEvidence.bind(null, item.evidenceId)}
                confirm="Ẩn ảnh chứng từ này khỏi sao kê công khai? Người tổ chức vẫn thấy ảnh để tải lại bản đã che."
                className="mt-4 max-w-160 space-y-4"
              >
                <Field
                  htmlFor={`reason-${item.evidenceId}`}
                  label="Lý do ẩn ảnh (bắt buộc)"
                  hint="Ví dụ: Lộ số CCCD, số điện thoại, địa chỉ nhà riêng hoặc hồ sơ bệnh án theo NĐ 13/2023."
                >
                  <input id={`reason-${item.evidenceId}`} name="reason" required maxLength={500} className="field" />
                </Field>
                <SubmitButton name="decision" value="hide" className="btn-danger">
                  Ẩn ảnh
                </SubmitButton>
              </ActionForm>
            </details>
          </div>
        )}
      </div>
    </li>
  )
}
