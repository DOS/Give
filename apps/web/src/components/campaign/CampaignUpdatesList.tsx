import Link from "next/link"
import type { ReactNode } from "react"

import { CampaignUpdatePermalinkButton } from "@/components/campaign/CampaignUpdatePermalinkButton"
import {
  CampaignUpdatesModal,
  UPDATE_MODAL_EXPAND_THRESHOLD,
  type CampaignUpdateModalItem,
} from "@/components/campaign/CampaignUpdatesModal"
import { Markdown } from "@/components/Markdown"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { LockIcon } from "@/components/ui/icons"
import { campaignUpdateAnchor, campaignUpdatePath, type CampaignType, type ViewerCampaignUpdate } from "@/lib/campaigns"
import { formatDate } from "@/lib/format"

export interface CampaignUpdatesListProps {
  updates: readonly ViewerCampaignUpdate[]
  slug: string
  campaignType: CampaignType
  origin?: string
  signedIn: boolean
  loginHref: string
  /** In-page anchor (`#ung-ho`) or pledge route when the campaign is open; null otherwise. */
  supportHref: string | null
  preview?: boolean
}

function renderLockedUpdateTeaser({
  isBack,
  signedIn,
  loginHref,
  supportHref,
}: {
  isBack: boolean
  signedIn: boolean
  loginHref: string
  supportHref: string | null
}): ReactNode {
  return (
    <div className="mt-4 rounded-md bg-surface p-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0 text-primary">
          <LockIcon width={20} height={20} />
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <p className="font-semibold text-fg">Nội dung dành riêng cho người ủng hộ</p>
          <p className="text-sm text-fg">
            {!signedIn
              ? isBack
                ? "Đăng nhập bằng tài khoản đã đồng hành cùng dự án này để đọc trọn vẹn cập nhật."
                : "Đăng nhập bằng tài khoản đã ủng hộ chiến dịch này để đọc trọn vẹn cập nhật."
              : supportHref
                ? isBack
                  ? "Cập nhật này chỉ hiển thị cho người có cam kết hợp lệ với dự án. Bạn có thể đồng hành cùng dự án để mở khóa."
                  : "Cập nhật này chỉ hiển thị cho người đã có khoản ủng hộ được xác nhận cho chiến dịch. Hãy ủng hộ chiến dịch để mở khóa."
                : isBack
                  ? "Cập nhật này chỉ hiển thị cho người đã đồng hành cùng dự án, người tổ chức và nhóm vận hành."
                  : "Cập nhật này chỉ hiển thị cho người đã ủng hộ chiến dịch, người tổ chức và nhóm vận hành."}
          </p>
          {(!signedIn || supportHref) && (
            <div className="flex flex-wrap gap-3">
              {!signedIn && (
                <a href={loginHref} className={buttonClass({ variant: "secondary", className: "min-h-11" })}>
                  Đăng nhập để xem
                </a>
              )}
              {supportHref &&
                (supportHref.startsWith("#") ? (
                  <a href={supportHref} className={buttonClass({ variant: "secondary", className: "min-h-11" })}>
                    {signedIn ? "Ủng hộ để mở khóa" : "Ủng hộ chiến dịch"}
                  </a>
                ) : (
                  <Link href={supportHref} className={buttonClass({ variant: "secondary", className: "min-h-11" })}>
                    {signedIn
                      ? isBack
                        ? "Đồng hành để mở khóa"
                        : "Ủng hộ để mở khóa"
                      : isBack
                        ? "Đồng hành dự án"
                        : "Ủng hộ chiến dịch"}
                  </Link>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Renders published campaign updates on `/chien-dich/[slug]` (DOS/Give#377, #986):
 * - Every update gets a shareable `#cap-nhat-<id>` permalink anchor and copy button.
 * - Latest update displays a `Mới nhất` badge; non-preview views include a
 *   GoFundMe-style "Xem tất cả cập nhật" quick-view Radix `Dialog` and a direct
 *   link to `/chien-dich/[slug]/cap-nhat`.
 * - Unlocked updates render full Markdown (with a "Dành cho người ủng hộ" badge when backers-only).
 * - Locked backers-only updates (redacted to `body: null` in PostgreSQL) render a dignified
 *   teaser callout with sign-in / support CTAs and never leak private body text.
 */
export function CampaignUpdatesList({
  updates,
  slug,
  campaignType,
  origin,
  signedIn,
  loginHref,
  supportHref,
  preview = false,
}: CampaignUpdatesListProps) {
  const isBack = campaignType === "back"

  if (updates.length === 0) {
    return <p className="mt-6 text-muted">Chưa có cập nhật nào.</p>
  }

  const modalItems: CampaignUpdateModalItem[] = preview
    ? []
    : updates.map((update) => {
        const bodyText = update.locked ? null : update.body
        return {
          id: update.id,
          anchor: campaignUpdateAnchor(update.id),
          title: update.title,
          publishedAtLabel: formatDate(update.published_at),
          visibility: update.visibility,
          locked: update.locked,
          isLongBody: bodyText !== null && bodyText.trim().length > UPDATE_MODAL_EXPAND_THRESHOLD,
          renderedBody: update.locked ? (
            renderLockedUpdateTeaser({ isBack, signedIn, loginHref, supportHref })
          ) : bodyText !== null ? (
            <Markdown>{bodyText}</Markdown>
          ) : null,
        }
      })

  return (
    <>
      {!preview && <CampaignUpdatesModal slug={slug} items={modalItems} />}

      <ol className="mt-6 space-y-4">
        {updates.map((update, index) => {
          const anchor = campaignUpdateAnchor(update.id)
          const permalinkPath = campaignUpdatePath(slug, update.id)
          const isBackersOnly = update.visibility === "backers"
          const isLatest = index === 0

          return (
            <li
              key={update.id}
              id={anchor}
              className="scroll-mt-24 card p-4 transition-colors target:border-primary target:ring-2 target:ring-primary/20 sm:p-6"
            >
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-3">
                <div className="min-w-0 flex-1 basis-56">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <a
                      href={`#${anchor}`}
                      className="inline-flex min-h-11 items-center text-sm text-muted tabular-nums hover:text-fg hover:underline"
                      aria-label={`Liên kết cố định tới cập nhật ${update.title}`}
                    >
                      {formatDate(update.published_at)}
                    </a>
                    {isLatest && <Badge tone="brand">Mới nhất</Badge>}
                    {isBackersOnly && (
                      <Badge tone="brand" wrap icon={<LockIcon width={16} height={16} />}>
                        {update.locked ? "Chỉ dành cho người ủng hộ" : "Dành cho người ủng hộ"}
                      </Badge>
                    )}
                  </div>
                  <h3 className="mt-1 text-h3 break-words">{update.title}</h3>
                </div>

                {!preview && (
                  <CampaignUpdatePermalinkButton path={permalinkPath} origin={origin} title={update.title} />
                )}
              </div>

              {update.locked ? (
                renderLockedUpdateTeaser({ isBack, signedIn, loginHref, supportHref })
              ) : update.body !== null ? (
                <div className="mt-3">
                  <Markdown>{update.body}</Markdown>
                </div>
              ) : null}
            </li>
          )
        })}
      </ol>
    </>
  )
}
