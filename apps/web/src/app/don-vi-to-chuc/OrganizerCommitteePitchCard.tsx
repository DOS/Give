"use client"

import { useId, useMemo, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ChevronDownIcon, MessageIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildOrganizerCommitteePitch,
  ORGANIZER_COMMITTEE_PITCH_COPY_LABEL,
  ORGANIZER_COMMITTEE_PITCH_TOAST_LABEL,
  sanitizeOrganizerCommitteeOrigin,
} from "@/lib/organizer-committee-pitch"
import { cn } from "@/lib/utils"

import { OrganizerPitchCardExportButton } from "./OrganizerPitchCardExportButton"

const noSubscribe = () => () => {}

export interface OrganizerCommitteePitchCardProps {
  readonly origin?: string | null
  readonly realtimeEnabled?: boolean
  /** Collapsed by default for progressive disclosure (DESIGN.md Rule 4). */
  readonly defaultOpen?: boolean
  readonly className?: string
}

/**
 * Compact 1-click Organizer Committee Pitch strip mounted on `/don-vi-to-chuc`
 * (Give v108D, DOS/Give#1471), with a 1080×1080 PNG card export (v115D, #1549).
 *
 * Design, accessibility & privacy invariants:
 * - Zero extra DB queries, zero network calls, $0 Vercel AI Gateway spend.
 * - Semantic design tokens only (zero raw Tailwind palette classes).
 * - Borderless `bg-surface` panel (`rounded-md`, zero nested `.card .card`),
 *   secondary export and copy buttons (`min-h-11`, preserving single `.btn-primary`
 *   in Hero), and `print:hidden` so A4 print output stays clean.
 * - Optional collapsed-by-default native `<details>` preview with zero headings
 *   and zero interactive controls inside `<summary>` (Modern Web Guidance),
 *   plus an explicit rotating `ChevronDownIcon` cue.
 */
export function OrganizerCommitteePitchCard({
  origin,
  realtimeEnabled = true,
  defaultOpen = false,
  className,
}: OrganizerCommitteePitchCardProps) {
  const baseId = useId()
  const safeBaseId = baseId.replace(/[^a-zA-Z0-9_-]/g, "")

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )

  const resolvedOrigin = useMemo(
    () => sanitizeOrganizerCommitteeOrigin(resolveDisplayOrigin(origin, browserOrigin)),
    [origin, browserOrigin]
  )

  const pitch = useMemo(
    () => buildOrganizerCommitteePitch({ origin: resolvedOrigin, realtimeEnabled }),
    [resolvedOrigin, realtimeEnabled]
  )

  return (
    <div
      data-organizer-committee-pitch=""
      className={cn("mt-6 max-w-3xl min-w-0 rounded-md bg-surface p-4 sm:p-6 print:hidden", className)}
    >
      <div className="flex flex-col gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <MessageIcon width={20} height={20} className="mt-0.5 shrink-0 text-primary" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-fg">Cần trình Ban điều hành / Ban chủ nhiệm CLB duyệt?</p>
              <InfoTip
                id={`organizer-committee-pitch-tip-${safeBaseId}`}
                variant="help"
                label="Giải thích nội dung bản tóm tắt 6 dòng gửi Ban điều hành và câu lạc bộ"
              >
                Bản tóm tắt 6 dòng ngắn gọn để dán thẳng vào Zalo hoặc Email: nêu rõ 0% phí nền tảng, tiền về thẳng tài
                khoản chiến dịch, sao kê công khai 47 ngân hàng, đường dẫn Nghị định 93/2021 và không kèm dữ liệu cá
                nhân.
              </InfoTip>
            </div>
            <p className="mt-1 max-w-[60ch] text-sm text-muted">
              Tải thẻ ảnh 1080×1080 hoặc chép tóm tắt 6 dòng để gửi nhanh qua Zalo hoặc Email.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <OrganizerPitchCardExportButton realtimeEnabled={realtimeEnabled} className="max-sm:w-full" />
          <span data-organizer-committee-pitch-copy-wrap="" className="inline-flex shrink-0 max-sm:w-full">
            <CopyButton
              value={pitch}
              label={ORGANIZER_COMMITTEE_PITCH_COPY_LABEL}
              toastLabel={ORGANIZER_COMMITTEE_PITCH_TOAST_LABEL}
              className="min-h-11 py-2 text-center max-sm:w-full [&_svg]:shrink-0"
            />
          </span>
        </div>
      </div>

      <details
        open={defaultOpen || undefined}
        data-organizer-committee-pitch-details=""
        className="group/committee-pitch mt-3 border-t border-border pt-2"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span>Xem trước tóm tắt 6 dòng</span>
          <ChevronDownIcon
            width={16}
            height={16}
            className="shrink-0 text-muted transition-transform duration-150 group-open/committee-pitch:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <pre
          data-organizer-committee-pitch-preview=""
          className="mt-3 rounded-md bg-raised p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg"
        >
          {pitch}
        </pre>
      </details>
    </div>
  )
}
