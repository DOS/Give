import type { CampaignStatus, CampaignType } from "./campaigns"
import {
  buildVietnamVTimezoneLines,
  escapeIcsText,
  foldIcsLine,
  formatIcsLocalDateTime,
  formatIcsUtc,
  MONTHLY_PLAN_ICS_TIMEZONE,
  parseValidDate,
  scrubIcsFreeText,
  stableIcsUidDigest,
  triggerIcsBlobDownload,
  vnParts,
} from "./monthly-plan-ics"
import { SLUG_PATTERN } from "./slug"

/**
 * Pure client-side RFC 5545 single-event `.ics` reminder generator for public
 * campaign launch (`startsAt`) and deadline (`endsAt`) reminders on
 * `/chien-dich/[slug]` (DOS/Give#1677, Give v127B).
 *
 * Security, privacy, and compliance invariants:
 * - Zero database calls, zero network calls, zero AI Gateway spend.
 * - Single-event `VEVENT` only (no `RRULE`), `TRANSP:TRANSPARENT`,
 *   `Asia/Ho_Chi_Minh` `VTIMEZONE`, CRLF endings, NFC normalized,
 *   `<= 75` octet UTF-8 line folding, `VALARM`, deterministic digest UID,
 *   fixed ASCII filename.
 * - Decree 13 zero-PII: double-scrubs free-text campaign titles via
 *   `scrubIcsFreeText`; never accepts or emits donor names, emails, phones,
 *   bank accounts, transfer memos, or `GV...` reference codes.
 * - Links strictly to canonical `https://give.vn/chien-dich/<slug>` with strict
 *   slug validation (`SLUG_PATTERN`, max 80 chars) and zero query parameters.
 * - No Safari `< 16.4` regex lookbehind assertions.
 * - Zero U+2014 em-dashes in generated copy or source.
 */

export const CAMPAIGN_ICS_URL_PREFIX = "https://give.vn/chien-dich/"
export const CAMPAIGN_ICS_TIMEZONE = MONTHLY_PLAN_ICS_TIMEZONE
export const CAMPAIGN_ICS_PRODID = "-//Give.vn//Lich nhac chien dich//VI"
export const CAMPAIGN_LAUNCH_ICS_FILENAME = "give-lich-nhac-mo-chien-dich.ics"
export const CAMPAIGN_DEADLINE_ICS_FILENAME = "give-lich-nhac-han-chien-dich.ics"
export const CAMPAIGN_ICS_DURATION_MINUTES = 15

const MAX_SLUG_LENGTH = 80
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

export type CampaignCalendarReminderKind = "launch" | "deadline"
export type CampaignCalendarAlarmTrigger = "PT0S" | "-PT1H" | "-P1D"

export interface CampaignCalendarReminderInput {
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  startsAt?: string | null
  endsAt?: string | null
  prelaunchPublic?: boolean
  paymentsStopped?: boolean
  preview?: boolean
}

export interface ResolvedCampaignCalendarEvent {
  kind: CampaignCalendarReminderKind
  targetAtIso: string
  targetDate: Date
  canonicalUrl: string
  safeSlug: string
  filename: string
  alarmTrigger: CampaignCalendarAlarmTrigger
}

/** Validates and normalizes a campaign slug into the strict canonical `give.vn` URL, or `null` if unsafe. */
export function buildCanonicalCampaignIcsUrl(slug: string | null | undefined): {
  safeSlug: string
  canonicalUrl: string
} | null {
  if (typeof slug !== "string") return null
  const normalized = slug.trim()
  if (!normalized || normalized.length > MAX_SLUG_LENGTH) return null
  if (!SLUG_PATTERN.test(normalized)) return null
  return {
    safeSlug: normalized,
    canonicalUrl: `${CAMPAIGN_ICS_URL_PREFIX}${normalized}`,
  }
}

/**
 * Double-scrubs untrusted free-text titles with `scrubIcsFreeText` so tokens
 * left adjacent after a first-pass removal (e.g. a phone/account number split
 * around an email or `GV...` code) are also removed cleanly.
 */
export function doubleScrubCampaignIcsTitle(raw: string | null | undefined, fallback: string): string {
  const nfc = typeof raw === "string" ? raw.normalize("NFC") : raw
  const firstPass = scrubIcsFreeText(nfc, fallback)
  return scrubIcsFreeText(firstPass, fallback)
}

/** Deterministic non-PII UID for a campaign launch or deadline reminder event. */
export function buildCampaignCalendarUid(kind: CampaignCalendarReminderKind, safeSlug: string): string {
  const digest = stableIcsUidDigest("give-campaign", `${kind}:${safeSlug}`)
  return `give-campaign-${kind}-${digest}@give.vn`
}

function resolveDeadlineAlarmTrigger(targetDate: Date, now: Date): CampaignCalendarAlarmTrigger {
  const remainingMs = targetDate.getTime() - now.getTime()
  if (remainingMs >= DAY_MS) return "-P1D"
  if (remainingMs >= HOUR_MS) return "-PT1H"
  return "PT0S"
}

/**
 * Resolves whether a campaign is eligible for a single-event launch (`startsAt`)
 * or deadline (`endsAt`) `.ics` reminder at `now`. Returns `null` for previews,
 * halted/stopped/terminal campaigns, invalid slugs, or missing/past timestamps.
 */
export function resolveCampaignCalendarEvent(
  input: CampaignCalendarReminderInput,
  now = new Date()
): ResolvedCampaignCalendarEvent | null {
  if (input.preview) return null
  if (input.paymentsStopped) return null
  if (input.status !== "approved" && input.status !== "live") return null
  if (Number.isNaN(now.getTime())) return null

  const urlInfo = buildCanonicalCampaignIcsUrl(input.slug)
  if (!urlInfo) return null

  const startsAtDate = parseValidDate(input.startsAt)
  const endsAtDate = parseValidDate(input.endsAt)
  const hasFutureStart = startsAtDate !== null && startsAtDate.getTime() > now.getTime()

  // Pre-launch teaser (approved): strictly requires a future startsAt timestamp.
  if (input.prelaunchPublic) {
    if (!hasFutureStart || !startsAtDate) return null
    return {
      kind: "launch",
      targetAtIso: startsAtDate.toISOString(),
      targetDate: startsAtDate,
      canonicalUrl: urlInfo.canonicalUrl,
      safeSlug: urlInfo.safeSlug,
      filename: CAMPAIGN_LAUNCH_ICS_FILENAME,
      alarmTrigger: "PT0S",
    }
  }

  // Non-prelaunch statuses must be live; match CampaignMomentumStrip by treating expired endsAt as ended.
  if (input.status !== "live") return null
  if (endsAtDate !== null && endsAtDate.getTime() <= now.getTime()) return null

  // Live campaign whose start time is still ahead uses launch mode.
  if (hasFutureStart && startsAtDate) {
    return {
      kind: "launch",
      targetAtIso: startsAtDate.toISOString(),
      targetDate: startsAtDate,
      canonicalUrl: urlInfo.canonicalUrl,
      safeSlug: urlInfo.safeSlug,
      filename: CAMPAIGN_LAUNCH_ICS_FILENAME,
      alarmTrigger: "PT0S",
    }
  }

  // Active live campaign deadline reminder.
  if (!endsAtDate) return null

  return {
    kind: "deadline",
    targetAtIso: endsAtDate.toISOString(),
    targetDate: endsAtDate,
    canonicalUrl: urlInfo.canonicalUrl,
    safeSlug: urlInfo.safeSlug,
    filename: CAMPAIGN_DEADLINE_ICS_FILENAME,
    alarmTrigger: resolveDeadlineAlarmTrigger(endsAtDate, now),
  }
}

/**
 * Builds an RFC 5545 single-event `VCALENDAR` (CRLF, NFC, <= 75 octet folding,
 * `Asia/Ho_Chi_Minh` `VTIMEZONE`, `TRANSP:TRANSPARENT`, zero `RRULE`, zero PII)
 * for a campaign launch or deadline reminder. Returns `null` when ineligible.
 */
export function buildCampaignCalendarIcs(input: CampaignCalendarReminderInput, now = new Date()): string | null {
  const event = resolveCampaignCalendarEvent(input, now)
  if (!event) return null

  const isGive = input.type === "give"
  const fallbackTitle = isGive ? "Chiến dịch trên Give" : "Dự án trên Give"
  const safeTitle = doubleScrubCampaignIcsTitle(input.title, fallbackTitle)
  const actionNoun = isGive ? "ủng hộ" : "cam kết"
  const subjectNoun = isGive ? "chiến dịch" : "dự án"
  const subjectCapitalized = isGive ? "Chiến dịch" : "Dự án"

  const summary = (
    event.kind === "launch" ? `Nhắc mở ${actionNoun}: ${safeTitle}` : `Nhắc hạn ${actionNoun}: ${safeTitle}`
  ).normalize("NFC")

  const descriptionLines =
    event.kind === "launch"
      ? [
          `Lời nhắc cá nhân tự nguyện khi ${subjectNoun} dự kiến mở nhận ${actionNoun} trên Give.`,
          "Đây là lời nhắc cá nhân hoàn toàn tự nguyện, không có giao dịch tự động.",
          `Xem ${subjectNoun} tại: ${event.canonicalUrl}`,
          `Lưu ý: thời gian mở có thể thay đổi theo thông báo trên trang ${subjectNoun}.`,
        ]
      : [
          `Lời nhắc cá nhân tự nguyện trước thời điểm ${subjectNoun} dự kiến kết thúc trên Give.`,
          "Đây là lời nhắc cá nhân hoàn toàn tự nguyện, không có giao dịch tự động.",
          `Xem ${subjectNoun} tại: ${event.canonicalUrl}`,
          `Lưu ý: nếu ${subjectNoun} kết thúc hoặc gia hạn, bạn hãy cập nhật hoặc xóa sự kiện trong ứng dụng lịch.`,
        ]

  const description = descriptionLines.join("\n").normalize("NFC")
  const alarmDescription = (
    event.kind === "launch"
      ? `${subjectCapitalized} sắp mở nhận ${actionNoun} trên Give`
      : `${subjectCapitalized} sắp kết thúc trên Give`
  ).normalize("NFC")

  const startParts = vnParts(event.targetDate)
  const endDate = new Date(event.targetDate.getTime() + CAMPAIGN_ICS_DURATION_MINUTES * 60 * 1000)
  const endParts = vnParts(endDate)

  const dtStart = formatIcsLocalDateTime(
    startParts.year,
    startParts.month,
    startParts.day,
    startParts.hour,
    startParts.minute
  )
  const dtEnd = formatIcsLocalDateTime(endParts.year, endParts.month, endParts.day, endParts.hour, endParts.minute)
  const dtStamp = formatIcsUtc(now)
  const uid = buildCampaignCalendarUid(event.kind, event.safeSlug)

  const rawLines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${CAMPAIGN_ICS_PRODID}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText("Give - Lịch nhắc chiến dịch".normalize("NFC"))}`,
    `X-WR-TIMEZONE:${CAMPAIGN_ICS_TIMEZONE}`,
    ...buildVietnamVTimezoneLines(),
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;TZID=${CAMPAIGN_ICS_TIMEZONE}:${dtStart}`,
    `DTEND;TZID=${CAMPAIGN_ICS_TIMEZONE}:${dtEnd}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    `URL:${event.canonicalUrl}`,
    "STATUS:CONFIRMED",
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    `TRIGGER:${event.alarmTrigger}`,
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(alarmDescription)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ]

  return `${rawLines.map(foldIcsLine).join("\r\n")}\r\n`
}

/** Triggers a pure client-side `.ics` Blob download with a fixed ASCII filename. */
export function downloadCampaignCalendarIcs(
  input: CampaignCalendarReminderInput,
  now = new Date(),
  filename?: string
): boolean {
  const event = resolveCampaignCalendarEvent(input, now)
  if (!event) return false
  const ics = buildCampaignCalendarIcs(input, now)
  if (!ics) return false
  return triggerIcsBlobDownload(ics, filename ?? event.filename, event.filename)
}
