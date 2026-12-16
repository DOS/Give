import { QrCodeIcon, ShieldIcon } from "@/components/ui/icons"
import type { VerificationQrSvgData } from "@/lib/decree-93-report"
import { cn } from "@/lib/utils"

export interface VerificationQrItemMeta {
  title?: string
  subtitle?: string
  ariaLabel?: string
}

export interface VerificationQrCardProps {
  /** Public campaign or tool context title used in default accessible SVG labels. */
  campaignTitle: string
  /** Vector SVG QR descriptor for the primary/statement URL. */
  statementQr: VerificationQrSvgData
  /**
   * Optional vector SVG QR descriptor for the canonical `/chien-dich/[slug]/bao-cao` URL.
   * Omit (or pass `null`) to render a single-QR card (e.g. `/kiem-tra-sao-ke` independent local checker).
   */
  reportQr?: VerificationQrSvgData | null
  /** Formatted Vietnam time (`Asia/Ho_Chi_Minh`, `+07:00`) snapshot/print timestamp. */
  generatedAtText: string
  /** Optional ISO timestamp for semantic `<time dateTime>`. */
  generatedAtIso?: string
  /** Optional card heading override (defaults to `"Mã QR đối chiếu trực tiếp"`). */
  heading?: string
  /** Optional card intro description override. */
  description?: string
  /** Optional timestamp label prefix override (defaults to `"Mốc chụp dữ liệu"`). */
  timestampLabel?: string
  /** Optional custom title/subtitle/aria-label for the primary (`statement`) QR figure. */
  statementQrMeta?: VerificationQrItemMeta
  /** Optional custom title/subtitle/aria-label for the secondary (`report`) QR figure. */
  reportQrMeta?: VerificationQrItemMeta
  /** Optional custom verification/non-payment footer note override. */
  noteText?: string
  className?: string
}

/**
 * SSR-safe, zero-JavaScript vector verification QR card for the Decree 93/2021
 * public transparency report (`/chien-dich/[slug]/bao-cao`, DOS/Give#648) and
 * independent local statement reconciliation printouts (`/kiem-tra-sao-ke`, DOS/Give#807).
 *
 * Security & print-scan invariants:
 * - Zero `"use client"` directive — renders complete SVG vectors on the server
 *   so visitors with JavaScript disabled and PDF/A4 printouts always get crisp
 *   scannable verification QRs.
 * - Hardcoded high-contrast `#ffffff` quiet zone + `#111318` module path inside
 *   each `<svg shapeRendering="crispEdges">` (never `currentColor` or theme CSS
 *   variables inside the QR) so dark-mode screens and grayscale office printers
 *   scan reliably.
 * - Explicitly labeled as non-payment public URL verification (never a VietQR
 *   bank transfer code).
 * - Wrapped in `.decree93-keep-together` so it never splits across A4 pages.
 */
export function VerificationQrCard({
  campaignTitle,
  reportQr,
  statementQr,
  generatedAtText,
  generatedAtIso,
  heading = "Mã QR đối chiếu trực tiếp",
  description = "Quét bằng camera điện thoại để đối chiếu bản in này với dữ liệu công khai trực tuyến trên Give.vn.",
  timestampLabel = "Mốc chụp dữ liệu",
  statementQrMeta,
  reportQrMeta,
  noteText = "Chỉ dùng để xác thực đường dẫn công khai trên Give.vn — không phải mã QR chuyển tiền.",
  className,
}: VerificationQrCardProps) {
  const hasSecondaryReportQr = Boolean(reportQr)
  const showTimezoneOffset = Boolean(generatedAtIso) || /\d/.test(generatedAtText)
  const formattedTimestamp = showTimezoneOffset ? `${generatedAtText} (+07:00)` : generatedAtText

  return (
    <section
      aria-labelledby="verification-qr-heading"
      data-verification-qr-card
      className={cn(
        "decree93-keep-together rounded-md border border-border bg-raised p-4 [print-color-adjust:exact] sm:p-6",
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary [print-color-adjust:exact]">
            <QrCodeIcon width={20} height={20} />
          </span>
          <div className="min-w-0">
            <h2 id="verification-qr-heading" className="text-h2">
              {heading}
            </h2>
            <p className="mt-1 max-w-[68ch] text-sm text-muted">{description}</p>
          </div>
        </div>
        <p className="text-sm text-muted tabular-nums" data-verification-qr-timestamp>
          {timestampLabel}:{" "}
          {generatedAtIso ? (
            <time dateTime={generatedAtIso} className="font-semibold text-fg">
              {formattedTimestamp}
            </time>
          ) : (
            <span className="font-semibold text-fg">{formattedTimestamp}</span>
          )}
        </p>
      </div>

      <div className={cn("mt-6 grid gap-4", hasSecondaryReportQr && "sm:grid-cols-2 print:grid-cols-2")}>
        <VerificationQrFigure
          kind="statement"
          title={statementQrMeta?.title ?? "Sao kê gốc trực tiếp"}
          subtitle={statementQrMeta?.subtitle ?? "Quét để xem sao kê gốc trực tiếp"}
          ariaLabel={
            statementQrMeta?.ariaLabel ??
            `Mã QR đối chiếu sao kê gốc trực tiếp trên Give.vn cho chiến dịch ${campaignTitle}`
          }
          qr={statementQr}
        />
        {reportQr && (
          <VerificationQrFigure
            kind="report"
            title={reportQrMeta?.title ?? "Báo cáo Nghị định 93"}
            subtitle={reportQrMeta?.subtitle ?? "Quét để mở báo cáo chuẩn trên Give.vn"}
            ariaLabel={
              reportQrMeta?.ariaLabel ?? `Mã QR mở báo cáo Nghị định 93 trên Give.vn cho chiến dịch ${campaignTitle}`
            }
            qr={reportQr}
          />
        )}
      </div>

      <div
        role="note"
        data-verification-qr-non-payment
        className="mt-4 flex items-start gap-2 rounded-md bg-surface p-3 text-sm text-fg [print-color-adjust:exact]"
      >
        <ShieldIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
        <p className="min-w-0">{noteText}</p>
      </div>
    </section>
  )
}

function VerificationQrFigure({
  kind,
  title,
  subtitle,
  ariaLabel,
  qr,
}: {
  kind: "statement" | "report"
  title: string
  subtitle: string
  ariaLabel: string
  qr: VerificationQrSvgData
}) {
  return (
    <figure
      data-verification-qr={kind}
      className="flex min-w-0 flex-col items-start gap-4 rounded-md bg-surface p-4 [print-color-adjust:exact] sm:flex-row sm:items-center print:flex-row print:items-center"
    >
      <svg
        viewBox={`0 0 ${qr.size} ${qr.size}`}
        width={128}
        height={128}
        shapeRendering="crispEdges"
        role="img"
        aria-label={ariaLabel}
        className="size-32 shrink-0 rounded border border-border print:size-28"
      >
        <rect width={qr.size} height={qr.size} fill="#ffffff" />
        <path d={qr.path} fill="#111318" />
      </svg>
      <figcaption className="min-w-0 flex-1 space-y-1">
        <p className="text-base font-semibold text-fg">{title}</p>
        <p className="text-sm text-muted">{subtitle}</p>
        <p className="text-sm font-medium break-all text-fg" data-verification-qr-url={kind}>
          {qr.url}
        </p>
      </figcaption>
    </figure>
  )
}
