"use client"

import dynamic from "next/dynamic"
import { Component, useRef, useState, type ReactNode } from "react"

import { buttonClass, type ButtonSize } from "@/components/ui/Button"
import { HeartIcon } from "@/components/ui/icons"
import type { OrganizerThankDonorInput } from "@/lib/organizer-thank-donor"
import { cn } from "@/lib/utils"

import type { ThankDonorModalProps } from "./ThankDonorModal"

// Inlined so `ThankDonorButton.tsx` keeps ZERO runtime imports from `organizer-thank-donor.ts`
// and `next/dynamic({ ssr: false })` genuinely isolates Canvas 2D and PII-guard code.
const DEFAULT_TRIGGER_LABEL = "Cảm ơn người ủng hộ"

const LazyThankDonorModal = dynamic<ThankDonorModalProps>(
  () => import("./ThankDonorModal").then((mod) => mod.ThankDonorModal),
  { ssr: false }
)

export const preloadThankDonorModal = () => {
  if (typeof window !== "undefined") {
    void import("./ThankDonorModal").catch(() => {})
  }
}

export class ThankDonorErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-thank-donor-error=""
          className="mt-2 rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          Công cụ tạm thời chưa tải được. Hãy tải lại trang.
        </div>
      )
    }
    return this.props.children
  }
}

export interface ThankDonorButtonProps {
  readonly input: OrganizerThankDonorInput
  readonly size?: ButtonSize
  readonly label?: string
  readonly className?: string
}

/**
 * 1-tap organizer "Cảm ơn người ủng hộ" button with lazy-loaded 1080x1080 PNG
 * Canvas modal & Zalo/Facebook caption on `/quan-ly/chien-dich/[id]/nguoi-ung-ho`
 * (Give v123D, DOS/Give#1638).
 *
 * Keeps Canvas 2D rendering out of the initial route JS until the organizer
 * hovers, focuses, or clicks the button.
 */
export function ThankDonorButton({
  input,
  size = "sm",
  label = DEFAULT_TRIGGER_LABEL,
  className,
}: ThankDonorButtonProps) {
  const [open, setOpen] = useState(false)
  const [hasOpened, setHasOpened] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-thank-donor-trigger=""
        onMouseEnter={preloadThankDonorModal}
        onFocus={preloadThankDonorModal}
        onClick={() => {
          setHasOpened(true)
          setOpen(true)
        }}
        className={buttonClass({
          variant: "secondary",
          size,
          className: cn("min-h-11 print:hidden", className),
        })}
      >
        <HeartIcon width={16} height={16} aria-hidden className="shrink-0" />
        <span>{label}</span>
      </button>

      {hasOpened && (
        <ThankDonorErrorBoundary>
          <LazyThankDonorModal open={open} onClose={() => setOpen(false)} input={input} returnFocusRef={triggerRef} />
        </ThankDonorErrorBoundary>
      )}
    </>
  )
}
