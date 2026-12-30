"use client"

import dynamic from "next/dynamic"
import { Component, createElement, useEffect, useState, type ComponentType, type ReactNode } from "react"

import type { TransparencyProofCardModalProps } from "@/components/campaign/TransparencyProofCardModal"
import { buttonClass } from "@/components/ui/Button"
import { ShieldIcon } from "@/components/ui/icons"
import { Skeleton } from "@/components/ui/Skeleton"
import type { TransparencyProofCardInput } from "@/lib/transparency-proof-card"

export type ProofCardModalLoader = () => Promise<ComponentType<TransparencyProofCardModalProps>>

function defaultLoadProofCardModal(): Promise<ComponentType<TransparencyProofCardModalProps>> {
  return import("@/components/campaign/TransparencyProofCardModal").then((mod) => mod.TransparencyProofCardModal)
}

function ProofCardModalLoadingFallback() {
  return (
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
  )
}

const DynamicTransparencyProofCardModal = dynamic<TransparencyProofCardModalProps>(defaultLoadProofCardModal, {
  ssr: false,
  loading: () => <ProofCardModalLoadingFallback />,
})

function preloadTransparencyProofCardModal(): void {
  if (typeof window !== "undefined") {
    void defaultLoadProofCardModal().catch(() => {})
  }
}

function ProofCardLoadErrorAlert({ onRetry }: { onRetry?: () => void }) {
  return (
    <div
      role="alert"
      data-transparency-proof-card-error
      className="mt-2 rounded-md border border-border bg-surface p-3 text-sm text-muted"
    >
      <p>Không tải được hộp thoại thẻ minh bạch — hãy thử lại hoặc tải lại trang.</p>
      {onRetry && (
        <button
          type="button"
          data-transparency-proof-card-retry
          onClick={onRetry}
          className="mt-2 inline-flex min-h-11 items-center link font-semibold"
        >
          Thử lại
        </button>
      )}
    </div>
  )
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
        <ProofCardLoadErrorAlert
          onRetry={
            this.props.onReset
              ? () => {
                  this.setState({ hasError: false })
                  this.props.onReset?.()
                }
              : undefined
          }
        />
      )
    }
    return this.props.children
  }
}

function RetryableProofCardModalHost({
  loader,
  retryGeneration,
  onRetry,
  modalProps,
}: {
  loader: ProofCardModalLoader
  retryGeneration: number
  onRetry: () => void
  modalProps: TransparencyProofCardModalProps
}) {
  const [state, setState] = useState<{
    generation: number
    status: "loading" | "ready" | "error"
    Component: ComponentType<TransparencyProofCardModalProps> | null
  }>({
    generation: retryGeneration,
    status: "loading",
    Component: null,
  })

  useEffect(() => {
    let active = true
    void loader()
      .then((LoadedComponent) => {
        if (!active) return
        setState({ generation: retryGeneration, status: "ready", Component: LoadedComponent })
      })
      .catch(() => {
        if (!active) return
        setState({ generation: retryGeneration, status: "error", Component: null })
      })
    return () => {
      active = false
    }
  }, [loader, retryGeneration])

  const effectiveStatus = state.generation === retryGeneration ? state.status : "loading"

  if (effectiveStatus === "error") {
    return <ProofCardLoadErrorAlert onRetry={onRetry} />
  }
  if (effectiveStatus === "ready" && state.Component) {
    return createElement(state.Component, modalProps)
  }
  return <ProofCardModalLoadingFallback />
}

export interface LazyTransparencyProofCardButtonProps {
  data: TransparencyProofCardInput
  label?: string
  variant?: "primary" | "secondary" | "ghost"
  size?: "sm" | "md" | "lg"
  full?: boolean
  className?: string
  campaignId?: string
  /** Optional custom async loader for deterministic unit testing of chunk-failure recovery. */
  loadModal?: ProofCardModalLoader
}

/**
 * Lightweight trigger for the 1-click Live Transparency Proof Card modal
 * (Give v103D — DOS/Give#1414).
 *
 * Keeps initial route JS bundles lean by deferring the Canvas 2D / SVG / QR
 * modal chunk behind `next/dynamic({ ssr: false })` with a semantic loading
 * placeholder and local chunk-error boundary that genuinely re-imports on retry.
 */
export function LazyTransparencyProofCardButton({
  data,
  label = "Thẻ minh bạch",
  variant = "secondary",
  size = "md",
  full = false,
  className,
  campaignId,
  loadModal,
}: LazyTransparencyProofCardButtonProps) {
  const [hasOpened, setHasOpened] = useState(false)
  const [open, setOpen] = useState(false)
  const [retryGeneration, setRetryGeneration] = useState(0)

  const handleRetry = () => {
    setRetryGeneration((count) => count + 1)
    setOpen(true)
  }

  const useRetryableHost = Boolean(loadModal) || retryGeneration > 0

  return (
    <>
      <button
        type="button"
        data-transparency-proof-card-trigger
        onMouseEnter={loadModal ? undefined : preloadTransparencyProofCardModal}
        onFocus={loadModal ? undefined : preloadTransparencyProofCardModal}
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
        <TransparencyProofCardErrorBoundary key={retryGeneration} onReset={handleRetry}>
          {useRetryableHost ? (
            <RetryableProofCardModalHost
              loader={loadModal ?? defaultLoadProofCardModal}
              retryGeneration={retryGeneration}
              onRetry={handleRetry}
              modalProps={{ open, onOpenChange: setOpen, data, campaignId }}
            />
          ) : (
            <DynamicTransparencyProofCardModal open={open} onOpenChange={setOpen} data={data} campaignId={campaignId} />
          )}
        </TransparencyProofCardErrorBoundary>
      )}
    </>
  )
}
