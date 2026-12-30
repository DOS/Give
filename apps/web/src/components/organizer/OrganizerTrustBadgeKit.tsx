"use client"

import { useId, useMemo, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { CheckBadgeIcon, ChevronDownIcon, ShieldIcon } from "@/components/ui/icons"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { buildOrganizerTrustBadgeKit, sanitizeTrustBadgeOrigin } from "@/lib/organizer-trust-badge"
import { cn } from "@/lib/utils"

const noSubscribe = () => () => {}

export interface OrganizerTrustBadgeKitProps {
  readonly handle: string | null | undefined
  readonly displayName?: string | null
  readonly isVerified?: boolean
  readonly origin?: string | null
  readonly className?: string
}

/**
 * Collapsed-by-default progressive-disclosure kit on `/quan-ly` providing
 * 1-click Decree-13-zero-PII snippets for Zalo/Facebook bio, email signature,
 * and an embeddable HTML trust badge linking to `/u/<handle>` &
 * `/u/<handle>/report` (Give v105C, DOS/Give#1437).
 *
 * Design & security invariants:
 * - Zero extra DB queries, zero network requests, $0 AI Gateway spend.
 * - Semantic design tokens only (zero raw Tailwind palette classes).
 * - Zero nested `.card .card` and zero `.btn-primary` (uses `min-h-11`
 *   secondary `CopyButton`s so the profile form retains the sole primary CTA).
 * - Native `<details>` + `<summary>` with zero headings inside `<summary>`
 *   (accessibility compliance for JAWS / TalkBack) and smooth disclosure cue.
 * - Preview anchor strictly sets `target="_blank" rel="noopener noreferrer"`,
 *   renders `CheckBadgeIcon` only when `isVerified` is true, and uses pure
 *   React text nodes (zero `dangerouslySetInnerHTML`).
 */
export function OrganizerTrustBadgeKit({
  handle,
  displayName,
  isVerified = false,
  origin,
  className,
}: OrganizerTrustBadgeKitProps) {
  const socialBioId = useId()
  const emailSignatureId = useId()
  const websiteHtmlId = useId()
  const websiteIframeId = useId()

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )

  const resolvedOrigin = useMemo(
    () => sanitizeTrustBadgeOrigin(resolveDisplayOrigin(origin, browserOrigin)),
    [origin, browserOrigin]
  )

  const kit = useMemo(
    () =>
      buildOrganizerTrustBadgeKit({
        handle,
        displayName,
        isVerified,
        origin: resolvedOrigin,
      }),
    [handle, displayName, isVerified, resolvedOrigin]
  )

  if (!kit) return null

  return (
    <details data-trust-badge-kit className={cn("group/trust-badge min-w-0 card", className)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-md px-4 py-4 text-left text-base font-semibold text-fg transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
            <ShieldIcon width={20} height={20} />
          </span>
          <span className="min-w-0">
            <span className="block break-words">Huy hiệu minh bạch Give.vn (Bio &amp; Website)</span>
            <span className="mt-0.5 block text-sm font-normal text-muted">
              Sao chép nhanh chữ ký minh bạch cho Zalo, Facebook, email và website, không chứa thông tin cá nhân.
            </span>
          </span>
        </span>
        <ChevronDownIcon
          width={20}
          height={20}
          className="shrink-0 text-muted transition-transform duration-150 group-open/trust-badge:rotate-180 motion-reduce:transition-none"
        />
      </summary>

      <div className="space-y-6 border-t border-border px-4 py-6 sm:px-6" data-trust-badge-kit-body>
        <div className="rounded-md bg-surface p-4" data-trust-badge-preview>
          <p className="text-sm font-medium text-muted">Xem trước huy hiệu gắn website</p>
          <div className="mt-3">
            <a
              href={kit.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 max-w-full items-center gap-2 rounded bg-primary-soft px-3 py-2 text-sm font-semibold text-primary transition-colors duration-150 hover:text-primary-hover hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none"
            >
              {kit.isVerified && <CheckBadgeIcon width={16} height={16} className="shrink-0" data-verified-icon />}
              <span className="min-w-0 break-words">{kit.badgeText}</span>
            </a>
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor={socialBioId} className="label">
            1. Bio ngắn Zalo / Facebook
          </label>
          <textarea
            id={socialBioId}
            readOnly
            rows={2}
            value={kit.socialBio}
            onFocus={(event) => event.currentTarget.select()}
            data-trust-badge-snippet="social-bio"
            className="field text-sm"
          />
          <div>
            <CopyButton
              value={kit.socialBio}
              label="Sao chép bio"
              name="bio ngắn Zalo và Facebook"
              className="min-h-11 max-sm:w-full"
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-6">
          <label htmlFor={emailSignatureId} className="label">
            2. Chữ ký Email / Hồ sơ
          </label>
          <textarea
            id={emailSignatureId}
            readOnly
            rows={2}
            value={kit.emailSignature}
            onFocus={(event) => event.currentTarget.select()}
            data-trust-badge-snippet="email-signature"
            className="field text-sm"
          />
          <div>
            <CopyButton
              value={kit.emailSignature}
              label="Sao chép chữ ký"
              name="chữ ký email và hồ sơ"
              className="min-h-11 max-sm:w-full"
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-6">
          <label htmlFor={websiteHtmlId} className="label">
            3. Mã HTML huy hiệu gắn website
          </label>
          <textarea
            id={websiteHtmlId}
            readOnly
            rows={4}
            value={kit.websiteHtml}
            onFocus={(event) => event.currentTarget.select()}
            data-trust-badge-snippet="website-html"
            className="field font-mono text-base"
          />
          <div>
            <CopyButton
              value={kit.websiteHtml}
              label="Sao chép mã HTML"
              name="mã HTML huy hiệu gắn website"
              className="min-h-11 max-sm:w-full"
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-6">
          <label htmlFor={websiteIframeId} className="label">
            4. Mã nhúng thẻ trực tiếp (iframe) cho website
          </label>
          <textarea
            id={websiteIframeId}
            readOnly
            rows={4}
            value={kit.websiteIframe}
            onFocus={(event) => event.currentTarget.select()}
            data-trust-badge-snippet="website-iframe"
            className="field font-mono text-base"
          />
          <div>
            <CopyButton
              value={kit.websiteIframe}
              label="Sao chép mã nhúng"
              name="mã nhúng thẻ trực tiếp cho website"
              className="min-h-11 max-sm:w-full"
            />
          </div>
        </div>
      </div>
    </details>
  )
}
