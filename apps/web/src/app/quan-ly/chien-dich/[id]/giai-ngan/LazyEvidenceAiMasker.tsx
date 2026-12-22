"use client"

import dynamic from "next/dynamic"
import { Component, type ReactNode } from "react"

import type {
  DisbursementEvidenceAiMaskerProps,
  DisbursementMilestoneOption,
} from "@/components/disbursements/DisbursementEvidenceAiMasker"
import { Skeleton } from "@/components/ui/Skeleton"

export type { DisbursementEvidenceAiMaskerProps, DisbursementMilestoneOption }

const DynamicDisbursementEvidenceAiMasker = dynamic<DisbursementEvidenceAiMaskerProps>(
  () =>
    import("@/components/disbursements/DisbursementEvidenceAiMasker").then((mod) => mod.DisbursementEvidenceAiMasker),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        data-evidence-ai-masker-loading
        className="min-w-0 space-y-3 border-t border-border pt-4"
      >
        <span className="sr-only">Đang tải công cụ che thông tin cá nhân và đọc chứng từ AI…</span>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-5 w-64 max-w-full" />
          <Skeleton className="h-4 w-44 max-w-full" />
        </div>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
      </div>
    ),
  }
)

type LoadableWithPreload = {
  preload?: () => Promise<unknown>
  render?: { preload?: () => Promise<unknown> }
}

/**
 * Warms the Canvas 2D evidence masker chunk via real dynamic `import()` (App Router
 * chunk fetch) and Loadable subscription resolution (Vitest `next/dynamic` tests).
 */
export function preloadEvidenceAiMasker(): Promise<unknown> {
  if (typeof window === "undefined") return Promise.resolve()
  const target = DynamicDisbursementEvidenceAiMasker as unknown as LoadableWithPreload | null | undefined
  const loadablePreload =
    typeof target?.preload === "function"
      ? target.preload()
      : typeof target?.render?.preload === "function"
        ? target.render.preload()
        : Promise.resolve()
  return Promise.all([
    import("@/components/disbursements/DisbursementEvidenceAiMasker").catch(() => {}),
    Promise.resolve(loadablePreload).catch(() => {}),
  ])
}

export class EvidenceAiMaskerErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-evidence-ai-masker-error
          className="min-w-0 rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          Công cụ tạm thời chưa tải được — hãy tải lại trang.
        </div>
      )
    }
    return this.props.children
  }
}

/**
 * Client-boundary lazy wrapper for the Canvas 2D `DisbursementEvidenceAiMasker`
 * used inside Server Component `/quan-ly/chien-dich/[id]/giai-ngan/page.tsx`
 * (`DOS/Give#1155`).
 *
 * Preserves the SSR `data-disbursement-ai-masker` / `data-mode` / `data-id-prefix`
 * hooks while keeping the Canvas 2D redaction & AI receipt chunk out of the initial
 * route bundle.
 */
export function LazyEvidenceAiMasker(props: DisbursementEvidenceAiMaskerProps) {
  return (
    <div data-disbursement-ai-masker="true" data-mode={props.mode} data-id-prefix={props.idPrefix} className="min-w-0">
      <EvidenceAiMaskerErrorBoundary>
        <DynamicDisbursementEvidenceAiMasker {...props} />
      </EvidenceAiMaskerErrorBoundary>
    </div>
  )
}
