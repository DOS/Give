"use client"

import { useEffect, useState } from "react"

import type { AmbassadorActionState } from "@/app/chien-dich/[slug]/ambassador-actions"
import { AmbassadorLinkModal } from "@/components/campaign/AmbassadorLinkModal"
import { EmbedWidgetDisclosure } from "@/components/EmbedWidgetDisclosure"
import { QrPosterButton } from "@/components/QrPosterButton"
import { ShareButtons } from "@/components/ShareButtons"
import { buttonClass } from "@/components/ui/Button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/Dialog"
import { ShareIcon, UsersIcon } from "@/components/ui/icons"
import type { MyCampaignAmbassador } from "@/lib/ambassadors"
import { cn } from "@/lib/utils"
import type { CampaignPosterData } from "@/lib/viral-sharing"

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
  showEmbed?: boolean
  ambassador?: CampaignShareAmbassadorConfig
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
  showEmbed = false,
  ambassador,
  className,
}: CampaignShareSheetProps) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onOpenRequest = () => setOpen(true)
    window.addEventListener(GIVE_OPEN_SHARE_SHEET_EVENT, onOpenRequest)
    return () => window.removeEventListener(GIVE_OPEN_SHARE_SHEET_EVENT, onOpenRequest)
  }, [])

  const hasTools = Boolean(posterData) || Boolean(ambassador?.eligible) || showEmbed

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

          <div className="mt-5 space-y-5">
            <ShareButtons path={path} title={title} origin={origin} campaignId={campaignId} />

            {hasTools && (
              <div className="space-y-3 border-t border-border pt-4">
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
                  />
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
