"use client"

import { Badge } from "@/components/ui/Badge"
import { CheckBadgeIcon, MessageIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { DEMO_SAMPLE_BADGE, type DemoComment } from "@/lib/demo-campaign-shared"
import { formatDate, formatVnd } from "@/lib/format"
import { cn } from "@/lib/utils"

export interface DemoCommentsPanelProps {
  isBack: boolean
  comments: readonly DemoComment[]
}

function initialsFromName(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
  if (words.length === 0) return "GV"
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0] ?? ""}${words[words.length - 1][0] ?? ""}`.toUpperCase()
}

/**
 * Community supporter comments, wishes, and verified organizer replies
 * (DOS/Give#984). Uses square 4px initial tiles (zero `rounded-full`) and flat
 * filled reply surfaces (zero nested bordered cards).
 */
export function DemoCommentsPanel({ isBack, comments }: DemoCommentsPanelProps) {
  return (
    <div data-demo-comments-panel className="min-w-0 space-y-4">
      <div className="flex items-center gap-2">
        <h3 className="flex items-center gap-2 text-h3 text-fg">
          <MessageIcon width={20} height={20} className={cn("shrink-0", isBack ? "text-accent" : "text-primary")} />
          <span>Lời nhắn &amp; trao đổi cộng đồng ({comments.length})</span>
        </h3>
        <InfoTip label="Giải thích mục lời nhắn cộng đồng trên trang mẫu">
          Đây là các lời nhắn và phản hồi của đơn vị thực hiện thuộc bộ {DEMO_SAMPLE_BADGE.toLowerCase()}. Trên chiến
          dịch thật, người ủng hộ có thể gửi lời chúc kèm giao dịch đã đối soát.
        </InfoTip>
      </div>

      <ol className="space-y-4">
        {comments.map((comment) => (
          <li key={comment.id} data-demo-comment-item={comment.id} className="card p-4 sm:p-6">
            <article className="min-w-0">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    "inline-flex size-9 shrink-0 items-center justify-center rounded text-sm font-bold",
                    isBack ? "bg-accent-soft text-accent" : "bg-primary-soft text-primary"
                  )}
                >
                  {initialsFromName(comment.authorName)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-base font-semibold text-fg">{comment.authorName}</span>
                    {comment.badgeLabel && (
                      <Badge tone={isBack ? "accent" : "brand"} wrap>
                        {comment.badgeLabel}
                      </Badge>
                    )}
                    {typeof comment.amountVnd === "number" && comment.amountVnd > 0 && (
                      <span
                        className={cn("text-sm font-semibold tabular-nums", isBack ? "text-accent" : "text-primary")}
                      >
                        {formatVnd(comment.amountVnd)}
                      </span>
                    )}
                  </div>
                  <time dateTime={comment.postedAt} className="mt-0.5 block text-sm text-muted tabular-nums">
                    {formatDate(comment.postedAt)}
                  </time>
                </div>
              </div>

              <p className="mt-3 max-w-[68ch] text-base leading-relaxed text-fg">{comment.body}</p>

              {comment.reply && (
                <div data-demo-comment-reply={comment.id} className="mt-4 min-w-0 space-y-2 rounded-md bg-surface p-4">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <CheckBadgeIcon
                      width={16}
                      height={16}
                      className={cn("shrink-0", isBack ? "text-accent" : "text-primary")}
                    />
                    <span className="text-sm font-semibold text-fg">{comment.reply.authorName}</span>
                    <Badge tone="neutral" wrap>
                      {comment.reply.authorRole}
                    </Badge>
                    <time dateTime={comment.reply.postedAt} className="text-sm text-muted tabular-nums">
                      {formatDate(comment.reply.postedAt)}
                    </time>
                  </div>
                  <p className="max-w-[68ch] text-sm leading-relaxed text-fg">{comment.reply.body}</p>
                </div>
              )}
            </article>
          </li>
        ))}
      </ol>
    </div>
  )
}
