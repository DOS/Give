"use client"

import { useState } from "react"

import { Button } from "@/components/ui/Button"
import { ClockIcon } from "@/components/ui/icons"
import {
  downloadCampaignCalendarIcs,
  resolveCampaignCalendarEvent,
  type CampaignCalendarReminderKind,
} from "@/lib/campaign-calendar-ics"
import type { CampaignStatus, CampaignType } from "@/lib/campaigns"
import { cn } from "@/lib/utils"

export interface CampaignCalendarReminderButtonProps {
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  kind: CampaignCalendarReminderKind
  startsAt?: string | null
  endsAt?: string | null
  prelaunchPublic?: boolean
  paymentsStopped?: boolean
  className?: string
}

/**
 * Pure client-side 1-tap "Thêm lịch nhắc (.ics)" button mounted under
 * `CampaignMomentumStrip` on `/chien-dich/[slug]` (DOS/Give#1677, Give v127B).
 *
 * Keeps `CampaignMomentumStrip` pure/SSR-safe and reuses `ClockIcon` so
 * `icons.tsx` stays untouched. Zero network calls, zero AI spend, zero PII.
 */
export function CampaignCalendarReminderButton({
  slug,
  title,
  type,
  status,
  kind,
  startsAt,
  endsAt,
  prelaunchPublic = false,
  paymentsStopped = false,
  className,
}: CampaignCalendarReminderButtonProps) {
  const [statusMessage, setStatusMessage] = useState("")
  const [downloadCount, setDownloadCount] = useState(0)

  const subjectNoun = type === "give" ? "chiến dịch" : "dự án"
  const ariaLabel =
    kind === "launch"
      ? `Thêm lịch nhắc (.ics): ngày mở ${subjectNoun}`
      : `Thêm lịch nhắc (.ics): hạn chót ${subjectNoun}`

  function handleDownload() {
    const input = {
      slug,
      title,
      type,
      status,
      startsAt,
      endsAt,
      prelaunchPublic,
      paymentsStopped,
    }
    const now = new Date()
    const resolved = resolveCampaignCalendarEvent(input, now)
    if (!resolved || resolved.kind !== kind) {
      setStatusMessage("Thời điểm nhắc lịch đã qua hoặc không còn phù hợp.")
      return
    }
    const ok = downloadCampaignCalendarIcs(input, now)
    if (ok) {
      const next = downloadCount + 1
      setDownloadCount(next)
      setStatusMessage(
        next === 1
          ? "Đã tải tệp lịch nhắc (.ics). Mở tệp để thêm lời nhắc cá nhân vào ứng dụng lịch."
          : `Đã tải lại tệp lịch nhắc (.ics) (lần ${next}). Mở tệp để cập nhật lời nhắc cá nhân.`
      )
    } else {
      setStatusMessage("Thời điểm nhắc lịch đã qua hoặc không còn phù hợp.")
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        data-slot="campaign-calendar-reminder-button"
        data-kind={kind}
        aria-label={ariaLabel}
        className={cn("min-h-11 w-full justify-center print:hidden", className)}
        onClick={handleDownload}
      >
        <ClockIcon width={16} height={16} className="shrink-0" aria-hidden />
        <span>Thêm lịch nhắc (.ics)</span>
      </Button>
      <span role="status" aria-live="polite" className="sr-only print:hidden">
        {statusMessage}
      </span>
    </>
  )
}
