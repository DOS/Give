import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  adminInboundExportFilename,
  adminInboundExportHref,
  adminInboundHref,
  fetchAdminInboundWorkbench,
  filterAndSortAdminInboundItems,
  hasActiveAdminInboundFilters,
  isAdminOnlyStrict,
  isFinanceOrAdminStrict,
  parseAdminInboundFilters,
  type AdminInboundWorkbenchData,
} from "@/lib/admin-ops-health-workbench"
import { requireSession } from "@/lib/auth/session"
import {
  buildTingeeReconcileResumeAccountLabels,
  extractTingeeReconcileResumeLinkIds,
  listInboundAudit,
  listOpenTingeeReconcileAlerts,
  listTingeeReconcileResumeLinks,
  type TingeeReconcileAlert,
} from "@/lib/inbound"
import { listStaff } from "@/lib/staff"
import { accountLabels, type AuditEntry } from "@/lib/statement-import"
import { dbAs } from "@/lib/supabase"
import { fetchTingeeSlaMetrics, type TingeeSlaMetrics } from "@/server/channels/tingee/sla-metrics"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminInboundWorkbench } from "./AdminInboundWorkbench"

export const metadata: Metadata = {
  title: "Sự kiện tiền vào bị dừng",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/inbound`
 * (DOS/Give#1349). Kept static and local inside `[data-admin-inbound-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * SLA window/export controls, filter drawer, retry/dismiss disclosures, and
 * reconcile-alert dismiss controls in print, keeps repeating `thead`/`tfoot`
 * and multi-page pagination rules intact across the SLA breakdown and audit
 * tables, and avoids splitting headings, KPI cards, queue items, or table rows
 * across pages.
 */
const ADMIN_INBOUND_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-inbound-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-inbound-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-inbound-root]) > div:not(:has([data-admin-inbound-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-inbound-root]) > div:has([data-admin-inbound-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-inbound-root] form,",
  '  [data-admin-inbound-root] section[aria-label="Bộ lọc sự kiện tiền vào"],',
  "  [data-admin-inbound-root] [data-inbound-filters],",
  "  [data-admin-inbound-root] [data-inbound-action],",
  "  [data-admin-inbound-root] [data-reconcile-alert-action],",
  '  [data-admin-inbound-root] [aria-label="Khung thời gian thống kê SLA Tingee"],',
  '  [data-admin-inbound-root] section[aria-labelledby="tingee-sla-heading"] button,',
  '  [data-admin-inbound-root] section[aria-labelledby="parked"] a[href="/admin/inbound"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-inbound-root] .overflow-x-auto,",
  '  [data-admin-inbound-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-inbound-root] ul,",
  "  [data-admin-inbound-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-inbound-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-inbound-root] th,",
  "  [data-admin-inbound-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-inbound-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-inbound-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-inbound-root] h1,",
  "  [data-admin-inbound-root] h2,",
  "  [data-admin-inbound-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-inbound-root] section[aria-labelledby="tingee-sla-heading"] dl > div,',
  '  [data-admin-inbound-root] section[aria-label="Chỉ số sức khỏe sự kiện tiền vào"] dl > div,',
  "  [data-admin-inbound-root] ul > li,",
  "  [data-admin-inbound-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Inbound Bank Feeds Health Monitor 2.0 (`/admin/inbound`, DOS/Give#467).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strictly gated on `FINANCE_ROLES` (`finance`, `admin`) via
 *   `isFinanceOrAdminStrict(db)` BEFORE any parked-event query (`notFound()`
 *   otherwise, including for moderator-only staff and regular users).
 * - `listInboundAudit`, `listStaff`, and the cross-link to `/admin/emails` are
 *   STRICTLY gated on `isAdmin === true` — finance-only staff never query or
 *   see admin audit logs, staff lists, or email monitor links.
 * - Expired/invalid JWTs (`PGRST301`/`PGRST303`) redirect cleanly to login;
 *   other DB errors fail closed to `error.tsx`.
 * - Preserves existing `retryInboundEvent` and `dismissInboundEvent` actions.
 */
export default async function AdminInboundPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminInboundFilters(searchParams ? await searchParams : {})
  const returnPath = adminInboundHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isFinanceOrAdminStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminInboundWorkbenchData
  let isAdmin = false
  let reconcileAlerts: TingeeReconcileAlert[] = []
  let reconcileAlertsTruncated = false
  let reconcileAlertAccountLabels = new Map<string, string>()
  let reconcileAlertResumeAccountLabels = new Map<string, string>()
  let tingeeSla: TingeeSlaMetrics
  let audit: AuditEntry[] = []
  let staffNames = new Map<string, string>()

  try {
    let reconcileAlertResult: { alerts: TingeeReconcileAlert[]; isTruncated: boolean }
    ;[workbench, isAdmin, reconcileAlertResult, tingeeSla] = await Promise.all([
      fetchAdminInboundWorkbench(db),
      isAdminOnlyStrict(db),
      listOpenTingeeReconcileAlerts(db),
      // Safe: `isFinanceOrAdminStrict(db)` was verified (`allowed === true`) immediately above on this `dbAs` client.
      fetchTingeeSlaMetrics(db, { verifiedFinanceOrAdmin: true }),
    ])
    reconcileAlerts = reconcileAlertResult.alerts
    reconcileAlertsTruncated = reconcileAlertResult.isTruncated

    const alertAccountIds = reconcileAlerts.map((alert) => alert.receiving_account_id)
    const resumeLinkIds = extractTingeeReconcileResumeLinkIds(reconcileAlerts)

    const resolveAlertAccountData = async () => {
      const resumeLinks = resumeLinkIds.length > 0 ? await listTingeeReconcileResumeLinks(db, resumeLinkIds) : new Map()
      const allAccountIds = [...alertAccountIds, ...[...resumeLinks.values()].map((link) => link.receivingAccountId)]
      const labelsMap = allAccountIds.length > 0 ? await accountLabels(db, allAccountIds) : new Map<string, string>()
      const resumeLabelsMap = buildTingeeReconcileResumeAccountLabels(resumeLinks, labelsMap)
      return { labelsMap, resumeLabelsMap }
    }

    if (isAdmin) {
      // give.audit_log and the staff list are strictly readable by admins only.
      const [auditRows, staffRows, alertAccountData] = await Promise.all([
        listInboundAudit(db),
        listStaff(db),
        resolveAlertAccountData(),
      ])
      audit = auditRows
      staffNames = new Map(staffRows.map((s) => [s.user_id, s.email ?? s.display_name ?? s.user_id]))
      reconcileAlertAccountLabels = alertAccountData.labelsMap
      reconcileAlertResumeAccountLabels = alertAccountData.resumeLabelsMap
    } else if (alertAccountIds.length > 0 || resumeLinkIds.length > 0) {
      const alertAccountData = await resolveAlertAccountData()
      reconcileAlertAccountLabels = alertAccountData.labelsMap
      reconcileAlertResumeAccountLabels = alertAccountData.resumeLabelsMap
    }
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminInboundItems(workbench.items, filters)
  const hasFilters = hasActiveAdminInboundFilters(filters)
  const exportHref = adminInboundExportHref(filters)
  const exportFilename = adminInboundExportFilename(filters)

  return (
    <div data-admin-inbound-root="" className="min-w-0">
      <style data-admin-inbound-print-css="">{ADMIN_INBOUND_A4_PRINT_CSS}</style>
      <AdminPage
        title="Sự kiện tiền vào bị dừng"
        action={
          <>
            {isAdmin && (
              <ButtonLink href="/admin/emails" variant="secondary" size="sm" className="print:hidden">
                Giám sát gửi email
              </ButtonLink>
            )}
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV sự kiện"}</span>
            </a>
          </>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Kiểm tra và gửi lại hoặc bỏ qua các sự kiện sao kê và thông báo tiền vào đã thử lại 10 lần vẫn lỗi.
            </p>
            <InfoTip
              id="admin-inbound-rules-info"
              label="Quy định xử lý sự kiện tiền vào bị dừng và nhật ký kiểm toán"
              className="mt-0.5 shrink-0 print:hidden"
            >
              Mỗi sao kê tải lên (hoặc thông báo từ ngân hàng, cổng thanh toán) là một sự kiện Give xử lý tự động. Sự
              kiện nào thử 10 lần vẫn lỗi thì dừng ở đây, chờ nhân viên tài chính quyết định. Gửi lại khi nguyên nhân đã
              được khắc phục (ví dụ cơ sở dữ liệu đã chạy lại bình thường): Give thử lại từ đầu trong vài phút. Bỏ qua
              khi sự kiện không bao giờ nên được xử lý (file thử, tải nhầm tài khoản): ghi lý do; dữ liệu đã ghi trước
              đó vẫn giữ nguyên. Mỗi lần gửi lại hay bỏ qua đều được ghi vào nhật ký kiểm toán.
            </InfoTip>
          </div>
        }
      >
        <AdminInboundWorkbench
          workbench={workbench}
          filters={filters}
          filteredItems={filteredItems}
          isAdmin={isAdmin}
          auditEntries={audit}
          staffNames={staffNames}
          reconcileAlerts={reconcileAlerts}
          reconcileAlertsTruncated={reconcileAlertsTruncated}
          reconcileAlertAccountLabels={reconcileAlertAccountLabels}
          reconcileAlertResumeAccountLabels={reconcileAlertResumeAccountLabels}
          tingeeSla={tingeeSla}
        />
      </AdminPage>
    </div>
  )
}
