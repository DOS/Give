import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"

import { formatLatestPublicAccountTarget, maskDecree13Text } from "@/components/campaign/PrintVerificationHeader"
import { CsrEmbedCopyPanel } from "@/components/partners/CsrEmbedCopyPanel"
import { VerificationQrCard } from "@/components/report/VerificationQrCard"
import { Badge } from "@/components/ui/Badge"
import { CheckBadgeIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { listPublicAccountChanges, type PublicAccountChange } from "@/lib/account-swaps"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { campaignReportHref, ORGANIZER_KIND_LABELS } from "@/lib/campaign-dossier"
import {
  getCampaignBySlug,
  getPublicOrganizer,
  isPublicStatus,
  STATUS_LABELS,
  VERIFICATION_LABELS,
  type PublicCampaign,
  type PublicOrganizer,
} from "@/lib/campaigns"
import {
  buildVerificationQrSvgData,
  DECREE_93_A4_PRINT_CSS,
  DECREE_93_MAX_SLUG_LENGTH,
  DECREE_93_PRIVACY_NOTICE,
  formatVndBigInt,
  parseNonNegativeBigInt,
  sanitizeDecree93Origin,
  type VerificationQrSvgData,
} from "@/lib/decree-93-report"
import { formatDate, formatDateTime } from "@/lib/format"
import { buildBreadcrumbListJsonLd, buildStaticWebPageJsonLd, canonicalJsonLdOrigin, safeJsonLd } from "@/lib/jsonld"
import { sanitizeRssText } from "@/lib/rss-feed"
import { SLUG_PATTERN } from "@/lib/slug"
import {
  formatSponsorMatchRatio,
  getSponsorMatchWindowState,
  sanitizeSponsorExternalUrl,
  sponsorMatchStatusMeta,
  type PublicCampaignSponsorMatch,
  type PublicSponsorMatchStatus,
  type SponsorMatchWindowState,
} from "@/lib/sponsor-matching"
import { fetchPublicCampaignSponsorMatchesStrict } from "@/lib/sponsor-matching.server"
import { dbAs } from "@/lib/supabase"

import { CsrCertificateShareKit } from "./CsrCertificateShareKit"
import { PrintCertificateButton } from "./PrintCertificateButton"

const CERTIFICATE_DESCRIPTION =
  "Chứng nhận tác động tài trợ đối ứng doanh nghiệp công khai, tách bạch cam kết và thực chuyển đã đối soát sao kê ngân hàng trên Give.vn."

const COUNT = new Intl.NumberFormat("vi-VN")

function safeFormatDate(iso: string | null | undefined): string | null {
  if (typeof iso !== "string" || !Number.isFinite(Date.parse(iso))) return null
  return formatDate(iso)
}

interface CertificateSponsorRow {
  id: string
  sponsorName: string
  sponsorTagline: string | null
  sponsorWebsiteUrl: string | null
  sponsorWebsiteHost: string | null
  ratioLabel: string
  status: PublicSponsorMatchStatus
  statusLabel: string
  statusTone: ReturnType<typeof sponsorMatchStatusMeta>["tone"]
  isReconciledSettled: boolean
  isAccruingOpen: boolean
  isExhaustedActive: boolean
  isEndedActive: boolean
  isNotStartedActive: boolean
  windowState: SponsorMatchWindowState
  periodText: string
  matchCapVnd: bigint
  eligibleCommunityVnd: bigint
  matchedCommitmentVnd: bigint
  remainingCapVnd: bigint
  verifiedSettledVnd: bigint | null
  reconciledDateText: string | null
}

interface CsrCertificateData {
  campaign: PublicCampaign
  safeTitle: string
  organizer: PublicOrganizer | null
  receivingAccountMasked: string | null
  rows: CertificateSponsorRow[]
  sharedRatioLabel: string | null
  certificateHeading: string
  printLetterheadHeading: string
  settledCount: number
  openAccruingCount: number
  scheduledCount: number
  awaitingTransferCount: number
  pendingCount: number
  totalCapVnd: bigint
  verifiedSettledVnd: bigint
  pendingCommitmentVnd: bigint
  configuredServerOrigin: string | undefined
  canonicalOrigin: string
  campaignPath: string
  certificatePath: string
  statementPath: string
  reportPath: string
  certificateQr: VerificationQrSvgData
  statementQr: VerificationQrSvgData
  generatedAtIso: string
  generatedAtText: string
}

/**
 * Standalone, print-ready A4/PDF CSR Impact Certificate at
 * `/chien-dich/[slug]/doi-ung` (DOS/Give#902).
 *
 * Security, privacy & money invariants:
 * - Strictly anonymous `dbAs()` ONLY (ZERO `dbService()`, ZERO `cookies()` or
 *   session lookups, ZERO donor PII, ZERO raw bank account numbers).
 * - Fails closed (`notFound()`) on invalid slugs, non-public campaigns
 *   (`!isPublicStatus(campaign.status)`), non-`give` campaigns, or campaigns
 *   with genuinely zero public sponsor matches, while letting transient RPC/DB
 *   errors from `fetchPublicCampaignSponsorMatchesStrict` propagate to
 *   `doi-ung/error.tsx` (retry UI).
 * - Exact `BigInt` VND arithmetic via `parseNonNegativeBigInt` / `formatVndBigInt`.
 * - Strictly separates bank-reconciled settled sponsor transfers
 *   (`status === "fulfilled" && verified_amount_vnd !== null`) from open
 *   accruing rounds (`active`/`paused` with `remaining_cap_vnd > 0`) and
 *   exhausted/closed awaiting-transfer rounds (`active`/`paused` with
 *   `remaining_cap_vnd <= 0`, `closed_pending_transfer`, or unreconciled
 *   `fulfilled`) — never conflating unverified promises with reconciled bank
 *   inflows and never double-counting sponsor inflows into community totals.
 * - Sets `robots: { index: false, follow: false }` so printable certificate URLs
 *   never compete with canonical campaign pages in search indexes.
 */
const loadCertificateData = cache(async (slug: string): Promise<CsrCertificateData | null> => {
  if (typeof slug !== "string" || slug.length === 0 || slug.length > DECREE_93_MAX_SLUG_LENGTH) {
    return null
  }
  if (!SLUG_PATTERN.test(slug)) {
    return null
  }

  // Strictly anonymous client — zero access token, zero service role.
  const db = dbAs()

  const campaign = await getCampaignBySlug(db, slug)
  if (!campaign || !isPublicStatus(campaign.status) || campaign.type !== "give") {
    return null
  }

  const [sponsorMatches, organizer, accountChanges] = await Promise.all([
    fetchPublicCampaignSponsorMatchesStrict(db, campaign.id),
    getPublicOrganizer(db, campaign.id).catch(() => null),
    listPublicAccountChanges(db, campaign.id).catch(() => [] as PublicAccountChange[]),
  ])

  if (sponsorMatches.length === 0) {
    return null
  }

  const configuredServerOrigin = siteOrigin()
  const canonicalOrigin = sanitizeDecree93Origin(resolveDisplayOrigin(configuredServerOrigin))
  const encodedSlug = encodeURIComponent(campaign.slug)
  const campaignPath = `/chien-dich/${encodedSlug}`
  const certificatePath = `/chien-dich/${encodedSlug}/doi-ung`
  const statementPath = `/chien-dich/${encodedSlug}/sao-ke`
  const reportPath = campaignReportHref(campaign.slug)

  const certificateQr = buildVerificationQrSvgData(`${canonicalOrigin}${certificatePath}`)
  const statementQr = buildVerificationQrSvgData(`${canonicalOrigin}${statementPath}`)
  if (!certificateQr || !statementQr) {
    return null
  }

  const now = new Date()

  let totalCapVnd = 0n
  let verifiedSettledVnd = 0n
  let pendingCommitmentVnd = 0n
  let settledCount = 0
  let openAccruingCount = 0
  let scheduledCount = 0
  let awaitingTransferCount = 0

  const rows: CertificateSponsorRow[] = sponsorMatches.map((match: PublicCampaignSponsorMatch) => {
    const matchCap = parseNonNegativeBigInt(match.match_cap_vnd)
    const matchedCommitment = parseNonNegativeBigInt(match.matched_commitment_vnd)
    const remainingCap = parseNonNegativeBigInt(match.remaining_cap_vnd)
    const isReconciledSettled = match.status === "fulfilled" && match.verified_amount_vnd !== null
    const windowState = getSponsorMatchWindowState(match, now)
    const isExhaustedActive = match.status === "active" && remainingCap <= 0n && match.remaining_cap_known !== false
    const isEndedActive =
      match.status === "active" && !isExhaustedActive && (windowState === "ended" || windowState === "invalid")
    const isNotStartedActive = match.status === "active" && !isExhaustedActive && windowState === "not_started"
    const isNotStartedPaused = match.status === "paused" && remainingCap > 0n && windowState === "not_started"
    const isAccruingOpen =
      (match.status === "active" && remainingCap > 0n && windowState === "open") ||
      (match.status === "paused" && remainingCap > 0n && windowState === "open")
    const isUnreconciledFulfilled = match.status === "fulfilled" && !isReconciledSettled
    const verifiedSettled = isReconciledSettled ? parseNonNegativeBigInt(match.verified_amount_vnd) : null
    const rawEligible = isReconciledSettled
      ? (match.eligible_at_fulfillment_vnd ?? match.eligible_community_vnd)
      : match.eligible_community_vnd
    const eligibleCommunity = parseNonNegativeBigInt(rawEligible)

    totalCapVnd += matchCap
    if (isReconciledSettled && verifiedSettled !== null) {
      verifiedSettledVnd += verifiedSettled
      settledCount += 1
    } else {
      pendingCommitmentVnd += matchedCommitment
      if (isAccruingOpen) {
        openAccruingCount += 1
      } else if (isNotStartedActive || isNotStartedPaused) {
        scheduledCount += 1
      } else {
        awaitingTransferCount += 1
      }
    }

    const safeWebsiteUrl = sanitizeSponsorExternalUrl(match.sponsor_website_url)
    let sponsorWebsiteHost: string | null = null
    if (safeWebsiteUrl) {
      try {
        sponsorWebsiteHost = new URL(safeWebsiteUrl).hostname.replace(/^www\./i, "")
      } catch {
        sponsorWebsiteHost = null
      }
    }

    const baseStatusMeta = sponsorMatchStatusMeta(match.status)
    const statusLabel = isExhaustedActive
      ? "Đã chạm trần đối ứng"
      : isEndedActive
        ? "Đã hết thời gian đối ứng"
        : isNotStartedActive
          ? "Sắp mở đối ứng"
          : isUnreconciledFulfilled
            ? "Chờ đối soát"
            : baseStatusMeta.shortLabel
    const statusTone =
      isExhaustedActive || isEndedActive
        ? "neutral"
        : isNotStartedActive
          ? "info"
          : isUnreconciledFulfilled
            ? "warning"
            : baseStatusMeta.tone
    const startText = safeFormatDate(match.starts_at) ?? "—"
    const endText = match.ends_at ? (safeFormatDate(match.ends_at) ?? "—") : "Đến khi hết hạn mức"
    const reconciledIso = match.settlement_booked_at ?? match.fulfilled_at
    const reconciledDateText = isReconciledSettled ? safeFormatDate(reconciledIso) : null

    return {
      id: match.id,
      sponsorName: maskDecree13Text(match.sponsor_name),
      sponsorTagline: match.sponsor_tagline ? maskDecree13Text(match.sponsor_tagline) : null,
      sponsorWebsiteUrl: safeWebsiteUrl,
      sponsorWebsiteHost,
      ratioLabel: formatSponsorMatchRatio(match.ratio_num, match.ratio_den),
      status: match.status,
      statusLabel,
      statusTone,
      isReconciledSettled,
      isAccruingOpen,
      isExhaustedActive,
      isEndedActive,
      isNotStartedActive,
      windowState,
      periodText: `${startText} – ${endText}`,
      matchCapVnd: matchCap,
      eligibleCommunityVnd: eligibleCommunity,
      matchedCommitmentVnd: matchedCommitment,
      remainingCapVnd: remainingCap,
      verifiedSettledVnd: verifiedSettled,
      reconciledDateText,
    }
  })

  const uniqueRatios = Array.from(new Set(rows.map((row) => row.ratioLabel)))
  const sharedRatioLabel = uniqueRatios.length === 1 ? (uniqueRatios[0] ?? null) : null
  const certificateHeading = sharedRatioLabel
    ? `Chứng nhận Tác động Tài trợ Đối ứng ${sharedRatioLabel}`
    : "Chứng nhận Tác động Tài trợ Đối ứng"
  const printLetterheadHeading = sharedRatioLabel
    ? `CHỨNG NHẬN TÁC ĐỘNG TÀI TRỢ ĐỐI ỨNG ${sharedRatioLabel} — GIVE.VN`
    : "CHỨNG NHẬN TÁC ĐỘNG TÀI TRỢ ĐỐI ỨNG — GIVE.VN"

  const generatedAtIso = now.toISOString()
  const generatedAtText = formatDateTime(generatedAtIso)

  return {
    campaign,
    safeTitle: maskDecree13Text(campaign.title),
    organizer,
    receivingAccountMasked: formatLatestPublicAccountTarget(accountChanges),
    rows,
    sharedRatioLabel,
    certificateHeading,
    printLetterheadHeading,
    settledCount,
    openAccruingCount,
    scheduledCount,
    awaitingTransferCount,
    pendingCount: openAccruingCount + scheduledCount + awaitingTransferCount,
    totalCapVnd,
    verifiedSettledVnd,
    pendingCommitmentVnd,
    configuredServerOrigin,
    canonicalOrigin,
    campaignPath,
    certificatePath,
    statementPath,
    reportPath,
    certificateQr,
    statementQr,
    generatedAtIso,
    generatedAtText,
  }
})

function formatCampaignPeriod(campaign: PublicCampaign): string {
  const startIso = campaign.starts_at ?? campaign.approved_at
  const endIso = campaign.outcome_at ?? campaign.ends_at
  const start = startIso ? formatDate(startIso) : null
  const end = endIso ? formatDate(endIso) : null
  if (start && end) return `${start} – ${end}`
  if (start) return `Từ ${start}`
  if (end) return `Đến ${end}`
  return "Chưa ghi nhận mốc thời gian"
}

function buildPendingSubtext(openAccruingCount: number, scheduledCount: number, awaitingTransferCount: number): string {
  if (scheduledCount === 0) {
    if (openAccruingCount > 0 && awaitingTransferCount > 0) {
      return `${COUNT.format(openAccruingCount)} đợt đang mở · ${COUNT.format(awaitingTransferCount)} đợt chờ chuyển khoản`
    }
    if (openAccruingCount > 0) {
      return `${COUNT.format(openAccruingCount)} đợt đang mở (chưa chốt chuyển khoản)`
    }
    if (awaitingTransferCount > 0) {
      return `${COUNT.format(awaitingTransferCount)} đợt đã chốt · chờ doanh nghiệp chuyển khoản`
    }
    return "Toàn bộ các đợt đã hoàn tất đối soát"
  }

  const parts: string[] = []
  if (openAccruingCount > 0) parts.push(`${COUNT.format(openAccruingCount)} đợt đang mở`)
  if (scheduledCount > 0) parts.push(`${COUNT.format(scheduledCount)} đợt sắp mở`)
  if (awaitingTransferCount > 0) parts.push(`${COUNT.format(awaitingTransferCount)} đợt chờ chuyển khoản`)
  return parts.length === 1 ? `${COUNT.format(scheduledCount)} đợt sắp mở đối ứng` : parts.join(" · ")
}

function buildInterimNoticeTitle(
  settledCount: number,
  openAccruingCount: number,
  scheduledCount: number,
  awaitingTransferCount: number
): string {
  if (settledCount === 0) {
    return "Chứng nhận tạm tính — chưa có khoản đối ứng nào về tài khoản nhận"
  }
  if (scheduledCount === 0) {
    if (openAccruingCount > 0 && awaitingTransferCount > 0) {
      return `Đang có ${COUNT.format(openAccruingCount)} đợt đang mở và ${COUNT.format(awaitingTransferCount)} đợt chờ doanh nghiệp chuyển khoản`
    }
    if (openAccruingCount > 0) {
      return `Đang có ${COUNT.format(openAccruingCount)} đợt tài trợ đối ứng đang mở (chưa chốt chuyển khoản)`
    }
    return `Đang có ${COUNT.format(awaitingTransferCount)} đợt tài trợ đối ứng đã chốt, chờ doanh nghiệp chuyển khoản`
  }

  const parts: string[] = []
  if (openAccruingCount > 0) parts.push(`${COUNT.format(openAccruingCount)} đợt đang mở`)
  if (scheduledCount > 0) parts.push(`${COUNT.format(scheduledCount)} đợt sắp mở đối ứng`)
  if (awaitingTransferCount > 0) parts.push(`${COUNT.format(awaitingTransferCount)} đợt chờ doanh nghiệp chuyển khoản`)
  return `Đang có ${parts.join(" và ")}`
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  let data: CsrCertificateData | null
  try {
    data = await loadCertificateData((await params).slug)
  } catch {
    return {
      title: "Chứng nhận Tác động Tài trợ Đối ứng",
      robots: { index: false, follow: false },
    }
  }
  if (!data) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }

  const title = `${data.certificateHeading}: ${data.safeTitle}`
  const ogImageUrl = `${data.certificatePath}/opengraph-image`

  return {
    title,
    description: CERTIFICATE_DESCRIPTION,
    robots: { index: false, follow: false },
    alternates: {
      canonical: data.certificatePath,
    },
    openGraph: {
      type: "article",
      siteName: "Give",
      locale: "vi_VN",
      url: data.certificateQr.url,
      title,
      description: CERTIFICATE_DESCRIPTION,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: data.safeTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: CERTIFICATE_DESCRIPTION,
      images: [ogImageUrl],
    },
  }
}

export default async function CsrImpactCertificatePage({ params }: { params: Promise<{ slug: string }> }) {
  const data = await loadCertificateData((await params).slug)
  if (!data) notFound()

  const {
    campaign,
    safeTitle,
    organizer,
    receivingAccountMasked,
    rows,
    sharedRatioLabel,
    certificateHeading,
    printLetterheadHeading,
    settledCount,
    openAccruingCount,
    scheduledCount,
    awaitingTransferCount,
    pendingCount,
    totalCapVnd,
    verifiedSettledVnd,
    pendingCommitmentVnd,
    configuredServerOrigin,
    canonicalOrigin,
    campaignPath,
    certificatePath,
    statementPath,
    reportPath,
    certificateQr,
    statementQr,
    generatedAtIso,
    generatedAtText,
  } = data

  const safeBeneficiary = campaign.beneficiary_name ? maskDecree13Text(campaign.beneficiary_name) : null
  const safeOrganizerName = organizer?.display_name ? maskDecree13Text(organizer.display_name) : null
  const organizerVerified = organizer?.verification_status === "verified"
  const organizerProfilePath = organizer?.handle ? `/u/${encodeURIComponent(organizer.handle)}` : null
  const campaignPeriodText = formatCampaignPeriod(campaign)
  const allSettled = settledCount > 0 && pendingCount === 0
  const partiallySettled = settledCount > 0 && pendingCount > 0

  const certificateBadge = allSettled
    ? { label: "Đã đối soát sao kê", tone: "brand" as const }
    : partiallySettled
      ? { label: "Đối soát một phần", tone: "info" as const }
      : { label: "Chứng nhận tạm tính", tone: "warning" as const }

  // JSON-LD is machine-readable, so the title also drops `GV` receipt codes and em dashes.
  const jsonLdOrigin = canonicalJsonLdOrigin(configuredServerOrigin)
  const jsonLdTitle = sanitizeRssText(campaign.title).replace(/\s*\u2014\s*/g, " - ")
  const webPageJsonLd = buildStaticWebPageJsonLd({
    origin: jsonLdOrigin,
    path: certificatePath,
    name: jsonLdTitle ? `${certificateHeading}: ${jsonLdTitle}` : certificateHeading,
    description: CERTIFICATE_DESCRIPTION,
  })
  const breadcrumbJsonLd = jsonLdOrigin
    ? buildBreadcrumbListJsonLd(jsonLdOrigin, [
        { name: "Trang chủ", path: "/" },
        { name: "Khám phá", path: "/chien-dich" },
        { name: jsonLdTitle || "Chiến dịch", path: campaignPath },
        { name: certificateHeading, path: certificatePath },
      ])
    : null

  return (
    <div
      className="decree93-report-root container-page pt-6 pb-16 sm:pt-8 lg:pb-24 print:px-0 print:pt-0 print:pb-0"
      data-csr-impact-certificate
    >
      {webPageJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(webPageJsonLd) }} />
      )}
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      {/* Route-scoped A4 portrait print stylesheet (reused from Decree 93 report, zero global CSS mutation). */}
      <style data-decree93-print-css>{DECREE_93_A4_PRINT_CSS}</style>

      {/* Screen-only navigation & print/copy toolbar */}
      <nav aria-label="Điều hướng chứng nhận tài trợ đối ứng" className="space-y-3 print:hidden">
        <Link
          href={campaignPath}
          className="-ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm break-words text-muted hover:text-fg hover:underline"
        >
          <span aria-hidden>←</span>
          <span>{safeTitle}</span>
        </Link>

        <PrintCertificateButton
          serverOrigin={configuredServerOrigin}
          fallbackOrigin={canonicalOrigin}
          certificatePath={certificatePath}
          statementPath={statementPath}
          reportPath={reportPath}
        />
      </nav>

      {/* Print-only A4 verification letterhead (replaces screen header in @media print; never uses <h1>) */}
      <div
        role="region"
        aria-label={printLetterheadHeading}
        data-csr-print-letterhead
        className="decree93-keep-together mb-6 hidden border-b border-border pb-4 [print-color-adjust:exact] print:block print:break-inside-avoid"
      >
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-primary uppercase">
                <ShieldIcon width={16} height={16} className="shrink-0" />
                <span>{printLetterheadHeading}</span>
              </span>
              <span className="text-xs text-muted">(Đối chiếu sao kê mở · NĐ 13/2023/NĐ-CP)</span>
            </div>

            <p className="text-h2 break-words text-fg">{safeTitle}</p>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 pt-1 text-xs tabular-nums">
              <div className="min-w-0">
                <dt className="inline text-muted">Đơn vị tổ chức: </dt>
                <dd className="inline font-semibold break-words text-fg">
                  {safeOrganizerName ?? "Theo hồ sơ công khai trên Give.vn"}
                  {organizerVerified ? " (Đã xác minh)" : ""}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="inline text-muted">Thời gian chiến dịch: </dt>
                <dd className="inline font-semibold text-fg">{campaignPeriodText}</dd>
              </div>
              <div className="min-w-0">
                <dt className="inline text-muted">Mốc xuất chứng nhận: </dt>
                <dd className="inline font-semibold text-fg">
                  <time dateTime={generatedAtIso}>{generatedAtText} (+07:00)</time>
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="inline text-muted">Đường dẫn xác thực: </dt>
                <dd className="inline font-medium break-all text-fg">{certificateQr.url}</dd>
              </div>
            </dl>
          </div>

          <figure
            data-csr-print-header-qr
            className="flex shrink-0 flex-col items-center gap-2 rounded border border-border bg-raised p-2.5 text-center [print-color-adjust:exact]"
          >
            <svg
              viewBox={`0 0 ${certificateQr.size} ${certificateQr.size}`}
              width={88}
              height={88}
              shapeRendering="crispEdges"
              role="img"
              aria-label={`Mã QR xác thực chứng nhận tài trợ đối ứng trực tuyến cho chiến dịch ${safeTitle}`}
              className="size-22 shrink-0"
            >
              <rect width={certificateQr.size} height={certificateQr.size} fill="#ffffff" />
              <path d={certificateQr.path} fill="#111318" />
            </svg>
            <figcaption className="max-w-32 text-xs font-medium text-muted">
              Quét đối chiếu trực tiếp trên Give.vn
            </figcaption>
          </figure>
        </div>

        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 border-t border-border pt-3 text-xs tabular-nums">
          <div>
            <dt className="inline text-muted">Thực chuyển đã đối soát sao kê: </dt>
            <dd className="inline font-bold text-primary">{formatVndBigInt(verifiedSettledVnd)}</dd>
          </div>
          <div>
            <dt className="inline text-muted">Cam kết đối ứng tạm tính: </dt>
            <dd className="inline font-semibold text-fg">{formatVndBigInt(pendingCommitmentVnd)}</dd>
          </div>
          <div>
            <dt className="inline text-muted">Tổng hạn mức cam kết: </dt>
            <dd className="inline font-semibold text-fg">{formatVndBigInt(totalCapVnd)}</dd>
          </div>
        </dl>
      </div>

      {/* Screen header (hidden in print to avoid duplicate masthead on Page 1) */}
      <header className="mt-6 space-y-3 border-b border-border pb-6 print:hidden">
        <p className="text-sm font-semibold text-muted">Give · Chứng nhận tài trợ đối ứng</p>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone={certificateBadge.tone} wrap>
            {certificateBadge.label}
          </Badge>
          <Badge tone="neutral" wrap>
            {STATUS_LABELS[campaign.status]}
          </Badge>
          <span className="text-sm text-muted tabular-nums">{COUNT.format(rows.length)} đợt tài trợ đối ứng</span>
        </div>

        <h1 className="text-h1-phone tracking-tight sm:text-h1">{certificateHeading}</h1>
        <p className="text-h2 text-fg">{safeTitle}</p>
        <p className="max-w-[68ch] text-sm text-muted">
          Tách bạch tiền thực chuyển đã đối soát sao kê với cam kết đang đối ứng của doanh nghiệp.
        </p>
      </header>

      {/* Screen-only 3-second CSR Impact Summary strip directly under header, above Section 1 */}
      <section aria-label="Tóm tắt tác động tài trợ đối ứng" data-csr-impact-summary className="mt-6 print:hidden">
        <dl className="grid gap-3 sm:grid-cols-3">
          <div data-csr-summary-verified className="min-w-0 rounded-md bg-primary-soft/60 p-4">
            <dt className="flex items-center gap-1.5 text-sm font-medium text-fg">
              <span>Thực chuyển đã đối soát</span>
              <InfoTip label="Giải thích số tiền thực chuyển đã đối soát sao kê">
                Số tiền doanh nghiệp đã chuyển thực tế vào tài khoản nhận của chiến dịch và khớp giao dịch trên sao kê
                ngân hàng công khai.
              </InfoTip>
            </dt>
            <dd
              className={clsx(
                "mt-1 text-h2 font-bold tabular-nums",
                verifiedSettledVnd > 0n ? "text-primary" : "text-fg"
              )}
            >
              {formatVndBigInt(verifiedSettledVnd)}
            </dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {settledCount > 0
                ? `${COUNT.format(settledCount)}/${COUNT.format(rows.length)} đợt đã ghi sổ ngân hàng`
                : "Chưa có đợt nào về tài khoản"}
            </dd>
          </div>

          <div data-csr-summary-pending className="min-w-0 rounded-md bg-surface p-4">
            <dt className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <span>Cam kết đang đối ứng</span>
              <InfoTip label="Giải thích khoản cam kết đang đối ứng tạm tính">
                Khoản đối ứng tạm tính theo đóng góp hợp lệ ở các đợt đang mở hoặc chờ doanh nghiệp chuyển khoản; chưa
                cộng vào tiền thực nhận.
              </InfoTip>
            </dt>
            <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">{formatVndBigInt(pendingCommitmentVnd)}</dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {buildPendingSubtext(openAccruingCount, scheduledCount, awaitingTransferCount)}
            </dd>
          </div>

          <div data-csr-summary-cap className="min-w-0 rounded-md bg-surface p-4">
            <dt className="flex items-center gap-1.5 text-sm font-medium text-muted">
              <span>Tổng hạn mức</span>
              <InfoTip label="Giải thích tổng hạn mức cam kết tài trợ đối ứng">
                Mức trần tối đa mà doanh nghiệp cam kết tài trợ đối ứng trên toàn bộ các đợt công khai của chiến dịch.
              </InfoTip>
            </dt>
            <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">{formatVndBigInt(totalCapVnd)}</dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              Trên {COUNT.format(rows.length)} đợt tài trợ công khai
            </dd>
          </div>
        </dl>
      </section>

      {/* Honest interim / pending settlement notice whenever any round is not yet bank-reconciled */}
      {pendingCount > 0 && (
        <div
          role="note"
          data-csr-interim-notice
          className={clsx(
            "decree93-keep-together mt-4 rounded-md p-4 text-sm text-fg [print-color-adjust:exact] print:break-inside-avoid",
            settledCount === 0 ? "bg-warning-soft" : "bg-surface"
          )}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <p className={clsx("font-semibold", settledCount === 0 ? "text-warning" : "text-fg")}>
              {buildInterimNoticeTitle(settledCount, openAccruingCount, scheduledCount, awaitingTransferCount)}
            </p>
            <InfoTip label="Giải thích vì sao khoản đối ứng tạm tính được tách riêng">
              {settledCount === 0
                ? "Các đợt tài trợ đối ứng dưới đây đang mở nhận đóng góp hoặc chờ doanh nghiệp chuyển khoản, nên số tiền thực chuyển đã đối soát sao kê hiện là 0 ₫. Số liệu chính thức sẽ cập nhật ngay khi giao dịch được ghi sổ trên sao kê công khai."
                : "Chỉ những đợt đã đối soát sao kê ngân hàng mới được tính vào mục Thực chuyển đã đối soát. Các khoản cam kết đang mở hoặc chờ chuyển khoản được hiển thị tách biệt và chưa cộng vào tiền thực nhận."}
            </InfoTip>
          </div>
          <p className="mt-1 max-w-[68ch] text-muted print:hidden">
            {settledCount === 0
              ? "Thực chuyển đã đối soát hiện là 0 ₫; số liệu cập nhật ngay khi tiền vào sao kê công khai."
              : "Khoản đang mở hoặc chờ chuyển khoản được tách riêng, chưa cộng vào tiền thực nhận."}
          </p>
          <p className="mt-1 hidden max-w-[68ch] text-muted print:block">
            {settledCount === 0
              ? "Các đợt tài trợ đối ứng dưới đây đang mở nhận đóng góp hoặc chờ doanh nghiệp chuyển khoản, nên số tiền thực chuyển đã đối soát sao kê hiện là 0 ₫. Số liệu chính thức sẽ cập nhật ngay khi giao dịch được ghi sổ trên sao kê công khai."
              : "Chỉ những đợt đã đối soát sao kê ngân hàng mới được tính vào mục Thực chuyển đã đối soát. Các khoản cam kết đang mở hoặc chờ chuyển khoản được hiển thị tách biệt và chưa cộng vào tiền thực nhận."}
          </p>
        </div>
      )}

      <div className="mt-8 space-y-8 print:mt-6 print:space-y-6">
        {/* Section 1: Campaign & Organizer Identity */}
        <section
          aria-labelledby="csr-identity-heading"
          className="decree93-section rounded-md border border-border bg-raised p-4 sm:p-6 print:p-4"
        >
          <h2 id="csr-identity-heading" className="text-h2">
            1. Thông tin chiến dịch &amp; đơn vị tổ chức
          </h2>

          <dl className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Chiến dịch thụ hưởng</dt>
              <dd className="mt-1 text-base font-semibold text-fg">
                <Link href={campaignPath} className="link print:text-fg print:no-underline">
                  {safeTitle}
                </Link>
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Đơn vị / cá nhân tổ chức</dt>
              <dd className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-base font-semibold text-fg">
                {organizer && safeOrganizerName ? (
                  <>
                    {organizerProfilePath ? (
                      <Link href={organizerProfilePath} className="link print:text-fg print:no-underline">
                        {safeOrganizerName}
                      </Link>
                    ) : (
                      <span>{safeOrganizerName}</span>
                    )}
                    {organizerVerified && <CheckBadgeIcon width={16} height={16} className="shrink-0 text-primary" />}
                    <Badge tone={organizerVerified ? "brand" : "neutral"} wrap>
                      {VERIFICATION_LABELS[organizer.verification_status]}
                    </Badge>
                    <span className="text-sm font-normal text-muted">({ORGANIZER_KIND_LABELS[organizer.kind]})</span>
                  </>
                ) : (
                  <span className="font-normal text-muted">Theo hồ sơ công khai trên Give.vn</span>
                )}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Trạng thái chiến dịch</dt>
              <dd className="mt-1 text-base text-fg">{STATUS_LABELS[campaign.status]}</dd>
            </div>

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Thời gian thực hiện</dt>
              <dd className="mt-1 text-base text-fg tabular-nums">{campaignPeriodText}</dd>
            </div>

            {safeBeneficiary && (
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Đối tượng thụ hưởng</dt>
                <dd className="mt-1 text-base text-fg">
                  <span className="font-medium">{safeBeneficiary}</span>
                  {campaign.beneficiary_relation && (
                    <span className="text-sm text-muted"> · {maskDecree13Text(campaign.beneficiary_relation)}</span>
                  )}
                </dd>
              </div>
            )}

            {receivingAccountMasked && (
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Tài khoản nhận công khai</dt>
                <dd className="mt-1 text-base font-medium text-fg tabular-nums">{receivingAccountMasked}</dd>
              </div>
            )}

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Mốc xuất chứng nhận</dt>
              <dd className="mt-1 text-base text-fg tabular-nums">
                <time dateTime={generatedAtIso}>{generatedAtText} (+07:00)</time>
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Sao kê ngân hàng đối chiếu</dt>
              <dd className="mt-1 text-sm break-all text-fg">
                <Link href={statementPath} className="link print:text-fg print:no-underline">
                  {statementQr.url}
                </Link>
              </dd>
            </div>
          </dl>
        </section>

        {/* Section 2: Reconciled CSR Totals Summary */}
        <section
          aria-labelledby="csr-summary-heading"
          className="decree93-section rounded-md border border-border bg-raised p-4 sm:p-6 print:p-4"
        >
          <div className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary [print-color-adjust:exact]">
              <ShieldIcon width={20} height={20} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="csr-summary-heading" className="text-h2">
                  2. Tổng hợp tác động tài trợ đối ứng (VND)
                </h2>
                <InfoTip label="Giải thích cách đối chiếu độc lập các số liệu tài trợ đối ứng trên Give">
                  Mọi con số trên chứng nhận này được trích trực tiếp từ sổ cái sao kê mở của chiến dịch. Chỉ khoản tiền
                  doanh nghiệp đã chuyển vào tài khoản nhận và khớp giao dịch sao kê mới ghi nhận là Đã đối soát; các
                  khoản cam kết đang mở luôn được tách riêng.
                </InfoTip>
              </div>
              <p className="mt-1 max-w-[68ch] text-sm text-muted">
                Tính chính xác đến từng đồng (VND), tách riêng tiền đã ghi sổ ngân hàng và cam kết đang đối ứng.
              </p>
            </div>
          </div>

          <dl className="mt-6 grid gap-3 sm:grid-cols-3 print:grid-cols-3">
            <div
              data-csr-verified-total
              className="decree93-keep-together min-w-0 rounded-md bg-primary-soft/60 p-4 [print-color-adjust:exact]"
            >
              <dt className="flex items-center gap-1.5 text-sm font-medium text-fg">
                <span>Thực chuyển đã đối soát sao kê</span>
                <InfoTip label="Giải thích số tiền thực chuyển đã đối soát sao kê ngân hàng">
                  Tổng số tiền doanh nghiệp đã chuyển khoản thực tế vào tài khoản nhận của chiến dịch và được đối soát
                  công khai trên sao kê ngân hàng.
                </InfoTip>
              </dt>
              <dd className={clsx("mt-1 text-h3 tabular-nums", verifiedSettledVnd > 0n ? "text-primary" : "text-fg")}>
                {formatVndBigInt(verifiedSettledVnd)}
              </dd>
              <dd className="mt-1 text-sm text-muted tabular-nums">
                {settledCount > 0
                  ? `${COUNT.format(settledCount)}/${COUNT.format(rows.length)} đợt đã ghi sổ ngân hàng`
                  : "0 đợt đã ghi sổ ngân hàng"}
              </dd>
            </div>

            <div
              data-csr-pending-total
              className="decree93-keep-together min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]"
            >
              <dt className="flex items-center gap-1.5 text-sm font-medium text-muted">
                <span>Cam kết đối ứng tạm tính</span>
                <InfoTip label="Giải thích khoản cam kết đối ứng đang mở hoặc chờ chuyển khoản">
                  Khoản đối ứng tạm tính theo đóng góp hợp lệ của cộng đồng ở các đợt đang mở hoặc chờ doanh nghiệp
                  chuyển khoản. Khoản này chưa về tài khoản nhận và chưa cộng vào tổng tiền thực nhận.
                </InfoTip>
              </dt>
              <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVndBigInt(pendingCommitmentVnd)}</dd>
              <dd className="mt-1 text-sm text-muted tabular-nums">
                {buildPendingSubtext(openAccruingCount, scheduledCount, awaitingTransferCount)}
              </dd>
            </div>

            <div
              data-csr-cap-total
              className="decree93-keep-together min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]"
            >
              <dt className="flex items-center gap-1.5 text-sm font-medium text-muted">
                <span>Tổng hạn mức cam kết</span>
                <InfoTip label="Giải thích tổng hạn mức cam kết tài trợ của doanh nghiệp">
                  Mức trần tối đa mà doanh nghiệp cam kết tài trợ đối ứng theo tỷ lệ đã công bố trong thời gian diễn ra
                  các đợt đối ứng.
                </InfoTip>
              </dt>
              <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVndBigInt(totalCapVnd)}</dd>
              <dd className="mt-1 text-sm text-muted tabular-nums">
                Trên {COUNT.format(rows.length)} đợt tài trợ đối ứng công khai
              </dd>
            </div>
          </dl>

          <div
            role="note"
            data-csr-accounting-note
            className="mt-4 flex flex-wrap items-center gap-1.5 rounded-md bg-surface p-3 text-sm text-muted print:hidden"
          >
            <span>
              Give không giữ tiền · khoản đối ứng đã đối soát ghi sổ riêng, không cộng trùng vào tiền cộng đồng.
            </span>
            <InfoTip label="Giải thích nguyên tắc hạch toán khoản tài trợ đối ứng trên sao kê">
              Give không giữ tiền: các khoản tài trợ đối ứng đã đối soát được hạch toán trực tiếp trong sao kê công khai
              của tài khoản nhận (mục &ldquo;Khoản tiền vào không phải ủng hộ&rdquo;) và không cộng trùng vào tổng tiền
              ủng hộ cộng đồng.
            </InfoTip>
          </div>
          <p
            role="note"
            className="mt-4 hidden rounded-md bg-surface p-3 text-sm text-muted [print-color-adjust:exact] print:block"
          >
            Give không giữ tiền: các khoản tài trợ đối ứng đã đối soát được hạch toán trực tiếp trong sao kê công khai
            của tài khoản nhận (mục &ldquo;Khoản tiền vào không phải ủng hộ&rdquo;) và không cộng trùng vào tổng tiền
            ủng hộ cộng đồng.
          </p>
        </section>

        {/* Section 3: Per-Sponsor Breakdown Table */}
        <section
          aria-labelledby="csr-breakdown-heading"
          className="decree93-section rounded-md border border-border bg-raised p-4 sm:p-6 print:p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="csr-breakdown-heading" className="text-h2">
              3. Chi tiết đối ứng theo từng doanh nghiệp
            </h2>
            <InfoTip label="Giải thích ý nghĩa các cột trong bảng chi tiết tài trợ đối ứng">
              Mỗi dòng tương ứng một đợt tài trợ đối ứng công khai. Cột Cộng đồng ủng hộ hợp lệ phản ánh đóng góp cộng
              đồng phát sinh trong khung thời gian của đợt; cột Đã đối soát sao kê chỉ hiển thị số tiền thực chuyển đã
              khớp giao dịch ngân hàng.
            </InfoTip>
          </div>

          <Table
            regionLabel="Bảng chi tiết tài trợ đối ứng theo từng doanh nghiệp"
            wrapperClassName="decree93-table-wrap mt-4"
            scrollHint
            className="border-collapse print:text-xs"
            data-csr-sponsor-table
          >
            <TableHeader className="bg-raised">
              <TableRow className="hover:bg-raised">
                <TableHead className="px-0 py-2 pr-3 font-semibold print:pr-2">Doanh nghiệp &amp; thời gian</TableHead>
                <TableHead className="px-0 py-2 pr-3 font-semibold print:pr-2">Tỷ lệ &amp; trạng thái</TableHead>
                <TableHead numeric className="px-0 py-2 pr-3 font-semibold print:pr-2">
                  Hạn mức cam kết
                </TableHead>
                <TableHead numeric className="px-0 py-2 pr-3 font-semibold print:pr-2">
                  Cộng đồng ủng hộ hợp lệ
                </TableHead>
                <TableHead numeric className="px-0 py-2 pr-3 font-semibold print:pr-2">
                  Đối ứng theo đợt
                </TableHead>
                <TableHead numeric className="px-0 py-2 font-semibold">
                  Đã đối soát sao kê
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="tabular-nums">
              {rows.map((row) => (
                <TableRow key={row.id} data-csr-sponsor-row={row.id} data-csr-row-status={row.status}>
                  <TableHead scope="row" className="px-0 py-3 pr-3 align-top font-normal text-fg print:pr-2">
                    <p className="font-semibold text-fg">{row.sponsorName}</p>
                    {row.sponsorTagline && (
                      <p className="mt-0.5 text-sm text-muted print:text-xs">{row.sponsorTagline}</p>
                    )}
                    <p className="mt-1 text-sm text-muted tabular-nums print:text-xs">{row.periodText}</p>
                    {row.sponsorWebsiteUrl && row.sponsorWebsiteHost && (
                      <p className="mt-0.5 text-sm print:text-xs">
                        <a
                          href={row.sponsorWebsiteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="link print:text-fg print:no-underline"
                        >
                          {row.sponsorWebsiteHost}
                        </a>
                      </p>
                    )}
                  </TableHead>

                  <TableCell className="px-0 py-3 pr-3 align-top print:pr-2">
                    <div className="flex min-w-0 flex-col items-start gap-1.5">
                      <span className="font-semibold whitespace-nowrap text-fg tabular-nums">
                        Tỷ lệ {row.ratioLabel}
                      </span>
                      <Badge tone={row.statusTone} wrap data-csr-row-badge className="[print-color-adjust:exact]">
                        {row.statusLabel}
                      </Badge>
                    </div>
                  </TableCell>

                  <TableCell numeric className="px-0 py-3 pr-3 align-top text-muted print:pr-2">
                    <span className="whitespace-nowrap">{formatVndBigInt(row.matchCapVnd)}</span>
                  </TableCell>

                  <TableCell numeric className="px-0 py-3 pr-3 align-top text-fg print:pr-2">
                    <span className="whitespace-nowrap">{formatVndBigInt(row.eligibleCommunityVnd)}</span>
                  </TableCell>

                  <TableCell numeric className="px-0 py-3 pr-3 align-top print:pr-2">
                    <p className="font-semibold whitespace-nowrap text-fg">
                      {formatVndBigInt(row.matchedCommitmentVnd)}
                    </p>
                    {row.isAccruingOpen ? (
                      <p className="mt-0.5 text-sm whitespace-normal text-muted print:text-xs">
                        Còn lại <span className="whitespace-nowrap">{formatVndBigInt(row.remainingCapVnd)}</span>
                      </p>
                    ) : !row.isReconciledSettled ? (
                      <p className="mt-0.5 text-sm whitespace-normal text-muted print:text-xs">
                        {row.isExhaustedActive ? (
                          <>
                            Đã chạm trần (còn lại{" "}
                            <span className="whitespace-nowrap">{formatVndBigInt(row.remainingCapVnd)}</span>)
                          </>
                        ) : row.isNotStartedActive || (row.status === "paused" && row.windowState === "not_started") ? (
                          <>
                            Chưa bắt đầu · hạn mức{" "}
                            <span className="whitespace-nowrap">{formatVndBigInt(row.matchCapVnd)}</span>
                          </>
                        ) : row.isEndedActive ||
                          (row.status === "paused" &&
                            (row.windowState === "ended" || row.windowState === "invalid")) ? (
                          "Đã hết thời gian đối ứng"
                        ) : row.status === "active" || row.status === "paused" ? (
                          "Chưa rõ hạn mức còn lại"
                        ) : (
                          "Đã chốt đợt"
                        )}
                      </p>
                    ) : null}
                  </TableCell>

                  <TableCell
                    numeric
                    className="px-0 py-3 align-top"
                    data-csr-row-settled={row.isReconciledSettled ? "true" : "false"}
                  >
                    {row.isReconciledSettled && row.verifiedSettledVnd !== null ? (
                      <>
                        <p
                          className={clsx(
                            "font-bold whitespace-nowrap",
                            row.verifiedSettledVnd > 0n ? "text-primary" : "text-fg"
                          )}
                        >
                          {formatVndBigInt(row.verifiedSettledVnd)}
                        </p>
                        {row.reconciledDateText && (
                          <p className="mt-0.5 text-sm whitespace-normal text-muted print:text-xs">
                            Ghi sổ {row.reconciledDateText}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="whitespace-normal text-muted">Chưa chuyển khoản</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>

        {/* Section 4: Independent Verification & Decree 13/2023 Zero-PII Guarantee */}
        <section
          aria-labelledby="csr-privacy-heading"
          data-csr-privacy-section
          className="decree93-keep-together rounded-md border border-border bg-surface p-4 [print-color-adjust:exact] sm:p-6 print:p-4"
        >
          <h2 id="csr-privacy-heading" className="text-h3">
            4. Nguyên tắc đối chiếu &amp; bảo vệ dữ liệu
          </h2>

          {/* Scannable screen summary with full accounting & Decree 13 details in InfoTip */}
          <div className="mt-2 space-y-2 text-sm print:hidden">
            <div className="flex flex-wrap items-center gap-1.5 text-fg">
              <span>
                Số liệu tổng hợp tự động từ dữ liệu tài trợ đối ứng và sao kê công khai · không thay thế hóa đơn tài
                chính hay chứng từ thuế.
              </span>
              <InfoTip label="Giải thích phạm vi pháp lý và nguyên tắc đối chiếu độc lập">
                Chứng nhận này tổng hợp tự động từ dữ liệu tài trợ đối ứng và sao kê công khai của tài khoản nhận chiến
                dịch trên Give.vn. Give không giữ tiền, không phải đơn vị kiểm toán độc lập và chứng nhận này không thay
                thế hóa đơn tài chính hay xác nhận khấu trừ thuế của cơ quan nhà nước.
              </InfoTip>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-muted">
              <span>Không hiển thị dữ liệu cá nhân người ủng hộ (Nghị định 13/2023/NĐ-CP).</span>
              <InfoTip label="Giải thích quy định bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP">
                {DECREE_93_PRIVACY_NOTICE}
              </InfoTip>
            </div>
          </div>

          {/* Full legal & Decree 13 text preserved on A4 print */}
          <p className="mt-2 hidden max-w-[68ch] text-sm text-fg print:block">
            Chứng nhận này tổng hợp tự động từ dữ liệu tài trợ đối ứng và sao kê công khai của tài khoản nhận chiến dịch
            trên Give.vn. Give không giữ tiền, không phải đơn vị kiểm toán độc lập và chứng nhận này không thay thế hóa
            đơn tài chính hay xác nhận khấu trừ thuế của cơ quan nhà nước.
          </p>
          <p className="mt-2 hidden max-w-[68ch] text-sm text-muted print:block" data-csr-decree13-notice>
            {DECREE_93_PRIVACY_NOTICE}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm print:hidden">
            <Link href={statementPath} className="inline-flex min-h-11 items-center link">
              Xem sao kê công khai →
            </Link>
            <Link href={reportPath} className="inline-flex min-h-11 items-center link">
              Xem hồ sơ minh bạch →
            </Link>
          </div>
        </section>

        {/* Section 5: Pure SSR Dual Vector SVG QR Verification Card */}
        <VerificationQrCard
          campaignTitle={safeTitle}
          statementQr={statementQr}
          reportQr={certificateQr}
          generatedAtText={generatedAtText}
          generatedAtIso={generatedAtIso}
          heading="Mã QR xác thực trực tiếp trên sổ cái Give.vn"
          description="Quét bằng camera điện thoại để đối chiếu bản in A4/PDF này với sao kê gốc và chứng nhận tài trợ đối ứng trực tuyến trên Give.vn."
          statementQrMeta={{
            title: "Sao kê gốc trực tiếp",
            subtitle: "Quét để đối chiếu giao dịch chuyển khoản vào tài khoản nhận",
            ariaLabel: `Mã QR mở sao kê gốc trực tiếp trên Give.vn cho chiến dịch ${safeTitle}`,
          }}
          reportQrMeta={{
            title: "Chứng nhận đối ứng trực tuyến",
            subtitle: "Quét để kiểm tra trạng thái mới nhất của chứng nhận này",
            ariaLabel: `Mã QR mở chứng nhận tài trợ đối ứng trực tuyến trên Give.vn cho chiến dịch ${safeTitle}`,
          }}
        />

        {/* Screen-only 1-click CSR announcement kit for Facebook/Zalo & LinkedIn/ESG (hidden in A4 print) */}
        <CsrCertificateShareKit
          campaignTitle={safeTitle}
          slug={campaign.slug}
          sponsorNames={rows.map((row) => row.sponsorName)}
          organizerName={safeOrganizerName}
          organizerVerified={organizerVerified}
          sharedRatioLabel={sharedRatioLabel}
          roundCount={rows.length}
          settledCount={settledCount}
          openAccruingCount={openAccruingCount}
          scheduledCount={scheduledCount}
          awaitingTransferCount={awaitingTransferCount}
          verifiedSettledVnd={verifiedSettledVnd.toString()}
          pendingCommitmentVnd={pendingCommitmentVnd.toString()}
          totalCapVnd={totalCapVnd.toString()}
          serverOrigin={configuredServerOrigin}
          fallbackOrigin={canonicalOrigin}
        />

        {/* Screen-only live CSR 1:1 embed preview & 1-tap copy panel (hidden in A4 print) */}
        <CsrEmbedCopyPanel
          slug={campaign.slug}
          campaignTitle={safeTitle}
          serverOrigin={configuredServerOrigin}
          fallbackOrigin={canonicalOrigin}
        />

        {/* Print-only A4 archiving & signature block */}
        <footer data-csr-print-footer className="decree93-keep-together hidden border-t border-border pt-6 print:block">
          <p className="text-xs font-semibold text-fg">
            Bản lưu {certificateHeading} — đối chiếu độc lập trên sổ cái công khai Give.vn
          </p>
          <p className="mt-1 text-xs break-all text-muted tabular-nums">
            Ngày xuất bản lưu: {generatedAtText} (+07:00) · Xác thực tại:{" "}
            <span className="font-medium text-fg">{certificateQr.url}</span>
          </p>
          <div className="mt-6 grid grid-cols-2 gap-8 text-center text-xs text-fg">
            <div>
              <p className="font-semibold">Đại diện doanh nghiệp tài trợ</p>
              <p className="mt-1 text-muted">(Ký, ghi rõ họ tên và đóng dấu nếu có)</p>
              <div className="mt-14 border-b border-border" aria-hidden="true" />
            </div>
            <div>
              <p className="font-semibold">Đại diện đơn vị tổ chức chiến dịch</p>
              <p className="mt-1 text-muted">(Ký, ghi rõ họ tên và đóng dấu nếu có)</p>
              <div className="mt-14 border-b border-border" aria-hidden="true" />
            </div>
          </div>
        </footer>
      </div>
    </div>
  )
}
