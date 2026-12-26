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
 * Route-scoped A4 portrait print stylesheet for `/admin/emails`
 * (DOS/Give#1357). Kept static and local inside `[data-admin-emails-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * queue filter bar, onboarding quick-filter tags, collapsed preview toggles,
 * InfoTip triggers, and retry forms in print, repeats `thead`/`tfoot` across
 * multi-page tables without trapping tall containers in `break-inside: avoid`,
 * and keeps KPI cards and individual rows intact.
 */
const ADMIN_EMAILS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-emails-root] {",
  "    background: #ffffff !important;",
  "    color: #111827 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-emails-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-emails-root]) > div:not(:has([data-admin-emails-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-emails-root]) > div:has([data-admin-emails-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-emails-root] form,",
  "  [data-admin-emails-root] li > div:has(> form),",
  '  [data-admin-emails-root] [data-slot="infotip"],',
  '  [data-admin-emails-root] section[aria-label="Bộ lọc giám sát email"],',
  '  [data-admin-emails-root] [aria-label="Lọc nhanh theo loại email chào mừng"],',
  '  [data-admin-emails-root] section[aria-labelledby="onboarding-emails"] > details:not([open]),',
  '  [data-admin-emails-root] section[aria-labelledby="filtered-empty"] a[href="/admin/emails"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-emails-root] .overflow-x-auto,",
  '  [data-admin-emails-root] [data-slot="table-container"],',
  "  [data-admin-emails-root] pre {",
  "    max-height: none !important;",
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-emails-root] ul,",
  "  [data-admin-emails-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-emails-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-emails-root] th,",
  "  [data-admin-emails-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-emails-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-emails-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-emails-root] h1,",
  "  [data-admin-emails-root] h2,",
  "  [data-admin-emails-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-admin-emails-root] dl > div,",
  "  [data-admin-emails-root] ul > li,",
  "  [data-admin-emails-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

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
    <div data-admin-emails-root="" className="min-w-0">
      <style data-admin-emails-print-css="">{ADMIN_EMAILS_A4_PRINT_CSS}</style>
      <AdminPage
        title="Giám sát gửi email"
        action={
          <>
            <ButtonLink href="/admin/inbound" variant="secondary" size="sm" className="print:hidden">
              Giám sát tiền vào
            </ButtonLink>
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV email"}</span>
            </a>
          </>
        }
        intro={
          <p>
            Give gửi email qua một hàng chờ: mỗi email được tạo cùng lúc với sự kiện gây ra nó (tiền ủng hộ được ghi
            nhận, đến hạn thanh toán, quyết định kiểm duyệt, chiến dịch kết thúc) và được gửi trong vòng một phút. Gửi
            lỗi thì Give tự thử lại sau 1, 5, 15, 60 phút, 3 giờ và 6 giờ; sau 7 lần vẫn lỗi, email dừng ở đây. Gửi lại
            khi nguyên nhân đã được khắc phục; mỗi lần gửi lại được ghi vào nhật ký kiểm toán.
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
    </div>
  )
}
