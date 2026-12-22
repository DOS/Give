import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { MachineId } from "@/components/ui/RefCode"
import { TabNav } from "@/components/ui/Tabs"
import {
  ADMIN_AUDIT_DOMAIN_LABELS,
  ADMIN_AUDIT_DOMAINS,
  ADMIN_AUDIT_ENTITIES,
  ADMIN_AUDIT_ENTITY_LABELS,
  ADMIN_AUDIT_EXPORT_MAX_ROWS,
  adminAuditExportFilename,
  adminAuditExportHref,
  adminAuditHref,
  auditActionLabel,
  auditActorLabel,
  auditDomainLabel,
  auditDomainOf,
  auditEntityLabel,
  buildStaffLabelMap,
  formatStaffOptionLabel,
  hasActiveAdminAuditFilters,
  listAdminAuditPage,
  parseAdminAuditFilters,
  summarizeAuditEntry,
  type AdminAuditBucket,
} from "@/lib/admin-audit"
import { requireSession } from "@/lib/auth/session"
import { isStaff } from "@/lib/campaigns"
import { formatDateTime } from "@/lib/format"
import { listStaff } from "@/lib/staff"
import { dbAs } from "@/lib/supabase"

import { AdminPage, AdminSection, DataTable } from "../_components/ui"

export const metadata: Metadata = { title: "Nhật ký kiểm toán", robots: { index: false } }

const DOMAIN_BADGE_TONES: Record<AdminAuditBucket, BadgeTone> = {
  reconciliation: "brand",
  campaigns: "info",
  accounts: "neutral",
  moderation: "warning",
  roles: "danger",
  system: "neutral",
  other: "neutral",
}

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminAuditFilters(searchParams ? await searchParams : {})
  const session = await requireSession(adminAuditHref(filters))
  const db = dbAs(session.accessToken)

  // Strictly admin role ONLY; moderators, finance-only staff, and regular users receive 404.
  if (!(await isStaff(db, ["admin"]))) notFound()

  const [pageResult, staff] = await Promise.all([listAdminAuditPage(db, filters), listStaff(db)])
  const staffLabels = buildStaffLabelMap(staff)
  const activeFilters = hasActiveAdminAuditFilters(filters)

  const domainTabs = ADMIN_AUDIT_DOMAINS.map((domain) => ({
    href: adminAuditHref({
      domain,
      actor: filters.actor,
      from: filters.from,
      to: filters.to,
      page: 1,
    }),
    label: ADMIN_AUDIT_DOMAIN_LABELS[domain],
    current: filters.domain === domain,
  }))

  const exportHref = adminAuditExportHref(filters)
  const exportFilename = adminAuditExportFilename(filters)
  const prevHref = pageResult.page > 1 ? adminAuditHref({ ...filters, page: pageResult.page - 1 }) : null
  const nextHref =
    pageResult.page < pageResult.totalPages ? adminAuditHref({ ...filters, page: pageResult.page + 1 }) : null

  const unknownSelectedActor = filters.actor !== "all" && filters.actor !== "system" && !staffLabels.has(filters.actor)
  const secondaryFilterCount = [
    Boolean(filters.entity),
    Boolean(filters.entityId || filters.rawEntityId),
    filters.actor !== "all",
    Boolean(filters.from),
    Boolean(filters.to),
  ].filter(Boolean).length
  const hasSecondaryFilters = secondaryFilterCount > 0 || filters.invalidEntityId

  return (
    <AdminPage
      title="Nhật ký kiểm toán"
      action={
        !filters.invalidEntityId && (
          <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>Tải CSV</span>
          </a>
        )
      }
      intro={
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1">
            Toàn bộ dấu vết thay đổi trong hệ thống Give theo múi giờ Việt Nam (UTC+07:00), chỉ dành cho quản trị viên.
          </p>
          <InfoTip
            id="admin-audit-privacy-info"
            label="Quy định tự động ẩn dữ liệu cá nhân trong nhật ký kiểm toán"
            className="mt-0.5 shrink-0"
          >
            Dữ liệu cá nhân nhạy cảm (email, số điện thoại, số tài khoản, nội dung chuyển khoản gốc, địa chỉ, khóa bí
            mật) luôn được ẩn tự động cả trên màn hình lẫn tệp CSV xuất ra.
          </InfoTip>
        </div>
      }
    >
      <section aria-label="Bộ lọc nhật ký kiểm toán" className="min-w-0 space-y-6">
        <TabNav label="Lọc theo miền kiểm toán" items={domainTabs} />

        <details
          open={hasSecondaryFilters || undefined}
          className="group/filters rounded-md border border-border bg-surface p-4 sm:p-6"
          data-audit-disclosure="filters"
        >
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/filters:rotate-0 motion-reduce:transition-none"
            />
            <span>Bộ lọc chi tiết theo đối tượng, người thực hiện &amp; ngày</span>
            {secondaryFilterCount > 0 && (
              <Badge tone="brand" className="tabular-nums">
                {secondaryFilterCount.toLocaleString("vi-VN")}
              </Badge>
            )}
          </summary>

          <form method="get" action="/admin/audit" className="mt-4 space-y-6 border-t border-border pt-4">
            {filters.domain !== "all" && <input type="hidden" name="domain" value={filters.domain} />}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
              <Field htmlFor="audit-entity" label="Loại đối tượng">
                <select id="audit-entity" name="entity" className="field" defaultValue={filters.entity ?? ""}>
                  <option value="">Tất cả đối tượng</option>
                  {ADMIN_AUDIT_ENTITIES.map((entity) => (
                    <option key={entity} value={entity}>
                      {ADMIN_AUDIT_ENTITY_LABELS[entity]} ({entity})
                    </option>
                  ))}
                </select>
              </Field>

              <Field
                htmlFor="audit-entity-id"
                label="Mã đối tượng (UUID)"
                hintId={filters.invalidEntityId ? "audit-entity-id-error" : undefined}
                hint={
                  filters.invalidEntityId ? (
                    <span className="text-danger">Cần nhập đúng định dạng UUID gồm 36 ký tự.</span>
                  ) : undefined
                }
              >
                <input
                  id="audit-entity-id"
                  name="entity_id"
                  type="text"
                  defaultValue={filters.entityId ?? filters.rawEntityId}
                  placeholder="00000000-0000-4000-8000-000000000000"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={filters.invalidEntityId || undefined}
                  aria-describedby={filters.invalidEntityId ? "audit-entity-id-error" : undefined}
                  className="field font-mono"
                />
              </Field>

              <Field htmlFor="audit-actor" label="Người thực hiện">
                <select id="audit-actor" name="actor" className="field" defaultValue={filters.actor}>
                  <option value="all">Tất cả người thực hiện</option>
                  <option value="system">Hệ thống (tự động)</option>
                  {staff.map((member) => (
                    <option key={member.user_id} value={member.user_id.toLowerCase()}>
                      {formatStaffOptionLabel(member)}
                    </option>
                  ))}
                  {unknownSelectedActor && (
                    <option value={filters.actor}>Tài khoản khác ({filters.actor.slice(0, 8)})</option>
                  )}
                </select>
              </Field>

              <Field htmlFor="audit-from" label="Từ ngày (VN)">
                <input id="audit-from" name="from" type="date" defaultValue={filters.from ?? ""} className="field" />
              </Field>

              <Field htmlFor="audit-to" label="Đến ngày (VN)">
                <input id="audit-to" name="to" type="date" defaultValue={filters.to ?? ""} className="field" />
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
                Áp dụng bộ lọc
              </button>
              {activeFilters && (
                <ButtonLink href="/admin/audit" variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              )}
            </div>
          </form>
        </details>
      </section>

      <AdminSection
        id="entries"
        title="Bản ghi kiểm toán"
        count={pageResult.total}
        lead={
          pageResult.total > ADMIN_AUDIT_EXPORT_MAX_ROWS
            ? `Tệp CSV xuất tối đa ${ADMIN_AUDIT_EXPORT_MAX_ROWS.toLocaleString("vi-VN")} bản ghi mới nhất theo bộ lọc hiện tại; hãy thu hẹp khoảng ngày hoặc miền nếu cần xuất đủ.`
            : undefined
        }
      >
        {filters.invalidEntityId ? (
          <Callout tone="warning" title="Mã đối tượng không hợp lệ">
            <p className="text-sm">
              Trường “Mã đối tượng” chỉ nhận UUID chính xác (ví dụ{" "}
              <MachineId>11111111-1111-4111-8111-111111111111</MachineId>). Hãy kiểm tra lại mã hoặc xóa bộ lọc để xem
              toàn bộ nhật ký.
            </p>
          </Callout>
        ) : pageResult.entries.length === 0 ? (
          <EmptyState
            title={activeFilters ? "Không có bản ghi nào khớp bộ lọc." : "Chưa có bản ghi kiểm toán nào."}
            action={
              activeFilters ? (
                <ButtonLink href="/admin/audit" variant="secondary" size="sm">
                  Xóa bộ lọc
                </ButtonLink>
              ) : undefined
            }
          >
            {activeFilters ? "Thử mở rộng khoảng ngày hoặc đổi miền kiểm toán." : undefined}
          </EmptyState>
        ) : (
          <div className="space-y-6">
            <DataTable
              label="Danh sách bản ghi kiểm toán"
              head={["Thời gian (VN)", "Miền & hành động", "Đối tượng", "Người thực hiện", "Thay đổi"]}
            >
              {pageResult.entries.map((entry) => {
                const domain = auditDomainOf(entry)
                const summary = summarizeAuditEntry(entry)
                const actorText = auditActorLabel(entry.actor_id, staffLabels)
                const hasDetails = Boolean(summary.beforeSummary || summary.afterSummary)

                return (
                  <tr key={entry.id}>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="text-fg tabular-nums">{formatDateTime(entry.created_at)}</p>
                      <p className="text-muted tabular-nums">#{entry.id}</p>
                    </td>
                    <td className="min-w-48 px-4 py-3">
                      <div className="space-y-1">
                        <Badge tone={DOMAIN_BADGE_TONES[domain]}>{auditDomainLabel(domain)}</Badge>
                        <p className="font-semibold text-fg">{auditActionLabel(entry.action)}</p>
                        <p className="text-muted">
                          <MachineId className="text-muted">{entry.action}</MachineId>
                        </p>
                      </div>
                    </td>
                    <td className="min-w-44 px-4 py-3">
                      <p className="font-medium text-fg">{auditEntityLabel(entry.entity)}</p>
                      <p className="mt-1 break-all text-muted">
                        <MachineId className="text-muted">{entry.entity_id}</MachineId>
                      </p>
                    </td>
                    <td className="min-w-40 px-4 py-3 break-words">
                      {entry.actor_id && !staffLabels.has(entry.actor_id.toLowerCase()) ? (
                        <MachineId className="text-muted">{actorText}</MachineId>
                      ) : (
                        <span className={entry.actor_id ? "text-fg" : "text-muted"}>{actorText}</span>
                      )}
                    </td>
                    <td className="max-w-md min-w-56 px-4 py-3 break-words">
                      <p className="text-fg">{summary.changeSummary || "—"}</p>
                      {hasDetails && (
                        <details className="group/diff mt-2" data-audit-disclosure="diff">
                          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded py-3 text-sm font-medium text-primary select-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                            <ChevronDownIcon
                              width={16}
                              height={16}
                              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/diff:rotate-0 motion-reduce:transition-none"
                            />
                            <span>Xem trước / sau</span>
                          </summary>
                          <dl className="mt-2 space-y-2 border-t border-border pt-2 text-sm">
                            {summary.beforeSummary && (
                              <div>
                                <dt className="font-medium text-muted">Trước</dt>
                                <dd className="break-words text-fg">{summary.beforeSummary}</dd>
                              </div>
                            )}
                            {summary.afterSummary && (
                              <div>
                                <dt className="font-medium text-muted">Sau</dt>
                                <dd className="break-words text-fg">{summary.afterSummary}</dd>
                              </div>
                            )}
                          </dl>
                        </details>
                      )}
                    </td>
                  </tr>
                )
              })}
            </DataTable>

            {pageResult.totalPages > 1 && (
              <nav
                aria-label="Phân trang nhật ký kiểm toán"
                className="flex flex-wrap items-center justify-between gap-4"
              >
                <p className="text-sm text-muted tabular-nums">
                  Trang {pageResult.page} / {pageResult.totalPages} · {pageResult.total.toLocaleString("vi-VN")} bản ghi
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {prevHref ? (
                    <ButtonLink href={prevHref} variant="secondary" size="sm">
                      Trang trước
                    </ButtonLink>
                  ) : (
                    <span className="inline-flex h-9 items-center px-3 text-sm font-semibold text-muted">
                      Trang trước
                    </span>
                  )}
                  {nextHref ? (
                    <ButtonLink href={nextHref} variant="secondary" size="sm">
                      Trang sau
                    </ButtonLink>
                  ) : (
                    <span className="inline-flex h-9 items-center px-3 text-sm font-semibold text-muted">
                      Trang sau
                    </span>
                  )}
                </div>
              </nav>
            )}
          </div>
        )}
      </AdminSection>
    </AdminPage>
  )
}
