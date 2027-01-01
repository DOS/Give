import { formatVnd } from "./format"

/**
 * Pure client-side RFC 5545 `.ics` calendar reminder generator for Give monthly
 * giving plans (DOS/Give#1667, Give v126B).
 *
 * Security, privacy, and compliance invariants:
 * - Zero database calls, zero network calls, zero AI Gateway spend.
 * - Links strictly to `https://give.vn/quan-ly/dinh-ky`.
 * - Decree 13 zero-PII: never accepts or emits donor name, email, phone, CCCD,
 *   bank account, transfer memo, raw plan UUID (when `uidDigest` is passed from
 *   the server), or `GV...` reference code in SUMMARY, DESCRIPTION, UID, or
 *   filename. Free-text campaign titles are scrubbed as defense-in-depth before
 *   RFC 5545 escaping and line folding.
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
const ICS_REVOKE_DELAY_MS = 10_000
const DEFAULT_CAMPAIGN_TITLE = "Chiến dịch trên Give"

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const GV_CONTIGUOUS_RE = /(^|[^A-Za-z0-9])GV[-_]?[A-Z0-9]{4,20}(?:[-_][A-Z0-9]{2,12})*(?=$|[^A-Za-z0-9])/gi
// Letter-glued candidates omit unbounded digit lookaheads to keep scanning strictly O(n); the replace callback requires a digit.
const GV_GLUED_CANDIDATE_RE = /GV[-_]?[A-Z0-9]{4,20}(?:[-_][A-Z0-9]{2,12})*(?=$|[^A-Za-z0-9])/gi
const GV_SPACED_WITH_DIGIT_RE =
  /(^|[^A-Za-z0-9])GV[\s_-]+(?=[A-Za-z0-9_-]*\d)[A-Z0-9]{3,12}(?:[\s_-]+(?!GV(?=$|[^A-Za-z0-9]))[A-Z0-9]{2,12})?(?=$|[^A-Za-z0-9])/gi
const GV_GLUED_SPACED_CANDIDATE_RE =
  /([A-Za-z0-9])GV[\s_-]+[A-Z0-9]{3,12}(?:[\s_-]+(?!GV(?=$|[^A-Za-z0-9]))[A-Z0-9]{2,12})?(?=$|[^\p{L}\d])/giu
const VN_PHONE_RE =
  /(?:\(\+84\)|\+84(?:\s*\(0\))?|\(0\d{1,3}\))[\s.-]*\d{2,4}(?:[\s.-]\d{2,4}){1,3}(?=$|[^\d])|(?:\+84|0)\d{8,10}(?=$|[^\d])/g
const DIGIT_RUN_WITH_OPTIONAL_UNIT_RE = /\d(?:[\s./-]{0,3}\d){7,}(\s*(?:đồng|VND|₫|đ)(?![\p{L}]))?/giu
const YEAR_RANGE_RE = /^(?:19|20)\d{2}\s*-\s*(?:19|20)\d{2}$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const VN_DATE_RE = /^\d{1,2}\/\d{1,2}\/\d{4}$/
const DOT_THOUSANDS_RE = /^\d{1,3}(?:\.\d{3})+$/
const INVISIBLE_AND_CONTROL_RE =
  /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g
const LINE_BREAK_OR_TAB_RE = /[\r\n\t]+/g
const DASH_VARIANTS_RE = /[\u2013\u2014\u2212]/g
const WHITESPACE_RE = /\s{2,}/g
const UTF8_ENCODER = new TextEncoder()

export interface MonthlyPlanIcsInput {
  /** Pre-computed non-PII hex digest (preferred for RSC-to-client DTOs so raw UUIDs never ship). */
  uidDigest?: string
  /** Optional fallback identifier when calling `buildMonthlyPlansIcs` directly in tests/helpers. */
  id?: string
  amount: number
  dayOfMonth: number
  status: string
  campaignTitle: string | null
  campaignStatus: string | null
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

export function vnParts(date: Date): { year: number; month: number; day: number; hour: number; minute: number } {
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

export function parseValidDate(iso: string | null | undefined): Date | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatIcsLocalDateTime(year: number, month: number, day: number, hour: number, minute: number): string {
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
export function stableIcsUidDigest(namespace: string, value: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  const input = `${namespace}:${value}`
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= code + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`
}

/** Deterministic non-PII hex digest for monthly plan UIDs. */
export function stablePlanUidDigest(planId: string): string {
  return stableIcsUidDigest("give-monthly-plan", planId)
}

function resolveUidDigest(plan: Pick<MonthlyPlanIcsInput, "uidDigest" | "id">): string {
  if (typeof plan.uidDigest === "string" && /^[0-9a-f]{16}$/.test(plan.uidDigest)) {
    return plan.uidDigest
  }
  return stablePlanUidDigest(plan.id ?? "fallback")
}

/** Truncates text safely on Unicode code-point boundaries. */
function truncateCodePoints(text: string, maxChars: number): string {
  const points = Array.from(text)
  if (points.length <= maxChars) return text
  return points.slice(0, maxChars).join("").trim()
}

const SAFE_GV_COUNT_NOUN_AFTER_RE =
  /^[ \t]+(?:suất|phần|em|bé|cháu|trẻ|học[ \t]+sinh|học[ \t]+bổng|người|hộ|bộ|cuốn|quyển|chiếc|cây|áo|sách|nhà|lớp|trường|bữa|gói|túi|hộp|thùng)(?=$|[^\p{L}\d])/iu

function isSafeLetterGluedGvNumericBody(source: string, gvPart: string, gvOffset: number): boolean {
  const body = gvPart.replace(/^GV[\s_-]*/i, "")
  if (/^(?:19|20)\d{2}$/.test(body)) return true
  if (/^\d{1,5}$/.test(body)) return true
  // Years always contain 0/1 (outside GIVE_CODE_ALPHABET), so uppercase school/org words stay safe.
  if (/^(?:19|20)\d{2}\s+[a-z]{2,12}$/i.test(body)) return true
  // Keep 1-3 digit prefixes strictly lowercase so real codes like `donorGV 234 KMNP` stay scrubbed.
  if (/^\d{1,3}\s+[a-z]{2,12}$/.test(body)) return true
  // Digits 0 and 1 are outside GIVE_CODE_ALPHABET, so 4-5 digit counts with 0/1 + lowercase noun stay safe.
  if (/^(?=\d*[01])\d{4,5}\s+[a-z]{2,12}$/.test(body)) return true
  if (/^(?:19|20)\d{2}\s*-\s*(?:19|20)\d{2}$/.test(body)) return true
  const after = source.slice(gvOffset + gvPart.length)
  if (/^(?:19|20)\d{2}\s*-\s*\d{1,3}$/.test(body) && SAFE_GV_COUNT_NOUN_AFTER_RE.test(after)) return true
  return /^\d{1,3}$/.test(body) && /^\.\d{3}/.test(after)
}

/**
 * Scrubs potential PII, Give `GV...` transfer codes, control/bidi/zero-width
 * characters, and en/em-dashes from free-text strings destined for `.ics`
 * properties, while preserving legitimate year ranges, calendar dates, and
 * explicit VND currency amounts (e.g. `500.000.000 đồng`).
 */
export function scrubIcsFreeText(raw: string | null | undefined, fallback = DEFAULT_CAMPAIGN_TITLE): string {
  if (typeof raw !== "string") return fallback
  let cleaned = raw
    .replace(LINE_BREAK_OR_TAB_RE, " ")
    .replace(INVISIBLE_AND_CONTROL_RE, "")
    .replace(DASH_VARIANTS_RE, "-")
  // Use \x00 (already stripped above) so scrubbed tokens cannot bridge adjacent digits or words.
  // Skip the email regex when there is no '@' or no dot after it to avoid O(n^2) backtracking on long runs.
  const firstAt = cleaned.indexOf("@")
  if (firstAt !== -1 && cleaned.indexOf(".", firstAt + 1) !== -1) {
    cleaned = cleaned.replace(EMAIL_RE, "\x00")
  }
  cleaned = cleaned.replace(GV_CONTIGUOUS_RE, "$1\x00")
  const gvGluedSource = cleaned
  cleaned = gvGluedSource.replace(GV_GLUED_CANDIDATE_RE, (full, offset: number) =>
    /\d/.test(full) && !isSafeLetterGluedGvNumericBody(gvGluedSource, full, offset) ? "\x00" : full
  )
  cleaned = cleaned.replace(GV_SPACED_WITH_DIGIT_RE, "$1\x00")
  const gvGluedSpacedSource = cleaned
  cleaned = gvGluedSpacedSource.replace(GV_GLUED_SPACED_CANDIDATE_RE, (full, lead: string, offset: number) => {
    const gvPart = full.slice(lead.length)
    const gvOffset = offset + lead.length
    return /^GV[\s_-]+[A-Za-z0-9_-]*\d/i.test(gvPart) &&
      !isSafeLetterGluedGvNumericBody(gvGluedSpacedSource, gvPart, gvOffset)
      ? `${lead}\x00`
      : full
  })
  cleaned = cleaned
    .replace(VN_PHONE_RE, "\x00")
    .replace(DIGIT_RUN_WITH_OPTIONAL_UNIT_RE, (full, unit: string | undefined) => {
      const digitsPart = unit ? full.slice(0, full.length - unit.length) : full
      if (YEAR_RANGE_RE.test(digitsPart) || ISO_DATE_RE.test(digitsPart) || VN_DATE_RE.test(digitsPart)) {
        return full
      }
      if (unit && DOT_THOUSANDS_RE.test(digitsPart)) {
        return full
      }
      return unit ? `\x00${unit}` : "\x00"
    })
    .replace(/\x00+/g, " ")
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
  if (plan.campaignEndsAt != null) {
    const endsAt = parseValidDate(plan.campaignEndsAt)
    if (!endsAt) return null
    const candidateUtcMs =
      Date.UTC(targetYear, targetMonth - 1, targetDay, MONTHLY_PLAN_ICS_REMINDER_HOUR, 0, 0) - VIETNAM_OFFSET_MS
    if (candidateUtcMs >= endsAt.getTime()) return null
  }

  return { year: targetYear, month: targetMonth, day: targetDay }
}

/** Filters strictly active plans on live, non-expired campaigns with positive rounded VND amounts. */
export function filterActiveIcsPlans(plans: readonly MonthlyPlanIcsInput[], now = new Date()): MonthlyPlanIcsInput[] {
  const out: MonthlyPlanIcsInput[] = []
  for (const plan of plans) {
    if (plan.status !== "active") continue
    if (!Number.isFinite(plan.amount) || Math.round(plan.amount) <= 0) continue
    if (plan.campaignStatus !== "live") continue
    if (plan.campaignEndsAt != null) {
      const endsAt = parseValidDate(plan.campaignEndsAt)
      if (!endsAt || endsAt.getTime() <= now.getTime()) continue
    }
    if (!resolveFirstReminderDate(plan, now)) continue
    out.push(plan)
  }
  return out
}

/** Returns RFC 5545 `VTIMEZONE` lines for `Asia/Ho_Chi_Minh` (GMT+7, no DST). */
export function buildVietnamVTimezoneLines(): string[] {
  return [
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
    ...buildVietnamVTimezoneLines(),
  ]

  for (const plan of eligible) {
    const start = resolveFirstReminderDate(plan, now)
    if (!start) continue
    const endsAt = parseValidDate(plan.campaignEndsAt)
    // RFC 5545 UNTIL is inclusive; subtract 1s so an occurrence at the exact end instant is excluded.
    const inclusiveUntil = endsAt ? new Date(endsAt.getTime() - 1000) : null
    const safeTitle = scrubIcsFreeText(plan.campaignTitle, DEFAULT_CAMPAIGN_TITLE)
    const amountLabel = formatPortableVnd(plan.amount)
    const summary = `Nhắc ủng hộ hằng tháng: ${safeTitle}`.normalize("NFC")
    const description = [
      `Lời nhắc cá nhân tự nguyện ủng hộ hằng tháng (${amountLabel}/tháng).`,
      "Đây là lời nhắc cá nhân hoàn toàn tự nguyện, không có giao dịch tự động.",
      "Nếu không chuyển khoản trong một tháng, không phát sinh bất kỳ nghĩa vụ nào.",
      `Quản lý hoặc dừng kế hoạch trên Give tại: ${MONTHLY_PLAN_ICS_URL}`,
      "Lưu ý: Give chỉ quản lý kế hoạch trên hệ thống; sau khi dừng hoặc sửa kế hoạch, bạn hãy xóa hoặc cập nhật sự kiện tương ứng trong ứng dụng lịch của mình.",
    ]
      .join("\n")
      .normalize("NFC")

    const dtStart = formatIcsLocalDateTime(start.year, start.month, start.day, MONTHLY_PLAN_ICS_REMINDER_HOUR, 0)
    const dtEnd = formatIcsLocalDateTime(
      start.year,
      start.month,
      start.day,
      MONTHLY_PLAN_ICS_REMINDER_HOUR,
      MONTHLY_PLAN_ICS_DURATION_MINUTES
    )
    const uid = `give-plan-${resolveUidDigest(plan)}@give.vn`
    const rrule = buildMonthlyRecurrenceRule(plan.dayOfMonth, inclusiveUntil)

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

/** Triggers a pure client-side `.ics` file download using a temporary Blob URL and a fixed ASCII filename fallback. */
export function triggerIcsBlobDownload(ics: string, filename: string, fallbackFilename: string): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return false
  if (!ics) return false

  // Always force a safe, zero-PII ASCII `.ics` filename.
  const safeFilename = /^[a-z0-9-]+\.ics$/.test(filename) ? filename : fallbackFilename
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
    }, ICS_REVOKE_DELAY_MS)
  }
  return true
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

  return triggerIcsBlobDownload(ics, filename, MONTHLY_PLAN_ICS_FILENAME)
}
