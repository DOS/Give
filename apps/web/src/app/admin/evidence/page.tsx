import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  adminEvidenceExportFilename,
  adminEvidenceExportHref,
  adminEvidenceHref,
  fetchAdminEvidenceWorkbench,
  filterAdminEvidenceItems,
  hasActiveAdminEvidenceFilters,
  isEvidenceModeratorStrict,
  paginateAdminEvidenceItems,
  parseAdminEvidenceFilters,
  type AdminEvidenceWorkbenchData,
} from "@/lib/admin-evidence-workbench"
import { requireSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminEvidenceWorkbench } from "./AdminEvidenceWorkbench"

export const metadata: Metadata = {
  title: "Kiểm duyệt ảnh chứng từ",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/evidence`
 * (DOS/Give#1360). Kept static and local inside `[data-admin-evidence-root]`
 * so `globals.css` stays untouched, unmounts cleanly on navigation, enforces
 * A4 portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * Decree 13 checklist toggle, filter/pagination chrome, and hide/unhide
 * moderation forms in print, keeps repeating `thead`/`tfoot` and multi-page
 * pagination rules intact, and avoids splitting headings, KPI cards, or
 * individual evidence triage cards across pages.
 */
const ADMIN_EVIDENCE_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-evidence-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-evidence-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-evidence-root]) > div:not(:has([data-admin-evidence-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-evidence-root]) > div:has([data-admin-evidence-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-evidence-root] form,",
  "  [data-admin-evidence-root] nav,",
  '  [data-admin-evidence-root] section[aria-label="Bộ lọc kiểm duyệt ảnh chứng từ"],',
  "  [data-admin-evidence-root] [data-evidence-checklist],",
  "  [data-admin-evidence-root] [data-evidence-action],",
  "  [data-admin-evidence-root] div:has(> [data-evidence-action]),",
  '  [data-admin-evidence-root] section[aria-labelledby="evidence-queue"] a[href^="/admin/evidence"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-evidence-root] .overflow-x-auto,",
  '  [data-admin-evidence-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-evidence-root] ul,",
  "  [data-admin-evidence-root] ol,",
  "  [data-admin-evidence-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-evidence-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-evidence-root] th,",
  "  [data-admin-evidence-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-evidence-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-evidence-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-evidence-root] h1,",
  "  [data-admin-evidence-root] h2,",
  "  [data-admin-evidence-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-evidence-root] section[aria-label="Tổng quan kiểm duyệt ảnh chứng từ"] dl > div,',
  "  [data-admin-evidence-root] ul > li,",
  "  [data-admin-evidence-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Disbursement Evidence & Personal Data Protection Moderation Command
 * Center (`/admin/evidence`, DOS/Give#456).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `MODERATION_ROLES` (`moderator`, `admin`) RBAC checked BEFORE any
 *   evidence/report query (`404` otherwise, including for finance-only staff).
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) cleanly
 *   redirect to `/auth/login?return_path=...`; other DB errors fail closed to
 *   `error.tsx` (never fabricating `0` counts).
 * - Preserves 100% of existing `moderateEvidence` hide/unhide actions, audit
 *   logging, and `/media/evidence` preview patterns.
 */
export default async function AdminEvidencePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminEvidenceFilters(searchParams ? await searchParams : {})
  const returnPath = adminEvidenceHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isEvidenceModeratorStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminEvidenceWorkbenchData
  try {
    workbench = await fetchAdminEvidenceWorkbench(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAdminEvidenceItems(workbench.items, filters)
  const pageSlice = paginateAdminEvidenceItems(filteredItems, filters.page)
  const hasFilters = hasActiveAdminEvidenceFilters(filters)
  const exportHref = adminEvidenceExportHref(filters)
  const exportFilename = adminEvidenceExportFilename(filters)

  return (
    <div data-admin-evidence-root="" className="min-w-0">
      <style data-admin-evidence-print-css="">{ADMIN_EVIDENCE_A4_PRINT_CSS}</style>
      <AdminPage
        title="Kiểm duyệt ảnh chứng từ & bảo vệ dữ liệu cá nhân"
        action={
          <a
            href={exportHref}
            download={exportFilename}
            className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
          >
            <DownloadIcon aria-hidden />
            <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV kiểm duyệt"}</span>
          </a>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Kiểm duyệt ảnh chứng từ khoản chi theo Nghị định 93/2021/NĐ-CP và bảo vệ dữ liệu cá nhân theo Nghị định
              13/2023/NĐ-CP.
            </p>
            <InfoTip
              id="admin-evidence-rules-info"
              label="Quy định kiểm duyệt ảnh chứng từ và bảo vệ dữ liệu cá nhân"
              className="mt-0.5 shrink-0 print:hidden"
            >
              Ẩn ngay ảnh lộ thông tin cá nhân để gỡ khỏi sao kê công khai (người tổ chức vẫn thấy ảnh bị ẩn để tải lại
              bản đã che), hoặc giữ ảnh nếu báo cáo không đúng. Mọi thay đổi trạng thái ẩn hoặc hiện lại ảnh đều ghi
              nhật ký kiểm toán (giữ ảnh sẽ đóng các báo cáo đang mở); tệp CSV xuất ra không chứa dữ liệu cá nhân người
              báo cáo.
            </InfoTip>
          </div>
        }
      >
        <AdminEvidenceWorkbench workbench={workbench} filters={filters} pageSlice={pageSlice} />
      </AdminPage>
    </div>
  )
}
