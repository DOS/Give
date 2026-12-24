"use client"

import Link from "next/link"
import { startTransition, useActionState, useState, useSyncExternalStore } from "react"

import { VerificationBadge } from "@/components/badges"
import { ContactText } from "@/components/ContactText"
import { CopyButton } from "@/components/CopyButton"
import { OrganizerAvatar } from "@/components/OrganizerAvatar"
import { Badge } from "@/components/ui/Badge"
import { Callout } from "@/components/ui/Callout"
import { InfoTip } from "@/components/ui/InfoTip"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import type { OrganizerKind, VerificationStatus } from "@/lib/campaigns"
import type { ActionResult } from "@/lib/errors"
import {
  isNavigableOrganizerHandle,
  normalizeOrganizerHandle,
  ORGANIZER_BIO_MAX,
  ORGANIZER_HANDLE_MAX,
  organizerProfileHref,
  validateOrganizerHandle,
} from "@/lib/organizer-handle"
import { ORGANIZER_KIND_LABELS } from "@/lib/organizer-profile"

import { detectTextPiiKinds } from "./chien-dich/[id]/giai-ngan/DisbursementExplainAssist"

type FormAction = (state: ActionResult, formData: FormData) => Promise<ActionResult>

const noSubscribe = () => () => {}

function useResolvedProfileOrigin(configuredOrigin?: string): string {
  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )
  return resolveDisplayOrigin(configuredOrigin, browserOrigin) ?? "https://give.vn"
}

function resolveDisplayHost(resolvedOrigin: string): string {
  try {
    const parsed = new URL(resolvedOrigin)
    const hostname = parsed.hostname.toLowerCase()
    if (!hostname || hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost")) {
      return "give.vn"
    }
    return parsed.host || "give.vn"
  } catch {
    return "give.vn"
  }
}

/**
 * 1-tap share link copy button for `/quan-ly` (DOS/Give#1228).
 * Resolves the active origin via `resolveDisplayOrigin` so beta/staging
 * deployments never copy a `*.vercel.app` alias or mismatched origin.
 */
export function CopyPublicProfileButton({ publicHref, origin }: { publicHref: string; origin?: string }) {
  const resolvedOrigin = useResolvedProfileOrigin(origin)
  return (
    <CopyButton
      value={`${resolvedOrigin}${publicHref}`}
      label="Sao chép liên kết"
      name="đường dẫn hồ sơ công khai"
      className="min-h-11"
    />
  )
}

function PublicProfileCardPreview({
  displayName,
  organizerKind,
  verificationStatus,
  normalizedHandle,
  isHandleValid,
  bio,
  displayHost,
}: {
  displayName?: string
  organizerKind?: OrganizerKind
  verificationStatus?: VerificationStatus
  normalizedHandle: string
  isHandleValid: boolean
  bio: string
  displayHost: string
}) {
  const previewName = displayName?.trim() || "Người tổ chức"
  const trimmedBio = bio.replace(/\r\n?/g, "\n").trim()

  return (
    <div data-public-profile-preview className="rounded-md bg-surface p-4 sm:p-6">
      <p className="text-sm font-medium text-muted">Xem trước thẻ hồ sơ công khai</p>
      <div className="mt-3 flex min-w-0 items-start gap-4">
        <OrganizerAvatar displayName={previewName} avatarUrl={null} size="md" />
        <div className="min-w-0 flex-1">
          {(verificationStatus || organizerKind) && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {verificationStatus && <VerificationBadge status={verificationStatus} />}
              {organizerKind && (
                <Badge tone="neutral" className="bg-bg">
                  {ORGANIZER_KIND_LABELS[organizerKind]}
                </Badge>
              )}
            </div>
          )}
          <p className="font-semibold break-words text-fg">{previewName}</p>
          <p className="mt-1 text-sm break-all text-muted">
            {normalizedHandle === "" ? (
              `Chưa đặt đường dẫn công khai (${displayHost}/u/…)`
            ) : isHandleValid ? (
              <>
                @{normalizedHandle} · {displayHost}/u/{normalizedHandle}
              </>
            ) : (
              "Đường dẫn chưa hợp lệ — điều chỉnh để mở trang công khai."
            )}
          </p>
          <p
            className={
              trimmedBio
                ? "mt-3 max-w-[68ch] text-sm break-words whitespace-pre-line text-fg"
                : "mt-3 text-sm text-muted"
            }
          >
            {trimmedBio || "Chưa có phần giới thiệu ngắn."}
          </p>
        </div>
      </div>
    </div>
  )
}

/**
 * Organizer public profile editor for `/quan-ly` (DOS/Give#251, #1228).
 *
 * Shows a live `/u/<handle>` public card preview, client-side format/reserved
 * handle validation matching `give.organizers_validate_handle`, and a
 * browser-local non-blocking Decree 13 PII advisory on the public bio field.
 */
export function PublicProfileForm({
  initialHandle,
  initialBio,
  action,
  displayName,
  organizerKind,
  verificationStatus,
  origin,
}: {
  initialHandle: string | null
  initialBio: string | null
  action: FormAction
  displayName?: string
  organizerKind?: OrganizerKind
  verificationStatus?: VerificationStatus
  origin?: string
}) {
  const [state, formAction, pending] = useActionState(action, null)
  const [handleInput, setHandleInput] = useState(initialHandle ?? "")
  const [bioInput, setBioInput] = useState(initialBio ?? "")
  const [syncedHandle, setSyncedHandle] = useState(initialHandle)
  const [syncedBio, setSyncedBio] = useState(initialBio)

  if (syncedHandle !== initialHandle) {
    setSyncedHandle(initialHandle)
    setHandleInput(initialHandle ?? "")
  }
  if (syncedBio !== initialBio) {
    setSyncedBio(initialBio)
    setBioInput(initialBio ?? "")
  }

  const normalizedHandle = normalizeOrganizerHandle(handleInput)
  const handleCheck = validateOrganizerHandle(handleInput)
  const bioLength = bioInput.replace(/\r\n?/g, "\n").trim().length
  const savedHref = isNavigableOrganizerHandle(initialHandle) ? organizerProfileHref(initialHandle) : null
  const displayHost = resolveDisplayHost(useResolvedProfileOrigin(origin))
  const showBioPiiWarning = detectTextPiiKinds(bioInput).length > 0

  return (
    <form
      action={formAction}
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault()
        if (pending) return
        const submitter = (event.nativeEvent as SubmitEvent).submitter
        const formData = new FormData(event.currentTarget, submitter)
        startTransition(() => formAction(formData))
      }}
    >
      <PublicProfileCardPreview
        displayName={displayName}
        organizerKind={organizerKind}
        verificationStatus={verificationStatus}
        normalizedHandle={normalizedHandle}
        isHandleValid={handleCheck.ok}
        bio={bioInput}
        displayHost={displayHost}
      />

      <div>
        <label htmlFor="handle" className="label">
          Đường dẫn hồ sơ công khai
        </label>
        <input
          id="handle"
          name="handle"
          type="text"
          className="field"
          value={handleInput}
          onChange={(event) => setHandleInput(event.target.value)}
          maxLength={ORGANIZER_HANDLE_MAX}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="vi-du-quy-hoc-bong"
          aria-invalid={normalizedHandle !== "" && !handleCheck.ok}
          aria-describedby="handle_hint"
        />
        <p
          id="handle_hint"
          className={normalizedHandle !== "" && !handleCheck.ok ? "mt-2 text-sm text-danger" : "hint"}
        >
          {normalizedHandle === "" ? (
            "Để trống nếu chưa muốn mở trang công khai. Gồm 3–40 ký tự chữ thường (a-z), số (0-9) và dấu gạch ngang ở giữa."
          ) : handleCheck.ok ? (
            <span className="break-all">
              Xem trước đường dẫn:{" "}
              <span className="font-medium text-fg">
                {displayHost}/u/{normalizedHandle}
              </span>
            </span>
          ) : (
            handleCheck.message
          )}
        </p>
        {savedHref && initialHandle && (
          <p className="mt-2 text-sm break-all text-muted">
            Trang công khai hiện tại:{" "}
            <Link href={savedHref} className="link">
              {displayHost}/u/{initialHandle}
            </Link>
          </p>
        )}
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-4">
          <label htmlFor="bio" className="label">
            Giới thiệu ngắn
          </label>
          <span className="text-sm text-muted tabular-nums">
            {bioLength}/{ORGANIZER_BIO_MAX}
          </span>
        </div>
        <textarea
          id="bio"
          name="bio"
          rows={4}
          maxLength={ORGANIZER_BIO_MAX}
          className="field resize-y"
          value={bioInput}
          onChange={(event) => setBioInput(event.target.value)}
          placeholder="Chia sẻ ngắn gọn về bạn hoặc tổ chức và mục đích gây quỹ…"
          aria-describedby={showBioPiiWarning ? "bio_hint bio_pii_warning" : "bio_hint"}
        />
        <p id="bio_hint" className="hint">
          Hiển thị công khai trên trang hồ sơ của bạn (tối đa {ORGANIZER_BIO_MAX} ký tự).
        </p>
        {showBioPiiWarning && (
          <Callout
            tone="warning"
            role="alert"
            id="bio_pii_warning"
            title="Phát hiện thông tin cá nhân nhạy cảm (Nghị định 13)"
            className="mt-3 text-sm"
          >
            <p className="max-w-[68ch]">
              Phần giới thiệu hiển thị công khai — hãy cân nhắc xóa số điện thoại, CCCD, số tài khoản hoặc email cá nhân
              để bảo vệ quyền riêng tư theo Nghị định 13/2023/NĐ-CP. Bạn vẫn có thể lưu nếu đây là thông tin liên hệ
              công khai.
            </p>
          </Callout>
        )}
      </div>

      <div className="flex items-center gap-1.5 text-sm text-muted">
        <p className="max-w-[68ch]">Cập nhật đường dẫn và phần giới thiệu không làm mất trạng thái xác minh.</p>
        <InfoTip label="Quyền riêng tư và trạng thái xác minh hồ sơ">
          Tên pháp lý, số điện thoại và tài khoản nhận tiền không bao giờ hiển thị công khai. Thay đổi đường dẫn hoặc
          phần giới thiệu chỉ cập nhật trang hồ sơ công khai và giữ nguyên trạng thái xác minh hiện tại.
        </InfoTip>
      </div>

      <button type="submit" className="btn-primary" disabled={pending}>
        {pending ? "Đang xử lý…" : "Lưu hồ sơ công khai"}
      </button>

      {state?.message && (
        <p role={state.ok ? "status" : "alert"} className={`mt-2 text-sm ${state.ok ? "text-primary" : "text-danger"}`}>
          <ContactText text={state.message} />
        </p>
      )}
    </form>
  )
}
