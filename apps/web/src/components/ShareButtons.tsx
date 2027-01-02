"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import { LazyTransparencyProofCardButton } from "@/components/campaign/LazyTransparencyProofCardButton"
import { CopyButton } from "@/components/CopyButton"
import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, LinkIcon, ShareIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { normalizeGaPathname, recordGaPublicEvent, type GaShareSurface } from "@/lib/analytics/ga4"
import { trackShareClick } from "@/lib/analytics-client"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildCampaignShareCaption,
  CAMPAIGN_SHARE_CAPTION_COPY_LABEL,
  CAMPAIGN_SHARE_CAPTION_TOAST_LABEL,
  type CampaignShareCaptionInput,
} from "@/lib/campaign-share-caption"
import {
  buildOrganizerShareCaption,
  ORGANIZER_PROFILE_SHARE_CAPTION_COPY_LABEL,
  ORGANIZER_PROFILE_SHARE_CAPTION_TOAST_LABEL,
  ORGANIZER_REPORT_SHARE_CAPTION_COPY_LABEL,
  ORGANIZER_REPORT_SHARE_CAPTION_TOAST_LABEL,
  type OrganizerShareCaptionInput,
} from "@/lib/organizer-share-caption"
import {
  buildPlatformTransparencyShareCaption,
  PLATFORM_TRANSPARENCY_SHARE_COPY_LABEL,
  PLATFORM_TRANSPARENCY_SHARE_TOAST_LABEL,
  type PlatformTransparencyShareCaptionInput,
} from "@/lib/platform-transparency-share"
import {
  buildStatementShareCaption,
  DOSSIER_SHARE_CAPTION_COPY_LABEL,
  DOSSIER_SHARE_CAPTION_TOAST_LABEL,
  STATEMENT_SHARE_CAPTION_COPY_LABEL,
  STATEMENT_SHARE_CAPTION_TOAST_LABEL,
  type StatementShareCaptionInput,
} from "@/lib/statement-share-caption"
import type { TransparencyProofCardInput } from "@/lib/transparency-proof-card"
import { cn } from "@/lib/utils"

const noSubscribe = () => () => {}

/**
 * Infers an allowlisted, zero-PII GA4 share surface enum from a public route path
 * without ever transmitting campaign slugs, query strings, or titles (DOS/Give#769).
 */
export function inferShareSurface(path: string): GaShareSurface {
  const clean = normalizeGaPathname(path) ?? ""
  if (clean === "/kiem-tra-sao-ke" || clean.startsWith("/kiem-tra-sao-ke/")) {
    return "statement_checker"
  }
  if (/^\/chien-dich\/[^/]+\/bao-cao(?:\/|$)/.test(clean)) {
    return "report"
  }
  if (clean.startsWith("/chien-dich/") || clean === "/trai-nghiem" || clean.startsWith("/trai-nghiem/")) {
    return "campaign"
  }
  if (clean.startsWith("/u/")) {
    return "organizer_profile"
  }
  return "other"
}

/**
 * Resolves a canonical share URL from a route path and optional origin.
 * Prefers an active non-`*.vercel.app` custom host over a `*.vercel.app` preview alias (DOS/Give#785, #799).
 */
export function buildShareUrl(path: string, origin?: string): string {
  const browserOrigin = typeof window !== "undefined" ? siteOrigin(window.location?.origin) : undefined
  const resolved = resolveDisplayOrigin(origin, browserOrigin)
  return resolved ? `${resolved}${path}` : path
}

/**
 * Validates that a share target URL is an absolute `https:` URL with no
 * credentials, no control characters, and a non-opaque origin. Rejects
 * `http:`, `javascript:`, `data:`, `vbscript:`, protocol-relative (`//...`),
 * relative paths, and malformed URLs so share intents never carry open-redirect
 * or XSS payloads (Give v138D, DOS/Give#1806).
 */
export function sanitizeShareTargetUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== "string") return null
  const trimmed = rawUrl.trim()
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null
  if (!/^https:\/\//i.test(trimmed)) return null
  const afterScheme = trimmed.slice("https://".length)
  const authority = afterScheme.split(/[/?#]/, 1)[0] ?? ""
  if (!authority || authority.includes("\\") || authority.includes(" ") || authority.includes("@")) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:") return null
    if (parsed.origin === "null") return null
    if (parsed.username !== "" || parsed.password !== "") return null
    if (!parsed.hostname) return null
    return trimmed
  } catch {
    return null
  }
}

/**
 * Builds the standard Facebook sharer dialog URL with a percent-encoded HTTPS target URL.
 * Returns `null` when `url` fails strict HTTPS validation.
 */
export function buildFacebookShareUrl(url: string): string | null {
  const safeUrl = sanitizeShareTargetUrl(url)
  if (!safeUrl) return null
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(safeUrl)}`
}

/**
 * Builds a safe Telegram share intent URL (`https://t.me/share/url?url=...&text=...`).
 * Returns `null` when `url` fails strict HTTPS validation.
 */
export function buildTelegramShareUrl(url: string, text?: string): string | null {
  const safeUrl = sanitizeShareTargetUrl(url)
  if (!safeUrl) return null
  const cleanText = text?.trim()
  const query = cleanText
    ? `url=${encodeURIComponent(safeUrl)}&text=${encodeURIComponent(cleanText)}`
    : `url=${encodeURIComponent(safeUrl)}`
  return `https://t.me/share/url?${query}`
}

/**
 * Builds a safe Threads post intent URL (`https://www.threads.net/intent/post?text=...`).
 * Appends `safeUrl` on a new line when `text` does not already contain it.
 * Returns `null` when `url` fails strict HTTPS validation.
 */
export function buildThreadsShareUrl(url: string, text?: string): string | null {
  const safeUrl = sanitizeShareTargetUrl(url)
  if (!safeUrl) return null
  const cleanText = text?.trim()
  const payload = cleanText ? (cleanText.includes(safeUrl) ? cleanText : `${cleanText}\n${safeUrl}`) : safeUrl
  return `https://www.threads.net/intent/post?text=${encodeURIComponent(payload)}`
}

/**
 * Builds a safe LinkedIn share-offsite intent URL (`https://www.linkedin.com/sharing/share-offsite/?url=...`).
 * Returns `null` when `url` fails strict HTTPS validation.
 */
export function buildLinkedInShareUrl(url: string): string | null {
  const safeUrl = sanitizeShareTargetUrl(url)
  if (!safeUrl) return null
  return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(safeUrl)}`
}

/**
 * Builds a clean, multi-line Vietnamese clipboard payload for pasting directly into Zalo
 * (zero third-party tracking scripts or SDKs).
 */
export function buildZaloShareText(title: string, url: string, shareText?: string): string {
  const cleanTitle = title.trim()
  const cleanUrl = url.trim()
  const cleanBody = shareText?.trim()
  if (cleanBody) {
    const parts = [cleanTitle, cleanBody]
    if (cleanUrl && !cleanBody.includes(cleanUrl)) {
      parts.push(cleanUrl)
    }
    return parts.filter(Boolean).join("\n")
  }
  return [cleanTitle, cleanUrl].filter(Boolean).join("\n")
}

/**
 * Share a campaign or public page (DESIGN.md Section 8, DOS/Give#731):
 * - Native `navigator.share` sheet where available (with clipboard copy fallback).
 * - 1-click Zalo copy (`buildZaloShareText`) with inline status ("Đã sao chép để dán Zalo") & toast.
 * - 1-click Facebook sharer link (`target="_blank" rel="noopener noreferrer"`).
 * - Dedicated 1-click `Sao chép link` action always visible even when `navigator.share` is present.
 * Zero third-party SDKs, zero tracking pixels, zero external cookies.
 */
export function ShareButtons({
  path,
  title,
  origin: configuredOrigin,
  campaignId,
  shareText,
  surface,
  campaignCaption,
  statementCaption,
  organizerCaption,
  platformCaption,
  proofCard,
  compact,
  className,
}: {
  path: string
  title: string
  origin?: string
  /** Public campaign id for aggregate share-click analytics (DOS/Give#252). */
  campaignId?: string
  /** Optional Vietnamese summary text included in native share and Zalo copy payloads (DOS/Give#731). */
  shareText?: string
  /** Optional allowlisted GA4 share surface override; inferred from `path` when omitted (DOS/Give#769). */
  surface?: GaShareSurface
  /** Optional 1-click Zalo/Facebook campaign invite caption metadata (Give v108C, DOS/Give#1470). */
  campaignCaption?: CampaignShareCaptionInput | null
  /** Optional 1-click Zalo/Facebook public statement or Decree-93 dossier summary caption (Give v110B, DOS/Give#1492). */
  statementCaption?: StatementShareCaptionInput | null
  /** Optional 1-click Zalo/Facebook organizer portfolio transparency summary caption (Give v111B, DOS/Give#1503). */
  organizerCaption?: OrganizerShareCaptionInput | null
  /** Optional 1-click Zalo/Facebook platform transparency summary caption on `/minh-bach` (Give v111E / v112A, DOS/Give#1513). */
  platformCaption?: PlatformTransparencyShareCaptionInput | null
  /** Optional 1-click Transparency Proof Card data (Give v103D, DOS/Give#1414). */
  proofCard?: TransparencyProofCardInput | null
  /** One 52px icon button (the phone action bar); the copy status shows above it. */
  compact?: boolean
  className?: string
}) {
  const [status, setStatus] = useState<string | null>(null)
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

  // Canonical non-`*.vercel.app` origin when configured, else active custom host over `*.vercel.app` preview alias.
  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )
  const origin = resolveDisplayOrigin(configuredOrigin, browserOrigin) ?? ""
  const url = `${origin}${path}`

  const writeClipboardWithStatus = async (
    text: string,
    {
      successStatus,
      successToastTitle,
      successToastDescription,
    }: {
      successStatus: string
      successToastTitle: string
      successToastDescription?: string
    }
  ) => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    try {
      await navigator.clipboard.writeText(text)
      if (!mountedRef.current) return
      setStatus(successStatus)
      toast({
        title: successToastTitle,
        ...(successToastDescription ? { description: successToastDescription } : {}),
        tone: "success",
      })
    } catch {
      if (!mountedRef.current) return
      const matchesAddressBar =
        typeof window !== "undefined" &&
        window.location.pathname === path &&
        !window.location.search &&
        !window.location.hash
      if (matchesAddressBar) {
        setStatus("Không chép được, hãy chép đường dẫn trên thanh địa chỉ")
        toast({
          title: "Không sao chép được đường dẫn",
          description: "Hãy chép đường dẫn trên thanh địa chỉ.",
          tone: "danger",
        })
      } else {
        setStatus(`Không chép được, hãy sao chép thủ công: ${url}`)
        toast({
          title: "Không sao chép được đường dẫn",
          description: `Hãy sao chép thủ công đường dẫn công khai: ${url}`,
          tone: "danger",
          duration: 10_000,
        })
        return
      }
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setStatus(null)
    }, 3000)
  }

  const copyUrlToClipboard = async () => {
    await writeClipboardWithStatus(url, {
      successStatus: "Đã chép đường dẫn",
      successToastTitle: "Đã sao chép đường dẫn",
    })
  }

  const resolvedSurface = surface ?? inferShareSurface(path)

  const share = async () => {
    if (campaignId) trackShareClick(campaignId)
    recordGaPublicEvent("share_click", { channel: "native", surface: resolvedSurface })
    if (navigator.share) {
      try {
        const cleanText = shareText?.trim()
        await navigator.share(cleanText ? { title, text: cleanText, url } : { title, url })
        return
      } catch (error) {
        // The person closed the sheet: nothing to say.
        if (error instanceof DOMException && error.name === "AbortError") return
      }
    }
    await copyUrlToClipboard()
  }

  const copyLink = async () => {
    if (campaignId) trackShareClick(campaignId)
    recordGaPublicEvent("share_click", { channel: "copy", surface: resolvedSurface })
    await copyUrlToClipboard()
  }

  const copyForZalo = async () => {
    if (campaignId) trackShareClick(campaignId)
    recordGaPublicEvent("share_click", { channel: "zalo", surface: resolvedSurface })
    const payload = buildZaloShareText(title, url, shareText)
    await writeClipboardWithStatus(payload, {
      successStatus: "Đã sao chép để dán Zalo",
      successToastTitle: "Đã sao chép để dán Zalo",
      successToastDescription: "Mở Zalo và dán nội dung vừa sao chép để gửi ngay.",
    })
  }

  if (compact) {
    return (
      <div className={cn("relative shrink-0", className)}>
        <button
          type="button"
          onClick={share}
          aria-label="Chia sẻ"
          className={buttonClass({ variant: "secondary", size: "icon" })}
        >
          <ShareIcon />
        </button>
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {status}
        </p>
        {status && (
          <p
            aria-hidden
            className={cn(
              "pointer-events-none absolute bottom-full left-0 mb-2 rounded border border-border bg-raised px-2.5 py-1 text-sm whitespace-nowrap text-fg opacity-100 shadow-float transition-opacity duration-150 motion-reduce:transition-none starting:opacity-0"
            )}
          >
            {status}
          </p>
        )}
      </div>
    )
  }

  const copiedZalo = status === "Đã sao chép để dán Zalo"
  const copiedLink = status === "Đã chép đường dẫn"
  const resolvedCampaignCaption = campaignCaption
    ? buildCampaignShareCaption({
        ...campaignCaption,
        origin: resolveDisplayOrigin(campaignCaption.origin ?? configuredOrigin, browserOrigin) ?? undefined,
      })
    : null
  const resolvedStatementCaption = statementCaption
    ? buildStatementShareCaption({
        ...statementCaption,
        origin: resolveDisplayOrigin(statementCaption.origin ?? configuredOrigin, browserOrigin) ?? undefined,
      })
    : null
  const resolvedOrganizerCaption = organizerCaption
    ? buildOrganizerShareCaption({
        ...organizerCaption,
        origin: resolveDisplayOrigin(organizerCaption.origin ?? configuredOrigin, browserOrigin) ?? undefined,
      })
    : null
  const resolvedPlatformCaption = platformCaption
    ? buildPlatformTransparencyShareCaption({
        ...platformCaption,
        origin: resolveDisplayOrigin(platformCaption.origin ?? configuredOrigin, browserOrigin) ?? undefined,
      })
    : null
  const intentText = [title.trim(), shareText?.trim()].filter(Boolean).join("\n") || undefined
  const facebookHref = buildFacebookShareUrl(url)
  const telegramHref = buildTelegramShareUrl(url, intentText)
  const threadsHref = buildThreadsShareUrl(url, intentText)
  const linkedinHref = buildLinkedInShareUrl(url)
  const hasExtendedIntents = Boolean(telegramHref || threadsHref || linkedinHref)

  return (
    <div data-share-buttons className={cn("space-y-2", className)}>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-share-action="share"
          onClick={share}
          className={buttonClass({ variant: "secondary", className: "flex-1 whitespace-nowrap" })}
        >
          <ShareIcon />
          Chia sẻ
        </button>
        <button
          type="button"
          data-share-action="zalo"
          onClick={copyForZalo}
          aria-label="Sao chép nội dung để chia sẻ qua Zalo"
          className={buttonClass({ variant: "secondary", className: "flex-1 whitespace-nowrap" })}
        >
          {copiedZalo && <CheckIcon width={16} height={16} />}
          {copiedZalo ? "Đã chép Zalo" : "Zalo"}
        </button>
        {facebookHref && (
          <a
            data-share-action="facebook"
            href={facebookHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Chia sẻ qua Facebook (mở thẻ mới)"
            onClick={() => {
              if (campaignId) trackShareClick(campaignId)
              recordGaPublicEvent("share_click", { channel: "facebook", surface: resolvedSurface })
            }}
            className={buttonClass({ variant: "secondary", className: "min-h-11 flex-1 whitespace-nowrap" })}
          >
            Facebook
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
        )}
        <button
          type="button"
          data-share-action="copy"
          onClick={copyLink}
          className={buttonClass({ variant: "secondary", className: "flex-1 whitespace-nowrap" })}
        >
          {copiedLink ? <CheckIcon width={16} height={16} /> : <LinkIcon width={16} height={16} />}
          {copiedLink ? "Đã sao chép" : "Sao chép link"}
        </button>
      </div>
      {hasExtendedIntents && (
        <div data-share-targets-extended className="flex flex-wrap gap-2">
          {telegramHref && (
            <a
              data-share-action="telegram"
              href={telegramHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Chia sẻ qua Telegram (mở thẻ mới)"
              onClick={() => {
                if (campaignId) trackShareClick(campaignId)
                recordGaPublicEvent("share_click", { channel: "telegram", surface: resolvedSurface })
              }}
              className={buttonClass({ variant: "secondary", className: "min-h-11 flex-1 whitespace-nowrap" })}
            >
              Telegram
            </a>
          )}
          {threadsHref && (
            <a
              data-share-action="threads"
              href={threadsHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Chia sẻ qua Threads (mở thẻ mới)"
              onClick={() => {
                if (campaignId) trackShareClick(campaignId)
                recordGaPublicEvent("share_click", { channel: "threads", surface: resolvedSurface })
              }}
              className={buttonClass({ variant: "secondary", className: "min-h-11 flex-1 whitespace-nowrap" })}
            >
              Threads
            </a>
          )}
          {linkedinHref && (
            <a
              data-share-action="linkedin"
              href={linkedinHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Chia sẻ qua LinkedIn (mở thẻ mới)"
              onClick={() => {
                if (campaignId) trackShareClick(campaignId)
                recordGaPublicEvent("share_click", { channel: "linkedin", surface: resolvedSurface })
              }}
              className={buttonClass({ variant: "secondary", className: "min-h-11 flex-1 whitespace-nowrap" })}
            >
              LinkedIn
            </a>
          )}
        </div>
      )}
      {resolvedCampaignCaption && (
        <CopyButton
          value={resolvedCampaignCaption}
          label={CAMPAIGN_SHARE_CAPTION_COPY_LABEL}
          toastLabel={CAMPAIGN_SHARE_CAPTION_TOAST_LABEL}
          data-share-action="campaign-caption"
          className="min-h-11 w-full print:hidden"
          onCopy={() => {
            if (campaignId) trackShareClick(campaignId)
            recordGaPublicEvent("share_click", { channel: "copy", surface: resolvedSurface })
          }}
        />
      )}
      {resolvedStatementCaption && statementCaption && (
        <CopyButton
          key={statementCaption.variant}
          value={resolvedStatementCaption}
          label={
            statementCaption.variant === "dossier"
              ? DOSSIER_SHARE_CAPTION_COPY_LABEL
              : STATEMENT_SHARE_CAPTION_COPY_LABEL
          }
          toastLabel={
            statementCaption.variant === "dossier"
              ? DOSSIER_SHARE_CAPTION_TOAST_LABEL
              : STATEMENT_SHARE_CAPTION_TOAST_LABEL
          }
          data-share-action="statement-caption"
          className="min-h-11 w-full print:hidden"
          onCopy={() => {
            if (campaignId) trackShareClick(campaignId)
            recordGaPublicEvent("share_click", { channel: "copy", surface: resolvedSurface })
          }}
        />
      )}
      {resolvedOrganizerCaption && organizerCaption && (
        <CopyButton
          key={`organizer-caption-${organizerCaption.variant}`}
          value={resolvedOrganizerCaption}
          label={
            organizerCaption.variant === "report"
              ? ORGANIZER_REPORT_SHARE_CAPTION_COPY_LABEL
              : ORGANIZER_PROFILE_SHARE_CAPTION_COPY_LABEL
          }
          toastLabel={
            organizerCaption.variant === "report"
              ? ORGANIZER_REPORT_SHARE_CAPTION_TOAST_LABEL
              : ORGANIZER_PROFILE_SHARE_CAPTION_TOAST_LABEL
          }
          data-share-action="organizer-caption"
          className="min-h-11 w-full print:hidden"
          onCopy={() => {
            if (campaignId) trackShareClick(campaignId)
            recordGaPublicEvent("share_click", { channel: "copy", surface: resolvedSurface })
          }}
        />
      )}
      {resolvedPlatformCaption && (
        <CopyButton
          value={resolvedPlatformCaption}
          label={PLATFORM_TRANSPARENCY_SHARE_COPY_LABEL}
          toastLabel={PLATFORM_TRANSPARENCY_SHARE_TOAST_LABEL}
          data-share-action="platform-transparency-caption"
          className="min-h-11 w-full print:hidden [&_svg]:shrink-0"
          onCopy={() => {
            if (campaignId) trackShareClick(campaignId)
            recordGaPublicEvent("share_click", { channel: "copy", surface: resolvedSurface })
          }}
        />
      )}
      {proofCard && (
        <LazyTransparencyProofCardButton
          data={{ ...proofCard, origin: proofCard.origin ?? (origin || undefined) }}
          campaignId={campaignId}
          full
        />
      )}
      <p className="text-center text-sm break-words text-muted" aria-live="polite" aria-atomic="true">
        {status}
      </p>
    </div>
  )
}
