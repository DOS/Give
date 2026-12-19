import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import {
  adminEmailExportFilename,
  adminEmailExportHref,
  adminEmailHref,
  fetchAdminEmailWorkbench,
  filterAndSortAdminEmailItems,
  hasActiveAdminEmailFilters,
  isAdminOnlyStrict,
  parseAdminEmailFilters,
  type AdminEmailWorkbenchData,
} from "@/lib/admin-ops-health-workbench"
import { requireSession } from "@/lib/auth/session"
import { dbAs, dbService } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"
import { AdminEmailsWorkbench } from "./AdminEmailsWorkbench"
import { buildOnboardingEmailPreviews } from "./onboarding-preview"

export const metadata: Metadata = {
  title: "Giám sát gửi email",
  robots: { index: false, follow: false },
}

/**
 * Admin Transactional Email Deliverability Health Monitor 2.0
 * (`/admin/emails`, DOS/Give#467).
 *
 * Security & privacy invariants:
 * - Strictly `["admin"]`-only via `isAdminOnlyStrict(dbAs(session.accessToken))`
 *   BEFORE touching `dbService()`. Non-admin staff (`finance`, `moderator`) and
 *   regular users receive `notFound()` with ZERO `dbService()` calls.
 * - Expired/invalid JWTs (`isSessionRejected` / `PGRST301`/`PGRST303`) cleanly
 *   redirect to `/auth/login?return_path=...`; other DB errors fail closed to
 *   `error.tsx` (never fabricating 0 counts).
 * - Recipient emails are strictly masked via `maskEmail`; never rendered raw.
 * - Preserves existing `retryEmail` action and SES throttle callout.
 */
export default async function AdminEmailsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminEmailFilters(searchParams ? await searchParams : {})
  const returnPath = adminEmailHref(filters)
  const session = await requireSession(returnPath)

  let allowed = false
  try {
    allowed = await isAdminOnlyStrict(dbAs(session.accessToken))
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  const workbench: AdminEmailWorkbenchData = await fetchAdminEmailWorkbench(dbService())
  const filteredItems = filterAndSortAdminEmailItems(workbench.items, filters)
  const onboardingPreviews = buildOnboardingEmailPreviews()
  const hasFilters = hasActiveAdminEmailFilters(filters)
  const exportHref = adminEmailExportHref(filters)
  const exportFilename = adminEmailExportFilename(filters)

  return (
    <AdminPage
      title="Giám sát gửi email"
      action={
        <>
          <ButtonLink href="/admin/inbound" variant="secondary" size="sm">
            Giám sát tiền vào
          </ButtonLink>
          <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV email"}</span>
          </a>
        </>
      }
      intro={
        <p>
          Give gửi email qua một hàng chờ: mỗi email được tạo cùng lúc với sự kiện gây ra nó (tiền ủng hộ được ghi nhận,
          đến hạn thanh toán, quyết định kiểm duyệt, chiến dịch kết thúc) và được gửi trong vòng một phút. Gửi lỗi thì
          Give tự thử lại sau 1, 5, 15, 60 phút, 3 giờ và 6 giờ; sau 7 lần vẫn lỗi, email dừng ở đây. Gửi lại khi nguyên
          nhân đã được khắc phục; mỗi lần gửi lại được ghi vào nhật ký kiểm toán.
        </p>
      }
    >
      <AdminEmailsWorkbench
        workbench={workbench}
        filters={filters}
        filteredItems={filteredItems}
        onboardingPreviews={onboardingPreviews}
      />
    </AdminPage>
  )
}
