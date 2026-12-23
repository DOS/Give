"use client"

import dynamic from "next/dynamic"
import { Component, useRef, useState, type ReactNode } from "react"

import { buttonClass, type ButtonSize } from "@/components/ui/Button"
import { HeartIcon } from "@/components/ui/icons"
import type { ThankYouCardInput } from "@/lib/viral-sharing"

import type { ThankYouCardModalProps } from "./ThankYouCardModal"

const LazyThankYouCardModal = dynamic<ThankYouCardModalProps>(
  () => import("./ThankYouCardModal").then((mod) => mod.ThankYouCardModal),
  { ssr: false }
)

export const preloadThankYouCardModal = () => {
  if (typeof window !== "undefined") {
    void import("./ThankYouCardModal").catch(() => {})
  }
}

export class ThankYouCardErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-thank-you-card-error
          className="mt-2 rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          Công cụ tạm thời chưa tải được — hãy tải lại trang.
        </div>
      )
    }
    return this.props.children
  }
}

/**
 * Shareable "Tôi đã chung tay" thank-you card button and lazy-loaded modal
 * (DOS/Give#313, code-split in DOS/Give#1177).
 *
 * Available only for matched/received contributions on `/donations/[code]`,
 * `/quan-ly/dong-gop`, and `/quan-ly/ung-ho/[code]`. Keeps Canvas 2D rendering,
 * QR generation (`uqr`), and viral-sharing helpers out of the initial route JS
 * until the donor hovers, focuses, or opens the card modal.
 */
export function ThankYouCardButton({
  card,
  size = "md",
  label = "Tải thẻ “Tôi đã chung tay”",
  className,
}: {
  card: ThankYouCardInput
  size?: ButtonSize
  label?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [hasOpened, setHasOpened] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={preloadThankYouCardModal}
        onFocus={preloadThankYouCardModal}
        onClick={() => {
          setHasOpened(true)
          setOpen(true)
        }}
        className={buttonClass({ variant: "secondary", size, className })}
      >
        <HeartIcon width={20} height={20} />
        {label}
      </button>

      {hasOpened && (
        <ThankYouCardErrorBoundary>
          <LazyThankYouCardModal open={open} onClose={() => setOpen(false)} card={card} returnFocusRef={triggerRef} />
        </ThankYouCardErrorBoundary>
      )}
    </>
  )
}
