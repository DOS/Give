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

import { PrintAuditButton } from "./PrintAuditButton"

export const metadata: Metadata = { title: "Nhật ký kiểm toán", robots: { index: false } }

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/audit`
 * (DOS/Give#1327). Kept static and local inside `[data-admin-audit-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * filter controls, and pagination chrome in print, repeats `thead` across
 * multi-page tables without trapping `[data-slot="table-container"]` or
 * `<table>` in `break-inside: avoid`, and keeps individual audit rows intact.
 */
const ADMIN_AUDIT_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-audit-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-audit-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-audit-root]) > div:not(:has([data-admin-audit-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-audit-root]) > div:has([data-admin-audit-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-audit-root] form,",
  "  [data-admin-audit-root] nav,",
  '  [data-admin-audit-root] [data-audit-disclosure="filters"],',
  '  [data-admin-audit-root] [data-audit-disclosure="diff"]:not([open]),',
  '  [data-admin-audit-root] [data-audit-disclosure="diff"] > summary {',
  "    display: none !important;",
  "  }",
  "  [data-admin-audit-root] .overflow-x-auto,",
  '  [data-admin-audit-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-audit-root] ul,",
  "  [data-admin-audit-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-audit-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-audit-root] th,",
  "  [data-admin-audit-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-audit-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-audit-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-audit-root] h1,",
  "  [data-admin-audit-root] h2,",
  "  [data-admin-audit-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-admin-audit-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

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
  const actorFilterLabel =
    filters.actor === "all"
      ? null
      : filters.actor === "system"
        ? "Hệ thống (tự động)"
        : (staffLabels.get(filters.actor) ?? `Tài khoản khác (${filters.actor.slice(0, 8)})`)
  const activeFilterParts = [
    filters.domain !== "all" ? `Miền: ${auditDomainLabel(filters.domain)}` : null,
    filters.entity ? `Đối tượng: ${auditEntityLabel(filters.entity)}` : null,
    filters.entityId
      ? `Mã đối tượng: ${filters.entityId}`
      : filters.invalidEntityId
        ? "Mã đối tượng: không hợp lệ"
        : null,
    actorFilterLabel ? `Người thực hiện: ${actorFilterLabel}` : null,
    filters.from && filters.to
      ? `Ngày (VN): ${filters.from} đến ${filters.to}`
      : filters.from
        ? `Từ ngày (VN): ${filters.from}`
        : filters.to
          ? `Đến ngày (VN): ${filters.to}`
          : null,
  ].filter((part): part is string => part !== null)
  const secondaryFilterCount = [
    Boolean(filters.entity),
    Boolean(filters.entityId || filters.rawEntityId),
    filters.actor !== "all",
    Boolean(filters.from),
    Boolean(filters.to),
  ].filter(Boolean).length
  const hasSecondaryFilters = secondaryFilterCount > 0 || filters.invalidEntityId

  return (
    <div data-admin-audit-root="" className="min-w-0 space-y-12 print:space-y-6">
      <style data-admin-audit-print-css="">{ADMIN_AUDIT_A4_PRINT_CSS}</style>
      <AdminPage
        title="Nhật ký kiểm toán"
        action={
          <>
            <PrintAuditButton />
            {!filters.invalidEntityId && (
              <a
                href={exportHref}
                download={exportFilename}
                className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11 print:hidden" })}
              >
                <DownloadIcon aria-hidden />
                <span>Tải CSV</span>
              </a>
            )}
          </>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Toàn bộ dấu vết thay đổi trong hệ thống Give theo múi giờ Việt Nam (UTC+07:00), chỉ dành cho quản trị
              viên.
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
        <section aria-label="Bộ lọc nhật ký kiểm toán" className="min-w-0 space-y-6 print:hidden">
          <TabNav label="Lọc theo miền kiểm toán" items={domainTabs} />

          <details
            open={hasSecondaryFilters || undefined}
            className="group/filters rounded-md border border-border bg-surface p-4 sm:p-6 print:hidden"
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
          {activeFilters && activeFilterParts.length > 0 && (
            <p data-print-active-filters="" className="hidden text-sm break-words text-muted tabular-nums print:block">
              Đang lọc ({activeFilterParts.length.toLocaleString("vi-VN")}): {activeFilterParts.join(" · ")}
            </p>
          )}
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
                  <ButtonLink href="/admin/audit" variant="secondary" size="sm" className="print:hidden">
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
                        <div className="min-w-0 space-y-1">
                          <Badge tone={DOMAIN_BADGE_TONES[domain]} wrap>
                            {auditDomainLabel(domain)}
                          </Badge>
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
                <>
                  <nav
                    aria-label="Phân trang nhật ký kiểm toán"
                    className="flex flex-wrap items-center justify-between gap-4 print:hidden"
                  >
                    <p className="text-sm text-muted tabular-nums">
                      Trang {pageResult.page} / {pageResult.totalPages} · {pageResult.total.toLocaleString("vi-VN")} bản
                      ghi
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
                  <p data-admin-audit-print-range="" className="hidden text-sm text-muted tabular-nums print:block">
                    Trang {pageResult.page} / {pageResult.totalPages} · {pageResult.total.toLocaleString("vi-VN")} bản
                    ghi
                  </p>
                </>
              )}
            </div>
          )}
        </AdminSection>
      </AdminPage>
    </div>
  )
}
