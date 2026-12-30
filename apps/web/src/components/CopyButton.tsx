"use client"

import { useEffect, useRef, useState } from "react"

import { buttonClass } from "@/components/ui/Button"
import { toast } from "@/components/ui/Toast"
import { cn } from "@/lib/utils"

/**
 * Copies a value to the clipboard and says so for a moment. `name` says
 * what is copied ("số tài khoản") to screen readers, so several copy
 * buttons on one page are told apart. Optional `toastLabel` overrides only
 * the global toast notification label (e.g. a masked bank account label)
 * while preserving `name` for screen readers and copying the exact `value`.
 */
export function CopyButton({
  value,
  label = "Sao chép",
  name,
  toastLabel,
  className,
  onCopy,
  "data-share-action": dataShareAction,
}: {
  value: string
  label?: string
  name?: string
  toastLabel?: string
  className?: string
  onCopy?: () => void
  "data-share-action"?: string
}) {
  const [copied, setCopied] = useState<boolean | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)
  const toastTarget = (toastLabel ?? name)?.trim()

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

  return (
    <button
      type="button"
      data-share-action={dataShareAction}
      className={buttonClass({
        variant: "secondary",
        className: cn(
          "shrink-0",
          copied === true && "border-primary text-primary",
          copied === false && "border-danger text-danger",
          className
        ),
      })}
      onClick={async () => {
        onCopy?.()
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current)
          timerRef.current = null
        }
        try {
          await navigator.clipboard.writeText(value)
          if (!mountedRef.current) return
          setCopied(true)
          toast({ title: toastTarget ? `Đã sao chép ${toastTarget}` : "Đã sao chép", tone: "success" })
        } catch {
          if (!mountedRef.current) return
          setCopied(false)
          toast({ title: toastTarget ? `Không sao chép được ${toastTarget}` : "Không sao chép được", tone: "danger" })
        }
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current)
        }
        timerRef.current = setTimeout(() => {
          timerRef.current = null
          setCopied(null)
        }, 2000)
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width={20}
        height={20}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        focusable="false"
      >
        {copied ? (
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        ) : (
          <>
            <rect x="8.5" y="8.5" width="11" height="11" rx="1.5" />
            <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
          </>
        )}
      </svg>
      <span aria-live="polite" aria-atomic="true">
        {copied === null ? label : copied ? "Đã chép" : "Không chép được"}
        {name && <span className="sr-only"> {name}</span>}
      </span>
    </button>
  )
}
