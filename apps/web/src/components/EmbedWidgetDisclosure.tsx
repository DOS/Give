"use client"

import dynamic from "next/dynamic"
import { Component, useState, type ReactNode } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CodeIcon } from "@/components/ui/icons"

const LazyEmbedWidgetPanel = dynamic(
  () => import("@/components/EmbedWidgetPanel").then((mod) => mod.EmbedWidgetPanel),
  {
    ssr: false,
    loading: () => (
      <p data-embed-widget-loading role="status" className="mt-4 border-t border-border pt-4 text-sm text-muted">
        Đang tải mã nhúng…
      </p>
    ),
  }
)

const preloadEmbedWidgetPanel = () => {
  if (typeof window !== "undefined") {
    void import("@/components/EmbedWidgetPanel").catch(() => {})
  }
}

export class EmbedWidgetDisclosureErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-embed-widget-error
          className="mt-4 rounded border border-border bg-raised p-3 text-sm text-muted"
        >
          Công cụ tạm thời chưa tải được — hãy tải lại trang.
        </div>
      )
    }
    return this.props.children
  }
}

/**
 * Collapsible `"Nhúng vào website / báo chí"` trigger inside the campaign
 * sidebar (DOS/Give#335). Renders only the lightweight `<details>` summary
 * synchronously and loads `EmbedWidgetPanel` (iframe + SVG transparency badge
 * Markdown/HTML snippets, DOS/Give#1807) on first expansion (DOS/Give#786).
 */
export function EmbedWidgetDisclosure({
  slug,
  title,
  origin,
  campaignId,
  ambassadorRef,
  showBadge = false,
}: {
  slug: string
  title: string
  origin?: string
  campaignId?: string
  ambassadorRef?: string | null
  showBadge?: boolean
}) {
  const [hasOpened, setHasOpened] = useState(false)

  return (
    <details
      className="group"
      onToggle={(event) => {
        if (event.currentTarget.open) {
          setHasOpened(true)
        }
      }}
    >
      <summary
        onMouseEnter={preloadEmbedWidgetPanel}
        onFocus={preloadEmbedWidgetPanel}
        onClick={() => setHasOpened(true)}
        className={buttonClass({
          variant: "secondary",
          full: true,
          className: "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
        })}
      >
        <CodeIcon />
        Nhúng vào website / báo chí
      </summary>
      {hasOpened && (
        <EmbedWidgetDisclosureErrorBoundary>
          <LazyEmbedWidgetPanel
            slug={slug}
            title={title}
            origin={origin}
            campaignId={campaignId}
            ambassadorRef={ambassadorRef}
            showBadge={showBadge}
          />
        </EmbedWidgetDisclosureErrorBoundary>
      )}
    </details>
  )
}
