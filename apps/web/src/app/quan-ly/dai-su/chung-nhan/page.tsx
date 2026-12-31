import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { VerificationQrCard } from "@/components/report/VerificationQrCard"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { CheckBadgeIcon, DownloadIcon, HeartIcon, LockIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import {
  ambassadorHubExportFilename,
  ambassadorHubExportHref,
  buildAmbassadorCertificateModel,
  formatAmbassadorCount,
  formatAmbassadorSharePercent,
  formatAmbassadorVnd,
} from "@/lib/ambassador-hub"
import { listMyAmbassadorLinks, type MyAmbassadorLink } from "@/lib/ambassadors"
import { siteOrigin } from "@/lib/auth/origin"
import { requireSession } from "@/lib/auth/session"
import { buildVerificationQrSvgData, sanitizeDecree93Origin } from "@/lib/decree-93-report"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AmbassadorCertificateCardExportButton } from "./AmbassadorCertificateCardExportButton"
import { PrintCertificateButton } from "./PrintCertificateButton"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Chứng nhận Đại sứ Lan tỏa (A4)",
  robots: { index: false, follow: false },
}

const CERTIFICATE_PATH = "/quan-ly/dai-su/chung-nhan"

/**
 * Route-scoped A4 print styles for `/quan-ly/dai-su/chung-nhan` (DOS/Give#443).
 * Kept inside this route instead of `globals.css` and paired with utility classes
 * (never `.card`) on multi-page sections so Tailwind v4 print pagination never
 * clips tall tables.
 */
const CERTIFICATE_PRINT_STYLES = `
@page {
  size: A4 portrait;
  margin: 14mm 12mm 16mm 12mm;
}
@media print {
  [data-ambassador-certificate] thead {
    display: table-header-group;
  }
  [data-ambassador-certificate] tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  [data-ambassador-certificate] h2,
  [data-ambassador-certificate] h3 {
    break-after: avoid;
    page-break-after: avoid;
  }
}
`

/**
 * Printable A4 Ambassador Impact Certificate (`/quan-ly/dai-su/chung-nhan`,
 * DOS/Give#443).
 *
 * Security, privacy & Decree 93 invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Clean redirect to `/auth/login?return_path=...` on expired/rejected JWT.
 * - Fails closed on DB/RPC errors (rethrows to route `error.tsx`, never swallows).
 * - Unlocks STRICTLY when `totalMatchedVnd > 0 && totalMatchedCount > 0`.
 * - Zero donor PII: renders only verified net matched aggregates and public
 *   statement verification links gated on `isPublicStatus && SLUG_PATTERN`.
 * - Displays explicit Decree 93 non-tax-receipt / verified-ledger-only disclaimer.
 */
export default async function AmbassadorCertificatePage() {
  const session = await requireSession(CERTIFICATE_PATH)
  const db = dbAs(session.accessToken)

  let links: MyAmbassadorLink[]
  try {
    links = await listMyAmbassadorLinks(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(CERTIFICATE_PATH)}`)
    }
    throw error
  }

  const now = new Date()
  const origin = siteOrigin()
  const cert = buildAmbassadorCertificateModel({
    links,
    holderFallbackName: session.user.name,
    generatedAt: now,
    origin,
  })

  const exportHref = ambassadorHubExportHref()
  const exportFilename = ambassadorHubExportFilename()
  const plainDisclaimer = cert.disclaimer
    .replaceAll("liên kết đồng hành (?ref=)", "liên kết chia sẻ")
    .replace(/\s*\(\?ref=\)/g, "")

  // Strict Zero-PII / Public-URL-Only QR Invariant (DOS/Give#1251):
  // Never encode `/quan-ly/*` or donor/ambassador PII — only the top verified
  // public campaign's `/chien-dich/[slug]/sao-ke` (fallback `${safeOrigin}/minh-bach`).
  const safeOrigin = sanitizeDecree93Origin(origin)
  const topPublicRow = cert.eligible
    ? cert.verifiedRows.find((row) => row.statementUrl !== null && row.statementPath !== null)
    : undefined
  const topCampaignQr = topPublicRow?.statementPath
    ? buildVerificationQrSvgData(`${safeOrigin}${topPublicRow.statementPath}`)
    : null
  const verificationQr = cert.eligible ? (topCampaignQr ?? buildVerificationQrSvgData(`${safeOrigin}/minh-bach`)) : null
  const isCampaignStatementQr = Boolean(topCampaignQr && topPublicRow)

  return (
    <div
      className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24 print:max-w-none print:px-0 print:pt-0 print:pb-0"
      data-ambassador-certificate
    >
      <style>{CERTIFICATE_PRINT_STYLES}</style>

      {/* Screen-only navigation & actions */}
      <nav
        aria-label="Điều hướng chứng nhận đại sứ"
        className="flex flex-wrap items-center justify-between gap-4 print:hidden"
      >
        <Link
          href="/quan-ly/dai-su"
          className="-ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm text-muted hover:text-fg hover:underline"
        >
          <span aria-hidden>←</span>
          <span>Trung tâm Đại sứ lan tỏa</span>
        </Link>

        {cert.eligible && (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm" })}
            >
              <DownloadIcon aria-hidden />
              <span>Tải bảng tính (CSV)</span>
            </a>
            <AmbassadorCertificateCardExportButton
              input={{
                holderDisplayName: cert.distinctAmbassadorNames[0] || "Đại sứ lan tỏa Give",
                totalMatchedVnd: cert.summary.totalMatchedVnd,
                totalMatchedCount: cert.summary.totalMatchedCount,
                verifiedCampaignCount: cert.verifiedRows.length,
                giveMatchedVnd: cert.summary.giveMatchedVnd,
                giveMatchedCount: cert.summary.giveMatchedCount,
                backMatchedVnd: cert.summary.backMatchedVnd,
                backMatchedCount: cert.summary.backMatchedCount,
                generatedAtText: cert.generatedAtText,
                earliestLinkAtText: cert.earliestLinkAtText,
                topCampaignTitle: isCampaignStatementQr ? topPublicRow!.campaignTitle : null,
                topCampaignStatementPath: isCampaignStatementQr ? topPublicRow!.statementPath : null,
                origin: safeOrigin,
              }}
            />
            <PrintCertificateButton />
          </div>
        )}
      </nav>

      {!cert.eligible ? (
        <div className="mt-6 space-y-8" data-ambassador-certificate-locked>
          <div className="rounded-md border border-border bg-raised p-4 sm:p-6">
            <EmptyState
              level={1}
              icon={<LockIcon width={40} height={40} />}
              title="Chứng nhận Đại sứ Lan tỏa chưa mở khóa"
              action={
                <div className="flex flex-wrap justify-center gap-3">
                  <ButtonLink href="/quan-ly/dai-su" variant="secondary">
                    Về Trung tâm Đại sứ
                  </ButtonLink>
                  <ButtonLink href="/chien-dich">Khám phá chiến dịch</ButtonLink>
                </div>
              }
            >
              Chứng nhận tác động sẽ mở ngay khi có lượt ủng hộ đầu tiên đã đối soát qua liên kết chia sẻ của bạn (tính
              theo số tiền thực nhận sau khi trừ hoàn tiền, nếu có).
            </EmptyState>
          </div>

          <section
            aria-labelledby="cert-locked-disclaimer-heading"
            data-ambassador-certificate-disclaimer
            className="rounded-md bg-surface p-4 sm:p-6"
          >
            <h2 id="cert-locked-disclaimer-heading" className="text-h3">
              Lưu ý minh bạch &amp; phạm vi ghi nhận
            </h2>
            <p className="mt-2 max-w-[68ch] text-sm text-fg">{plainDisclaimer}</p>
          </section>
        </div>
      ) : (
        <div className="mt-6 space-y-8 print:mt-0 print:space-y-6" data-ambassador-certificate-unlocked>
          {/* Crisp, non-duplicated Page 1 print letterhead */}
          <div className="print-only hidden border-b border-border pb-3 print:block">
            <p className="text-sm font-semibold text-muted">
              Give · give.vn · Chứng nhận Ghi nhận Đóng góp Lan tỏa (Khổ A4)
            </p>
          </div>

          {/* Certificate Header & Seal */}
          <header className="space-y-4 rounded-md border border-border bg-raised p-6 sm:p-8 print:break-inside-avoid print:p-6">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Badge tone="brand" wrap icon={<CheckBadgeIcon width={16} height={16} />}>
                  Đã đối soát sổ cái Give
                </Badge>
                <Badge tone="info" wrap>
                  Chỉ tính số liệu ròng sau hoàn tiền
                </Badge>
              </div>
              <span className="text-sm text-muted">Không hiển thị thông tin cá nhân người ủng hộ</span>
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-sm font-semibold tracking-wide text-primary uppercase">Chứng nhận Đại sứ Lan tỏa</p>
              <h1 className="text-h1-phone tracking-tight break-words sm:text-h1">{cert.holderDisplayName}</h1>
              <p className="max-w-[68ch] text-fg">
                Ghi nhận đóng góp lan tỏa cộng đồng trên nền tảng gây quỹ minh bạch Give thông qua các liên kết chia sẻ
                đã được đối soát thực nhận từ sao kê ngân hàng.
              </p>
            </div>

            <dl className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Tổng đã lan tỏa (VND)</dt>
                <dd className="mt-1 text-h2 break-words text-primary tabular-nums">
                  {formatAmbassadorVnd(cert.summary.totalMatchedVnd)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Lượt ủng hộ đã đối soát</dt>
                <dd className="mt-1 text-h2 text-fg tabular-nums">
                  {formatAmbassadorCount(cert.summary.totalMatchedCount)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Chiến dịch có đóng góp</dt>
                <dd className="mt-1 text-h2 text-fg tabular-nums">{formatAmbassadorCount(cert.verifiedRows.length)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Thời điểm xuất bản</dt>
                <dd className="mt-1 text-base text-fg tabular-nums">{cert.generatedAtText}</dd>
                {cert.earliestLinkAtText && (
                  <p className="mt-0.5 text-sm text-muted tabular-nums">Đồng hành từ {cert.earliestLinkAtText}</p>
                )}
              </div>
            </dl>
          </header>

          {/* Split Summary (Charity vs Creative) */}
          <section
            aria-labelledby="cert-split-heading"
            className="rounded-md border border-border bg-raised p-4 sm:p-6 print:break-inside-avoid"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary [print-color-adjust:exact]">
                <ShieldIcon width={20} height={20} />
              </span>
              <div className="min-w-0">
                <h2 id="cert-split-heading" className="text-h2">
                  1. Cơ cấu tác động đã đối soát
                </h2>
                <p className="mt-1 max-w-[68ch] text-sm text-muted">
                  Tổng hợp từ các khoản đã khớp sao kê ngân hàng thực tế (đã khấu trừ các khoản hoàn tiền), không bao
                  gồm lượt chờ chuyển khoản hoặc đã hủy.
                </p>
              </div>
            </div>

            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
                <dt className="flex items-center gap-1.5 text-sm font-medium text-muted">
                  <HeartIcon width={16} height={16} className="shrink-0 text-primary" />
                  <span>Chiến dịch từ thiện</span>
                </dt>
                <dd className="mt-1 text-h3 text-fg tabular-nums">
                  {formatAmbassadorVnd(cert.summary.giveMatchedVnd)}
                </dd>
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {formatAmbassadorCount(cert.summary.giveMatchedCount)} lượt đã đối soát
                </p>
              </div>

              <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
                <dt className="flex items-center gap-1.5 text-sm font-medium text-muted">
                  <SparkIcon width={16} height={16} className="shrink-0 text-accent" />
                  <span>Dự án sáng tạo</span>
                </dt>
                <dd className="mt-1 text-h3 text-fg tabular-nums">
                  {formatAmbassadorVnd(cert.summary.backMatchedVnd)}
                </dd>
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {formatAmbassadorCount(cert.summary.backMatchedCount)} lượt đã đối soát
                </p>
              </div>
            </dl>
          </section>

          {/* Verified Campaign Breakdown Table (Multi-page safe: NO `.card`, ALWAYS `overflow-x-auto print:overflow-visible`) */}
          <section
            aria-labelledby="cert-campaigns-heading"
            data-ambassador-certificate-table
            className="rounded-md border border-border bg-raised p-4 sm:p-6"
          >
            <h2 id="cert-campaigns-heading" className="text-h2">
              2. Chi tiết tác động theo chiến dịch ({formatAmbassadorCount(cert.verifiedRows.length)})
            </h2>
            <p className="mt-2 max-w-[68ch] text-sm text-muted">
              Chỉ liệt kê các chiến dịch đã phát sinh ít nhất 1 lượt ủng hộ đối soát thành công. Liên kết sao kê công
              khai chỉ hiển thị đối với các chiến dịch ở trạng thái công khai hợp lệ.
            </p>

            <Table
              regionLabel="Bảng chi tiết tác động đại sứ lan tỏa theo chiến dịch"
              wrapperClassName="mt-4"
              scrollHint
              className="border-collapse"
            >
              <TableHeader className="bg-raised">
                <TableRow className="hover:bg-raised">
                  <TableHead className="px-0 py-2 pr-4 font-semibold">Chiến dịch / Dự án</TableHead>
                  <TableHead className="px-0 py-2 pr-4 font-semibold">Loại</TableHead>
                  <TableHead className="px-0 py-2 pr-4 font-semibold">Tên đại sứ</TableHead>
                  <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                    Lượt đối soát
                  </TableHead>
                  <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                    Tổng lan tỏa (VND)
                  </TableHead>
                  <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                    Tỷ trọng
                  </TableHead>
                  <TableHead className="px-0 py-2 font-semibold">Sao kê đối chiếu</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                {cert.verifiedRows.map((row) => (
                  <TableRow key={`${row.campaignId}-${row.refCode}`}>
                    <TableCell className="px-0 py-3 pr-4">
                      <div className="min-w-0">
                        {row.campaignPath ? (
                          <Link
                            href={row.campaignPath}
                            className="font-semibold break-words text-fg underline-offset-4 hover:text-primary hover:underline print:no-underline"
                          >
                            {row.campaignTitle}
                          </Link>
                        ) : (
                          <span className="font-semibold break-words text-fg">{row.campaignTitle}</span>
                        )}
                        <p className="text-sm text-muted">{row.campaignStatusLabel}</p>
                      </div>
                    </TableCell>
                    <TableCell className="px-0 py-3 pr-4">
                      <Badge tone={row.campaignType === "back" ? "accent" : "brand"} wrap>
                        {row.campaignTypeLabel}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-0 py-3 pr-4 break-words">{row.displayName}</TableCell>
                    <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                      {formatAmbassadorCount(row.matchedCount)}
                    </TableCell>
                    <TableCell numeric className="px-0 py-3 pr-4 font-semibold whitespace-nowrap">
                      {formatAmbassadorVnd(row.matchedTotalVnd)}
                    </TableCell>
                    <TableCell numeric className="px-0 py-3 pr-4 text-muted">
                      {formatAmbassadorSharePercent(row.matchedTotalVnd, row.sharePercent)}
                    </TableCell>
                    <TableCell className="px-0 py-3">
                      {row.statementPath ? (
                        <div className="min-w-0">
                          <Link href={row.statementPath} className="link print:hidden">
                            Xem sao kê
                          </Link>
                          <span className="hidden text-sm break-all text-muted print:inline">
                            {row.statementUrl ?? row.statementPath}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted">Không công khai</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}

                <TableRow className="bg-surface/60 [print-color-adjust:exact]">
                  <TableHead scope="row" colSpan={3} className="px-0 py-3 pr-4 font-semibold text-fg">
                    Tổng cộng đã đối soát ({formatAmbassadorCount(cert.verifiedRows.length)} chiến dịch)
                  </TableHead>
                  <TableCell numeric className="px-0 py-3 pr-4 font-semibold">
                    {formatAmbassadorCount(cert.summary.totalMatchedCount)}
                  </TableCell>
                  <TableCell numeric className="px-0 py-3 pr-4 font-bold whitespace-nowrap text-primary">
                    {formatAmbassadorVnd(cert.summary.totalMatchedVnd)}
                  </TableCell>
                  <TableCell numeric className="px-0 py-3 pr-4 font-semibold text-muted">
                    100%
                  </TableCell>
                  <TableCell className="px-0 py-3 text-muted">—</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </section>

          {/* SSR Zero-JS Public Verification QR Card (DOS/Give#1251) */}
          {verificationQr && (
            <VerificationQrCard
              campaignTitle={isCampaignStatementQr ? topPublicRow!.campaignTitle : "Chứng nhận Đại sứ Lan tỏa Give"}
              statementQr={verificationQr}
              generatedAtText={cert.generatedAtText}
              generatedAtIso={cert.generatedAtIso}
              description="Quét bằng camera điện thoại để đối chiếu bản in A4 này với sao kê công khai trực tuyến trên Give.vn. Mã QR chỉ chứa đường dẫn công khai, không chứa thông tin cá nhân."
              statementQrMeta={
                isCampaignStatementQr
                  ? {
                      title: "Sao kê chiến dịch tiêu biểu",
                      subtitle: `Quét để đối chiếu sao kê công khai của "${topPublicRow!.campaignTitle}"`,
                      ariaLabel: `Mã QR đối chiếu sao kê công khai trên Give.vn cho chiến dịch ${topPublicRow!.campaignTitle}`,
                    }
                  : {
                      title: "Trang minh bạch Give.vn",
                      subtitle: "Quét để xem sổ cái công khai và công cụ kiểm chứng sao kê trên Give.vn",
                      ariaLabel: "Mã QR mở trang minh bạch công khai trên Give.vn",
                    }
              }
              className="print:break-inside-avoid"
            />
          )}

          {/* Decree 93 Non-Tax-Receipt & Transparency Disclaimer */}
          <section
            aria-labelledby="cert-disclaimer-heading"
            data-ambassador-certificate-disclaimer
            className="rounded-md bg-surface p-4 [print-color-adjust:exact] sm:p-6 print:break-inside-avoid"
          >
            <h2 id="cert-disclaimer-heading" className="text-h3">
              3. Lưu ý pháp lý &amp; minh bạch theo Nghị định 93/2021/NĐ-CP
            </h2>
            <div className="mt-3 space-y-2 text-sm">
              <p className="max-w-[68ch] text-fg">{plainDisclaimer}</p>
              <p className="max-w-[68ch] text-muted">{cert.footerNote}</p>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
