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
    <AdminPage
      title="Kiểm duyệt ảnh chứng từ & bảo vệ dữ liệu cá nhân"
      action={
        <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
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
            className="mt-0.5 shrink-0"
          >
            Ẩn ngay ảnh lộ thông tin cá nhân để gỡ khỏi sao kê công khai (người tổ chức vẫn thấy ảnh bị ẩn để tải lại
            bản đã che), hoặc giữ ảnh nếu báo cáo không đúng. Mọi thay đổi trạng thái ẩn hoặc hiện lại ảnh đều ghi nhật
            ký kiểm toán (giữ ảnh sẽ đóng các báo cáo đang mở); tệp CSV xuất ra không chứa dữ liệu cá nhân người báo
            cáo.
          </InfoTip>
        </div>
      }
    >
      <AdminEvidenceWorkbench workbench={workbench} filters={filters} pageSlice={pageSlice} />
    </AdminPage>
  )
}
