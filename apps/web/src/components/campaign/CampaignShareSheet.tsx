"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

import type { AmbassadorActionState } from "@/app/chien-dich/[slug]/ambassador-actions"
import { AmbassadorLinkModal } from "@/components/campaign/AmbassadorLinkModal"
import { LazyTransparencyProofCardButton } from "@/components/campaign/LazyTransparencyProofCardButton"
import { CopyButton } from "@/components/CopyButton"
import { EmbedWidgetDisclosure } from "@/components/EmbedWidgetDisclosure"
import { QrPosterButton } from "@/components/QrPosterButton"
import { ShareButtons } from "@/components/ShareButtons"
import { buttonClass } from "@/components/ui/Button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/Dialog"
import { ShareIcon, SparkIcon, UsersIcon } from "@/components/ui/icons"
import type { MyCampaignAmbassador } from "@/lib/ambassadors"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { trackShareClick } from "@/lib/analytics-client"
import type { CampaignShareCaptionInput } from "@/lib/campaign-share-caption"
import type { TransparencyProofCardInput } from "@/lib/transparency-proof-card"
import { cn } from "@/lib/utils"
import {
  buildGroupBuySharePack,
  GROUP_BUY_CHANNEL_LABELS,
  GROUP_BUY_CHANNELS,
  type CampaignPosterData,
  type GroupBuyShareChannel,
  type GroupBuyShareInput,
} from "@/lib/viral-sharing"

export const GIVE_OPEN_SHARE_SHEET_EVENT = "give:open-share-sheet"

export interface CampaignShareAmbassadorConfig {
  eligible: boolean
  signedIn: boolean
  loginHref: string
  defaultName?: string
  initialAmbassador?: MyCampaignAmbassador | null
  action?: (state: AmbassadorActionState, form: FormData) => Promise<AmbassadorActionState>
}

export interface CampaignShareSheetProps {
  slug: string
  title: string
  path: string
  origin?: string
  campaignId?: string
  ambassadorRef?: string | null
  posterData?: CampaignPosterData | null
  /** Optional explicit Transparency Proof Card input; derived automatically from `posterData` when omitted. */
  proofCard?: TransparencyProofCardInput | null
  /** Optional explicit 1-click Zalo/Facebook invite caption metadata; derived automatically when omitted (Give v108C, DOS/Give#1470). */
  campaignCaption?: CampaignShareCaptionInput | null
  /** Optional group-buy invite booster config for live `back` campaigns (Give v139E, DOS/Give#1812). */
  groupBuy?: GroupBuyShareInput | null
  showEmbed?: boolean
  showBadge?: boolean
  ambassador?: CampaignShareAmbassadorConfig
  /** Prefilled zero-PII `/de-xuat-csr` href for live public `give` campaigns without an active sponsor match. */
  csrProposalHref?: string | null
  className?: string
}

/**
 * Lightweight compact trigger (e.g. in `MobileActionBar`) that opens the
 * page's single `CampaignShareSheet` via custom event.
 */
export function CampaignShareSheetTrigger({ className }: { className?: string }) {
  return (
    <button
      type="button"
      data-campaign-share-compact-trigger
      aria-label="Chia sẻ"
      onClick={() => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(GIVE_OPEN_SHARE_SHEET_EVENT))
        }
      }}
      className={cn(buttonClass({ variant: "secondary", size: "icon" }), "shrink-0", className)}
    >
      <ShareIcon />
    </button>
  )
}

/**
 * Unified Share Sheet / Mobile Bottom Sheet for `/chien-dich/[slug]` (DOS/Give#1032).
 *
 * Replaces the stacked share controls, QR poster button, ambassador link modal
 * button, and embed widget disclosure in the Funding Box with a single calm
 * `"Chia sẻ"` button opening a responsive Radix `Dialog` (centered on desktop,
 * safe-area `dvh` Bottom Sheet on phones).
 */
export function CampaignShareSheet({
  slug,
  title,
  path,
  origin,
  campaignId,
  ambassadorRef,
  posterData,
  proofCard,
  campaignCaption,
  groupBuy,
  showEmbed = false,
  showBadge = false,
  ambassador,
  csrProposalHref,
  className,
}: CampaignShareSheetProps) {
  const [open, setOpen] = useState(false)
  const [groupBuyChannel, setGroupBuyChannel] = useState<GroupBuyShareChannel>("zalo")

  useEffect(() => {
    const onOpenRequest = () => setOpen(true)
    window.addEventListener(GIVE_OPEN_SHARE_SHEET_EVENT, onOpenRequest)
    return () => window.removeEventListener(GIVE_OPEN_SHARE_SHEET_EVENT, onOpenRequest)
  }, [])

  const resolvedProofCard: TransparencyProofCardInput | null =
    proofCard ??
    (posterData
      ? {
          slug: posterData.slug,
          title: posterData.title,
          organizerName: posterData.organizerName,
          organizerVerified: posterData.organizerVerified,
          campaignType: posterData.type,
          raisedVnd: posterData.raisedVnd ?? null,
          goalVnd: posterData.goalVnd ?? null,
          supportersCount: posterData.supportersCount ?? null,
          verifiedStatementBadge: posterData.verifiedStatementBadge,
          showProgressBar: posterData.showProgressBar,
          isSample: false,
          origin: posterData.origin ?? origin,
        }
      : null)

  const resolvedCampaignCaption: CampaignShareCaptionInput | null =
    campaignCaption !== undefined
      ? campaignCaption
      : posterData
        ? {
            title: posterData.title,
            slug: posterData.slug,
            campaignType: posterData.type,
            isDemo: false,
            goalVnd: posterData.goalVnd ?? null,
            raisedVnd: posterData.raisedVnd ?? null,
            showProgress: posterData.showProgressBar,
            origin: posterData.origin ?? origin,
          }
        : null

  const resolvedGroupBuyPack = groupBuy
    ? buildGroupBuySharePack({
        ...groupBuy,
        origin: groupBuy.origin ?? origin,
        ambassadorRef: groupBuy.ambassadorRef !== undefined ? groupBuy.ambassadorRef : ambassadorRef,
      })
    : null
  const activeGroupBuyText = resolvedGroupBuyPack ? resolvedGroupBuyPack[groupBuyChannel] : ""

  const hasTools = Boolean(posterData) || Boolean(resolvedProofCard) || Boolean(ambassador?.eligible) || showEmbed
  const safeCsrProposalHref =
    typeof csrProposalHref === "string" &&
    (csrProposalHref === "/de-xuat-csr" || csrProposalHref.startsWith("/de-xuat-csr?"))
      ? csrProposalHref
      : null

  return (
    <>
      <button
        type="button"
        data-campaign-share-trigger
        onClick={() => setOpen(true)}
        className={buttonClass({ variant: "secondary", full: true, className })}
      >
        <ShareIcon />
        Chia sẻ
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-campaign-share-sheet className="max-w-lg">
          <DialogHeader className="pr-10">
            <DialogTitle>Chia sẻ chiến dịch</DialogTitle>
            <DialogDescription className="line-clamp-2">{title}</DialogDescription>
          </DialogHeader>

          <div className="mt-6 space-y-6">
            <ShareButtons
              path={path}
              title={title}
              origin={origin}
              campaignId={campaignId}
              campaignCaption={resolvedCampaignCaption}
            />

            {resolvedGroupBuyPack && (
              <section
                data-campaign-share-group-buy
                aria-labelledby="group-buy-share-heading"
                className="space-y-3 rounded-md bg-surface p-4"
              >
                <div className="space-y-1">
                  <h3 id="group-buy-share-heading" className="text-sm font-semibold text-fg">
                    Rủ bạn góp chung (Gom đơn nhóm)
                  </h3>
                  <p className="text-xs text-muted">
                    {resolvedGroupBuyPack.earlyBirdAvailable
                      ? "Chọn kênh để chép lời mời gom đơn giữ suất Early Bird và chia phí ship."
                      : "Chọn kênh để chép lời mời góp chung và chia phí ship khi dự án đạt mục tiêu."}
                  </p>
                </div>

                <div role="group" aria-label="Chọn kênh gửi lời mời gom đơn" className="grid grid-cols-3 gap-2">
                  {GROUP_BUY_CHANNELS.map((channel) => {
                    const selected = groupBuyChannel === channel
                    return (
                      <button
                        key={channel}
                        type="button"
                        aria-pressed={selected}
                        data-group-buy-channel={channel}
                        onClick={() => setGroupBuyChannel(channel)}
                        className={cn(
                          "inline-flex min-h-11 items-center justify-center rounded-md border px-2 text-sm font-medium transition-colors",
                          selected
                            ? "border-primary bg-bg text-fg"
                            : "border-border bg-transparent text-muted hover:text-fg"
                        )}
                      >
                        {GROUP_BUY_CHANNEL_LABELS[channel]}
                      </button>
                    )
                  })}
                </div>

                <p
                  data-group-buy-preview
                  className="rounded-md border border-border bg-bg p-3 text-xs leading-relaxed break-words whitespace-pre-line text-fg"
                >
                  {activeGroupBuyText}
                </p>

                <CopyButton
                  key={groupBuyChannel}
                  value={activeGroupBuyText}
                  label={`Sao chép lời mời ${GROUP_BUY_CHANNEL_LABELS[groupBuyChannel]}`}
                  toastLabel={`lời mời gom đơn (${GROUP_BUY_CHANNEL_LABELS[groupBuyChannel]})`}
                  data-share-action="group-buy-copy"
                  className="min-h-11 w-full print:hidden"
                  onCopy={() => {
                    if (campaignId) trackShareClick(campaignId)
                    recordGaPublicEvent("share_click", { channel: "copy", surface: "campaign" })
                  }}
                />
              </section>
            )}

            {hasTools && (
              <div className="space-y-3 border-t border-border pt-4">
                {resolvedProofCard && (
                  <LazyTransparencyProofCardButton
                    data={resolvedProofCard}
                    label="Thẻ minh bạch (PNG / SVG)"
                    campaignId={campaignId}
                    full
                  />
                )}

                {posterData && <QrPosterButton data={posterData} />}

                {ambassador?.eligible &&
                  (ambassador.signedIn && ambassador.action ? (
                    <AmbassadorLinkModal
                      campaignId={campaignId}
                      slug={slug}
                      origin={origin}
                      signedIn={true}
                      loginHref={ambassador.loginHref}
                      defaultName={ambassador.defaultName ?? ""}
                      initialAmbassador={ambassador.initialAmbassador ?? null}
                      action={ambassador.action}
                    />
                  ) : (
                    <a href={ambassador.loginHref} className={buttonClass({ variant: "secondary", full: true })}>
                      <UsersIcon />
                      Tạo link kêu gọi giúp chiến dịch
                    </a>
                  ))}

                {showEmbed && (
                  <EmbedWidgetDisclosure
                    slug={slug}
                    title={title}
                    origin={origin}
                    campaignId={campaignId}
                    ambassadorRef={ambassadorRef}
                    showBadge={showBadge}
                  />
                )}
              </div>
            )}

            {safeCsrProposalHref && (
              <div className="border-t border-border pt-3">
                <Link
                  href={safeCsrProposalHref}
                  data-campaign-share-csr-link
                  onClick={() => setOpen(false)}
                  className="inline-flex min-h-11 items-center gap-2 text-sm link"
                >
                  <SparkIcon width={16} height={16} className="shrink-0" />
                  <span>Mời doanh nghiệp tài trợ 1:1</span>
                </Link>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
