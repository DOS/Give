import clsx from "clsx"
import Image from "next/image"
import Link from "next/link"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { ContactText } from "@/components/ContactText"
import { ActionForm, SubmitButton } from "@/components/forms"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { CoverPlaceholder } from "@/components/ui/CoverPlaceholder"
import { EmptyState } from "@/components/ui/EmptyState"
import { privateCoverUrl } from "@/lib/cover-urls"
import { formatDate, formatVnd } from "@/lib/format"
import {
  hasActiveMyCampaignsFilters,
  type MyCampaignPortfolioItem,
  type MyCampaignsFilters,
} from "@/lib/my-campaigns-workbench"
import { maskStatementDescription } from "@/lib/statement-checker/privacy-masker"

import { duplicateCampaignDraft } from "./actions"

const COUNT = new Intl.NumberFormat("vi-VN")
const PRINT_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
// Disjoint character classes (\p{L} vs +/0) keep scanning strictly linear with zero lookbehinds.
const PRINT_GLUED_PHONE_RE = /(\p{L}+)((?:\+84|0)(?:[35789]\d{8}|2\d{8,9}))(?=$|\D)/gu

/**
 * Masks Vietnamese phones (including letter-glued forms), CCCD/CMND, bank
 * accounts, and email addresses for printable `/quan-ly/chien-dich` views so
 * filtered PDFs never expose raw PII.
 */
export function maskPrintableCampaignQuery(raw: string): string {
  let masked = maskStatementDescription(raw).masked
  masked = masked.replace(PRINT_GLUED_PHONE_RE, (full, prefix: string, phone: string) =>
    /^GV$/i.test(prefix) ? full : `${prefix}${phone.slice(0, 2)}****${phone.slice(-3)}`
  )
  const firstAt = masked.indexOf("@")
  if (firstAt === -1 || masked.indexOf(".", firstAt + 1) === -1) return masked
  return masked.replace(PRINT_EMAIL_RE, "[email đã ẩn]")
}

/**
 * Campaign portfolio list and filtered empty state for `/quan-ly/chien-dich` (DOS/Give#477).
 *
 * Preserves all existing row behaviors: private cover thumbnails, live progress
 * bars, review notes callout (`changes_requested` / `suspended`), `#264`-scoped
 * 1-click `health.actions`, `duplicateCampaignDraft` form, and public page /
 * Decree 93 report (`/chien-dich/[slug]/bao-cao`) quick links.
 */
export function CampaignPortfolioList({
  items,
  totalCount,
  filters,
}: {
  items: readonly MyCampaignPortfolioItem[]
  totalCount: number
  filters: MyCampaignsFilters
}) {
  const isFiltered = hasActiveMyCampaignsFilters(filters)

  if (items.length === 0) {
    const emptyTitle = filters.q
      ? `Không tìm thấy chiến dịch khớp “${maskPrintableCampaignQuery(filters.q)}”.`
      : "Không có chiến dịch nào khớp bộ lọc hiện tại."

    return (
      <EmptyState
        level={2}
        title={emptyTitle}
        action={
          <ButtonLink href="/quan-ly/chien-dich" variant="secondary">
            Xóa bộ lọc
          </ButtonLink>
        }
      >
        Thử đổi bộ lọc trạng thái, loại chiến dịch, vai trò hoặc xóa từ khóa tìm kiếm để xem lại toàn bộ danh mục của
        bạn.
      </EmptyState>
    )
  }

  return (
    <div className="space-y-3">
      {isFiltered && (
        <p className="text-sm text-muted tabular-nums">
          Đang hiển thị {COUNT.format(items.length)} / {COUNT.format(totalCount)} chiến dịch phù hợp.
        </p>
      )}
      <ul aria-label="Danh sách chiến dịch của tôi" className="divide-y divide-border card">
        {items.map((item) => {
          const { campaign, health, isPublicVisible, publicHref, publicReportHref, canDuplicate } = item
          const reviewNote = campaign.review_note?.trim()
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
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <TypeBadge type={campaign.type} />
                    <StatusBadge status={campaign.status} />
                    {campaign.role === "editor" && (
                      <Badge tone="info" wrap>
                        Đồng tổ chức
                      </Badge>
                    )}
                  </div>
                  <h2 className="mt-2 text-h3 break-words">
                    <Link
                      href={`/quan-ly/chien-dich/${campaign.id}`}
                      className="text-fg hover:text-primary hover:underline"
                    >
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
                {isPublicVisible && publicHref && (
                  <ButtonLink href={publicHref} variant="secondary">
                    Xem trang<span className="sr-only">{`: ${campaign.title}`}</span>
                  </ButtonLink>
                )}
                {publicReportHref && (
                  <ButtonLink href={publicReportHref} variant="secondary">
                    Hồ sơ minh bạch<span className="sr-only">{`: ${campaign.title}`}</span>
                  </ButtonLink>
                )}
                {canDuplicate && (
                  <ActionForm action={duplicateCampaignDraft.bind(null, campaign.id)}>
                    <SubmitButton className={buttonClass({ variant: "secondary" })}>
                      Tạo bản sao chiến dịch<span className="sr-only">{`: ${campaign.title}`}</span>
                    </SubmitButton>
                  </ActionForm>
                )}
                <ButtonLink href={`/quan-ly/chien-dich/${campaign.id}`} variant="secondary">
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
