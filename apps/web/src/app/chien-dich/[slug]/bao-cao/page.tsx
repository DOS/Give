import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"

import { Markdown } from "@/components/Markdown"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { CheckBadgeIcon, DownloadIcon, LedgerIcon, ShieldIcon } from "@/components/ui/icons"
import { listPublicAccountChanges } from "@/lib/account-swaps"
import { siteOrigin } from "@/lib/auth/origin"
import {
  buildCampaignDossier,
  campaignReportHref,
  DOSSIER_DECREE_REFERENCE,
  isClosingDossierStatus,
  isDossierEligibleStatus,
  type CampaignDossierModel,
} from "@/lib/campaign-dossier"
import { getCampaignBySlug, getPublicOrganizer, listMilestones, type Milestone } from "@/lib/campaigns"
import { csvFilenameSlug } from "@/lib/csv"
import { formatVnd } from "@/lib/format"
import { SLUG_PATTERN } from "@/lib/slug"
import { listPublicCampaignSponsorMatches, type PublicCampaignSponsorMatch } from "@/lib/sponsor-matching"
import { getMoneyTotals, statementHref } from "@/lib/statement"
import { computeStatementBreakdown, fetchStatementBreakdownRows, type BreakdownTone } from "@/lib/statement-breakdown"
import { dbAs } from "@/lib/supabase"
import { getCampaignImpactReport, getCampaignTransparencySummary } from "@/lib/transparency"

import { PrintReportButton } from "./PrintReportButton"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Printable Decree 93/2021 Campaign Transparency & Closing Dossier at
 * `/chien-dich/[slug]/bao-cao` (DOS/Give#417).
 *
 * Security, privacy & money invariants:
 * - Strictly anonymous `dbAs()` ONLY — ZERO `dbService()`, ZERO cookies or
 *   session lookups, ZERO `organizer_id` / `review_note` / `updated_by`, ZERO
 *   donor PII, ZERO raw bank account numbers or transfer memos.
 * - Strictly gated on `SLUG_PATTERN` (<= 80 chars) + `isPublicStatus(status)`
 *   (404 for drafts, `in_review`, `changes_requested`, pre-launch `approved`,
 *   `suspended`, and `cancelled`).
 * - VND-only math with explicit `unexplained_out_count > 0`,
 *   `unexplained_inbound_count > 0`, and `isTruncated` caveats plus an honest
 *   Decree 93/2021 non-audit-certification disclaimer.
 * - Closing impact report rendered ONLY when `published_at !== null` via safe
 *   `<Markdown>`.
 */
const loadCampaign = cache(async (slug: string) => {
  if (!SLUG_PATTERN.test(slug) || slug.length > 80) return null
  const db = dbAs()
  const campaign = await getCampaignBySlug(db, slug)
  return campaign && isDossierEligibleStatus(campaign.status) ? { campaign, db } : null
})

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
  const loaded = await loadCampaign((await params).slug)
  if (!loaded) return { title: "Không tìm thấy" }
  const prefix = isClosingDossierStatus(loaded.campaign.status) ? "Hồ sơ quyết toán" : "Hồ sơ minh bạch"
  return {
    title: `${prefix}: ${loaded.campaign.title}`,
    description:
      "Hồ sơ minh bạch tài chính và quyết toán công khai theo tinh thần Nghị định 93/2021/NĐ-CP: tổng hợp thu chi VND, lịch sử đổi tài khoản nhận, phân bổ giải ngân và báo cáo tổng kết.",
    alternates: {
      canonical: campaignReportHref(loaded.campaign.slug),
    },
  }
}

export default async function CampaignReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const loaded = await loadCampaign((await params).slug)
  if (!loaded) notFound()
  const { campaign, db } = loaded

  const [totals, organizer, transparency, impactReport, milestones, accountChanges, breakdownRows, sponsorMatches] =
    await Promise.all([
      getMoneyTotals(db, campaign.id),
      getPublicOrganizer(db, campaign.id).catch(() => null),
      getCampaignTransparencySummary(db, campaign.id).catch(() => null),
      getCampaignImpactReport(db, campaign.id).catch(() => null),
      listMilestones(db, campaign.id).catch(() => [] as Milestone[]),
      listPublicAccountChanges(db, campaign.id).catch(() => []),
      fetchStatementBreakdownRows(db, campaign.id).catch(() => null),
      campaign.type === "give"
        ? listPublicCampaignSponsorMatches(db, campaign.id).catch(() => [] as PublicCampaignSponsorMatch[])
        : Promise.resolve([] as PublicCampaignSponsorMatch[]),
    ])

  if (!totals) notFound()

  const breakdown = breakdownRows
    ? computeStatementBreakdown(breakdownRows.rows, milestones, {
        isTruncated: breakdownRows.isTruncated,
        maxRows: breakdownRows.maxRows,
      })
    : null

  const dossier = buildCampaignDossier({
    campaign,
    totals,
    organizer,
    transparency,
    impactReport,
    milestones,
    accountChanges,
    breakdown,
    sponsorMatches,
    origin: siteOrigin(),
  })

  if (!dossier) notFound()

  const safeCsvSlug = csvFilenameSlug(dossier.slug, "sao-ke")
  const { ledger, caveats, links } = dossier
  const hasCategories = dossier.categories.length > 0
  const hasMilestones = dossier.milestones.length > 0
  const showUnexplainedWarning = caveats.hasUnexplainedOut || caveats.hasUnexplainedInbound
  const fulfilledSponsorMatches = dossier.sponsorMatches.filter((m) => m.isFulfilled)
  const openSponsorMatches = dossier.sponsorMatches.filter((m) => !m.isFulfilled)

  return (
    <div className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24 print:pt-0 print:pb-0" data-campaign-dossier>
      {/* Print-only A4 letterhead */}
      <div className="print-only mb-6 hidden border-b border-border pb-4 print:block">
        <p className="text-sm font-semibold text-muted">Give · Hồ sơ công khai ({DOSSIER_DECREE_REFERENCE})</p>
        <p className="mt-1 text-h3 text-fg">{dossier.title}</p>
        <p className="mt-1 text-sm break-words text-muted">
          Bản gốc trực tuyến: <span className="underline">{links.reportUrl}</span>
          {" · "}
          Sao kê đối chiếu: <span className="underline">{links.statementUrl}</span>
          {" · "}
          Xuất lúc: {dossier.generatedAtText}
        </p>
      </div>

      {/* Screen-only navigation & actions */}
      <nav aria-label="Điều hướng hồ sơ" className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link
          href={links.campaignPath}
          className="-ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm break-words text-muted hover:text-fg hover:underline"
        >
          <span aria-hidden>←</span>
          <span>{dossier.title}</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={links.statementPath} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <LedgerIcon aria-hidden />
            <span>Xem sao kê gốc</span>
          </Link>
          <a
            href={links.csvExportPath}
            download={`sao-ke-${safeCsvSlug}.csv`}
            className={buttonClass({ variant: "secondary", size: "sm" })}
          >
            <DownloadIcon aria-hidden />
            <span>Tải CSV sao kê</span>
          </a>
          <PrintReportButton />
        </div>
      </nav>

      {/* Document title header */}
      <header className="mt-6 space-y-3 border-b border-border pb-6 print:mt-0 print:pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={caveats.isInterim ? "info" : "brand"}>{dossier.documentBadgeLabel}</Badge>
          <Badge tone={dossier.type === "back" ? "accent" : "brand"}>{dossier.typeLabel}</Badge>
          <Badge tone="neutral">{dossier.statusLabel}</Badge>
          <span className="text-sm text-muted">Tham chiếu: {DOSSIER_DECREE_REFERENCE}</span>
        </div>

        <h1 className="text-h1-phone tracking-tight sm:text-h1">{dossier.documentTitle}</h1>
        <p className="text-h2 text-fg">{dossier.title}</p>
        {dossier.summary && <p className="max-w-[68ch] text-fg">{dossier.summary}</p>}

        {caveats.isInterim && (
          <div role="note" data-dossier-interim className="rounded-md bg-surface p-4 text-sm text-fg">
            <p className="font-semibold text-fg">Hồ sơ đang được cập nhật</p>
            <p className="mt-1 max-w-[68ch] text-muted">
              Chiến dịch hiện ở trạng thái {dossier.statusLabel.toLowerCase()}. Các số liệu VND dưới đây phản ánh sao kê
              đã ghi nhận tới{" "}
              <span className="font-medium text-fg">{dossier.lastStatementAtText ?? dossier.generatedAtText}</span> và
              sẽ tiếp tục thay đổi cho tới khi chiến dịch kết thúc.
            </p>
          </div>
        )}
      </header>

      <div className="mt-8 space-y-8 print:mt-6 print:space-y-6">
        {/* Section 1: Campaign & Organizer Identity */}
        <section aria-labelledby="dossier-identity-heading" className="card p-4 sm:p-6">
          <h2 id="dossier-identity-heading" className="text-h2">
            1. Thông tin chiến dịch &amp; đơn vị tổ chức
          </h2>

          <dl className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Đơn vị / cá nhân tổ chức</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2 text-base font-semibold text-fg">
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
                    <Badge tone={dossier.organizer.isVerified ? "brand" : "neutral"}>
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
              <dd className="mt-1 text-base text-fg tabular-nums">{dossier.generatedAtText}</dd>
            </div>

            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Sao kê đối chiếu công khai</dt>
              <dd className="mt-1 text-sm break-words text-fg">
                <Link href={links.statementPath} className="link print:text-fg print:no-underline">
                  {links.statementUrl}
                </Link>
              </dd>
            </div>
          </dl>
        </section>

        {/* Section 2: Reconciled VND Ledger Summary */}
        <section aria-labelledby="dossier-ledger-heading" className="card p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary [print-color-adjust:exact]">
              <ShieldIcon width={20} height={20} />
            </span>
            <div className="min-w-0">
              <h2 id="dossier-ledger-heading" className="text-h2">
                2. Tổng hợp thu – chi tài khoản nhận (VND)
              </h2>
              <p className="mt-2 max-w-[68ch] text-sm text-muted">
                Số liệu tính bằng Đồng Việt Nam (VND) từ sổ cái sao kê công khai của tài khoản nhận chiến dịch.
              </p>
            </div>
          </div>

          {/* 4 headline VND figures */}
          <dl className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Tổng tiền vào tài khoản</dt>
              <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVnd(ledger.paidVnd)}</dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {dossier.type === "back"
                  ? `${COUNT.format(ledger.backersCount)} người đồng hành`
                  : `${COUNT.format(ledger.supportersCount)} lượt ủng hộ`}
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Đã giải ngân</dt>
              <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVnd(ledger.disbursedVnd)}</dd>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {ledger.disbursedSharePercent !== null
                  ? `${ledger.disbursedSharePercent}% tổng tiền vào`
                  : "Chưa phát sinh"}
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Đã hoàn trả</dt>
              <dd className="mt-1 text-h3 text-fg tabular-nums">{formatVnd(ledger.refundedVnd)}</dd>
              <p className="mt-1 text-sm text-muted">
                {dossier.type === "back" ? "Hoàn lại người đồng hành" : "Hoàn lại người ủng hộ"}
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4 [print-color-adjust:exact]">
              <dt className="text-sm font-medium text-muted">Số dư còn lại</dt>
              <dd className="mt-1 text-h3 text-primary tabular-nums">{formatVnd(ledger.remainingVnd)}</dd>
              <p className="mt-1 text-sm text-muted">Tổng vào trừ đã chi và hoàn</p>
            </div>
          </dl>

          {/* Detailed VND accounting table */}
          <div className="mt-6 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Khoản mục (VND)
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Ghi chú đối chiếu
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    Số tiền
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                <tr>
                  <th scope="row" className="py-3 pr-4 font-medium text-fg">
                    Tiền ủng hộ / đóng góp thực nhận
                  </th>
                  <td className="py-3 pr-4 text-muted">
                    {dossier.type === "back"
                      ? `Tổng cam kết: ${formatVnd(ledger.pledgedVnd)} (${COUNT.format(ledger.backersCount)} người đồng hành)`
                      : `${COUNT.format(ledger.supportersCount)} lượt ủng hộ đã ghi nhận`}
                  </td>
                  <td className="py-3 text-right font-semibold text-fg">{formatVnd(ledger.donationsInVnd)}</td>
                </tr>

                {ledger.matchedIncomingVnd !== null && ledger.unmatchedIncomingVnd !== null && (
                  <>
                    <tr>
                      <th scope="row" className="py-2 pr-4 pl-4 font-normal text-muted">
                        • Đã khớp mã ủng hộ / cam kết
                      </th>
                      <td className="py-2 pr-4 text-muted">Khớp tự động hoặc đối soát mã tham chiếu</td>
                      <td className="py-2 text-right text-fg">{formatVnd(ledger.matchedIncomingVnd)}</td>
                    </tr>
                    <tr>
                      <th scope="row" className="py-2 pr-4 pl-4 font-normal text-muted">
                        • Tiền vào chưa khớp mã
                      </th>
                      <td className="py-2 pr-4 text-muted">
                        Chuyển khoản trực tiếp không kèm mã hoặc chờ đối soát
                        {ledger.unexplainedInboundCount !== null && ledger.unexplainedInboundCount > 0
                          ? ` (${COUNT.format(ledger.unexplainedInboundCount)} khoản chưa giải trình)`
                          : ""}
                      </td>
                      <td className="py-2 text-right text-fg">{formatVnd(ledger.unmatchedIncomingVnd)}</td>
                    </tr>
                  </>
                )}

                <tr>
                  <th scope="row" className="py-3 pr-4 font-medium text-fg">
                    Khoản tiền vào không phải ủng hộ
                  </th>
                  <td className="py-3 pr-4 text-muted">
                    Tiền nạp bù, lãi ngân hàng hoặc hoàn phí (không tính vào tiến độ mục tiêu)
                  </td>
                  <td className="py-3 text-right text-fg">{formatVnd(ledger.otherInVnd)}</td>
                </tr>

                <tr className="bg-surface/60 [print-color-adjust:exact]">
                  <th scope="row" className="py-3 pr-4 font-semibold text-fg">
                    Tổng tiền vào tài khoản nhận
                  </th>
                  <td className="py-3 pr-4 text-muted">Bằng tiền ủng hộ thực nhận + khoản vào không phải ủng hộ</td>
                  <td className="py-3 text-right font-bold text-fg">{formatVnd(ledger.paidVnd)}</td>
                </tr>

                <tr>
                  <th scope="row" className="py-3 pr-4 font-medium text-fg">
                    Chi đã giải trình
                  </th>
                  <td className="py-3 pr-4 text-muted">
                    {ledger.evidenceCount !== null
                      ? `${COUNT.format(ledger.evidenceCount)} ảnh hóa đơn / biên nhận công khai`
                      : "Có nội dung giải trình trên sao kê công khai"}
                  </td>
                  <td className="py-3 text-right text-fg">{formatVnd(ledger.explainedOutVnd)}</td>
                </tr>

                <tr>
                  <th
                    scope="row"
                    className={clsx("py-3 pr-4 font-medium", caveats.hasUnexplainedOut ? "text-warning" : "text-fg")}
                  >
                    Chi chưa giải trình
                  </th>
                  <td className="py-3 pr-4 text-muted">
                    {ledger.unexplainedOutCount > 0
                      ? `${COUNT.format(ledger.unexplainedOutCount)} khoản tiền ra chưa có giải trình`
                      : "0 khoản chưa giải trình"}
                  </td>
                  <td
                    className={clsx(
                      "py-3 text-right font-semibold",
                      caveats.hasUnexplainedOut ? "text-warning" : "text-fg"
                    )}
                  >
                    {formatVnd(ledger.unexplainedOutVnd)}
                  </td>
                </tr>

                <tr className="bg-surface/60 [print-color-adjust:exact]">
                  <th scope="row" className="py-3 pr-4 font-semibold text-fg">
                    Tổng đã giải ngân (ròng sau hoàn chuyển)
                  </th>
                  <td className="py-3 pr-4 text-muted">Gồm chi đã giải trình và chi chưa giải trình</td>
                  <td className="py-3 text-right font-bold text-fg">{formatVnd(ledger.disbursedVnd)}</td>
                </tr>

                <tr>
                  <th scope="row" className="py-3 pr-4 font-medium text-fg">
                    Đã hoàn trả
                  </th>
                  <td className="py-3 pr-4 text-muted">Các khoản hoàn lại cho người ủng hộ / đồng hành</td>
                  <td className="py-3 text-right text-fg">{formatVnd(ledger.refundedVnd)}</td>
                </tr>

                <tr className="bg-primary-soft/60 [print-color-adjust:exact]">
                  <th scope="row" className="py-3 pr-4 font-semibold text-fg">
                    Số dư còn lại trên sổ cái sao kê
                  </th>
                  <td className="py-3 pr-4 text-muted">max(0, Tổng tiền vào − Tổng đã giải ngân − Đã hoàn trả)</td>
                  <td className="py-3 text-right font-bold text-primary">{formatVnd(ledger.remainingVnd)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 2.1. Corporate Sponsor Matching Disclosure (DOS/Give#490) */}
          {dossier.sponsorMatches.length > 0 && (
            <div data-dossier-sponsor-matches className="mt-6 space-y-5 border-t border-border pt-6">
              <div>
                <h3 className="text-h3">2.1. Công bố tài trợ đối ứng doanh nghiệp (1:1)</h3>
                <p className="mt-1 max-w-[68ch] text-sm text-muted">
                  Tách bạch giữa các khoản tài trợ đối ứng đã chuyển khoản thực tế qua sao kê ngân hàng và các khoản cam
                  kết đang mở hoặc chờ doanh nghiệp chuyển khoản.
                </p>
              </div>

              {fulfilledSponsorMatches.length > 0 && (
                <div data-dossier-sponsor-fulfilled className="space-y-3">
                  <h4 className="text-sm font-semibold text-fg">Đã đối soát sao kê ngân hàng</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-border text-muted">
                          <th scope="col" className="py-2 pr-4 font-semibold">
                            Doanh nghiệp tài trợ
                          </th>
                          <th scope="col" className="py-2 pr-4 text-right font-semibold">
                            Hạn mức cam kết
                          </th>
                          <th scope="col" className="py-2 pr-4 text-right font-semibold">
                            Thực chuyển qua sao kê
                          </th>
                          <th scope="col" className="py-2 text-right font-semibold">
                            Ngày ghi sổ
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border tabular-nums">
                        {fulfilledSponsorMatches.map((match) => (
                          <tr key={match.id}>
                            <td className="py-3 pr-4 font-medium text-fg">{match.sponsorName}</td>
                            <td className="py-3 pr-4 text-right text-muted">{formatVnd(match.matchCapVnd)}</td>
                            <td className="py-3 pr-4 text-right font-semibold text-primary">
                              {formatVnd(match.verifiedAmountVnd ?? 0)}
                            </td>
                            <td className="py-3 text-right text-muted">{match.transferDateText ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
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
                  <h4 className="text-sm font-semibold text-fg">Đang mở / chờ chuyển khoản</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-border text-muted">
                          <th scope="col" className="py-2 pr-4 font-semibold">
                            Doanh nghiệp tài trợ
                          </th>
                          <th scope="col" className="py-2 pr-4 font-semibold">
                            Trạng thái
                          </th>
                          <th scope="col" className="py-2 pr-4 text-right font-semibold">
                            Hạn mức cam kết
                          </th>
                          <th scope="col" className="py-2 text-right font-semibold">
                            Cam kết đối ứng 1:1 tạm tính
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border tabular-nums">
                        {openSponsorMatches.map((match) => (
                          <tr key={match.id}>
                            <td className="py-3 pr-4 font-medium text-fg">{match.sponsorName}</td>
                            <td className="py-3 pr-4 text-muted">{match.statusLabel}</td>
                            <td className="py-3 pr-4 text-right text-muted">{formatVnd(match.matchCapVnd)}</td>
                            <td className="py-3 text-right font-semibold text-fg">
                              {formatVnd(match.matchedCommitmentVnd)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p
                    role="note"
                    data-dossier-sponsor-open-note
                    className="rounded-md bg-surface p-3 text-sm text-muted [print-color-adjust:exact]"
                  >
                    Cam kết dự kiến, chưa về tài khoản nhận và chưa tính vào tổng thu chi thực nhận.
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
                {caveats.hasUnexplainedOut && (
                  <>
                    Còn{" "}
                    <span className="font-semibold">
                      {COUNT.format(ledger.unexplainedOutCount)} khoản tiền ra ({formatVnd(ledger.unexplainedOutVnd)})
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
        <section aria-labelledby="dossier-account-changes-heading" className="card p-4 sm:p-6">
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
                      "min-w-0 rounded-md bg-surface p-3 text-sm [print-color-adjust:exact]",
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
          className="card p-4 [contain-intrinsic-size:auto_320px] [content-visibility:auto] sm:p-6 print:[content-visibility:visible]"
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
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm" data-dossier-categories>
                  <thead>
                    <tr className="border-b border-border text-muted">
                      <th scope="col" className="py-2 pr-4 font-semibold">
                        Danh mục chi
                      </th>
                      <th scope="col" className="py-2 pr-4 text-right font-semibold">
                        Số khoản
                      </th>
                      <th scope="col" className="py-2 pr-4 text-right font-semibold">
                        Số tiền (VND)
                      </th>
                      <th scope="col" className="py-2 text-right font-semibold">
                        Tỷ trọng
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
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
                        <tr key={item.key}>
                          <td className="py-3 pr-4">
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
                          </td>
                          <td className="py-3 pr-4 text-right text-muted">{COUNT.format(item.transactionCount)}</td>
                          <td className="py-3 pr-4 text-right font-semibold text-fg">{formatVnd(item.amountVnd)}</td>
                          <td className="py-3 text-right text-muted">{pctText}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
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
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm" data-dossier-milestones>
                  <thead>
                    <tr className="border-b border-border text-muted">
                      <th scope="col" className="py-2 pr-4 font-semibold">
                        Mốc mục tiêu
                      </th>
                      <th scope="col" className="py-2 pr-4 text-right font-semibold">
                        Mục tiêu
                      </th>
                      <th scope="col" className="py-2 pr-4 text-right font-semibold">
                        Đã giải ngân
                      </th>
                      <th scope="col" className="py-2 pr-4 text-right font-semibold">
                        Số khoản
                      </th>
                      <th scope="col" className="py-2 pr-4 text-right font-semibold">
                        Chứng từ
                      </th>
                      <th scope="col" className="py-2 text-right font-semibold">
                        Tỷ trọng
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {dossier.milestones.map((row) => (
                      <tr key={row.milestoneId}>
                        <td className="py-3 pr-4 font-medium text-fg">
                          <Link
                            href={statementHref(dossier.slug, "out", 1, { milestone: row.milestoneId })}
                            className="underline-offset-4 hover:underline print:no-underline"
                          >
                            {row.title}
                          </Link>
                        </td>
                        <td className="py-3 pr-4 text-right text-muted">
                          {row.targetAmountVnd > 0 ? formatVnd(row.targetAmountVnd) : "—"}
                        </td>
                        <td className="py-3 pr-4 text-right font-semibold text-fg">
                          {row.disbursedVnd !== null ? formatVnd(row.disbursedVnd) : "—"}
                        </td>
                        <td className="py-3 pr-4 text-right text-muted">
                          {row.disbursementCount !== null ? COUNT.format(row.disbursementCount) : "—"}
                        </td>
                        <td className="py-3 pr-4 text-right text-muted">
                          {row.evidenceCount !== null ? `${COUNT.format(row.evidenceCount)} ảnh` : "—"}
                        </td>
                        <td className="py-3 text-right text-muted">
                          {row.disbursedVnd !== null && row.sharePercent !== null
                            ? formatShare(row.disbursedVnd, row.sharePercent)
                            : "—"}
                        </td>
                      </tr>
                    ))}

                    {dossier.unassignedMilestoneVnd !== null && dossier.unassignedMilestoneVnd > 0 && (
                      <tr data-dossier-milestone-unassigned>
                        <td className="py-3 pr-4 font-medium text-muted">Chưa gắn mốc mục tiêu</td>
                        <td className="py-3 pr-4 text-right text-muted">—</td>
                        <td className="py-3 pr-4 text-right font-semibold text-fg">
                          {formatVnd(dossier.unassignedMilestoneVnd)}
                        </td>
                        <td className="py-3 pr-4 text-right text-muted">
                          {dossier.unassignedMilestoneCount !== null
                            ? COUNT.format(dossier.unassignedMilestoneCount)
                            : "—"}
                        </td>
                        <td className="py-3 pr-4 text-right text-muted">—</td>
                        <td className="py-3 text-right text-muted">
                          {formatShare(dossier.unassignedMilestoneVnd, dossier.unassignedMilestoneSharePercent ?? 0)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted">Chiến dịch này không chia các mốc mục tiêu riêng biệt.</p>
            )}
          </div>
        </section>

        {/* Section 5: Published Closing Impact Report (strictly published_at !== null) */}
        <section
          aria-labelledby="dossier-impact-heading"
          data-dossier-impact-section
          className="rounded-md border border-border bg-raised p-4 [contain-intrinsic-size:auto_320px] [content-visibility:auto] sm:p-6 print:[content-visibility:visible]"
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
                        "min-w-0 rounded-md bg-surface p-3 [print-color-adjust:exact]",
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

        {/* Section 6: Decree 93/2021 Disclaimer & Independent Verification */}
        <section
          aria-labelledby="dossier-disclaimer-heading"
          data-dossier-disclaimer
          className="rounded-md bg-surface p-4 [print-color-adjust:exact] sm:p-6"
        >
          <h2 id="dossier-disclaimer-heading" className="text-h3">
            6. Lưu ý pháp lý &amp; đối chiếu độc lập ({DOSSIER_DECREE_REFERENCE})
          </h2>
          <p className="mt-3 max-w-[68ch] text-sm text-fg">{dossier.disclaimer}</p>
          <p className="mt-3 max-w-[68ch] text-sm text-muted">{dossier.footerNote}</p>
          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm print:hidden">
            <Link href={links.statementPath} className="link">
              Đối chiếu sao kê giao dịch gốc →
            </Link>
            <a href={links.csvExportPath} download={`sao-ke-${safeCsvSlug}.csv`} className="link">
              Tải tệp CSV sao kê →
            </a>
          </div>
        </section>
      </div>
    </div>
  )
}
