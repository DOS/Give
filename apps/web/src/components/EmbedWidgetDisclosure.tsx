"use client"

import dynamic from "next/dynamic"
import { useState } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CodeIcon } from "@/components/ui/icons"
import { preloadDynamic } from "@/lib/preload-dynamic"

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

/**
 * Collapsible `"Nhúng vào website / báo chí"` trigger inside the campaign
 * sidebar (DOS/Give#335). Renders only the lightweight `<details>` summary
 * synchronously and loads `EmbedWidgetPanel` on first expansion (DOS/Give#786).
 */
export function EmbedWidgetDisclosure({
  slug,
  title,
  origin,
  campaignId,
  ambassadorRef,
}: {
  slug: string
  title: string
  origin?: string
  campaignId?: string
  ambassadorRef?: string | null
}) {
  const [hasOpened, setHasOpened] = useState(false)

  const handleWarmup = () => {
    void preloadDynamic(LazyEmbedWidgetPanel)
  }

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
        onMouseEnter={handleWarmup}
        onFocus={handleWarmup}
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
        <LazyEmbedWidgetPanel
          slug={slug}
          title={title}
          origin={origin}
          campaignId={campaignId}
          ambassadorRef={ambassadorRef}
        />
      )}
    </details>
  )
}
