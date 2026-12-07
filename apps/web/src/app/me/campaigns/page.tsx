import clsx from "clsx"
import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { ContactText } from "@/components/ContactText"
import { ActionForm, SubmitButton } from "@/components/forms"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { CoverPlaceholder } from "@/components/ui/CoverPlaceholder"
import { EmptyState } from "@/components/ui/EmptyState"
import { PageHeader } from "@/components/ui/PageHeader"
import { SkeletonList } from "@/components/ui/Skeleton"
import { requireSession, type Session } from "@/lib/auth/session"
import { canDuplicateCampaign } from "@/lib/campaign-faqs"
import { listMyWorkspaceCampaigns } from "@/lib/campaign-members"
import { isPublicCampaignVisible } from "@/lib/campaigns"
import { privateCoverUrl } from "@/lib/cover-urls"
import { formatDate, formatVnd } from "@/lib/format"
import { dashboardSummaryParts, loadOrganizerDashboard } from "@/lib/organizer-dashboard"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MePage } from "../_components/MePage"

import { duplicateCampaignDraft } from "./actions"

export const metadata: Metadata = { title: "Chiến dịch của tôi", robots: { index: false } }

export default async function MyCampaignsPage() {
  const session = await requireSession("/me/campaigns")

  return (
    <MePage section="campaigns">
      <PageHeader title="Chiến dịch của tôi" actions={<ButtonLink href="/start">Tạo chiến dịch</ButtonLink>}>
        Sửa nội dung, gắn tài khoản nhận tiền, giải trình khoản chi, mời đồng tổ chức và giao quà cho từng chiến dịch.
      </PageHeader>
      <Suspense fallback={<SkeletonList label="Đang tải chiến dịch…" />}>
        <CampaignList session={session} />
      </Suspense>
    </MePage>
  )
}

async function CampaignList({ session }: { session: Session }) {
  const db = dbAs(session.accessToken)
  let campaigns
  try {
    campaigns = await listMyWorkspaceCampaigns(db, session.user.id)
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent("/me/campaigns")}`)
    throw error
  }

  if (campaigns.length === 0) {
    return (
      <EmptyState level={2} title="Bạn chưa có chiến dịch nào.">
        Gây quỹ từ thiện hoặc cho một dự án sáng tạo. Bản nháp chỉ bạn thấy cho tới khi bạn gửi duyệt.
      </EmptyState>
    )
  }

  const dashboard = await loadOrganizerDashboard(db, campaigns)
  const summaryParts = dashboardSummaryParts(dashboard.summary)
  const hasWarningActions =
    dashboard.summary.totalUnexplainedOutCount > 0 ||
    dashboard.summary.totalUnmatchedCount > 0 ||
    dashboard.summary.totalRefundOwedVnd > 0

  return (
    <div className="space-y-6">
      {dashboard.summary.totalActionCount > 0 && (
        <Callout
          tone={hasWarningActions ? "warning" : "info"}
          title={
            <span className="tabular-nums">
              Có {dashboard.summary.campaignsNeedingActionCount} chiến dịch cần xử lý (
              {dashboard.summary.totalActionCount} việc cần làm)
            </span>
          }
        >
          {summaryParts.length > 0 && <p className="text-sm text-fg tabular-nums">{summaryParts.join(" · ")}</p>}
        </Callout>
      )}
      <ul className="divide-y divide-border card">
        {campaigns.map((campaign) => {
          const reviewNote = campaign.review_note?.trim()
          const health = dashboard.byCampaignId.get(campaign.id)
          const hasLiveProgress = health?.raisedAmount != null && health.progressPercent != null

          return (
            <li key={campaign.id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-6">
              <div className="flex min-w-0 flex-1 gap-4">
                <div className="relative hidden aspect-[16/9] w-32 shrink-0 overflow-hidden rounded bg-surface sm:block">
                  {campaign.cover?.storage_path ? (
                    <Image
                      src={privateCoverUrl(campaign.cover.storage_path)}
                      unoptimized
                      alt=""
                      fill
                      sizes="128px"
                      className="object-cover"
                    />
                  ) : (
                    <CoverPlaceholder type={campaign.type} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <TypeBadge type={campaign.type} />
                    <StatusBadge status={campaign.status} />
                    {campaign.role === "editor" && <Badge tone="info">Đồng tổ chức</Badge>}
                  </div>
                  <h2 className="mt-2 text-h3 break-words">
                    <Link href={`/me/campaigns/${campaign.id}`} className="text-fg hover:text-primary hover:underline">
                      {campaign.title}
                    </Link>
                  </h2>
                  {hasLiveProgress ? (
                    <div className="mt-2 space-y-1">
                      <ProgressBar
                        percent={health.progressPercent!}
                        size="sm"
                        className="max-w-80"
                        label={`Tiến độ gây quỹ: ${campaign.title}`}
                      />
                      <p className="text-sm text-muted tabular-nums">
                        {campaign.type === "give" ? "Đã nhận " : "Đã cam kết "}
                        <span className="font-semibold text-fg">{formatVnd(health.raisedAmount!)}</span>
                        {" / "}
                        <span className="font-semibold text-fg">{formatVnd(campaign.goal_amount)}</span>
                        {" · "}
                        <span className="font-semibold text-fg">{health.progressPercent}%</span>
                        {" · Tạo ngày "}
                        {formatDate(campaign.created_at)}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-muted">
                      Mục tiêu{" "}
                      <span className="font-semibold text-fg tabular-nums">{formatVnd(campaign.goal_amount)}</span> ·
                      Tạo ngày {formatDate(campaign.created_at)}
                    </p>
                  )}
                  {(campaign.status === "changes_requested" || campaign.status === "suspended") && reviewNote && (
                    <p
                      className={`mt-2 max-w-[68ch] text-sm font-medium break-words whitespace-pre-line ${
                        campaign.status === "suspended" ? "text-danger" : "text-warning"
                      }`}
                    >
                      {campaign.status === "suspended" ? "Lý do tạm dừng: " : "Cần sửa: "}
                      <ContactText text={reviewNote} />
                    </p>
                  )}
                  {health && health.actions.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <span className="text-sm font-semibold text-fg">Việc cần làm:</span>
                      {health.actions.map((action) => (
                        <Link
                          key={action.kind}
                          href={action.href}
                          className={clsx(
                            "inline-flex min-h-11 items-center rounded text-sm font-semibold tabular-nums underline-offset-4 hover:underline",
                            action.tone === "warning" ? "text-warning" : "text-primary"
                          )}
                        >
                          {action.label}
                          <span className="sr-only">{`: ${campaign.title}`}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-start gap-3 sm:shrink-0">
                {isPublicCampaignVisible(campaign) && (
                  <ButtonLink href={`/campaigns/${campaign.slug}`} variant="secondary">
                    Xem trang<span className="sr-only">{`: ${campaign.title}`}</span>
                  </ButtonLink>
                )}
                {canDuplicateCampaign(campaign.role, campaign.status) && (
                  <ActionForm action={duplicateCampaignDraft.bind(null, campaign.id)}>
                    <SubmitButton className={buttonClass({ variant: "secondary" })}>
                      Tạo bản sao chiến dịch<span className="sr-only">{`: ${campaign.title}`}</span>
                    </SubmitButton>
                  </ActionForm>
                )}
                <ButtonLink href={`/me/campaigns/${campaign.id}`} variant="secondary">
                  {campaign.role === "editor" ? "Chỉnh sửa" : "Quản lý"}
                  <span className="sr-only">{`: ${campaign.title}`}</span>
                </ButtonLink>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
