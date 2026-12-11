import { ambassadorLinkPath, sanitizeAmbassadorRef, type PublicAmbassadorRef } from "./ambassadors"
import {
  isPublicStatus,
  VERIFICATION_LABELS,
  type CampaignStatus,
  type CampaignType,
  type DisplayOptions,
  type PublicOrganizer,
  type VerificationStatus,
} from "./campaigns"
import { daysLeft, formatDate, formatDateTime, formatVnd, progressPercent } from "./format"
import { raisedAmount, type MoneyTotals } from "./statement"
import {
  encodeQrMatrix,
  posterDisplayTitle,
  truncateCodePoints,
  verifiedStatementLabel,
  type QrMatrix,
} from "./viral-sharing"

/**
 * Shared domain logic for printable A4/A5 offline fundraising posters &
 * ambassador standees at `/chien-dich/[slug]/ap-phich` (DOS/Give#430).
 *
 * Security, privacy & Decree 93 invariants:
 * - Client-safe: never imports server-only modules or Supabase clients.
 * - NEVER exposes raw bank account numbers or static VietQR: Primary QR routes
 *   to `/chien-dich/[slug]` (with validated `?ref=` if present) so every offline
 *   donor gets a unique auto-reconciling `GV…` code; Secondary QR routes to
 *   `/chien-dich/[slug]/sao-ke` for instant on-site Decree 93 proof.
 * - Strict public-live safety gate (`isPrintablePosterEligible`): fails closed
 *   unless campaign is public & `live`, `totals` loaded cleanly, neither
 *   `campaign.payments_stopped_at` nor `totals.payments_stopped_at` is set, and
 *   the campaign is within its active dates.
 * - Fail-open `?ref=` & `?size=` parsing: invalid values are ignored safely and
 *   never reflected into URLs, QR payloads, or UI.
 */

const SUMMARY_MAX_CHARS = 150
const ORGANIZER_NAME_MAX_CHARS = 60
const AMBASSADOR_NAME_MAX_CHARS = 60
const DEFAULT_ORIGIN = "https://give.vn"
const COUNT = new Intl.NumberFormat("vi-VN")

export type PrintablePosterSize = "a4" | "a5"

export const DEFAULT_POSTER_SIZE: PrintablePosterSize = "a4"

export interface PosterSizeOption {
  value: PrintablePosterSize
  label: string
  shortLabel: string
  dimensionsLabel: string
  pageCssSize: string
  pageMarginMm: number
}

export const POSTER_SIZES: readonly PosterSizeOption[] = [
  {
    value: "a4",
    label: "Khổ A4 (210 × 297 mm)",
    shortLabel: "Khổ A4",
    dimensionsLabel: "210 × 297 mm",
    pageCssSize: "A4 portrait",
    pageMarginMm: 10,
  },
  {
    value: "a5",
    label: "Khổ A5 (148 × 210 mm)",
    shortLabel: "Khổ A5",
    dimensionsLabel: "148 × 210 mm",
    pageCssSize: "A5 portrait",
    pageMarginMm: 8,
  },
] as const

export function getPosterSizeOption(size: PrintablePosterSize): PosterSizeOption {
  return size === "a5" ? POSTER_SIZES[1]! : POSTER_SIZES[0]!
}

/** Fail-open parser for `?size=a4|a5`. Any missing or unknown value defaults to `"a4"`. */
export function parsePosterSize(raw: unknown): PrintablePosterSize {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== "string") return DEFAULT_POSTER_SIZE
  const normalized = value.trim().toLowerCase()
  return normalized === "a5" ? "a5" : DEFAULT_POSTER_SIZE
}

/** Builds `/chien-dich/[slug]/ap-phich` with optional validated `?size=a5` and `?ref=` query params. */
export function campaignPosterHref(
  slug: string,
  options: { size?: PrintablePosterSize | null; refCode?: string | null } = {}
): string {
  const params = new URLSearchParams()
  const cleanRef = sanitizeAmbassadorRef(options.refCode)
  if (cleanRef) params.set("ref", cleanRef)
  if (options.size === "a5") params.set("size", "a5")
  const qs = params.toString()
  return `/chien-dich/${encodeURIComponent(slug)}/ap-phich${qs ? `?${qs}` : ""}`
}

/** Resolves an http(s) origin for QR URLs, falling back cleanly to `https://give.vn`. */
export function posterBaseOrigin(origin?: string | null): string {
  if (!origin) return DEFAULT_ORIGIN
  try {
    const parsed = new URL(origin)
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : DEFAULT_ORIGIN
  } catch {
    return DEFAULT_ORIGIN
  }
}

/** Formats a validated internal path into a clean host + path (+ query) label for printouts. */
export function posterShortUrl(origin: string | undefined, path: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`
  const base = posterBaseOrigin(origin)
  try {
    const parsed = new URL(cleanPath, base)
    return `${parsed.host}${parsed.pathname}${parsed.search}`
  } catch {
    return `give.vn${cleanPath}`
  }
}

/**
 * Converts a deterministic `QrMatrix` into a compact SVG `<path d="..." />`
 * string by merging contiguous dark horizontal runs per row. Renders crisp
 * vector modules at any print DPI with zero JavaScript required.
 */
export function qrMatrixToSvgPath(matrix: QrMatrix): string {
  const { size, bits } = matrix
  if (!Number.isInteger(size) || size <= 0 || bits.length !== size * size) {
    return ""
  }
  const segments: string[] = []
  for (let y = 0; y < size; y++) {
    const rowOffset = y * size
    let x = 0
    while (x < size) {
      if (bits[rowOffset + x] === "1") {
        const start = x
        while (x < size && bits[rowOffset + x] === "1") x++
        const width = x - start
        segments.push(`M${start} ${y}h${width}v1h-${width}z`)
      } else {
        x++
      }
    }
  }
  return segments.join("")
}

export interface PosterQrSvg {
  size: number
  path: string
  url: string
  shortUrl: string
}

/** Encodes a URL into vector SVG path data using ECC M and a 4-module quiet zone. */
export function buildPosterQrSvg(origin: string | undefined, path: string): PosterQrSvg {
  const cleanPath = path.startsWith("/") ? path : `/${path}`
  const base = posterBaseOrigin(origin)
  const url = `${base}${cleanPath}`
  const matrix = encodeQrMatrix(url)
  return {
    size: matrix.size,
    path: qrMatrixToSvgPath(matrix),
    url,
    shortUrl: posterShortUrl(base, cleanPath),
  }
}

/**
 * Route-scoped `@page` and `@media print` CSS for A4/A5 printing without
 * modifying `globals.css`. Avoids `.card` classes on printable sections.
 */
export function posterPagePrintCss(size: PrintablePosterSize): string {
  const spec = getPosterSizeOption(size)
  return [
    `@page { size: ${spec.pageCssSize}; margin: ${spec.pageMarginMm}mm; }`,
    "@media print {",
    "  [data-printable-poster] {",
    "    width: 100% !important;",
    "    max-width: none !important;",
    "    margin: 0 !important;",
    "    padding: 0 !important;",
    "    border: 0 !important;",
    "    box-shadow: none !important;",
    "    break-inside: avoid;",
    "    page-break-inside: avoid;",
    "    -webkit-print-color-adjust: exact;",
    "    print-color-adjust: exact;",
    "  }",
    "}",
  ].join("\n")
}

export interface PrintablePosterCampaignInput {
  id: string
  slug: string
  type: CampaignType
  status: CampaignStatus
  title: string
  summary?: string | null
  goal_amount: number
  display_options: DisplayOptions
  starts_at: string | null
  ends_at: string | null
  payments_stopped_at?: string | null
}

/**
 * Strict public-live safety gate for `/chien-dich/[slug]/ap-phich`:
 * Fails closed (`false` -> `404`) for any non-public campaign, any campaign
 * where `status !== "live"`, any campaign where `payments_stopped_at != null`
 * (on either campaign or totals), missing totals, or outside active dates.
 */
export function isPrintablePosterEligible(
  campaign:
    Pick<PrintablePosterCampaignInput, "status" | "starts_at" | "ends_at" | "payments_stopped_at"> | null | undefined,
  totals: Pick<MoneyTotals, "payments_stopped_at"> | null | undefined,
  now: Date = new Date()
): boolean {
  if (!campaign || !totals) return false
  if (!isPublicStatus(campaign.status) || campaign.status !== "live") return false
  if (campaign.payments_stopped_at != null || totals.payments_stopped_at != null) return false
  if (campaign.starts_at) {
    const startsAt = new Date(campaign.starts_at)
    if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() > now.getTime()) return false
  }
  if (campaign.ends_at) {
    const endsAt = new Date(campaign.ends_at)
    if (Number.isNaN(endsAt.getTime()) || endsAt.getTime() <= now.getTime()) return false
  }
  return true
}

export interface PrintablePosterModel {
  slug: string
  size: PrintablePosterSize
  sizeSpec: PosterSizeOption
  type: CampaignType
  title: string
  summary: string | null
  organizerName: string | null
  organizerVerified: boolean
  organizerVerificationStatus: VerificationStatus | null
  organizerVerificationLabel: string | null
  ambassador: {
    refCode: string
    displayName: string
  } | null
  raised: number
  goal: number
  percent: number
  raisedLabel: string
  raisedText: string
  goalText: string
  showProgressBar: boolean
  supportersText: string | null
  timeRemainingText: string | null
  verifiedStatementBadge: string | null
  snapshotAtIso: string
  snapshotAtText: string
  primaryQr: PosterQrSvg
  statementQr: PosterQrSvg
  backHref: string
  sizeHrefs: Record<PrintablePosterSize, string>
  printCss: string
}

export function buildPrintablePosterModel({
  campaign,
  totals,
  organizer,
  ambassador,
  size = DEFAULT_POSTER_SIZE,
  origin,
  now = new Date(),
}: {
  campaign: PrintablePosterCampaignInput
  totals: MoneyTotals | null
  organizer: Pick<PublicOrganizer, "display_name" | "verification_status"> | null
  ambassador: PublicAmbassadorRef | null
  size?: PrintablePosterSize
  origin?: string
  now?: Date
}): PrintablePosterModel | null {
  if (!isPrintablePosterEligible(campaign, totals, now) || !totals) return null

  const cleanRef = ambassador ? sanitizeAmbassadorRef(ambassador.ref_code) : null
  const cleanAmbassadorName = ambassador?.display_name?.trim() ?? ""
  const validatedAmbassador =
    cleanRef && cleanAmbassadorName
      ? {
          refCode: cleanRef,
          displayName: truncateCodePoints(cleanAmbassadorName, AMBASSADOR_NAME_MAX_CHARS),
        }
      : null

  const isGive = campaign.type === "give"
  const raised = raisedAmount(totals, campaign.type)
  const percent = progressPercent(raised, campaign.goal_amount)
  const people = isGive ? totals.supporters_count : totals.backers_count
  const supportersText =
    campaign.display_options.backers_count !== false
      ? `${COUNT.format(people)} ${isGive ? "người ủng hộ" : "người đồng hành"}`
      : null

  const remainingDays =
    campaign.display_options.time_remaining !== false && campaign.ends_at ? daysLeft(campaign.ends_at, now) : null
  const timeRemainingText =
    remainingDays !== null && campaign.ends_at
      ? remainingDays > 0
        ? `Còn ${COUNT.format(remainingDays)} ngày · đến ${formatDate(campaign.ends_at)}`
        : `Kết thúc ngày ${formatDate(campaign.ends_at)}`
      : null

  const primaryPath = validatedAmbassador
    ? ambassadorLinkPath(campaign.slug, validatedAmbassador.refCode)
    : `/chien-dich/${encodeURIComponent(campaign.slug)}`
  const statementPath = `/chien-dich/${encodeURIComponent(campaign.slug)}/sao-ke`

  const cleanSummary = campaign.summary?.trim()
  const organizerVerificationStatus = organizer?.verification_status ?? null

  return {
    slug: campaign.slug,
    size,
    sizeSpec: getPosterSizeOption(size),
    type: campaign.type,
    title: posterDisplayTitle(campaign.title),
    summary: cleanSummary ? truncateCodePoints(cleanSummary, SUMMARY_MAX_CHARS) : null,
    organizerName: organizer?.display_name?.trim()
      ? truncateCodePoints(organizer.display_name, ORGANIZER_NAME_MAX_CHARS)
      : null,
    organizerVerified: organizerVerificationStatus === "verified",
    organizerVerificationStatus,
    organizerVerificationLabel: organizerVerificationStatus ? VERIFICATION_LABELS[organizerVerificationStatus] : null,
    ambassador: validatedAmbassador,
    raised,
    goal: campaign.goal_amount,
    percent,
    raisedLabel: isGive ? "Đã nhận" : "Đã cam kết",
    raisedText: formatVnd(raised),
    goalText: `Mục tiêu ${formatVnd(campaign.goal_amount)}`,
    showProgressBar: campaign.display_options.progress_bar !== false,
    supportersText,
    timeRemainingText,
    verifiedStatementBadge: verifiedStatementLabel(totals, organizer),
    snapshotAtIso: now.toISOString(),
    snapshotAtText: formatDateTime(now.toISOString()),
    primaryQr: buildPosterQrSvg(origin, primaryPath),
    statementQr: buildPosterQrSvg(origin, statementPath),
    backHref: primaryPath,
    sizeHrefs: {
      a4: campaignPosterHref(campaign.slug, { size: "a4", refCode: validatedAmbassador?.refCode }),
      a5: campaignPosterHref(campaign.slug, { size: "a5", refCode: validatedAmbassador?.refCode }),
    },
    printCss: posterPagePrintCss(size),
  }
}
