"use client"

import dynamic from "next/dynamic"
import { useCallback, useRef, useState } from "react"

import type { AmbassadorActionState } from "@/app/chien-dich/[slug]/ambassador-actions"
import { buttonClass } from "@/components/ui/Button"
import { UsersIcon } from "@/components/ui/icons"
import type { MyCampaignAmbassador } from "@/lib/ambassadors"

const LazyAmbassadorLinkDialog = dynamic(
  () => import("@/components/campaign/AmbassadorLinkDialog").then((mod) => mod.AmbassadorLinkDialog),
  { ssr: false }
)

const preloadAmbassadorLinkDialog = () => {
  if (typeof window !== "undefined") {
    void import("@/components/campaign/AmbassadorLinkDialog")
  }
}

/**
 * "Tạo link kêu gọi giúp chiến dịch" trigger & lazy modal on `/chien-dich/[slug]`
 * (DOS/Give#319, code-split in DOS/Give#786).
 *
 * - Guests see a clean sign-in link (`/auth/login?return_path=...`).
 * - Signed-in users render only the lightweight trigger button synchronously and
 *   load `AmbassadorLinkDialog` (`ModalDialog` + form) on intent/click.
 * - Strictly rendered only on live (not yet ended) or public pre-launch campaigns.
 */
export function AmbassadorLinkModal({
  campaignId,
  slug,
  origin,
  signedIn,
  loginHref,
  defaultName,
  initialAmbassador,
  action,
}: {
  /** Public live/ended campaign id for aggregate share-click analytics (omitted on pre-launch). */
  campaignId?: string
  slug: string
  origin?: string
  signedIn: boolean
  loginHref: string
  defaultName: string
  initialAmbassador: MyCampaignAmbassador | null
  action: (state: AmbassadorActionState, form: FormData) => Promise<AmbassadorActionState>
}) {
  const [hasOpened, setHasOpened] = useState(false)
  const [open, setOpen] = useState(false)
  const [hasCreatedAmbassador, setHasCreatedAmbassador] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const wrappedAction = useCallback(
    async (prevState: AmbassadorActionState, formData: FormData): Promise<AmbassadorActionState> => {
      const next = await action(prevState, formData)
      if (next.ambassador) {
        setHasCreatedAmbassador(true)
      }
      return next
    },
    [action]
  )

  if (!signedIn) {
    return (
      <a href={loginHref} className={buttonClass({ variant: "secondary", full: true })}>
        <UsersIcon />
        Tạo link kêu gọi giúp chiến dịch
      </a>
    )
  }

  const hasAmbassador = Boolean(initialAmbassador) || hasCreatedAmbassador

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={preloadAmbassadorLinkDialog}
        onFocus={preloadAmbassadorLinkDialog}
        onClick={() => {
          setHasOpened(true)
          setOpen(true)
        }}
        className={buttonClass({ variant: "secondary", full: true })}
      >
        <UsersIcon />
        {hasAmbassador ? "Link kêu gọi của bạn" : "Tạo link kêu gọi giúp chiến dịch"}
      </button>

      {hasOpened && (
        <LazyAmbassadorLinkDialog
          campaignId={campaignId}
          slug={slug}
          origin={origin}
          defaultName={defaultName}
          initialAmbassador={initialAmbassador}
          action={wrappedAction}
          open={open}
          onClose={() => setOpen(false)}
          returnFocusRef={triggerRef}
        />
      )}
    </>
  )
}
