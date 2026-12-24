import { siteOrigin } from "./auth/origin"
import { isPublicStatus, type CampaignStatus, type Db } from "./campaigns"
import { donationStatusLabel } from "./contributions"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { formatDateTime } from "./format"
import {
  periodEnd,
  periodLabel,
  planDayLabel,
  planDonationPayable,
  planEndedReasonLabel,
  planQrUntil,
  vnMonthStart,
} from "./plans"
import { SLUG_PATTERN } from "./slug"

/**
 * Donor Monthly Recurring Giving Hub, 30-Day Reminder Schedule & Zero-PII Plan
 * Ledger CSV (DOS/Give#444).
 *
 * Security, privacy, and Decree 93 Art. 4.3 invariants:
 * - Reads strictly via caller-authenticated `dbAs(session.accessToken)` under
 *   RLS with explicit `.eq("contributor_user_id", userId)` and explicit
 *   zero-PII column lists (ZERO `dbService()`, zero `*`, zero
 *   `shipping_address`, `guest_email`, `guest_name`, `status_token_hash`).
 * - Monthly plans are strictly voluntary intentions: never label skipped or
 *   unpaid months as debt ("quá hạn", "nợ", "overdue", "owed").
 * - Honest VND totals: lifetime confirmed VND sums strictly `received_amount`
 *   where `status === "received"`, never `intended_amount` of awaiting/expired
 *   rows. Active monthly intention is tracked separately as planned commitment.
 * - Bounded `(created_at DESC, id DESC)` keyset scan capped at 5,000 plan
 *   contribution rows with `limit + 1` lookahead (`PGRST103`-safe, exact
 *   tie-breaker) and `__proto__`-safe `Map` grouping.
 * - Public campaign & statement links are strictly gated on `isPublicStatus`
 *   and `SLUG_PATTERN`.
 */

export const MONTHLY_PLANS_STATUS_FILTERS = ["all", "active", "ended"] as const
export type MonthlyPlansStatusFilter = (typeof MONTHLY_PLANS_STATUS_FILTERS)[number]

export const MONTHLY_PLANS_STATUS_LABELS: Record<MonthlyPlansStatusFilter, string> = {
  all: "Tất cả",
  active: "Đang nhắc hằng tháng",
  ended: "Đã dừng",
}

/** Maximum plans loaded in one hub render or export (with +1 lookahead). */
export const MONTHLY_PLANS_MAX_ROWS = 200
/** Maximum plan contribution rows scanned for hub totals/history and CSV export. */
export const PLAN_CONTRIBUTIONS_MAX_ROWS = 5_000
/** Rows fetched per keyset batch (safely under PostgREST's 1,000-row cap even with +1 lookahead). */
export const PLAN_CONTRIBUTIONS_BATCH_SIZE = 500
/** PostgREST `.in(...)` chunk limit for filtered export scans. */
const MAX_INLINE_PLAN_ID_FILTER = 100
/** Upcoming reminder lookahead window in Vietnam calendar days (inclusive). */
export const UPCOMING_REMINDER_WINDOW_DAYS = 30

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** Explicit zero-PII column list for `give.donation_plans`. */
export const MONTHLY_PLANS_COLUMNS =
  "id, campaign_id, amount, day_of_month, status, ended_reason, next_period, created_at, ended_at, " +
  "campaign:campaigns(slug, title, status, ends_at)"

/** Explicit zero-PII column list for monthly-plan `give.contributions`. */
export const PLAN_CONTRIBUTIONS_COLUMNS =
  "id, kind, campaign_id, reference_code, intended_amount, received_amount, status, is_anonymous, " +
  "created_at, plan_id, plan_period, campaign:campaigns(slug, title, status)"

export interface MonthlyPlanCampaign {
  slug: string
  title: string
  status: CampaignStatus
  ends_at: string | null
}

export interface MonthlyPlanRow {
  id: string
  campaign_id: string
  amount: number
  day_of_month: number
  status: string
  ended_reason: string | null
  next_period: string
  created_at: string
  ended_at: string | null
  campaign: MonthlyPlanCampaign | null
}

export interface PlanContributionCampaign {
  slug: string
  title: string
  status: CampaignStatus
}

export interface PlanContributionRow {
  id: string
  kind: "donation" | "pledge" | string
  campaign_id: string
  reference_code: string
  intended_amount: number
  received_amount: number
  status: string
  is_anonymous: boolean
  created_at: string
  plan_id: string | null
  plan_period: string | null
  campaign: PlanContributionCampaign | null
}

export interface PlanContributionCursor {
  created_at: string
  id: string
}

export interface MonthlyPlansSummary {
  totalPlansCount: number
  activePlansCount: number
  endedPlansCount: number
  /** Sum of monthly `amount` across strictly `active` plans (voluntary planned commitment, NOT confirmed money). */
  activeMonthlyIntentionVnd: number
  /** Sum of `received_amount` across strictly `status === "received"` plan donations. */
  lifetimeConfirmedVnd: number
  /** Count of strictly `status === "received"` plan donations. */
  lifetimeConfirmedCount: number
  /** Total issued plan donations scanned. */
  lifetimeIssuedCount: number
}

export interface PerPlanMetrics {
  planId: string
  confirmedVnd: number
  confirmedCount: number
  totalIssuedCount: number
  history: PlanContributionRow[]
  currentDonation: PlanContributionRow | null
}

export type UpcomingReminderKind = "payable_now" | "scheduled_issuance"

export interface UpcomingReminderItem {
  kind: UpcomingReminderKind
  planId: string
  campaignId: string
  campaignTitle: string
  campaignHref: string | null
  period: string
  periodLabel: string
  amount: number
  /** Start of the scheduled Vietnam calendar day in UTC ISO. */
  scheduledDateIso: string
  /** Formatted Vietnam calendar date (`DD/MM/YYYY`). */
  scheduledDateLabel: string
  /** Whole Vietnam calendar days from `now` (0 = today / ready now). */
  daysUntil: number
  /** Set when `kind === "payable_now"`. */
  referenceCode: string | null
  /** Direct VietQR payment page path when `kind === "payable_now"`. */
  vietQrHref: string | null
  /** When the current month's VietQR stops showing (`min(periodEnd, campaign.ends_at)`). */
  qrUntilIso: string | null
}

function nonNegativeAmount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function normalizeDayOfMonth(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value ?? 1)
  if (!Number.isFinite(n)) return 1
  return Math.max(1, Math.min(31, Math.trunc(n)))
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

/** Parses `?status=all|active|ended` safely; unknown values fall back to `"all"`. */
export function parseMonthlyPlansStatusFilter(
  params: Record<string, string | string[] | undefined>
): MonthlyPlansStatusFilter {
  const raw = firstParam(params.status)
  if (raw === "active" || raw === "ended") return raw
  return "all"
}

/** Builds a `/quan-ly/dinh-ky` URL, omitting default `status=all`. */
export function monthlyPlansHref(status: MonthlyPlansStatusFilter = "all"): string {
  return status === "all" ? "/quan-ly/dinh-ky" : `/quan-ly/dinh-ky?status=${status}`
}

/** Builds a `/quan-ly/dinh-ky/export` URL, omitting default `status=all`. */
export function monthlyPlansExportHref(status: MonthlyPlansStatusFilter = "all"): string {
  return status === "all" ? "/quan-ly/dinh-ky/export" : `/quan-ly/dinh-ky/export?status=${status}`
}

/** Safe ASCII CSV filename restricted to `[a-z0-9-]`. */
export function monthlyPlansExportFilename(status: MonthlyPlansStatusFilter = "all"): string {
  const base = status === "all" ? "give-ung-ho-hang-thang" : `give-ung-ho-hang-thang-${status}`
  return `${csvFilenameSlug(base, "give-ung-ho-hang-thang")}.csv`
}

/** Filters plans according to `?status=all|active|ended`, keeping active plans before ended ones. */
export function filterAndOrderPlans(
  plans: readonly MonthlyPlanRow[],
  status: MonthlyPlansStatusFilter
): MonthlyPlanRow[] {
  const active = plans.filter((p) => p.status === "active")
  const ended = plans.filter((p) => p.status !== "active")
  if (status === "active") return active
  if (status === "ended") return ended
  return [...active, ...ended]
}

/** Public campaign page path gated strictly on `isPublicStatus` + `SLUG_PATTERN`. */
export function publicPlanCampaignHref(
  campaign: { slug: string; status: CampaignStatus } | null | undefined
): string | null {
  if (!campaign || !isPublicStatus(campaign.status) || !SLUG_PATTERN.test(campaign.slug)) return null
  return `/chien-dich/${campaign.slug}`
}

/**
 * Public campaign statement path (or absolute URL with valid origin) gated
 * strictly on `isPublicStatus` + `SLUG_PATTERN`. Optionally appends
 * `?q=<encoded referenceCode>` for 1-tap statement reconciliation while
 * preserving bare `/sao-ke` when `referenceCode` is omitted or blank.
 */
export function publicPlanStatementLink(
  campaign: { slug: string; status: CampaignStatus } | null | undefined,
  origin?: string,
  referenceCode?: string | null
): string {
  const base = publicPlanCampaignHref(campaign)
  if (!base) return ""
  const trimmedCode = typeof referenceCode === "string" ? referenceCode.trim() : ""
  const query = trimmedCode ? `?q=${encodeURIComponent(trimmedCode)}` : ""
  const path = `${base}/sao-ke${query}`
  const safeOrigin = origin ? siteOrigin(origin) : undefined
  return safeOrigin ? `${safeOrigin}${path}` : path
}

/** Number of days in a Gregorian calendar month (`month` is 1..12). */
export function daysInCalendarMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Clamps a plan day (including short-month days like 29/30/31 in Feb or Apr) inside the month. */
export function clampDayToMonth(year: number, month: number, dayOfMonth: number): number {
  const maxDay = daysInCalendarMonth(year, month)
  return Math.max(1, Math.min(Math.trunc(dayOfMonth), maxDay))
}

function vnDateParts(date: Date): { year: number; month: number; day: number } {
  const vn = new Date(date.getTime() + VIETNAM_OFFSET_MS)
  return {
    year: vn.getUTCFullYear(),
    month: vn.getUTCMonth() + 1,
    day: vn.getUTCDate(),
  }
}

function vnDayStartUtc(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day) - VIETNAM_OFFSET_MS)
}

function formatPeriodStart(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}-01`
}

function formatVnDateLabel(year: number, month: number, day: number): string {
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`
}

function parsePeriodYm(period: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(period)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null
  return { year, month }
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  }
}

/** The month the cron issues next: `next_period`, or `currentMonth` when `next_period` is in the past. */
export function effectiveNextPlanPeriod(nextPeriod: string, currentMonth: string): string {
  return nextPeriod < currentMonth ? currentMonth : nextPeriod
}

/**
 * Finds the donor's plan donation for a given campaign and period, preferring
 * the exact `planId` match first and falling back to a sibling plan on the
 * same campaign (preserving the cancelled-and-recreated-same-month rule).
 */
export function findPlanDonationForPeriod(
  planId: string,
  campaignId: string,
  period: string,
  contributions: readonly PlanContributionRow[]
): PlanContributionRow | null {
  let fallback: PlanContributionRow | null = null
  for (const row of contributions) {
    if (row.plan_id === null || row.plan_period !== period || row.campaign_id !== campaignId) continue
    if (row.plan_id === planId) return row
    if (!fallback) fallback = row
  }
  return fallback
}

/**
 * Honest VND aggregates across the donor's plans and scanned plan contributions:
 * - `activeMonthlyIntentionVnd` sums ONLY active plans' planned monthly amount.
 * - `lifetimeConfirmedVnd` sums STRICTLY `received_amount` where `status === "received"`.
 *   Awaiting, expired, or non-received rows NEVER contribute to confirmed VND.
 */
export function summarizeMonthlyPlansHub(
  plans: readonly MonthlyPlanRow[],
  contributions: readonly PlanContributionRow[]
): MonthlyPlansSummary {
  let activePlansCount = 0
  let endedPlansCount = 0
  let activeMonthlyIntentionVnd = 0

  for (const plan of plans) {
    if (plan.status === "active") {
      activePlansCount += 1
      activeMonthlyIntentionVnd += nonNegativeAmount(plan.amount)
    } else {
      endedPlansCount += 1
    }
  }

  let lifetimeConfirmedVnd = 0
  let lifetimeConfirmedCount = 0
  for (const row of contributions) {
    if (row.status === "received") {
      lifetimeConfirmedCount += 1
      lifetimeConfirmedVnd += nonNegativeAmount(row.received_amount)
    }
  }

  return {
    totalPlansCount: plans.length,
    activePlansCount,
    endedPlansCount,
    activeMonthlyIntentionVnd,
    lifetimeConfirmedVnd,
    lifetimeConfirmedCount,
    lifetimeIssuedCount: contributions.length,
  }
}

function compareHistoryNewestFirst(a: PlanContributionRow, b: PlanContributionRow): number {
  const periodA = a.plan_period ?? ""
  const periodB = b.plan_period ?? ""
  if (periodA !== periodB) return periodB.localeCompare(periodA)
  if (a.created_at !== b.created_at) return b.created_at.localeCompare(a.created_at)
  return b.id.localeCompare(a.id)
}

/**
 * Groups scanned plan contributions into per-plan metrics & newest-first
 * timelines using a `__proto__`-safe `Map`.
 */
export function groupPlanMetrics(
  plans: readonly MonthlyPlanRow[],
  contributions: readonly PlanContributionRow[],
  now = new Date()
): Map<string, PerPlanMetrics> {
  const byPlanId = new Map<string, PlanContributionRow[]>()
  for (const row of contributions) {
    if (!row.plan_id) continue
    const list = byPlanId.get(row.plan_id)
    if (list) list.push(row)
    else byPlanId.set(row.plan_id, [row])
  }

  const currentMonth = vnMonthStart(now)
  const metrics = new Map<string, PerPlanMetrics>()

  for (const plan of plans) {
    const history = (byPlanId.get(plan.id) ?? []).toSorted(compareHistoryNewestFirst)
    let confirmedVnd = 0
    let confirmedCount = 0
    for (const item of history) {
      if (item.status === "received") {
        confirmedCount += 1
        confirmedVnd += nonNegativeAmount(item.received_amount)
      }
    }
    const currentDonation = findPlanDonationForPeriod(plan.id, plan.campaign_id, currentMonth, contributions)
    metrics.set(plan.id, {
      planId: plan.id,
      confirmedVnd,
      confirmedCount,
      totalIssuedCount: history.length,
      history,
      currentDonation,
    })
  }

  return metrics
}

/**
 * Computes the upcoming 30-day Vietnam-time (`Asia/Ho_Chi_Minh`, UTC+07:00)
 * reminder & issuance schedule for active plans on live campaigns:
 * - Includes any currently payable this-month donation with a direct VietQR link.
 * - Includes the next scheduled monthly issuance if it falls within `windowDays`
 *   (default 30) in Vietnam time AND strictly before `campaign.ends_at`.
 * - Respects short months (e.g., clamping day 29/30/31 to Feb 28/29 or Apr 30).
 */
export function buildUpcomingReminderSchedule(
  plans: readonly MonthlyPlanRow[],
  contributions: readonly PlanContributionRow[],
  now = new Date(),
  windowDays = UPCOMING_REMINDER_WINDOW_DAYS
): UpcomingReminderItem[] {
  const today = vnDateParts(now)
  const todayStartUtc = vnDayStartUtc(today.year, today.month, today.day)
  const currentMonth = formatPeriodStart(today.year, today.month)
  const items: UpcomingReminderItem[] = []

  for (const plan of plans) {
    if (plan.status !== "active" || !plan.campaign) continue
    if (plan.campaign.status !== "live") continue

    const endsAt = plan.campaign.ends_at ? new Date(plan.campaign.ends_at) : null
    const validEndsAt = endsAt && !Number.isNaN(endsAt.getTime()) ? endsAt : null
    if (validEndsAt && validEndsAt <= now) continue

    const campaignHref = publicPlanCampaignHref(plan.campaign)
    const currentDonation = findPlanDonationForPeriod(plan.id, plan.campaign_id, currentMonth, contributions)

    if (
      currentDonation &&
      planDonationPayable(
        {
          status: currentDonation.status,
          plan_period: currentDonation.plan_period,
          campaign: plan.campaign,
        },
        now
      )
    ) {
      const qrUntil = currentDonation.plan_period
        ? planQrUntil(currentDonation.plan_period, plan.campaign.ends_at)
        : null
      items.push({
        kind: "payable_now",
        planId: plan.id,
        campaignId: plan.campaign_id,
        campaignTitle: plan.campaign.title,
        campaignHref,
        period: currentMonth,
        periodLabel: periodLabel(currentMonth),
        amount: nonNegativeAmount(currentDonation.intended_amount),
        scheduledDateIso: todayStartUtc.toISOString(),
        scheduledDateLabel: formatVnDateLabel(today.year, today.month, today.day),
        daysUntil: 0,
        referenceCode: currentDonation.reference_code,
        vietQrHref: `/donations/${encodeURIComponent(currentDonation.reference_code)}`,
        qrUntilIso: qrUntil ? qrUntil.toISOString() : null,
      })
    }

    // Determine next unissued period candidate.
    const nextMonthYm = addMonths(today.year, today.month, 1)
    const nextMonthStr = formatPeriodStart(nextMonthYm.year, nextMonthYm.month)
    const baseNext = currentDonation
      ? effectiveNextPlanPeriod(plan.next_period, nextMonthStr)
      : effectiveNextPlanPeriod(plan.next_period, currentMonth)

    const parsedCandidate = parsePeriodYm(baseNext)
    if (!parsedCandidate) continue

    const candidatePeriod = formatPeriodStart(parsedCandidate.year, parsedCandidate.month)
    // Skip if a donation already exists for that candidate period on this campaign.
    if (findPlanDonationForPeriod(plan.id, plan.campaign_id, candidatePeriod, contributions)) continue

    const clampedDay = clampDayToMonth(parsedCandidate.year, parsedCandidate.month, plan.day_of_month)
    const rawScheduledUtc = vnDayStartUtc(parsedCandidate.year, parsedCandidate.month, clampedDay)
    const isPastDayThisMonth = candidatePeriod === currentMonth && rawScheduledUtc < todayStartUtc

    // If this month's scheduled day has already passed without an issued code (e.g. cron backlog),
    // the next issuance happens as soon as the job runs (today, 0 days away) as long as the month & campaign are live.
    const effectiveDateUtc = isPastDayThisMonth ? todayStartUtc : rawScheduledUtc
    const effectiveParts = isPastDayThisMonth
      ? today
      : { year: parsedCandidate.year, month: parsedCandidate.month, day: clampedDay }

    const candidatePeriodEnd = periodEnd(candidatePeriod)
    if (candidatePeriodEnd && effectiveDateUtc >= candidatePeriodEnd) continue
    if (validEndsAt && validEndsAt <= effectiveDateUtc) continue

    const daysUntil = Math.max(0, Math.round((effectiveDateUtc.getTime() - todayStartUtc.getTime()) / DAY_MS))
    if (daysUntil > windowDays) continue

    items.push({
      kind: "scheduled_issuance",
      planId: plan.id,
      campaignId: plan.campaign_id,
      campaignTitle: plan.campaign.title,
      campaignHref,
      period: candidatePeriod,
      periodLabel: periodLabel(candidatePeriod),
      amount: nonNegativeAmount(plan.amount),
      scheduledDateIso: effectiveDateUtc.toISOString(),
      scheduledDateLabel: formatVnDateLabel(effectiveParts.year, effectiveParts.month, effectiveParts.day),
      daysUntil,
      referenceCode: null,
      vietQrHref: null,
      qrUntilIso: null,
    })
  }

  return items.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "payable_now" ? -1 : 1
    if (a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil
    if (a.scheduledDateIso !== b.scheduledDateIso) return a.scheduledDateIso.localeCompare(b.scheduledDateIso)
    return a.planId.localeCompare(b.planId)
  })
}

function quotePostgrestValue(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
}

/**
 * PostgREST `.or(...)` filter matching rows strictly after `cursor` in
 * deterministic `(created_at DESC, id DESC)` order for keyset pagination.
 */
export function planContributionCursorFilter(cursor: PlanContributionCursor): string {
  const createdAt = quotePostgrestValue(cursor.created_at)
  const id = quotePostgrestValue(cursor.id)
  return `created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.lt.${id})`
}

function mapMonthlyPlans(data: unknown): MonthlyPlanRow[] {
  return ((data ?? []) as unknown as MonthlyPlanRow[]).map((row) => ({
    ...row,
    amount: nonNegativeAmount(row.amount),
    day_of_month: normalizeDayOfMonth(row.day_of_month),
  }))
}

function mapPlanContributions(data: unknown): PlanContributionRow[] {
  return ((data ?? []) as unknown as PlanContributionRow[]).map((row) => ({
    ...row,
    intended_amount: nonNegativeAmount(row.intended_amount),
    received_amount: nonNegativeAmount(row.received_amount),
    is_anonymous: row.is_anonymous === true,
  }))
}

/**
 * Reads the signed-in donor's monthly plans under RLS (`dbAs(session.accessToken)`)
 * with explicit `.eq("contributor_user_id", userId)` and `+1` truncation lookahead.
 */
export async function listMonthlyPlans(
  db: Db,
  userId: string,
  limit = MONTHLY_PLANS_MAX_ROWS
): Promise<{ plans: MonthlyPlanRow[]; isTruncated: boolean }> {
  const safeLimit = Math.max(1, Math.min(MONTHLY_PLANS_MAX_ROWS, Math.trunc(limit)))
  const { data, error } = await db
    .from("donation_plans")
    .select(MONTHLY_PLANS_COLUMNS)
    .eq("contributor_user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(safeLimit + 1)

  if (error?.code === "PGRST103") {
    return { plans: [], isTruncated: false }
  }
  if (error) throw error

  const fetched = mapMonthlyPlans(data)
  const isTruncated = fetched.length > safeLimit
  return {
    plans: isTruncated ? fetched.slice(0, safeLimit) : fetched,
    isTruncated,
  }
}

/**
 * Reads one keyset-paginated batch of the donor's monthly-plan contributions
 * strictly after `cursor` in deterministic `(created_at DESC, id DESC)` order
 * with `limit + 1` lookahead (`PGRST103`-safe).
 */
export async function listPlanContributionsKeyset(
  db: Db,
  userId: string,
  cursor: PlanContributionCursor | null = null,
  limit = PLAN_CONTRIBUTIONS_BATCH_SIZE,
  planIds?: readonly string[]
): Promise<{ rows: PlanContributionRow[]; nextCursor: PlanContributionCursor | null; hasMore: boolean }> {
  const normalizedLimit = Number.isFinite(limit) ? Math.trunc(limit) : PLAN_CONTRIBUTIONS_BATCH_SIZE
  const safeLimit = Math.max(1, Math.min(PLAN_CONTRIBUTIONS_BATCH_SIZE, normalizedLimit))

  let query = db
    .from("contributions")
    .select(PLAN_CONTRIBUTIONS_COLUMNS)
    .eq("contributor_user_id", userId)
    .not("plan_id", "is", null)

  if (planIds && planIds.length > 0 && planIds.length <= MAX_INLINE_PLAN_ID_FILTER) {
    query = query.in("plan_id", [...planIds])
  }
  if (cursor) {
    query = query.or(planContributionCursorFilter(cursor))
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(safeLimit + 1)

  if (error?.code === "PGRST103") {
    return { rows: [], nextCursor: null, hasMore: false }
  }
  if (error) throw error

  const fetched = mapPlanContributions(data)
  const hasMore = fetched.length > safeLimit
  const rows = hasMore ? fetched.slice(0, safeLimit) : fetched
  const last = rows.at(-1)
  const nextCursor = hasMore && last ? { created_at: last.created_at, id: last.id } : null
  return { rows, nextCursor, hasMore }
}

/**
 * Bounded `(created_at DESC, id DESC)` keyset scan of the caller's monthly-plan
 * contributions up to `maxRows` (default 5,000) with accurate `isTruncated`
 * detection and duplicate/cursor-stall guards.
 */
export async function scanPlanContributionsBounded(
  db: Db,
  userId: string,
  options: {
    maxRows?: number
    batchSize?: number
    planIds?: readonly string[]
  } = {}
): Promise<{ rows: PlanContributionRow[]; isTruncated: boolean }> {
  const maxRows = Math.max(
    1,
    Math.min(PLAN_CONTRIBUTIONS_MAX_ROWS, Math.trunc(options.maxRows ?? PLAN_CONTRIBUTIONS_MAX_ROWS))
  )
  const batchSize = Math.max(
    1,
    Math.min(PLAN_CONTRIBUTIONS_BATCH_SIZE, Math.trunc(options.batchSize ?? PLAN_CONTRIBUTIONS_BATCH_SIZE))
  )

  const planIds = options.planIds
  if (planIds && planIds.length === 0) {
    return { rows: [], isTruncated: false }
  }
  const useInlineFilter = Boolean(planIds && planIds.length <= MAX_INLINE_PLAN_ID_FILTER)
  const allowedPlanIdSet = planIds && !useInlineFilter ? new Set(planIds) : null

  const rows: PlanContributionRow[] = []
  const seenIds = new Set<string>()
  let overflowed = false

  const appendBatch = (items: readonly PlanContributionRow[]): number => {
    let rawAdded = 0
    for (const item of items) {
      if (seenIds.has(item.id)) continue
      seenIds.add(item.id)
      rawAdded += 1
      if (allowedPlanIdSet && (!item.plan_id || !allowedPlanIdSet.has(item.plan_id))) continue
      if (rows.length < maxRows) {
        rows.push(item)
      } else {
        overflowed = true
      }
    }
    return rawAdded
  }

  const initialLimit = allowedPlanIdSet ? batchSize : Math.min(batchSize, maxRows)
  const firstBatch = await listPlanContributionsKeyset(
    db,
    userId,
    null,
    initialLimit,
    useInlineFilter ? planIds : undefined
  )
  appendBatch(firstBatch.rows)

  let cursor = firstBatch.nextCursor
  let hasMore = firstBatch.hasMore
  const maxBatches = Math.ceil(maxRows / batchSize) + 5
  let batches = 1

  while (hasMore && cursor && rows.length < maxRows && batches < maxBatches) {
    const remaining = maxRows - rows.length
    const nextLimit = allowedPlanIdSet ? batchSize : Math.min(batchSize, remaining)
    const prevCursor = cursor
    const batch = await listPlanContributionsKeyset(
      db,
      userId,
      cursor,
      nextLimit,
      useInlineFilter ? planIds : undefined
    )
    batches += 1
    const rawAdded = appendBatch(batch.rows)
    hasMore = batch.hasMore
    cursor = batch.nextCursor
    if (rawAdded === 0 || (cursor && cursor.created_at === prevCursor.created_at && cursor.id === prevCursor.id)) {
      break
    }
  }

  const isTruncated = overflowed || hasMore
  return { rows, isTruncated }
}

export const MONTHLY_PLANS_CSV_HEADERS = [
  "Kỳ ủng hộ",
  "Chiến dịch",
  "Trạng thái kế hoạch",
  "Ngày nhắc hằng tháng",
  "Dự định mỗi tháng (VND)",
  "Mã ủng hộ",
  "Số tiền dự định kỳ này (VND)",
  "Số tiền đã nhận (VND)",
  "Trạng thái giao dịch",
  "Ẩn danh",
  "Thời gian tạo mã (VN)",
  "Sao kê công khai",
] as const

export interface MonthlyPlansCsvOptions {
  origin?: string
}

/** Formats one monthly-plan contribution row into a zero-PII ledger CSV record. */
export function monthlyPlanLedgerCsvRow(
  row: PlanContributionRow,
  planById: ReadonlyMap<string, MonthlyPlanRow>,
  options?: MonthlyPlansCsvOptions
): readonly CsvCell[] {
  const plan = row.plan_id ? (planById.get(row.plan_id) ?? null) : null
  const campaign = row.campaign ?? plan?.campaign ?? null
  const campaignTitle = campaign?.title ?? "Chiến dịch không còn công khai"
  const planStatusLabel = plan
    ? plan.status === "active"
      ? "Đang nhắc hằng tháng"
      : `Đã dừng (${planEndedReasonLabel(plan.ended_reason)})`
    : "Kế hoạch hằng tháng"
  const confirmedAmount = row.status === "received" ? nonNegativeAmount(row.received_amount) : 0
  const statementLink = publicPlanStatementLink(campaign, options?.origin)

  return [
    row.plan_period ? periodLabel(row.plan_period) : "",
    campaignTitle,
    planStatusLabel,
    plan ? planDayLabel(plan.day_of_month) : "",
    plan ? nonNegativeAmount(plan.amount) : "",
    row.reference_code,
    nonNegativeAmount(row.intended_amount),
    confirmedAmount,
    donationStatusLabel(row.status),
    row.is_anonymous ? "Có" : "Không",
    formatDateTime(row.created_at),
    statementLink,
  ]
}

/** Builds a UTF-8 BOM, RFC-4180, DDE-safe zero-PII monthly plan ledger CSV string. */
export function buildMonthlyPlansLedgerCsv(
  rows: readonly PlanContributionRow[],
  planById: ReadonlyMap<string, MonthlyPlanRow>,
  options?: MonthlyPlansCsvOptions
): string {
  return buildCsv([MONTHLY_PLANS_CSV_HEADERS, ...rows.map((row) => monthlyPlanLedgerCsvRow(row, planById, options))])
}
