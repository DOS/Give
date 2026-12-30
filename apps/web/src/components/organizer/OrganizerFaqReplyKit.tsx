"use client"

import { useId, useMemo, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { ChevronDownIcon, MessageIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import { buildOrganizerFaqReplyKit, sanitizeFaqReplyOrigin } from "@/lib/organizer-faq-replies"
import { cn } from "@/lib/utils"

const noSubscribe = () => () => {}

export interface OrganizerFaqReplyKitProps {
  readonly slug: string | null | undefined
  readonly campaignTitle?: string | null
  readonly campaignType?: CampaignType
  readonly status?: CampaignStatus
  readonly origin?: string | null
  /** Whether the viewer is a `#264` co-organizer editor (shows public-data scope badge). */
  readonly isCoOrganizer?: boolean
  /** Collapsed by default for progressive disclosure. */
  readonly defaultOpen?: boolean
  readonly className?: string
}

/**
 * Collapsed-by-default native `<details>` kit on `/quan-ly/chien-dich/[id]`
 * giving organizers 4 crisp, plain-Vietnamese 1-click reply templates for the
 * most common donor trust questions on Facebook/Zalo (Give v106D — DOS/Give#1449).
 *
 * Design, accessibility & security invariants:
 * - Zero extra DB queries, zero network calls, $0 Vercel AI Gateway spend.
 * - Semantic design tokens only (zero raw Tailwind palette classes).
 * - Zero nested `.card .card`, zero `.btn-primary`, `min-h-11` `CopyButton`s,
 *   and `print:hidden` so paper reports stay clean.
 * - Native `<details>` + `<summary>` with zero headings and zero interactive
 *   controls inside `<summary>` (Modern Web Guidance accessibility compliance)
 *   and explicit rotating `ChevronDownIcon` directional cue.
 * - Preserves `#264` co-organizer isolation (uses only public slug/title/type/status).
 */
export function OrganizerFaqReplyKit({
  slug,
  campaignTitle,
  campaignType = "give",
  status,
  origin,
  isCoOrganizer = false,
  defaultOpen = false,
  className,
}: OrganizerFaqReplyKitProps) {
  const baseId = useId()
  const safeBaseId = baseId.replace(/[^a-zA-Z0-9_-]/g, "")

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )

  const resolvedOrigin = useMemo(
    () => sanitizeFaqReplyOrigin(resolveDisplayOrigin(origin, browserOrigin)),
    [origin, browserOrigin]
  )

  const kit = useMemo(
    () =>
      buildOrganizerFaqReplyKit({
        slug,
        campaignTitle,
        campaignType,
        status,
        origin: resolvedOrigin,
      }),
    [slug, campaignTitle, campaignType, status, resolvedOrigin]
  )

  if (!kit) return null

  return (
    <details
      open={defaultOpen || undefined}
      data-organizer-faq-reply-kit
      className={cn("group/faq-replies min-w-0 rounded-md border border-border bg-surface print:hidden", className)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-raised focus-visible:-outline-offset-4 motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <MessageIcon width={20} height={20} className="shrink-0 text-primary" />
          <span className="text-base font-semibold text-fg">Mẫu trả lời nhanh câu hỏi người ủng hộ</span>
          <Badge tone="brand" wrap>
            4 câu phổ biến · 1 chạm sao chép
          </Badge>
          {isCoOrganizer && (
            <Badge tone="info" wrap data-faq-co-organizer-badge>
              Đồng tổ chức
            </Badge>
          )}
        </span>
        <ChevronDownIcon
          width={20}
          height={20}
          className="shrink-0 text-muted transition-transform duration-150 group-open/faq-replies:rotate-180 motion-reduce:transition-none"
        />
      </summary>

      <div className="space-y-4 border-t border-border px-4 py-4" data-faq-reply-kit-body>
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 text-sm text-muted">
            Trả lời nhanh 4 câu hỏi phổ biến trên Facebook và Zalo kèm sẵn đường dẫn sao kê công khai.
          </p>
          <InfoTip
            id={`faq-reply-kit-tip-${safeBaseId}`}
            variant="help"
            label="Giải thích nguyên tắc an toàn thông tin của mẫu trả lời nhanh"
          >
            Mọi mẫu trả lời chỉ gắn đường dẫn công khai trên Give.vn và tự động lược bỏ số điện thoại, email, số CCCD,
            số tài khoản cá nhân để bạn dán ngay vào bình luận hoặc tin nhắn.
          </InfoTip>
        </div>

        <ol className="space-y-4">
          {kit.items.map((item, index) => {
            const fieldId = `faq-reply-${safeBaseId}-${item.id}`
            return (
              <li
                key={item.id}
                data-faq-reply-item={item.id}
                className="space-y-2 border-t border-border pt-4 first:border-t-0 first:pt-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label htmlFor={fieldId} className="min-w-0 text-sm font-semibold text-fg">
                    {index + 1}. {item.question}
                  </label>
                  <span data-faq-reply-copy-wrap={item.id} className="inline-flex max-sm:w-full">
                    <CopyButton
                      value={item.reply}
                      label="Sao chép"
                      name={`mẫu trả lời: ${item.question}`}
                      className="min-h-11 max-sm:w-full"
                    />
                  </span>
                </div>
                <textarea
                  id={fieldId}
                  readOnly
                  value={item.reply}
                  rows={4}
                  onFocus={(event) => event.currentTarget.select()}
                  data-faq-reply-text={item.id}
                  className="w-full resize-none rounded border border-border bg-raised p-3 font-sans text-sm leading-relaxed text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                />
              </li>
            )
          })}
        </ol>
      </div>
    </details>
  )
}
