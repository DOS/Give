import { formatVnd } from "./format"

/**
 * Pure client-side RFC 5545 `.ics` calendar reminder generator for Give monthly
 * giving plans (DOS/Give#1667, Give v126B).
 *
 * Security, privacy, and compliance invariants:
 * - Zero database calls, zero network calls, zero AI Gateway spend.
 * - Links strictly to `https://give.vn/quan-ly/dinh-ky`.
 * - Decree 13 zero-PII: never accepts or emits donor name, email, phone, bank
 *   account, transfer memo, or `GV...` reference code in SUMMARY, DESCRIPTION,
 *   UID, or filename. Free-text campaign titles are aggressively scrubbed as
 *   defense-in-depth before RFC 5545 escaping and line folding.
 * - `#1208` / Decree 93 Art. 4.3 neutrality: frames every event strictly as a
 *   voluntary personal reminder with zero auto-debit or debt language.
 * - No Safari `< 16.4` regex lookbehind assertions.
 * - Zero U+2014 em-dashes in generated copy.
 */

export const MONTHLY_PLAN_ICS_URL = "https://give.vn/quan-ly/dinh-ky"
export const MONTHLY_PLAN_ICS_TIMEZONE = "Asia/Ho_Chi_Minh"
export const MONTHLY_PLAN_ICS_FILENAME = "give-lich-nhac-hang-thang.ics"
export const MONTHLY_PLAN_ICS_PRODID = "-//Give.vn//Lich nhac ung ho hang thang//VI"
export const MONTHLY_PLAN_ICS_REMINDER_HOUR = 9
export const MONTHLY_PLAN_ICS_DURATION_MINUTES = 15

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const ICS_MAX_LINE_OCTETS = 75
const ICS_MAX_TITLE_CHARS = 120
const DEFAULT_CAMPAIGN_TITLE = "Chiến dịch trên Give"

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const GV_CODE_RE = /\bGV[-_]?[A-Z0-9]{4,20}\b/gi
const VN_INTL_PHONE_RE = /\+?84[\s.-]?\d(?:[\s.-]?\d){7,10}\b/g
const VN_LOCAL_PHONE_RE = /\b0\d(?:[\s.-]?\d){8,10}\b/g
const LONG_DIGITS_RE = /\b\d{8,20}\b/g
const GROUPED_ACCOUNT_RE = /\b\d{3,6}[\s.-]\d{3,6}[\s.-]\d{2,6}(?:[\s.-]\d{1,6})?\b/g
const TWO_GROUP_ACCOUNT_RE = /\b(?:\d{4}[\s.-]\d{5,12}|\d{5,12}[\s.-]\d{4,12})\b/g
const CONTROL_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g
const LINE_BREAK_OR_TAB_RE = /[\r\n\t]+/g
const WHITESPACE_RE = /\s{2,}/g
const UTF8_ENCODER = new TextEncoder()

export interface MonthlyPlanIcsInput {
  id: string
  amount: number
  dayOfMonth: number
  status: string
  campaignTitle: string | null
  campaignStatus?: string | null
  campaignEndsAt?: string | null
  nextPeriod?: string | null
}

export interface MonthlyPlanReminderDate {
  year: number
  month: number
  day: number
}

/** Number of days in a Gregorian calendar month (`month` is 1..12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Clamps a plan day (1..31) inside the given Gregorian month (handles 29/30/31 in short months). */
export function clampReminderDay(year: number, month: number, dayOfMonth: number): number {
  const normalized = normalizeDayOfMonth(dayOfMonth)
  return Math.max(1, Math.min(normalized, daysInMonth(year, month)))
}

function normalizeDayOfMonth(dayOfMonth: number): number {
  if (!Number.isFinite(dayOfMonth)) return 1
  return Math.max(1, Math.min(31, Math.trunc(dayOfMonth)))
}

function pad2(n: number): string {
  return String(Math.trunc(n)).padStart(2, "0")
}

function pad4(n: number): string {
  return String(Math.trunc(n)).padStart(4, "0")
}

function vnParts(date: Date): { year: number; month: number; day: number; hour: number; minute: number } {
  const vn = new Date(date.getTime() + VIETNAM_OFFSET_MS)
  return {
    year: vn.getUTCFullYear(),
    month: vn.getUTCMonth() + 1,
    day: vn.getUTCDate(),
    hour: vn.getUTCHours(),
    minute: vn.getUTCMinutes(),
  }
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  }
}

function parsePeriodYm(period: string | null | undefined): { year: number; month: number } | null {
  if (!period) return null
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(period.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null
  return { year, month }
}

function parseValidDate(iso: string | null | undefined): Date | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

function formatIcsLocalDateTime(year: number, month: number, day: number, hour: number, minute: number): string {
  return `${pad4(year)}${pad2(month)}${pad2(day)}T${pad2(hour)}${pad2(minute)}00`
}

/** Formats a Date as an RFC 5545 UTC timestamp (`YYYYMMDDTHHMMSSZ`). */
export function formatIcsUtc(date: Date): string {
  return (
    `${pad4(date.getUTCFullYear())}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  )
}

/** Formats a positive integer VND amount with plain ASCII spaces for calendar portability. */
function formatPortableVnd(amount: number): string {
  return formatVnd(Math.round(amount)).replace(/\u00a0/g, " ")
}

/** Deterministic non-PII hex digest (dual 32-bit FNV-1a) so UIDs stay stable without exposing raw IDs. */
function stablePlanUidDigest(planId: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  const input = `give-monthly-plan:${planId}`
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= code + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`
}

/** Truncates text safely on Unicode code-point boundaries. */
function truncateCodePoints(text: string, maxChars: number): string {
  const points = Array.from(text)
  if (points.length <= maxChars) return text
  return points.slice(0, maxChars).join("").trim()
}

/**
 * Scrubs potential PII, Give `GV...` transfer codes, control characters, and
 * U+2014 em-dashes from free-text strings destined for `.ics` properties.
 */
export function scrubIcsFreeText(raw: string | null | undefined, fallback = DEFAULT_CAMPAIGN_TITLE): string {
  if (typeof raw !== "string") return fallback
  const cleaned = raw
    .replace(LINE_BREAK_OR_TAB_RE, " ")
    .replace(CONTROL_CHARS_RE, "")
    .replace(/\u2014/g, "-")
    .replace(EMAIL_RE, " ")
    .replace(GV_CODE_RE, " ")
    .replace(VN_INTL_PHONE_RE, " ")
    .replace(VN_LOCAL_PHONE_RE, " ")
    .replace(GROUPED_ACCOUNT_RE, " ")
    .replace(TWO_GROUP_ACCOUNT_RE, " ")
    .replace(LONG_DIGITS_RE, " ")
    .replace(WHITESPACE_RE, " ")
    .trim()
  const truncated = truncateCodePoints(cleaned, ICS_MAX_TITLE_CHARS)
  return truncated || fallback
}

/** Escapes text values per RFC 5545 Section 3.3.11 (`\`, `;`, `,`, and newlines). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n")
}

/**
 * Folds an RFC 5545 content line to at most 75 UTF-8 octets per physical line
 * using `\r\n `, splitting strictly on Unicode code-point boundaries so
 * multi-byte Vietnamese diacritics are never corrupted.
 */
export function foldIcsLine(line: string): string {
  if (UTF8_ENCODER.encode(line).byteLength <= ICS_MAX_LINE_OCTETS) {
    return line
  }

  const lines: string[] = []
  let current = ""
  let currentOctets = 0
  let maxOctets = ICS_MAX_LINE_OCTETS

  for (const ch of line) {
    const chOctets = UTF8_ENCODER.encode(ch).byteLength
    if (current.length > 0 && currentOctets + chOctets > maxOctets) {
      lines.push(current)
      current = ch
      currentOctets = chOctets
      maxOctets = ICS_MAX_LINE_OCTETS - 1
    } else {
      current += ch
      currentOctets += chOctets
    }
  }

  if (current.length > 0) {
    lines.push(current)
  }

  return lines.join("\r\n ")
}

/**
 * Builds an RFC 5545 monthly `RRULE` with exact short-month handling:
 * - Days 1..28: `FREQ=MONTHLY;BYMONTHDAY=<day>`
 * - Day 29: `FREQ=MONTHLY;BYMONTHDAY=28,29;BYSETPOS=-1` (Feb 28 in common years, Feb 29 in leap years)
 * - Day 30: `FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1` (Feb 28/29, 30 otherwise)
 * - Day 31: `FREQ=MONTHLY;BYMONTHDAY=-1` (last calendar day of every month)
 */
export function buildMonthlyRecurrenceRule(dayOfMonth: number, until?: Date | null): string {
  const day = normalizeDayOfMonth(dayOfMonth)
  let rule: string
  if (day === 31) {
    rule = "FREQ=MONTHLY;BYMONTHDAY=-1"
  } else if (day === 30) {
    rule = "FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1"
  } else if (day === 29) {
    rule = "FREQ=MONTHLY;BYMONTHDAY=28,29;BYSETPOS=-1"
  } else {
    rule = `FREQ=MONTHLY;BYMONTHDAY=${day}`
  }
  if (until && !Number.isNaN(until.getTime())) {
    rule += `;UNTIL=${formatIcsUtc(until)}`
  }
  return rule
}

/**
 * Resolves the first upcoming reminder calendar date in GMT+7 (`Asia/Ho_Chi_Minh`),
 * clamping days 29/30/31 to short months and returning `null` if it would fall
 * at or after `campaignEndsAt`.
 */
export function resolveFirstReminderDate(
  plan: Pick<MonthlyPlanIcsInput, "dayOfMonth" | "nextPeriod" | "campaignEndsAt">,
  now = new Date()
): MonthlyPlanReminderDate | null {
  const today = vnParts(now)
  const day = normalizeDayOfMonth(plan.dayOfMonth)
  const currentYmIndex = today.year * 12 + (today.month - 1)
  const parsedNext = parsePeriodYm(plan.nextPeriod)
  const nextYmIndex = parsedNext ? parsedNext.year * 12 + (parsedNext.month - 1) : -1

  let targetYear = today.year
  let targetMonth = today.month

  if (parsedNext && nextYmIndex > currentYmIndex) {
    targetYear = parsedNext.year
    targetMonth = parsedNext.month
  } else {
    const clampedThisMonth = clampReminderDay(today.year, today.month, day)
    const nowMinutes = today.hour * 60 + today.minute
    const reminderMinutes = MONTHLY_PLAN_ICS_REMINDER_HOUR * 60
    const isPastToday =
      today.day > clampedThisMonth || (today.day === clampedThisMonth && nowMinutes >= reminderMinutes)
    if (isPastToday) {
      const next = addMonths(today.year, today.month, 1)
      targetYear = next.year
      targetMonth = next.month
    }
  }

  const targetDay = clampReminderDay(targetYear, targetMonth, day)
  const endsAt = parseValidDate(plan.campaignEndsAt)
  if (endsAt) {
    const candidateUtcMs =
      Date.UTC(targetYear, targetMonth - 1, targetDay, MONTHLY_PLAN_ICS_REMINDER_HOUR, 0, 0) - VIETNAM_OFFSET_MS
    if (candidateUtcMs >= endsAt.getTime()) return null
  }

  return { year: targetYear, month: targetMonth, day: targetDay }
}

/** Filters strictly active plans on live, non-expired campaigns with positive amounts. */
export function filterActiveIcsPlans(plans: readonly MonthlyPlanIcsInput[], now = new Date()): MonthlyPlanIcsInput[] {
  const out: MonthlyPlanIcsInput[] = []
  for (const plan of plans) {
    if (plan.status !== "active") continue
    if (!Number.isFinite(plan.amount) || plan.amount <= 0) continue
    if (plan.campaignStatus !== undefined && plan.campaignStatus !== null && plan.campaignStatus !== "live") continue
    const endsAt = parseValidDate(plan.campaignEndsAt)
    if (endsAt && endsAt.getTime() <= now.getTime()) continue
    if (!resolveFirstReminderDate(plan, now)) continue
    out.push(plan)
  }
  return out
}

/**
 * Generates an RFC 5545 `VCALENDAR` string (CRLF endings, UTF-8 folded lines,
 * GMT+7 `VTIMEZONE`, zero PII, voluntary framing) for all eligible active
 * monthly plans. Returns `null` when no eligible active plan remains.
 */
export function buildMonthlyPlansIcs(plans: readonly MonthlyPlanIcsInput[], now = new Date()): string | null {
  const eligible = filterActiveIcsPlans(plans, now)
  if (eligible.length === 0) return null

  const dtStamp = formatIcsUtc(now)
  const rawLines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${MONTHLY_PLAN_ICS_PRODID}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText("Give - Lịch nhắc ủng hộ hằng tháng")}`,
    `X-WR-TIMEZONE:${MONTHLY_PLAN_ICS_TIMEZONE}`,
    "BEGIN:VTIMEZONE",
    `TZID:${MONTHLY_PLAN_ICS_TIMEZONE}`,
    `X-LIC-LOCATION:${MONTHLY_PLAN_ICS_TIMEZONE}`,
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0700",
    "TZOFFSETTO:+0700",
    "TZNAME:+07",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE",
  ]

  for (const plan of eligible) {
    const start = resolveFirstReminderDate(plan, now)
    if (!start) continue
    const endsAt = parseValidDate(plan.campaignEndsAt)
    const safeTitle = scrubIcsFreeText(plan.campaignTitle, DEFAULT_CAMPAIGN_TITLE)
    const amountLabel = formatPortableVnd(plan.amount)
    const summary = `Nhắc ủng hộ hằng tháng: ${safeTitle}`
    const description = [
      `Lời nhắc cá nhân tự nguyện ủng hộ hằng tháng (${amountLabel}/tháng).`,
      "Đây là lời nhắc cá nhân hoàn toàn tự nguyện, không có giao dịch tự động.",
      "Nếu không chuyển khoản trong một tháng, không phát sinh bất kỳ nghĩa vụ nào.",
      `Quản lý hoặc dừng lịch nhắc tại: ${MONTHLY_PLAN_ICS_URL}`,
    ].join("\n")

    const dtStart = formatIcsLocalDateTime(start.year, start.month, start.day, MONTHLY_PLAN_ICS_REMINDER_HOUR, 0)
    const dtEnd = formatIcsLocalDateTime(
      start.year,
      start.month,
      start.day,
      MONTHLY_PLAN_ICS_REMINDER_HOUR,
      MONTHLY_PLAN_ICS_DURATION_MINUTES
    )
    const uid = `give-plan-${stablePlanUidDigest(plan.id)}@give.vn`
    const rrule = buildMonthlyRecurrenceRule(plan.dayOfMonth, endsAt)

    rawLines.push(
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=${MONTHLY_PLAN_ICS_TIMEZONE}:${dtStart}`,
      `DTEND;TZID=${MONTHLY_PLAN_ICS_TIMEZONE}:${dtEnd}`,
      `RRULE:${rrule}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      `URL:${MONTHLY_PLAN_ICS_URL}`,
      "STATUS:CONFIRMED",
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "TRIGGER:PT0S",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText("Lời nhắc ủng hộ hằng tháng tự nguyện trên Give")}`,
      "END:VALARM",
      "END:VEVENT"
    )
  }

  rawLines.push("END:VCALENDAR")
  return `${rawLines.map(foldIcsLine).join("\r\n")}\r\n`
}

/** Triggers a pure client-side `.ics` file download using a temporary Blob URL. */
export function downloadMonthlyPlansIcs(
  plans: readonly MonthlyPlanIcsInput[],
  now = new Date(),
  filename = MONTHLY_PLAN_ICS_FILENAME
): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return false

  const ics = buildMonthlyPlansIcs(plans, now)
  if (!ics) return false

  // Always force a safe, zero-PII ASCII `.ics` filename.
  const safeFilename = /^[a-z0-9-]+\.ics$/.test(filename) ? filename : MONTHLY_PLAN_ICS_FILENAME
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = safeFilename
  link.rel = "noopener"
  link.style.display = "none"
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    document.body.removeChild(link)
    window.setTimeout(() => {
      if (typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(url)
      }
    }, 1000)
  }
  return true
}
