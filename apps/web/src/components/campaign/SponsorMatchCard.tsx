"use client"

import clsx from "clsx"
import Link from "next/link"
import { useState, useSyncExternalStore, type MouseEvent } from "react"

import { ProgressBar } from "@/components/ProgressBar"
import { dispatchOpenDonateSheet } from "@/components/campaign/DonateSheet"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { CheckBadgeIcon, LedgerIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { PREFILL_DONATE_AMOUNT_EVENT } from "@/components/VndAmountField"
import { formatDate, formatVnd, progressPercent } from "@/lib/format"
import {
  computeSponsorMatchPreview,
  formatSponsorMatchRatio,
  getSponsorMatchWindowState,
  isSponsorMatchOpen,
  partitionSponsorMatches,
  sanitizeSponsorExternalUrl,
  sanitizeSponsorLogoUrl,
  sponsorMatchStatusMeta,
  sponsorMonogram,
  type PublicCampaignSponsorMatch,
} from "@/lib/sponsor-matching"
import { statementHref } from "@/lib/statement"
import { MAX_VND_AMOUNT, MAX_VND_DIGITS } from "@/lib/vnd-amount"

export const SPONSOR_MATCH_CALCULATOR_PRESETS = [100_000, 200_000, 500_000, 1_000_000] as const

export const SPONSOR_ZERO_CUSTODY_DISCLOSURE =
  "Khoản cam kết đối ứng chưa cộng vào tổng tiền thực nhận trên sổ cái. Tiền đối ứng chỉ được xác nhận khi doanh nghiệp chuyển khoản trực tiếp vào tài khoản nhận của chiến dịch và được đối soát công khai trên sao kê."

export const SPONSOR_VERIFIED_NON_DOUBLE_COUNT_NOTE =
  "Khoản này đã được hạch toán trong sao kê công khai của tài khoản nhận — không cộng trùng vào tổng ủng hộ cộng đồng."

const AMBASSADOR_REF_PATTERN = /^[a-z0-9]{8,12}$/
const noSubscribe = () => () => {}
const getBrowserSearch = () => window.location.search
const getServerSearch = () => ""

function sanitizeSponsorMatchRef(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const normalized = raw.trim().toLowerCase()
  return AMBASSADOR_REF_PATTERN.test(normalized) ? normalized : null
}

function resolveActiveRef(explicitRef: string | null | undefined, browserSearch: string): string | null {
  if (explicitRef !== undefined) return sanitizeSponsorMatchRef(explicitRef)
  if (!browserSearch) return null
  return sanitizeSponsorMatchRef(new URLSearchParams(browserSearch).get("ref"))
}

/**
 * Builds the `DonateForm` anchor href for `SponsorMatchCard`'s calculator CTA,
 * embedding a sanitized positive integer `?amount=<vnd>` query parameter and
 * preserving any active `?ref=<ambassador_code>` attribution when present,
 * falling back to `#ung-ho` when both are absent (DOS/Give#796, DOS/Give#810).
 */
export function buildSponsorMatchDonateHref(donationVnd: number, refCode?: string | null): string {
  const params = new URLSearchParams()
  if (Number.isSafeInteger(donationVnd) && donationVnd >= 1 && donationVnd <= MAX_VND_AMOUNT) {
    params.set("amount", String(donationVnd))
  }
  const safeRef = sanitizeSponsorMatchRef(refCode)
  if (safeRef) {
    params.set("ref", safeRef)
  }
  const query = params.toString()
  return query ? `?${query}#ung-ho` : "#ung-ho"
}

const MAX_CALCULATOR_DIGITS = MAX_VND_DIGITS

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

function parseCalculatorInput(raw: string): number {
  const digitsOnly = raw.replace(/\D/g, "").slice(0, MAX_CALCULATOR_DIGITS)
  if (!digitsOnly) return 0
  const parsed = Number(digitsOnly)
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= MAX_VND_AMOUNT ? parsed : 0
}

function formatInputDigits(amount: number): string {
  if (!(amount > 0)) return ""
  return new Intl.NumberFormat("vi-VN").format(Math.trunc(amount))
}

function SponsorAvatar({ name, logoUrl, size = "md" }: { name: string; logoUrl: string | null; size?: "sm" | "md" }) {
  const safeLogo = sanitizeSponsorLogoUrl(logoUrl)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const showImage = Boolean(safeLogo && failedUrl !== safeLogo)
  const dimensionClass = size === "sm" ? "size-9 text-sm" : "size-12 text-base"
  const px = size === "sm" ? 36 : 48

  if (showImage && safeLogo) {
    return (
      <span
        className={clsx(
          "inline-flex shrink-0 items-center justify-center overflow-hidden rounded border border-border bg-bg p-1",
          dimensionClass
        )}
      >
        {/* Intentional raw <img> instead of next/image to avoid /_next/image SSRF and remotePatterns errors on arbitrary sponsor logo URLs. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={safeLogo}
          alt={`Logo ${name}`}
          width={px}
          height={px}
          referrerPolicy="no-referrer"
          loading="lazy"
          className="h-full w-full object-contain"
          onError={() => setFailedUrl(safeLogo)}
        />
      </span>
    )
  }

  return (
    <span
      data-sponsor-monogram
      aria-hidden="true"
      className={clsx(
        "inline-flex shrink-0 items-center justify-center rounded bg-primary-soft font-bold text-primary",
        dimensionClass
      )}
    >
      {sponsorMonogram(name)}
    </span>
  )
}

function SponsorMatchCalculator({
  match,
  canDonate,
  ambassadorRef,
}: {
  match: PublicCampaignSponsorMatch
  canDonate: boolean
  ambassadorRef?: string | null
}) {
  const browserSearch = useSyncExternalStore(noSubscribe, getBrowserSearch, getServerSearch)
  const activeRef = resolveActiveRef(ambassadorRef, browserSearch)
  const defaultPreset = SPONSOR_MATCH_CALCULATOR_PRESETS[1]
  const [inputText, setInputText] = useState<string>(() => formatInputDigits(defaultPreset))
  const donationVnd = parseCalculatorInput(inputText)
  const ratioLabel = formatSponsorMatchRatio(match.ratio_num, match.ratio_den)
  const preview = computeSponsorMatchPreview(donationVnd, match.remaining_cap_vnd, match.ratio_num, match.ratio_den)

  return (
    <div data-sponsor-match-calculator className="mt-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-fg">Tính nhanh tác động đối ứng {ratioLabel}</p>
        <p id="sponsor-match-calc-cap" className="text-sm text-muted tabular-nums">
          Hạn mức còn lại: <span className="font-semibold text-fg">{formatVnd(match.remaining_cap_vnd)}</span>
        </p>
      </div>

      <div role="group" aria-label="Chọn nhanh mức quyên góp ước tính" className="mt-3 flex flex-wrap gap-2">
        {SPONSOR_MATCH_CALCULATOR_PRESETS.map((preset) => {
          const active = donationVnd === preset
          return (
            <button
              key={preset}
              type="button"
              aria-pressed={active}
              onClick={() => setInputText(formatInputDigits(preset))}
              className={clsx(
                "min-h-11 cursor-pointer rounded border px-3 py-2 text-sm font-medium tabular-nums transition-colors duration-150",
                active
                  ? "border-primary bg-primary-soft text-primary"
                  : "border-border bg-surface text-fg hover:border-muted"
              )}
            >
              {formatVnd(preset)}
            </button>
          )
        })}
      </div>

      <div className="mt-3">
        <label htmlFor="sponsor-match-calc-input" className="label">
          Hoặc nhập số tiền dự kiến quyên góp (VND)
        </label>
        <div className="relative max-w-xs">
          <input
            id="sponsor-match-calc-input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-describedby="sponsor-match-calc-cap"
            value={inputText}
            onChange={(event) => {
              const raw = event.target.value
              if (raw.trim() === "") {
                setInputText("")
                return
              }
              const parsed = parseCalculatorInput(raw)
              setInputText(parsed > 0 ? formatInputDigits(parsed) : "")
            }}
            placeholder="Ví dụ: 200.000"
            className="field pr-10 tabular-nums"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted"
          >
            ₫
          </span>
        </div>
      </div>

      <dl aria-live="polite" className="mt-4 grid gap-3 rounded-md bg-surface p-4 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Bạn quyên góp</dt>
          <dd data-calc-donation className="mt-1 text-base font-bold text-fg tabular-nums">
            {formatVnd(preview.donationVnd)}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Doanh nghiệp cam kết đối ứng {ratioLabel}</dt>
          <dd data-calc-sponsor className="mt-1 text-base font-bold text-primary tabular-nums">
            +{formatVnd(preview.sponsorMatchVnd)}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-sm font-medium text-muted">Tổng tác động dự kiến</dt>
          <dd data-calc-total className="mt-1 text-base font-bold text-fg tabular-nums">
            {formatVnd(preview.totalImpactVnd)}
          </dd>
        </div>
      </dl>

      {preview.cappedByRemaining && (
        <p data-calc-cap-note className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-fg">
          <span className="font-semibold text-warning">Chạm hạn mức còn lại:</span> Doanh nghiệp còn{" "}
          <span className="font-semibold tabular-nums">{formatVnd(match.remaining_cap_vnd)}</span> hạn mức đối ứng, nên
          khoản đối ứng dự kiến được giới hạn ở mức{" "}
          <span className="font-semibold tabular-nums">{formatVnd(preview.sponsorMatchVnd)}</span>.
        </p>
      )}

      {canDonate && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <ButtonLink
            href={buildSponsorMatchDonateHref(donationVnd, activeRef)}
            variant="secondary"
            size="md"
            onClick={(event: MouseEvent<HTMLAnchorElement>) => {
              if (
                event.defaultPrevented ||
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              ) {
                return
              }
              if (donationVnd >= 1 && donationVnd <= MAX_VND_AMOUNT) {
                window.dispatchEvent(new CustomEvent(PREFILL_DONATE_AMOUNT_EVENT, { detail: { amount: donationVnd } }))
              }
              if (document.querySelector("[data-donate-sheet-trigger]")) {
                event.preventDefault()
                dispatchOpenDonateSheet("once")
                return
              }
              const donateSection = document.getElementById("ung-ho")
              if (!donateSection) return
              event.preventDefault()
              const enclosingDetails = donateSection.querySelector<HTMLDetailsElement>("details")
              if (enclosingDetails) {
                enclosingDetails.open = true
              }
              donateSection.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" })
              const amountInput = document.getElementById("donate-amount")
              if (amountInput instanceof HTMLElement) {
                amountInput.focus({ preventScroll: true })
              }
            }}
          >
            Ủng hộ ngay để kích hoạt đối ứng →
          </ButtonLink>
        </div>
      )}
    </div>
  )
}

function safeFormatDate(iso: string | null | undefined): string | null {
  if (typeof iso !== "string" || !Number.isFinite(Date.parse(iso))) return null
  return formatDate(iso)
}

function isReconciledFulfilledMatch(match: PublicCampaignSponsorMatch): boolean {
  return (
    match.status === "fulfilled" &&
    typeof match.verified_amount_vnd === "number" &&
    Number.isFinite(match.verified_amount_vnd)
  )
}

function isOpenActiveMatch(match: PublicCampaignSponsorMatch, clockMs: number): boolean {
  return match.remaining_cap_known !== false && isSponsorMatchOpen(match, clockMs)
}

function isExhaustedActiveMatch(match: PublicCampaignSponsorMatch): boolean {
  return match.status === "active" && match.remaining_cap_known !== false && match.remaining_cap_vnd <= 0
}

function isEndedActiveMatch(match: PublicCampaignSponsorMatch, clockMs: number): boolean {
  if (match.status !== "active" || isExhaustedActiveMatch(match)) return false
  const windowState = getSponsorMatchWindowState(match, clockMs)
  return windowState === "ended" || windowState === "invalid"
}

function isNotStartedActiveMatch(match: PublicCampaignSponsorMatch, clockMs: number): boolean {
  if (match.status !== "active" || isExhaustedActiveMatch(match)) return false
  return getSponsorMatchWindowState(match, clockMs) === "not_started"
}

function PrimarySponsorMatchBody({
  match,
  campaignSlug,
  canDonate,
  ambassadorRef,
  clockMs,
}: {
  match: PublicCampaignSponsorMatch
  campaignSlug: string
  canDonate: boolean
  ambassadorRef?: string | null
  clockMs: number
}) {
  const statusMeta = sponsorMatchStatusMeta(match.status)
  const ratioLabel = formatSponsorMatchRatio(match.ratio_num, match.ratio_den)
  const safeWebsite = sanitizeSponsorExternalUrl(match.sponsor_website_url)
  const statementUrl = statementHref(campaignSlug, "all")
  const isReconciledFulfilled = isReconciledFulfilledMatch(match)
  const isUnreconciledFulfilled = match.status === "fulfilled" && !isReconciledFulfilled
  const isOpenActive = isOpenActiveMatch(match, clockMs)
  const isExhaustedActive = isExhaustedActiveMatch(match)
  const isEndedActive = isEndedActiveMatch(match, clockMs)
  const isNotStartedActive = isNotStartedActiveMatch(match, clockMs)
  const hasKnownRemainingCap = match.remaining_cap_known !== false
  const showsThirdSummaryCell = isUnreconciledFulfilled || isEndedActive || isNotStartedActive || hasKnownRemainingCap
  const capPercent = progressPercent(match.matched_commitment_vnd, match.match_cap_vnd)
  const safeRemainingCapVnd = match.remaining_cap_vnd > 0 ? match.remaining_cap_vnd : 0
  const transferDateIso = match.settlement_booked_at ?? match.fulfilled_at
  const verifiedAmount = isReconciledFulfilled ? (match.verified_amount_vnd as number) : 0
  const verifiedDiffersFromCap = isReconciledFulfilled && verifiedAmount !== match.match_cap_vnd
  const primaryBadgeTone =
    isExhaustedActive || isEndedActive
      ? "neutral"
      : isNotStartedActive
        ? "info"
        : isUnreconciledFulfilled
          ? "warning"
          : statusMeta.tone
  const primaryBadgeLabel = isExhaustedActive
    ? "Đã chạm trần đối ứng"
    : isEndedActive
      ? "Đã hết thời gian đối ứng"
      : isNotStartedActive
        ? "Sắp mở đối ứng"
        : isUnreconciledFulfilled
          ? "Chờ đối soát"
          : statusMeta.label

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <SponsorAvatar name={match.sponsor_name} logoUrl={match.sponsor_logo_url} size="md" />
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {isReconciledFulfilled ? (
                <span data-sponsor-verified-badge className="max-w-full min-w-0">
                  <Badge tone="brand" wrap icon={<CheckBadgeIcon width={14} height={14} />}>
                    Đã đối soát sao kê ngân hàng
                  </Badge>
                </span>
              ) : (
                <Badge
                  data-sponsor-status-badge
                  tone={primaryBadgeTone}
                  wrap
                  icon={isOpenActive ? <SparkIcon width={14} height={14} /> : undefined}
                >
                  {primaryBadgeLabel}
                </Badge>
              )}
            </div>

            <h2 id="sponsor-match-heading" className="mt-2 text-h3 break-words text-fg">
              {match.sponsor_name}
            </h2>
            {match.sponsor_tagline && (
              <p className="mt-1 max-w-[62ch] text-sm break-words text-muted">{match.sponsor_tagline}</p>
            )}
            <p className="mt-1 text-sm text-muted tabular-nums">
              Tỷ lệ đối ứng {ratioLabel}
              {safeFormatDate(match.starts_at)
                ? ` · ${isNotStartedActive ? `Mở từ ${safeFormatDate(match.starts_at)}` : `Bắt đầu ${safeFormatDate(match.starts_at)}`}`
                : ""}
              {safeFormatDate(match.ends_at)
                ? isEndedActive
                  ? ` · Kết thúc ${safeFormatDate(match.ends_at)}`
                  : ` · Dự kiến đến ${safeFormatDate(match.ends_at)}`
                : ""}
            </p>
          </div>
        </div>

        {safeWebsite && (
          <a
            href={safeWebsite}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex min-h-11 shrink-0 items-center text-sm link"
          >
            Trang web doanh nghiệp ↗
          </a>
        )}
      </div>

      {isReconciledFulfilled ? (
        <div data-sponsor-match-fulfilled className="mt-4 space-y-4 border-t border-border pt-4">
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="min-w-0 rounded-md bg-surface p-3">
              <dt className="text-sm font-medium text-muted">Số tiền thực chuyển qua sao kê</dt>
              <dd data-sponsor-verified-amount className="mt-1 text-lg font-bold text-primary tabular-nums">
                {formatVnd(verifiedAmount)}
              </dd>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-3">
              <dt className="text-sm font-medium text-muted">Hạn mức cam kết</dt>
              <dd data-sponsor-cap-amount className="mt-1 text-lg font-bold text-fg tabular-nums">
                {formatVnd(match.match_cap_vnd)}
              </dd>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-3">
              <dt className="text-sm font-medium text-muted">Ngày ghi sổ sao kê</dt>
              <dd data-sponsor-transfer-date className="mt-1 text-base font-semibold text-fg tabular-nums">
                {safeFormatDate(transferDateIso) ?? "—"}
              </dd>
            </div>
          </dl>

          {verifiedDiffersFromCap && (
            <p className="text-sm text-muted tabular-nums">
              Doanh nghiệp cam kết hạn mức tối đa{" "}
              <span className="font-semibold text-fg">{formatVnd(match.match_cap_vnd)}</span> và đã chuyển khoản thực tế{" "}
              <span className="font-semibold text-fg">{formatVnd(verifiedAmount)}</span> được đối soát trực tiếp trên
              sao kê ngân hàng của chiến dịch.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-primary-soft p-3 text-sm text-fg">
            <p data-sponsor-non-double-count className="max-w-[62ch]">
              {SPONSOR_VERIFIED_NON_DOUBLE_COUNT_NOTE}
            </p>
            <Link href={statementUrl} className="inline-flex min-h-11 shrink-0 items-center gap-2 link">
              <LedgerIcon width={16} height={16} />
              <span>Đối chiếu trên sao kê →</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-4 border-t border-border pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-medium text-fg tabular-nums">
              {isExhaustedActive
                ? "Đã chạm trần cam kết đối ứng:"
                : isEndedActive
                  ? "Cam kết đối ứng khi hết hạn:"
                  : isNotStartedActive
                    ? "Cam kết đối ứng tạm tính:"
                    : isUnreconciledFulfilled
                      ? "Cam kết đối ứng chờ đối soát:"
                      : "Cam kết đối ứng tạm tính:"}{" "}
              <span
                className={clsx(
                  "font-bold",
                  isExhaustedActive || isEndedActive || isNotStartedActive
                    ? "text-fg"
                    : isUnreconciledFulfilled
                      ? "text-warning"
                      : "text-primary"
                )}
              >
                {formatVnd(match.matched_commitment_vnd)}
              </span>
            </span>
            <span className="text-muted tabular-nums">
              Hạn mức tối đa <span className="font-semibold text-fg">{formatVnd(match.match_cap_vnd)}</span> (
              {capPercent}%)
            </span>
          </div>

          <ProgressBar percent={capPercent} label="Tiến độ hạn mức tài trợ đối ứng" className="mt-2" />

          <dl className={clsx("mt-4 grid gap-3", showsThirdSummaryCell ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Hạn mức cam kết</dt>
              <dd className="mt-1 text-base font-bold text-fg tabular-nums">{formatVnd(match.match_cap_vnd)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-sm font-medium text-muted">Cộng đồng đủ điều kiện</dt>
              <dd className="mt-1 text-base font-bold text-fg tabular-nums">
                {formatVnd(match.eligible_community_vnd)}
              </dd>
            </div>
            {isUnreconciledFulfilled ? (
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Trạng thái đối soát</dt>
                <dd className="mt-1 text-base font-bold text-warning">Chờ khớp sao kê</dd>
              </div>
            ) : isEndedActive ? (
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Trạng thái đợt đối ứng</dt>
                <dd className="mt-1 text-base font-bold text-muted">Đã hết thời gian</dd>
              </div>
            ) : isNotStartedActive ? (
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Thời điểm mở đối ứng</dt>
                <dd className="mt-1 text-base font-bold text-fg tabular-nums">
                  {safeFormatDate(match.starts_at) ?? "—"}
                </dd>
              </div>
            ) : hasKnownRemainingCap ? (
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Hạn mức đối ứng còn lại</dt>
                <dd
                  className={clsx(
                    "mt-1 text-base font-bold tabular-nums",
                    isExhaustedActive ? "text-muted" : "text-primary"
                  )}
                >
                  {formatVnd(safeRemainingCapVnd)}
                </dd>
              </div>
            ) : null}
          </dl>

          {isOpenActive && <SponsorMatchCalculator match={match} canDonate={canDonate} ambassadorRef={ambassadorRef} />}

          {isExhaustedActive && (
            <p data-sponsor-cap-exhausted-note className="mt-4 rounded-md bg-surface px-3 py-3 text-sm text-muted">
              Đợt tài trợ đối ứng này đã chạm trần hạn mức (còn lại {formatVnd(0)}), nên các đóng góp mới sẽ không phát
              sinh thêm đối ứng {ratioLabel} cho đợt này. Doanh nghiệp sẽ chuyển khoản trực tiếp vào tài khoản nhận của
              chiến dịch để đối soát sao kê công khai.
            </p>
          )}

          {isEndedActive && (
            <p data-sponsor-window-ended-note className="mt-4 rounded-md bg-surface px-3 py-3 text-sm text-muted">
              Đợt tài trợ đối ứng này đã hết thời gian áp dụng
              {safeFormatDate(match.ends_at) ? ` (kết thúc ngày ${safeFormatDate(match.ends_at)})` : ""}, nên các đóng
              góp mới sẽ không phát sinh thêm đối ứng {ratioLabel}. Doanh nghiệp sẽ chốt và chuyển khoản phần cam kết đã
              phát sinh trong thời gian hợp lệ để đối soát sao kê công khai.
            </p>
          )}

          {isNotStartedActive && (
            <p data-sponsor-window-not-started-note className="mt-4 rounded-md bg-surface px-3 py-3 text-sm text-muted">
              Đợt tài trợ đối ứng này sẽ bắt đầu từ ngày{" "}
              <span className="font-semibold text-fg tabular-nums">{safeFormatDate(match.starts_at) ?? "—"}</span>. Các
              đóng góp ghi sổ trước thời điểm mở đợt chưa thuộc phạm vi đối ứng {ratioLabel}.
            </p>
          )}

          {isUnreconciledFulfilled && (
            <p
              data-sponsor-awaiting-reconciliation-note
              className="mt-4 rounded-md bg-warning-soft px-3 py-3 text-sm text-fg"
            >
              <span className="font-semibold text-warning">Chờ đối soát sao kê ngân hàng:</span> Đợt tài trợ đối ứng đã
              hoàn tất ghi nhận cam kết{" "}
              <span className="font-semibold tabular-nums">{formatVnd(match.matched_commitment_vnd)}</span> và đang chờ
              khớp bút toán thực chuyển trên sao kê công khai.
            </p>
          )}

          <div
            role="note"
            data-sponsor-zero-custody-disclosure
            className="mt-4 flex items-start gap-3 rounded-md bg-surface p-3 text-sm text-muted"
          >
            <ShieldIcon width={16} height={16} className="mt-1 shrink-0 text-primary" />
            <p>{SPONSOR_ZERO_CUSTODY_DISCLOSURE}</p>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Public Corporate Sponsor Matching card for `/chien-dich/[slug]` (DOS/Give#490).
 *
 * Shows the active/primary corporate matching round (with interactive 1:1 impact
 * calculator when `active` and `remaining_cap_vnd > 0`, neutral cap-exhausted
 * status when `active` with `remaining_cap_vnd <= 0`, strict zero-custody
 * disclosure for non-reconciled rounds including unreconciled `fulfilled` rows
 * with `verified_amount_vnd === null`, and bank-verified reconciliation details
 * only for reconciled `fulfilled` rounds) plus a compact history list when
 * multiple rounds exist.
 */
export function SponsorMatchCard({
  matches,
  campaignSlug,
  canDonate = true,
  ambassadorRef,
  refCode,
  nowMs,
}: {
  matches: readonly PublicCampaignSponsorMatch[]
  campaignSlug: string
  canDonate?: boolean
  ambassadorRef?: string | null
  refCode?: string | null
  nowMs?: number
}) {
  const [fallbackNowMs] = useState<number>(() => Date.now())
  const clockMs = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : fallbackNowMs
  const { primary, others } = partitionSponsorMatches(matches, clockMs)
  if (!primary) return null

  const statementUrl = statementHref(campaignSlug, "all")
  const effectiveRef = ambassadorRef !== undefined ? ambassadorRef : refCode
  const primaryIsReconciled = isReconciledFulfilledMatch(primary)

  return (
    <section
      id="tai-tro-doi-ung"
      aria-labelledby="sponsor-match-heading"
      data-sponsor-match-card
      className="scroll-mt-24 card p-4 sm:p-6"
    >
      <PrimarySponsorMatchBody
        match={primary}
        campaignSlug={campaignSlug}
        canDonate={canDonate}
        ambassadorRef={effectiveRef}
        clockMs={clockMs}
      />

      {others.length > 0 && (
        <div data-sponsor-match-others className="mt-4 border-t border-border pt-4">
          <h3 className="text-sm font-semibold text-fg">Các đợt tài trợ đối ứng khác ({others.length})</h3>
          <ul className="mt-3 space-y-3">
            {others.map((round) => {
              const meta = sponsorMatchStatusMeta(round.status)
              const safeWebsite = sanitizeSponsorExternalUrl(round.sponsor_website_url)
              const isRoundReconciled = isReconciledFulfilledMatch(round)
              const isRoundUnreconciledFulfilled = round.status === "fulfilled" && !isRoundReconciled
              const isRoundExhaustedActive = isExhaustedActiveMatch(round)
              const isRoundEndedActive = isEndedActiveMatch(round, clockMs)
              const isRoundNotStartedActive = isNotStartedActiveMatch(round, clockMs)
              const roundBadgeTone =
                isRoundExhaustedActive || isRoundEndedActive
                  ? "neutral"
                  : isRoundNotStartedActive
                    ? "info"
                    : isRoundUnreconciledFulfilled
                      ? "warning"
                      : meta.tone
              const roundBadgeLabel = isRoundExhaustedActive
                ? "Đã chạm trần đối ứng"
                : isRoundEndedActive
                  ? "Đã hết thời gian đối ứng"
                  : isRoundNotStartedActive
                    ? "Sắp mở đối ứng"
                    : isRoundUnreconciledFulfilled
                      ? "Chờ đối soát"
                      : meta.shortLabel
              const transferIso = round.settlement_booked_at ?? round.fulfilled_at
              const verified = isRoundReconciled ? (round.verified_amount_vnd as number) : 0
              return (
                <li
                  key={round.id}
                  data-sponsor-other-round={round.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-surface p-3 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <SponsorAvatar name={round.sponsor_name} logoUrl={round.sponsor_logo_url} size="sm" />
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        {safeWebsite ? (
                          <a
                            href={safeWebsite}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="font-semibold text-fg transition-colors duration-150 hover:text-primary hover:underline"
                          >
                            {round.sponsor_name}
                          </a>
                        ) : (
                          <span className="font-semibold text-fg">{round.sponsor_name}</span>
                        )}
                        <Badge
                          data-sponsor-other-badge
                          tone={roundBadgeTone}
                          wrap
                          className={isRoundExhaustedActive || isRoundEndedActive ? "border border-border" : undefined}
                        >
                          {roundBadgeLabel}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm text-muted tabular-nums">
                        {isRoundReconciled ? (
                          <>
                            Thực chuyển sao kê: <span className="font-semibold text-fg">{formatVnd(verified)}</span>
                            {verified !== round.match_cap_vnd && ` (hạn mức ${formatVnd(round.match_cap_vnd)})`}
                            {safeFormatDate(transferIso) && ` · Ngày ${safeFormatDate(transferIso)}`}
                          </>
                        ) : isRoundUnreconciledFulfilled ? (
                          <>
                            Cam kết chờ đối soát:{" "}
                            <span className="font-semibold text-fg">{formatVnd(round.matched_commitment_vnd)}</span> /{" "}
                            {formatVnd(round.match_cap_vnd)} (chờ khớp sao kê, chưa cộng vào sổ cái)
                          </>
                        ) : isRoundExhaustedActive ? (
                          <>
                            Đã chạm trần cam kết:{" "}
                            <span className="font-semibold text-fg">{formatVnd(round.matched_commitment_vnd)}</span> /{" "}
                            {formatVnd(round.match_cap_vnd)} (còn lại {formatVnd(0)}, chưa cộng vào sổ cái)
                          </>
                        ) : isRoundEndedActive ? (
                          <>
                            Đã hết thời gian đối ứng:{" "}
                            <span className="font-semibold text-fg">{formatVnd(round.matched_commitment_vnd)}</span> /{" "}
                            {formatVnd(round.match_cap_vnd)} (chưa cộng vào sổ cái)
                          </>
                        ) : isRoundNotStartedActive ? (
                          <>
                            Mở từ{" "}
                            <span className="font-semibold text-fg">{safeFormatDate(round.starts_at) ?? "—"}</span> ·
                            Hạn mức {formatVnd(round.match_cap_vnd)} (chưa bắt đầu đối ứng)
                          </>
                        ) : (
                          <>
                            Cam kết tạm tính:{" "}
                            <span className="font-semibold text-fg">{formatVnd(round.matched_commitment_vnd)}</span> /{" "}
                            {formatVnd(round.match_cap_vnd)} (chưa cộng vào sổ cái)
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {isRoundReconciled && (
                    <Link href={statementUrl} className="inline-flex min-h-11 shrink-0 items-center text-sm link">
                      Xem sao kê →
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>
          {others.some(isReconciledFulfilledMatch) && !primaryIsReconciled && (
            <p className="mt-3 text-sm text-muted">{SPONSOR_VERIFIED_NON_DOUBLE_COUNT_NOTE}</p>
          )}
          {others.some((round) => !isReconciledFulfilledMatch(round)) && primaryIsReconciled && (
            <p className="mt-3 text-sm text-muted">{SPONSOR_ZERO_CUSTODY_DISCLOSURE}</p>
          )}
        </div>
      )}
    </section>
  )
}
