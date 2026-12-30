"use client"

import clsx from "clsx"
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react"

import type { CampaignEmailAlertActionState } from "@/app/chien-dich/[slug]/email-alert-actions"
import { Button } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { BellIcon, CheckIcon } from "@/components/ui/icons"
import { Input } from "@/components/ui/Input"
import {
  INVALID_EMAIL_MESSAGE,
  isValidSubscriberEmail,
  SUBSCRIBE_TEMP_ERROR_MESSAGE,
} from "@/lib/campaign-email-alerts"

export interface CampaignEmailAlertBoxProps {
  /** `"prelaunch"` embeds inside the Sắp ra mắt card; `"live"` renders as its own sidebar card. */
  variant: "prelaunch" | "live"
  /** Server action bound to the target campaign ID. */
  action: (state: CampaignEmailAlertActionState, formData: FormData) => Promise<CampaignEmailAlertActionState>
  className?: string
}

const INITIAL_STATE: CampaignEmailAlertActionState = { status: "idle" }

const PRIVACY_INFO = (
  <div className="space-y-1.5">
    <p>
      Give chỉ dùng địa chỉ email này để gửi thông báo cho đúng chiến dịch bạn đăng ký, không chia sẻ cho bên thứ ba.
    </p>
    <p>
      Liên kết xác nhận có hiệu lực 48 giờ. Bạn có thể hủy nhận email bất cứ lúc nào bằng 1 cú nhấp chuột; email chưa
      xác nhận tự xóa sau 7 ngày, email đã hủy tự xóa sau 30 ngày.
    </p>
  </div>
)

/**
 * Zero-login double opt-in email alert subscription box for `/chien-dich/[slug]`
 * (DOS/Give#1178). Uses semantic tokens only, keeps Decree 13 privacy details
 * inside `<InfoTip>` (zero text wall), and follows post-interaction validation
 * with synchronized `aria-invalid` / `aria-describedby` and focus management.
 */
export function CampaignEmailAlertBox({ variant, action, className }: CampaignEmailAlertBoxProps) {
  const [serverState, setServerState] = useState<CampaignEmailAlertActionState>(INITIAL_STATE)
  const [isPending, startTransition] = useTransition()
  const [email, setEmail] = useState("")
  const [clientError, setClientError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const shouldFocusInputRef = useRef(false)
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "")
  const headingId = `campaign-email-alert-heading-${rawId}`
  const inputId = `campaign-email-alert-input-${rawId}`
  const honeypotId = `campaign-email-alert-site-${rawId}`

  const isPrelaunch = variant === "prelaunch"
  const showingSuccess = serverState.status === "success"
  const activeError = clientError ?? (serverState.status === "error" ? serverState.message : null)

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

  const wrapperClass = isPrelaunch
    ? clsx("mt-5 border-t border-border pt-4", className)
    : clsx("min-w-0 card p-4 sm:p-5 print:hidden", className)

  return (
    <section
      data-slot="campaign-email-alert-box"
      data-variant={variant}
      aria-labelledby={headingId}
      className={wrapperClass}
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 text-primary" aria-hidden="true">
          <BellIcon width={18} height={18} />
        </span>
        <div className="min-w-0">
          <h2 id={headingId} className="text-sm font-semibold text-fg">
            {isPrelaunch ? "Nhận email khi mở gây quỹ (không cần tài khoản)" : "Nhận cập nhật chiến dịch qua email"}
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            {isPrelaunch
              ? "Báo ngay khi chiến dịch mở nhận ủng hộ và khi có cập nhật giải ngân."
              : "Không cần đăng nhập — nhận tin khi có cập nhật mới hoặc báo cáo tổng kết."}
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

          <Button type="submit" variant="secondary" full disabled={isPending}>
            {isPending
              ? "Đang gửi liên kết xác nhận…"
              : isPrelaunch
                ? "Đăng ký nhận email khi mở"
                : "Nhận thông báo qua email"}
          </Button>
        </form>
      )}
    </section>
  )
}
