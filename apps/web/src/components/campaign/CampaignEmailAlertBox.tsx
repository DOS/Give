"use client"

import clsx from "clsx"
import { useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent } from "react"

import type { CampaignEmailAlertActionState } from "@/app/chien-dich/[slug]/email-alert-actions"
import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { BellIcon, CheckIcon, ClockIcon, ShareIcon } from "@/components/ui/icons"
import { Input } from "@/components/ui/Input"
import {
  buildPrelaunchInviteSharePayload,
  CONFIRM_TTL_HOURS,
  formatPrelaunchCountdownLabel,
  INVALID_EMAIL_MESSAGE,
  isSafeCampaignSlug,
  isValidSubscriberEmail,
  SUBSCRIBE_TEMP_ERROR_MESSAGE,
} from "@/lib/campaign-email-alerts"

export interface CampaignEmailAlertBoxProps {
  /** `"prelaunch"` embeds inside the Sắp ra mắt card; `"live"` renders as its own sidebar card. */
  variant: "prelaunch" | "live"
  /** Server action bound to the target campaign ID. */
  action: (state: CampaignEmailAlertActionState, formData: FormData) => Promise<CampaignEmailAlertActionState>
  /** ISO launch timestamp (`campaign.starts_at`) for the server-consistent pre-launch countdown. */
  startsAt?: string | null
  /** Server epoch milliseconds (`now.getTime()`) passed from RSC to prevent hydration drift. */
  nowMs?: number
  /** Public campaign title used in the 1-click pre-launch invite share message. */
  campaignTitle?: string
  /** Public campaign slug used in the 1-click pre-launch invite share URL. */
  campaignSlug?: string
  /** Canonical public site origin (defaults to `https://give.vn`). */
  origin?: string
  /** Optional custom heading override (e.g. Early Bird VIP pre-launch panel). */
  heading?: string
  /** Optional custom description override. */
  description?: string
  /** Optional custom submit button label override. */
  submitLabel?: string
  /** Optional submit button emphasis (`"secondary"` by default). */
  submitVariant?: "primary" | "secondary"
  /** Hide the internal countdown badge when the parent panel already shows a live countdown. */
  hideCountdownBadge?: boolean
  /** Hide the pre-launch invite share button when the parent panel already provides sharing. */
  hideInviteShare?: boolean
  className?: string
}

const INITIAL_STATE: CampaignEmailAlertActionState = { status: "idle" }
const SHARE_FEEDBACK_RESET_MS = 3_000

interface ShareFeedbackState {
  kind: "shared" | "copied" | "error"
  message: string
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  )
}

const PRIVACY_INFO = (
  <div className="space-y-1.5">
    <p>
      Give chỉ dùng địa chỉ email này để gửi thông báo cho đúng chiến dịch bạn đăng ký, không chia sẻ cho bên thứ ba.
    </p>
    <p>
      Bạn có thể hủy nhận email bất cứ lúc nào qua liên kết hủy đăng ký trong mỗi thư. Email chưa xác nhận tự xóa sau 7
      ngày kể từ khi liên kết xác nhận (hiệu lực {CONFIRM_TTL_HOURS} giờ) hết hạn; email đã hủy tự xóa sau 30 ngày;
      email đã xác nhận được lưu cho đến khi bạn hủy nhận hoặc yêu cầu xóa.
    </p>
  </div>
)

/**
 * Zero-login double opt-in email alert subscription box for `/chien-dich/[slug]`
 * (DOS/Give#1178, enhanced in DOS/Give#1426 with server-computed pre-launch
 * countdown badge and 1-click Zalo/Facebook invite share kit). Uses semantic
 * tokens only, keeps Decree 13 privacy details inside `<InfoTip>` (zero text
 * wall), and follows post-interaction validation with synchronized
 * `aria-invalid` / `aria-describedby` and focus management.
 */
export function CampaignEmailAlertBox({
  variant,
  action,
  startsAt,
  nowMs,
  campaignTitle,
  campaignSlug,
  origin,
  heading,
  description,
  submitLabel,
  submitVariant = "secondary",
  hideCountdownBadge = false,
  hideInviteShare = false,
  className,
}: CampaignEmailAlertBoxProps) {
  const [serverState, setServerState] = useState<CampaignEmailAlertActionState>(INITIAL_STATE)
  const [isPending, startTransition] = useTransition()
  const [email, setEmail] = useState("")
  const [clientError, setClientError] = useState<string | null>(null)
  const [sharePending, setSharePending] = useState(false)
  const [shareFeedback, setShareFeedback] = useState<ShareFeedbackState | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const shouldFocusInputRef = useRef(false)
  const shareInFlightRef = useRef(false)
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastShareAnnouncementRef = useRef("")
  const mountedRef = useRef(true)
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "")
  const headingId = `campaign-email-alert-heading-${rawId}`
  const inputId = `campaign-email-alert-input-${rawId}`
  const honeypotId = `campaign-email-alert-site-${rawId}`

  const isPrelaunch = variant === "prelaunch"
  const showingSuccess = serverState.status === "success"
  const activeError = clientError ?? (serverState.status === "error" ? serverState.message : null)
  const hasServerClock = typeof nowMs === "number" && Number.isFinite(nowMs)
  const countdownLabel =
    isPrelaunch && hasServerClock && !hideCountdownBadge ? formatPrelaunchCountdownLabel(startsAt, nowMs) : null
  const invitePayload = useMemo(() => {
    if (!isPrelaunch || hideInviteShare || !isSafeCampaignSlug(campaignSlug)) return null
    return buildPrelaunchInviteSharePayload({
      campaignTitle: campaignTitle ?? "",
      campaignSlug,
      startsAt: hasServerClock ? startsAt : null,
      now: hasServerClock ? nowMs : undefined,
      origin,
    })
  }, [isPrelaunch, hideInviteShare, campaignTitle, campaignSlug, startsAt, hasServerClock, nowMs, origin])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (shareTimerRef.current !== null) {
        clearTimeout(shareTimerRef.current)
        shareTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!showingSuccess && shouldFocusInputRef.current) {
      shouldFocusInputRef.current = false
      inputRef.current?.focus()
    }
  }, [showingSuccess])

  function handleBlur() {
    if (email.trim().length === 0) return
    if (!isValidSubscriberEmail(email)) {
      setClientError(INVALID_EMAIL_MESSAGE)
    } else {
      setClientError(null)
    }
  }

  function handleChange(nextValue: string) {
    setEmail(nextValue)
    if (clientError && isValidSubscriberEmail(nextValue)) {
      setClientError(null)
    }
    if (serverState.status === "error") {
      setServerState(INITIAL_STATE)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isPending) return
    if (!isValidSubscriberEmail(email)) {
      setClientError(INVALID_EMAIL_MESSAGE)
      inputRef.current?.focus()
      return
    }
    setClientError(null)
    const formData = new FormData(event.currentTarget)
    formData.set("email", email)
    startTransition(async () => {
      try {
        const nextState = await action(serverState, formData)
        setServerState(nextState)
      } catch {
        setServerState({ status: "error", message: SUBSCRIBE_TEMP_ERROR_MESSAGE })
      }
    })
  }

  function handleResetForAnotherEmail() {
    shouldFocusInputRef.current = true
    setEmail("")
    setClientError(null)
    setServerState(INITIAL_STATE)
  }

  async function handleInviteShare() {
    if (!invitePayload || shareInFlightRef.current) return
    shareInFlightRef.current = true
    setSharePending(true)
    if (shareTimerRef.current !== null) {
      clearTimeout(shareTimerRef.current)
      shareTimerRef.current = null
    }

    const announce = (kind: ShareFeedbackState["kind"], baseMessage: string) => {
      if (!mountedRef.current) return
      const message = baseMessage === lastShareAnnouncementRef.current ? `${baseMessage}\u00A0` : baseMessage
      lastShareAnnouncementRef.current = message
      setShareFeedback({ kind, message })
      shareTimerRef.current = setTimeout(() => {
        shareTimerRef.current = null
        if (mountedRef.current) setShareFeedback(null)
      }, SHARE_FEEDBACK_RESET_MS)
    }

    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
          await navigator.share({
            title: invitePayload.title,
            text: invitePayload.text,
            url: invitePayload.url,
          })
          announce("shared", "Đã mở chia sẻ lời mời đặt lịch.")
          return
        } catch (error) {
          if (isAbortError(error)) {
            if (mountedRef.current) setShareFeedback(null)
            return
          }
          // Non-abort Web Share error: fall back cleanly to Async Clipboard.
        }
      }

      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        try {
          await navigator.clipboard.writeText(invitePayload.clipboardText)
          announce("copied", "Đã sao chép lời mời để dán vào Zalo hoặc Facebook.")
          return
        } catch {
          // Fall through to error status.
        }
      }

      announce("error", "Không sao chép được lời mời. Hãy thử lại hoặc dùng nút Chia sẻ ở trên.")
    } finally {
      shareInFlightRef.current = false
      if (mountedRef.current) setSharePending(false)
    }
  }

  const wrapperClass = isPrelaunch
    ? clsx("mt-5 border-t border-border pt-4", className)
    : clsx("min-w-0 card p-4 sm:p-5 print:hidden", className)

  const shareSucceeded = shareFeedback?.kind === "copied" || shareFeedback?.kind === "shared"

  return (
    <section
      data-slot="campaign-email-alert-box"
      data-variant={variant}
      aria-labelledby={headingId}
      className={wrapperClass}
    >
      {countdownLabel && (
        <div className="mb-2.5">
          <Badge
            tone="brand"
            size="sm"
            wrap
            icon={<ClockIcon width={14} height={14} className="shrink-0" />}
            data-slot="prelaunch-countdown-badge"
            className="tabular-nums"
          >
            {countdownLabel}
          </Badge>
        </div>
      )}

      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 text-primary" aria-hidden="true">
          <BellIcon width={18} height={18} />
        </span>
        <div className="min-w-0">
          <h2 id={headingId} className="text-sm font-semibold text-fg">
            {heading ??
              (isPrelaunch ? "Nhận email khi mở gây quỹ (không cần tài khoản)" : "Nhận cập nhật chiến dịch qua email")}
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            {description ??
              (isPrelaunch
                ? "Báo ngay khi chiến dịch mở nhận ủng hộ và khi có cập nhật giải ngân."
                : "Không cần đăng nhập. Nhận tin khi có cập nhật mới hoặc báo cáo tổng kết.")}
          </p>
        </div>
      </div>

      {showingSuccess ? (
        <div
          role="status"
          aria-live="polite"
          data-slot="campaign-email-alert-success"
          className="mt-3 rounded-md bg-primary-soft p-3 text-sm text-fg"
        >
          <p className="flex items-start gap-2">
            <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
            <span>{serverState.message}</span>
          </p>
          <button
            type="button"
            onClick={handleResetForAnotherEmail}
            className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Đăng ký bằng email khác
          </button>
        </div>
      ) : (
        <form method="post" noValidate onSubmit={handleSubmit} aria-labelledby={headingId} className="mt-3 space-y-3">
          {/* Honeypot field: visually & programmatically hidden from visitors and screen readers. */}
          <div className="sr-only" aria-hidden="true">
            <label htmlFor={honeypotId}>Trang web</label>
            <input id={honeypotId} name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
          </div>

          <Field
            htmlFor={inputId}
            label="Email nhận thông báo"
            info={PRIVACY_INFO}
            infoLabel="Quyền riêng tư và cách hoạt động của email thông báo"
            error={activeError}
          >
            <Input
              ref={inputRef}
              id={inputId}
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="send"
              placeholder="ban@example.com"
              value={email}
              onChange={(event) => handleChange(event.target.value)}
              onBlur={handleBlur}
              aria-invalid={activeError ? true : false}
            />
          </Field>

          <Button type="submit" variant={submitVariant} full disabled={isPending}>
            {isPending
              ? "Đang gửi liên kết xác nhận…"
              : (submitLabel ?? (isPrelaunch ? "Đăng ký nhận email khi mở" : "Nhận thông báo qua email"))}
          </Button>
        </form>
      )}

      {invitePayload && (
        <div className="mt-3 border-t border-border pt-3 print:hidden">
          <Button
            type="button"
            variant="ghost"
            full
            disabled={sharePending}
            onClick={handleInviteShare}
            data-slot="prelaunch-invite-share-button"
            data-copied={shareSucceeded ? "" : undefined}
            data-failed={shareFeedback?.kind === "error" ? "" : undefined}
            className="min-h-11 border border-border py-2 text-center text-sm whitespace-normal"
          >
            {shareSucceeded ? (
              <CheckIcon width={16} height={16} className="shrink-0 text-primary" />
            ) : (
              <ShareIcon width={16} height={16} className="shrink-0" />
            )}
            <span>Mời bạn bè đặt lịch nhận thông báo</span>
          </Button>
          <p
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-slot="prelaunch-invite-share-status"
            className={clsx(
              "mt-1.5 text-center text-xs break-words transition-opacity duration-150 motion-reduce:transition-none",
              shareFeedback ? "opacity-100" : "sr-only opacity-0",
              shareFeedback?.kind === "error" ? "text-danger" : "text-muted"
            )}
          >
            {shareFeedback?.message ?? ""}
          </p>
        </div>
      )}
    </section>
  )
}
