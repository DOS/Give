"use client"

import { useId, useMemo, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ChevronDownIcon, MessageIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildCsrCertificateCaption,
  CSR_CERTIFICATE_LINKEDIN_COPY_LABEL,
  CSR_CERTIFICATE_LINKEDIN_TOAST_LABEL,
  CSR_CERTIFICATE_SOCIAL_COPY_LABEL,
  CSR_CERTIFICATE_SOCIAL_TOAST_LABEL,
  type CsrCertificateAmountLike,
} from "@/lib/csr-certificate-caption"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { cn } from "@/lib/utils"

import { CsrCertificateCardExportButton } from "./CsrCertificateCardExportButton"

const noSubscribe = () => () => {}

export interface CsrCertificateShareKitProps {
  readonly campaignTitle: string
  readonly slug: string
  readonly sponsorNames?: readonly string[] | null
  readonly organizerName?: string | null
  readonly organizerVerified?: boolean
  readonly sharedRatioLabel?: string | null
  readonly roundCount: number
  readonly settledCount: number
  readonly openAccruingCount?: number | null
  readonly scheduledCount?: number | null
  readonly awaitingTransferCount?: number | null
  readonly verifiedSettledVnd: CsrCertificateAmountLike
  readonly pendingCommitmentVnd: CsrCertificateAmountLike
  readonly totalCapVnd: CsrCertificateAmountLike
  /** Raw configured server `siteOrigin()` so preview custom hosts can upgrade cleanly. */
  readonly serverOrigin?: string
  /** Guaranteed canonical fallback origin (e.g. `https://give.vn`). */
  readonly fallbackOrigin: string
  /** Collapsed by default for progressive disclosure (DESIGN.md Rule 4). */
  readonly defaultOpen?: boolean
  readonly className?: string
}

/**
 * Screen-only (`print:hidden`) 1-click CSR Impact Certificate announcement kit
 * mounted on `/chien-dich/[slug]/doi-ung` (Give v112B, DOS/Give#1514).
 *
 * Design, accessibility, privacy & legal invariants:
 * - Client-safe imports only (zero `@/server/*`, `@/lib/supabase`, or network
 *   calls; 0 VND Vercel AI Gateway spend).
 * - Borderless `bg-surface` panel (`rounded-md`, zero nested `.card .card`),
 *   semantic design tokens only (zero raw Tailwind palette classes), secondary
 *   `min-h-11` `CopyButton` controls (preserving single `.btn-primary` in top
 *   toolbar), and `print:hidden` so A4 PDF certificate layout stays clean.
 * - Strictly separates bank-reconciled settled inflows from pending
 *   commitments, enforces Decree 13 zero-PII and `#1208` legal/tax neutrality.
 * - Optional collapsed-by-default native `<details>` preview with zero headings
 *   and zero interactive controls inside `<summary>` (Modern Web Guidance),
 *   plus an explicit rotating `ChevronDownIcon` cue.
 */
export function CsrCertificateShareKit({
  campaignTitle,
  slug,
  sponsorNames,
  organizerName,
  organizerVerified = false,
  sharedRatioLabel,
  roundCount,
  settledCount,
  openAccruingCount,
  scheduledCount,
  awaitingTransferCount,
  verifiedSettledVnd,
  pendingCommitmentVnd,
  totalCapVnd,
  serverOrigin,
  fallbackOrigin,
  defaultOpen = false,
  className,
}: CsrCertificateShareKitProps) {
  const baseId = useId()
  const safeBaseId = baseId.replace(/[^a-zA-Z0-9_-]/g, "")
  const headingId = `csr-share-kit-heading-${safeBaseId}`

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )

  const resolvedOrigin = useMemo(
    () => sanitizeGiveShareOrigin(resolveDisplayOrigin(serverOrigin, browserOrigin) ?? fallbackOrigin),
    [serverOrigin, browserOrigin, fallbackOrigin]
  )

  const cardInput = useMemo(
    () => ({
      campaignTitle,
      slug,
      sponsorNames,
      organizerName,
      organizerVerified,
      sharedRatioLabel,
      roundCount,
      settledCount,
      openAccruingCount,
      scheduledCount,
      awaitingTransferCount,
      verifiedSettledVnd,
      pendingCommitmentVnd,
      totalCapVnd,
      origin: resolvedOrigin,
    }),
    [
      campaignTitle,
      slug,
      sponsorNames,
      organizerName,
      organizerVerified,
      sharedRatioLabel,
      roundCount,
      settledCount,
      openAccruingCount,
      scheduledCount,
      awaitingTransferCount,
      verifiedSettledVnd,
      pendingCommitmentVnd,
      totalCapVnd,
      resolvedOrigin,
    ]
  )

  const { socialCaption, linkedinCaption } = useMemo(
    () => ({
      socialCaption: buildCsrCertificateCaption({ ...cardInput, variant: "social" }),
      linkedinCaption: buildCsrCertificateCaption({ ...cardInput, variant: "linkedin" }),
    }),
    [cardInput]
  )

  if (!socialCaption && !linkedinCaption) {
    return null
  }

  const trackCopy = () => {
    recordGaPublicEvent("share_click", { channel: "copy", surface: "report" })
  }

  return (
    <section
      aria-labelledby={headingId}
      data-csr-certificate-share-kit=""
      className={cn("min-w-0 rounded-md bg-surface p-4 sm:p-6 print:hidden", className)}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <MessageIcon width={20} height={20} className="mt-0.5 shrink-0 text-primary" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={headingId} className="text-h3 text-fg">
                Bộ mẫu công bố chứng nhận CSR
              </h2>
              <InfoTip
                id={`csr-share-kit-tip-${safeBaseId}`}
                variant="info"
                label="Giải thích bộ mẫu công bố Chứng nhận Tác động Tài trợ Đối ứng cho Facebook, Zalo và LinkedIn"
              >
                Hai mẫu công bố và thẻ ảnh PNG 1080×1080 được tạo sẵn ngay trên trình duyệt từ số liệu thực của chứng
                nhận này: tách bạch rõ tiền thực chuyển đã đối soát sao kê với cam kết tạm tính, đính kèm liên kết chứng
                nhận và sao kê công khai, ẩn hoàn toàn dữ liệu cá nhân (Nghị định 13) và không thay thế hóa đơn tài
                chính hay chứng từ thuế.
              </InfoTip>
            </div>
            <p className="mt-1 max-w-[68ch] text-sm text-muted">
              Tải thẻ chứng nhận PNG 1080×1080 hoặc sao chép sẵn nội dung để đăng Facebook, gửi Zalo, LinkedIn / bản tin
              ESG nội bộ.
            </p>
          </div>
        </div>

        <div
          data-csr-share-kit-actions=""
          className="flex shrink-0 flex-col gap-2 sm:flex-row sm:flex-wrap lg:justify-end"
        >
          <CsrCertificateCardExportButton input={cardInput} className="sm:w-auto" />
          {socialCaption && (
            <CopyButton
              value={socialCaption}
              label={CSR_CERTIFICATE_SOCIAL_COPY_LABEL}
              toastLabel={CSR_CERTIFICATE_SOCIAL_TOAST_LABEL}
              data-share-action="csr-certificate-social"
              onCopy={trackCopy}
              className="min-h-11 py-2 text-center max-sm:w-full [&_svg]:shrink-0"
            />
          )}
          {linkedinCaption && (
            <CopyButton
              value={linkedinCaption}
              label={CSR_CERTIFICATE_LINKEDIN_COPY_LABEL}
              toastLabel={CSR_CERTIFICATE_LINKEDIN_TOAST_LABEL}
              data-share-action="csr-certificate-linkedin"
              onCopy={trackCopy}
              className="min-h-11 py-2 text-center max-sm:w-full [&_svg]:shrink-0"
            />
          )}
        </div>
      </div>

      <details
        open={defaultOpen || undefined}
        data-csr-share-kit-details=""
        className="group/csr-share-kit mt-4 border-t border-border pt-2"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span>Xem trước 2 mẫu công bố (Facebook / Zalo &amp; LinkedIn / ESG)</span>
          <ChevronDownIcon
            width={16}
            height={16}
            className="shrink-0 text-muted transition-transform duration-150 group-open/csr-share-kit:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          {socialCaption && (
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-semibold text-fg">Mẫu Facebook / Zalo</p>
              <pre
                data-csr-share-preview="social"
                className="rounded-md bg-raised p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg"
              >
                {socialCaption}
              </pre>
            </div>
          )}

          {linkedinCaption && (
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-semibold text-fg">Mẫu LinkedIn / Bản tin ESG nội bộ</p>
              <pre
                data-csr-share-preview="linkedin"
                className="rounded-md bg-raised p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg"
              >
                {linkedinCaption}
              </pre>
            </div>
          )}
        </div>
      </details>
    </section>
  )
}
