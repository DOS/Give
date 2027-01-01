import Link from "next/link"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, CloseIcon } from "@/components/ui/icons"
import { MachineId } from "@/components/ui/RefCode"
import { TagLink } from "@/components/ui/Tag"
import {
  adminInboundHref,
  countActiveAdminInboundFilters,
  formatDurationHoursVi,
  hasActiveAdminInboundFilters,
  INBOUND_ERROR_CATEGORIES,
  INBOUND_ERROR_CATEGORY_LABELS,
  INBOUND_SORT_LABELS,
  INBOUND_SORT_OPTIONS,
  type AdminInboundFilters,
  type AdminInboundMonitorItem,
  type AdminInboundWorkbenchData,
  type InboundAgeSeverity,
  type OpsHealthStatus,
} from "@/lib/admin-ops-health-workbench"
import { formatDateTime } from "@/lib/format"
import {
  INBOUND_AUDIT_LABELS,
  INBOUND_CHANNEL_LABELS,
  MAX_DISMISS_NOTE_LENGTH,
  PARKED_PAGE,
  RECONCILE_ALERTS_PAGE,
  reconcileAlertLabel,
  type TingeeReconcileAlert,
} from "@/lib/inbound"
import type { AuditEntry } from "@/lib/statement-import"
import type { TingeeSlaMetrics } from "@/server/channels/tingee/sla-metrics"

import { AdminSection, DataTable, ItemCard, ItemList } from "../_components/ui"
import { dismissInboundEvent, retryInboundEvent } from "./actions"
import { TingeeReconcileAlertsSection } from "./TingeeReconcileAlertsSection"
import { TingeeSlaPanel } from "./TingeeSlaPanel"

const COUNT = new Intl.NumberFormat("vi-VN")

function healthBadge(status: OpsHealthStatus) {
  switch (status) {
    case "critical":
      return (
        <Badge tone="danger" wrap>
          Cần xử lý khẩn
        </Badge>
      )
    case "degraded":
      return (
        <Badge tone="warning" wrap>
          Có sự kiện dừng
        </Badge>
      )
    case "healthy":
      return (
        <Badge tone="brand" wrap>
          Ổn định
        </Badge>
      )
  }
}

function ageTone(severity: InboundAgeSeverity): BadgeTone {
  switch (severity) {
    case "critical":
      return "danger"
    case "warning":
      return "warning"
    case "fresh":
      return "neutral"
  }
}

/**
 * Inbound Bank Feeds Health Monitor 2.0 presentation body
 * (`/admin/inbound`, DOS/Give#467).
 *
 * Security invariant: `auditEntries` and `staffNames` are ONLY provided when
 * `isAdmin === true`; finance-only staff never receive or render audit logs.
 */
const EMPTY_ACCOUNT_LABELS: ReadonlyMap<string, string> = new Map()

export function AdminInboundWorkbench({
  workbench,
  filters,
  filteredItems,
  isAdmin,
  auditEntries,
  staffNames,
  reconcileAlerts = [],
  reconcileAlertsTruncated = false,
  reconcileAlertAccountLabels = EMPTY_ACCOUNT_LABELS,
  reconcileAlertResumeAccountLabels = EMPTY_ACCOUNT_LABELS,
  tingeeSla,
}: {
  workbench: AdminInboundWorkbenchData
  filters: AdminInboundFilters
  filteredItems: readonly AdminInboundMonitorItem[]
  isAdmin: boolean
  auditEntries: readonly AuditEntry[]
  staffNames: ReadonlyMap<string, string>
  reconcileAlerts?: readonly TingeeReconcileAlert[]
  reconcileAlertsTruncated?: boolean
  reconcileAlertAccountLabels?: ReadonlyMap<string, string>
  reconcileAlertResumeAccountLabels?: ReadonlyMap<string, string>
  tingeeSla?: TingeeSlaMetrics
}) {
  const { summary } = workbench
  const hasFilters = hasActiveAdminInboundFilters(filters)
  const activeFilterCount = countActiveAdminInboundFilters(filters)
  const resetHref = adminInboundHref()

  const channelEntries = [
    ...Object.entries(INBOUND_CHANNEL_LABELS),
    ...Object.keys(summary.channelCounts)
      .filter((ch) => !Object.hasOwn(INBOUND_CHANNEL_LABELS, ch))
      .map((ch) => [ch, ch] as const),
  ]

  const activeChannels = channelEntries.filter(([ch]) => (summary.channelCounts[ch] ?? 0) > 0)
  const activeErrorCategories = INBOUND_ERROR_CATEGORIES.filter((cat) => summary.errorCategoryCounts[cat] > 0)
  const topErrorCategory = activeErrorCategories.sort(
    (a, b) => summary.errorCategoryCounts[b] - summary.errorCategoryCounts[a]
  )[0]

  const formKey = [filters.channel, filters.error, filters.q, filters.sort].join("\0")

  const hasErrorReconcileAlerts = reconcileAlerts.some((alert) => alert.severity === "error")

  return (
    <div className="space-y-12">
      {reconcileAlerts.length > 0 && (
        <Callout
          tone={hasErrorReconcileAlerts ? "danger" : "warning"}
          title={
            reconcileAlertsTruncated
              ? `Có hơn ${COUNT.format(RECONCILE_ALERTS_PAGE)} cảnh báo đối soát Tingee đang chờ xử lý`
              : `Có ${COUNT.format(reconcileAlerts.length)} cảnh báo đối soát Tingee đang chờ xử lý`
          }
        >
          <p className="text-sm">
            Phiên đối soát tự động phát hiện giao dịch hoặc kết nối Tingee cần nhân viên tài chính kiểm tra.{" "}
            <a href="#tingee-reconcile-alerts" className="link font-medium">
              Xem danh sách cảnh báo
            </a>
          </p>
        </Callout>
      )}

      {summary.isTruncated && (
        <Callout tone="warning" title={`Hàng đợi vượt quá giới hạn hiển thị ${COUNT.format(PARKED_PAGE)} sự kiện`}>
          <p className="text-sm">
            Trang hiển thị {COUNT.format(summary.loadedCount)} sự kiện dừng lâu nhất trên tổng số{" "}
            {COUNT.format(summary.parkedTotal)} sự kiện đang dừng. Bộ lọc và tệp CSV áp dụng trên tập đã tải này.
          </p>
        </Callout>
      )}

      {tingeeSla && <TingeeSlaPanel metrics={tingeeSla} />}

      <section aria-label="Chỉ số sức khỏe sự kiện tiền vào" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <dt className="text-sm text-muted">Sự kiện đang dừng</dt>
              {healthBadge(summary.healthStatus)}
            </div>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.parkedTotal)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {summary.overdue24hCount > 0 ? (
                <span className="font-semibold text-danger">
                  {COUNT.format(summary.overdue24hCount)} sự kiện dừng ≥ 24 giờ
                </span>
              ) : (
                "Không có sự kiện dừng quá 24 giờ"
              )}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Thời gian dừng lâu nhất</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {formatDurationHoursVi(summary.oldestParkedAgeHours)}
            </dd>
            <p className="mt-2 text-sm text-muted">
              {summary.oldestParkedAt
                ? `Dừng từ ${formatDateTime(summary.oldestParkedAt)}`
                : "Mọi kênh tiền vào đang thông suốt"}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Phân bổ theo kênh</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(activeChannels.length)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {activeChannels.length > 0
                ? activeChannels
                    .map(([ch, label]) => `${label}: ${COUNT.format(summary.channelCounts[ch] ?? 0)}`)
                    .join(" · ")
                : "Chưa có kênh nào bị dừng"}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Nhóm lỗi phổ biến</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">
              {topErrorCategory ? COUNT.format(summary.errorCategoryCounts[topErrorCategory]) : "0"}
            </dd>
            <p className="mt-2 text-sm text-muted">
              {topErrorCategory
                ? `${INBOUND_ERROR_CATEGORY_LABELS[topErrorCategory]} (${COUNT.format(activeErrorCategories.length)} nhóm lỗi)`
                : "Không ghi nhận lỗi"}
            </p>
          </div>
        </dl>
      </section>

      <section aria-label="Bộ lọc sự kiện tiền vào" className="min-w-0 space-y-6 print:hidden">
        <div role="group" aria-label="Lọc nhanh theo kênh tiền vào" className="flex flex-wrap items-center gap-2">
          <TagLink href={resetHref} current={!hasFilters}>
            Tất cả kênh ({COUNT.format(summary.parkedTotal)})
          </TagLink>
          {channelEntries.map(([channelKey, label]) => {
            const active = filters.channel === channelKey
            const href = adminInboundHref({
              channel: active ? "all" : channelKey,
              error: filters.error,
              q: filters.q,
              sort: filters.sort,
            })
            return (
              <TagLink key={channelKey} href={href} current={active}>
                {label} ({COUNT.format(summary.channelCounts[channelKey] ?? 0)})
              </TagLink>
            )
          })}
        </div>

        <details
          className="group/filters rounded-md border border-border bg-surface p-4 sm:p-6"
          data-inbound-filters
          open={filters.error !== "all" || filters.q !== "" || filters.sort !== "oldest" ? true : undefined}
        >
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/filters:rotate-0 motion-reduce:transition-none"
            />
            <span>Bộ lọc nâng cao &amp; sắp xếp</span>
          </summary>

          <form
            key={formKey}
            method="get"
            action="/admin/inbound"
            className="mt-4 space-y-6 border-t border-border pt-4"
          >
            {filters.channel !== "all" && <input type="hidden" name="channel" value={filters.channel} />}

            <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
              <Field htmlFor="inbound-error" label="Nhóm lỗi">
                <select id="inbound-error" name="error" className="field" defaultValue={filters.error}>
                  <option value="all">Tất cả nhóm lỗi</option>
                  {INBOUND_ERROR_CATEGORIES.map((category) => {
                    const count = summary.errorCategoryCounts[category]
                    return (
                      <option key={category} value={category}>
                        {INBOUND_ERROR_CATEGORY_LABELS[category]}
                        {count > 0 ? ` (${COUNT.format(count)})` : ""}
                      </option>
                    )
                  })}
                </select>
              </Field>

              <Field htmlFor="inbound-sort" label="Sắp xếp">
                <select id="inbound-sort" name="sort" className="field" defaultValue={filters.sort}>
                  {INBOUND_SORT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {INBOUND_SORT_LABELS[opt]}
                    </option>
                  ))}
                </select>
              </Field>

              <Field htmlFor="inbound-search" label="Tìm kiếm">
                <input
                  id="inbound-search"
                  type="search"
                  name="q"
                  defaultValue={filters.q}
                  className="field"
                  placeholder="Tài khoản nhận, mã lỗi, kênh hoặc ID..."
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
                Áp dụng bộ lọc
              </button>
              {(hasFilters || filters.sort !== "oldest") && (
                <ButtonLink href={resetHref} variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              )}
            </div>
          </form>
        </details>

        {activeFilterCount > 0 && (
          <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
            {filters.channel !== "all" && (
              <TagLink
                href={adminInboundHref({ channel: "all", error: filters.error, q: filters.q, sort: filters.sort })}
                aria-label={`Bỏ lọc kênh ${INBOUND_CHANNEL_LABELS[filters.channel] ?? filters.channel}`}
              >
                <span>Kênh: {INBOUND_CHANNEL_LABELS[filters.channel] ?? filters.channel}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.error !== "all" && (
              <TagLink
                href={adminInboundHref({ channel: filters.channel, error: "all", q: filters.q, sort: filters.sort })}
                aria-label={`Bỏ lọc nhóm lỗi ${INBOUND_ERROR_CATEGORY_LABELS[filters.error]}`}
              >
                <span>Lỗi: {INBOUND_ERROR_CATEGORY_LABELS[filters.error]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q && (
              <TagLink
                href={adminInboundHref({ channel: filters.channel, error: filters.error, q: "", sort: filters.sort })}
                aria-label="Bỏ từ khóa tìm kiếm"
              >
                <span>Tìm: “{filters.q}”</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            <Link href={resetHref} className="inline-flex min-h-11 items-center link">
              Xóa bộ lọc
            </Link>
          </div>
        )}
      </section>

      <AdminSection
        id="parked"
        title="Đang dừng"
        count={
          hasFilters
            ? `${COUNT.format(filteredItems.length)} / ${COUNT.format(summary.parkedTotal)}`
            : summary.parkedTotal > summary.loadedCount
              ? `${COUNT.format(summary.loadedCount)} cũ nhất / ${COUNT.format(summary.parkedTotal)}`
              : summary.parkedTotal
        }
      >
        {summary.parkedTotal === 0 ? (
          <EmptyState title="Không có sự kiện nào đang dừng.">
            Mọi sao kê và thông báo tiền vào đều đang được xử lý tự động.
          </EmptyState>
        ) : filteredItems.length === 0 ? (
          <EmptyState
            title="Không có sự kiện tiền vào nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            }
          >
            Thử đổi kênh tiền vào, nhóm lỗi hoặc từ khóa tìm kiếm để mở rộng danh sách.
          </EmptyState>
        ) : (
          <ItemList>
            {filteredItems.map((item) => (
              <ParkedEventCard key={item.id} item={item} />
            ))}
          </ItemList>
        )}
      </AdminSection>

      <TingeeReconcileAlertsSection
        alerts={reconcileAlerts}
        isTruncated={reconcileAlertsTruncated}
        accountLabels={reconcileAlertAccountLabels}
        resumeAccountLabels={reconcileAlertResumeAccountLabels}
      />

      {isAdmin && <AuditTrail entries={auditEntries} names={staffNames} />}
    </div>
  )
}

function ParkedEventCard({ item }: { item: AdminInboundMonitorItem }) {
  return (
    <ItemCard>
      <div className="space-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone={ageTone(item.ageSeverity)} wrap className="tabular-nums">
            Dừng {formatDurationHoursVi(item.parkedAgeHours)}
          </Badge>
          <Badge tone="info" wrap>
            {item.errorCategoryLabel}
          </Badge>
          <Badge tone="neutral" wrap>
            {item.channelLabel}
          </Badge>
        </div>

        <p className="text-sm text-muted">
          {item.channelLabel}
          {item.accountLabel ? ` · ${item.accountLabel}` : ""}
          {item.part ? ` · phần ${item.part.number}/${item.part.count} của file` : ""} · nhận lúc{" "}
          {formatDateTime(item.receivedAt)}
        </p>

        <Callout tone="warning" title={item.reasonLabel}>
          <p className="text-sm">
            Mã lỗi: <MachineId className="text-muted">{item.lastError ?? "—"}</MachineId> · đã thử {item.attempts} lần
            {item.lastAttemptAt ? `, lần cuối ${formatDateTime(item.lastAttemptAt)}` : ""} · dừng lúc{" "}
            {formatDateTime(item.parkedAt)}
          </p>
        </Callout>

        <p className="text-muted">
          <MachineId>{item.id}</MachineId>
        </p>
      </div>

      <div className="space-y-4 border-t border-border pt-6">
        <details className="group/retry rounded-md border border-border bg-surface/50 p-4" data-inbound-action="retry">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-primary underline-offset-[0.2em] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/retry:rotate-0 motion-reduce:transition-none"
            />
            <span>Gửi lại sự kiện</span>
            <span className="sr-only">: {item.id}</span>
          </summary>
          <ActionForm
            action={retryInboundEvent.bind(null, item.id)}
            confirm="Gửi lại sự kiện này để Give tự xử lý lại?"
            className="mt-4 max-w-160 space-y-3"
          >
            <p className="text-sm text-muted">
              Give thử lại trong lần chạy tới, với 10 lượt thử mới. Chỉ nên gửi lại khi nguyên nhân đã được khắc phục.
            </p>
            <SubmitButton className="btn-secondary">Gửi lại</SubmitButton>
          </ActionForm>
        </details>

        <details
          className="group/dismiss rounded-md border border-border bg-surface/50 p-4"
          data-inbound-action="dismiss"
        >
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-danger underline-offset-[0.2em] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/dismiss:rotate-0 motion-reduce:transition-none"
            />
            <span>Bỏ qua sự kiện</span>
            <span className="sr-only">: {item.id}</span>
          </summary>
          <ActionForm
            action={dismissInboundEvent.bind(null, item.id)}
            confirm="Bỏ qua sự kiện này? Give sẽ không bao giờ tự xử lý nó nữa."
            className="mt-4 max-w-160 space-y-3"
          >
            <label htmlFor={`note-${item.id}`} className="label">
              Lý do bỏ qua (bắt buộc)
            </label>
            <textarea
              id={`note-${item.id}`}
              name="note"
              required
              rows={2}
              maxLength={MAX_DISMISS_NOTE_LENGTH}
              className="field"
              placeholder="Lý do (bắt buộc), ví dụ: file thử, tải nhầm tài khoản"
            />
            <SubmitButton className="btn-danger">Bỏ qua</SubmitButton>
          </ActionForm>
        </details>
      </div>
    </ItemCard>
  )
}

function auditSummary(entry: AuditEntry): string {
  const before = entry.before ?? {}
  const after = entry.after ?? {}
  if (entry.action === "tingee_reconcile_alert.dismiss") {
    const note = typeof after.dismiss_note === "string" ? after.dismiss_note : ""
    const code = typeof before.alert_code === "string" ? before.alert_code : null
    const count = typeof before.occurrence_count === "number" ? before.occurrence_count : null
    const meta = `${reconcileAlertLabel(code)}${count !== null ? `, ${count} lần ghi nhận` : ""}`
    return note ? `${note} (${meta})` : meta
  }
  const error = typeof before.error === "string" ? before.error : "—"
  const attempts = typeof before.attempts === "number" ? before.attempts : null
  const lastState = `lỗi cuối ${error}${attempts !== null ? `, ${attempts} lần thử` : ""}`
  if (entry.action === "inbound_event.dismiss") {
    return `${typeof after.note === "string" ? after.note : ""} (${lastState})`
  }
  return lastState
}

function AuditTrail({ entries, names }: { entries: readonly AuditEntry[]; names: ReadonlyMap<string, string> }) {
  return (
    <AdminSection
      id="audit"
      title="Nhật ký kiểm toán"
      count={entries.length}
      lead="Gửi lại và bỏ qua gần đây. Chỉ quản trị viên xem được."
    >
      {entries.length === 0 ? (
        <EmptyState title="Chưa có mục nào." />
      ) : (
        <DataTable label="Nhật ký gửi lại và bỏ qua" head={["Thao tác", "Chi tiết", "Người thực hiện", "Lúc"]}>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td className="px-4 py-3">
                <p className="font-medium text-fg">{INBOUND_AUDIT_LABELS[entry.action] ?? entry.action}</p>
                <p className="text-muted">
                  <MachineId>{entry.entity_id}</MachineId>
                </p>
              </td>
              <td className="max-w-md px-4 py-3 break-words">{auditSummary(entry)}</td>
              <td className="px-4 py-3 break-all">
                {entry.actor_id ? (names.get(entry.actor_id) ?? entry.actor_id) : "—"}
              </td>
              <td className="px-4 py-3 whitespace-nowrap text-muted">{formatDateTime(entry.created_at)}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </AdminSection>
  )
}
