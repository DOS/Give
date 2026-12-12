import type { ReactNode } from "react"

import { getCachedAdminQueueCounts, getCachedAdminRoles, sumAvailable } from "@/lib/admin-queues"
import { getSession } from "@/lib/auth/session"

import { AdminNav, type AdminNavLink } from "./_components/AdminNav"

/**
 * The admin section's frame (DESIGN.md 8): the pages this person's role
 * opens as a side navigation from 1024px and tabs below, beside the page.
 * Each page still checks the role itself (and 404s); the tabs are only
 * navigation, so a signed-out or non-staff visitor sees none.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const links = await adminLinks()
  return (
    <div className="container-page pt-6 pb-16 sm:pt-8 lg:grid lg:grid-cols-12 lg:gap-x-6 lg:pb-24">
      {links.length > 0 && (
        <div className="min-w-0 lg:col-span-3">
          <AdminNav links={links} />
        </div>
      )}
      <div className={links.length > 0 ? "mt-8 min-w-0 lg:col-span-9 lg:mt-0" : "min-w-0 lg:col-span-12"}>
        {children}
      </div>
    </div>
  )
}

async function adminLinks(): Promise<AdminNavLink[]> {
  const session = await getSession()
  if (!session) return []
  const { moderates, finance, admin } = await getCachedAdminRoles(session.accessToken)
  // Non-staff callers receive empty navigation with zero queue count queries.
  if (!moderates && !finance && !admin) return []

  // Per-request memoized counts (shared with `/admin` page); roles are
  // verified internally via `getCachedAdminRoles`, and `dbService()` is
  // resolved lazily inside `Promise.allSettled` solely for `give.outbox`
  // integer counts when `admin === true`.
  const counts = await getCachedAdminQueueCounts(session.accessToken)

  return [
    ...(moderates
      ? [
          {
            href: "/admin",
            label: "Kiểm duyệt",
            count: sumAvailable(
              counts.reviewCampaigns,
              counts.waitingForAccount,
              counts.recoveryCampaigns,
              counts.pendingOrganizers
            ),
          },
          {
            href: "/admin/reports",
            label: "Báo cáo",
            count: sumAvailable(counts.campaignReports, counts.commentReports, counts.wishReports),
          },
          { href: "/admin/evidence", label: "Ảnh chứng từ", count: counts.evidenceReports },
          { href: "/admin/payment-requests", label: "Thanh toán" },
        ]
      : []),
    ...(moderates || finance ? [{ href: "/admin/ai-screening", label: "Thẩm định AI" }] : []),
    ...(finance
      ? [
          { href: "/admin/accounts", label: "Tài khoản nhận", count: counts.pendingAccounts },
          { href: "/admin/account-swaps", label: "Đổi tài khoản", count: counts.pendingAccountSwaps },
          { href: "/admin/own-transfers", label: "Chuyển tài khoản" },
          { href: "/admin/statements", label: "Sao kê", count: counts.ambiguousStatementRows },
          { href: "/admin/unmatched", label: "Chưa khớp", count: counts.unmatchedTransactions },
          { href: "/admin/refunds", label: "Hoàn tiền", count: counts.pendingRefunds },
          { href: "/admin/inbound", label: "Tiền vào bị dừng", count: counts.parkedInboundEvents },
          { href: "/admin/matches", label: "Tài trợ đối ứng", count: counts.pendingSponsorMatches },
          { href: "/admin/compliance", label: "Giám sát NĐ 93" },
        ]
      : []),
    ...(admin
      ? [
          { href: "/admin/emails", label: "Email", count: counts.heldOrDeadEmails },
          { href: "/admin/roles", label: "Phân quyền" },
          { href: "/admin/audit", label: "Nhật ký kiểm toán" },
        ]
      : []),
  ]
}
