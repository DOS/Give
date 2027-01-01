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
const FETCH_TIMEOUT_MS = 10_000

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
 *   strictly to `options.poll` seconds (15 | 30 | 60), with a 10s request timeout.
 * - Immediately aborts in-flight requests and stops polling while
 *   `document.hidden` is true; refreshes right away on resume if stale.
 * - Authoritative `404` clears the overlay immediately (never leaves stale totals
 *   or a live badge on screen for a suspended/cancelled campaign) and keeps
 *   polling so it can recover if restored. Network/5xx/429 errors fail silently
 *   and keep the last valid snapshot visible.
 * - Respects `prefers-reduced-motion` and organizer `display_options`.
 * - Zero cookies, zero forms, zero PII, zero raw Tailwind palette classes.
 */
export function LiveOverlayClient({ initialPayload, options }: LiveOverlayClientProps) {
  const [payload, setPayload] = useState<LiveOverlayPayload>(initialPayload)
  const [unavailable, setUnavailable] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [trackedHeadId, setTrackedHeadId] = useState<string | null>(initialPayload.recentDonations[0]?.id ?? null)
  const reducedMotion = usePrefersReducedMotion()
  const mountedRef = useRef(true)

  const latestHeadId = payload.recentDonations[0]?.id ?? null
  if (latestHeadId !== trackedHeadId) {
    setTrackedHeadId(latestHeadId)
    setActiveIndex(0)
  }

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
    let timeoutId: ReturnType<typeof setTimeout> | null = null
    let lastAttemptAt = Date.now()

    const clearPollTimer = () => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }

    const clearFetchTimeout = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId)
        timeoutId = null
      }
    }

    const abortInFlight = () => {
      clearFetchTimeout()
      if (controller) {
        controller.abort()
        controller = null
      }
    }

    const scheduleNext = (delayMs = pollIntervalMs) => {
      clearPollTimer()
      if (!mountedRef.current || document.hidden) return
      timer = setTimeout(
        () => {
          void fetchUpdate()
        },
        Math.max(0, delayMs)
      )
    }

    const fetchUpdate = async () => {
      if (!mountedRef.current || document.hidden) return
      abortInFlight()
      const currentController = new AbortController()
      controller = currentController
      lastAttemptAt = Date.now()
      timeoutId = setTimeout(() => {
        currentController.abort()
      }, FETCH_TIMEOUT_MS)

      let timedOut = false
      try {
        const response = await fetch(apiUrl, {
          method: "GET",
          credentials: "omit",
          cache: "default",
          signal: currentController.signal,
        })
        if (!mountedRef.current || currentController.signal.aborted) return

        if (response.status === 404) {
          setUnavailable(true)
          return
        }
        if (!response.ok) return

        const data: unknown = await response.json()
        if (!mountedRef.current || currentController.signal.aborted) return
        if (isValidLiveOverlayPayload(data) && data.slug === initialPayload.slug) {
          setUnavailable(false)
          setPayload(data)
        }
      } catch {
        timedOut = currentController.signal.aborted && mountedRef.current && !document.hidden
        // Silent failure keeps the last valid snapshot visible during live streams.
      } finally {
        clearFetchTimeout()
        if (controller === currentController) {
          controller = null
        }
        if (mountedRef.current && !document.hidden && (!currentController.signal.aborted || timedOut)) {
          scheduleNext(pollIntervalMs)
        }
      }
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearPollTimer()
        abortInFlight()
      } else {
        const elapsed = Date.now() - lastAttemptAt
        if (elapsed >= pollIntervalMs) {
          void fetchUpdate()
        } else {
          scheduleNext(pollIntervalMs - elapsed)
        }
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    scheduleNext(pollIntervalMs)

    return () => {
      mountedRef.current = false
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      clearPollTimer()
      abortInFlight()
    }
  }, [apiUrl, initialPayload.slug, pollIntervalMs])

  useEffect(() => {
    if (unavailable || reducedMotion || donations.length <= 1) return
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
  }, [donations.length, latestHeadId, reducedMotion, unavailable])

  const isTransparent = options.theme === "transparent"
  const outerStyle = isTransparent ? { backgroundColor: "transparent" } : undefined

  if (unavailable) {
    return (
      <div
        role="status"
        aria-live="off"
        data-embed-theme={options.theme}
        data-live-overlay-unavailable
        style={outerStyle}
        className={clsx("min-h-dvh w-full", !isTransparent && "bg-bg")}
      >
        <span className="sr-only">Chiến dịch hiện không công khai</span>
      </div>
    )
  }

  const isGive = payload.type === "give"
  const supporterLabel = isGive ? "người ủng hộ" : "người đồng hành"
  const raisedLabel = isGive ? "đã nhận" : "đã cam kết"
  const showProgress = options.showGoal && payload.showProgressBar && payload.goalAmountVnd > 0
  const showGoalNumbers = options.showGoal && payload.goalAmountVnd > 0
  const showSupporters = payload.showBackersCount && payload.donorCount !== null
  const showLiveBadge = payload.acceptingDonations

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

  const donationLabelPrefix = safeIndex === 0 ? "Mới nhất:" : "Gần đây:"
  const donationText = currentDonation
    ? `${currentDonation.displayName} +${formatVnd(currentDonation.amountVnd)}`
    : "Chưa có lượt ủng hộ nào được ghi nhận"
  const donationTime = currentDonation
    ? formatDonationRelativeTime(currentDonation.bookedAt, currentDonation.bookedDateOnly, clockDate)
    : ""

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
        <h1 className="sr-only">{payload.title}</h1>
        <div
          data-live-overlay-card
          className={clsx(
            "w-full max-w-md rounded-md border border-border bg-raised px-4 py-3 text-fg transition-opacity duration-300 motion-reduce:transition-none",
            isTransparent && "backdrop-blur-sm"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {showLiveBadge && (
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
              {showGoalNumbers && (
                <span>
                  {formatVnd(payload.totalRaisedVnd)} / {formatVnd(payload.goalAmountVnd)}
                  {payload.showProgressBar ? ` (${payload.progressPercent}%)` : ""}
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
              {showLiveBadge && (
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
            {showProgress && (
              <span className="shrink-0 text-sm font-bold text-primary tabular-nums">{payload.progressPercent}%</span>
            )}
          </div>

          {showProgress && (
            <div className="mt-2">
              <ProgressBar percent={payload.progressPercent} size="sm" />
            </div>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular-nums">
            <span>{showGoalNumbers ? `Mục tiêu ${formatVnd(payload.goalAmountVnd)}` : "Sao kê công khai"}</span>
            <span>{showSupporters ? `${payload.donorCount} ${supporterLabel} · ` : ""}0% phí nền tảng</span>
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
            {showLiveBadge && (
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
              {showGoalNumbers ? ` / ${formatVnd(payload.goalAmountVnd)}` : ""}
              {showProgress ? ` (${payload.progressPercent}%)` : ""}
            </span>
          </p>
          {showSupporters && (
            <span className="shrink-0 text-xs text-muted tabular-nums">
              {payload.donorCount} {supporterLabel}
            </span>
          )}
        </div>

        {showProgress && (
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
            <span className="font-semibold text-primary">{donationLabelPrefix}</span> {donationText}
          </p>
          {donationTime && <span className="shrink-0 text-muted tabular-nums">{donationTime}</span>}
        </div>
      </div>
    </div>
  )
}
