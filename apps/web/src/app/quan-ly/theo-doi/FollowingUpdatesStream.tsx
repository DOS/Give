import Link from "next/link"

import { TypeBadge } from "@/components/badges"
import { Badge } from "@/components/ui/Badge"
import { LockIcon } from "@/components/ui/icons"
import {
  isValidCampaignSlug,
  safeFollowingUpdateHref,
  type FollowingFeedUpdate,
  type FollowingUpdatesStreamResult,
} from "@/lib/following-feed"
import { formatDate } from "@/lib/format"

export interface FollowingUpdatesStreamProps {
  stream: FollowingUpdatesStreamResult
}

/**
 * Unified "Cập nhật mới nhất" stream for `/quan-ly/theo-doi` (DOS/Give#408).
 *
 * Security & privacy invariants:
 * - Never uses `dangerouslySetInnerHTML`; excerpts render strictly as JSX text.
 * - When `update.locked === true`, NEVER renders body text or excerpts — shows
 *   the `"Chỉ dành cho người ủng hộ"` badge and deep-links to
 *   `/chien-dich/[slug]#cap-nhat-<id>`.
 * - Re-validates campaign slug (`SLUG_PATTERN`) and update UUID before emitting
 *   any deep-link `href`.
 * - Follows DESIGN.md: one card list (`divide-y divide-border card`), zero
 *   nested boxes, semantic tokens only, `max-w-[68ch]` measure, and `min-h-11`
 *   touch targets for action links.
 */
export function FollowingUpdatesStream({ stream }: FollowingUpdatesStreamProps) {
  const { updates, scannedCampaignCount, totalPublicCampaignCount, failedCampaignCount } = stream

  if (totalPublicCampaignCount === 0 && updates.length === 0) {
    return null
  }

  const safeUpdates = updates.flatMap((update) => {
    if (!isValidCampaignSlug(update.campaign_slug)) return []
    const href = safeFollowingUpdateHref(update.campaign_slug, update.id)
    if (!href) return []
    return [{ update, href }]
  })

  const allFailed = scannedCampaignCount > 0 && failedCampaignCount >= scannedCampaignCount && safeUpdates.length === 0

  return (
    <section aria-labelledby="following-updates-heading" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="following-updates-heading" className="text-h2">
          Cập nhật mới nhất
          {safeUpdates.length > 0 && <span className="font-normal text-muted"> ({safeUpdates.length})</span>}
        </h2>
        {totalPublicCampaignCount > scannedCampaignCount && (
          <p className="text-sm text-muted">
            Tổng hợp từ {scannedCampaignCount} chiến dịch công khai theo dõi gần nhất.
          </p>
        )}
      </div>

      {allFailed ? (
        <p className="text-sm text-muted">Tạm thời không tải được cập nhật mới nhất. Vui lòng thử lại sau.</p>
      ) : safeUpdates.length === 0 ? (
        <p className="text-sm text-muted">
          {failedCampaignCount > 0
            ? "Chưa có cập nhật mới từ các chiến dịch đã tải được. Một số chiến dịch khác tạm thời chưa tải được cập nhật."
            : "Các chiến dịch công khai bạn đang theo dõi chưa có cập nhật mới."}
        </p>
      ) : (
        <>
          {failedCampaignCount > 0 && (
            <p className="text-sm text-muted">Một số chiến dịch tạm thời chưa tải được cập nhật.</p>
          )}
          <ol className="divide-y divide-border card">
            {safeUpdates.map(({ update, href }) => {
              const isBackersOnly = update.visibility === "backers" || update.locked
              const isLocked = update.locked === true
              const safePublishedAt = !Number.isNaN(Date.parse(update.published_at)) ? update.published_at : null

              return (
                <li key={update.id} className="min-w-0 p-4 sm:p-6">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <TypeBadge type={update.campaign_type} />
                    {isBackersOnly && (
                      <Badge tone="brand" wrap icon={<LockIcon width={16} height={16} />}>
                        {isLocked ? "Chỉ dành cho người ủng hộ" : "Dành cho người ủng hộ"}
                      </Badge>
                    )}
                    {safePublishedAt && (
                      <time dateTime={safePublishedAt} className="text-sm text-muted tabular-nums">
                        {formatDate(safePublishedAt)}
                      </time>
                    )}
                  </div>

                  <h3 className="mt-2 text-h3 break-words">
                    <Link href={href} className="relative z-10 text-fg hover:text-primary hover:underline">
                      {update.title}
                    </Link>
                  </h3>

                  <p className="mt-3 flex min-w-0 items-center text-sm text-muted">
                    <Link
                      href={`/chien-dich/${update.campaign_slug}`}
                      className="hit-area min-w-0 font-medium text-muted underline-offset-4 hover:text-fg hover:underline"
                    >
                      <span className="block truncate">{update.campaign_title}</span>
                    </Link>
                  </p>

                  {isLocked ? (
                    <p className="mt-3 max-w-[68ch] text-sm text-fg">
                      Nội dung chỉ hiển thị cho người ủng hộ chiến dịch này. Mở cập nhật trên trang chiến dịch để xem
                      hoặc mở khóa.
                    </p>
                  ) : update.excerpt ? (
                    <p className="mt-3 max-w-[68ch] text-sm break-words text-fg">{update.excerpt}</p>
                  ) : null}

                  <div className="mt-2">
                    <Link
                      href={href}
                      className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
                    >
                      {isLocked ? "Xem trên trang chiến dịch" : "Đọc cập nhật"}
                      <span className="sr-only">{`: ${update.title}`}</span>
                    </Link>
                  </div>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </section>
  )
}

export type { FollowingFeedUpdate }
