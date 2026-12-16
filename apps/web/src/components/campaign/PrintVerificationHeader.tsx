import { Badge } from "@/components/ui/Badge"
import { CheckBadgeIcon, ShieldIcon } from "@/components/ui/icons"
import type { PublicAccountChange } from "@/lib/account-swaps"
import { bankLabel } from "@/lib/banks"
import { DOSSIER_DECREE_REFERENCE } from "@/lib/campaign-dossier"
import { buildVerificationQrSvgData, sanitizeDecree93Origin, type VerificationQrSvgData } from "@/lib/decree-93-report"
import { cn } from "@/lib/utils"

export type PrintVerificationVariant = "statement" | "report"

export const PRINT_HEADER_TITLE_STATEMENT = "GIẤY XÁC NHẬN SAO KÊ CÔNG KHAI — GIVE.VN"
export const PRINT_HEADER_TITLE_REPORT = "HỒ SƠ TỔNG KẾT CÔNG KHAI NGHỊ ĐỊNH 93/2021"
export const PRINT_QR_CAPTION_VI = "Quét mã để đối chiếu trực tiếp trên give.vn"

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const VN_PHONE_RE = /(?:\+84|0)(?:[\s.-]*\d){8,9}\b/g
const RAW_LONG_DIGITS_RE = /\b\d{7,}\b/g
const ASTERISK_TAIL_RE = /\*{3,}(\d{3,4})\b/g

export interface PrintVerificationSummaryItem {
  label: string
  value: string
  tone?: "default" | "warning"
}

export interface PrintVerificationHeaderProps {
  /** Selects the official Decree 93/2021 letterhead title and default verification route. */
  variant: PrintVerificationVariant
  /** Validated public campaign slug (used as campaign code and canonical URL segment). */
  campaignSlug: string
  /** Public campaign title. */
  campaignTitle: string
  /** Public organizer display name (never legal_name / private PII). */
  organizerName?: string | null
  /** Whether the organizer holds verified identity status on Give. */
  organizerVerified?: boolean
  /** Optional supplementary organizer classification (e.g. "Tổ chức" / "Cá nhân"). */
  organizerMeta?: string | null
  /** Masked receiving bank account (e.g. "MBBank ••••5678"), when publicly disclosed. */
  receivingAccountMasked?: string | null
  /** Server-formatted Vietnam print/snapshot timestamp. */
  printedAtText: string
  /** Optional ISO timestamp for semantic `<time dateTime>`. */
  printedAtIso?: string
  /** Optional site origin override (sanitized via `sanitizeDecree93Origin`, defaulting to `https://give.vn`). */
  origin?: string | null
  /** Optional pre-built canonical verification URL (must be `http:` or `https:`). */
  canonicalUrl?: string | null
  /** Optional secondary public cross-check label (e.g. "Sao kê đối chiếu"). */
  secondaryVerificationLabel?: string | null
  /** Optional secondary public cross-check URL (e.g. `/sao-ke` URL on `/bao-cao`). */
  secondaryVerificationUrl?: string | null
  /** Optional active filter, pagination, or status context note. */
  contextNote?: string | null
  /** Optional `tabular-nums` VND headline figures displayed inside the print letterhead. */
  summaryItems?: readonly PrintVerificationSummaryItem[]
  /** Optional precomputed vector QR descriptor; computed deterministically from `canonicalUrl` when omitted. */
  qr?: VerificationQrSvgData | null
  className?: string
}

/**
 * Defensively scrubs accidental raw PII (email addresses, 10/11-digit phone
 * numbers, 9/12-digit CMND/CCCD numbers, and raw bank account numbers) per
 * Decree 13/2023/NĐ-CP while normalizing `****1234` masks to `••••1234`.
 */
export function maskDecree13Text(input: string): string {
  if (typeof input !== "string" || input.length === 0) return ""
  return input
    .replace(EMAIL_RE, "[đã ẩn email theo NĐ 13]")
    .replace(VN_PHONE_RE, (match) => {
      const digits = match.replace(/\D/g, "")
      return `••••${digits.slice(-3)}`
    })
    .replace(RAW_LONG_DIGITS_RE, (digits) => `••••${digits.slice(-4)}`)
    .replace(ASTERISK_TAIL_RE, "••••$1")
}

/**
 * Formats the latest approved receiving account from `give.public_account_changes`
 * (ordered oldest-first) into a Decree 13-masked label such as `"MBBank ••••5678"`.
 */
export function formatLatestPublicAccountTarget(changes: readonly PublicAccountChange[]): string | null {
  if (changes.length === 0) return null
  const latest = changes[changes.length - 1]
  if (!latest) return null
  const where = latest.new_channel === "crypto" ? (latest.new_chain ?? "ví") : bankLabel(latest.new_bank_bin)
  const maskedTail = maskDecree13Text((latest.new_account_masked ?? "").trim())
  const combined = `${where} ${maskedTail}`.trim()
  return combined.length > 0 ? combined : null
}

/**
 * Extracts the latest masked receiving account target from formatted
 * `CampaignDossierModel.accountChanges` sentences when present.
 */
export function extractLatestDossierReceivingAccount(changes: readonly { description: string }[]): string | null {
  if (changes.length === 0) return null
  const latest = changes[changes.length - 1]
  if (!latest || typeof latest.description !== "string") return null
  const match = latest.description.match(/nhận tiền vào tài khoản\s+(.+?)\s+thay cho\b/u)
  if (!match?.[1]) return null
  const cleaned = maskDecree13Text(match[1].trim())
  return cleaned.length > 0 ? cleaned : null
}

function resolveCanonicalVerificationUrl(
  variant: PrintVerificationVariant,
  campaignSlug: string,
  origin?: string | null,
  canonicalUrl?: string | null
): string {
  if (typeof canonicalUrl === "string" && canonicalUrl.trim() !== "") {
    try {
      const parsed = new URL(canonicalUrl.trim())
      if (
        (parsed.protocol === "https:" || parsed.protocol === "http:") &&
        parsed.username === "" &&
        parsed.password === "" &&
        parsed.origin !== "null"
      ) {
        return parsed.toString()
      }
    } catch {
      // Fall back to sanitized origin + canonical campaign path below.
    }
  }
  const safeOrigin = sanitizeDecree93Origin(origin)
  const encodedSlug = encodeURIComponent(campaignSlug.trim())
  const suffix = variant === "statement" ? "sao-ke" : "bao-cao"
  return `${safeOrigin}/chien-dich/${encodedSlug}/${suffix}`
}

/**
 * Shared SSR-safe Decree 93/2021 & Decree 13/2023 A4 print verification
 * letterhead for `/chien-dich/[slug]/sao-ke` and `/chien-dich/[slug]/bao-cao`
 * (DOS/Give#768).
 *
 * Invariants:
 * - Pure Server Component (zero `"use client"`, zero network fetches, zero new
 *   npm packages).
 * - Uses semantic design tokens only in HTML/CSS classes, paired with hardcoded
 *   high-contrast `#ffffff` quiet zone + `#111318` foreground path inside the
 *   vector `<svg shapeRendering="crispEdges">` QR so dark-mode browsers and
 *   grayscale office printers scan reliably.
 * - Never renders `<h1>` so page-level heading hierarchy stays strictly single-H1.
 * - Enforces Decree 13/2023 PII masking on organizer, account, and context fields.
 */
export function PrintVerificationHeader({
  variant,
  campaignSlug,
  campaignTitle,
  organizerName,
  organizerVerified = false,
  organizerMeta,
  receivingAccountMasked,
  printedAtText,
  printedAtIso,
  origin,
  canonicalUrl,
  secondaryVerificationLabel,
  secondaryVerificationUrl,
  contextNote,
  summaryItems,
  qr,
  className,
}: PrintVerificationHeaderProps) {
  const headerTitle = variant === "statement" ? PRINT_HEADER_TITLE_STATEMENT : PRINT_HEADER_TITLE_REPORT
  const safeCampaignTitle = maskDecree13Text(campaignTitle.trim())
  const safeOrganizerName = organizerName ? maskDecree13Text(organizerName.trim()) : ""
  const safeOrganizerMeta = organizerMeta ? maskDecree13Text(organizerMeta.trim()) : ""
  const safeAccountMasked = receivingAccountMasked ? maskDecree13Text(receivingAccountMasked.trim()) : ""
  const safeContextNote = contextNote ? maskDecree13Text(contextNote.trim()) : ""

  const resolvedUrl = resolveCanonicalVerificationUrl(variant, campaignSlug, origin, canonicalUrl)
  const resolvedQr = qr ?? buildVerificationQrSvgData(resolvedUrl)

  return (
    <div
      role="region"
      aria-label={headerTitle}
      data-print-verification-header={variant}
      className={cn(
        "print-only decree93-keep-together statement-keep-together mb-6 hidden border-b border-border pb-5 [print-color-adjust:exact] print:block print:break-inside-avoid",
        className
      )}
    >
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-primary uppercase">
              <ShieldIcon width={15} height={15} className="shrink-0" />
              <span data-print-header-title>{headerTitle}</span>
            </span>
            <span className="text-xs text-muted">({DOSSIER_DECREE_REFERENCE} · NĐ 13/2023/NĐ-CP)</span>
          </div>

          <p className="text-h2 break-words text-fg" data-print-header-campaign-title>
            {safeCampaignTitle}
          </p>

          <dl className="grid gap-x-6 gap-y-1.5 pt-1 text-sm sm:grid-cols-2 print:grid-cols-2">
            <div className="min-w-0">
              <dt className="inline text-muted">Đơn vị / cá nhân tổ chức: </dt>
              <dd className="inline font-semibold break-words text-fg" data-print-header-organizer>
                {safeOrganizerName ? (
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span>{safeOrganizerName}</span>
                    {organizerVerified && (
                      <>
                        <CheckBadgeIcon width={15} height={15} className="shrink-0 text-primary" />
                        <Badge tone="brand">Đã xác minh</Badge>
                      </>
                    )}
                    {safeOrganizerMeta && <span className="font-normal text-muted">({safeOrganizerMeta})</span>}
                  </span>
                ) : (
                  <span className="font-normal text-muted">Theo hồ sơ chiến dịch công khai trên Give.vn</span>
                )}
              </dd>
            </div>

            <div className="min-w-0 tabular-nums">
              <dt className="inline text-muted">Mã chiến dịch / TK nhận: </dt>
              <dd className="inline font-semibold break-words text-fg" data-print-header-account>
                <span>{campaignSlug.trim()}</span>
                {" · "}
                {safeAccountMasked ? (
                  <span>TK {safeAccountMasked}</span>
                ) : (
                  <span className="font-normal text-muted">Che số TK gốc theo NĐ 13/2023</span>
                )}
              </dd>
            </div>

            <div className="min-w-0 tabular-nums">
              <dt className="inline text-muted">In lúc: </dt>
              <dd className="inline font-semibold text-fg" data-print-header-timestamp>
                {printedAtIso ? <time dateTime={printedAtIso}>{printedAtText}</time> : printedAtText}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="inline text-muted">Nguồn xác thực gốc: </dt>
              <dd className="inline break-all">
                <a href={resolvedUrl} className="font-medium text-fg underline" data-print-header-canonical-url>
                  {resolvedUrl}
                </a>
              </dd>
            </div>
          </dl>

          {secondaryVerificationUrl && (
            <p className="text-xs break-all text-muted tabular-nums" data-print-header-secondary-url>
              {secondaryVerificationLabel ?? "Đối chiếu bổ sung"}:{" "}
              <span className="font-medium text-fg">{secondaryVerificationUrl}</span>
            </p>
          )}

          {safeContextNote && (
            <p className="text-xs break-words text-muted tabular-nums" data-print-header-context>
              {safeContextNote}
            </p>
          )}
        </div>

        {resolvedQr && (
          <figure
            data-print-header-qr
            className="flex shrink-0 flex-col items-center gap-1.5 rounded border border-border bg-raised p-2.5 text-center [print-color-adjust:exact]"
          >
            <svg
              viewBox={`0 0 ${resolvedQr.size} ${resolvedQr.size}`}
              width={96}
              height={96}
              shapeRendering="crispEdges"
              role="img"
              aria-label={`Mã QR đối chiếu trực tiếp trên give.vn cho chiến dịch ${safeCampaignTitle}`}
              className="size-24 shrink-0"
            >
              <rect width={resolvedQr.size} height={resolvedQr.size} fill="#ffffff" />
              <path d={resolvedQr.path} fill="#111318" />
            </svg>
            <figcaption className="max-w-36 text-xs font-medium text-muted" data-print-header-qr-caption>
              {PRINT_QR_CAPTION_VI}
            </figcaption>
          </figure>
        )}
      </div>

      {summaryItems && summaryItems.length > 0 && (
        <dl
          data-print-header-summary
          className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-3 text-sm tabular-nums print:break-inside-avoid"
        >
          {summaryItems.map((item) => (
            <div key={item.label}>
              <dt className="inline text-muted">{item.label}: </dt>
              <dd className={cn("inline font-semibold", item.tone === "warning" ? "text-warning" : "text-fg")}>
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
