"use client"

import dynamic from "next/dynamic"
import { useRef, useState } from "react"

import { buttonClass } from "@/components/ui/Button"
import { QrCodeIcon } from "@/components/ui/icons"
import type { CampaignPosterData } from "@/lib/viral-sharing"

const LazyQrPosterModal = dynamic(() => import("@/components/QrPosterModal").then((mod) => mod.QrPosterModal), {
  ssr: false,
})

const preloadQrPosterModal = () => {
  if (typeof window !== "undefined") {
    void import("@/components/QrPosterModal")
  }
}

/**
 * "Tải poster QR" trigger on public `/chien-dich/[slug]` pages (DOS/Give#313).
 *
 * Renders only the lightweight secondary button synchronously (zero CLS) and
 * dynamically loads `QrPosterModal` (`ModalDialog` + 2D Canvas renderer + QR helpers)
 * on user intent (`onMouseEnter` / `onFocus` / click, DOS/Give#786).
 */
export function QrPosterButton({ data }: { data: CampaignPosterData }) {
  const [hasOpened, setHasOpened] = useState(false)
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={preloadQrPosterModal}
        onFocus={preloadQrPosterModal}
        onClick={() => {
          setHasOpened(true)
          setOpen(true)
        }}
        className={buttonClass({ variant: "secondary", full: true })}
      >
        <QrCodeIcon />
        Tải poster QR
      </button>

      {hasOpened && (
        <LazyQrPosterModal data={data} open={open} onClose={() => setOpen(false)} returnFocusRef={triggerRef} />
      )}
    </>
  )
}
