"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { ShareIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { trackShareClick } from "@/lib/analytics-client"
import { cn } from "@/lib/utils"

const noSubscribe = () => () => {}

/**
 * Share a campaign: the phone's share sheet where there is one, otherwise
 * the link is copied. Facebook gets its own link because it is how most
 * Vietnamese campaigns spread. `path` is the campaign's own path; the full
 * URL uses the site origin, or the page's own on previews.
 */
export function ShareButtons({
  path,
  title,
  origin: siteOrigin,
  campaignId,
  compact,
}: {
  path: string
  title: string
  origin?: string
  /** Public campaign id for aggregate share-click analytics (DOS/Give#252). */
  campaignId?: string
  /** One 52px icon button (the phone action bar); the copy status shows above it. */
  compact?: boolean
}) {
  const [status, setStatus] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [])

  // The canonical origin when the server knows it (so the Facebook link works
  // before hydration), else this page's own origin (previews).
  const origin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin ?? window.location.origin,
    () => siteOrigin ?? ""
  )
  const url = `${origin}${path}`

  const share = async () => {
    if (campaignId) trackShareClick(campaignId)
    if (navigator.share) {
      try {
        await navigator.share({ title, url })
        return
      } catch (error) {
        // The person closed the sheet: nothing to say.
        if (error instanceof DOMException && error.name === "AbortError") return
      }
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    try {
      await navigator.clipboard.writeText(url)
      if (!mountedRef.current) return
      setStatus("Đã chép đường dẫn")
      toast({ title: "Đã sao chép đường dẫn", tone: "success" })
    } catch {
      if (!mountedRef.current) return
      setStatus("Không chép được, hãy chép đường dẫn trên thanh địa chỉ")
      toast({
        title: "Không sao chép được đường dẫn",
        description: "Hãy chép đường dẫn trên thanh địa chỉ.",
        tone: "danger",
      })
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setStatus(null)
    }, 3000)
  }

  if (compact) {
    return (
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={share}
          aria-label="Chia sẻ"
          className={buttonClass({ variant: "secondary", size: "icon" })}
        >
          <ShareIcon />
        </button>
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {status}
        </p>
        {status && (
          <p
            aria-hidden
            className={cn(
              "pointer-events-none absolute bottom-full left-0 mb-2 rounded border border-border bg-raised px-2.5 py-1 text-sm whitespace-nowrap text-fg opacity-100 shadow-float transition-opacity duration-150 motion-reduce:transition-none starting:opacity-0"
            )}
          >
            {status}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button type="button" onClick={share} className={buttonClass({ variant: "secondary", className: "flex-1" })}>
          <ShareIcon />
          Chia sẻ
        </button>
        <a
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            if (campaignId) trackShareClick(campaignId)
          }}
          className={buttonClass({ variant: "secondary", className: "flex-1" })}
        >
          Facebook
          <span className="sr-only"> (mở thẻ mới)</span>
        </a>
      </div>
      <p className="text-center text-sm text-muted" aria-live="polite" aria-atomic="true">
        {status}
      </p>
    </div>
  )
}
