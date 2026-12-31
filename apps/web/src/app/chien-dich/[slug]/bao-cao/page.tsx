import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"

import {
  extractLatestDossierReceivingAccount,
  PrintVerificationHeader,
  type PrintVerificationSummaryItem,
} from "@/components/campaign/PrintVerificationHeader"
import { Markdown } from "@/components/Markdown"
import { VerificationQrCard } from "@/components/report/VerificationQrCard"
import { ShareButtons } from "@/components/ShareButtons"
import { Badge } from "@/components/ui/Badge"
import { InfoTip } from "@/components/ui/InfoTip"
import { CheckBadgeIcon, ChevronDownIcon, ShieldIcon } from "@/components/ui/icons"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { siteOrigin } from "@/lib/auth/origin"
import {
  campaignReportHref,
  DOSSIER_DECREE_REFERENCE,
  DOSSIER_SPONSOR_OPEN_NOTE_PENDING,
  DOSSIER_SPONSOR_OPEN_NOTE_WITH_UNRECONCILED,
  isClosingDossierStatus,
  isAccruingOpenSponsorMatch,
  isEndedActiveSponsorMatch,
  isNotStartedActiveSponsorMatch,
  isReconciledSettledSponsorMatch,
  isUnreconciledFulfilledSponsorMatch,
  type CampaignDossierModel,
} from "@/lib/campaign-dossier"
import { csvFilenameSlug } from "@/lib/csv"
import { decree93DossierZipFilename } from "@/lib/decree-93-dossier-files"
import { DECREE_93_PRIVACY_NOTICE, formatVndBigInt } from "@/lib/decree-93-report"
import { formatVnd } from "@/lib/format"
import { buildBreadcrumbListJsonLd, buildCampaignReportJsonLd, safeJsonLd } from "@/lib/jsonld"
import { statementHref } from "@/lib/statement"
import type { BreakdownTone } from "@/lib/statement-breakdown"
import { loadPublicDecree93ReportData } from "@/server/decree-93-report/loader"

import { CampaignDossierCardExportButton } from "./CampaignDossierCardExportButton"
import { ReportToolbar } from "./ReportToolbar"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Printable Decree 93/2021 Campaign Transparency & Closing Dossier at
 * `/chien-dich/[slug]/bao-cao` (DOS/Give#417, upgraded in DOS/Give#648).
 *
 * Security, privacy & money invariants:
 * - Delegates all data fetching to `loadPublicDecree93ReportData` (strictly
 *   anonymous `dbAs()` ONLY — ZERO `dbService()`, ZERO cookies or session
 *   lookups, ZERO `organizer_id` / `review_note` / `updated_by`, ZERO donor
 *   PII, ZERO raw bank account numbers or transfer memos).
 * - Strictly gated on `SLUG_PATTERN` (<= 80 chars) + `isPublicStatus(status)`
 *   (404 for drafts, `in_review`, `changes_requested`, pre-launch `approved`,
 *   `suspended`, and `cancelled`) with `robots: { index: false, follow: false }`.
 * - Exact `BigInt` VND arithmetic via `bigIntLedger` with explicit
 *   `disbursementsExplainedPercent` (capped at 99% whenever any unexplained
 *   outflow exists), `isReconciled === false`, `isNonVndCampaign`,
 *   `excludedNonVndCount > 0`, and `isTruncated` caveats.
 * - Multi-page A4 print layout uses `.decree93-section` (never `.card` on long
 *   sections) and `overflow-x-auto print:overflow-visible decree93-table-wrap`
 *   on every table wrapper so PDF pagination never clips rows.
 */
const loadReportData = cache(async (slug: string) => loadPublicDecree93ReportData(slug, { origin: siteOrigin() }))

function formatShare(amountVnd: number, sharePercent: number): string {
  if (amountVnd <= 0) return "0%"
  if (sharePercent === 0) return "<1%"
  return `${sharePercent}%`
}

function barWidth(amountVnd: number, sharePercent: number): number {
  if (amountVnd <= 0) return 0
  return Math.min(100, Math.max(1, sharePercent))
}

function barToneClass(tone: BreakdownTone): string {
  if (tone === "warning") return "bg-warning"
  if (tone === "neutral") return "bg-muted"
  return "bg-primary"
}

function timelineLabel(dossier: CampaignDossierModel): string {
  const start = dossier.startsAtText ?? dossier.approvedAtText
  const end = dossier.outcomeAtText ?? dossier.endsAtText
  if (start && end) return `${start} – ${end}`
  if (start) return `Từ ${start}`
  if (end) return `Đến ${end}`
  return "Chưa ghi nhận mốc thời gian"
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const report = await loadReportData((await params).slug)
  if (!report) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }
  const { dossier, verificationQrs } = report
  const prefix = isClosingDossierStatus(dossier.status) ? "Hồ sơ quyết toán" : "Hồ sơ minh bạch"
  const title = `${prefix}: ${dossier.title}`
  const description =
    "Hồ sơ minh bạch tài chính và quyết toán công khai theo tinh thần Nghị định 93/2021/NĐ-CP: tổng hợp thu chi VND, lịch sử đổi tài khoản nhận, phân bổ giải ngân và báo cáo tổng kết."
  const ogImageUrl = `/chien-dich/${encodeURIComponent(dossier.slug)}/bao-cao/opengraph-image`
  return {
    title,
    description,
    alternates: {
      canonical: campaignReportHref(dossier.slug),
    },
    openGraph: {
      type: "article",
      siteName: "Give",
      locale: "vi_VN",
      url: verificationQrs.report.url,
      title,
      description,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: dossier.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  }
}

export default async function CampaignReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const report = await loadReportData((await params).slug)
  if (!report) notFound()

  const { dossier, bigIntLedger, verificationQrs, summaryExportJson, exportFilename, printCss } = report
  const safeCsvSlug = csvFilenameSlug(dossier.slug, "sao-ke")
  const dossierZipFilename = decree93DossierZipFilename(dossier.slug, dossier.generatedAtIso)
  const { ledger, caveats, links } = dossier
  const hasCategories = dossier.categories.length > 0
  const hasMilestones = dossier.milestones.length > 0
  const hasUnexplainedOut =
    caveats.hasUnexplainedOut || bigIntLedger.unexplainedOutCount > 0 || bigIntLedger.unexplainedOutVnd > 0n
  const showUnexplainedWarning = hasUnexplainedOut || caveats.hasUnexplainedInbound
  const fulfilledSponsorMatches = dossier.sponsorMatches.filter(isReconciledSettledSponsorMatch)
  const openSponsorMatches = dossier.sponsorMatches.filter((m) => !isReconciledSettledSponsorMatch(m))
  const hasAccruingOpenSponsorMatch = openSponsorMatches.some(isAccruingOpenSponsorMatch)
  const hasUnreconciledOpenSponsorMatch = openSponsorMatches.some(isUnreconciledFulfilledSponsorMatch)

  const explainedPercentText =
    bigIntLedger.disbursementsExplainedPercent !== null ? `${bigIntLedger.disbursementsExplainedPercent}%` : "Chưa chi"
  const explainedSubtext =
    bigIntLedger.disbursedVnd === 0n
      ? "Chưa phát sinh khoản chi"
      : hasUnexplainedOut
        ? "Tối đa 99% khi còn khoản chi chưa giải trình"
        : "Toàn bộ khoản chi đã có giải trình công khai"

  const unexplainedOutVndText = formatVndBigInt(bigIntLedger.unexplainedOutVnd)
  const unexplainedOutCountText = COUNT.format(bigIntLedger.unexplainedOutCount)
  const unexplainedOutSummary = `${unexplainedOutVndText} (${unexplainedOutCountText} khoản)`
  const printSummaryItems: PrintVerificationSummaryItem[] = [
    { label: "Tổng tiền vào", value: formatVndBigInt(bigIntLedger.paidVnd) },
    { label: "Đã giải ngân", value: formatVndBigInt(bigIntLedger.disbursedVnd) },
    { label: "Đã hoàn trả", value: formatVndBigInt(bigIntLedger.refundedVnd) },
    { label: "Số dư còn lại", value: formatVndBigInt(bigIntLedger.remainingVnd) },
    ...(hasUnexplainedOut
      ? [{ label: "Chưa giải trình", value: unexplainedOutSummary, tone: "warning" as const }]
      : []),
  ]
  const origin = siteOrigin()
  const reportPath = campaignReportHref(dossier.slug)
  const reportJsonLd = buildCampaignReportJsonLd({
    origin,
    slug: dossier.slug,
    title: dossier.title,
    documentTitle: dossier.documentTitle,
    description:
      "Hồ sơ minh bạch tài chính và quyết toán công khai theo tinh thần Nghị định 93/2021/NĐ-CP: tổng hợp thu chi VND, lịch sử đổi tài khoản nhận, phân bổ giải ngân và báo cáo tổng kết.",
    organizer: dossier.organizer
      ? {
          displayName: dossier.organizer.displayName,
          kind: dossier.organizer.kind,
          handle: dossier.organizer.handle,
        }
      : null,
    dateModified: dossier.lastStatementAt,
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(origin, [
    { name: "Trang chủ", path: "/" },
    { name: "Khám phá", path: "/chien-dich" },
    { name: dossier.title, path: links.campaignPath },
    { name: dossier.documentTitle, path: reportPath },
  ])

  return (
    <div
      className="decree93-report-root container-page pt-6 pb-16 sm:pt-8 lg:pb-24 print:pt-0 print:pb-0"
      data-campaign-dossier
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(reportJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      {/* Route-scoped A4 portrait print stylesheet (zero global CSS mutation). */}
      <style data-decree93-print-css>{printCss}</style>

      {/* Screen-only navigation & browser-local export toolbar */}
      <nav aria-label="Điều hướng hồ sơ" className="space-y-3 print:hidden">
        <Link
          href={links.campaignPath}
          className="-ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm break-words text-muted hover:text-fg hover:underline"
        >
          <span aria-hidden>←</span>
          <span>{dossier.title}</span>
        </Link>
        <ReportToolbar
          slug={dossier.slug}
          dossierZipFilename={dossierZipFilename}
          canonicalReportUrl={verificationQrs.report.url}
          statementUrl={links.statementPath}
          csvDownloadUrl={links.csvExportPath}
          csvFilename={`sao-ke-${safeCsvSlug}.csv`}
          summaryExportJson={summaryExportJson}
          jsonFilename={exportFilename}
        />
      </nav>

      {/* Shared Decree 93 A4 print verification letterhead (replaces screen header in @media print) */}
      <PrintVerificationHeader
        variant="report"
        campaignSlug={dossier.slug}
        campaignTitle={dossier.title}
        organizerName={dossier.organizer?.displayName ?? null}
        organizerVerified={dossier.organizer?.isVerified ?? false}
        organizerMeta={dossier.organizer ? dossier.organizer.kindLabel : null}
        receivingAccountMasked={extractLatestDossierReceivingAccount(dossier.accountChanges)}
        printedAtText={`${dossier.generatedAtText} (+07:00)`}
        printedAtIso={dossier.generatedAtIso}
        origin={verificationQrs.origin}
        canonicalUrl={verificationQrs.report.url}
        secondaryVerificationLabel="Sao kê đối chiếu"
        secondaryVerificationUrl={verificationQrs.statement.url}
        contextNote={`${dossier.documentTitle} · ${dossier.typeLabel} · Trạng thái: ${dossier.statusLabel}`}
        summaryItems={printSummaryItems}
        qr={verificationQrs.report}
      />

      {/* Screen document header (hidden in print so zero duplicate masthead prints on Page 1) */}
      <header className="mt-6 space-y-3 border-b border-border pb-6 print:hidden">
        <p className="text-sm font-semibold text-muted">Give · Hồ sơ công khai theo {DOSSIER_DECREE_REFERENCE}</p>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone={caveats.isInterim ? "info" : "brand"} wrap>
            {dossier.documentBadgeLabel}
          </Badge>
          <Badge tone={dossier.type === "back" ? "accent" : "brand"} wrap>
            {dossier.typeLabel}
          </Badge>
          <Badge tone="neutral" wrap>
            {dossier.statusLabel}
          </Badge>
        </div>

        <h1 className="text-h1-phone tracking-tight sm:text-h1">{dossier.documentTitle}</h1>
        <p className="text-h2 text-fg">{dossier.title}</p>
        {dossier.summary && <p className="max-w-[68ch] text-fg">{dossier.summary}</p>}
        <div data-dossier-share className="space-y-2 pt-2">
          <ShareButtons
            path={campaignReportHref(dossier.slug)}
            title={`${dossier.documentTitle}: ${dossier.title}`}
            origin={verificationQrs.origin}
            campaignId={dossier.campaignId}
            surface="report"
            shareText={`Xem ${dossier.documentTitle.toLowerCase()} theo ${DOSSIER_DECREE_REFERENCE} của chiến dịch "${dossier.title}" trên Give.`}
            statementCaption={{
              title: dossier.title,
              slug: dossier.slug,
              variant: "dossier",
              asset: bigIntLedger.asset,
              paidVnd: bigIntLedger.paidVnd.toString(),
              disbursedVnd: bigIntLedger.disbursedVnd.toString(),
              refundedVnd: bigIntLedger.refundedVnd.toString(),
              remainingVnd: bigIntLedger.remainingVnd.toString(),
              unexplainedOutCount: bigIntLedger.unexplainedOutCount,
              unexplainedOutVnd: bigIntLedger.unexplainedOutVnd.toString(),
              explainedPercent: bigIntLedger.disbursementsExplainedPercent,
              isInterim: caveats.isInterim,
              isReconciled: bigIntLedger.isReconciled,
            }}
          />
          <CampaignDossierCardExportButton
            input={{
              campaignTitle: dossier.title,
              slug: dossier.slug,
              organizerName: dossier.organizer?.displayName ?? null,
              organizerVerified: dossier.organizer?.isVerified ?? false,
              organizerKindLabel: dossier.organizer?.kindLabel ?? null,
              isInterim: caveats.isInterim,
              isReconciled: bigIntLedger.isReconciled,
              asset: bigIntLedger.asset,
              isNonVndCampaign: bigIntLedger.isNonVndCampaign,
              excludedNonVndCount: bigIntLedger.excludedNonVndCount,
              paidVnd: bigIntLedger.paidVnd.toString(),
              disbursedVnd: bigIntLedger.disbursedVnd.toString(),
              refundedVnd: bigIntLedger.refundedVnd.toString(),
              remainingVnd: bigIntLedger.remainingVnd.toString(),
              explainedOutVnd: bigIntLedger.explainedOutVnd.toString(),
              unexplainedOutVnd: bigIntLedger.unexplainedOutVnd.toString(),
              unexplainedOutCount: bigIntLedger.unexplainedOutCount,
              disbursementsExplainedPercent: bigIntLedger.disbursementsExplainedPercent,
              lastStatementAt: dossier.lastStatementAt,
              generatedAt: dossier.generatedAtIso,
              origin: verificationQrs.origin,
            }}
          />
        </div>
      </header>

      {/* Screen-only scannable 4-number headline summary strip above Section 1 (print uses PrintVerificationHeader) */}
      <section aria-label="Tóm tắt tài chính nhanh" data-dossier-screen-summary className="mt-6 print:hidden">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="min-w-0 rounded-md bg-surface p-4">
            <dt className="text-sm font-medium text-muted">Tiền vào</dt>
            <dd className="mt-1 text-h3 break-words text-fg tabular-nums">{formatVndBigInt(bigIntLedger.paidVnd)}</dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {dossier.type === "back"
                ? `${COUNT.format(ledger.backersCount)} người đồng hành`
                : `${COUNT.format(ledger.supportersCount)} lượt ủng hộ`}
            </dd>
          </div>

          <div className="min-w-0 rounded-md bg-surface p-4">
            <dt className="text-sm font-medium text-muted">Đã giải ngân</dt>
            <dd className="mt-1 text-h3 break-words text-fg tabular-nums">
              {formatVndBigInt(bigIntLedger.disbursedVnd)}
            </dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {bigIntLedger.disbursedSharePercent !== null
                ? `${bigIntLedger.disbursedSharePercent}% tiền vào`
                : "Chưa phát sinh"}
            </dd>
          </div>

          <div className="min-w-0 rounded-md bg-surface p-4">
            <dt className="text-sm font-medium text-muted">Số dư</dt>
            <dd className="mt-1 text-h3 break-words text-primary tabular-nums">
              {formatVndBigInt(bigIntLedger.remainingVnd)}
            </dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {bigIntLedger.refundedVnd > 0n
                ? `Đã hoàn ${formatVndBigInt(bigIntLedger.refundedVnd)}`
                : "Còn lại trên tài khoản"}
            </dd>
          </div>

          <div className="min-w-0 rounded-md bg-surface p-4">
            <dt className="text-sm font-medium text-muted">Giải trình</dt>
            <dd
              className={clsx(
                "mt-1 text-h3 break-words tabular-nums",
                hasUnexplainedOut
                  ? "text-warning"
                  : bigIntLedger.disbursementsExplainedPercent === 100
                    ? "text-primary"
                    : "text-fg"
              )}
            >
              {explainedPercentText}
            </dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {bigIntLedger.disbursedVnd === 0n
                ? "Chưa phát sinh khoản chi"
                : hasUnexplainedOut
                  ? bigIntLedger.unexplainedOutCount > 0
                    ? `Còn ${unexplainedOutCountText} khoản chưa giải trình`
                    : `Còn ${unexplainedOutVndText} chưa giải trình`
                  : "Đã giải trình công khai"}
            </dd>
          </div>
        </dl>

        {(!bigIntLedger.isReconciled || bigIntLedger.isNonVndCampaign) && (
          <p
            role="note"
            data-dossier-screen-summary-caveat
            className="mt-3 rounded-md bg-warning-soft px-4 py-3 text-sm text-fg"
          >
            <span className="font-semibold text-warning">Lưu ý đối chiếu: </span>
            {bigIntLedger.isNonVndCampaign && `Chiến dịch khai báo đơn vị tiền tệ ${bigIntLedger.asset} (ngoài VND). `}
            {!bigIntLedger.isReconciled && "Số liệu tổng hợp thu – chi cần đối chiếu bổ sung. "}
            <a href="#dossier-ledger-heading" className="link font-medium">
              Xem chi tiết ở Mục 2 ↓
            </a>
          </p>
        )}
      </section>

      {caveats.isInterim && (
        <div
          role="note"
          data-dossier-interim
          className="decree93-keep-together mt-4 rounded-md bg-surface p-4 text-sm text-fg [print-color-adjust:exact] print:break-inside-avoid"
        >
          <p className="font-semibold text-fg">Hồ sơ đang được cập nhật</p>
          <p className="mt-1 max-w-[68ch] text-muted">
            Chiến dịch hiện ở trạng thái {dossier.statusLabel.toLowerCase()}. Các số liệu VND dưới đây phản ánh sao kê
            đã ghi nhận tới{" "}
            <span className="font-medium text-fg">{dossier.lastStatementAtText ?? dossier.generatedAtText}</span> và sẽ
            tiếp tục thay đổi cho tới khi chiến dịch kết thúc.
          </p>
        </div>
      )}

      <div className="mt-8 space-y-8 print:mt-6 print:space-y-6">
        {/* Section 1: Campaign & Organizer Identity */}
        <section
          aria-labelledby="dossier-identity-heading"
          className="decree93-section rounded-md border border-border bg-raised p-4 sm:p-6"
        >
          <h2 id="dossier-identity-heading" className="text-h2">
            1. Thông tin chiến dịch &amp; đơn vị tổ chức
          </h2>

          <dl className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Đơn vị / cá nhân tổ chức</dt>
              <dd className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-base font-semibold text-fg">
                {dossier.organizer ? (
                  <>
                    {dossier.organizer.profilePath ? (
                      <Link href={dossier.organizer.profilePath} className="link print:text-fg print:no-underline">
                        {dossier.organizer.displayName}
                      </Link>
                    ) : (
                      <span>{dossier.organizer.displayName}</span>
                    )}
                    {dossier.organizer.isVerified && (
                      <CheckBadgeIcon width={16} height={16} className="shrink-0 text-primary" />
                    )}
                    <Badge tone={dossier.organizer.isVerified ? "brand" : "neutral"} wrap>
                      {dossier.organizer.verificationLabel}
                    </Badge>
                    <span className="text-sm font-normal text-muted">({dossier.organizer.kindLabel})</span>
                  </>
                ) : (
                  <span className="font-normal text-muted">Chưa có thông tin công khai</span>
                )}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Mục tiêu gây quỹ (VND)</dt>
              <dd className="mt-1 text-base font-semibold text-fg tabular-nums">
                {formatVnd(ledger.goalAmountVnd)} ({ledger.goalProgressPercent}% mục tiêu)
              </dd>
            </div>

            {dossier.beneficiaryName && (
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Đối tượng thụ hưởng</dt>
                <dd className="mt-1 text-base text-fg">
                  <span className="font-medium">{dossier.beneficiaryName}</span>
                  {dossier.beneficiaryRelation && (
                    <span className="text-sm text-muted"> · {dossier.beneficiaryRelation}</span>
                  )}
                </dd>
              </div>
            )}

            {dossier.categoryName && (
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Lĩnh vực</dt>
                <dd className="mt-1 text-base text-fg">{dossier.categoryName}</dd>
              </div>
            )}

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Thời gian thực hiện</dt>
              <dd className="mt-1 text-base text-fg tabular-nums">{timelineLabel(dossier)}</dd>
            </div>

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Sao kê cập nhật gần nhất</dt>
              <dd className="mt-1 text-base text-fg tabular-nums">
                {dossier.lastStatementAtText ?? "Chưa có giao dịch sao kê"}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Thời điểm xuất hồ sơ</dt>
              <dd className="mt-1 text-base text-fg tabular-nums">{dossier.generatedAtText} (+07:00)</dd>
            </div>

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Sao kê đối chiếu công khai</dt>
              <dd className="mt-1 text-sm break-words text-fg">
                <Link href={links.statementPath} className="link print:text-fg print:no-underline">
                  {verificationQrs.statement.url}
                </Link>
              </dd>
            </div>
          </dl>
        </section>

        {/* Section 2: Exact BigInt Reconciled VND Ledger Summary */}
        <section
          aria-labelledby="dossier-ledger-heading"
          className="decree93-section rounded-md border border-border bg-raised p-4 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary [print-color-adjust:exact]">
              <ShieldIcon width={20} height={20} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="dossier-ledger-heading" className="text-h2">
                  2. Tổng hợp thu – chi tài khoản nhận (VND)
                </h2>
                <InfoTip id="dossier-ledger-precision-info" label="Giải thích cách tính chính xác số liệu thu chi VND">
                  Số liệu được cộng dồn bằng số nguyên chính xác đến từng đồng Việt Nam (BigInt), không làm tròn dấu
                  phẩy động. Tỷ lệ chi đã giải trình chỉ đạt 100% khi không còn khoản chi nào thiếu giải trình công
                  khai.
                </InfoTip>
              </div>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">
                Tổng hợp tiền vào, tiền đã giải ngân và số dư còn lại từ sao kê công khai của tài khoản nhận chiến dịch.
              </p>
            </div>
          </div>

          {/* Non-VND campaign & reconciliation warnings */}
          {bigIntLedger.isNonVndCampaign && (
            <div
              role="note"
              data-dossier-non-vnd-campaign-warning
              className="mt-4 rounded-md bg-warning-soft p-4 text-sm text-fg [print-color-adjust:exact]"
            >
              <p className="font-semibold text-warning">Lưu ý đơn vị tiền tệ ({bigIntLedger.asset})</p>
              <p className="mt-1 max-w-[68ch]">
                Chiến dịch này khai báo đơn vị tiền tệ chính là{" "}
                <span className="font-semibold">{bigIntLedger.asset}</span> (không phải VND). Các bảng tổng hợp theo
                Nghị định 93/2021 chỉ áp dụng cho khoản thu chi VND — vui lòng đối chiếu thêm trên sao kê giao dịch gốc.
              </p>
            </div>
          )}

          {!bigIntLedger.isReconciled && (
            <div
              role="note"
              data-dossier-reconciliation-warning
              className="mt-4 rounded-md bg-warning-soft p-4 text-sm text-fg [print-color-adjust:exact]"
            >
              <p className="font-semibold text-warning">Lưu ý: Sổ cái tổng hợp cần đối chiếu bổ sung</p>
              <p className="mt-1 max-w-[68ch]">
                Một số chỉ tiêu tổng hợp thu – chi hiện chưa khớp hoàn toàn đẳng thức kế toán tại thời điểm xuất báo
                cáo. Người xem vui lòng đối chiếu trực tiếp trên sao kê công khai và tệp CSV đi kèm.
              </p>
            </div>
          )}

          {bigIntLedger.excludedNonVndCount > 0 && (
            <div
              role="note"
              data-dossier-excluded-non-vnd-warning
              className="mt-4 rounded-md bg-surface p-4 text-sm text-fg [print-color-adjust:exact]"
            >
              <p className="font-semibold text-fg">Đã tách riêng giao dịch ngoài VND</p>
              <p className="mt-1 max-w-[68ch] text-muted tabular-nums">
                Đã loại trừ{" "}
                <span className="font-semibold text-fg">
                  {COUNT.format(bigIntLedger.excludedNonVndCount)} giao dịch tiền ra
                </span>{" "}
                không sử dụng VND khỏi các bảng tổng hợp VND để tránh cộng gộp khác đơn vị tiền tệ.
              </p>
            </div>
          )}

          {/* Headline VND & explained-ratio metrics */}
          <dl className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3">
            <div className="decree93-keep-together min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Tổng tiền vào tài khoản</dt>
              <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVndBigInt(bigIntLedger.paidVnd)}</dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {dossier.type === "back"
                  ? `${COUNT.format(ledger.backersCount)} người đồng hành`
                  : `${COUNT.format(ledger.supportersCount)} lượt ủng hộ`}
              </p>
            </div>

            <div className="decree93-keep-together min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Đã giải ngân</dt>
              <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVndBigInt(bigIntLedger.disbursedVnd)}</dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {bigIntLedger.disbursedSharePercent !== null
                  ? `${bigIntLedger.disbursedSharePercent}% tổng tiền vào`
                  : "Chưa phát sinh"}
              </p>
            </div>

            <div
              data-dossier-explained-ratio
              className="decree93-keep-together min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]"
            >
              <dt className="text-sm font-medium text-muted">Tỷ lệ chi đã giải trình (%)</dt>
              <dd
                className={clsx(
                  "mt-1 text-h3 tabular-nums",
                  hasUnexplainedOut
                    ? "text-warning"
                    : bigIntLedger.disbursementsExplainedPercent === 100
                      ? "text-primary"
                      : "text-fg"
                )}
              >
                {explainedPercentText}
              </dd>
              <p className="mt-1 text-sm text-muted">{explainedSubtext}</p>
            </div>

            <div className="decree93-keep-together min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Đã hoàn trả</dt>
              <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVndBigInt(bigIntLedger.refundedVnd)}</dd>
              <p className="mt-1 text-sm text-muted">
                {dossier.type === "back" ? "Hoàn lại người đồng hành" : "Hoàn lại người ủng hộ"}
              </p>
            </div>

            <div className="decree93-keep-together min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Số dư còn lại</dt>
              <dd className="mt-1 text-h3 text-primary tabular-nums">{formatVndBigInt(bigIntLedger.remainingVnd)}</dd>
              <p className="mt-1 text-sm text-muted">Tổng vào trừ đã chi và hoàn</p>
            </div>
          </dl>

          {/* Detailed VND accounting table */}
          <Table
            regionLabel="Bảng tổng hợp thu chi tài khoản nhận (VND)"
            wrapperClassName="decree93-table-wrap mt-6"
            className="border-collapse"
          >
            <TableHeader className="bg-raised">
              <TableRow className="hover:bg-raised">
                <TableHead className="px-0 py-2 pr-4 font-semibold">Khoản mục (VND)</TableHead>
                <TableHead className="px-0 py-2 pr-4 font-semibold">Ghi chú đối chiếu</TableHead>
                <TableHead numeric className="px-0 py-2 font-semibold">
                  Số tiền
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="tabular-nums">
              <TableRow>
                <TableHead scope="row" className="px-0 py-3 pr-4 align-top font-medium text-fg">
                  Tiền ủng hộ / đóng góp thực nhận
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  {dossier.type === "back"
                    ? `Tổng cam kết: ${formatVnd(ledger.pledgedVnd)} (${COUNT.format(ledger.backersCount)} người đồng hành)`
                    : `${COUNT.format(ledger.supportersCount)} lượt ủng hộ đã ghi nhận`}
                </TableCell>
                <TableCell numeric className="px-0 py-3 font-semibold">
                  {formatVndBigInt(bigIntLedger.donationsInVnd)}
                </TableCell>
              </TableRow>

              {bigIntLedger.matchedIncomingVnd !== null && bigIntLedger.unmatchedIncomingVnd !== null && (
                <>
                  <TableRow>
                    <TableHead scope="row" className="px-0 py-2 pr-4 pl-4 align-top font-normal text-muted">
                      • Đã khớp mã ủng hộ / cam kết
                    </TableHead>
                    <TableCell className="px-0 py-2 pr-4 text-muted">
                      Khớp tự động hoặc đối soát mã tham chiếu
                    </TableCell>
                    <TableCell numeric className="px-0 py-2">
                      {formatVndBigInt(bigIntLedger.matchedIncomingVnd)}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableHead scope="row" className="px-0 py-2 pr-4 pl-4 align-top font-normal text-muted">
                      • Tiền vào chưa khớp mã
                    </TableHead>
                    <TableCell className="px-0 py-2 pr-4 text-muted">
                      Chuyển khoản trực tiếp không kèm mã hoặc chờ đối soát
                      {ledger.unexplainedInboundCount !== null && ledger.unexplainedInboundCount > 0
                        ? ` (${COUNT.format(ledger.unexplainedInboundCount)} khoản chưa giải trình)`
                        : ""}
                    </TableCell>
                    <TableCell numeric className="px-0 py-2">
                      {formatVndBigInt(bigIntLedger.unmatchedIncomingVnd)}
                    </TableCell>
                  </TableRow>
                </>
              )}

              <TableRow>
                <TableHead scope="row" className="px-0 py-3 pr-4 align-top font-medium text-fg">
                  Khoản tiền vào không phải ủng hộ
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Tiền nạp bù, lãi ngân hàng hoặc hoàn phí (không tính vào tiến độ mục tiêu)
                </TableCell>
                <TableCell numeric className="px-0 py-3">
                  {formatVndBigInt(bigIntLedger.otherInVnd)}
                </TableCell>
              </TableRow>

              <TableRow className="bg-surface/60 [print-color-adjust:exact]">
                <TableHead scope="row" className="px-0 py-3 pr-4 align-top font-semibold text-fg">
                  Tổng tiền vào tài khoản nhận
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Bằng tiền ủng hộ thực nhận + khoản vào không phải ủng hộ
                </TableCell>
                <TableCell numeric className="px-0 py-3 font-bold">
                  {formatVndBigInt(bigIntLedger.paidVnd)}
                </TableCell>
              </TableRow>

              <TableRow>
                <TableHead scope="row" className="px-0 py-3 pr-4 align-top font-medium text-fg">
                  Chi đã giải trình
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  {ledger.evidenceCount !== null
                    ? `${COUNT.format(ledger.evidenceCount)} ảnh hóa đơn / biên nhận công khai`
                    : "Có nội dung giải trình trên sao kê công khai"}
                </TableCell>
                <TableCell numeric className="px-0 py-3">
                  {formatVndBigInt(bigIntLedger.explainedOutVnd)}
                </TableCell>
              </TableRow>

              <TableRow>
                <TableHead
                  scope="row"
                  className={clsx(
                    "px-0 py-3 pr-4 align-top font-medium",
                    hasUnexplainedOut ? "text-warning" : "text-fg"
                  )}
                >
                  Chi chưa giải trình
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  {bigIntLedger.unexplainedOutCount > 0
                    ? `${COUNT.format(bigIntLedger.unexplainedOutCount)} khoản tiền ra chưa có giải trình`
                    : "0 khoản chưa giải trình"}
                </TableCell>
                <TableCell
                  numeric
                  className={clsx("px-0 py-3 font-semibold", hasUnexplainedOut ? "text-warning" : "text-fg")}
                >
                  {formatVndBigInt(bigIntLedger.unexplainedOutVnd)}
                </TableCell>
              </TableRow>

              <TableRow className="bg-surface/60 [print-color-adjust:exact]">
                <TableHead scope="row" className="px-0 py-3 pr-4 align-top font-semibold text-fg">
                  Tổng đã giải ngân (ròng sau hoàn chuyển)
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Gồm chi đã giải trình và chi chưa giải trình
                </TableCell>
                <TableCell numeric className="px-0 py-3 font-bold">
                  {formatVndBigInt(bigIntLedger.disbursedVnd)}
                </TableCell>
              </TableRow>

              <TableRow>
                <TableHead scope="row" className="px-0 py-3 pr-4 align-top font-medium text-fg">
                  Đã hoàn trả
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Các khoản hoàn lại cho người ủng hộ / đồng hành
                </TableCell>
                <TableCell numeric className="px-0 py-3">
                  {formatVndBigInt(bigIntLedger.refundedVnd)}
                </TableCell>
              </TableRow>

              <TableRow className="bg-primary-soft/60 [print-color-adjust:exact]">
                <TableHead scope="row" className="px-0 py-3 pr-4 align-top font-semibold text-fg">
                  Số dư còn lại trên sổ cái sao kê
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  max(0, Tổng tiền vào − Tổng đã giải ngân − Đã hoàn trả)
                </TableCell>
                <TableCell numeric className="px-0 py-3 font-bold text-primary">
                  {formatVndBigInt(bigIntLedger.remainingVnd)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>

          {/* 2.1. Corporate Sponsor Matching Disclosure (DOS/Give#490) */}
          {dossier.sponsorMatches.length > 0 && (
            <div data-dossier-sponsor-matches className="mt-6 space-y-5 border-t border-border pt-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-h3">2.1. Công bố tài trợ đối ứng doanh nghiệp (1:1)</h3>
                  <p className="mt-1 max-w-[68ch] text-sm text-muted">
                    Tách bạch giữa các khoản tài trợ đối ứng đã chuyển khoản thực tế qua sao kê ngân hàng và các khoản
                    cam kết đang mở hoặc chờ doanh nghiệp chuyển khoản.
                  </p>
                </div>
                <Link
                  href={`/chien-dich/${encodeURIComponent(dossier.slug)}/doi-ung`}
                  data-dossier-sponsor-certificate-link
                  className="inline-flex min-h-11 shrink-0 items-center text-sm link font-medium print:hidden"
                >
                  Xem &amp; in Chứng nhận Tác động Đối ứng 1:1 (A4) →
                </Link>
              </div>

              {fulfilledSponsorMatches.length > 0 && (
                <div data-dossier-sponsor-fulfilled className="space-y-3">
                  <h4 className="text-sm font-semibold text-fg">Đã đối soát sao kê ngân hàng</h4>
                  <Table
                    regionLabel="Bảng tài trợ đối ứng doanh nghiệp đã đối soát sao kê"
                    wrapperClassName="decree93-table-wrap"
                    scrollHint
                    className="border-collapse"
                  >
                    <TableHeader className="bg-raised">
                      <TableRow className="hover:bg-raised">
                        <TableHead className="px-0 py-2 pr-4 font-semibold">Doanh nghiệp tài trợ</TableHead>
                        <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                          Hạn mức cam kết
                        </TableHead>
                        <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                          Thực chuyển qua sao kê
                        </TableHead>
                        <TableHead numeric className="px-0 py-2 font-semibold">
                          Ngày ghi sổ
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="tabular-nums">
                      {fulfilledSponsorMatches.map((match) => (
                        <TableRow
                          key={match.id}
                          data-dossier-sponsor-row={match.id}
                          data-dossier-sponsor-status={match.status}
                        >
                          <TableCell className="px-0 py-3 pr-4 font-medium">{match.sponsorName}</TableCell>
                          <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                            {formatVnd(match.matchCapVnd)}
                          </TableCell>
                          <TableCell numeric className="px-0 py-3 pr-4 font-semibold text-primary">
                            {formatVnd(match.verifiedAmountVnd ?? 0)}
                          </TableCell>
                          <TableCell numeric className="px-0 py-3 text-muted">
                            {match.transferDateText ?? "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <p
                    role="note"
                    data-dossier-sponsor-fulfilled-note
                    className="rounded-md bg-primary-soft/60 p-3 text-sm text-fg [print-color-adjust:exact]"
                  >
                    Khoản này đã nằm trong mục &apos;Khoản tiền vào không phải ủng hộ&apos; và &apos;Tổng tiền vào tài
                    khoản nhận&apos; ở bảng trên — không cộng trùng.
                  </p>
                </div>
              )}

              {openSponsorMatches.length > 0 && (
                <div data-dossier-sponsor-open className="space-y-3">
                  <h4 className="text-sm font-semibold text-fg">
                    {hasAccruingOpenSponsorMatch
                      ? "Đang mở / chờ chuyển khoản & đối soát"
                      : "Chờ chuyển khoản / đối soát sao kê"}
                  </h4>
                  <Table
                    regionLabel={
                      hasAccruingOpenSponsorMatch
                        ? "Bảng tài trợ đối ứng doanh nghiệp đang mở hoặc chờ đối soát sao kê"
                        : "Bảng tài trợ đối ứng doanh nghiệp chờ chuyển khoản hoặc đối soát sao kê"
                    }
                    wrapperClassName="decree93-table-wrap"
                    scrollHint
                    className="border-collapse"
                  >
                    <TableHeader className="bg-raised">
                      <TableRow className="hover:bg-raised">
                        <TableHead className="px-0 py-2 pr-4 font-semibold">Doanh nghiệp tài trợ</TableHead>
                        <TableHead className="px-0 py-2 pr-4 font-semibold">Trạng thái</TableHead>
                        <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                          Hạn mức cam kết
                        </TableHead>
                        <TableHead numeric className="px-0 py-2 font-semibold">
                          Cam kết đối ứng 1:1 tạm tính
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="tabular-nums">
                      {openSponsorMatches.map((match) => (
                        <TableRow
                          key={match.id}
                          data-dossier-sponsor-row={match.id}
                          data-dossier-sponsor-status={match.status}
                        >
                          <TableCell className="px-0 py-3 pr-4 font-medium">{match.sponsorName}</TableCell>
                          <TableCell className="px-0 py-3 pr-4">
                            <Badge
                              tone={match.statusTone}
                              wrap
                              data-dossier-sponsor-status-badge
                              className={clsx(
                                "[print-color-adjust:exact]",
                                (match.isExhaustedActive || isEndedActiveSponsorMatch(match)) && "border border-border"
                              )}
                            >
                              {match.statusLabel}
                            </Badge>
                            {match.isExhaustedActive && (
                              <p className="mt-1 text-xs text-muted">
                                Hạn mức đối ứng còn lại {formatVnd(0)} · đóng góp mới không phát sinh thêm đối ứng
                              </p>
                            )}
                            {isEndedActiveSponsorMatch(match) && (
                              <p className="mt-1 text-xs text-muted">
                                Đã hết thời gian áp dụng · đóng góp mới không phát sinh thêm đối ứng
                              </p>
                            )}
                            {isNotStartedActiveSponsorMatch(match) && (
                              <p className="mt-1 text-xs text-muted">
                                Đợt đối ứng chưa bắt đầu · đóng góp trước ngày mở đợt chưa phát sinh đối ứng
                              </p>
                            )}
                            {match.isUnreconciledFulfilled && (
                              <p className="mt-1 text-xs text-muted">
                                Đang chờ khớp bút toán thực chuyển trên sao kê công khai
                              </p>
                            )}
                          </TableCell>
                          <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                            {formatVnd(match.matchCapVnd)}
                          </TableCell>
                          <TableCell numeric className="px-0 py-3 font-semibold">
                            {formatVnd(match.matchedCommitmentVnd)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <p
                    role="note"
                    data-dossier-sponsor-open-note
                    className="rounded-md bg-surface p-3 text-sm text-muted [print-color-adjust:exact]"
                  >
                    {hasUnreconciledOpenSponsorMatch
                      ? DOSSIER_SPONSOR_OPEN_NOTE_WITH_UNRECONCILED
                      : DOSSIER_SPONSOR_OPEN_NOTE_PENDING}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Unexplained transactions caveat */}
          {showUnexplainedWarning && (
            <div
              role="note"
              data-dossier-unexplained-warning
              className="mt-6 rounded-md bg-warning-soft p-4 text-sm text-fg [print-color-adjust:exact]"
            >
              <p className="font-semibold text-warning">Lưu ý: Còn giao dịch chưa được giải trình</p>
              <p className="mt-1 max-w-[68ch] tabular-nums">
                {hasUnexplainedOut && (
                  <>
                    Còn{" "}
                    <span className="font-semibold">
                      {COUNT.format(bigIntLedger.unexplainedOutCount)} khoản tiền ra (
                      {formatVndBigInt(bigIntLedger.unexplainedOutVnd)})
                    </span>{" "}
                    chưa có giải trình từ người tổ chức.{" "}
                  </>
                )}
                {caveats.hasUnexplainedInbound && ledger.unexplainedInboundCount !== null && (
                  <>
                    Còn{" "}
                    <span className="font-semibold">{COUNT.format(ledger.unexplainedInboundCount)} khoản tiền vào</span>{" "}
                    chưa khớp mã hoặc chưa có giải trình.{" "}
                  </>
                )}
                Người xem cần đối chiếu thêm trên sao kê công khai trước khi xem đây là quyết toán hoàn tất.
              </p>
              <p className="mt-2 print:hidden">
                <Link href={links.unexplainedStatementPath} className="link">
                  Xem các giao dịch chưa giải trình trên sao kê →
                </Link>
              </p>
            </div>
          )}

          {/* Own-account transfer note */}
          {ledger.ownTransferVnd > 0 && (
            <p className="mt-4 text-sm text-muted tabular-nums">
              Đã loại trừ <span className="font-medium text-fg">{formatVnd(ledger.ownTransferVnd)}</span> giao dịch
              chuyển tiền giữa tài khoản cũ và tài khoản mới sau khi đổi tài khoản nhận đã duyệt (không cộng trùng vào
              tổng tiền vào hay tổng đã giải ngân).
            </p>
          )}

          {/* Back-campaign refund owed / payments stopped caveats */}
          {caveats.hasRefundOwed && (
            <div
              role="note"
              data-dossier-refund-owed
              className="mt-4 rounded-md bg-warning-soft p-4 text-sm text-fg [print-color-adjust:exact]"
            >
              <p className="font-semibold text-warning">Số tiền dự án còn phải hoàn trả</p>
              <p className="mt-1 tabular-nums">
                Hiện còn <span className="font-semibold">{formatVnd(ledger.refundOwedVnd)}</span> thuộc diện hoàn trả
                chưa được ghi nhận hoàn tất trên sao kê.
              </p>
            </div>
          )}

          {ledger.paymentsStoppedAt && (
            <p className="mt-4 text-sm text-muted">
              Đã dừng yêu cầu thanh toán cam kết từ ngày {ledger.paymentsStoppedAtText}
              {ledger.paymentsStoppedNote ? `: ${ledger.paymentsStoppedNote}` : "."}
            </p>
          )}
        </section>

        {/* Section 3: Receiving Account Swap Disclosures */}
        <section
          aria-labelledby="dossier-account-changes-heading"
          className="decree93-section rounded-md border border-border bg-raised p-4 sm:p-6"
        >
          <h2 id="dossier-account-changes-heading" className="text-h2">
            3. Lịch sử thay đổi tài khoản nhận
          </h2>

          {dossier.accountChanges.length > 0 ? (
            <>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">
                Mọi lần thay đổi tài khoản nhận trong thời gian chiến dịch đều qua kiểm duyệt tài chính. Giao dịch trước
                và sau thời điểm đổi được gắn với chiến dịch theo mốc ghi sổ của ngân hàng; số tài khoản gốc không hiển
                thị đầy đủ để bảo vệ an toàn giao dịch.
              </p>
              <ol className="mt-4 space-y-3 border-t border-border pt-4" data-dossier-account-changes>
                {dossier.accountChanges.map((change, index) => (
                  <li
                    key={change.id}
                    className={clsx(
                      "decree93-keep-together min-w-0 rounded-md bg-surface p-3 text-sm [print-color-adjust:exact]",
                      index >= 6 &&
                        "[contain-intrinsic-size:auto_96px] [content-visibility:auto] print:[content-visibility:visible]"
                    )}
                  >
                    <p className="font-semibold text-fg tabular-nums">{change.changedAtText}</p>
                    <p className="mt-1 break-words text-fg">{change.description}</p>
                    {change.publicNote && <p className="mt-1 break-words text-muted">Ghi chú: {change.publicNote}</p>}
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="mt-3 text-sm text-muted">
              Không có thay đổi tài khoản nhận nào được ghi nhận trong suốt thời gian chiến dịch.
            </p>
          )}
        </section>

        {/* Section 4: Category & Milestone Disbursement Allocation */}
        <section
          aria-labelledby="dossier-allocation-heading"
          className="decree93-section rounded-md border border-border bg-raised p-4 [contain-intrinsic-size:auto_320px] [content-visibility:auto] sm:p-6 print:[content-visibility:visible]"
        >
          <h2 id="dossier-allocation-heading" className="text-h2">
            4. Phân bổ giải ngân theo danh mục &amp; mốc mục tiêu
          </h2>

          {caveats.isBreakdownTruncated && (
            <div
              role="note"
              data-dossier-truncated-warning
              className="mt-4 rounded-md bg-warning-soft p-4 text-sm text-fg [print-color-adjust:exact]"
            >
              <p className="font-semibold text-warning">
                {dossier.milestoneSource === "rollup"
                  ? "Phân bổ danh mục chưa quét hết toàn bộ sao kê"
                  : "Phân bổ giải ngân chưa quét hết toàn bộ sao kê"}
              </p>
              <p className="mt-1 max-w-[68ch] tabular-nums">
                {dossier.milestoneSource === "rollup"
                  ? "Bảng phân bổ theo danh mục dưới đây tổng hợp từ "
                  : "Bảng phân bổ theo danh mục và theo mốc mục tiêu dưới đây tổng hợp từ "}
                <span className="font-semibold">
                  {COUNT.format(dossier.breakdownScannedRows ?? 0)} khoản tiền ra gần nhất
                </span>{" "}
                (giới hạn quét {COUNT.format(dossier.breakdownMaxRows ?? 0)} dòng). Chiến dịch có nhiều giao dịch hơn
                nên{" "}
                {dossier.milestoneSource === "rollup"
                  ? "tỷ trọng từng danh mục chưa đại diện cho 100% sao kê"
                  : "tỷ trọng theo danh mục và theo mốc mục tiêu chưa đại diện cho 100% sao kê"}
                ; vui lòng tải tệp CSV sao kê để kiểm tra đầy đủ.
                {dossier.milestoneSource === "rollup" &&
                  " Riêng bảng tổng hợp theo mốc mục tiêu và số liệu thu – chi ở Mục 2 vẫn tính trên toàn bộ giao dịch."}
              </p>
            </div>
          )}

          {caveats.isBreakdownUnavailable && (
            <div role="note" data-dossier-breakdown-unavailable className="mt-4 rounded-md bg-surface p-4 text-sm">
              <p className="font-semibold text-fg">
                {hasMilestones && dossier.milestoneSource === "none"
                  ? "Tạm thời không tải được bảng phân bổ danh mục và mốc mục tiêu"
                  : "Tạm thời không tải được bảng phân bổ danh mục"}
              </p>
              <p className="mt-1 max-w-[68ch] text-muted">
                Số liệu tổng hợp thu – chi ở Mục 2 vẫn đầy đủ.
                {hasMilestones && dossier.milestoneSource === "none"
                  ? " Số liệu giải ngân theo từng mốc mục tiêu được để trống (—) thay vì hiển thị 0."
                  : ""}{" "}
                Bạn có thể xem chi tiết từng khoản chi tại sao kê công khai hoặc tệp CSV đi kèm.
              </p>
            </div>
          )}

          {/* 4a. Category breakdown */}
          <div className="mt-6">
            <h3 className="text-h3">4.1. Theo danh mục chi</h3>
            {hasCategories ? (
              <Table
                regionLabel="Bảng phân bổ giải ngân theo danh mục chi"
                wrapperClassName="decree93-table-wrap mt-3"
                scrollHint
                className="border-collapse"
                data-dossier-categories
              >
                <TableHeader className="bg-raised">
                  <TableRow className="hover:bg-raised">
                    <TableHead className="px-0 py-2 pr-4 font-semibold">Danh mục chi</TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Số khoản
                    </TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Số tiền (VND)
                    </TableHead>
                    <TableHead numeric className="px-0 py-2 font-semibold">
                      Tỷ trọng
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {dossier.categories.map((item) => {
                    const filterHref =
                      item.category !== null
                        ? statementHref(dossier.slug, "out", 1, { category: item.category })
                        : item.key === "unexplained"
                          ? links.unexplainedStatementPath
                          : null
                    const pctText = formatShare(item.amountVnd, item.sharePercent)
                    const widthPct = barWidth(item.amountVnd, item.sharePercent)
                    return (
                      <TableRow key={item.key}>
                        <TableCell className="px-0 py-3 pr-4">
                          <div className="min-w-0">
                            {filterHref ? (
                              <Link
                                href={filterHref}
                                className={clsx(
                                  "font-medium underline-offset-4 hover:underline print:no-underline",
                                  item.tone === "warning" ? "text-warning" : "text-fg"
                                )}
                              >
                                {item.label}
                              </Link>
                            ) : (
                              <span
                                className={clsx("font-medium", item.tone === "warning" ? "text-warning" : "text-fg")}
                              >
                                {item.label}
                              </span>
                            )}
                            <div
                              aria-hidden="true"
                              className="mt-2 h-2 w-full max-w-60 overflow-hidden rounded bg-border [print-color-adjust:exact]"
                            >
                              <div
                                className={clsx("h-full rounded [print-color-adjust:exact]", barToneClass(item.tone))}
                                style={{ width: `${widthPct}%` }}
                              />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                          {COUNT.format(item.transactionCount)}
                        </TableCell>
                        <TableCell numeric className="px-0 py-3 pr-4 font-semibold">
                          {formatVnd(item.amountVnd)}
                        </TableCell>
                        <TableCell numeric className="px-0 py-3 text-muted">
                          {pctText}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            ) : (
              <p className="mt-2 text-sm text-muted">
                {caveats.isBreakdownUnavailable
                  ? "Chưa có dữ liệu phân bổ danh mục tại thời điểm này."
                  : "Chưa có khoản chi VND nào được ghi nhận trên sao kê của chiến dịch."}
              </p>
            )}

            {caveats.hasExcludedNonVnd && (
              <p className="mt-3 text-sm text-muted tabular-nums">
                Chỉ tổng hợp khoản chi bằng VND ({COUNT.format(caveats.excludedNonVndCount)} giao dịch tiền ra dùng đơn
                vị tiền khác không cộng vào bảng phân bổ VND).
              </p>
            )}
          </div>

          {/* 4b. Milestone allocation */}
          <div className="mt-6 border-t border-border pt-6">
            <h3 className="text-h3">4.2. Theo mốc mục tiêu &amp; chứng từ công khai</h3>
            {hasMilestones ? (
              <Table
                regionLabel="Bảng phân bổ giải ngân theo mốc mục tiêu và chứng từ công khai"
                wrapperClassName="decree93-table-wrap mt-3"
                scrollHint
                className="border-collapse"
                data-dossier-milestones
              >
                <TableHeader className="bg-raised">
                  <TableRow className="hover:bg-raised">
                    <TableHead className="px-0 py-2 pr-4 font-semibold">Mốc mục tiêu</TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Mục tiêu
                    </TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Đã giải ngân
                    </TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Số khoản
                    </TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Chứng từ
                    </TableHead>
                    <TableHead numeric className="px-0 py-2 font-semibold">
                      Tỷ trọng
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {dossier.milestones.map((row) => (
                    <TableRow key={row.milestoneId}>
                      <TableCell className="px-0 py-3 pr-4 font-medium">
                        <Link
                          href={statementHref(dossier.slug, "out", 1, { milestone: row.milestoneId })}
                          className="underline-offset-4 hover:underline print:no-underline"
                        >
                          {row.title}
                        </Link>
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                        {row.targetAmountVnd > 0 ? formatVnd(row.targetAmountVnd) : "—"}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 font-semibold">
                        {row.disbursedVnd !== null ? formatVnd(row.disbursedVnd) : "—"}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                        {row.disbursementCount !== null ? COUNT.format(row.disbursementCount) : "—"}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                        {row.evidenceCount !== null ? `${COUNT.format(row.evidenceCount)} ảnh` : "—"}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 text-muted">
                        {row.disbursedVnd !== null && row.sharePercent !== null
                          ? formatShare(row.disbursedVnd, row.sharePercent)
                          : "—"}
                      </TableCell>
                    </TableRow>
                  ))}

                  {dossier.unassignedMilestoneVnd !== null && dossier.unassignedMilestoneVnd > 0 && (
                    <TableRow data-dossier-milestone-unassigned>
                      <TableCell className="px-0 py-3 pr-4 font-medium text-muted">Chưa gắn mốc mục tiêu</TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                        —
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 font-semibold">
                        {formatVnd(dossier.unassignedMilestoneVnd)}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                        {dossier.unassignedMilestoneCount !== null
                          ? COUNT.format(dossier.unassignedMilestoneCount)
                          : "—"}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                        —
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 text-muted">
                        {formatShare(dossier.unassignedMilestoneVnd, dossier.unassignedMilestoneSharePercent ?? 0)}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            ) : (
              <p className="mt-2 text-sm text-muted">Chiến dịch này không chia các mốc mục tiêu riêng biệt.</p>
            )}
          </div>
        </section>

        {/* Section 5: Published Closing Impact Report (strictly published_at !== null) */}
        <section
          aria-labelledby="dossier-impact-heading"
          data-dossier-impact-section
          className="decree93-section rounded-md border border-border bg-raised p-4 [contain-intrinsic-size:auto_320px] [content-visibility:auto] sm:p-6 print:[content-visibility:visible]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="dossier-impact-heading" className="text-h2">
              5. Báo cáo tổng kết tác động
            </h2>
            {dossier.impactReport && (
              <span className="text-sm text-muted tabular-nums">
                Công bố ngày {dossier.impactReport.publishedAtText}
                {dossier.impactReport.updatedAfterPublish && dossier.impactReport.updatedAtText
                  ? ` · Cập nhật ${dossier.impactReport.updatedAtText}`
                  : ""}
              </span>
            )}
          </div>

          {dossier.impactReport ? (
            <div className="mt-6 space-y-6" data-dossier-impact-published>
              {dossier.impactReport.highlights.length > 0 && (
                <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-dossier-impact-highlights>
                  {dossier.impactReport.highlights.map((item, idx) => (
                    <div
                      key={`${item.label}-${idx}`}
                      className={clsx(
                        "decree93-keep-together min-w-0 rounded-md bg-surface p-3 [print-color-adjust:exact]",
                        idx >= 6 &&
                          "[contain-intrinsic-size:auto_96px] [content-visibility:auto] print:[content-visibility:visible]"
                      )}
                    >
                      <dt className="text-sm font-medium break-words text-muted">{item.label}</dt>
                      <dd className="mt-1 text-lg font-bold break-words text-fg tabular-nums">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              )}

              <div className="max-w-[68ch]">
                <Markdown>{dossier.impactReport.summary}</Markdown>
              </div>
            </div>
          ) : (
            <p className="mt-3 max-w-[68ch] text-sm text-muted" data-dossier-impact-empty>
              {caveats.canOrganizerPublishImpactReport
                ? "Người tổ chức chưa công bố báo cáo tổng kết tác động cho chiến dịch này."
                : "Báo cáo tổng kết tác động sẽ được người tổ chức công bố sau khi chiến dịch kết thúc giai đoạn gây quỹ."}
            </p>
          )}
        </section>

        {/* Section 6: Decree 93/2021 Disclaimer & Decree 13/2023 PII Guarantee */}
        <section
          aria-labelledby="dossier-disclaimer-heading"
          data-dossier-disclaimer
          className="decree93-keep-together rounded-md border border-border bg-surface p-4 [print-color-adjust:exact] sm:p-6"
        >
          <h2 id="dossier-disclaimer-heading" className="text-h3">
            6. Lưu ý pháp lý &amp; đối chiếu độc lập ({DOSSIER_DECREE_REFERENCE})
          </h2>
          <p className="mt-3 max-w-[68ch] text-sm text-fg">{dossier.disclaimer}</p>
          <p className="mt-3 max-w-[68ch] text-sm text-muted">{dossier.footerNote}</p>

          <div
            role="note"
            data-dossier-decree13-privacy
            className="mt-4 hidden rounded-md bg-raised p-4 text-sm text-fg [print-color-adjust:exact] print:block"
          >
            <p className="font-semibold text-fg">Cam kết bảo vệ dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP)</p>
            <p className="mt-1 max-w-[68ch] text-muted">{DECREE_93_PRIVACY_NOTICE}</p>
          </div>

          <details
            data-dossier-technical-details
            className="group/technical-details mt-4 rounded-md bg-raised print:hidden"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
              <span>Chi tiết bảo vệ dữ liệu (Nghị định 13) &amp; kiểm chứng kỹ thuật</span>
              <ChevronDownIcon
                width={18}
                height={18}
                className="shrink-0 text-muted transition-transform duration-150 group-open/technical-details:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="space-y-3 border-t border-border px-4 pt-3 pb-4 text-sm text-muted">
              <div>
                <p className="font-semibold text-fg">Cam kết bảo vệ dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP)</p>
                <p className="mt-1 max-w-[68ch]">{DECREE_93_PRIVACY_NOTICE}</p>
              </div>
              <div>
                <p className="font-semibold text-fg">Độ chính xác sổ cái &amp; kiểm chứng toàn vẹn tệp</p>
                <p className="mt-1 max-w-[68ch]">
                  Mọi số tiền VND được cộng dồn bằng số nguyên chính xác (BigInt), không làm tròn dấu phẩy động. Gói hồ
                  sơ .zip đi kèm tệp mã băm SHA-256 để bất kỳ ai cũng có thể đối chiếu nguyên vẹn dữ liệu.
                </p>
                <p className="mt-2">
                  <Link href="/minh-bach#kiem-chung-ho-so" className="link">
                    Hướng dẫn kiểm chứng mã băm SHA-256 của gói hồ sơ (.zip) →
                  </Link>
                </p>
              </div>
            </div>
          </details>

          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm print:hidden">
            <Link href={links.statementPath} className="link">
              Đối chiếu sao kê giao dịch gốc →
            </Link>
            <a href={links.csvExportPath} download={`sao-ke-${safeCsvSlug}.csv`} className="link">
              Tải tệp CSV sao kê →
            </a>
          </div>
        </section>

        {/* Section 7: SSR-safe Dual Vector Verification QR Card (visible on screen & A4 print) */}
        <VerificationQrCard
          campaignTitle={dossier.title}
          reportQr={verificationQrs.report}
          statementQr={verificationQrs.statement}
          generatedAtText={dossier.generatedAtText}
          generatedAtIso={dossier.generatedAtIso}
        />

        {/* Print-only Article 19 Archiving & Signature Footer (Decree 93/2021/NĐ-CP) */}
        <footer
          data-dossier-print-footer
          className="decree93-keep-together hidden border-t border-border pt-6 print:block"
        >
          <p className="text-xs font-semibold text-fg">
            Phục vụ lưu trữ hồ sơ công khai theo Điều 19 Nghị định 93/2021/NĐ-CP
          </p>
          <p className="mt-1 text-xs break-words text-muted tabular-nums">
            Ngày in / xuất bản lưu: {dossier.generatedAtText} (+07:00) · Đường dẫn xác thực:{" "}
            <span className="font-medium text-fg">{verificationQrs.report.url}</span>
          </p>
          <div className="mt-6 grid grid-cols-2 gap-8 text-center text-xs text-fg">
            <div>
              <p className="font-semibold">Đại diện đơn vị / cá nhân vận động</p>
              <p className="mt-1 text-muted">(Ký, ghi rõ họ tên và đóng dấu nếu có)</p>
              <div className="mt-16 border-b border-border" aria-hidden="true" />
            </div>
            <div>
              <p className="font-semibold">Người đối chiếu / tiếp nhận hồ sơ</p>
              <p className="mt-1 text-muted">(Ký, ghi rõ họ tên)</p>
              <div className="mt-16 border-b border-border" aria-hidden="true" />
            </div>
          </div>
        </footer>
      </div>
    </div>
  )
}
