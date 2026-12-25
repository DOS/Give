import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { Callout } from "@/components/ui/Callout"
import { ChevronDownIcon } from "@/components/ui/icons"
import { MachineId } from "@/components/ui/RefCode"
import { formatDateTime } from "@/lib/format"
import {
  formatTingeeReconcileReason,
  MAX_DISMISS_NOTE_LENGTH,
  RECONCILE_ALERTS_PAGE,
  reconcileAlertLabel,
  type TingeeReconcileAlert,
} from "@/lib/inbound"

import { AdminSection, ItemCard, ItemList } from "../_components/ui"
import { dismissTingeeReconcileAlert } from "./actions"

const COUNT = new Intl.NumberFormat("vi-VN")

function strDetail(details: Record<string, unknown>, key: string): string | null {
  const value = details[key]
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed !== "" ? trimmed : null
}

function numDetail(details: Record<string, unknown>, key: string): number | null {
  const value = details[key]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function ReconcileAlertCard({
  alert,
  accountLabel,
  resumeAccountLabels,
}: {
  alert: TingeeReconcileAlert
  accountLabel: string | undefined
  resumeAccountLabels: ReadonlyMap<string, string>
}) {
  const details =
    alert.details && typeof alert.details === "object" && !Array.isArray(alert.details) ? alert.details : {}
  const bankBin = strDetail(details, "bankBin")
  const existingBankTxId = strDetail(details, "existingBankTransactionId")
  const candidateCount = numDetail(details, "candidateCount")
  const cashFlowSource = strDetail(details, "cashFlowSource")
  const currency = strDetail(details, "currency")
  const missingCount = numDetail(details, "missingCount")
  const day = strDetail(details, "day")
  const httpStatus = numDetail(details, "httpStatus")
  const tingeeStatus = strDetail(details, "tingeeStatus")
  const tingeeCode = strDetail(details, "tingeeCode")
  const skippedCount = numDetail(details, "skippedCount")
  const formattedReason = formatTingeeReconcileReason(strDetail(details, "reason"), resumeAccountLabels)

  const isError = alert.severity === "error"
  const noteFieldId = `reconcile-alert-note-${alert.id}`

  return (
    <ItemCard>
      <div className="space-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone={isError ? "danger" : "warning"} wrap>
            {isError ? "Lỗi" : "Cảnh báo"}
          </Badge>
          <Badge tone="neutral" wrap className="tabular-nums">
            {COUNT.format(alert.occurrence_count)} lần ghi nhận
          </Badge>
          <Badge tone="neutral" wrap>
            Đối soát Tingee
          </Badge>
        </div>

        <p className="text-sm text-muted">
          {accountLabel ?? (bankBin ? `BIN ${bankBin}` : "Tài khoản nhận")} · phát hiện lần đầu{" "}
          {formatDateTime(alert.first_seen_at)}
          {alert.last_seen_at !== alert.first_seen_at ? ` · gần nhất ${formatDateTime(alert.last_seen_at)}` : ""}
        </p>

        <Callout tone={isError ? "danger" : "warning"} title={reconcileAlertLabel(alert.alert_code)}>
          <div className="space-y-1 text-sm">
            <p>
              Mã cảnh báo: <MachineId className="text-muted">{alert.alert_code}</MachineId>
              {alert.transaction_id ? (
                <>
                  {" "}
                  · Mã giao dịch Tingee: <MachineId>{alert.transaction_id}</MachineId>
                </>
              ) : null}
              {bankBin ? ` · BIN: ${bankBin}` : ""}
            </p>

            {(existingBankTxId ||
              candidateCount !== null ||
              cashFlowSource ||
              currency ||
              missingCount !== null ||
              day ||
              httpStatus !== null ||
              tingeeStatus ||
              tingeeCode ||
              skippedCount !== null ||
              formattedReason) && (
              <p className="break-words text-muted">
                {[
                  existingBankTxId ? (
                    <span key="existing">
                      Giao dịch liên quan: <MachineId>{existingBankTxId}</MachineId>
                    </span>
                  ) : null,
                  candidateCount !== null ? (
                    <span key="candidates" className="tabular-nums">
                      Số giao dịch trùng khả dĩ: {COUNT.format(candidateCount)}
                    </span>
                  ) : null,
                  cashFlowSource ? <span key="source">Nguồn tiền: {cashFlowSource}</span> : null,
                  currency ? <span key="currency">Loại tiền: {currency}</span> : null,
                  missingCount !== null ? (
                    <span key="missing" className="tabular-nums">
                      Thiếu trên Tingee: {COUNT.format(missingCount)} giao dịch
                    </span>
                  ) : null,
                  day ? <span key="day">Ngày đối soát: {day}</span> : null,
                  httpStatus !== null ? (
                    <span key="http" className="tabular-nums">
                      HTTP {httpStatus}
                    </span>
                  ) : null,
                  tingeeStatus ? <span key="status">Trạng thái liên kết: {tingeeStatus}</span> : null,
                  tingeeCode ? (
                    <span key="tcode">
                      Mã Tingee: <MachineId className="text-muted">{tingeeCode}</MachineId>
                    </span>
                  ) : null,
                  skippedCount !== null ? (
                    <span key="skipped" className="tabular-nums">
                      Chưa quét xong: {COUNT.format(skippedCount)} liên kết
                    </span>
                  ) : null,
                  formattedReason ? (
                    formattedReason.kind === "resume_account" ? (
                      <span key="reason">
                        Tạm dừng tại tài khoản:{" "}
                        <span className="font-medium text-fg tabular-nums">{formattedReason.accountLabel}</span>
                      </span>
                    ) : formattedReason.kind === "resume_link_fallback" ? (
                      <span key="reason">
                        Tạm dừng tại liên kết:{" "}
                        <MachineId className="text-muted">{formattedReason.shortLinkId}</MachineId>
                      </span>
                    ) : formattedReason.kind === "raw_code" ? (
                      <span key="reason">
                        Chi tiết: <MachineId className="text-muted">{formattedReason.code}</MachineId>
                      </span>
                    ) : (
                      <span key="reason" className="tabular-nums">
                        Chi tiết: {formattedReason.text}
                      </span>
                    )
                  ) : null,
                ]
                  .filter(Boolean)
                  .map((part, idx) => (
                    <span key={idx}>
                      {idx > 0 ? " · " : null}
                      {part}
                    </span>
                  ))}
              </p>
            )}
          </div>
        </Callout>

        <p className="text-muted">
          <MachineId>{alert.id}</MachineId>
        </p>
      </div>

      <div className="border-t border-border pt-6">
        <details
          className="group/dismiss-alert rounded-md border border-border bg-surface/50 p-4"
          data-reconcile-alert-action="dismiss"
        >
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/dismiss-alert:rotate-0 motion-reduce:transition-none"
            />
            <span>Đánh dấu đã xử lý cảnh báo</span>
            <span className="sr-only">: {alert.id}</span>
          </summary>
          <ActionForm
            action={dismissTingeeReconcileAlert.bind(null, alert.id)}
            confirm="Đánh dấu đã xử lý cảnh báo đối soát Tingee này? Ghi chú sẽ được lưu vào nhật ký kiểm toán."
            className="mt-4 max-w-160 space-y-3"
          >
            <label htmlFor={noteFieldId} className="label">
              Ghi chú xử lý
            </label>
            <textarea
              id={noteFieldId}
              name="note"
              required
              rows={2}
              maxLength={MAX_DISMISS_NOTE_LENGTH}
              className="field"
              placeholder="Ghi rõ cách đã kiểm tra và xử lý (bắt buộc), ví dụ: đã đối chiếu sao kê và khớp giao dịch"
            />
            <SubmitButton className="btn-secondary">Đánh dấu đã xử lý</SubmitButton>
          </ActionForm>
        </details>
      </div>
    </ItemCard>
  )
}

const EMPTY_RESUME_ACCOUNT_LABELS: ReadonlyMap<string, string> = new Map()

/**
 * Open Tingee daily reconciliation alerts for finance/admin staff
 * (`/admin/inbound#tingee-reconcile-alerts`, DOS/Give#855).
 */
export function TingeeReconcileAlertsSection({
  alerts,
  isTruncated = false,
  accountLabels,
  resumeAccountLabels = EMPTY_RESUME_ACCOUNT_LABELS,
}: {
  alerts: readonly TingeeReconcileAlert[]
  isTruncated?: boolean
  accountLabels: ReadonlyMap<string, string>
  resumeAccountLabels?: ReadonlyMap<string, string>
}) {
  return (
    <AdminSection
      id="tingee-reconcile-alerts"
      title="Cảnh báo đối soát Tingee"
      count={isTruncated ? `${COUNT.format(alerts.length)}+` : alerts.length}
      lead={
        alerts.length > 0
          ? "Các giao dịch hoặc kết nối Tingee cần bộ phận tài chính kiểm tra từ phiên đối soát hằng ngày. Ghi rõ cách đã xử lý để đóng cảnh báo."
          : undefined
      }
    >
      {isTruncated && (
        <Callout
          tone="warning"
          title={`Danh sách vượt quá giới hạn hiển thị ${COUNT.format(RECONCILE_ALERTS_PAGE)} cảnh báo`}
        >
          <p className="text-sm">
            Trang hiển thị {COUNT.format(alerts.length)} cảnh báo xuất hiện gần nhất. Hãy xử lý bớt để hiển thị các cảnh
            báo còn lại.
          </p>
        </Callout>
      )}
      {alerts.length === 0 ? (
        <p className="text-sm text-muted">Không có cảnh báo đối soát Tingee nào đang chờ xử lý.</p>
      ) : (
        <ItemList>
          {alerts.map((alert) => (
            <ReconcileAlertCard
              key={alert.id}
              alert={alert}
              accountLabel={accountLabels.get(alert.receiving_account_id)}
              resumeAccountLabels={resumeAccountLabels}
            />
          ))}
        </ItemList>
      )}
    </AdminSection>
  )
}
