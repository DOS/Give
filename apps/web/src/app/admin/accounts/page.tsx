import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  adminAccountsExportFilename,
  adminAccountsExportHref,
  adminAccountsHref,
  fetchAdminAccountsWorkbench,
  filterAndSortAdminAccounts,
  hasActiveAdminAccountsFilters,
  isAdminAccountsStaffStrict,
  parseAdminAccountsFilters,
  type AdminAccountsWorkbenchData,
} from "@/lib/admin-accounts-workbench"
import { requireSession } from "@/lib/auth/session"
import { MODERATION_ROLES } from "@/lib/evidence-moderation"
import { formatVnd } from "@/lib/format"
import { VERIFICATION_TRANSFER_AMOUNT } from "@/lib/receiving-accounts"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminAccountsWorkbench } from "./AdminAccountsWorkbench"

export const metadata: Metadata = {
  title: "Xác minh tài khoản nhận",
  robots: { index: false, follow: false },
}

/**
 * Admin Receiving-Account Verification & Governance Workbench 2.0
 * (`/admin/accounts`, DOS/Give#466).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked BEFORE any
 *   receiving-account query (`404` otherwise).
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) cleanly
 *   redirect to `/auth/login?return_path=...`; other DB errors fail closed to
 *   `error.tsx`.
 * - Preserves 100% of four-eyes self-review block and `reviewAccount` server
 *   action workflows.
 */
export default async function AdminAccountsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminAccountsFilters(searchParams ? await searchParams : {})
  const returnPath = adminAccountsHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isAdminAccountsStaffStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminAccountsWorkbenchData
  let canModerate = false
  try {
    const [loadedWorkbench, moderationCheck] = await Promise.all([
      fetchAdminAccountsWorkbench(db, session.user.id),
      db.rpc("is_admin", { p_roles: [...MODERATION_ROLES] }),
    ])
    if (moderationCheck.error && isSessionRejected(moderationCheck.error)) {
      throw moderationCheck.error
    }
    workbench = loadedWorkbench
    canModerate = !moderationCheck.error && moderationCheck.data === true
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminAccounts(workbench.items, filters)
  const hasFilters = hasActiveAdminAccountsFilters(filters)
  const exportHref = adminAccountsExportHref(filters)
  const exportFilename = adminAccountsExportFilename(filters)

  return (
    <AdminPage
      title="Xác minh tài khoản nhận"
      action={
        <>
          <ButtonLink href="/admin/account-swaps" variant="secondary" size="sm">
            Đổi tài khoản nhận
          </ButtonLink>
          <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV quản trị"}</span>
          </a>
        </>
      }
      intro={
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1">
            Đối chiếu giao dịch thử {formatVnd(VERIFICATION_TRANSFER_AMOUNT)} từ ngân hàng trước khi xác minh tài khoản
            nhận.
          </p>
          <InfoTip
            id="admin-accounts-rules-info"
            label="Quy định xác minh tài khoản nhận và nhật ký kiểm toán"
            className="mt-0.5 shrink-0"
          >
            Xác minh khi đã thấy, từ một nguồn do ngân hàng phát hành (sao kê trên trang chính thức của ngân hàng, hoặc
            biên lai và sao kê đã đối chiếu với ngân hàng), một giao dịch chuyển đi{" "}
            {formatVnd(VERIFICATION_TRANSFER_AMOUNT)} từ đúng số tài khoản này, nội dung đúng bằng mã xác minh, và tên
            người chuyển trên giao dịch trùng tên pháp lý của người tổ chức đã được xác minh. Tên chủ tài khoản và link
            sao kê là do người tổ chức tự khai, chưa được kiểm chứng. Mọi thao tác được ghi vào nhật ký kiểm toán.
          </InfoTip>
        </div>
      }
    >
      <AdminAccountsWorkbench
        workbench={workbench}
        filteredItems={filteredItems}
        filters={filters}
        canModerate={canModerate}
      />
    </AdminPage>
  )
}
