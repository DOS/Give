"use client"

import clsx from "clsx"
import { useEffect, useMemo, useRef, useState } from "react"

import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { SparkIcon } from "@/components/ui/icons"
import { formatVnd } from "@/lib/format"
import {
  buildLiveOverlayApiPath,
  formatDonationRelativeTime,
  isValidLiveOverlayPayload,
  type LiveOverlayDonation,
  type LiveOverlayOptions,
  type LiveOverlayPayload,
} from "@/lib/live-overlay"

const ROTATE_INTERVAL_MS = 5000

export interface LiveOverlayClientProps {
  initialPayload: LiveOverlayPayload
  options: LiveOverlayOptions
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const sync = () => setReduced(query.matches)
    sync()
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", sync)
      return () => query.removeEventListener("change", sync)
    }
    query.addListener(sync)
    return () => query.removeListener(sync)
  }, [])

  return reduced
}

/**
 * Minimal client runtime for the OBS livestream donation ticker overlay
 * (`/embed/[slug]/live`, DOS/Give#1777).
 *
 * Runtime invariants:
 * - Polls `/api/embed/[slug]/live` via a single chained `setTimeout` bounded
 *   strictly to `options.poll` seconds (15 | 30 | 60).
 * - Immediately aborts in-flight requests and stops polling while
 *   `document.hidden` is true; resumes when the tab/source becomes visible.
 * - Fails silently on network/parse/non-200 errors, keeping the last valid
 *   snapshot on screen so a livestream overlay never crashes.
 * - Respects `prefers-reduced-motion` (stops ticker cycling/transitions).
 * - Zero cookies, zero forms, zero PII, zero raw Tailwind palette classes.
 */
export function LiveOverlayClient({ initialPayload, options }: LiveOverlayClientProps) {
  const [payload, setPayload] = useState<LiveOverlayPayload>(initialPayload)
  const [activeIndex, setActiveIndex] = useState(0)
  const reducedMotion = usePrefersReducedMotion()
  const mountedRef = useRef(true)

  const apiUrl = useMemo(() => buildLiveOverlayApiPath(initialPayload.slug), [initialPayload.slug])
  const pollIntervalMs = options.poll * 1000
  const donations = payload.recentDonations
  const safeIndex = donations.length > 0 ? activeIndex % donations.length : 0
  const currentDonation: LiveOverlayDonation | null = donations[safeIndex] ?? null
  const clockDate = useMemo(() => {
    const parsed = Date.parse(payload.updatedAt)
    return Number.isNaN(parsed) ? new Date(0) : new Date(parsed)
  }, [payload.updatedAt])

  useEffect(() => {
    mountedRef.current = true
    let timer: ReturnType<typeof setTimeout> | null = null
    let controller: AbortController | null = null

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }

    const abortInFlight = () => {
      if (controller) {
        controller.abort()
        controller = null
      }
    }

    const scheduleNext = () => {
      clearTimer()
      if (!mountedRef.current || document.hidden) return
      timer = setTimeout(() => {
        void fetchUpdate()
      }, pollIntervalMs)
    }

    const fetchUpdate = async () => {
      if (!mountedRef.current || document.hidden) return
      abortInFlight()
      const currentController = new AbortController()
      controller = currentController
      try {
        const response = await fetch(apiUrl, {
          method: "GET",
          credentials: "omit",
          cache: "default",
          signal: currentController.signal,
        })
        if (!response.ok) return
        const data: unknown = await response.json()
        if (!mountedRef.current || currentController.signal.aborted) return
        if (isValidLiveOverlayPayload(data) && data.slug === initialPayload.slug) {
          setPayload(data)
        }
      } catch {
        // Silent failure keeps the last good snapshot visible during live streams.
      } finally {
        if (controller === currentController) {
          controller = null
        }
        if (mountedRef.current && !document.hidden) {
          scheduleNext()
        }
      }
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearTimer()
        abortInFlight()
      } else {
        scheduleNext()
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    scheduleNext()

    return () => {
      mountedRef.current = false
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      clearTimer()
      abortInFlight()
    }
  }, [apiUrl, initialPayload.slug, pollIntervalMs])

  useEffect(() => {
    if (reducedMotion || donations.length <= 1) return
    let rotateTimer: ReturnType<typeof setInterval> | null = null

    const stop = () => {
      if (rotateTimer !== null) {
        clearInterval(rotateTimer)
        rotateTimer = null
      }
    }

    const start = () => {
      stop()
      if (document.hidden) return
      rotateTimer = setInterval(() => {
        setActiveIndex((prev) => (prev + 1) % donations.length)
      }, ROTATE_INTERVAL_MS)
    }

    const onVisibility = () => {
      if (document.hidden) stop()
      else start()
    }

    document.addEventListener("visibilitychange", onVisibility)
    start()

    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      stop()
    }
  }, [donations.length, reducedMotion])

  const isTransparent = options.theme === "transparent"
  const isGive = payload.type === "give"
  const isLive = payload.status === "live"
  const supporterLabel = isGive ? "người ủng hộ" : "người đồng hành"
  const raisedLabel = isGive ? "đã nhận" : "đã cam kết"
  const showGoal = options.showGoal && payload.goalAmountVnd > 0

  const matchBadge =
    payload.matching.active && payload.matching.ratioLabel ? (
      <Badge
        tone="brand"
        size="sm"
        icon={<SparkIcon width={14} height={14} className="shrink-0" />}
        data-live-overlay-match-badge
      >
        Đối ứng {payload.matching.ratioLabel}
      </Badge>
    ) : null

  const donationText = currentDonation
    ? `${currentDonation.displayName} +${formatVnd(currentDonation.amountVnd)}`
    : "Chưa có lượt ủng hộ nào được ghi nhận"
  const donationTime = currentDonation
    ? formatDonationRelativeTime(currentDonation.bookedAt, currentDonation.bookedDateOnly, clockDate)
    : ""

  const outerStyle = isTransparent ? { backgroundColor: "transparent" } : undefined

  if (options.layout === "toast") {
    return (
      <div
        role="region"
        aria-label={`Thông báo ủng hộ trực tiếp: ${payload.title}`}
        data-embed-theme={options.theme}
        data-live-overlay-layout="toast"
        data-live-overlay-poll={String(options.poll)}
        style={outerStyle}
        className={clsx("flex min-h-dvh w-full items-center justify-center p-2", !isTransparent && "bg-bg")}
      >
        <div
          data-live-overlay-card
          className={clsx(
            "w-full max-w-md rounded-md border border-border bg-raised px-4 py-3 text-fg transition-opacity duration-300 motion-reduce:transition-none",
            isTransparent && "backdrop-blur-sm"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {isLive && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded bg-danger-soft px-1.5 py-0.5 text-xs font-semibold text-danger">
                  <span aria-hidden className="inline-block size-1.5 rounded-sm bg-danger" />
                  TRỰC TIẾP
                </span>
              )}
              <span className="truncate text-xs font-medium text-muted">{payload.title}</span>
            </div>
            <span className="shrink-0 text-xs font-bold text-primary">Give</span>
          </div>

          <div className="mt-2" aria-live="off" data-live-overlay-ticker>
            {currentDonation ? (
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 truncate text-base font-semibold text-fg">{currentDonation.displayName}</p>
                <p className="shrink-0 text-lg font-bold text-primary tabular-nums">
                  +{formatVnd(currentDonation.amountVnd)}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted">Chưa có lượt ủng hộ nào được ghi nhận</p>
            )}
            <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted tabular-nums">
              <span>{donationTime || "Sao kê công khai"}</span>
              {showGoal && (
                <span>
                  {formatVnd(payload.totalRaisedVnd)} / {formatVnd(payload.goalAmountVnd)} ({payload.progressPercent}%)
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (options.layout === "goal") {
    return (
      <div
        role="region"
        aria-label={`Tiến độ gây quỹ trực tiếp: ${payload.title}`}
        data-embed-theme={options.theme}
        data-live-overlay-layout="goal"
        data-live-overlay-poll={String(options.poll)}
        style={outerStyle}
        className={clsx("flex min-h-dvh w-full items-center justify-center p-2", !isTransparent && "bg-bg")}
      >
        <div
          data-live-overlay-card
          className={clsx(
            "w-full max-w-md rounded-md border border-border bg-raised p-4 text-fg",
            isTransparent && "backdrop-blur-sm"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {isLive && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded bg-danger-soft px-1.5 py-0.5 text-xs font-semibold text-danger">
                  <span aria-hidden className="inline-block size-1.5 rounded-sm bg-danger" />
                  TRỰC TIẾP
                </span>
              )}
              {matchBadge}
            </div>
            <span className="shrink-0 text-xs font-bold text-primary">Give.vn</span>
          </div>

          <h1 className="mt-2 line-clamp-2 text-base font-semibold text-fg">{payload.title}</h1>

          <div className="mt-3 flex items-baseline justify-between gap-2">
            <p className="truncate">
              <span className="text-xl figure text-fg tabular-nums">{formatVnd(payload.totalRaisedVnd)}</span>{" "}
              <span className="text-xs text-muted">{raisedLabel}</span>
            </p>
            {showGoal && (
              <span className="shrink-0 text-sm font-bold text-primary tabular-nums">{payload.progressPercent}%</span>
            )}
          </div>

          {showGoal && (
            <div className="mt-2">
              <ProgressBar percent={payload.progressPercent} size="sm" />
            </div>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular-nums">
            <span>{showGoal ? `Mục tiêu ${formatVnd(payload.goalAmountVnd)}` : "Sao kê công khai"}</span>
            <span>
              {payload.donorCount} {supporterLabel} · 0% phí nền tảng
            </span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      role="region"
      aria-label={`Thanh tiến độ ủng hộ trực tiếp: ${payload.title}`}
      data-embed-theme={options.theme}
      data-live-overlay-layout="bar"
      data-live-overlay-poll={String(options.poll)}
      style={outerStyle}
      className={clsx("flex min-h-dvh w-full items-center justify-center p-2", !isTransparent && "bg-bg")}
    >
      <div
        data-live-overlay-card
        className={clsx(
          "w-full max-w-4xl rounded-md border border-border bg-raised px-4 py-3 text-fg",
          isTransparent && "backdrop-blur-sm"
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {isLive && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-danger-soft px-1.5 py-0.5 text-xs font-semibold text-danger">
                <span aria-hidden className="inline-block size-1.5 rounded-sm bg-danger" />
                TRỰC TIẾP
              </span>
            )}
            <h1 className="truncate text-sm font-semibold text-fg">{payload.title}</h1>
            {matchBadge}
          </div>
          <span className="shrink-0 text-xs font-bold text-primary">Give.vn · 0% phí</span>
        </div>

        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
          <p className="truncate">
            <span className="text-lg figure text-fg tabular-nums">{formatVnd(payload.totalRaisedVnd)}</span>{" "}
            <span className="text-xs text-muted tabular-nums">
              {raisedLabel}
              {showGoal ? ` / ${formatVnd(payload.goalAmountVnd)} (${payload.progressPercent}%)` : ""}
            </span>
          </p>
          <span className="shrink-0 text-xs text-muted tabular-nums">
            {payload.donorCount} {supporterLabel}
          </span>
        </div>

        {showGoal && (
          <div className="mt-1.5">
            <ProgressBar percent={payload.progressPercent} size="sm" />
          </div>
        )}

        <div
          aria-live="off"
          data-live-overlay-ticker
          className="mt-2 flex items-center justify-between gap-3 border-t border-border pt-2 text-xs"
        >
          <p className="min-w-0 truncate text-fg tabular-nums">
            <span className="font-semibold text-primary">Mới nhất:</span> {donationText}
          </p>
          {donationTime && <span className="shrink-0 text-muted tabular-nums">{donationTime}</span>}
        </div>
      </div>
    </div>
  )
}
