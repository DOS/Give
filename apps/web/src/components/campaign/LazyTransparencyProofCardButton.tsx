"use client"

import dynamic from "next/dynamic"
import { Component, useState, type ReactNode } from "react"

import type { TransparencyProofCardModalProps } from "@/components/campaign/TransparencyProofCardModal"
import { buttonClass } from "@/components/ui/Button"
import { ShieldIcon } from "@/components/ui/icons"
import { Skeleton } from "@/components/ui/Skeleton"
import type { TransparencyProofCardInput } from "@/lib/transparency-proof-card"

const DynamicTransparencyProofCardModal = dynamic<TransparencyProofCardModalProps>(
  () => import("@/components/campaign/TransparencyProofCardModal").then((mod) => mod.TransparencyProofCardModal),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        data-transparency-proof-card-loading
        className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4"
      >
        <div className="w-full max-w-md space-y-3 rounded-md border border-border bg-raised p-6 shadow-float">
          <span className="sr-only">Đang tải hộp thoại tạo thẻ minh bạch…</span>
          <Skeleton className="h-6 w-52 max-w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    ),
  }
)

function preloadTransparencyProofCardModal(): void {
  if (typeof window !== "undefined") {
    void import("@/components/campaign/TransparencyProofCardModal").catch(() => {})
  }
}

export class TransparencyProofCardErrorBoundary extends Component<
  { children?: ReactNode; onReset?: () => void },
  { hasError: boolean }
> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-transparency-proof-card-error
          className="mt-2 rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          <p>Không tải được hộp thoại thẻ minh bạch — hãy thử tải lại trang.</p>
          {this.props.onReset && (
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false })
                this.props.onReset?.()
              }}
              className="mt-2 inline-flex min-h-11 items-center link font-semibold"
            >
              Thử lại
            </button>
          )}
        </div>
      )
    }
    return this.props.children
  }
}

export interface LazyTransparencyProofCardButtonProps {
  data: TransparencyProofCardInput
  label?: string
  variant?: "primary" | "secondary" | "ghost"
  size?: "sm" | "md" | "lg"
  full?: boolean
  className?: string
  campaignId?: string
}

/**
 * Lightweight trigger for the 1-click Live Transparency Proof Card modal
 * (Give v103D — DOS/Give#1414).
 *
 * Keeps initial route JS bundles lean by deferring the Canvas 2D / SVG / QR
 * modal chunk behind `next/dynamic({ ssr: false })` with a semantic loading
 * placeholder and local chunk-error boundary.
 */
export function LazyTransparencyProofCardButton({
  data,
  label = "Thẻ minh bạch",
  variant = "secondary",
  size = "md",
  full = false,
  className,
  campaignId,
}: LazyTransparencyProofCardButtonProps) {
  const [hasOpened, setHasOpened] = useState(false)
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        data-transparency-proof-card-trigger
        onMouseEnter={preloadTransparencyProofCardModal}
        onFocus={preloadTransparencyProofCardModal}
        onClick={() => {
          setHasOpened(true)
          setOpen(true)
        }}
        className={buttonClass({ variant, size, full, className })}
      >
        <ShieldIcon width={18} height={18} />
        {label}
      </button>

      {hasOpened && (
        <TransparencyProofCardErrorBoundary
          onReset={() => {
            setHasOpened(false)
            setOpen(false)
          }}
        >
          <DynamicTransparencyProofCardModal open={open} onOpenChange={setOpen} data={data} campaignId={campaignId} />
        </TransparencyProofCardErrorBoundary>
      )}
    </>
  )
}
