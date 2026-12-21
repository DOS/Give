import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  adminOwnTransfersExportFilename,
  adminOwnTransfersExportHref,
  adminOwnTransfersHref,
  fetchAdminOwnTransfersWorkbench,
  filterAndSortAdminOwnTransfers,
  filterMarkedOwnTransfers,
  hasActiveAdminOwnTransfersFilters,
  isSwapsFinanceStaffStrict,
  parseAdminOwnTransfersFilters,
  type AdminOwnTransfersWorkbenchData,
} from "@/lib/admin-swaps-workbench"
import { requireSession } from "@/lib/auth/session"
import { OWN_TRANSFER_LABEL } from "@/lib/own-transfers"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminOwnTransfersWorkbench } from "./AdminOwnTransfersWorkbench"

export const metadata: Metadata = {
  title: "Chuyển sang tài khoản mới",
  robots: { index: false, follow: false },
}

/**
 * Admin Own-Transfer Reconciliation Workbench 2.0 (`/admin/own-transfers`,
 * DOS/Give#479).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strict `FINANCE_ROLES` (`finance`, `admin`) RBAC checked via
 *   `isSwapsFinanceStaffStrict(db)` BEFORE any swap/transfer query (`notFound()` otherwise).
 * - Expired/invalid JWTs (`PGRST301`/`PGRST303`) cleanly redirect to
 *   `/auth/login?return_path=...`; other DB errors fail closed to `error.tsx`.
 * - Preserves 100% of four-eyes `own` callout, `pairCandidates`, `sentElsewhere`
 *   warning, and `markOwnTransfer` server action workflows.
 */
export default async function AdminOwnTransfersPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminOwnTransfersFilters(searchParams ? await searchParams : {})
  const returnPath = adminOwnTransfersHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isSwapsFinanceStaffStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminOwnTransfersWorkbenchData
  try {
    workbench = await fetchAdminOwnTransfersWorkbench(db, session.user.id)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminOwnTransfers(workbench.items, filters)
  const filteredMarked = filterMarkedOwnTransfers(workbench.marked, filters.q)
  const hasFilters = hasActiveAdminOwnTransfersFilters(filters)
  const exportHref = adminOwnTransfersExportHref(filters)
  const exportFilename = adminOwnTransfersExportFilename(filters)

  return (
    <AdminPage
      title="Chuyển sang tài khoản mới"
      action={
        <>
          <ButtonLink href="/admin/accounts" variant="secondary" size="sm">
            Xác minh tài khoản nhận
          </ButtonLink>
          <ButtonLink href="/admin/account-swaps" variant="secondary" size="sm">
            Đổi tài khoản nhận
          </ButtonLink>
          <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV đối chiếu"}</span>
          </a>
        </>
      }
      intro={
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1">
            Đối chiếu sao kê hai tài khoản và đánh dấu cặp giao dịch chuyển số dư sang tài khoản mới để tránh tính
            trùng.
          </p>
          <InfoTip
            id="admin-own-transfers-rules-info"
            label="Quy định đối chiếu chuyển số dư sang tài khoản mới"
            className="mt-0.5 shrink-0"
          >
            Khi người tổ chức chuyển số dư từ tài khoản cũ sang tài khoản mới sau khi đổi tài khoản, cùng một khoản tiền
            bị tính hai lần vào đã nhận và một lần vào đã chi. Đối chiếu sao kê hai tài khoản rồi đánh dấu cặp giao
            dịch: cặp đó không còn tính vào đã nhận hay đã chi, và sao kê công khai ghi “{OWN_TRANSFER_LABEL}”. Khoản
            chi tiêu thật thì để người tổ chức giải trình như thường.
          </InfoTip>
        </div>
      }
    >
      <AdminOwnTransfersWorkbench
        workbench={workbench}
        filteredItems={filteredItems}
        filteredMarked={filteredMarked}
        filters={filters}
      />
    </AdminPage>
  )
}
