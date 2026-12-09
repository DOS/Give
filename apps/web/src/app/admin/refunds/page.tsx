import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import {
  adminRefundsExportFilename,
  adminRefundsExportHref,
  adminRefundsHref,
  filterAndSortAdminRefunds,
  hasActiveAdminRefundsFilters,
  isFinanceStaffForRefunds,
  loadAdminRefundsWorkbench,
  parseAdminRefundsFilters,
  type AdminRefundsWorkbenchData,
} from "@/lib/admin-refunds-workbench"
import { requireSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"

import { AdminRefundsWorkbench } from "./AdminRefundsWorkbench"
import { RefundsIntro } from "./RefundsIntro"
import { RefundsMetricsSummary } from "./RefundsMetricsSummary"

export const metadata: Metadata = {
  title: "Ghi khoản hoàn tiền",
  robots: { index: false, follow: false },
}

/**
 * Admin Refund Lifecycle & Unexplained Outgoing Command Center 2.0
 * (`/admin/refunds`, DOS/Give#203 & DOS/Give#465).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strictly gated on `FINANCE_ROLES` (`finance`, `admin`) via
 *   `isFinanceStaffForRefunds(db)` BEFORE any bank transaction query; non-finance
 *   callers receive `404` (`notFound()`), expired JWTs (`PGRST301`/`PGRST303`)
 *   cleanly redirect to `/auth/login?return_path=...`, and DB errors fail closed
 *   to `error.tsx`.
 */
export default async function AdminRefundsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminRefundsFilters(searchParams ? await searchParams : {})
  const returnPath = adminRefundsHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isFinanceStaffForRefunds(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminRefundsWorkbenchData
  try {
    workbench = await loadAdminRefundsWorkbench(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const filteredItems = filterAndSortAdminRefunds(workbench.items, filters)
  const hasFilters = hasActiveAdminRefundsFilters(filters)
  const exportHref = adminRefundsExportHref(filters)
  const exportFilename = adminRefundsExportFilename()

  return (
    <AdminPage
      title="Ghi khoản hoàn tiền"
      action={
        <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
          <DownloadIcon aria-hidden />
          <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV hoàn tiền"}</span>
        </a>
      }
      intro={<RefundsIntro />}
    >
      <RefundsMetricsSummary summary={workbench.summary} />
      <AdminRefundsWorkbench items={filteredItems} summary={workbench.summary} filters={filters} />
    </AdminPage>
  )
}
