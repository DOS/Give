import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"

import { TypeBadge } from "@/components/badges"
import { ProgressBar } from "@/components/ProgressBar"
import { Badge } from "@/components/ui/Badge"
import { CheckBadgeIcon, LedgerIcon, QrCodeIcon, ShieldIcon } from "@/components/ui/icons"
import { getPublicAmbassadorRef, sanitizeAmbassadorRef } from "@/lib/ambassadors"
import { siteOrigin } from "@/lib/auth/origin"
import {
  buildPrintablePosterModel,
  campaignPosterHref,
  isPrintablePosterEligible,
  parsePosterSize,
  POSTER_SIZES,
  type PosterQrSvg,
} from "@/lib/campaign-poster"
import { getCampaignBySlug, getPublicOrganizer } from "@/lib/campaigns"
import { SLUG_PATTERN } from "@/lib/slug"
import { getMoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

import { PrintPosterButton } from "./PrintPosterButton"

/**
 * Printable A4/A5 Offline Fundraising Poster & Ambassador Standee at
 * `/chien-dich/[slug]/ap-phich` (DOS/Give#430).
 *
 * Security, privacy & Decree 93 invariants:
 * - Strictly anonymous `dbAs()` ONLY — ZERO `dbService()`, ZERO cookies or
 *   session lookups, ZERO donor PII, ZERO raw bank account numbers or static
 *   VietQR codes.
 * - Primary vector SVG QR routes to `/chien-dich/[slug]` (with DB-validated
 *   `?ref=` when present) so every offline donor gets a unique `GV…` code.
 * - Secondary vector SVG QR routes to `/chien-dich/[slug]/sao-ke` for instant
 *   on-site Decree 93/2021/NĐ-CP proof.
 * - Strict public-live safety gate: returns 404 (`notFound()`) for invalid
 *   slugs, non-public campaigns, `status !== "live"`, `payments_stopped_at != null`,
 *   expired dates, or if `totals` fails to load (fail closed).
 * - Fail-open `?ref=` sanitization: invalid or unknown `?ref=` is ignored
 *   cleanly and never reflected into URLs, QR payloads, or UI.
 * - Zero JavaScript required to print: vector `<svg shape-rendering="crispEdges">`
 *   QR codes and route-scoped `@page` rules render directly from SSR HTML.
 */
const loadEligiblePosterCampaign = cache(async (slug: string) => {
  if (!SLUG_PATTERN.test(slug) || slug.length > 80) return null
  const db = dbAs()
  const campaign = await getCampaignBySlug(db, slug)
  if (!campaign) return null
  const totals = await getMoneyTotals(db, campaign.id).catch(() => null)
  if (!isPrintablePosterEligible(campaign, totals) || !totals) return null
  return { campaign, totals, db }
})

function VectorQrCode({ qr, label, compact }: { qr: PosterQrSvg; label: string; compact: boolean }) {
  return (
    <div
      className={clsx(
        "mx-auto aspect-square w-full overflow-hidden rounded border border-border",
        compact ? "max-w-[196px] print:max-w-[184px]" : "max-w-[248px] print:max-w-[236px]"
      )}
    >
      <svg
        viewBox={`0 0 ${qr.size} ${qr.size}`}
        role="img"
        aria-label={label}
        shapeRendering="crispEdges"
        className="block h-full w-full"
      >
        <rect width={qr.size} height={qr.size} fill="#ffffff" />
        <path d={qr.path} fill="#111318" />
      </svg>
    </div>
  )
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const loaded = await loadEligiblePosterCampaign((await params).slug)
  if (!loaded) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: true },
    }
  }
  const { campaign } = loaded
  const canonicalPath = campaignPosterHref(campaign.slug)
  const ogImageUrl = `/chien-dich/${encodeURIComponent(campaign.slug)}/opengraph-image`
  const title = `Bản in poster: ${campaign.title}`
  const description =
    "Poster sự kiện in khổ A4/A5 gồm mã QR ủng hộ và mã QR sao kê công khai trực tiếp trên Give theo tinh thần Nghị định 93/2021/NĐ-CP."
  return {
    title,
    description,
    robots: { index: false, follow: true },
    alternates: { canonical: canonicalPath },
    openGraph: {
      type: "website",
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
          alt: campaign.title,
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

export default async function CampaignPosterPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams])
  const loaded = await loadEligiblePosterCampaign(slug)
  if (!loaded) notFound()

  const { campaign, totals, db } = loaded
  const size = parsePosterSize(query.size)
  const sanitizedRef = sanitizeAmbassadorRef(query.ref)

  const [organizer, ambassador] = await Promise.all([
    getPublicOrganizer(db, campaign.id).catch(() => null),
    sanitizedRef ? getPublicAmbassadorRef(db, campaign.id, sanitizedRef).catch(() => null) : Promise.resolve(null),
  ])

  const poster = buildPrintablePosterModel({
    campaign,
    totals,
    organizer,
    ambassador,
    size,
    origin: siteOrigin(),
  })

  if (!poster) notFound()

  const isA5 = poster.size === "a5"

  return (
    <div className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24 print:m-0 print:max-w-none print:p-0">
      <style>{poster.printCss}</style>

      {/* Screen-only toolbar: back link, A4/A5 paper toggle, print trigger */}
      <nav
        aria-label="Điều khiển bản in poster"
        className="flex flex-wrap items-center justify-between gap-4 print:hidden"
      >
        <Link href={poster.backHref} className="hit-area text-sm link">
          ← Quay lại chiến dịch
        </Link>

        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Khổ giấy in" className="inline-flex items-center gap-1 rounded bg-surface p-1">
            {POSTER_SIZES.map((option) => {
              const active = option.value === poster.size
              return (
                <Link
                  key={option.value}
                  href={poster.sizeHrefs[option.value]}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "inline-flex min-h-9 items-center rounded px-3 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2",
                    active ? "border border-border bg-raised text-fg" : "text-muted hover:text-fg"
                  )}
                >
                  {option.shortLabel}
                </Link>
              )
            })}
          </div>

          <PrintPosterButton size={poster.size} />
        </div>
      </nav>

      {/* Screen-only helper line */}
      <p data-poster-print-guide className="mt-4 max-w-[68ch] text-sm text-muted print:hidden">
        Khổ in đang chọn: <strong className="font-semibold text-fg">{poster.sizeSpec.label}</strong>. Nhấn &quot;In
        poster&quot; để in giấy A4/A5 hoặc lưu PDF — mã QR luôn sắc nét.
      </p>

      {/* Paper preview stage on screen; clean full-bleed sheet in print */}
      <div className="mt-6 rounded-md bg-surface p-4 sm:p-8 print:mt-0 print:rounded-none print:bg-bg print:p-0">
        <article
          data-printable-poster=""
          data-poster-size={poster.size}
          aria-label={`Poster sự kiện khổ ${poster.size.toUpperCase()} cho chiến dịch ${poster.title}`}
          className={clsx(
            "mx-auto w-full rounded-md border border-border bg-raised text-fg",
            isA5 ? "max-w-[559px] p-4 sm:p-6" : "max-w-[794px] p-4 sm:p-8"
          )}
        >
          {/* Brand & trust badges row */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div className="flex items-center gap-2">
              <span
                className="inline-flex size-7 shrink-0 items-center justify-center rounded bg-primary text-primary-fg"
                aria-hidden
              >
                <svg viewBox="0 0 24 24" width={16} height={16} fill="none" focusable="false">
                  <path
                    d="M20 6 9 17l-5-5"
                    stroke="currentColor"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span className="text-lg font-bold text-fg">Give</span>
              <span className="text-sm text-muted">· give.vn</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <TypeBadge type={poster.type} />
              {poster.verifiedStatementBadge && (
                <Badge tone="brand" icon={<ShieldIcon width={16} height={16} />}>
                  {poster.verifiedStatementBadge}
                </Badge>
              )}
            </div>
          </header>

          {/* Campaign title, summary & organizer verification */}
          <section className={clsx(isA5 ? "mt-4" : "mt-6")}>
            <h1
              className={clsx("font-bold break-words text-fg", isA5 ? "text-h2 leading-8" : "text-h1-phone sm:text-h1")}
            >
              {poster.title}
            </h1>

            {poster.summary && !isA5 && <p className="mt-2 max-w-[68ch] text-base text-muted">{poster.summary}</p>}

            {poster.organizerName && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-fg">
                <span className="text-muted">Người tổ chức:</span>
                <span className="font-semibold text-fg">{poster.organizerName}</span>
                {poster.organizerVerified && (
                  <Badge tone="brand" icon={<CheckBadgeIcon width={16} height={16} />}>
                    {poster.organizerVerificationLabel}
                  </Badge>
                )}
              </div>
            )}

            {poster.ambassador && (
              <div
                data-ambassador-attribution=""
                className={clsx("rounded-md bg-primary-soft text-fg", isA5 ? "mt-3 px-3 py-2" : "mt-4 px-4 py-3")}
              >
                <p className="text-sm font-semibold text-primary">
                  Kêu gọi đồng hành qua đại sứ: {poster.ambassador.displayName}
                </p>
                <p className="mt-1 text-sm text-fg">
                  Lượt ủng hộ qua mã QR bên dưới sẽ được ghi nhận đồng hành cùng đại sứ này trên Give.
                </p>
              </div>
            )}
          </section>

          {/* Live progress snapshot */}
          <section
            aria-label="Tiến độ gây quỹ hiện tại"
            className={clsx("rounded-md bg-surface", isA5 ? "mt-4 p-4" : "mt-6 p-4 sm:p-6")}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm text-muted">{poster.raisedLabel}</p>
                <p className={clsx("mt-1 figure", isA5 ? "text-h2" : "text-figure")}>{poster.raisedText}</p>
              </div>
              <div className="min-w-0 text-left sm:text-right">
                <p className="text-sm font-semibold text-primary tabular-nums">{poster.percent}% mục tiêu</p>
                <p className="mt-1 text-sm text-muted tabular-nums">{poster.goalText}</p>
              </div>
            </div>

            {poster.showProgressBar && <ProgressBar percent={poster.percent} className="mt-3" />}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {poster.supportersText && <span className="font-medium text-fg">{poster.supportersText}</span>}
                {poster.timeRemainingText && <span>{poster.timeRemainingText}</span>}
              </div>
              <time dateTime={poster.snapshotAtIso} className="tabular-nums">
                Cập nhật lúc {poster.snapshotAtText}
              </time>
            </div>
          </section>

          {/* Dual vector SVG QR codes */}
          <section
            aria-label="Mã QR ủng hộ và kiểm tra sao kê"
            className={clsx(
              "grid grid-cols-1 border-t border-border sm:grid-cols-2 print:grid-cols-2",
              isA5 ? "mt-4 gap-4 pt-4" : "mt-6 gap-6 pt-6"
            )}
          >
            {/* Primary QR: Donate / Back page (unique GV... auto-reconciling flow) */}
            <div data-qr-block="primary" className="flex min-w-0 flex-col items-center text-center">
              <div className="inline-flex items-center gap-2 text-primary">
                <QrCodeIcon width={20} height={20} />
                <h2 className="text-h3 text-fg">
                  {poster.type === "give" ? "1. Quét mã để ủng hộ" : "1. Quét mã để đồng hành"}
                </h2>
              </div>

              <div className="mt-3 w-full">
                <VectorQrCode
                  qr={poster.primaryQr}
                  label={
                    poster.ambassador
                      ? `Mã QR mở trang chiến dịch ${poster.title} qua đại sứ ${poster.ambassador.displayName}`
                      : `Mã QR mở trang chiến dịch ${poster.title}`
                  }
                  compact={isA5}
                />
              </div>

              <p className="mt-3 text-sm text-fg">
                {poster.type === "give"
                  ? "Mở trang chiến dịch để nhận mã chuyển khoản GV… riêng, tự động đối chiếu vào sao kê."
                  : "Mở trang dự án để chọn phần quà và nhận mã cam kết GV… riêng trên Give."}
              </p>
              <p className="mt-2 text-sm font-semibold break-all text-primary">{poster.primaryQr.shortUrl}</p>
            </div>

            {/* Secondary QR: Live Public Statement (Decree 93/2021 on-site proof) */}
            <div data-qr-block="statement" className="flex min-w-0 flex-col items-center text-center">
              <div className="inline-flex items-center gap-2 text-primary">
                <LedgerIcon width={20} height={20} />
                <h2 className="text-h3 text-fg">2. Quét mã xem sao kê</h2>
              </div>

              <div className="mt-3 w-full">
                <VectorQrCode
                  qr={poster.statementQr}
                  label={`Mã QR mở sao kê công khai cho chiến dịch ${poster.title}`}
                  compact={isA5}
                />
              </div>

              <p className="mt-3 text-sm text-fg">
                Kiểm tra trực tiếp tiền vào, tiền ra và chứng từ giải ngân công khai theo Nghị định 93/2021/NĐ-CP.
              </p>
              <p className="mt-2 text-sm font-semibold break-all text-muted">{poster.statementQr.shortUrl}</p>
            </div>
          </section>

          {/* Anti-fraud & Decree 93 footer */}
          <footer className={clsx("border-t border-border text-sm text-muted", isA5 ? "mt-4 pt-3" : "mt-6 pt-4")}>
            <p className="text-fg">
              Mọi khoản ủng hộ đều tạo mã đối chiếu GV… riêng trên trang give.vn và đi thẳng vào tài khoản công khai của
              chiến dịch. Không chuyển khoản theo số tài khoản ngoài trang chiến dịch.
            </p>
            <p className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
              <span>Bản in sự kiện {poster.size.toUpperCase()} · Give</span>
              <span>Ảnh chụp tiến độ lúc {poster.snapshotAtText}</span>
            </p>
          </footer>
        </article>
      </div>
    </div>
  )
}
