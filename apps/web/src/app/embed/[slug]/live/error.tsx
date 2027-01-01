"use client"

import { useEffect, useSyncExternalStore } from "react"

import { parseLiveOverlayOptions, type LiveOverlayTheme } from "@/lib/live-overlay"

const RETRY_INTERVAL_MS = 15_000
const noSubscribe = () => () => {}

function readThemeFromLocation(): LiveOverlayTheme {
  if (typeof window === "undefined") return "transparent"
  const rawTheme = new URLSearchParams(window.location.search).get("theme") ?? undefined
  return parseLiveOverlayOptions({ theme: rawTheme }).theme
}

/**
 * Transparent, fail-closed auto-retrying error boundary for
 * `/embed/[slug]/live` (DOS/Give#1777).
 *
 * Never renders an opaque card over a livestream or leaks `error.message`,
 * `error.stack`, or `error.digest`. Retries quietly every 15 seconds while the
 * OBS Browser Source / tab is visible.
 */
export default function EmbedLiveOverlayError({
  retry,
  reset,
}: {
  error: unknown
  retry?: () => void
  reset: () => void
}) {
  const theme = useSyncExternalStore(noSubscribe, readThemeFromLocation, () => "transparent")
  const isTransparent = theme === "transparent"

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }

    const schedule = () => {
      clearTimer()
      if (document.hidden) return
      timer = setTimeout(() => {
        if (!document.hidden) {
          if (retry) retry()
          else reset()
        }
      }, RETRY_INTERVAL_MS)
    }

    const onVisibility = () => {
      if (document.hidden) clearTimer()
      else schedule()
    }

    document.addEventListener("visibilitychange", onVisibility)
    schedule()

    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      clearTimer()
    }
  }, [reset, retry])

  return (
    <div
      role="status"
      aria-live="off"
      data-embed-theme={theme}
      data-live-overlay-error
      style={isTransparent ? { backgroundColor: "transparent" } : undefined}
      className="flex min-h-dvh w-full items-center justify-center p-2"
    >
      <span className="sr-only">Đang kết nối lại dữ liệu chiến dịch</span>
    </div>
  )
}
