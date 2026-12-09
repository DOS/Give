import Link from "next/link"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { CloseIcon } from "@/components/ui/icons"
import { MachineId } from "@/components/ui/RefCode"
import { TagLink } from "@/components/ui/Tag"
import {
  adminEmailHref,
  countActiveAdminEmailFilters,
  EMAIL_QUEUE_BUCKETS,
  EMAIL_SORT_LABELS,
  EMAIL_SORT_OPTIONS,
  EMAIL_VIEW_LABELS,
  hasActiveAdminEmailFilters,
  type AdminEmailFilters,
  type AdminEmailMonitorItem,
  type AdminEmailWorkbenchData,
  type EmailQueueBucket,
} from "@/lib/admin-ops-health-workbench"
import { OUTBOX_KIND_LABELS, OUTBOX_LIST_LIMIT, OUTBOX_STATUS_LABELS, outboxMaxAgeDays } from "@/lib/email-outbox"
import { daysLeft, formatDateTime } from "@/lib/format"

import { AdminSection, DataTable, Fact, Facts, ItemActions, ItemCard, ItemList } from "../_components/ui"
import { retryEmail } from "./actions"

const COUNT = new Intl.NumberFormat("vi-VN")
const PERCENT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 })

function bucketCount(workbench: AdminEmailWorkbenchData, bucket: EmailQueueBucket): number {
  switch (bucket) {
    case "held":
      return workbench.heldTotal
    case "dead":
      return workbench.deadTotal
    case "retrying":
      return workbench.retryingTotal
  }
}

function throttleBadge(status: AdminEmailWorkbenchData["summary"]["throttleStatus"]) {
  switch (status) {
    case "critical":
      return <Badge tone="danger">SES giới hạn · sắp hết hạn</Badge>
    case "throttled":
      return <Badge tone="warning">SES đang giới hạn</Badge>
    case "normal":
      return <Badge tone="brand">SES bình thường</Badge>
  }
}

/**
 * Transactional Email Deliverability Health Monitor 2.0 presentation body
 * (`/admin/emails`, DOS/Give#467).
 */
export function AdminEmailsWorkbench({
  workbench,
  filters,
  filteredItems,
}: {
  workbench: AdminEmailWorkbenchData
  filters: AdminEmailFilters
  filteredItems: readonly AdminEmailMonitorItem[]
}) {
  const { summary } = workbench
  const hasFilters = hasActiveAdminEmailFilters(filters)
  const activeFilterCount = countActiveAdminEmailFilters(filters)
  const resetHref = adminEmailHref()

  const heldItems = filteredItems.filter((item) => item.bucket === "held")
  const deadItems = filteredItems.filter((item) => item.bucket === "dead")
  const retryingItems = filteredItems.filter((item) => item.bucket === "retrying")

  const kindOptions = [
    ...Object.entries(OUTBOX_KIND_LABELS),
    ...Object.keys(summary.kindCounts)
      .filter((k) => !Object.hasOwn(OUTBOX_KIND_LABELS, k))
      .map((k) => [k, k] as const),
  ]

  const formKey = [filters.view, filters.kind, filters.q, filters.sort].join("\0")

  const showHeldSection =
    (filters.view === "all" && (heldItems.length > 0 || (summary.heldCount > 0 && !hasFilters))) ||
    filters.view === "held"
  const showDeadSection = filters.view === "all" || filters.view === "dead"
  const showRetryingSection = filters.view === "all" || filters.view === "retrying"

  return (
    <div className="space-y-12">
      {summary.isThrottled && (
        <Callout tone="danger" title="Tài khoản gửi email đã chạm giới hạn gửi">
          <div className="space-y-2 text-sm">
            {summary.expiringSoonHeldCount > 0 && (
              <p className="font-semibold text-danger">
                Cảnh báo khẩn: có {COUNT.format(summary.expiringSoonHeldCount)} email đang giữ sẽ hết hạn trong vòng 24
                giờ tới và có thể bị bỏ qua nếu hạn mức SES chưa mở lại.
              </p>
            )}
            <p>
              Amazon SES đang từ chối mọi email vì tài khoản đã hết hạn mức gửi trong 24 giờ (lỗi bắt đầu bằng{" "}
              <MachineId>THROTTLE:</MachineId>), nên Give giữ các email dưới đây và thử lại mỗi giờ mà không tính lượt
              thử. Email nào quá hạn trước khi gửi được sẽ bị bỏ, không gửi nữa: nhắc thanh toán sau{" "}
              {outboxMaxAgeDays("pledge_payment_reminder")} ngày, yêu cầu thanh toán và tổng kết chiến dịch sau{" "}
              {outboxMaxAgeDays("pledge_payment_due")} ngày, các email khác (biên nhận, quyết định kiểm duyệt) sau{" "}
              {outboxMaxAgeDays("donation_received")} ngày; hạn của từng email ở cột cuối. Hạn mức SES dùng chung với
              DOS.Me; nếu kéo dài, chủ tài khoản cần xin tăng hạn mức trong AWS SES.
            </p>
          </div>
        </Callout>
      )}

      {summary.isTruncated && (
        <Callout tone="warning" title={`Một số hàng chờ vượt quá giới hạn hiển thị ${OUTBOX_LIST_LIMIT} mục`}>
          <p className="text-sm">
            Mỗi nhóm hàng chờ tải tối đa {COUNT.format(OUTBOX_LIST_LIMIT)} bản ghi ưu tiên để giữ trang phản hồi nhanh.
            Các thẻ KPI phản ánh tổng số đầy đủ trong cơ sở dữ liệu; bộ lọc và tệp CSV áp dụng trên tập bản ghi đã tải.
          </p>
        </Callout>
      )}

      <section aria-label="Chỉ số sức khỏe gửi email" className="min-w-0">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div className="card p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-sm text-muted">Đã gửi thành công</dt>
              {throttleBadge(summary.throttleStatus)}
            </div>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.sentCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.healthyPendingCount)} chờ gửi bình thường · {COUNT.format(summary.sendingCount)}{" "}
              đang gửi
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đang giữ (SES giới hạn)</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.heldCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {summary.expiringSoonHeldCount > 0 ? (
                <span className="font-semibold text-danger">
                  {COUNT.format(summary.expiringSoonHeldCount)} email hết hạn ≤ 24 giờ
                </span>
              ) : (
                "Không có email sắp hết hạn ≤ 24 giờ"
              )}
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Không gửi được (Dead)</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.deadCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              Tỷ lệ lỗi: {PERCENT.format(summary.failureRatePercent)}% ({COUNT.format(summary.deadCount)} /{" "}
              {COUNT.format(summary.terminalAttemptedCount)} đã kết thúc)
            </p>
          </div>

          <div className="card p-4 sm:p-6">
            <dt className="text-sm text-muted">Đang chờ thử lại</dt>
            <dd className="mt-2 text-figure text-fg tabular-nums">{COUNT.format(summary.retryingCount)}</dd>
            <p className="mt-2 text-sm text-muted tabular-nums">
              {COUNT.format(summary.pendingCount)} tổng chờ · {COUNT.format(summary.skippedCount)} bỏ qua
            </p>
          </div>
        </dl>
      </section>

      <section aria-label="Bộ lọc giám sát email" className="min-w-0 space-y-6">
        <div role="group" aria-label="Lọc nhanh theo nhóm hàng chờ email" className="flex flex-wrap items-center gap-2">
          <TagLink href={resetHref} current={!hasFilters}>
            Tất cả cần chú ý ({COUNT.format(summary.actionableTotal)})
          </TagLink>
          {EMAIL_QUEUE_BUCKETS.map((bucket) => {
            const active = filters.view === bucket
            const href = adminEmailHref({
              view: active ? "all" : bucket,
              kind: filters.kind,
              q: filters.q,
              sort: filters.sort,
            })
            return (
              <TagLink key={bucket} href={href} current={active}>
                {EMAIL_VIEW_LABELS[bucket]} ({COUNT.format(bucketCount(workbench, bucket))})
              </TagLink>
            )
          })}
        </div>

        <form key={formKey} method="get" action="/admin/emails" className="space-y-6 rounded-md bg-surface p-4 sm:p-6">
          {filters.view !== "all" && <input type="hidden" name="view" value={filters.view} />}

          <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
            <Field htmlFor="email-kind" label="Loại email">
              <select id="email-kind" name="kind" className="field" defaultValue={filters.kind}>
                <option value="all">Tất cả loại email</option>
                {kindOptions.map(([kindKey, label]) => {
                  const count = summary.kindCounts[kindKey] ?? 0
                  return (
                    <option key={kindKey} value={kindKey}>
                      {label}
                      {count > 0 ? ` (${COUNT.format(count)})` : ""}
                    </option>
                  )
                })}
              </select>
            </Field>

            <Field htmlFor="email-sort" label="Sắp xếp">
              <select id="email-sort" name="sort" className="field" defaultValue={filters.sort}>
                {EMAIL_SORT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {EMAIL_SORT_LABELS[opt]}
                  </option>
                ))}
              </select>
            </Field>

            <Field htmlFor="email-search" label="Tìm kiếm">
              <input
                id="email-search"
                type="search"
                name="q"
                defaultValue={filters.q}
                className="field"
                placeholder="Mã lỗi, loại email, ID hoặc tên miền nhận..."
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
              Áp dụng bộ lọc
            </button>
            {(hasFilters || filters.sort !== "newest") && (
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            )}
          </div>
        </form>

        {activeFilterCount > 0 && (
          <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
            {filters.view !== "all" && (
              <TagLink
                href={adminEmailHref({ view: "all", kind: filters.kind, q: filters.q, sort: filters.sort })}
                aria-label={`Bỏ lọc nhóm ${EMAIL_VIEW_LABELS[filters.view]}`}
              >
                <span>Nhóm: {EMAIL_VIEW_LABELS[filters.view]}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.kind !== "all" && (
              <TagLink
                href={adminEmailHref({ view: filters.view, kind: "all", q: filters.q, sort: filters.sort })}
                aria-label={`Bỏ lọc loại ${OUTBOX_KIND_LABELS[filters.kind] ?? filters.kind}`}
              >
                <span>Loại: {OUTBOX_KIND_LABELS[filters.kind] ?? filters.kind}</span>
                <CloseIcon width={16} height={16} className="shrink-0" />
              </TagLink>
            )}
            {filters.q && (
              <TagLink
                href={adminEmailHref({ view: filters.view, kind: filters.kind, q: "", sort: filters.sort })}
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

      {hasFilters && filteredItems.length === 0 ? (
        <AdminSection id="filtered-empty" title="Kết quả lọc" count={0}>
          <EmptyState
            title="Không có email nào khớp bộ lọc hiện tại."
            action={
              <ButtonLink href={resetHref} variant="secondary" size="sm">
                Xóa bộ lọc
              </ButtonLink>
            }
          >
            Thử đổi nhóm hàng chờ, loại email hoặc từ khóa tìm kiếm để mở rộng danh sách.
          </EmptyState>
        </AdminSection>
      ) : (
        <>
          {showHeldSection && (
            <AdminSection
              id="held"
              title="Đang giữ: nhà cung cấp email đang giới hạn gửi"
              count={
                hasFilters
                  ? `${COUNT.format(heldItems.length)} / ${COUNT.format(workbench.heldTotal)}`
                  : workbench.heldTotal > workbench.heldLoadedCount
                    ? `${COUNT.format(workbench.heldLoadedCount)} / ${COUNT.format(workbench.heldTotal)}`
                    : workbench.heldTotal
              }
            >
              {heldItems.length === 0 ? (
                <EmptyState title="Không có email nào đang bị giữ do giới hạn SES." />
              ) : (
                <DataTable
                  label="Email đang giữ"
                  head={["Email", "Người nhận", "Lỗi cuối", "Thử lại lúc", "Bỏ nếu chưa gửi lúc"]}
                >
                  {heldItems.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{row.kindLabel}</span>
                          {row.isExpiringSoon && <Badge tone="danger">Hết hạn ≤ 24h</Badge>}
                        </div>
                      </td>
                      <td className="px-4 py-3 break-all">{row.maskedRecipient}</td>
                      <td className="max-w-xs px-4 py-3 break-words">
                        <MachineId className="text-muted">{row.lastError ?? "—"}</MachineId>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted">{formatDateTime(row.nextAttemptAt)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatDateTime(row.expiresAt)}{" "}
                        <span className="text-muted">(còn {daysLeft(row.expiresAt)} ngày)</span>
                      </td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </AdminSection>
          )}

          {showDeadSection && (
            <AdminSection
              id="dead"
              title="Không gửi được"
              count={
                hasFilters
                  ? `${COUNT.format(deadItems.length)} / ${COUNT.format(workbench.deadTotal)}`
                  : workbench.deadTotal > workbench.deadLoadedCount
                    ? `${COUNT.format(workbench.deadLoadedCount)} mới nhất / ${COUNT.format(workbench.deadTotal)}`
                    : workbench.deadTotal
              }
            >
              {deadItems.length === 0 ? (
                <EmptyState title="Không có email nào dừng ở đây.">Mọi email đều đã gửi hoặc đang chờ gửi.</EmptyState>
              ) : (
                <ItemList>
                  {deadItems.map((row) => (
                    <DeadEmailCard key={row.id} row={row} />
                  ))}
                </ItemList>
              )}
            </AdminSection>
          )}

          {showRetryingSection && (
            <AdminSection
              id="retrying"
              title="Đang chờ thử lại"
              count={
                hasFilters
                  ? `${COUNT.format(retryingItems.length)} / ${COUNT.format(workbench.retryingTotal)}`
                  : workbench.retryingTotal > workbench.retryingLoadedCount
                    ? `${COUNT.format(workbench.retryingLoadedCount)} / ${COUNT.format(workbench.retryingTotal)}`
                    : workbench.retryingTotal
              }
              lead="Email gửi lỗi ít nhất một lần, Give sẽ tự thử lại."
            >
              {retryingItems.length === 0 ? (
                <EmptyState title="Không có email nào đang chờ thử lại." />
              ) : (
                <DataTable
                  label="Email đang chờ thử lại"
                  head={["Email", "Người nhận", "Đã thử", "Lỗi cuối", "Thử lại lúc"]}
                >
                  {retryingItems.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3">{row.kindLabel}</td>
                      <td className="px-4 py-3 break-all">{row.maskedRecipient}</td>
                      <td className="px-4 py-3 tabular-nums">
                        {row.attempts}/{row.maxAttempts}
                      </td>
                      <td className="max-w-xs px-4 py-3 break-words">
                        <MachineId className="text-muted">{row.lastError ?? "—"}</MachineId>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted">{formatDateTime(row.nextAttemptAt)}</td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </AdminSection>
          )}
        </>
      )}

      <AdminSection id="summary" title="Phân bổ theo trạng thái hàng chờ">
        <DataTable label="Số email theo trạng thái" head={["Trạng thái", "Số email"]}>
          {Object.entries(OUTBOX_STATUS_LABELS).map(([status, label]) => (
            <tr key={status}>
              <td className="px-4 py-3">{label}</td>
              <td className="px-4 py-3 tabular-nums">{COUNT.format(summary.statusCounts[status] ?? 0)}</td>
            </tr>
          ))}
        </DataTable>
      </AdminSection>
    </div>
  )
}

function DeadEmailCard({ row }: { row: AdminEmailMonitorItem }) {
  return (
    <ItemCard>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium text-fg">{row.kindLabel}</p>
          <Badge tone="danger">Không gửi được</Badge>
          <Badge tone="neutral" className="tabular-nums">
            {row.attempts}/{row.maxAttempts} lần thử
          </Badge>
        </div>
        <Callout tone="warning" title="Không gửi được">
          <p className="text-sm">
            Lỗi cuối: <MachineId className="text-muted">{row.lastError ?? "—"}</MachineId>
          </p>
        </Callout>
        <Facts>
          <Fact label="Người nhận">{row.maskedRecipient}</Fact>
          <Fact label="Đã thử">
            {row.attempts}/{row.maxAttempts} lần
          </Fact>
          <Fact label="Tạo lúc">{formatDateTime(row.createdAt)}</Fact>
          <Fact label="Dừng lúc">{formatDateTime(row.deadAt)}</Fact>
        </Facts>
        <p className="text-muted">
          <MachineId>{row.id}</MachineId>
        </p>
      </div>
      <ItemActions>
        <ActionForm
          action={retryEmail.bind(null, row.id)}
          confirm="Gửi lại email này? Give sẽ gửi trong lần chạy tới."
          className="space-y-2"
        >
          <p className="label">Gửi lại</p>
          <p className="text-sm text-muted">
            Give gửi trong lần chạy tới, với 7 lượt thử mới. Chỉ nên gửi lại khi nguyên nhân đã được khắc phục.
          </p>
          <SubmitButton className="btn-secondary">Gửi lại</SubmitButton>
        </ActionForm>
      </ItemActions>
    </ItemCard>
  )
}
