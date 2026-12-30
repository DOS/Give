"use client"

import { useId, useMemo, useState, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { ChevronDownIcon, ShareIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { resolveDisplayOrigin } from "@/lib/auth/origin"
import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import {
  buildOrganizerSocialDigest,
  isOrganizerSocialDigestEligible,
  ORGANIZER_SOCIAL_DIGEST_STYLES,
  sanitizeDigestOrigin,
  type OrganizerSocialDigestStyle,
} from "@/lib/organizer-social-digest"
import { cn } from "@/lib/utils"

const noSubscribe = () => () => {}

export interface OrganizerSocialDigestCardProps {
  readonly title: string
  readonly slug: string
  readonly type: CampaignType
  readonly status: CampaignStatus
  /** Verified raised VND (bank-reconciled for `give`, pledged for `back`), or null when unavailable. */
  readonly raisedVnd?: number | null
  /** Campaign goal VND, or null when unavailable. */
  readonly goalVnd?: number | null
  /** Supporters (`give`) or backers (`back`) count, or null when unavailable/hidden. */
  readonly supportersCount?: number | null
  /** Disbursed total in VND (shown strictly when > 0). */
  readonly disbursedVnd?: number | null
  /** Unexplained outflow total in VND (disclosed honestly when > 0). */
  readonly unexplainedOutVnd?: number | null
  /** Unexplained outflow count (disclosed when > 0). */
  readonly unexplainedOutCount?: number | null
  /** Optional server-provided origin (sanitized strictly to `https://give.vn` or `https://*.give.vn`). */
  readonly origin?: string | null
  /** Whether the viewer is a `#264` co-organizer editor (shows public-data scope badge). */
  readonly isCoOrganizer?: boolean
  /** Optional default expanded state (collapsed by default for progressive disclosure). */
  readonly defaultOpen?: boolean
}

/**
 * Compact progressive-disclosure `<details>` card on `/quan-ly/chien-dich/[id]`
 * for 1-click copying of Decree-13-safe Zalo / Facebook progress digests
 * (Give v104E — DOS/Give#1428).
 *
 * Design & safety invariants:
 * - Zero nested `.card .card`: uses a single semantic `bg-surface` border box.
 * - Semantic tokens only (zero raw Tailwind palette classes).
 * - Preserves `#264` co-organizer isolation (renders gracefully without totals).
 * - Native `<details>` + `<summary>` with `ChevronDownIcon` directional cue and
 *   no interactive elements nested inside `<summary>`.
 * - Reuses `CopyButton` (`min-h-11`, `variant="secondary"`) so form submit
 *   buttons remain the sole `.btn-primary` in their regions.
 */
export function OrganizerSocialDigestCard({
  title,
  slug,
  type,
  status,
  raisedVnd = null,
  goalVnd = null,
  supportersCount = null,
  disbursedVnd = null,
  unexplainedOutVnd = null,
  unexplainedOutCount = null,
  origin,
  isCoOrganizer = false,
  defaultOpen = false,
}: OrganizerSocialDigestCardProps) {
  const [style, setStyle] = useState<OrganizerSocialDigestStyle>("zalo")
  const previewId = useId()

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => ""
  )

  const resolvedOrigin = useMemo(() => {
    const displayOrigin = resolveDisplayOrigin(origin, browserOrigin)
    return sanitizeDigestOrigin(displayOrigin)
  }, [browserOrigin, origin])

  const eligible = isOrganizerSocialDigestEligible(status, slug)

  const digest = useMemo(() => {
    if (!eligible) return ""
    return buildOrganizerSocialDigest(
      {
        title,
        slug,
        type,
        status,
        raisedVnd,
        goalVnd,
        supportersCount,
        disbursedVnd,
        unexplainedOutVnd,
        unexplainedOutCount,
        origin: resolvedOrigin,
      },
      style
    )
  }, [
    eligible,
    title,
    slug,
    type,
    status,
    raisedVnd,
    goalVnd,
    supportersCount,
    disbursedVnd,
    unexplainedOutVnd,
    unexplainedOutCount,
    resolvedOrigin,
    style,
  ])

  if (!eligible) return null

  const activeStyleOption =
    ORGANIZER_SOCIAL_DIGEST_STYLES.find((option) => option.id === style) ?? ORGANIZER_SOCIAL_DIGEST_STYLES[0]!

  return (
    <details
      open={defaultOpen || undefined}
      data-organizer-social-digest
      data-digest-style={style}
      className="group min-w-0 rounded-md border border-border bg-surface"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-raised focus-visible:-outline-offset-4 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <ShareIcon width={20} height={20} className="shrink-0 text-primary" />
          <span className="text-base font-semibold text-fg">Chép bản tin tiến độ cho Zalo / Facebook</span>
          <Badge tone="brand" wrap>
            0% phí · Không lộ thông tin cá nhân
          </Badge>
          {isCoOrganizer && (
            <Badge tone="info" wrap data-digest-co-organizer-badge>
              Đồng tổ chức
            </Badge>
          )}
        </span>
        <ChevronDownIcon
          width={20}
          height={20}
          className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>

      <div className="space-y-4 border-t border-border px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Chọn kiểu bản tin Zalo hoặc Facebook"
          >
            {ORGANIZER_SOCIAL_DIGEST_STYLES.map((option) => {
              const selected = style === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  data-digest-style-btn={option.id}
                  aria-pressed={selected}
                  onClick={() => setStyle(option.id)}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center justify-center rounded border px-3.5 py-2 text-sm font-semibold transition-colors duration-150",
                    selected
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-border bg-bg text-fg hover:bg-raised"
                  )}
                >
                  {option.label}
                </button>
              )
            })}
            <InfoTip
              id={`social-digest-tip-${previewId.replace(/[^a-zA-Z0-9_-]/g, "")}`}
              variant="help"
              label="Giải thích nguyên tắc ẩn thông tin cá nhân của bản tin tiến độ"
            >
              Bản tin chỉ lấy số liệu công khai và đường dẫn sao kê trên Give.vn — tự động bỏ qua số điện thoại, email,
              CCCD và số tài khoản cá nhân để bạn dán ngay vào nhóm Zalo hoặc bài đăng Facebook.
            </InfoTip>
          </div>

          <span data-digest-copy-wrap className="inline-flex max-sm:w-full">
            <CopyButton
              value={digest}
              label="Chép bản tin"
              name={style === "zalo" ? "bản tin ngắn gọn cho Zalo" : "bản tin đầy đủ cho Facebook"}
              className="min-h-11 max-sm:w-full"
            />
          </span>
        </div>

        <p className="text-sm text-muted" data-digest-style-description>
          {activeStyleOption.description}
        </p>

        <div>
          <label htmlFor={previewId} className="sr-only">
            Xem trước bản tin cập nhật ({activeStyleOption.label})
          </label>
          <textarea
            id={previewId}
            readOnly
            value={digest}
            rows={style === "zalo" ? 6 : 12}
            data-digest-preview
            className="w-full resize-none rounded border border-border bg-raised p-3 font-sans text-sm leading-relaxed text-fg tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
        </div>
      </div>
    </details>
  )
}
