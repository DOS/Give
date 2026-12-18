"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState, type ReactNode, type SVGProps } from "react"

import { VerifiedReceiptCard } from "@/app/(public)/donations/[code]/VerifiedReceiptCard"
import { ThankYouCardButton } from "@/components/ThankYouCardButton"
import { buttonClass } from "@/components/ui/Button"
import { ClockIcon } from "@/components/ui/icons"
import {
  donationStatusLabel,
  nextDonationPollDelayMs,
  POLL_SLOW_INTERVAL_MS,
  POLL_WINDOW_MS,
  type ContributionStatus,
} from "@/lib/contributions"
import { buildDonationReceiptModel, isDonationReceiptEligible, type DonationReceiptInput } from "@/lib/donation-receipt"
import { formatVnd } from "@/lib/format"
import { SLUG_PATTERN } from "@/lib/slug"
import type { ThankYouCardInput } from "@/lib/viral-sharing"

/** Validates a relative public campaign statement href (`/chien-dich/<slug>/sao-ke[?...]`). */
function isSafePublicStatementHref(href: string | null | undefined): href is string {
  if (!href || !href.startsWith("/chien-dich/") || href.includes("//")) return false
  const [pathname] = href.split("?", 1)
  if (!pathname?.endsWith("/sao-ke")) return false
  const slug = pathname.slice("/chien-dich/".length, -"/sao-ke".length)
  return slug.length > 0 && slug.length <= 80 && SLUG_PATTERN.test(slug)
}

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

type Watch = "watching" | "paused" | "lost" | "signed_out"

/**
 * Live status watcher for `/donations/[code]` (DOS/Give#29): polls read-only
 * `GET /api/donations/[code]/status` every 5 seconds for the first 3 minutes
 * and then every 15 seconds for up to 30 minutes while `status === "awaiting_transfer"`.
 * Pauses while the tab is hidden (`document.hidden`), resumes immediately on
 * `visibilitychange` / `online`, and stops as soon as the status leaves
 * `awaiting_transfer`. Both signed-in donors and guests authenticate via
 * `httpOnly` cookies, so neither session JWTs nor status tokens reach client JS.
 *
 * The payment instructions (children) are shown only while the QR code is
 * still valid: once its 24 hours pass, or the donation turns `expired`, the
 * page shows `expiredNote` instead (the server stops sending them too).
 */
export function DonationStatus({
  code,
  initial,
  qrExpired: qrExpiredAtRender,
  qrMsLeft,
  expiredNote,
  thankYou,
  receipt,
  isRealtimeReconciled = false,
  publicStatementHref,
  children,
}: {
  code: string
  initial: ContributionStatus
  /** Decided by the server, so the browser's clock cannot bring an expired QR back. */
  qrExpired: boolean
  /** Milliseconds the QR had left when the server rendered the page. */
  qrMsLeft: number
  expiredNote: ReactNode
  /** Public campaign + non-PII card details shown once the donation is received (DOS/Give#313). */
  thankYou?: Omit<ThankYouCardInput, "referenceCode" | "amount"> | null
  /** Safe reconciliation receipt context unlocked strictly when status === "received" and received_amount > 0 (DOS/Give#395). */
  receipt?: Omit<DonationReceiptInput, "status" | "receivedAmount"> | null
  /** True only when Tingee realtime (<60s) auto-reconciliation is configured and active for this campaign (DOS/Give#924). */
  isRealtimeReconciled?: boolean
  /** Public campaign statement URL pre-filtered by donation reference code; omitted for non-public campaigns (DOS/Give#924). */
  publicStatementHref?: string | null
  children?: ReactNode
}) {
  const [status, setStatus] = useState(initial)
  const received = status.status === "received"
  // Late bank transfers still match after the 24h QR display expires (lib/contributions.ts),
  // so expired donations keep watching at the slow 15s cadence until received or 30m elapse.
  const canWatch = status.status === "awaiting_transfer" || status.status === "expired"
  const isExpiredStatus = status.status === "expired"
  const isExpiredRef = useRef(isExpiredStatus)
  const [issuedAt, setIssuedAt] = useState<string | null>(receipt?.issuedAt ?? null)
  const [watch, setWatch] = useState<Watch>(canWatch ? "watching" : "paused")
  const [qrExpired, setQrExpired] = useState(qrExpiredAtRender)
  const resumeNow = useRef(false)

  useEffect(() => {
    isExpiredRef.current = isExpiredStatus
  }, [isExpiredStatus])

  const check = useCallback(
    async (signal: AbortSignal): Promise<ContributionStatus | Watch | null> => {
      try {
        const response = await fetch(`/api/donations/${encodeURIComponent(code)}/status`, {
          cache: "no-store",
          credentials: "same-origin",
          signal,
        })
        if (response.status === 401) return "signed_out"
        if (response.status === 404) return "lost"
        if (!response.ok) return null
        return (await response.json()) as ContributionStatus
      } catch {
        // Offline for a moment or aborted on unmount: retry on the next round.
        return null
      }
    },
    [code]
  )

  // Visibility-aware adaptive polling (5s for first 3m, then 15s up to 30m;
  // expired donations poll at the slow 15s cadence so late transfers still flip live).
  // One request at a time; pauses while tab is hidden and resumes on return.
  useEffect(() => {
    if (watch !== "watching" || !canWatch) return
    const startedAt = Date.now()
    let stopped = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined

    const scheduleNext = (immediate: boolean, expired: boolean) => {
      clearTimeout(timer)
      timer = undefined
      if (stopped || inFlight || document.hidden) return
      const elapsed = Date.now() - startedAt
      if (!immediate && elapsed >= POLL_WINDOW_MS) {
        setWatch("paused")
        return
      }
      const delay = immediate ? 0 : expired ? POLL_SLOW_INTERVAL_MS : nextDonationPollDelayMs(elapsed)
      timer = setTimeout(() => {
        void round()
      }, delay)
    }

    const round = async () => {
      if (stopped || inFlight || document.hidden) return
      clearTimeout(timer)
      timer = undefined
      inFlight = true
      controller = new AbortController()
      const next = await check(controller.signal)
      inFlight = false
      if (stopped) return
      if (typeof next === "string") {
        setWatch(next)
        return
      }
      let nextExpired = isExpiredRef.current
      if (next) {
        setStatus(next)
        if (isDonationReceiptEligible({ status: next.status, receivedAmount: next.received_amount })) {
          setIssuedAt((prev) => prev ?? next.confirmed_at ?? new Date().toISOString())
        }
        if (next.status !== "awaiting_transfer" && next.status !== "expired") return
        nextExpired = next.status === "expired"
        isExpiredRef.current = nextExpired
      }
      if (Date.now() - startedAt >= POLL_WINDOW_MS) {
        setWatch("paused")
        return
      }
      if (!document.hidden) scheduleNext(false, nextExpired)
    }

    const onVisibilityChange = () => {
      if (stopped) return
      if (document.hidden) {
        clearTimeout(timer)
        timer = undefined
        return
      }
      if (!inFlight) {
        clearTimeout(timer)
        timer = undefined
        void round()
      }
    }

    const onOnline = () => {
      if (stopped || document.hidden || inFlight) return
      clearTimeout(timer)
      timer = undefined
      void round()
    }

    document.addEventListener("visibilitychange", onVisibilityChange)
    window.addEventListener("online", onOnline)

    const shouldRunNow = resumeNow.current
    resumeNow.current = false
    if (!document.hidden) {
      scheduleNext(shouldRunNow, isExpiredRef.current)
    }

    return () => {
      stopped = true
      clearTimeout(timer)
      controller?.abort()
      document.removeEventListener("visibilitychange", onVisibilityChange)
      window.removeEventListener("online", onOnline)
    }
  }, [watch, canWatch, check])

  // Counted from the server's figure, not the browser's clock.
  useEffect(() => {
    if (qrExpired) return
    const timer = setTimeout(() => setQrExpired(true), Math.min(qrMsLeft, 2 ** 31 - 1))
    return () => clearTimeout(timer)
  }, [qrMsLeft, qrExpired])

  const normalizedReceivedAmount = Number(status.received_amount)
  const hasPositiveReceivedAmount = Number.isSafeInteger(normalizedReceivedAmount) && normalizedReceivedAmount > 0
  const receiptModel = receipt
    ? buildDonationReceiptModel({
        ...receipt,
        status: status.status,
        receivedAmount: status.received_amount,
        issuedAt,
      })
    : null

  const showInstructions = !received && !qrExpired && status.status !== "expired"
  const safePublicStatementHref = isSafePublicStatementHref(publicStatementHref) ? publicStatementHref : null
  const statusBannerClass = received
    ? receiptModel
      ? "flex flex-col items-center rounded-md bg-primary-soft px-4 py-12 text-center sm:px-6 print:hidden"
      : "flex flex-col items-center rounded-md bg-primary-soft px-4 py-12 text-center sm:px-6"
    : "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-surface px-4 py-3"

  return (
    <div className={received ? "space-y-6 print:space-y-0" : "space-y-6"}>
      <div role="status" aria-live="polite" aria-atomic="true" className={statusBannerClass}>
        {received ? (
          <>
            <span
              className="flex size-12 items-center justify-center rounded-md bg-primary text-primary-fg"
              aria-hidden
            >
              <CheckIcon width={24} height={24} strokeWidth={2} />
            </span>
            <p className="mt-4 text-h2 text-fg">
              Đã nhận {formatVnd(Number.isFinite(normalizedReceivedAmount) ? normalizedReceivedAmount : 0)}. Cảm ơn bạn!
            </p>
            <p className="mt-2 max-w-[68ch] text-fg">
              Đã nhận khoản ủng hộ của bạn. Tiền đã vào tài khoản nhận của chiến dịch.
            </p>
            {((thankYou && hasPositiveReceivedAmount) || safePublicStatementHref) && (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3 print:hidden">
                {thankYou && hasPositiveReceivedAmount && (
                  <ThankYouCardButton
                    card={{
                      ...thankYou,
                      referenceCode: code,
                      amount: normalizedReceivedAmount,
                    }}
                  />
                )}
                {safePublicStatementHref && (
                  <Link
                    href={safePublicStatementHref}
                    className={buttonClass({ variant: "secondary", className: "min-h-11 print:hidden" })}
                  >
                    Xem trên sao kê công khai →
                  </Link>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-2 font-semibold text-fg">
              {watch === "watching" && canWatch && showInstructions ? (
                <span className="relative flex size-2.5" aria-hidden>
                  <span className="absolute inline-flex size-full rounded bg-primary opacity-75 motion-safe:animate-pulse" />
                  <span className="relative inline-flex size-2.5 rounded bg-primary" />
                </span>
              ) : (
                <ClockIcon width={20} height={20} className="text-muted" />
              )}
              {showInstructions ? donationStatusLabel(status.status) : donationStatusLabel("expired")}
            </span>
            {watch === "watching" && canWatch && (
              <span className="text-fg">
                {isRealtimeReconciled
                  ? "Trang tự cập nhật và xác nhận tự động trong <60 giây khi bạn chuyển khoản đúng mã."
                  : "Trang tự cập nhật khi tiền về và người tổ chức nhập sao kê ngân hàng để đối soát tự động."}
              </span>
            )}
            {watch === "paused" && canWatch && (
              <>
                <span className="text-fg">Trang đã ngừng tự kiểm tra.</span>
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
            {watch === "signed_out" && (
              <span className="text-fg">
                Phiên đăng nhập đã hết.{" "}
                <a href={`/auth/login?return_path=${encodeURIComponent(`/donations/${code}`)}`} className="link">
                  Đăng nhập lại
                </a>{" "}
                để xem trạng thái.
              </span>
            )}
            {watch === "lost" && <span className="text-fg">Không còn xem được trạng thái khoản này ở đây.</span>}
          </>
        )}
      </div>
      {received
        ? receiptModel && <VerifiedReceiptCard receipt={receiptModel} />
        : showInstructions
          ? children
          : expiredNote}
    </div>
  )
}
