"use client"

import Link from "next/link"
import { useMemo, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ShareButtons } from "@/components/ShareButtons"
import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { CheckBadgeIcon, PrinterIcon, ShieldIcon } from "@/components/ui/icons"
import { RefCode } from "@/components/ui/RefCode"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { buildVerificationQrSvgData } from "@/lib/decree-93-report"
import {
  buildPublicCampaignShareTarget,
  RECEIPT_SHARE_DESCRIPTION,
  RECEIPT_SHARE_HEADING,
} from "@/lib/donation-receipt"
import { buildDonorShareCaption, DONOR_CAPTION_COPY_LABEL, DONOR_CAPTION_TOAST_LABEL } from "@/lib/donor-share-caption"
import { isPledgeReceiptEligible, NON_PUBLIC_STATEMENT_NOTE, type PledgeReceiptModel } from "@/lib/pledge-receipt"
import { SLUG_PATTERN } from "@/lib/slug"

import { PledgeReceiptCardExportButton } from "./PledgeReceiptCardExportButton"

const noSubscribe = () => () => {}

/** Validates a statement path strictly against `/chien-dich/<valid-slug>/sao-ke` (max 80-char slug). */
function isSafeStatementPath(path: string): boolean {
  const prefix = "/chien-dich/"
  const suffix = "/sao-ke"
  if (!path.startsWith(prefix) || !path.endsWith(suffix)) return false
  const slug = path.slice(prefix.length, -suffix.length)
  return slug.length > 0 && slug.length <= 80 && SLUG_PATTERN.test(slug)
}

/**
 * Validates an absolute statement URL matches a safe http(s) origin + exact
 * statement path, preferring an active non-`*.vercel.app` custom host when the
 * server URL is relative or points at a `*.vercel.app` preview alias (DOS/Give#785).
 */
function resolveSafeStatementUrl(
  link: PledgeReceiptModel["statementLink"],
  browserOrigin: string,
  referenceCode: string
): { publicPath: string; ownerPath: string; displayUrl: string; qrUrl: string | null } | null {
  if (!link || !isSafeStatementPath(link.path)) return null
  let serverOrigin: string | undefined
  if (link.url !== link.path) {
    const parsedOrigin = siteOrigin(link.url)
    if (parsedOrigin && link.url === `${parsedOrigin}${link.path}`) {
      serverOrigin = parsedOrigin
    }
  }
  const displayOrigin = resolveDisplayOrigin(serverOrigin, browserOrigin)
  const trimmedCode = referenceCode.trim()
  const publicPath = link.path
  const ownerPath = trimmedCode ? `${link.path}?q=${encodeURIComponent(trimmedCode)}` : link.path
  const publicFullUrl = displayOrigin ? `${displayOrigin}${publicPath}` : null
  return {
    publicPath,
    ownerPath,
    displayUrl: publicFullUrl ?? publicPath,
    qrUrl: publicFullUrl,
  }
}

/**
 * A4-ready printable verified pledge reconciliation receipt card on
 * `/quan-ly/ung-ho/[code]` (DOS/Give#406).
 *
 * Renders ONLY for paid pledges (`status === "paid"` and positive whole-VND
 * `receivedAmount`), uses semantic DESIGN.md tokens with monochrome-friendly
 * print contrast, hides interactive chrome under `@media print`, honestly
 * discloses overpayment/refund figures, and never accepts or renders shipping
 * address PII or raw bank account / transfer narrative fields.
 */
export function VerifiedPledgeReceiptCard({ receipt }: { receipt: PledgeReceiptModel }) {
  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )

  const isEligible =
    isPledgeReceiptEligible({ status: "paid", receivedAmount: receipt.receivedAmount }) &&
    receipt.referenceCode.trim().length > 0 &&
    receipt.campaignTitle.trim().length > 0
  const safeStatement = isEligible
    ? resolveSafeStatementUrl(receipt.statementLink, browserOrigin, receipt.referenceCode)
    : null
  const qrUrl = safeStatement?.qrUrl ?? null
  const verificationQr = useMemo(() => (qrUrl ? buildVerificationQrSvgData(qrUrl) : null), [qrUrl])

  if (!isEligible) {
    return null
  }

  const shareTarget = buildPublicCampaignShareTarget(receipt)
  const donorInviteCaption = shareTarget
    ? buildDonorShareCaption({
        campaignTitle: shareTarget.title,
        campaignSlug: shareTarget.slug,
        campaignType: "back",
        origin: resolveDisplayOrigin(shareTarget.origin, browserOrigin),
      })
    : null
  const showDetailedMoneyBreakdown = receipt.hasRefundDisclosure || receipt.overpaymentBalanceUnavailable

  return (
    <article
      aria-labelledby="verified-pledge-receipt-heading"
      data-verified-receipt=""
      className="min-w-0 card bg-raised text-fg print:mx-auto print:max-w-[180mm] print:break-inside-avoid print:border print:border-border print:bg-bg print:shadow-none"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-dashed border-border p-4 sm:p-6 print:p-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-muted">Give · {receipt.subtitle}</p>
          <h2 id="verified-pledge-receipt-heading" className="mt-1 text-h3 text-fg">
            {receipt.title}
          </h2>
        </div>
        <Badge
          tone="brand"
          wrap
          icon={<ShieldIcon width={16} height={16} />}
          className="sm:shrink-0 print:border print:border-border print:bg-bg print:text-fg"
        >
          {receipt.statusLabel}
        </Badge>
      </div>

      <div className="border-b border-border bg-primary-soft px-4 py-4 sm:px-6 sm:py-6 print:bg-bg print:px-4 print:py-3">
        <p className="text-sm text-muted">Số tiền đã đối soát</p>
        <p className="mt-1 text-figure font-bold text-fg tabular-nums" data-figure="receipt-verified-amount">
          {receipt.receivedAmountText}
        </p>
        {receipt.hasRefundDisclosure ? (
          <p className="mt-1 max-w-[68ch] text-sm text-fg tabular-nums" data-refund-disclosure="">
            Khoản chuyển đã đối soát vượt mức cam kết hoặc có điều chỉnh hoàn tiền.
            {receipt.netContributionAmountText !== null && (
              <>
                {" "}
                Đóng góp ròng cho dự án:{" "}
                <strong className="font-semibold text-fg">{receipt.netContributionAmountText}</strong>.
              </>
            )}
          </p>
        ) : receipt.overpaymentBalanceUnavailable ? (
          <p className="mt-1 max-w-[68ch] text-sm text-fg" data-refund-disclosure="">
            {receipt.overpaymentBalanceUnavailableNote}
          </p>
        ) : (
          <p className="mt-1 text-sm text-fg">Khoản thanh toán cam kết đã vào tài khoản nhận của dự án.</p>
        )}
      </div>

      <div className="p-4 sm:p-6 print:p-4">
        <dl className="divide-y divide-border text-sm">
          <div className="flex flex-col gap-2 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
            <dt className="shrink-0 text-muted">Mã đối chiếu</dt>
            <dd className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end sm:text-right print:justify-end print:text-right">
              <RefCode>{receipt.referenceCode}</RefCode>
              <CopyButton value={receipt.referenceCode} name="mã đối chiếu" className="min-h-11 print:hidden" />
            </dd>
          </div>

          <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
            <dt className="shrink-0 text-muted">Dự án</dt>
            <dd className="min-w-0 font-medium break-words text-fg sm:text-right print:text-right">
              <span>{receipt.campaignTitle}</span>
              <span className="ml-2 text-muted">({receipt.campaignTypeLabel})</span>
            </dd>
          </div>

          {receipt.intendedAmountText && (
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
              <dt className="shrink-0 text-muted">Số tiền cam kết</dt>
              <dd className="min-w-0 font-medium text-fg tabular-nums sm:text-right print:text-right">
                {receipt.intendedAmountText}
              </dd>
            </div>
          )}

          {showDetailedMoneyBreakdown && (
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
              <dt className="shrink-0 text-muted">Số tiền đã đối soát</dt>
              <dd className="min-w-0 font-medium text-fg tabular-nums sm:text-right print:text-right">
                {receipt.receivedAmountText}
              </dd>
            </div>
          )}

          {receipt.refundedAmountText && (
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
              <dt className="shrink-0 text-muted">Đã hoàn lại</dt>
              <dd className="min-w-0 font-medium text-fg tabular-nums sm:text-right print:text-right">
                {receipt.refundedAmountText}
              </dd>
            </div>
          )}

          {receipt.refundOwedAmountText && (
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
              <dt className="shrink-0 text-muted">Còn phải hoàn lại</dt>
              <dd className="min-w-0 font-semibold text-warning tabular-nums sm:text-right print:text-right print:text-fg">
                {receipt.refundOwedAmountText}
              </dd>
            </div>
          )}

          {receipt.hasRefundDisclosure && receipt.netContributionAmountText && (
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
              <dt className="shrink-0 text-muted">Đóng góp ròng sau hoàn tiền</dt>
              <dd className="min-w-0 font-semibold text-fg tabular-nums sm:text-right print:text-right">
                {receipt.netContributionAmountText}
              </dd>
            </div>
          )}

          <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
            <dt className="shrink-0 text-muted">Phần quà</dt>
            <dd className="min-w-0 font-medium break-words text-fg sm:text-right print:text-right">
              <span>{receipt.rewardTierLabel}</span>
              {receipt.estimatedDeliveryLabel && (
                <span className="text-muted"> · dự kiến giao {receipt.estimatedDeliveryLabel}</span>
              )}
            </dd>
          </div>

          {receipt.organizerName && (
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
              <dt className="shrink-0 text-muted">Người tạo dự án</dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-2 font-medium break-words text-fg sm:justify-end sm:text-right print:justify-end print:text-right">
                <span>{receipt.organizerName}</span>
                {receipt.organizerVerified && (
                  <span className="inline-flex items-center gap-1 text-primary print:text-fg">
                    <CheckBadgeIcon width={16} height={16} />
                    <span>Đã xác minh</span>
                  </span>
                )}
              </dd>
            </div>
          )}

          {receipt.backerDisplayLabel && (
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
              <dt className="shrink-0 text-muted">Người đồng hành</dt>
              <dd className="min-w-0 font-medium break-words text-fg sm:text-right print:text-right">
                {receipt.backerDisplayLabel}
              </dd>
            </div>
          )}

          <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
            <dt className="shrink-0 text-muted">Thời gian cam kết (GMT+7)</dt>
            <dd className="min-w-0 font-medium text-fg tabular-nums sm:text-right print:text-right">
              {receipt.createdAtText}
            </dd>
          </div>

          {receipt.issuedAtText && (
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
              <dt className="shrink-0 text-muted">Xuất biên nhận lúc (GMT+7)</dt>
              <dd className="min-w-0 font-medium text-fg tabular-nums sm:text-right print:text-right">
                {receipt.issuedAtText}
              </dd>
            </div>
          )}

          <div className="flex flex-col gap-1 py-3 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4 print:flex-row print:items-baseline print:justify-between print:gap-x-4 print:py-2">
            <dt className="shrink-0 text-muted">Đối chiếu sao kê công khai</dt>
            <dd className="min-w-0 break-words sm:text-right print:text-right">
              {safeStatement ? (
                <Link
                  href={safeStatement.publicPath}
                  className="link break-all print:font-normal print:text-fg print:no-underline"
                >
                  {safeStatement.displayUrl}
                </Link>
              ) : (
                <span className="text-muted">{receipt.nonPublicStatementNote ?? NON_PUBLIC_STATEMENT_NOTE}</span>
              )}
            </dd>
          </div>
        </dl>

        {verificationQr && (
          <figure
            data-receipt-verification-qr=""
            className="mt-4 flex flex-col items-start gap-3 rounded-md border border-border bg-surface p-3 [print-color-adjust:exact] sm:flex-row sm:items-center print:mt-3 print:break-inside-avoid print:flex-row print:items-center print:bg-bg print:p-3"
          >
            <svg
              viewBox={`0 0 ${verificationQr.size} ${verificationQr.size}`}
              width={96}
              height={96}
              shapeRendering="crispEdges"
              role="img"
              aria-label={`Mã QR đối chiếu sao kê công khai cho mã ${receipt.referenceCode}`}
              className="size-24 shrink-0 rounded border border-border print:size-20"
            >
              <rect width={verificationQr.size} height={verificationQr.size} fill="#ffffff" />
              <path d={verificationQr.path} fill="#111318" />
            </svg>
            <figcaption className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-semibold text-fg">
                Quét để đối chiếu sao kê công khai · Không phải mã chuyển tiền
              </p>
              <p className="text-xs break-all text-muted" data-receipt-verification-qr-url="">
                {verificationQr.url}
              </p>
            </figcaption>
          </figure>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 print:hidden">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="md" onClick={() => window.print()}>
              <PrinterIcon aria-hidden />
              <span>In / Lưu biên nhận PDF</span>
            </Button>
            <PledgeReceiptCardExportButton receipt={receipt} qrUrl={safeStatement?.qrUrl ?? null} />
          </div>
          {safeStatement && (
            <Link href={safeStatement.ownerPath} className="inline-flex min-h-11 items-center text-sm link">
              Xem sao kê công khai
            </Link>
          )}
        </div>

        {shareTarget && (
          <div data-receipt-share="" className="mt-6 rounded-lg border border-border bg-surface p-4 print:hidden">
            <h3 className="text-sm font-semibold text-fg">{RECEIPT_SHARE_HEADING}</h3>
            <p className="mt-1 text-sm text-muted">{RECEIPT_SHARE_DESCRIPTION}</p>
            <ShareButtons
              path={shareTarget.path}
              title={shareTarget.title}
              origin={shareTarget.origin}
              shareText={shareTarget.shareText}
              className="mt-3"
            />
            {donorInviteCaption && (
              <div data-receipt-invite-caption="" className="mt-4 border-t border-border pt-4 print:hidden">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-muted">Lời mời bạn bè sẵn để dán Zalo / Facebook</p>
                    <p
                      data-receipt-invite-caption-text=""
                      className="mt-2 rounded-md bg-raised p-3 text-sm break-words whitespace-pre-line text-fg"
                    >
                      {donorInviteCaption}
                    </p>
                  </div>
                  <CopyButton
                    value={donorInviteCaption}
                    label={DONOR_CAPTION_COPY_LABEL}
                    toastLabel={DONOR_CAPTION_TOAST_LABEL}
                    className="min-h-11 w-full sm:w-auto print:hidden"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <footer className="mt-6 border-t border-dashed border-border pt-4 text-sm text-muted print:mt-4 print:pt-3">
          <p className="max-w-[68ch]">
            <strong className="font-semibold text-fg">Lưu ý minh bạch:</strong> {receipt.disclaimer}
          </p>
          <p className="mt-2">{receipt.footerNote}</p>
        </footer>
      </div>
    </article>
  )
}
