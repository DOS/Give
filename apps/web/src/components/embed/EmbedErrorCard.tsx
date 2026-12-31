"use client"

import { useSyncExternalStore } from "react"

import { Button, buttonClass } from "@/components/ui/Button"
import { ClockIcon } from "@/components/ui/icons"
import { parseEmbedOptions, type EmbedTheme } from "@/lib/embed"

const DEFAULT_SAFE_HREF = "https://give.vn"
const SERVER_EMBED_THEME: EmbedTheme = "light"

/**
 * Reads and allowlists `?theme=light|dark|auto` from `window.location.search`
 * inside `try/catch` so sandboxed or restricted iframes safely fall back to
 * `"light"` without hydration mismatches or `useSearchParams` Suspense boundaries.
 */
export function readEmbedThemeFromLocation(): EmbedTheme {
  if (typeof window === "undefined") return SERVER_EMBED_THEME
  try {
    const params = new URLSearchParams(window.location.search)
    return parseEmbedOptions({ theme: params.get("theme") ?? undefined }).theme
  } catch {
    return SERVER_EMBED_THEME
  }
}

function getServerEmbedTheme(): EmbedTheme {
  return SERVER_EMBED_THEME
}

function subscribeToLocation(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {}
  try {
    window.addEventListener("popstate", onChange)
    return () => {
      try {
        window.removeEventListener("popstate", onChange)
      } catch {
        // Ignore cleanup errors in restricted iframe environments.
      }
    }
  } catch {
    return () => {}
  }
}

/**
 * Allows only `https:`, `http:`, or safe single-slash relative paths so
 * unexpected values can never produce unsafe anchor targets.
 */
export function safeEmbedHref(href: string): string {
  const trimmed = href.trim()
  if (!trimmed) return DEFAULT_SAFE_HREF
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !/[\r\n\t\\]/.test(trimmed)) {
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString()
    }
  } catch {
    return DEFAULT_SAFE_HREF
  }
  return DEFAULT_SAFE_HREF
}

export interface EmbedErrorCardProps {
  title: string
  description: string
  href: string
  linkLabel: string
  retry?: () => void
  reset?: () => void
}

/**
 * Shared fail-closed, theme-aware Vietnamese error boundary card for all
 * `/embed/*` routes (Give v120B, DOS/Give#1601).
 *
 * - SSR always renders `data-embed-theme="light"` via `useSyncExternalStore`;
 *   client mount syncs `?theme=light|dark|auto` from `window.location.search`
 *   to match host iframe polarity without hydration mismatches.
 * - Never accepts or exposes internal runtime error details.
 * - Uses semantic tokens only, `min-h-11` touch targets, `role="alert"`, and
 *   `rel="noopener noreferrer"` on `target="_blank"` recovery links.
 */
export function EmbedErrorCard({ title, description, href, linkLabel, retry, reset }: EmbedErrorCardProps) {
  const theme = useSyncExternalStore(subscribeToLocation, readEmbedThemeFromLocation, getServerEmbedTheme)
  const safeHref = safeEmbedHref(href)

  const handleRetry = () => {
    if (typeof retry === "function") {
      retry()
      return
    }
    reset?.()
  }

  return (
    <div
      role="alert"
      data-embed-theme={theme}
      data-embed-error-card=""
      className="@container/card flex min-h-dvh w-full flex-col justify-center rounded-md border border-border bg-raised p-2.5 text-center text-fg @xs/card:p-4"
    >
      <div className="mx-auto flex max-w-md flex-col items-center gap-1.5 @xs/card:gap-2">
        <span className="inline-flex size-8 items-center justify-center rounded bg-surface text-muted @xs/card:size-9">
          <ClockIcon width={18} height={18} aria-hidden="true" />
        </span>
        <h1 className="text-base font-semibold text-fg">{title}</h1>
        <p className="text-sm text-muted">{description}</p>
        <div className="mt-1 flex w-full flex-col gap-2 @xs/card:w-auto @xs/card:flex-row @xs/card:flex-wrap @xs/card:justify-center">
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}
          >
            {linkLabel}
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
          <Button type="button" size="sm" className="min-h-11" onClick={handleRetry}>
            Thử tải lại
          </Button>
        </div>
      </div>
    </div>
  )
}
