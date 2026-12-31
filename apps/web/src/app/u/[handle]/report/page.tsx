import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, permanentRedirect } from "next/navigation"
import { cache } from "react"

import { VerificationBadge } from "@/components/badges"
import { CopyButton } from "@/components/CopyButton"
import { VerificationQrCard } from "@/components/report/VerificationQrCard"
import { ShareButtons } from "@/components/ShareButtons"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { CodeIcon, DownloadIcon, ShieldIcon } from "@/components/ui/icons"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { siteOrigin } from "@/lib/auth/origin"
import { buildVerificationQrSvgData, sanitizeDecree93Origin } from "@/lib/decree-93-report"
import { formatVnd } from "@/lib/format"
import { buildBreadcrumbListJsonLd, buildOrganizerReportJsonLd, safeJsonLd } from "@/lib/jsonld"
import {
  fetchOrganizerDossierForProfileStrict,
  ORGANIZER_DOSSIER_DECREE_REFERENCE,
  organizerLedgerCsvFilename,
  organizerReportHref,
  validateRawOrganizerHandle,
} from "@/lib/organizer-dossier"
import { getPublicOrganizerProfile, type PublicOrganizerProfile } from "@/lib/organizer-profile"
import { organizerDossierJsonHref } from "@/lib/public-json-exports"
import { dbAs } from "@/lib/supabase"

import { OrganizerDossierCardExportButton } from "./OrganizerDossierCardExportButton"
import { PrintOrganizerReportButton } from "./PrintOrganizerReportButton"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Route-scoped A4 print CSS for `/u/[handle]/report` (DOS/Give#441).
 * Kept inside this route instead of `globals.css` so other pages keep their
 * default print rules, and paired with utility classes (never `.card`) on long
 * multi-page sections so Tailwind v4 print pagination never clips tall tables.
 */
const ORGANIZER_REPORT_PRINT_STYLES = `
@page {
  size: A4 portrait;
  margin: 14mm 12mm 16mm 12mm;
}
@media print {
  [data-organizer-dossier] thead {
    display: table-header-group;
  }
  [data-organizer-dossier] tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  [data-organizer-dossier] h2,
  [data-organizer-dossier] h3 {
    break-after: avoid;
    page-break-after: avoid;
  }
}
`

const loadOrganizerProfile = cache(async (rawHandle: string): Promise<PublicOrganizerProfile | null> => {
  const validated = validateRawOrganizerHandle(rawHandle)
  if (!validated) return null
  return getPublicOrganizerProfile(dbAs(), validated.normalized)
})

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const profile = await loadOrganizerProfile((await params).handle)
  if (!profile) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }
  const canonicalPath = organizerReportHref(profile.handle)
  const ogImageUrl = `/u/${profile.handle}/report/opengraph-image`
  const title = `Hồ sơ minh bạch: ${profile.display_name}`
  const description = `Hồ sơ minh bạch danh mục công khai của ${profile.display_name} (@${profile.handle}) trên Give theo tinh thần ${ORGANIZER_DOSSIER_DECREE_REFERENCE}: tổng hợp thu chi VND, tỷ lệ giải trình và liên kết sao kê từng chiến dịch.`
  return {
    title,
    description,
    alternates: { canonical: canonicalPath },
    openGraph: {
      type: "profile",
      siteName: "Give",
      locale: "vi_VN",
      title,
      description,
      url: canonicalPath,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: title,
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

/**
 * Printable A4 Decree 93/2021 Verified Organizer Transparency Portfolio Dossier
 * at `/u/[handle]/report` (DOS/Give#441).
 *
 * Security, privacy & money invariants:
 * - Strictly anonymous `dbAs()` ONLY — ZERO `getSession()`, ZERO cookies, ZERO
 *   `dbService()`, ZERO `legal_name`, `phone`, `email`, `user_id`, or raw bank
 *   account numbers.
 * - Strict handle validation (`isValidOrganizerHandleFormat` +
 *   `!isReservedOrganizerHandle` + no whitespace) and canonical lowercase
 *   permanent redirect on mixed-case handles.
 * - Strict fail-closed reads: any DB/RPC failure propagates to `error.tsx` so
 *   the page never fabricates `0 ₫` or strips data silently.
 * - Exact parity with `OrganizerTransparencyScorecard` (`computeOrganizerScorecard`).
 * - Multi-page print-safe layout: route-scoped `@page` A4 CSS, NO `.card` on
 *   multi-page tables, `overflow-x-auto print:overflow-visible` on table wrappers,
 *   deduplicated Page 1 print letterhead, and truncation disclosure visible in
 *   BOTH screen and print views.
 */
export default async function OrganizerReportPage({ params }: { params: Promise<{ handle: string }> }) {
  const rawHandle = (await params).handle
  const profile = await loadOrganizerProfile(rawHandle)
  if (!profile) notFound()
  if (rawHandle !== profile.handle) permanentRedirect(organizerReportHref(profile.handle))

  const origin = siteOrigin()
  const dossier = await fetchOrganizerDossierForProfileStrict(dbAs(), profile, {
    origin,
  })

  const { organizer, scorecard, totals, caveats, links } = dossier
  const explainedPercent = scorecard.disbursementsExplainedPercent
  const explainedValueClass =
    explainedPercent === null ? "text-muted" : explainedPercent === 100 ? "text-primary" : "text-warning"
  const csvFilename = organizerLedgerCsvFilename(organizer.handle, dossier.generatedAtIso)
  const dossierJsonHref = organizerDossierJsonHref(organizer.handle)
  const hasCampaigns = dossier.campaigns.length > 0
  const vndCampaignCount = Math.max(
    0,
    dossier.campaigns.length - scorecard.excludedNonVndCampaignCount - totals.missingTotalsCampaignCount
  )
  const disclaimerBody = (
    <>
      <p className="max-w-[68ch] text-fg">{dossier.disclaimer}</p>
      <p className="max-w-[68ch] text-muted">
        <strong className="font-semibold text-fg">Phương pháp tính: </strong>
        Tiền ủng hộ thực nhận là tổng tiền ủng hộ đã vào tài khoản sau khi trừ các khoản nạp bù, lãi ngân hàng hoặc hoàn
        phí trên từng chiến dịch công khai dùng đơn vị VND; khoản chi đã giải trình được tính và giới hạn riêng trên
        từng chiến dịch; tỷ lệ chi đã giải trình làm tròn xuống và không vượt quá 99% khi còn bất kỳ khoản chi nào chưa
        giải trình.
      </p>
      <p className="max-w-[68ch] text-muted">{dossier.footerNote}</p>
    </>
  )

  const canonicalOrigin = sanitizeDecree93Origin(origin)
  const reportPath = organizerReportHref(organizer.handle)
  const canonicalReportUrl = `${canonicalOrigin}${reportPath}`
  const reportQr = buildVerificationQrSvgData(canonicalReportUrl)
  const profileQr =
    buildVerificationQrSvgData(links.profileUrl) ?? buildVerificationQrSvgData(`${canonicalOrigin}${links.profilePath}`)
  const organizerReportJsonLd = buildOrganizerReportJsonLd({
    origin,
    handle: organizer.handle,
    displayName: organizer.displayName,
    kind: organizer.kind,
    description: `Hồ sơ minh bạch danh mục công khai của ${organizer.displayName} (@${organizer.handle}) trên Give theo tinh thần ${ORGANIZER_DOSSIER_DECREE_REFERENCE}: tổng hợp thu chi VND, tỷ lệ giải trình và liên kết sao kê từng chiến dịch.`,
    dateModified: dossier.latestStatementAt,
  })
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd(origin, [
    { name: "Trang chủ", path: "/" },
    { name: "Tổ chức", path: "/to-chuc" },
    { name: organizer.displayName, path: links.profilePath },
    { name: "Hồ sơ minh bạch", path: reportPath },
  ])

  return (
    <div
      className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24 print:max-w-none print:px-0 print:pt-0 print:pb-0"
      data-organizer-dossier
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(organizerReportJsonLd) }} />
      {breadcrumbJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      )}
      <style>{ORGANIZER_REPORT_PRINT_STYLES}</style>

      {/* Deduplicated Print-only A4 brand letterhead (concise single line, no Page 1 header duplication) */}
      <div className="print-only mb-4 hidden border-b border-border pb-3 print:block">
        <p className="text-sm font-semibold text-muted">
          Give · give.vn · Hồ sơ minh bạch danh mục tổ chức · @{organizer.handle} · Tham chiếu:{" "}
          {ORGANIZER_DOSSIER_DECREE_REFERENCE}
        </p>
      </div>

      {/* Screen-only navigation & actions */}
      <nav
        aria-label="Điều hướng hồ sơ tổ chức"
        className="flex flex-wrap items-center justify-between gap-4 print:hidden"
      >
        <Link
          href={links.profilePath}
          className="-ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm break-words text-muted hover:text-fg hover:underline"
        >
          <span aria-hidden>←</span>
          <span>{organizer.displayName}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <CopyButton
            value={canonicalReportUrl}
            label="Sao chép liên kết"
            name="liên kết hồ sơ minh bạch"
            className="min-h-11 print:hidden"
          />
          <a
            href={links.ledgerCsvPath}
            download={csvFilename}
            className={buttonClass({ variant: "secondary", size: "sm" })}
          >
            <DownloadIcon aria-hidden />
            <span>Tải bảng tính sổ cái (CSV)</span>
          </a>
          <a
            href={dossierJsonHref}
            target="_blank"
            rel="noopener noreferrer"
            data-organizer-dossier-json-link
            data-no-prefetch=""
            className="inline-flex min-h-11 items-center gap-1.5 px-2 text-sm link font-medium whitespace-nowrap"
          >
            <CodeIcon width={16} height={16} aria-hidden className="shrink-0" />
            <span>Dữ liệu JSON</span>
          </a>
          <PrintOrganizerReportButton />
        </div>
      </nav>

      {/* Document title header */}
      <header className="mt-6 space-y-3 border-b border-border pb-6 print:mt-0 print:pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <VerificationBadge status={organizer.verificationStatus} />
          <Badge tone="neutral">{organizer.kindLabel}</Badge>
          {scorecard.publishedImpactReportCount > 0 && (
            <Badge tone="brand">{COUNT.format(scorecard.publishedImpactReportCount)} báo cáo tổng kết</Badge>
          )}
          <span className="text-sm text-muted">Tham chiếu: {ORGANIZER_DOSSIER_DECREE_REFERENCE}</span>
        </div>

        <h1 className="text-h1-phone tracking-tight break-words sm:text-h1">
          Hồ sơ minh bạch danh mục: {organizer.displayName}
        </h1>
        <p className="max-w-[68ch] text-fg">
          Bản tổng hợp công khai toàn bộ chiến dịch gây quỹ và dự án sáng tạo đã công bố của{" "}
          <span className="font-semibold">{organizer.displayName}</span> (@{organizer.handle}) trên Give, kèm số liệu sổ
          cái VND và liên kết sao kê đối chiếu độc lập.
        </p>
        {organizer.bio && (
          <p className="max-w-[68ch] text-sm break-words whitespace-pre-line text-muted">{organizer.bio}</p>
        )}

        <dl className="grid gap-4 pt-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0">
            <dt className="text-sm font-medium text-muted">Tài khoản công khai</dt>
            <dd className="mt-1 text-base font-semibold break-words text-fg">
              @{organizer.handle} · Tham gia {organizer.createdAtText}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm font-medium text-muted">Cộng đồng theo dõi</dt>
            <dd className="mt-1 text-base text-fg tabular-nums">
              {COUNT.format(organizer.followerCount)} người theo dõi
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm font-medium text-muted">Sao kê cập nhật gần nhất</dt>
            <dd className="mt-1 text-base text-fg tabular-nums">
              {dossier.latestStatementAtText ?? "Chưa có giao dịch sao kê"}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm font-medium text-muted">Thời điểm xuất hồ sơ</dt>
            <dd className="mt-1 text-base text-fg tabular-nums">{dossier.generatedAtText}</dd>
          </div>
        </dl>

        <div data-organizer-dossier-share className="space-y-2 pt-2 print:hidden">
          <ShareButtons
            path={organizerReportHref(organizer.handle)}
            title={`Hồ sơ minh bạch: ${organizer.displayName}`}
            origin={origin}
            surface="organizer_profile"
            shareText={`Xem hồ sơ minh bạch danh mục công khai của ${organizer.displayName} (@${organizer.handle}) trên Give.`}
            organizerCaption={{
              displayName: organizer.displayName,
              handle: organizer.handle,
              isVerified: organizer.isVerified,
              publicCampaignCount: scorecard.publicCampaignCount,
              liveCampaignCount: scorecard.liveCampaignCount,
              completedCampaignCount: scorecard.completedCampaignCount,
              publishedImpactReportCount: scorecard.publishedImpactReportCount,
              totalVerifiedRaisedVnd: scorecard.totalVerifiedRaisedVnd,
              totalDisbursedVnd: scorecard.totalDisbursedVnd,
              totalUnexplainedOutCount: scorecard.totalUnexplainedOutCount,
              totalUnexplainedOutVnd: totals.totalUnexplainedOutVnd,
              disbursementsExplainedPercent: scorecard.disbursementsExplainedPercent,
              excludedNonVndCampaignCount: scorecard.excludedNonVndCampaignCount,
              isTruncated: dossier.isTruncated,
              limit: dossier.limit,
              variant: "report",
              origin,
            }}
          />
          <OrganizerDossierCardExportButton
            input={{
              displayName: organizer.displayName,
              handle: organizer.handle,
              isVerified: organizer.isVerified,
              kindLabel: organizer.kindLabel,
              publicCampaignCount: scorecard.publicCampaignCount,
              liveCampaignCount: scorecard.liveCampaignCount,
              completedCampaignCount: scorecard.completedCampaignCount,
              publishedImpactReportCount: scorecard.publishedImpactReportCount,
              totalVerifiedRaisedVnd: scorecard.totalVerifiedRaisedVnd,
              totalDisbursedVnd: scorecard.totalDisbursedVnd,
              totalExplainedOutVnd: scorecard.totalExplainedOutVnd,
              totalUnexplainedOutCount: scorecard.totalUnexplainedOutCount,
              totalUnexplainedOutVnd: totals.totalUnexplainedOutVnd,
              disbursementsExplainedPercent: scorecard.disbursementsExplainedPercent,
              excludedNonVndCampaignCount: scorecard.excludedNonVndCampaignCount,
              missingTotalsCampaignCount: totals.missingTotalsCampaignCount,
              isTruncated: dossier.isTruncated,
              limit: dossier.limit,
              latestStatementAt: dossier.latestStatementAt,
              generatedAt: dossier.generatedAtIso,
              origin,
            }}
          />
        </div>

        <p className="hidden text-sm break-all text-muted print:block">
          Hồ sơ gốc:{" "}
          <Link href={links.profilePath} className="link print:text-fg print:no-underline">
            {links.profileUrl}
          </Link>
          {" · "}
          Sổ cái CSV:{" "}
          <a href={links.ledgerCsvPath} className="link print:text-fg print:no-underline">
            {links.ledgerCsvUrl}
          </a>
        </p>
      </header>

      <div className="mt-8 space-y-8 print:mt-6 print:space-y-6">
        {/* Truncation warning: strictly visible in BOTH screen AND print views (NEVER print:hidden) */}
        {caveats.isTruncated && (
          <div
            role="note"
            data-organizer-dossier-truncated
            className="rounded-md border border-warning bg-warning-soft p-4 text-sm text-fg [print-color-adjust:exact] print:block print:break-inside-avoid"
          >
            <p className="font-semibold text-warning">
              Lưu ý: Danh mục vượt giới hạn quét {COUNT.format(dossier.limit)} chiến dịch
            </p>
            <p className="mt-1 max-w-[68ch] tabular-nums">
              Hồ sơ này mới tổng hợp{" "}
              <span className="font-semibold">{COUNT.format(dossier.limit)} chiến dịch công khai gần nhất</span> (giới
              hạn quét tối đa cho mỗi lần xuất). Các tổng số VND và bảng danh mục bên dưới chưa bao gồm các chiến dịch
              cũ hơn vượt quá ngưỡng này.
            </p>
          </div>
        )}

        {/* Section 1: Portfolio Transparency Summary (exact parity with OrganizerTransparencyScorecard) */}
        <section
          aria-labelledby="organizer-dossier-summary-heading"
          data-organizer-dossier-summary
          className="rounded-md border border-border bg-raised p-4 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary [print-color-adjust:exact]">
              <ShieldIcon width={20} height={20} />
            </span>
            <div className="min-w-0">
              <h2 id="organizer-dossier-summary-heading" className="text-h2">
                1. Tổng quan minh bạch danh mục (VND)
              </h2>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">
                Chỉ tổng hợp các chiến dịch ở trạng thái công khai (Đang gây quỹ, Đang tất toán, Thành công, Không đạt
                mục tiêu, Đã kết thúc); loại trừ bản nháp, chiến dịch sắp ra mắt, tạm dừng và đã hủy.
              </p>
            </div>
          </div>

          {/* 4 headline figures matching OrganizerTransparencyScorecard */}
          <dl className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0 rounded-md bg-primary-soft/60 p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Tổng tiền đã nhận qua sao kê</dt>
              <dd
                className="mt-1 text-h3 font-bold break-words text-primary tabular-nums"
                data-dossier-metric="verified-raised"
              >
                {formatVnd(scorecard.totalVerifiedRaisedVnd)}
              </dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                Từ {COUNT.format(scorecard.publicCampaignCount)} chiến dịch công khai
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Chiến dịch đã hoàn thành</dt>
              <dd className="mt-1 text-h3 font-bold text-fg tabular-nums" data-dossier-metric="completed-campaigns">
                {COUNT.format(scorecard.completedCampaignCount)}
              </dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {scorecard.liveCampaignCount > 0
                  ? `${COUNT.format(scorecard.liveCampaignCount)} chiến dịch đang gây quỹ`
                  : "Đạt mục tiêu hoặc đã kết thúc"}
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Tỷ lệ chi đã giải trình</dt>
              <dd
                className={clsx("mt-1 text-h3 font-bold tabular-nums", explainedValueClass)}
                data-dossier-metric="disbursements-explained"
              >
                {explainedPercent !== null ? `${explainedPercent}%` : "—"}
              </dd>
              <p
                className={clsx(
                  "mt-1 text-sm tabular-nums",
                  scorecard.totalUnexplainedOutCount > 0 ? "font-medium text-warning" : "text-muted"
                )}
              >
                {explainedPercent === null
                  ? "Chưa có khoản chi VND"
                  : scorecard.totalUnexplainedOutCount > 0
                    ? `Còn ${COUNT.format(scorecard.totalUnexplainedOutCount)} khoản chưa giải trình`
                    : `Đã giải trình ${formatVnd(scorecard.totalExplainedOutVnd)}`}
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Báo cáo tổng kết</dt>
              <dd className="mt-1 text-h3 font-bold text-fg tabular-nums" data-dossier-metric="impact-reports">
                {COUNT.format(scorecard.publishedImpactReportCount)}
              </dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {COUNT.format(totals.totalContributorsCount)} lượt ủng hộ / đồng hành
              </p>
            </div>
          </dl>

          {/* Detailed VND portfolio accounting table */}
          <Table
            regionLabel="Bảng chỉ tiêu tổng hợp danh mục (VND)"
            wrapperClassName="mt-6"
            scrollHint
            className="border-collapse"
          >
            <TableHeader className="bg-raised">
              <TableRow className="hover:bg-raised">
                <TableHead className="px-0 py-2 pr-4 font-semibold">Chỉ tiêu tổng hợp danh mục (VND)</TableHead>
                <TableHead className="px-0 py-2 pr-4 font-semibold">Phạm vi &amp; cách tính</TableHead>
                <TableHead numeric className="px-0 py-2 font-semibold">
                  Giá trị
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="tabular-nums">
              <TableRow>
                <TableHead scope="row" className="px-0 py-3 pr-4 font-medium text-fg">
                  Tiền ủng hộ / đóng góp thực nhận (VND)
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Tiền ủng hộ thực nhận, đã trừ các khoản nạp bù, lãi ngân hàng hoặc hoàn phí
                </TableCell>
                <TableCell numeric className="px-0 py-3 font-semibold whitespace-nowrap text-fg">
                  {formatVnd(totals.totalVerifiedInflowVnd)}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableHead scope="row" className="px-0 py-3 pr-4 font-medium text-fg">
                  Khoản tiền vào không phải ủng hộ
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Tiền nạp bù, lãi ngân hàng, hoàn phí đã được phân loại
                </TableCell>
                <TableCell numeric className="px-0 py-3 whitespace-nowrap text-fg">
                  {formatVnd(totals.totalOtherInVnd)}
                </TableCell>
              </TableRow>
              <TableRow className="bg-surface/60 [print-color-adjust:exact]">
                <TableHead scope="row" className="px-0 py-3 pr-4 font-semibold text-fg">
                  Tổng tiền đã vào tài khoản nhận
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  {COUNT.format(totals.giveCampaignCount)} chiến dịch từ thiện ·{" "}
                  {COUNT.format(totals.backCampaignCount)} dự án sáng tạo
                </TableCell>
                <TableCell numeric className="px-0 py-3 font-bold whitespace-nowrap text-fg">
                  {formatVnd(totals.totalPaidVnd)}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableHead scope="row" className="px-0 py-3 pr-4 font-medium text-fg">
                  Tổng chi đã giải trình
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Cộng theo từng chiến dịch (không bù trừ giữa các chiến dịch)
                </TableCell>
                <TableCell numeric className="px-0 py-3 whitespace-nowrap text-fg">
                  {formatVnd(totals.totalExplainedOutVnd)}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableHead
                  scope="row"
                  className={clsx("px-0 py-3 pr-4 font-medium", caveats.hasUnexplainedOut ? "text-warning" : "text-fg")}
                >
                  Tổng chi chưa giải trình
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  {totals.totalUnexplainedOutCount > 0
                    ? `${COUNT.format(totals.totalUnexplainedOutCount)} khoản trên ${COUNT.format(totals.campaignsWithUnexplainedOutCount)} chiến dịch`
                    : "0 khoản chưa giải trình"}
                </TableCell>
                <TableCell
                  numeric
                  className={clsx(
                    "px-0 py-3 font-semibold whitespace-nowrap",
                    caveats.hasUnexplainedOut ? "text-warning" : "text-fg"
                  )}
                >
                  {formatVnd(totals.totalUnexplainedOutVnd)}
                </TableCell>
              </TableRow>
              <TableRow className="bg-surface/60 [print-color-adjust:exact]">
                <TableHead scope="row" className="px-0 py-3 pr-4 font-semibold text-fg">
                  Tổng đã giải ngân (ròng sau hoàn chuyển)
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Gồm chi đã giải trình và chi chưa giải trình
                </TableCell>
                <TableCell numeric className="px-0 py-3 font-bold whitespace-nowrap text-fg">
                  {formatVnd(totals.totalDisbursedVnd)}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableHead scope="row" className="px-0 py-3 pr-4 font-medium text-fg">
                  Tổng đã hoàn trả
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Các khoản hoàn lại cho người ủng hộ / đồng hành
                </TableCell>
                <TableCell numeric className="px-0 py-3 whitespace-nowrap text-fg">
                  {formatVnd(totals.totalRefundedVnd)}
                </TableCell>
              </TableRow>
              <TableRow className="bg-primary-soft/60 [print-color-adjust:exact]">
                <TableHead scope="row" className="px-0 py-3 pr-4 font-semibold text-fg">
                  Tổng số dư còn lại trên sổ cái
                </TableHead>
                <TableCell className="px-0 py-3 pr-4 text-muted">
                  Tổng số dư còn lại sau giải ngân và hoàn trả của từng chiến dịch
                </TableCell>
                <TableCell numeric className="px-0 py-3 font-bold whitespace-nowrap text-primary">
                  {formatVnd(totals.totalRemainingVnd)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>

          {/* Unexplained disbursements caveat */}
          {caveats.hasUnexplainedOut && (
            <div
              role="note"
              data-organizer-dossier-unexplained-warning
              className="mt-6 rounded-md bg-warning-soft p-4 text-sm text-fg [print-color-adjust:exact] print:break-inside-avoid"
            >
              <p className="font-semibold text-warning">Lưu ý: Còn khoản chi chưa được giải trình</p>
              <p className="mt-1 max-w-[68ch] tabular-nums">
                Hiện còn{" "}
                <span className="font-semibold">
                  {COUNT.format(totals.totalUnexplainedOutCount)} khoản tiền ra (
                  {formatVnd(totals.totalUnexplainedOutVnd)})
                </span>{" "}
                trên {COUNT.format(totals.campaignsWithUnexplainedOutCount)} chiến dịch chưa có giải trình. Theo quy tắc
                minh bạch của Give, tỷ lệ giải trình toàn danh mục được giới hạn tối đa ở mức 99% cho tới khi mọi khoản
                chi đều được giải trình đầy đủ.
              </p>
            </div>
          )}

          {caveats.hasRefundOwed && (
            <div
              role="note"
              data-organizer-dossier-refund-owed
              className="mt-4 rounded-md bg-warning-soft p-4 text-sm text-fg [print-color-adjust:exact] print:break-inside-avoid"
            >
              <p className="font-semibold text-warning">Còn nghĩa vụ hoàn trả trên dự án sáng tạo</p>
              <p className="mt-1 tabular-nums">
                Hiện còn <span className="font-semibold">{formatVnd(totals.totalRefundOwedVnd)}</span> thuộc diện hoàn
                trả cho người đồng hành chưa được ghi nhận hoàn tất trên sao kê.
              </p>
            </div>
          )}

          {caveats.hasExcludedNonVnd && (
            <p data-organizer-dossier-non-vnd-note className="mt-4 text-sm text-muted tabular-nums">
              Chỉ tổng hợp số liệu tài chính bằng VND ({COUNT.format(caveats.excludedNonVndCount)} chiến dịch dùng đơn
              vị tiền khác không cộng vào tổng VND và để trống ở các cột VND trong tệp CSV).
            </p>
          )}
        </section>

        {/* Section 2: Campaign-by-Campaign Public Ledger (multi-page safe: NO `.card` class!) */}
        <section
          aria-labelledby="organizer-dossier-campaigns-heading"
          data-organizer-dossier-campaigns
          className="rounded-md border border-border bg-raised p-4 sm:p-6"
        >
          <h2 id="organizer-dossier-campaigns-heading" className="text-h2">
            2. Sổ cái chi tiết theo từng chiến dịch công khai ({COUNT.format(dossier.campaigns.length)})
          </h2>
          <p className="mt-2 max-w-[68ch] text-sm text-muted">
            Sắp xếp theo số tiền ủng hộ đã vào tài khoản (VND) giảm dần. Mỗi chiến dịch gắn liên kết trực tiếp tới trang
            sao kê ngân hàng công khai và hồ sơ quyết toán riêng.
          </p>

          {!hasCampaigns ? (
            <div className="mt-4">
              <EmptyState
                level={3}
                title="Chưa có chiến dịch công khai nào để tổng hợp."
                action={
                  <ButtonLink href={links.profilePath} variant="secondary" className="print:hidden">
                    Quay lại trang hồ sơ
                  </ButtonLink>
                }
              >
                {organizer.displayName} hiện chưa có chiến dịch nào ở trạng thái đã mở gây quỹ hoặc đã kết thúc. Các
                chiến dịch bản nháp hoặc sắp ra mắt không được đưa vào sổ cái minh bạch.
              </EmptyState>
            </div>
          ) : (
            <Table
              regionLabel="Bảng sổ cái chi tiết theo từng chiến dịch công khai"
              wrapperClassName="mt-4"
              scrollHint
              className="border-collapse"
            >
              <TableHeader className="bg-raised">
                <TableRow className="hover:bg-raised">
                  <TableHead className="px-0 py-2 pr-4 font-semibold">Chiến dịch / Dự án</TableHead>
                  <TableHead className="px-0 py-2 pr-4 font-semibold">Trạng thái</TableHead>
                  <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                    Tiền ủng hộ vào (VND)
                  </TableHead>
                  <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                    Đã giải ngân (VND)
                  </TableHead>
                  <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                    Giải trình
                  </TableHead>
                  <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                    Số dư (VND)
                  </TableHead>
                  <TableHead className="px-0 py-2 font-semibold">Đối chiếu &amp; Báo cáo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {dossier.campaigns.map((entry) => {
                  const rowExplainedClass =
                    entry.disbursementsExplainedPercent === null
                      ? "text-muted"
                      : entry.disbursementsExplainedPercent === 100
                        ? "font-semibold text-primary"
                        : "font-semibold text-warning"

                  return (
                    <TableRow key={entry.id}>
                      <TableCell className="px-0 py-3 pr-4">
                        <div className="min-w-0">
                          <Link
                            href={entry.campaignPath}
                            className="font-semibold break-words text-fg underline-offset-4 hover:text-primary hover:underline print:no-underline"
                          >
                            {entry.title}
                          </Link>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                            <Badge tone={entry.type === "back" ? "accent" : "brand"}>{entry.typeLabel}</Badge>
                            <span>{COUNT.format(entry.contributorsCount)} lượt</span>
                            {!entry.isVnd && entry.hasTotals && <span>· Đơn vị: {entry.asset}</span>}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="px-0 py-3 pr-4 whitespace-nowrap text-fg">{entry.statusLabel}</TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 font-semibold whitespace-nowrap text-fg">
                        {entry.verifiedInflowVnd !== null ? formatVnd(entry.verifiedInflowVnd) : "—"}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 whitespace-nowrap text-fg">
                        {entry.disbursedVnd !== null ? formatVnd(entry.disbursedVnd) : "—"}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 whitespace-nowrap">
                        <span className={rowExplainedClass}>
                          {entry.disbursementsExplainedPercent !== null
                            ? `${entry.disbursementsExplainedPercent}%`
                            : "—"}
                        </span>
                        {entry.unexplainedOutCount > 0 && (
                          <p className="text-sm text-warning">Còn {COUNT.format(entry.unexplainedOutCount)} khoản</p>
                        )}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 whitespace-nowrap text-fg">
                        {entry.remainingVnd !== null ? formatVnd(entry.remainingVnd) : "—"}
                      </TableCell>
                      <TableCell className="px-0 py-3">
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm text-muted">
                            {entry.hasImpactReport ? (
                              <span className="font-medium text-primary">Có báo cáo tổng kết</span>
                            ) : (
                              "Chưa có báo cáo tổng kết"
                            )}
                          </p>
                          {entry.lastStatementAtText && (
                            <p className="text-sm text-muted">Sao kê: {entry.lastStatementAtText}</p>
                          )}
                          <p className="flex flex-wrap gap-3 text-sm print:hidden">
                            <Link href={entry.statementPath} className="link">
                              Sao kê
                            </Link>
                            <Link href={entry.reportPath} className="link">
                              Hồ sơ minh bạch
                            </Link>
                          </p>
                          <p className="hidden text-sm break-all text-muted print:block">{entry.statementUrl}</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}

                <TableRow className="bg-surface/60 [print-color-adjust:exact]">
                  <TableHead scope="row" colSpan={2} className="px-0 py-3 pr-4 font-semibold text-fg">
                    Tổng cộng các chiến dịch VND ({COUNT.format(vndCampaignCount)})
                  </TableHead>
                  <TableCell numeric className="px-0 py-3 pr-4 font-bold whitespace-nowrap text-fg">
                    {formatVnd(totals.totalVerifiedInflowVnd)}
                  </TableCell>
                  <TableCell numeric className="px-0 py-3 pr-4 font-bold whitespace-nowrap text-fg">
                    {formatVnd(totals.totalDisbursedVnd)}
                  </TableCell>
                  <TableCell
                    numeric
                    className={clsx("px-0 py-3 pr-4 font-bold whitespace-nowrap", explainedValueClass)}
                  >
                    {explainedPercent !== null ? `${explainedPercent}%` : "—"}
                  </TableCell>
                  <TableCell numeric className="px-0 py-3 pr-4 font-bold whitespace-nowrap text-primary">
                    {formatVnd(totals.totalRemainingVnd)}
                  </TableCell>
                  <TableCell className="px-0 py-3 text-sm text-muted">
                    {COUNT.format(scorecard.publishedImpactReportCount)} báo cáo tổng kết
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          )}
        </section>

        {/* Section 3: Legal Disclaimer & Methodology (tucked into screen <details>, always visible in print) */}
        <section
          aria-labelledby="organizer-dossier-disclaimer-heading"
          data-organizer-dossier-disclaimer
          className="rounded-md bg-surface p-4 [print-color-adjust:exact] sm:p-6 print:break-inside-avoid"
        >
          <h2 id="organizer-dossier-disclaimer-heading" className="text-h3">
            3. Lưu ý pháp lý &amp; phương pháp tổng hợp ({ORGANIZER_DOSSIER_DECREE_REFERENCE})
          </h2>
          <details data-organizer-dossier-disclaimer-disclosure className="group/disclaimer mt-2 print:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-primary [&::-webkit-details-marker]:hidden">
              <span>Xem lưu ý pháp lý và cách tổng hợp số liệu</span>
              <span
                aria-hidden
                className="text-muted transition-transform duration-150 group-open/disclaimer:rotate-180 motion-reduce:transition-none"
              >
                ▾
              </span>
            </summary>
            <div className="mt-2 space-y-3 text-sm">{disclaimerBody}</div>
          </details>
          <div data-organizer-dossier-disclaimer-print className="mt-3 hidden space-y-3 text-sm print:block">
            {disclaimerBody}
          </div>
        </section>

        {/* Section 4: SSR-safe Dual Vector Verification QR Card (visible on screen & A4 print) */}
        {reportQr && (
          <VerificationQrCard
            campaignTitle={organizer.displayName}
            statementQr={reportQr}
            reportQr={profileQr}
            generatedAtText={dossier.generatedAtText}
            generatedAtIso={dossier.generatedAtIso}
            statementQrMeta={{
              title: "Hồ sơ minh bạch trực tiếp",
              subtitle: "Quét để đối chiếu bản in này với hồ sơ minh bạch trực tuyến",
              ariaLabel: `Mã QR mở hồ sơ minh bạch trực tiếp trên Give.vn của ${organizer.displayName}`,
            }}
            reportQrMeta={{
              title: "Trang người tổ chức",
              subtitle: "Quét để xem trang công khai và toàn bộ chiến dịch",
              ariaLabel: `Mã QR mở trang người tổ chức trên Give.vn của ${organizer.displayName}`,
            }}
            className="print:break-inside-avoid"
          />
        )}
      </div>
    </div>
  )
}
