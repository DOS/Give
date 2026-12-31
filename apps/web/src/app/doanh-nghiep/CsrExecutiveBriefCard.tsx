"use client"

import { useId, useMemo, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ChevronDownIcon, MessageIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildCsrExecutiveBrief,
  CSR_EXECUTIVE_BRIEF_COPY_LABEL,
  CSR_EXECUTIVE_BRIEF_TOAST_LABEL,
  sanitizeCsrExecutiveBriefOrigin,
  type CsrExecutiveBriefStats,
} from "@/lib/csr-executive-brief"
import { cn } from "@/lib/utils"

import { CsrExecutiveCardExportButton } from "./CsrExecutiveCardExportButton"

const noSubscribe = () => () => {}

export interface CsrExecutiveBriefCardProps {
  readonly origin?: string | null
  readonly stats?: CsrExecutiveBriefStats | null
  /** Collapsed by default for progressive disclosure (DESIGN.md Rule 4). */
  readonly defaultOpen?: boolean
  readonly className?: string
}

/**
 * Compact 1-click Corporate CSR Executive Brief strip mounted in the
 * `/doanh-nghiep` Hero (Give v112C, DOS/Give#1515).
 *
 * Design, accessibility, legal neutrality & privacy invariants:
 * - Zero extra DB queries, zero network calls, 0 VND Vercel AI Gateway spend.
 * - Semantic design tokens only (zero raw Tailwind palette classes).
 * - Borderless `bg-surface` panel (`rounded-md`, zero nested `.card .card`),
 *   secondary `CopyButton` and lazy 1080x1080 PNG export button (`min-h-11`,
 *   preserving single `.btn-primary` in Hero), and `print:hidden` so A4 print
 *   output stays clean.
 * - Collapsed-by-default native `<details>` preview with zero headings and zero
 *   interactive controls inside `<summary>` (Modern Web Guidance), keyboard
 *   `focus-visible:outline-primary`, and an explicit rotating `ChevronDownIcon`.
 */
export function CsrExecutiveBriefCard({
  origin,
  stats = null,
  defaultOpen = false,
  className,
}: CsrExecutiveBriefCardProps) {
  const baseId = useId()
  const safeBaseId = baseId.replace(/[^a-zA-Z0-9_-]/g, "")

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )

  const resolvedOrigin = useMemo(
    () => sanitizeCsrExecutiveBriefOrigin(resolveDisplayOrigin(origin, browserOrigin)),
    [origin, browserOrigin]
  )

  const brief = useMemo(() => buildCsrExecutiveBrief({ origin: resolvedOrigin, stats }), [resolvedOrigin, stats])

  return (
    <div
      data-csr-executive-brief=""
      className={cn("mt-6 max-w-3xl min-w-0 rounded-md bg-surface p-4 sm:p-6 print:hidden", className)}
    >
      <div className="flex flex-col gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <MessageIcon width={20} height={20} className="mt-0.5 shrink-0 text-primary" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-fg">Cần trình CEO / CFO / Ban CSR duyệt nhanh?</p>
              <InfoTip
                id={`csr-executive-brief-tip-${safeBaseId}`}
                variant="help"
                label="Giải thích nội dung bản tóm tắt 6 dòng gửi Ban Lãnh đạo và Ban CSR"
              >
                Bản tóm tắt 6 dòng ngắn gọn để dán thẳng vào Zalo, Teams hoặc Email: nêu rõ 0% phí nền tảng, không giữ
                tiền trung gian, đối soát sao kê ngân hàng công khai, Hồ sơ minh bạch theo Nghị định 93/2021, không kèm
                dữ liệu cá nhân và giữ trung lập về thuế để doanh nghiệp tự tham vấn kế toán.
              </InfoTip>
            </div>
            <p className="mt-1 max-w-[60ch] text-sm text-muted">
              Sao chép sẵn tóm tắt 6 dòng hoặc tải thẻ ảnh PNG 1080×1080 để gửi nhanh qua Zalo, Teams hoặc Email trong 5
              giây.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <span data-csr-executive-brief-copy-wrap="" className="inline-flex shrink-0 max-sm:w-full">
            <CopyButton
              value={brief}
              label={CSR_EXECUTIVE_BRIEF_COPY_LABEL}
              toastLabel={CSR_EXECUTIVE_BRIEF_TOAST_LABEL}
              data-share-action="csr-executive-brief"
              onCopy={() => recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })}
              className="min-h-11 py-2 text-center max-sm:w-full [&_svg]:shrink-0"
            />
          </span>
          <span data-csr-executive-card-export-wrap="" className="inline-flex shrink-0 max-sm:w-full">
            <CsrExecutiveCardExportButton origin={resolvedOrigin} stats={stats} />
          </span>
        </div>
      </div>

      <details
        open={defaultOpen || undefined}
        data-csr-executive-brief-details=""
        className="group/csr-brief mt-3 border-t border-border pt-2"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span>Xem trước tóm tắt 6 dòng</span>
          <ChevronDownIcon
            width={16}
            height={16}
            className="shrink-0 text-muted transition-transform duration-150 group-open/csr-brief:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <pre
          data-csr-executive-brief-preview=""
          className="mt-3 rounded-md bg-raised p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg"
        >
          {brief}
        </pre>
      </details>
    </div>
  )
}
