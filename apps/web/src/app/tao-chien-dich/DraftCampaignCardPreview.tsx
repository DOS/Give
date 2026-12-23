"use client"

import { TypeBadge } from "@/components/badges"
import { ProgressBar } from "@/components/ProgressBar"
import { CoverPlaceholder } from "@/components/ui/CoverPlaceholder"
import { CheckIcon, ChevronDownIcon, EyeIcon, ShieldIcon } from "@/components/ui/icons"
import type { CampaignType } from "@/lib/campaigns"
import { formatVnd } from "@/lib/format"
import { cn } from "@/lib/utils"

export const DRAFT_CATEGORY_LABELS: Record<string, string> = {
  healthcare: "Y tế",
  "education-charity": "Giáo dục",
  "disaster-relief": "Cứu trợ thiên tai",
  technology: "Công nghệ",
}

export function draftCategoryLabelFromSlug(slug: string | null | undefined): string | null {
  if (!slug) return null
  return DRAFT_CATEGORY_LABELS[slug] ?? null
}

export const DRAFT_TITLE_FALLBACKS: Record<CampaignType, string> = {
  give: "Tiêu đề chiến dịch từ thiện của bạn",
  back: "Tiêu đề dự án sáng tạo của bạn",
}

export interface DraftCampaignCardPreviewProps {
  type: CampaignType
  title: string
  goalVnd: number | null
  categoryLabel?: string | null
  organizerName?: string | null
  organizerVerified?: boolean
  className?: string
}

function DraftPreviewCard({
  type,
  title,
  goalVnd,
  categoryLabel,
  organizerName,
  organizerVerified = false,
}: Omit<DraftCampaignCardPreviewProps, "className">) {
  const trimmedTitle = title.trim()
  const hasTitle = trimmedTitle.length > 0
  const displayTitle = hasTitle ? trimmedTitle : DRAFT_TITLE_FALLBACKS[type]
  const trimmedCategory = categoryLabel?.trim() || null
  const trimmedOrganizer = organizerName?.trim() || null
  const validGoal = goalVnd !== null && Number.isFinite(goalVnd) && goalVnd > 0 ? goalVnd : null

  return (
    <article data-draft-preview-card className="min-w-0 overflow-hidden card">
      <div className="relative aspect-video overflow-hidden rounded-t-md bg-surface">
        <CoverPlaceholder type={type} />
      </div>

      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <TypeBadge type={type} />
          {trimmedCategory && (
            <span
              data-draft-preview-category
              className="inline-flex h-7 items-center rounded bg-surface px-2.5 text-sm text-muted"
            >
              {trimmedCategory}
            </span>
          )}
        </div>

        <h3
          data-draft-preview-title
          className={cn("line-clamp-2 text-h3 break-words", hasTitle ? "text-fg" : "text-muted")}
        >
          {displayTitle}
        </h3>

        {trimmedOrganizer && (
          <p data-draft-preview-organizer className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
            <span className="truncate">{trimmedOrganizer}</span>
            {organizerVerified && (
              <CheckIcon
                width={16}
                height={16}
                className="shrink-0 text-primary"
                role="img"
                aria-hidden={false}
                aria-label="Đã xác minh"
              />
            )}
          </p>
        )}

        <ProgressBar percent={0} size="sm" />

        <p data-draft-preview-goal className="text-sm tabular-nums">
          <span className="font-bold text-fg">{formatVnd(0)}</span>
          <span className="text-muted">
            {validGoal !== null ? ` / Mục tiêu ${formatVnd(validGoal)}` : " / Mục tiêu chưa đặt"}
          </span>
        </p>

        <p data-draft-preview-trust className="flex items-center gap-2 border-t border-border pt-3 text-sm text-muted">
          <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
          <span>0% phí · VietQR trực tiếp</span>
        </p>
      </div>
    </article>
  )
}

/**
 * Live client-side campaign card preview while drafting on `/tao-chien-dich` (DOS/Give#1191).
 * Renders as a sticky right column on desktop (`lg:`) and a compact collapsed `<details>`
 * disclosure on mobile so mobile forms stay unobstructed.
 */
export function DraftCampaignCardPreview({
  type,
  title,
  goalVnd,
  categoryLabel = null,
  organizerName = null,
  organizerVerified = false,
  className,
}: DraftCampaignCardPreviewProps) {
  return (
    <div data-draft-campaign-preview className={cn("min-w-0", className)}>
      <details data-draft-preview-mobile className="group border-y border-border py-2 lg:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
          <span className="inline-flex min-w-0 items-center gap-2">
            <EyeIcon width={16} height={16} className="shrink-0 text-primary" />
            <span>Xem trước thẻ chiến dịch</span>
          </span>
          <ChevronDownIcon
            width={16}
            height={16}
            className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="pt-2 pb-2">
          <DraftPreviewCard
            type={type}
            title={title}
            goalVnd={goalVnd}
            categoryLabel={categoryLabel}
            organizerName={organizerName}
            organizerVerified={organizerVerified}
          />
        </div>
      </details>

      <aside data-draft-preview-desktop aria-label="Xem trước thẻ chiến dịch" className="hidden lg:block">
        <p className="mb-3 flex items-center gap-2 text-sm font-medium text-muted">
          <EyeIcon width={16} height={16} className="shrink-0 text-primary" />
          <span>Xem trước thẻ chiến dịch</span>
        </p>
        <DraftPreviewCard
          type={type}
          title={title}
          goalVnd={goalVnd}
          categoryLabel={categoryLabel}
          organizerName={organizerName}
          organizerVerified={organizerVerified}
        />
      </aside>
    </div>
  )
}
