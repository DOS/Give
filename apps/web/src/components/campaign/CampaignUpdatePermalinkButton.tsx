"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, LinkIcon } from "@/components/ui/icons"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"

const noSubscribe = () => () => {}

/**
 * Copies a campaign update's canonical permalink (`.../campaigns/<slug>#cap-nhat-<id>`)
 * to the clipboard with accessible `aria-live` feedback and a 44px touch target.
 */
export function CampaignUpdatePermalinkButton({
  path,
  origin: configuredOrigin,
  title,
}: {
  path: string
  origin?: string
  title: string
}) {
  const [copied, setCopied] = useState<boolean | null>(null)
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

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )
  const origin = resolveDisplayOrigin(configuredOrigin, browserOrigin) ?? ""
  const url = `${origin}${path}`

  const handleCopy = async () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    try {
      await navigator.clipboard.writeText(url)
      if (!mountedRef.current) return
      setCopied(true)
    } catch {
      if (!mountedRef.current) return
      setCopied(false)
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setCopied(null)
    }, 2000)
  }

  const liveAnnouncement =
    copied === null
      ? ""
      : copied
        ? `Đã chép liên kết cho cập nhật ${title}`
        : `Không chép được liên kết cho cập nhật ${title}`

  return (
    <span className="inline-flex shrink-0 items-center">
      <button
        type="button"
        onClick={handleCopy}
        className={buttonClass({ variant: "secondary", className: "min-h-11 shrink-0 px-3 text-sm" })}
      >
        {copied ? <CheckIcon width={20} height={20} /> : <LinkIcon width={20} height={20} />}
        <span>
          {copied === null ? "Sao chép liên kết" : copied ? "Đã chép liên kết" : "Không chép được"}
          <span className="sr-only"> cho cập nhật {title}</span>
        </span>
      </button>
      <span className="sr-only" aria-live="polite">
        {liveAnnouncement}
      </span>
    </span>
  )
}
