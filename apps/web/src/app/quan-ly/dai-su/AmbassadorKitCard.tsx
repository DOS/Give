"use client"

import dynamic from "next/dynamic"
import Link from "next/link"
import { Component, useActionState, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import {
  CheckIcon,
  CodeIcon,
  LedgerIcon,
  LinkIcon,
  MessageIcon,
  PrinterIcon,
  QrCodeIcon,
  ShareIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  AMBASSADOR_NON_LIVE_POSTER_NOTE,
  AMBASSADOR_NON_PUBLIC_NOTE,
  buildAmbassadorShareTemplates,
  formatAmbassadorCount,
  formatAmbassadorVnd,
  type AmbassadorKitItem,
} from "@/lib/ambassador-hub"
import { AMBASSADOR_NAME_MAX } from "@/lib/ambassadors"
import { isPublicStatus } from "@/lib/campaigns"

import type { AmbassadorProfileEditState } from "./actions"

const LazyAmbassadorShareCardModal = dynamic(
  () => import("@/components/me/AmbassadorShareCardModal").then((mod) => mod.AmbassadorShareCardModal),
  { ssr: false }
)

const preloadAmbassadorShareCardModal = () => {
  if (typeof window !== "undefined") {
    void import("@/components/me/AmbassadorShareCardModal").catch(() => {})
  }
}

class AmbassadorShareCardErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-ambassador-share-card-error=""
          className="mt-2 w-full rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          Công cụ tạm thời chưa tải được. Hãy tải lại trang.
        </div>
      )
    }
    return this.props.children
  }
}

type CopyTarget = "link" | "facebook" | "zalo" | "embed"

type UpdateProfileAction = (state: AmbassadorProfileEditState, form: FormData) => Promise<AmbassadorProfileEditState>

const noopUpdateAction: UpdateProfileAction = async (state) => state

/**
 * Interactive Growth Kit & inline profile settings card for one campaign
 * inside `/quan-ly/dai-su` (DOS/Give#443).
 *
 * Strictly enforces:
 * - Poster A4/A5 links render ONLY when `kit.posterA4Href` / `kit.posterA5Href`
 *   exist (`campaign_status === "live"` + valid slug).
 * - Statement verification link and XSS-escaped `<iframe>` embed snippet render
 *   ONLY when `kit.isPublicCampaign` is true (`isPublicStatus` + valid slug).
 * - Zero donor PII: displays only net matched aggregate counts and VND totals.
 */
export function AmbassadorKitCard({
  kit,
  updateProfileAction,
}: {
  kit: AmbassadorKitItem
  updateProfileAction?: UpdateProfileAction
}) {
  const { link } = kit
  const nameInputId = useId()
  const leaderboardInputId = useId()
  const [copiedTarget, setCopiedTarget] = useState<CopyTarget | null>(null)
  const [failedTarget, setFailedTarget] = useState<CopyTarget | null>(null)
  const [cardHasOpened, setCardHasOpened] = useState(false)
  const [cardOpen, setCardOpen] = useState(false)
  const cardTriggerRef = useRef<HTMLButtonElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  const [editState, formAction, pending] = useActionState<AmbassadorProfileEditState, FormData>(
    updateProfileAction ?? noopUpdateAction,
    {
      displayName: link.display_name,
      showOnLeaderboard: link.show_on_leaderboard,
    }
  )

  const [syncState, setSyncState] = useState<{
    propName: string
    propShow: boolean
    supersededResult: AmbassadorProfileEditState | null
  }>({
    propName: link.display_name,
    propShow: link.show_on_leaderboard,
    supersededResult: null,
  })

  if (syncState.propName !== link.display_name || syncState.propShow !== link.show_on_leaderboard) {
    const mismatch =
      (editState.displayName !== undefined && editState.displayName !== link.display_name) ||
      (editState.showOnLeaderboard !== undefined && editState.showOnLeaderboard !== link.show_on_leaderboard)
    setSyncState({
      propName: link.display_name,
      propShow: link.show_on_leaderboard,
      supersededResult: mismatch ? editState : null,
    })
  }

  const activeState = syncState.supersededResult === editState ? null : editState
  const currentDisplayName =
    updateProfileAction && activeState?.displayName !== undefined ? activeState.displayName : link.display_name
  const currentShowOnLeaderboard =
    updateProfileAction && activeState?.showOnLeaderboard !== undefined
      ? activeState.showOnLeaderboard
      : link.show_on_leaderboard

  // Keep share templates aligned with any inline display-name update.
  const cardOrigin = useMemo(() => {
    if (!kit.shareUrl) return undefined
    try {
      return new URL(kit.shareUrl).origin
    } catch {
      return undefined
    }
  }, [kit.shareUrl])

  const cardInput = useMemo(
    () => ({
      campaign_slug: link.campaign_slug,
      campaign_title: link.campaign_title,
      campaign_type: link.campaign_type,
      campaign_status: link.campaign_status,
      ref_code: kit.cleanRefCode ?? link.ref_code,
      display_name: currentDisplayName,
      matched_count: kit.matchedCount,
      matched_total_vnd: kit.matchedTotalVnd,
      origin: cardOrigin,
    }),
    [
      link.campaign_slug,
      link.campaign_title,
      link.campaign_type,
      link.campaign_status,
      kit.cleanRefCode,
      link.ref_code,
      currentDisplayName,
      kit.matchedCount,
      kit.matchedTotalVnd,
      cardOrigin,
    ]
  )

  const templates =
    kit.shareUrl && kit.statementUrl
      ? buildAmbassadorShareTemplates({
          campaignTitle: link.campaign_title,
          campaignType: link.campaign_type,
          campaignStatus: link.campaign_status,
          displayName: currentDisplayName,
          shareUrl: kit.shareUrl,
          statementUrl: kit.statementUrl,
        })
      : null

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [])

  const copyText = async (target: CopyTarget, value: string) => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    try {
      await navigator.clipboard.writeText(value)
      if (!mountedRef.current) return
      setFailedTarget(null)
      setCopiedTarget(target)
    } catch {
      if (!mountedRef.current) return
      setCopiedTarget(null)
      setFailedTarget(target)
    }
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setCopiedTarget(null)
      setFailedTarget(null)
    }, 3000)
  }

  const liveAnnouncement =
    copiedTarget === "link"
      ? `Đã sao chép liên kết đồng hành cho ${link.campaign_title}`
      : copiedTarget === "facebook"
        ? `Đã sao chép mẫu bài đăng Facebook cho ${link.campaign_title}`
        : copiedTarget === "zalo"
          ? `Đã sao chép mẫu tin nhắn Zalo cho ${link.campaign_title}`
          : copiedTarget === "embed"
            ? `Đã sao chép mã nhúng web cho ${link.campaign_title}`
            : failedTarget !== null
              ? "Không sao chép được tự động. Hãy chọn và chép thủ công nội dung bên dưới."
              : ""

  return (
    <article aria-label={link.campaign_title} data-ambassador-kit-card className="min-w-0 space-y-5 card p-4 sm:p-6">
      {/* Header: title, badges, ambassador meta */}
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <TypeBadge type={link.campaign_type} />
            <StatusBadge status={link.campaign_status} />
            <Badge tone={currentShowOnLeaderboard ? "brand" : "neutral"} wrap>
              {currentShowOnLeaderboard ? "Hiện trên bảng lan tỏa" : "Ẩn khỏi bảng lan tỏa"}
            </Badge>
          </div>
          <h3 className="text-h3 break-words text-fg">
            {kit.campaignPath ? (
              <Link href={kit.campaignPath} className="underline-offset-4 hover:text-primary hover:underline">
                {link.campaign_title}
              </Link>
            ) : (
              link.campaign_title
            )}
          </h3>
          <p className="text-sm text-muted">
            Tên hiển thị đại sứ: <strong className="font-semibold text-fg">{currentDisplayName}</strong>
            {" · "}
            Tạo ngày {kit.createdAtText}
          </p>
        </div>
      </div>

      {/* Net matched KPI strip (flat surface fill, no nested border) */}
      <dl className="grid grid-cols-2 gap-3 rounded-md bg-surface p-3 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="inline-flex items-center gap-1 text-sm text-muted">
            <span>Tổng đã lan tỏa</span>
            <InfoTip label="Cách tính tổng đã lan tỏa">
              Tổng số tiền ủng hộ đã đối soát qua liên kết của bạn, đã trừ các khoản hoàn tiền.
            </InfoTip>
          </dt>
          <dd className="mt-1 text-h3 text-primary tabular-nums">{formatAmbassadorVnd(kit.matchedTotalVnd)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Lượt đã đối soát</dt>
          <dd className="mt-1 text-h3 text-fg tabular-nums">{formatAmbassadorCount(kit.matchedCount)}</dd>
        </div>
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <dt className="text-sm text-muted">Mã giới thiệu</dt>
          <dd className="mt-1 font-mono text-base font-semibold break-all text-fg" translate="no">
            {kit.cleanRefCode ?? link.ref_code}
          </dd>
        </div>
      </dl>

      {/* Growth Kit: share link, templates, live posters, statement & embed */}
      <div className="space-y-4">
        {kit.shareUrl ? (
          <>
            <div className="space-y-2">
              <p className="text-sm font-medium text-fg">Liên kết chia sẻ cá nhân</p>
              <p className="rounded bg-surface px-3 py-2 text-sm break-all text-muted">{kit.shareUrl}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText("link", kit.shareUrl!)}
                  className={buttonClass({ variant: "primary", size: "sm" })}
                >
                  {copiedTarget === "link" ? <CheckIcon /> : <LinkIcon />}
                  <span>{copiedTarget === "link" ? "Đã chép liên kết" : "Sao chép liên kết"}</span>
                </button>
                {kit.isPublicCampaign && isPublicStatus(link.campaign_status) && kit.cleanRefCode && (
                  <>
                    <button
                      ref={cardTriggerRef}
                      type="button"
                      data-open-ambassador-card={kit.cleanRefCode}
                      onMouseEnter={preloadAmbassadorShareCardModal}
                      onFocus={preloadAmbassadorShareCardModal}
                      onClick={() => {
                        setCardHasOpened(true)
                        setCardOpen(true)
                      }}
                      className={buttonClass({ variant: "secondary", size: "sm" })}
                    >
                      <QrCodeIcon />
                      <span>QR &amp; Thẻ ảnh</span>
                    </button>
                    {cardHasOpened && (
                      <AmbassadorShareCardErrorBoundary>
                        <LazyAmbassadorShareCardModal
                          input={cardInput}
                          open={cardOpen}
                          onClose={() => setCardOpen(false)}
                          returnFocusRef={cardTriggerRef}
                        />
                      </AmbassadorShareCardErrorBoundary>
                    )}
                  </>
                )}
                {templates && (
                  <>
                    <button
                      type="button"
                      onClick={() => copyText("facebook", templates.facebook)}
                      className={buttonClass({ variant: "secondary", size: "sm" })}
                    >
                      {copiedTarget === "facebook" ? <CheckIcon /> : <ShareIcon />}
                      <span>{copiedTarget === "facebook" ? "Đã chép mẫu Facebook" : "Chép mẫu Facebook"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText("zalo", templates.zalo)}
                      className={buttonClass({ variant: "secondary", size: "sm" })}
                    >
                      {copiedTarget === "zalo" ? <CheckIcon /> : <MessageIcon />}
                      <span>{copiedTarget === "zalo" ? "Đã chép mẫu Zalo" : "Chép mẫu Zalo"}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Secondary tools: Posters (live only), Public statement, Embed snippet */}
            <div className="flex flex-wrap items-center gap-2">
              {kit.posterA4Href && (
                <Link href={kit.posterA4Href} className={buttonClass({ variant: "secondary", size: "sm" })}>
                  <PrinterIcon aria-hidden />
                  <span>Poster A4</span>
                </Link>
              )}
              {kit.posterA5Href && (
                <Link href={kit.posterA5Href} className={buttonClass({ variant: "secondary", size: "sm" })}>
                  <PrinterIcon aria-hidden />
                  <span>Standee A5</span>
                </Link>
              )}
              {kit.statementPath && (
                <Link href={kit.statementPath} className={buttonClass({ variant: "secondary", size: "sm" })}>
                  <LedgerIcon aria-hidden />
                  <span>Sao kê công khai</span>
                </Link>
              )}
              {kit.embedCode && (
                <button
                  type="button"
                  onClick={() => copyText("embed", kit.embedCode!)}
                  className={buttonClass({ variant: "secondary", size: "sm" })}
                >
                  {copiedTarget === "embed" ? <CheckIcon /> : <CodeIcon />}
                  <span>{copiedTarget === "embed" ? "Đã chép mã nhúng" : "Chép mã nhúng"}</span>
                </button>
              )}
            </div>

            {!kit.isLiveCampaign && <p className="text-sm text-muted">{AMBASSADOR_NON_LIVE_POSTER_NOTE}</p>}

            {/* Expandable Growth Kit preview (share templates + XSS-escaped iframe code) */}
            {(templates || kit.embedCode) && (
              <details className="rounded-md bg-surface px-3 py-1 text-sm">
                <summary className="min-h-11 cursor-pointer rounded py-3 font-medium text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                  Xem mẫu chia sẻ Facebook / Zalo &amp; mã nhúng web
                </summary>
                <div className="mt-2 space-y-4 pb-2">
                  {templates && (
                    <>
                      <div className="min-w-0 space-y-1">
                        <p className="font-medium text-fg">Mẫu bài đăng Facebook</p>
                        <pre className="overflow-x-auto rounded bg-bg p-3 font-sans text-sm whitespace-pre-wrap text-fg">
                          {templates.facebook}
                        </pre>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="font-medium text-fg">Mẫu tin nhắn Zalo / Nhóm cộng đồng</p>
                        <pre className="overflow-x-auto rounded bg-bg p-3 font-sans text-sm whitespace-pre-wrap text-fg">
                          {templates.zalo}
                        </pre>
                      </div>
                    </>
                  )}
                  {kit.embedCode && (
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium text-fg">Mã nhúng web (tự động gắn mã giới thiệu)</p>
                      <code className="block overflow-x-auto rounded bg-bg p-3 font-mono text-sm break-all text-fg">
                        {kit.embedCode}
                      </code>
                    </div>
                  )}
                </div>
              </details>
            )}
          </>
        ) : (
          <p className="rounded-md bg-surface p-3 text-sm text-muted">{AMBASSADOR_NON_PUBLIC_NOTE}</p>
        )}

        <p className="sr-only" aria-live="polite">
          {liveAnnouncement}
        </p>
        {failedTarget !== null && (
          <p className="text-sm text-muted">
            Không sao chép được tự động. Hãy mở mục “Xem mẫu chia sẻ” để sao chép thủ công.
          </p>
        )}
      </div>

      {/* Inline display name & leaderboard opt-in profile editor */}
      {updateProfileAction && (
        <details className="border-t border-border pt-2">
          <summary className="min-h-11 cursor-pointer rounded py-3 text-sm font-medium text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Chỉnh sửa tên hiển thị &amp; bảng xếp hạng lan tỏa
          </summary>
          <form action={formAction} className="mt-4 max-w-160 space-y-4">
            <input type="hidden" name="campaign_id" value={link.campaign_id} />
            <input type="hidden" name="campaign_slug" value={link.campaign_slug} />

            <div>
              <label htmlFor={nameInputId} className="label">
                Tên hiển thị đại sứ
              </label>
              <input
                id={nameInputId}
                name="display_name"
                type="text"
                required
                maxLength={AMBASSADOR_NAME_MAX}
                defaultValue={currentDisplayName}
                key={`name-${currentDisplayName}`}
                className="field"
              />
              <p className="mt-1.5 text-sm text-muted">
                Tên hiển thị trên banner người giới thiệu, poster in và chứng nhận tác động (tối đa{" "}
                {AMBASSADOR_NAME_MAX} ký tự).
              </p>
            </div>

            <div className="flex items-start gap-3">
              <input
                id={leaderboardInputId}
                name="show_on_leaderboard"
                type="checkbox"
                value="true"
                defaultChecked={currentShowOnLeaderboard}
                key={`show-${String(currentShowOnLeaderboard)}`}
                className="mt-1 size-4 shrink-0 rounded border-border text-primary"
              />
              <label htmlFor={leaderboardInputId} className="text-sm text-fg">
                Hiển thị tên và số liệu đã đối soát trên bảng “Người đồng hành lan tỏa” của chiến dịch
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={pending} className={buttonClass({ variant: "secondary", size: "sm" })}>
                {pending ? "Đang lưu…" : "Lưu cài đặt đại sứ"}
              </button>
              {activeState?.error && (
                <p role="alert" className="text-sm text-danger">
                  {activeState.error}
                </p>
              )}
              {activeState?.message && !activeState.error && (
                <p role="status" className="text-sm text-primary">
                  {activeState.message}
                </p>
              )}
            </div>
          </form>
        </details>
      )}
    </article>
  )
}
