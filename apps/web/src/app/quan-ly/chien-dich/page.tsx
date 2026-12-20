import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { PageHeader } from "@/components/ui/PageHeader"
import { SkeletonList } from "@/components/ui/Skeleton"
import { requireSession, type Session } from "@/lib/auth/session"
import {
  filterAndSortMyCampaigns,
  loadMyCampaignsWorkbench,
  myCampaignsHref,
  parseMyCampaignsFilters,
  type MyCampaignsFilters,
  type MyCampaignsWorkbenchData,
} from "@/lib/my-campaigns-workbench"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MePage } from "../_components/MePage"

import { CampaignFilterBar } from "./CampaignFilterBar"
import { CampaignPortfolioList } from "./CampaignPortfolioList"
import { PortfolioKpiStrip } from "./PortfolioKpiStrip"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Chiến dịch của tôi",
  robots: { index: false, follow: false },
}

/**
 * Organizer Campaign Portfolio Command Center 2.0 (`/quan-ly/chien-dich`, DOS/Give#477).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Sanitizes allowlisted query params before passing `returnPath` to `requireSession`
 *   and redirects rejected/expired JWTs (`isSessionRejected`) to `/auth/login?return_path=...`.
 * - Preserves `#264` owner-only isolation via `loadOrganizerDashboard` (co-organizer
 *   editors never trigger owner-only financial/fulfillment queries or see those routes).
 */
export default async function MyCampaignsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseMyCampaignsFilters(searchParams ? await searchParams : {})
  const returnPath = myCampaignsHref(filters)
  const session = await requireSession(returnPath)

  return (
    <MePage section="campaigns">
      <PageHeader title="Chiến dịch của tôi" actions={<ButtonLink href="/tao-chien-dich">Tạo chiến dịch</ButtonLink>}>
        Sửa nội dung, gắn tài khoản nhận tiền, giải trình khoản chi, mời đồng tổ chức và giao quà cho từng chiến dịch.
      </PageHeader>
      <Suspense fallback={<SkeletonList label="Đang tải chiến dịch…" />}>
        <CampaignPortfolio session={session} filters={filters} returnPath={returnPath} />
      </Suspense>
    </MePage>
  )
}

async function CampaignPortfolio({
  session,
  filters,
  returnPath,
}: {
  session: Session
  filters: MyCampaignsFilters
  returnPath: string
}) {
  const db = dbAs(session.accessToken)
  let portfolio: MyCampaignsWorkbenchData
  try {
    portfolio = await loadMyCampaignsWorkbench(db, session.user.id)
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const { items, summary, dashboard } = portfolio

  if (items.length === 0) {
    return (
      <EmptyState level={2} title="Bạn chưa có chiến dịch nào.">
        Gây quỹ từ thiện hoặc cho một dự án sáng tạo. Bản nháp chỉ bạn thấy cho tới khi bạn gửi duyệt.
      </EmptyState>
    )
  }

  const visibleItems = filterAndSortMyCampaigns(items, filters)

  return (
    <div className="space-y-6">
      {dashboard.summary.totalActionCount > 0 && (
        <Callout
          tone={summary.hasWarningActions ? "warning" : "info"}
          title={
            <span className="tabular-nums">
              Có {dashboard.summary.campaignsNeedingActionCount} chiến dịch cần xử lý (
              {dashboard.summary.totalActionCount} việc cần làm)
            </span>
          }
        >
          {summary.summaryParts.length > 0 && (
            <p className="text-sm text-fg tabular-nums">{summary.summaryParts.join(" · ")}</p>
          )}
        </Callout>
      )}

      <PortfolioKpiStrip summary={summary} filters={filters} />

      <CampaignFilterBar filters={filters} summary={summary} />

      <CampaignPortfolioList items={visibleItems} totalCount={items.length} filters={filters} />
    </div>
  )
}
