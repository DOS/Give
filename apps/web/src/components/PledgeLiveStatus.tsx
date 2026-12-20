"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useRef, useState, type SVGProps } from "react"

import { RealtimeReconcileBadge } from "@/components/RealtimeReconcileBadge"
import { buttonClass } from "@/components/ui/Button"
import { ClockIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { nextDonationPollDelayMs, POLL_WINDOW_MS } from "@/lib/contributions"
import { formatVnd } from "@/lib/format"
import { awaitsPayment, pledgeStatusLabel } from "@/lib/pledges"

interface PledgeStatusResponse {
  status: string
  referenceCode: string
  paidAmountVnd: number
  pledgedAmountVnd: number
  lastUpdatedAt: string | null
  surveyEligible: boolean
}

type Watch = "watching" | "paused" | "lost" | "signed_out" | "stopped"

function CheckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      {...props}
    >
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  )
}

function isPageHidden(): boolean {
  if (typeof document === "undefined") return false
  if (document.visibilityState === "hidden") return true
  return document.hidden === true
}

function isValidStatusPayload(value: unknown): value is PledgeStatusResponse {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return typeof record.status === "string" && record.status.trim() !== ""
}

function toSafeAmount(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value)
  return Number.isSafeInteger(n) && n >= 0 ? n : fallback
}

export interface PledgeLiveStatusProps {
  /** Pledge reference code (`GV…`). */
  code: string
  /** Server-rendered initial pledge status. */
  initialStatus: string
  /** Server-rendered initial received amount in VND. */
  initialPaidAmountVnd: number
  /**
   * True only while the pledge is actively awaiting transfer (not stopped by
   * moderation, payment window still open, transfer details active).
   */
  active: boolean
  /** True when the campaign has an active Tingee realtime (<60s) reconciliation link. */
  hasRealtimeReconcile: boolean
}

/**
 * Live payment status watcher for `/quan-ly/ung-ho/[code]` (DOS/Give#894).
 *
 * Matches `DonationStatus.tsx` polling & accessibility discipline:
 * - Polls authenticated `GET /api/pledges/[code]/status` every 5s for the first
 *   3 minutes, then every 15s up to 30 minutes while awaiting transfer.
 * - Pauses polling when `document.visibilityState === "hidden"` (`document.hidden`),
 *   resumes immediately on `visibilitychange` / `online`, and stops immediately on
 *   terminal statuses (`paid`, `lapsed`, `cancelled`, `refund_due`, `refunded`) or
 *   `401` / `404`.
 * - On transition to `paid`, announces confirmation via `aria-live="polite"` and
 *   calls `router.refresh()` once so `VerifiedPledgeReceiptCard`,
 *   `ThankYouCardButton`, and `#khao-sat` reveal seamlessly without F5.
 */
interface PolledState {
  code: string
  status: string
  paidAmountVnd: number
  surveyEligible: boolean
}

export function PledgeLiveStatus({
  code,
  initialStatus,
  initialPaidAmountVnd,
  active,
  hasRealtimeReconcile,
}: PledgeLiveStatusProps) {
  const router = useRouter()
  const routerRef = useRef(router)
  useEffect(() => {
    routerRef.current = router
  }, [router])

  const [polled, setPolled] = useState<PolledState | null>(null)

  const activePolled = polled && polled.code === code ? polled : null
  const status = !awaitsPayment(initialStatus) ? initialStatus : (activePolled?.status ?? initialStatus)
  const paidAmountVnd = activePolled ? activePolled.paidAmountVnd : initialPaidAmountVnd
  const surveyEligible = activePolled?.surveyEligible ?? false

  const canWatch = active && awaitsPayment(status)
  const [watch, setWatch] = useState<Watch>(canWatch ? "watching" : "stopped")
  const effectiveWatch: Watch = canWatch ? watch : "stopped"
  const resumeNow = useRef(false)
  const refreshedTerminalRef = useRef(false)
  const lastRefreshedPaidRef = useRef(initialPaidAmountVnd)
  useEffect(() => {
    if (initialPaidAmountVnd > lastRefreshedPaidRef.current) {
      lastRefreshedPaidRef.current = initialPaidAmountVnd
    }
  }, [initialPaidAmountVnd])

  const check = useCallback(
    async (signal: AbortSignal): Promise<PledgeStatusResponse | Watch | null> => {
      try {
        const response = await fetch(`/api/pledges/${encodeURIComponent(code)}/status`, {
          cache: "no-store",
          credentials: "same-origin",
          signal,
        })
        if (response.status === 401) return "signed_out"
        if (response.status === 404 || response.status === 400) return "lost"
        if (!response.ok) return null
        const json: unknown = await response.json()
        return isValidStatusPayload(json) ? json : null
      } catch {
        // Offline briefly or aborted on unmount: retry on next scheduled tick.
        return null
      }
    },
    [code]
  )

  useEffect(() => {
    if (effectiveWatch !== "watching" || !canWatch) return
    const startedAt = Date.now()
    let stopped = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined

    const scheduleNext = (immediate: boolean) => {
      clearTimeout(timer)
      timer = undefined
      if (stopped || inFlight || isPageHidden()) return
      const elapsed = Date.now() - startedAt
      if (!immediate && elapsed >= POLL_WINDOW_MS) {
        setWatch("paused")
        return
      }
      const delay = immediate ? 0 : nextDonationPollDelayMs(elapsed)
      timer = setTimeout(() => {
        void round()
      }, delay)
    }

    const round = async () => {
      if (stopped || inFlight || isPageHidden()) return
      clearTimeout(timer)
      timer = undefined
      inFlight = true
      const current = new AbortController()
      controller = current
      const next = await check(current.signal)
      if (controller === current) {
        inFlight = false
        controller = undefined
      }
      if (stopped || current.signal.aborted) return

      if (typeof next === "string") {
        setWatch(next)
        return
      }

      if (next) {
        const nextPaidAmount = toSafeAmount(next.paidAmountVnd, lastRefreshedPaidRef.current)
        const nextSurveyEligible = next.surveyEligible === true
        setPolled((prev) =>
          prev &&
          prev.code === code &&
          prev.status === next.status &&
          prev.paidAmountVnd === nextPaidAmount &&
          prev.surveyEligible === nextSurveyEligible
            ? prev
            : {
                code,
                status: next.status,
                paidAmountVnd: nextPaidAmount,
                surveyEligible: nextSurveyEligible,
              }
        )

        if (!awaitsPayment(next.status)) {
          setWatch("stopped")
          if (!refreshedTerminalRef.current) {
            refreshedTerminalRef.current = true
            routerRef.current.refresh()
          }
          return
        }

        // If a partial payment arrived while watching, refresh RSC so remaining VietQR amount updates.
        if (nextPaidAmount > lastRefreshedPaidRef.current) {
          lastRefreshedPaidRef.current = nextPaidAmount
          routerRef.current.refresh()
        }
      }

      if (Date.now() - startedAt >= POLL_WINDOW_MS) {
        setWatch("paused")
        return
      }
      if (!isPageHidden()) scheduleNext(false)
    }

    const onVisibilityChange = () => {
      if (stopped) return
      if (isPageHidden()) {
        clearTimeout(timer)
        timer = undefined
        if (controller) {
          controller.abort()
          controller = undefined
          inFlight = false
        }
        return
      }
      if (!inFlight) {
        clearTimeout(timer)
        timer = undefined
        void round()
      }
    }

    const onOnline = () => {
      if (stopped || isPageHidden() || inFlight) return
      clearTimeout(timer)
      timer = undefined
      void round()
    }

    document.addEventListener("visibilitychange", onVisibilityChange)
    window.addEventListener("online", onOnline)

    const shouldRunNow = resumeNow.current
    resumeNow.current = false
    if (!isPageHidden()) {
      scheduleNext(shouldRunNow)
    }

    return () => {
      stopped = true
      clearTimeout(timer)
      controller?.abort()
      document.removeEventListener("visibilitychange", onVisibilityChange)
      window.removeEventListener("online", onOnline)
    }
  }, [code, effectiveWatch, canWatch, check])

  if (!awaitsPayment(initialStatus) || (!active && awaitsPayment(status))) {
    return null
  }

  const isPaid = status === "paid"
  const isTerminalOther = !awaitsPayment(status) && !isPaid
  const paidHeadline =
    paidAmountVnd > 0 ? `Đã xác nhận thanh toán ${formatVnd(paidAmountVnd)}.` : "Đã xác nhận thanh toán."
  const paidSubline = `Đang hiển thị biên nhận đối soát${surveyEligible ? " và khảo sát nhận quà" : ""} của bạn…`

  const liveAnnouncement = isPaid
    ? `${paidHeadline} ${paidSubline}`
    : isTerminalOther
      ? `${pledgeStatusLabel(status)}. Trạng thái cam kết đã thay đổi. Đang cập nhật trang…`
      : effectiveWatch === "paused"
        ? `${pledgeStatusLabel(status)}. Trang đã ngừng tự kiểm tra.`
        : effectiveWatch === "signed_out"
          ? `${pledgeStatusLabel(status)}. Phiên đăng nhập đã hết.`
          : effectiveWatch === "lost"
            ? `${pledgeStatusLabel(status)}. Không còn xem được trạng thái cam kết này ở đây.`
            : hasRealtimeReconcile
              ? `${pledgeStatusLabel(status)}. Trang tự cập nhật dưới 60 giây khi tiền về.`
              : `${pledgeStatusLabel(status)}. Trang tự cập nhật khi khoản chuyển được đối soát qua sao kê.`

  const containerClass = isPaid
    ? "flex flex-wrap items-center gap-3 rounded-md bg-primary-soft px-4 py-4 sm:px-6 print:hidden"
    : "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-surface px-4 py-3 print:hidden"

  return (
    <div data-pledge-live-status className={containerClass}>
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </span>
      {isPaid ? (
        <>
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded bg-primary text-primary-fg"
            aria-hidden
          >
            <CheckIcon width={20} height={20} strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold text-fg">{paidHeadline}</p>
            <p className="text-sm text-fg">{paidSubline}</p>
          </div>
        </>
      ) : isTerminalOther ? (
        <>
          <ClockIcon width={20} height={20} className="shrink-0 text-muted" />
          <span className="font-semibold text-fg">{pledgeStatusLabel(status)}</span>
          <span className="text-fg">Trạng thái cam kết đã thay đổi. Đang cập nhật trang…</span>
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-2 font-semibold text-fg">
            {effectiveWatch === "watching" && canWatch ? (
              <span className="relative flex size-2.5" aria-hidden>
                <span className="absolute inline-flex size-full rounded bg-primary opacity-75 motion-safe:animate-pulse" />
                <span className="relative inline-flex size-2.5 rounded bg-primary" />
              </span>
            ) : (
              <ClockIcon width={20} height={20} className="shrink-0 text-muted" />
            )}
            {pledgeStatusLabel(status)}
          </span>

          {effectiveWatch === "watching" && canWatch && (
            <>
              {hasRealtimeReconcile ? (
                <>
                  <RealtimeReconcileBadge showInfoTip />
                  <span className="text-sm text-fg">Trang tự cập nhật dưới 60 giây khi tiền về.</span>
                </>
              ) : (
                <span className="inline-flex flex-wrap items-center gap-2 text-sm text-fg">
                  <span>Trang tự cập nhật khi khoản chuyển được đối soát qua sao kê.</span>
                  <InfoTip label="Giải thích thời gian đối soát sao kê">
                    Dự án này chưa liên kết đối soát tự động dưới 60 giây, nên Give cập nhật trạng thái khi sao kê ngân
                    hàng được nhập và đối chiếu (có thể mất vài ngày làm việc). Nếu bạn đã chuyển khoản, đừng chuyển
                    lại.
                  </InfoTip>
                </span>
              )}
            </>
          )}

          {effectiveWatch === "paused" && canWatch && (
            <>
              <span className="text-sm text-fg">Trang đã ngừng tự kiểm tra.</span>
              <button
                type="button"
                className={buttonClass({ variant: "secondary" })}
                onClick={() => {
                  resumeNow.current = true
                  setWatch("watching")
                }}
              >
                Kiểm tra lại
              </button>
            </>
          )}

          {effectiveWatch === "signed_out" && (
            <span className="text-sm text-fg">
              Phiên đăng nhập đã hết.{" "}
              <a
                href={`/auth/login?return_path=${encodeURIComponent(`/quan-ly/ung-ho/${code}`)}`}
                className="inline-flex min-h-11 items-center link"
              >
                Đăng nhập lại
              </a>{" "}
              để xem trạng thái.
            </span>
          )}

          {effectiveWatch === "lost" && (
            <span className="text-sm text-fg">Không còn xem được trạng thái cam kết này ở đây.</span>
          )}
        </>
      )}
    </div>
  )
}
