import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { CopyButton } from "@/components/CopyButton"
import { VerificationQrCard } from "@/components/report/VerificationQrCard"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { DownloadIcon, HeartIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { RefCode } from "@/components/ui/RefCode"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import {
  annualGivingReportHref,
  buildAnnualGivingReport,
  fetchAnnualReportRows,
  parseAnnualReportYear,
  selectableContributionYears,
  type AnnualReportScanResult,
} from "@/lib/annual-giving-report"
import { siteOrigin } from "@/lib/auth/origin"
import { requireSession } from "@/lib/auth/session"
import { buildVerificationQrSvgData, sanitizeDecree93Origin } from "@/lib/decree-93-report"
import { formatVnd } from "@/lib/format"
import { myContributionsExportFilename, myContributionsExportHref, myContributionsHref } from "@/lib/my-contributions"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AnnualGivingCardExportButton } from "./AnnualGivingCardExportButton"
import { PrintAnnualReportButton } from "./PrintAnnualReportButton"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Hồ sơ tổng hợp ủng hộ năm",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Route-scoped A4 print CSS for `/quan-ly/dong-gop/bao-cao` (DOS/Give#432).
 * Kept inside this route instead of `globals.css` so other pages keep their
 * default print rules, and paired with utility classes (never `.card`) on long
 * multi-page sections so Tailwind v4 print pagination never clips tall tables.
 */
const ANNUAL_REPORT_PRINT_STYLES = `
@page {
  size: A4 portrait;
  margin: 14mm 12mm 16mm 12mm;
}
@media print {
  [data-annual-giving-report] thead {
    display: table-header-group;
  }
  [data-annual-giving-report] tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  [data-annual-giving-report] h2,
  [data-annual-giving-report] h3 {
    break-after: avoid;
    page-break-after: avoid;
  }
}
`

function formatShare(amountVnd: number, sharePercent: number): string {
  if (amountVnd <= 0) return "0%"
  if (sharePercent === 0) return "<1%"
  return `${sharePercent}%`
}

function barWidth(amountVnd: number, sharePercent: number): number {
  if (amountVnd <= 0) return 0
  return Math.min(100, Math.max(1, sharePercent))
}

/**
 * Printable A4 Annual Personal Giving & Impact Dossier at
 * `/quan-ly/dong-gop/bao-cao` (`?year=YYYY`, DOS/Give#432).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 *   Handles both unauthenticated requests and expired/rejected JWTs (`isSessionRejected`)
 *   with a clean redirect to `/auth/login?return_path=...`.
 * - Confirmed-only honest totals: counts ONLY `donation.status === "received"` and
 *   `pledge.status === "paid"` using `received_amount` (never `intended_amount`),
 *   excluding replaced pledges (`withoutReplacedPledges`), within exact Vietnam
 *   calendar year bounds (`Asia/Ho_Chi_Minh`).
 * - Displays both `NON_TAX_INVOICE_DISCLAIMER` and the gross-received vs post-payment
 *   refund caveat (`pledge_balances` is not queried via `dbService()`).
 * - Uses explicit `MY_CONTRIBUTION_EXPORT_COLUMNS` (zero shipping/guest/token PII)
 *   and emits public statement links ONLY for valid public campaigns.
 * - Bounded keyset scan capped at 5,000 rows with a visible truncation notice in
 *   BOTH screen and print views (`print:block`, never `print:hidden`).
 */
export default async function AnnualGivingReportPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const now = new Date()
  const params = searchParams ? await searchParams : {}
  const year = parseAnnualReportYear(params, now)
  const returnPath = annualGivingReportHref(year)
  const session = await requireSession(returnPath)

  const db = dbAs(session.accessToken)
  let scan: AnnualReportScanResult
  try {
    scan = await fetchAnnualReportRows(db, session.user.id, year)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const origin = siteOrigin()
  const report = buildAnnualGivingReport({
    year,
    rows: scan.rows,
    isTruncated: scan.isTruncated,
    maxRows: scan.maxRows,
    scannedRows: scan.scannedRows,
    donorName: session.user.name,
    generatedAt: now,
    origin,
  })

  const years = selectableContributionYears(now, year)
  const backHref = myContributionsHref({ year })
  const exportHref = myContributionsExportHref({ status: "matched", year })
  const exportFilename = myContributionsExportFilename({ status: "matched", year })
  const hasContributions = report.totalConfirmedCount > 0

  // Strict Zero-PII / Public-URL-Only QR Invariant (DOS/Give#1251):
  // Never encode `/quan-ly/*`, `?q=` filters, or donor PII — only the top public
  // campaign's `/chien-dich/[slug]/sao-ke` (fallback `${safeOrigin}/minh-bach`)
  // plus `${safeOrigin}/kiem-tra-sao-ke` independent statement checker.
  const safeOrigin = sanitizeDecree93Origin(origin)
  const topPublicCampaign = hasContributions
    ? report.campaigns.find((group) => group.isPublic && group.statementPath !== null)
    : undefined
  const topCampaignQr = topPublicCampaign?.statementPath
    ? buildVerificationQrSvgData(`${safeOrigin}${topPublicCampaign.statementPath}`)
    : null
  const statementQr = hasContributions ? (topCampaignQr ?? buildVerificationQrSvgData(`${safeOrigin}/minh-bach`)) : null
  const checkerQr = hasContributions ? buildVerificationQrSvgData(`${safeOrigin}/kiem-tra-sao-ke`) : null
  const isCampaignStatementQr = Boolean(topCampaignQr && topPublicCampaign)

  return (
    <div
      className="container-page pt-4 pb-16 sm:pt-8 lg:pb-24 print:max-w-none print:px-0 print:pt-0 print:pb-0"
      data-annual-giving-report
    >
      <style>{ANNUAL_REPORT_PRINT_STYLES}</style>

      {/* Print-only A4 brand letterhead (avoids duplicating header metadata on Page 1) */}
      <div className="print-only mb-4 hidden border-b border-border pb-3 print:block">
        <p className="text-sm font-semibold text-muted">
          Give · give.vn · Hồ sơ tổng hợp ủng hộ cá nhân năm {report.year}
        </p>
      </div>

      {/* Screen-only navigation, 1-tap year switcher & actions */}
      <nav aria-label="Điều hướng hồ sơ năm" className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={backHref}
          className="-ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm text-muted hover:text-fg hover:underline"
        >
          <span aria-hidden>←</span>
          <span>Ủng hộ của tôi</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Chọn năm báo cáo"
            data-annual-report-year-switcher
            className="flex flex-wrap items-center gap-2 print:hidden"
          >
            {years.map((y) => {
              const active = y === report.year
              return (
                <Link
                  key={y}
                  href={annualGivingReportHref(y)}
                  aria-current={active ? "page" : undefined}
                  className={
                    active
                      ? "inline-flex min-h-11 items-center justify-center rounded bg-primary-soft px-3 text-sm font-semibold text-primary tabular-nums transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      : "inline-flex min-h-11 items-center justify-center rounded bg-surface px-3 text-sm font-medium text-fg tabular-nums transition-colors duration-150 hover:bg-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  }
                >
                  Năm {y}
                </Link>
              )
            })}
          </div>

          {hasContributions && (
            <AnnualGivingCardExportButton
              key={report.year}
              input={{
                year: report.year,
                donorDisplayName: report.donorDisplayName,
                totalConfirmedVnd: report.totalConfirmedVnd,
                totalConfirmedCount: report.totalConfirmedCount,
                uniqueCampaignCount: report.uniqueCampaignCount,
                charityTotalVnd: report.charityTotalVnd,
                charityCount: report.charityCount,
                charityCampaignCount: report.charityCampaignCount,
                backingTotalVnd: report.backingTotalVnd,
                backingCount: report.backingCount,
                backingCampaignCount: report.backingCampaignCount,
                hasRewardBacking: report.hasRewardBacking,
                isTruncated: report.isTruncated,
                scannedRows: report.scannedRows,
                maxRows: report.maxRows,
                origin: safeOrigin,
              }}
            />
          )}

          <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>Tải CSV năm {report.year}</span>
          </a>

          <PrintAnnualReportButton />
        </div>
      </nav>

      {/* Document Title Header */}
      <header className="mt-4 space-y-2 border-b border-border pb-4 sm:mt-6 sm:space-y-3 sm:pb-6 print:mt-0 print:pb-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge tone="brand" wrap>
            Hồ sơ năm {report.year}
          </Badge>
          <Badge tone="info" wrap>
            Chỉ gồm khoản đã xác nhận
          </Badge>
          <span className="text-sm text-muted">Bản lưu cá nhân · Khổ A4</span>
        </div>

        <h1 className="text-h1-phone tracking-tight sm:text-h1">Hồ sơ tổng hợp ủng hộ cá nhân năm {report.year}</h1>
        <p className="max-w-[68ch] text-sm text-fg sm:text-base">
          Bản tổng hợp các khoản ủng hộ chiến dịch từ thiện và đồng hành dự án sáng tạo đã được xác nhận thực nhận trong
          năm {report.year}, kèm liên kết sao kê công khai để đối chiếu độc lập.
        </p>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-1 sm:gap-4 sm:pt-2 lg:grid-cols-4">
          <div className="min-w-0">
            <dt className="text-sm font-medium text-muted">Người ủng hộ</dt>
            <dd className="mt-0.5 text-sm font-semibold break-words text-fg sm:mt-1 sm:text-base">
              {report.donorDisplayName ?? "Tài khoản Give cá nhân"}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm font-medium text-muted">Kỳ tổng hợp</dt>
            <dd className="mt-0.5 text-sm text-fg tabular-nums sm:mt-1 sm:text-base">{report.periodLabel}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm font-medium text-muted">Thời điểm xuất hồ sơ</dt>
            <dd className="mt-0.5 text-sm text-fg tabular-nums sm:mt-1 sm:text-base">{report.generatedAtText}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm font-medium text-muted">Phạm vi ghi nhận</dt>
            <dd className="mt-0.5 text-sm text-fg sm:mt-1 sm:text-base">Đã ghi nhận &amp; Đã thanh toán</dd>
          </div>
        </dl>
      </header>

      <div className="mt-5 space-y-6 sm:mt-8 sm:space-y-8 print:mt-6 print:space-y-6">
        {/* Truncation Warning: strictly visible in BOTH screen AND print views */}
        {report.isTruncated && (
          <div
            role="note"
            data-annual-report-truncated
            className="rounded-md border border-warning bg-warning-soft p-4 text-sm text-fg [print-color-adjust:exact] print:block print:break-inside-avoid"
          >
            <p className="font-semibold text-warning">
              Lưu ý: Số lượt ủng hộ vượt giới hạn quét {COUNT.format(report.maxRows)} dòng
            </p>
            <p className="mt-1 max-w-[68ch] tabular-nums">
              Hồ sơ này mới tổng hợp{" "}
              <span className="font-semibold">{COUNT.format(report.scannedRows)} lượt đã xác nhận gần nhất</span> trong
              năm {report.year} (giới hạn quét tối đa {COUNT.format(report.maxRows)} dòng). Tổng tiền VND, bảng theo
              chiến dịch và phụ lục mã đối chiếu bên dưới chưa bao gồm các lượt vượt quá giới hạn này; vui lòng đối
              chiếu thêm tại trang Ủng hộ của tôi hoặc xuất CSV theo từng bộ lọc nhỏ hơn.
            </p>
          </div>
        )}

        {!hasContributions ? (
          <div className="rounded-md border border-border bg-raised p-4 sm:p-6">
            <EmptyState
              level={2}
              title={`Chưa có khoản ủng hộ đã xác nhận nào trong năm ${report.year}.`}
              action={
                <ButtonLink href="/chien-dich" className="print:hidden">
                  Khám phá chiến dịch
                </ButtonLink>
              }
            >
              Hồ sơ năm chỉ tính các khoản đã được đối soát thực nhận (Đã ghi nhận / Đã thanh toán). Bạn có thể chọn năm
              khác ở phía trên hoặc quay lại trang Ủng hộ của tôi để xem các lượt đang chờ chuyển khoản.
            </EmptyState>
          </div>
        ) : (
          <>
            {/* Section 1: Confirmed VND Totals Split (Charity vs Reward Backing) */}
            <section
              aria-labelledby="annual-report-summary-heading"
              className="rounded-md border border-border bg-raised p-4 sm:p-6 print:break-inside-avoid"
            >
              <div className="flex items-start gap-3">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary [print-color-adjust:exact]">
                  <ShieldIcon width={20} height={20} />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 id="annual-report-summary-heading" className="text-h2">
                      1. Tổng quan đóng góp đã xác nhận (VND)
                    </h2>
                    <InfoTip label="Giải thích cách tính tổng đóng góp đã xác nhận" className="print:hidden">
                      Tổng tiền cộng dồn theo số tiền thực nhận của các lượt đã xác nhận (Đã ghi nhận hoặc Đã thanh
                      toán) trong năm {report.year}. Các lượt chờ chuyển khoản, đã hủy, quá hạn hoặc đã hoàn tiền không
                      được tính; nếu cam kết dự án đã thanh toán có hoàn trả phát sinh sau đó, vui lòng đối chiếu thêm
                      tại trang cam kết và sao kê công khai.
                    </InfoTip>
                  </div>
                  <p className="mt-2 max-w-[68ch] text-sm text-muted">
                    Tổng hợp theo số tiền thực nhận của các khoản đã xác nhận trong năm {report.year} (chưa tính các
                    lượt chờ chuyển khoản, đã hủy hoặc đã hoàn tiền).
                  </p>
                </div>
              </div>

              <dl className="mt-6 grid gap-3 md:grid-cols-3">
                <div className="min-w-0 rounded-md bg-primary-soft/60 p-4 [print-color-adjust:exact]">
                  <dt className="text-sm font-medium text-muted">Tổng đóng góp đã xác nhận</dt>
                  <dd className="mt-1 text-h2 break-words text-primary tabular-nums">
                    {formatVnd(report.totalConfirmedVnd)}
                  </dd>
                  <p className="mt-1 text-sm text-fg tabular-nums">
                    {COUNT.format(report.totalConfirmedCount)} lượt · {COUNT.format(report.uniqueCampaignCount)} chiến
                    dịch / dự án
                  </p>
                </div>

                <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
                  <dt className="flex items-center gap-1.5 text-sm font-medium text-muted">
                    <HeartIcon width={16} height={16} className="shrink-0 text-primary" />
                    <span>Chiến dịch từ thiện (Give)</span>
                  </dt>
                  <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVnd(report.charityTotalVnd)}</dd>
                  <p className="mt-1 text-sm text-muted tabular-nums">
                    {COUNT.format(report.charityCount)} lượt · {COUNT.format(report.charityCampaignCount)} chiến dịch (
                    {formatShare(report.charityTotalVnd, report.charitySharePercent)})
                  </p>
                </div>

                <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
                  <dt className="flex items-center gap-1.5 text-sm font-medium text-muted">
                    <SparkIcon width={16} height={16} className="shrink-0 text-accent" />
                    <span>Dự án sáng tạo (Back)</span>
                  </dt>
                  <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVnd(report.backingTotalVnd)}</dd>
                  <p className="mt-1 text-sm text-muted tabular-nums">
                    {COUNT.format(report.backingCount)} lượt · {COUNT.format(report.backingCampaignCount)} dự án (
                    {formatShare(report.backingTotalVnd, report.backingSharePercent)})
                  </p>
                </div>
              </dl>

              {/* Proportion bar */}
              <div className="mt-6 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted tabular-nums">
                  <span>
                    Từ thiện:{" "}
                    <strong className="font-semibold text-fg">
                      {formatShare(report.charityTotalVnd, report.charitySharePercent)}
                    </strong>
                  </span>
                  <span>
                    Dự án sáng tạo:{" "}
                    <strong className="font-semibold text-fg">
                      {formatShare(report.backingTotalVnd, report.backingSharePercent)}
                    </strong>
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="flex h-2.5 w-full overflow-hidden rounded bg-border [print-color-adjust:exact]"
                >
                  {report.charityTotalVnd > 0 && (
                    <div
                      className="h-full bg-primary [print-color-adjust:exact]"
                      style={{ width: `${barWidth(report.charityTotalVnd, report.charitySharePercent)}%` }}
                    />
                  )}
                  {report.backingTotalVnd > 0 && (
                    <div
                      className="h-full bg-accent [print-color-adjust:exact]"
                      style={{ width: `${barWidth(report.backingTotalVnd, report.backingSharePercent)}%` }}
                    />
                  )}
                </div>
              </div>
            </section>

            {/* Section 2: Campaign-Grouped Summary (multi-page safe: NO `.card` class) */}
            <section
              aria-labelledby="annual-report-campaigns-heading"
              data-annual-report-campaigns
              className="rounded-md border border-border bg-raised p-4 sm:p-6"
            >
              <h2 id="annual-report-campaigns-heading" className="text-h2">
                2. Tổng hợp theo chiến dịch &amp; dự án ({COUNT.format(report.uniqueCampaignCount)})
              </h2>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">
                Sắp xếp theo tổng số tiền đã xác nhận giảm dần. Liên kết sao kê công khai chỉ hiển thị đối với các chiến
                dịch / dự án đang ở trạng thái công khai hợp lệ.
              </p>

              <Table
                regionLabel="Bảng tổng hợp ủng hộ đã xác nhận theo chiến dịch và dự án"
                wrapperClassName="mt-4"
                scrollHint
                className="border-collapse"
              >
                <TableHeader className="bg-raised">
                  <TableRow className="hover:bg-raised">
                    <TableHead className="px-0 py-2 pr-4 font-semibold">Chiến dịch / Dự án</TableHead>
                    <TableHead className="px-0 py-2 pr-4 font-semibold">Loại</TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Số lượt
                    </TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Đã xác nhận (VND)
                    </TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Tỷ trọng
                    </TableHead>
                    <TableHead className="px-0 py-2 font-semibold">Sao kê đối chiếu</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {report.campaigns.map((group) => (
                    <TableRow key={group.campaignId}>
                      <TableCell className="px-0 py-3 pr-4">
                        <div className="min-w-0">
                          {group.campaignPath ? (
                            <Link
                              href={group.campaignPath}
                              className="font-semibold break-words text-fg underline-offset-4 hover:text-primary hover:underline print:no-underline"
                            >
                              {group.title}
                            </Link>
                          ) : (
                            <span className="font-semibold break-words text-fg">{group.title}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="px-0 py-3 pr-4">
                        <Badge tone={group.type === "back" ? "accent" : "brand"} wrap>
                          {group.typeLabel}
                        </Badge>
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                        {COUNT.format(group.confirmedCount)}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 font-semibold">
                        {formatVnd(group.confirmedTotalVnd)}
                      </TableCell>
                      <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                        {formatShare(group.confirmedTotalVnd, group.sharePercent)}
                      </TableCell>
                      <TableCell className="px-0 py-3">
                        {group.statementPath ? (
                          <div className="min-w-0">
                            <Link href={group.statementPath} className="link print:hidden">
                              Xem sao kê
                            </Link>
                            <span className="hidden text-sm break-all text-muted print:inline">
                              {group.statementUrl ?? group.statementPath}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted">Không công khai</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>

            {/* Section 3: Chronological Confirmed GV… Appendix (multi-page safe: NO `.card` class) */}
            <section
              aria-labelledby="annual-report-appendix-heading"
              data-annual-report-appendix
              className="rounded-md border border-border bg-raised p-4 sm:p-6"
            >
              <h2 id="annual-report-appendix-heading" className="text-h2">
                3. Phụ lục chi tiết các lượt đã xác nhận ({COUNT.format(report.appendix.length)} lượt)
              </h2>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">
                Liệt kê theo trình tự thời gian từ đầu năm đến cuối năm (giờ Việt Nam, UTC+7). Mỗi mã tham chiếu có thể
                dùng để đối chiếu trực tiếp trên sao kê công khai của chiến dịch tương ứng.
              </p>

              <Table
                regionLabel="Phụ lục chi tiết các lượt ủng hộ đã xác nhận"
                wrapperClassName="mt-4"
                scrollHint
                className="border-collapse"
              >
                <TableHeader className="bg-raised">
                  <TableRow className="hover:bg-raised">
                    <TableHead className="px-0 py-2 pr-3 font-semibold">#</TableHead>
                    <TableHead className="px-0 py-2 pr-4 font-semibold">Thời gian (VN)</TableHead>
                    <TableHead className="px-0 py-2 pr-4 font-semibold">Mã đối chiếu</TableHead>
                    <TableHead className="px-0 py-2 pr-4 font-semibold">Chiến dịch / Dự án</TableHead>
                    <TableHead className="px-0 py-2 pr-4 font-semibold">Trạng thái</TableHead>
                    <TableHead numeric className="px-0 py-2 font-semibold">
                      Thực nhận (VND)
                    </TableHead>
                    <TableHead className="px-0 py-2 pl-4 font-semibold print:hidden">
                      Biên nhận &amp; đối chiếu
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {report.appendix.map((entry, idx) => (
                    <TableRow key={entry.id}>
                      <TableCell className="px-0 py-3 pr-3 text-muted tabular-nums">{COUNT.format(idx + 1)}</TableCell>
                      <TableCell className="px-0 py-3 pr-4 whitespace-nowrap">{entry.createdAtText}</TableCell>
                      <TableCell className="px-0 py-3 pr-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <RefCode>{entry.referenceCode}</RefCode>
                          {entry.referenceCode.length > 0 && (
                            <CopyButton
                              value={entry.referenceCode}
                              name={`mã đối chiếu ${entry.referenceCode}`}
                              className="min-h-11 px-2.5 py-1 text-sm print:hidden"
                            />
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="px-0 py-3 pr-4">
                        <div className="min-w-0">
                          <span className="font-medium break-words text-fg">{entry.campaignTitle}</span>
                          <span className="ml-2 text-muted">({entry.typeLabel})</span>
                        </div>
                      </TableCell>
                      <TableCell className="px-0 py-3 pr-4 whitespace-nowrap">{entry.statusLabel}</TableCell>
                      <TableCell numeric className="px-0 py-3 font-semibold whitespace-nowrap">
                        {formatVnd(entry.receivedAmountVnd)}
                      </TableCell>
                      <TableCell className="px-0 py-2 pl-4 whitespace-nowrap print:hidden">
                        {entry.receiptPath || entry.statementVerifyPath ? (
                          <div data-annual-report-row-actions className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            {entry.receiptPath && (
                              <Link
                                href={entry.receiptPath}
                                aria-label={`Xem biên nhận ${entry.referenceCode}`}
                                className="inline-flex min-h-11 items-center text-sm link"
                              >
                                Biên nhận
                              </Link>
                            )}
                            {entry.statementVerifyPath && (
                              <Link
                                href={entry.statementVerifyPath}
                                aria-label={`Đối chiếu ${entry.referenceCode} trên sao kê công khai`}
                                className="inline-flex min-h-11 items-center text-sm link"
                              >
                                Đối chiếu
                              </Link>
                            )}
                          </div>
                        ) : (
                          <span className="text-sm text-muted">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}

                  <TableRow className="bg-surface/60 [print-color-adjust:exact]">
                    <TableHead scope="row" colSpan={5} className="px-0 py-3 pr-4 font-semibold text-fg">
                      Tổng cộng thực nhận đã xác nhận năm {report.year} ({COUNT.format(report.totalConfirmedCount)}{" "}
                      lượt)
                    </TableHead>
                    <TableCell numeric className="px-0 py-3 font-bold whitespace-nowrap text-primary">
                      {formatVnd(report.totalConfirmedVnd)}
                    </TableCell>
                    <TableCell className="px-0 py-3 pl-4 print:hidden" />
                  </TableRow>
                </TableBody>
              </Table>
            </section>

            {/* SSR Zero-JS Public Verification QR Card (DOS/Give#1251) */}
            {statementQr && (
              <VerificationQrCard
                campaignTitle={
                  isCampaignStatementQr ? topPublicCampaign!.title : `Hồ sơ tổng hợp ủng hộ năm ${report.year}`
                }
                statementQr={statementQr}
                reportQr={checkerQr}
                generatedAtText={report.generatedAtText}
                generatedAtIso={now.toISOString()}
                description="Quét bằng camera điện thoại để đối chiếu bản in A4 này với sao kê công khai và công cụ kiểm tra sao kê độc lập trên Give.vn. Mã QR chỉ chứa đường dẫn công khai, không chứa thông tin cá nhân."
                statementQrMeta={
                  isCampaignStatementQr
                    ? {
                        title: "Sao kê chiến dịch tiêu biểu",
                        subtitle: `Quét để đối chiếu sao kê công khai của "${topPublicCampaign!.title}"`,
                        ariaLabel: `Mã QR đối chiếu sao kê công khai trên Give.vn cho chiến dịch ${topPublicCampaign!.title}`,
                      }
                    : {
                        title: "Trang minh bạch Give.vn",
                        subtitle: "Quét để xem sổ cái công khai trên Give.vn",
                        ariaLabel: "Mã QR mở trang minh bạch công khai trên Give.vn",
                      }
                }
                reportQrMeta={{
                  title: "Kiểm tra sao kê độc lập",
                  subtitle: "Quét để đối chiếu tệp sao kê ngân hàng trực tiếp trên trình duyệt",
                  ariaLabel: "Mã QR mở công cụ kiểm tra sao kê độc lập trên Give.vn",
                }}
                className="print:break-inside-avoid"
              />
            )}
          </>
        )}

        {/* Section 4: Gross-vs-Refund Caveat & Non-Tax-Invoice Legal Disclaimer */}
        <section
          aria-labelledby="annual-report-disclaimer-heading"
          data-annual-report-disclaimer
          className="rounded-md bg-surface p-4 [print-color-adjust:exact] sm:p-6 print:break-inside-avoid"
        >
          <h2 id="annual-report-disclaimer-heading" className="text-h3">
            {hasContributions ? "4." : "1."} Lưu ý về phạm vi số liệu &amp; giá trị pháp lý
          </h2>

          <div className="mt-3 space-y-3 text-sm">
            <p className="max-w-[68ch] text-fg" data-annual-report-non-tax-disclaimer>
              {report.nonTaxDisclaimer}
            </p>
            <p
              className={report.hasRewardBacking ? "max-w-[68ch] font-medium text-fg" : "max-w-[68ch] text-muted"}
              data-annual-report-refund-caveat
            >
              <strong className="font-semibold text-fg">Về số tiền thực nhận và hoàn trả sau thanh toán: </strong>
              {report.grossRefundCaveat}
            </p>
            <p className="max-w-[68ch] text-muted">{report.footerNote}</p>
          </div>
        </section>
      </div>
    </div>
  )
}
