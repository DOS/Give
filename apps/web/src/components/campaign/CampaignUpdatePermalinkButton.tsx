"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, LinkIcon } from "@/components/ui/icons"

const noSubscribe = () => () => {}

/**
 * Copies a campaign update's canonical permalink (`.../campaigns/<slug>#cap-nhat-<id>`)
 * to the clipboard with accessible `aria-live` feedback and a 44px touch target.
 */
export function CampaignUpdatePermalinkButton({
  path,
  origin: siteOrigin,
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

  const origin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin ?? window.location.origin,
    () => siteOrigin ?? ""
  )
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
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setCopied(null)
    }, 2000)
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={buttonClass({ variant: "secondary", className: "min-h-11 shrink-0 px-3 text-sm" })}
    >
      {copied ? <CheckIcon width={18} height={18} /> : <LinkIcon width={18} height={18} />}
      <span aria-live="polite">
        {copied === null ? "Sao chép liên kết" : copied ? "Đã chép liên kết" : "Không chép được"}
        <span className="sr-only"> cho cập nhật {title}</span>
      </span>
    </button>
  )
}
