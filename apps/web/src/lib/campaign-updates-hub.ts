import type { Metadata } from "next"

import { campaignReportHref } from "./campaign-dossier"
import {
  campaignUpdatesFeedTitle,
  campaignUpdatesJsonFeedPath,
  campaignUpdatesRssFeedPath,
} from "./campaign-updates-feeds"
import {
  campaignUpdateAnchor,
  discoveryHref,
  isPublicPrelaunch,
  isPublicStatus,
  STATUS_LABELS,
  TYPE_LABELS,
  VERIFICATION_LABELS,
  type CampaignStatus,
  type CampaignType,
  type Milestone,
  type OrganizerKind,
  type PublicCampaign,
  type PublicOrganizer,
  type VerificationStatus,
  type ViewerCampaignUpdate,
} from "./campaigns"
import { formatDate, progressPercent } from "./format"
import { isNavigableOrganizerHandle, organizerProfileHref } from "./organizer-handle"
import { SLUG_PATTERN } from "./slug"
import { raisedAmount, statementHref, type MoneyTotals } from "./statement"
import type { CampaignTransparencySummary, MilestoneRollup } from "./transparency"

/**
 * Pure data model, query parser, milestone execution roadmap calculator,
 * chronological timeline paginator, and Schema.org JSON-LD builders for the
 * Public Campaign Journey, Milestone Roadmap & Updates Hub at
 * `/chien-dich/[slug]/cap-nhat` (DOS/Give#457).
 *
 * Security, privacy, SEO & money invariants:
 * - Zero `dbService()`, zero PII (`organizer_id`, `review_note`, `author_id`,
 *   emails, phones).
 * - Strict slug validation (`SLUG_PATTERN`, `<= 80` chars) before DB queries;
 *   invalid/non-public slugs return generic `{ title: "Không tìm thấy", robots: { index: false, follow: false } }`
 *   without leaking the unknown slug.
 * - Defense-in-depth supporter privacy: locked updates ALWAYS have `body: null`;
 *   metadata and JSON-LD NEVER include supporter-only (`backers`) updates or
 *   locked content.
 * - Pre-launch (`approved`) campaigns strictly mask all raised, disbursed,
 *   supporter count, and milestone monetary progress figures identically to
 *   `/chien-dich/[slug]`.
 * - Honest VND progress: non-VND campaigns or unavailable money totals hide the
 *   money progress bar cleanly instead of fabricating `0 ₫` or labeling non-VND
 *   figures as `₫`.
 * - Allowlisted `?visibility=all|public|supporters` and bounded positive-integer
 *   `?page=` with explicit `isOutOfRange` guard.
 */

export const CAMPAIGN_SLUG_MAX_LENGTH = 80
export const UPDATES_PAGE_SIZE = 10
export const UPDATES_MAX_PAGE = 10_000
export const MAX_JSONLD_UPDATES = 30

export const UPDATES_VISIBILITY_FILTERS = ["all", "public", "supporters"] as const
export type UpdatesVisibilityFilter = (typeof UPDATES_VISIBILITY_FILTERS)[number]

export interface UpdatesHubFilters {
  visibility: UpdatesVisibilityFilter
  page: number
}

export const DEFAULT_UPDATES_HUB_FILTERS: UpdatesHubFilters = {
  visibility: "all",
  page: 1,
}

export const VISIBILITY_FILTER_LABELS: Record<UpdatesVisibilityFilter, string> = {
  all: "Tất cả",
  public: "Công khai",
  supporters: "Dành cho người ủng hộ",
}

export const TYPE_BREADCRUMB_NAMES: Record<CampaignType, string> = {
  give: "Từ thiện",
  back: "Dự án sáng tạo",
}

export const ORGANIZER_KIND_LABELS: Record<OrganizerKind, string> = {
  individual: "Người gây quỹ",
  organization: "Tổ chức gây quỹ",
}

export type MoneyProgressStatus = "available" | "prelaunch" | "unavailable" | "non_vnd"

export type MilestoneExecutionState = "disbursed" | "reached" | "in_progress" | "upcoming" | "prelaunch" | "unavailable"

export interface HubOrganizer {
  displayName: string
  initial: string
  kind: OrganizerKind
  kindLabel: string
  verificationStatus: VerificationStatus
  verificationLabel: string
  isVerified: boolean
  handle: string | null
  profilePath: string | null
}

export interface HubMoneySummary {
  status: MoneyProgressStatus
  showMoneyProgress: boolean
  asset: string
  isVnd: boolean
  goalAmount: number
  /** Headline raised amount in VND (`null` when pre-launch, unavailable, or non-VND). */
  raisedVnd: number | null
  /** Goal progress percentage 0..100 (`null` when masked/unavailable). */
  goalProgressPercent: number | null
  /** Total disbursed VND (`null` when masked/unavailable). */
  disbursedVnd: number | null
  /** Floored share of paid VND disbursed (`null` when masked/unavailable or `paid === 0`). */
  disbursedSharePercent: number | null
  /** Public supporters or backers count (`null` when masked/unavailable). */
  supportersCount: number | null
  /** Count of unexplained outbound transactions (`null` when masked/unavailable). */
  unexplainedOutCount: number | null
  /** Public invoice/receipt evidence count from transparency summary (`null` when unavailable). */
  evidenceCount: number | null
  /** Last statement date ISO string from transparency summary (`null` when unavailable). */
  lastStatementAt: string | null
  lastStatementAtText: string | null
}

export interface MilestoneExecutionItem {
  id: string
  stepNumber: number
  title: string
  description: string | null
  targetAmount: number
  asset: string
  isVnd: boolean
  sortOrder: number
  executionState: MilestoneExecutionState
  reached: boolean
  /** Floored funding unlock progress 0..100 against `targetAmount`, or `null` when hidden/unavailable. */
  fundingPercent: number | null
  /** Remaining VND needed to unlock this milestone (`0` when reached; `null` when hidden/unavailable). */
  remainingToUnlockVnd: number | null
  /** Shown ONLY when `reached === true` on public pages. */
  unlockNote: string | null
  /** Disbursed VND linked to this milestone (only when transparency rollups & VND totals are available). */
  disbursedVnd: number | null
  disbursementCount: number | null
  evidenceCount: number | null
  /** Floored share of `targetAmount` disbursed, or `null` when unavailable or `targetAmount <= 0`. */
  disbursedTargetPercent: number | null
}

export interface MilestoneRoadmapSummary {
  totalCount: number
  reachedCount: number | null
  disbursedMilestonesCount: number | null
  totalEvidenceCount: number | null
  nextMilestone: MilestoneExecutionItem | null
}

export interface HubUpdateCounts {
  totalAll: number
  totalPublic: number
  totalSupporters: number
  lockedCount: number
  latestPublishedAt: string | null
  latestPublishedAtText: string | null
}

export interface UpdatesPageSlice {
  rows: ViewerCampaignUpdate[]
  page: number
  pageSize: number
  total: number
  totalPages: number
  rangeStart: number
  rangeEnd: number
  isOutOfRange: boolean
  hasPrev: boolean
  hasNext: boolean
  showPaginationNav: boolean
}

export interface HubNavigationLinks {
  campaignPath: string
  updatesPath: string
  statementPath: string | null
  reportPath: string | null
  supportPath: string | null
  loginPath: string
}

export interface CampaignUpdatesHubModel {
  campaignId: string
  slug: string
  title: string
  summary: string | null
  type: CampaignType
  typeLabel: string
  status: CampaignStatus
  statusLabel: string
  isPrelaunch: boolean
  isPublicLiveOrEnded: boolean
  category: { slug: string; name: string } | null
  beneficiaryName: string | null
  beneficiaryRelation: string | null
  startsAtText: string | null
  endsAtText: string | null
  organizer: HubOrganizer | null
  money: HubMoneySummary
  milestones: MilestoneExecutionItem[]
  roadmapSummary: MilestoneRoadmapSummary
  filters: UpdatesHubFilters
  counts: HubUpdateCounts
  updatesPage: UpdatesPageSlice
  /** Public, unlocked published updates only (used for JSON-LD). */
  publicUpdatesForJsonLd: ViewerCampaignUpdate[]
  signedIn: boolean
  links: HubNavigationLinks
}

export interface BuildCampaignUpdatesHubInput {
  campaign: PublicCampaign
  organizer: PublicOrganizer | null
  milestones: readonly Milestone[]
  updates: readonly ViewerCampaignUpdate[]
  totals: MoneyTotals | null
  transparency: CampaignTransparencySummary | null
  filters: UpdatesHubFilters
  signedIn: boolean
  now?: Date
}

function safeNonNegativeInt(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

function safeSortOrder(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

function safeTrim(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : ""
}

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "")
}

function singleQueryParam(raw: string | string[] | undefined): string | undefined {
  if (typeof raw === "string") return raw
  if (Array.isArray(raw)) return typeof raw[0] === "string" ? raw[0] : undefined
  return undefined
}

/** Validates a campaign slug before touching the database. */
export function isValidCampaignSlug(slug: string): boolean {
  return (
    typeof slug === "string" && slug.length > 0 && slug.length <= CAMPAIGN_SLUG_MAX_LENGTH && SLUG_PATTERN.test(slug)
  )
}

/** Returns true strictly for VND currency codes. */
export function isVndAsset(asset: string | null | undefined): boolean {
  return typeof asset === "string" && asset.trim().toUpperCase() === "VND"
}

/** Canonical URL path for `/chien-dich/[slug]/cap-nhat` with clean query omission for defaults. */
export function campaignUpdatesHref(slug: string, filters: Partial<UpdatesHubFilters> = {}): string {
  const base = `/chien-dich/${encodeURIComponent(slug)}/cap-nhat`
  const params = new URLSearchParams()
  if (filters.visibility && filters.visibility !== "all" && UPDATES_VISIBILITY_FILTERS.includes(filters.visibility)) {
    params.set("visibility", filters.visibility)
  }
  if (typeof filters.page === "number" && Number.isInteger(filters.page) && filters.page > 1) {
    params.set("page", String(Math.min(filters.page, UPDATES_MAX_PAGE)))
  }
  const query = params.toString()
  return query ? `${base}?${query}` : base
}

/** Canonical permalink path for a specific update on the updates hub. */
export function campaignUpdateHubPermalinkPath(slug: string, updateId: string): string {
  return `/chien-dich/${encodeURIComponent(slug)}/cap-nhat#${campaignUpdateAnchor(updateId)}`
}

/** Parses and sanitizes `?visibility=` and `?page=` strictly against allowlists. */
export function parseUpdatesHubFilters(raw: Record<string, string | string[] | undefined>): UpdatesHubFilters {
  const rawVisibility = singleQueryParam(raw.visibility)?.trim().toLowerCase()
  const visibility: UpdatesVisibilityFilter =
    rawVisibility === "public" || rawVisibility === "supporters" ? rawVisibility : "all"

  const rawPage = singleQueryParam(raw.page)?.trim()
  let page = 1
  if (rawPage && /^[1-9]\d*$/.test(rawPage)) {
    const parsed = Number.parseInt(rawPage, 10)
    if (Number.isSafeInteger(parsed) && parsed >= 1) {
      page = Math.min(parsed, UPDATES_MAX_PAGE)
    }
  }

  return { visibility, page }
}

/** Defensively sanitizes published updates and sorts newest-first deterministically. */
export function normalizePublishedUpdates(updates: readonly ViewerCampaignUpdate[]): ViewerCampaignUpdate[] {
  const seen = new Set<string>()
  const normalized: ViewerCampaignUpdate[] = []

  for (const row of updates) {
    if (!row || typeof row.id !== "string" || !row.id.trim()) continue
    if (typeof row.published_at !== "string" || !row.published_at.trim()) continue
    if (seen.has(row.id)) continue
    seen.add(row.id)

    const visibility = row.visibility === "backers" ? "backers" : "public"
    const locked = row.locked === true || (visibility === "backers" && typeof row.body !== "string")
    normalized.push({
      id: row.id,
      campaign_id: row.campaign_id,
      title: safeTrim(row.title) || "Cập nhật tiến độ",
      body: locked ? null : typeof row.body === "string" ? row.body : null,
      visibility,
      published_at: row.published_at,
      created_at: row.created_at,
      locked,
    })
  }

  return normalized.sort((a, b) => {
    const aPub = Date.parse(a.published_at ?? a.created_at)
    const bPub = Date.parse(b.published_at ?? b.created_at)
    const aTime = Number.isFinite(aPub) ? aPub : 0
    const bTime = Number.isFinite(bPub) ? bPub : 0
    if (bTime !== aTime) return bTime - aTime

    const aCreated = Date.parse(a.created_at)
    const bCreated = Date.parse(b.created_at)
    const aC = Number.isFinite(aCreated) ? aCreated : 0
    const bC = Number.isFinite(bCreated) ? bCreated : 0
    if (bC !== aC) return bC - aC

    return b.id.localeCompare(a.id)
  })
}

/** Filters updates by the allowlisted hub visibility option. */
export function filterUpdatesByVisibility(
  updates: readonly ViewerCampaignUpdate[],
  visibility: UpdatesVisibilityFilter
): ViewerCampaignUpdate[] {
  if (visibility === "public") return updates.filter((u) => u.visibility === "public")
  if (visibility === "supporters") return updates.filter((u) => u.visibility === "backers")
  return [...updates]
}

/** Deterministic pagination with explicit `isOutOfRange` guard. */
export function paginateUpdates(
  updates: readonly ViewerCampaignUpdate[],
  page: number,
  pageSize: number = UPDATES_PAGE_SIZE
): UpdatesPageSlice {
  const safeSize = Number.isInteger(pageSize) && pageSize > 0 ? pageSize : UPDATES_PAGE_SIZE
  const safePage = Number.isInteger(page) && page >= 1 ? Math.min(page, UPDATES_MAX_PAGE) : 1
  const total = updates.length
  const totalPages = Math.max(1, Math.ceil(total / safeSize))
  const offset = (safePage - 1) * safeSize
  const rows = updates.slice(offset, offset + safeSize)
  const isOutOfRange = safePage > 1 && rows.length === 0 && total > 0

  return {
    rows,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages,
    rangeStart: rows.length > 0 ? offset + 1 : 0,
    rangeEnd: rows.length > 0 ? offset + rows.length : 0,
    isOutOfRange,
    hasPrev: !isOutOfRange && rows.length > 0 && safePage > 1,
    hasNext: !isOutOfRange && rows.length > 0 && safePage < totalPages,
    showPaginationNav: !isOutOfRange && rows.length > 0 && totalPages > 1,
  }
}

function buildHubOrganizer(organizer: PublicOrganizer | null): HubOrganizer | null {
  if (!organizer) return null
  const displayName = safeTrim(organizer.display_name)
  if (!displayName) return null
  const handle = safeTrim(organizer.handle) || null
  const navigableHandle = handle && isNavigableOrganizerHandle(handle) ? handle : null
  const initial = Array.from(displayName)[0]?.toUpperCase() ?? ""

  return {
    displayName,
    initial,
    kind: organizer.kind,
    kindLabel: ORGANIZER_KIND_LABELS[organizer.kind],
    verificationStatus: organizer.verification_status,
    verificationLabel: VERIFICATION_LABELS[organizer.verification_status],
    isVerified: organizer.verification_status === "verified",
    handle: navigableHandle,
    profilePath: navigableHandle ? organizerProfileHref(navigableHandle) : null,
  }
}

function resolveSupportPath(campaign: PublicCampaign, now: Date): string | null {
  if (campaign.status !== "live") return null
  if (campaign.starts_at) {
    const starts = Date.parse(campaign.starts_at)
    if (Number.isFinite(starts) && starts > now.getTime()) return null
  }
  if (campaign.type === "give") {
    if (campaign.ends_at) {
      const ends = Date.parse(campaign.ends_at)
      if (Number.isFinite(ends) && ends <= now.getTime()) return null
    }
    return `/chien-dich/${encodeURIComponent(campaign.slug)}#ung-ho`
  }
  if (!campaign.ends_at) return null
  const ends = Date.parse(campaign.ends_at)
  if (!Number.isFinite(ends) || ends <= now.getTime()) return null
  return `/chien-dich/${encodeURIComponent(campaign.slug)}/dong-hanh`
}

function buildMoneySummary(
  campaign: PublicCampaign,
  totals: MoneyTotals | null,
  transparency: CampaignTransparencySummary | null,
  isPrelaunch: boolean
): HubMoneySummary {
  const rawAsset = safeTrim(totals?.asset ?? campaign.asset).toUpperCase() || "VND"
  const campaignIsVnd = isVndAsset(campaign.asset)
  const totalsIsVnd = totals === null ? true : isVndAsset(totals.asset)
  const isVnd = campaignIsVnd && totalsIsVnd
  const goalAmount = safeNonNegativeInt(campaign.goal_amount)

  if (isPrelaunch) {
    return {
      status: "prelaunch",
      showMoneyProgress: false,
      asset: campaignIsVnd ? "VND" : safeTrim(campaign.asset).toUpperCase() || "VND",
      isVnd: campaignIsVnd,
      goalAmount,
      raisedVnd: null,
      goalProgressPercent: null,
      disbursedVnd: null,
      disbursedSharePercent: null,
      supportersCount: null,
      unexplainedOutCount: null,
      evidenceCount: null,
      lastStatementAt: null,
      lastStatementAtText: null,
    }
  }

  if (!isVnd) {
    return {
      status: "non_vnd",
      showMoneyProgress: false,
      asset: rawAsset,
      isVnd: false,
      goalAmount,
      raisedVnd: null,
      goalProgressPercent: null,
      disbursedVnd: null,
      disbursedSharePercent: null,
      supportersCount: null,
      unexplainedOutCount: null,
      evidenceCount: null,
      lastStatementAt: null,
      lastStatementAtText: null,
    }
  }

  if (!totals) {
    return {
      status: "unavailable",
      showMoneyProgress: false,
      asset: "VND",
      isVnd: true,
      goalAmount,
      raisedVnd: null,
      goalProgressPercent: null,
      disbursedVnd: null,
      disbursedSharePercent: null,
      supportersCount: null,
      unexplainedOutCount: null,
      evidenceCount: null,
      lastStatementAt: null,
      lastStatementAtText: null,
    }
  }

  const raisedVnd = safeNonNegativeInt(raisedAmount(totals, campaign.type))
  const paidVnd = safeNonNegativeInt(totals.paid_amount)
  const disbursedVnd = safeNonNegativeInt(totals.disbursed_amount)
  const disbursedSharePercent = paidVnd > 0 ? Math.min(100, Math.floor((disbursedVnd * 100) / paidVnd)) : null
  const supportersCount =
    campaign.type === "back" ? safeNonNegativeInt(totals.backers_count) : safeNonNegativeInt(totals.supporters_count)
  const lastStatementAt = transparency?.last_statement_at ?? null

  return {
    status: "available",
    showMoneyProgress: true,
    asset: "VND",
    isVnd: true,
    goalAmount,
    raisedVnd,
    goalProgressPercent: progressPercent(raisedVnd, goalAmount),
    disbursedVnd,
    disbursedSharePercent,
    supportersCount,
    unexplainedOutCount: safeNonNegativeInt(totals.unexplained_out_count),
    evidenceCount: transparency ? safeNonNegativeInt(transparency.evidence_count) : null,
    lastStatementAt,
    lastStatementAtText: lastStatementAt ? formatDate(lastStatementAt) : null,
  }
}

function buildMilestoneItems(
  milestones: readonly Milestone[],
  money: HubMoneySummary,
  transparency: CampaignTransparencySummary | null
): { items: MilestoneExecutionItem[]; summary: MilestoneRoadmapSummary } {
  const sorted = milestones.toSorted((a, b) => {
    const orderDiff = safeSortOrder(a.sort_order) - safeSortOrder(b.sort_order)
    if (orderDiff !== 0) return orderDiff
    const targetDiff = safeNonNegativeInt(a.target_amount) - safeNonNegativeInt(b.target_amount)
    if (targetDiff !== 0) return targetDiff
    return a.id.localeCompare(b.id)
  })

  const rollupById = new Map<string, MilestoneRollup>()
  if (money.status === "available" && transparency) {
    for (const r of transparency.milestone_rollups) {
      const key = safeTrim(r.milestone_id).toLowerCase()
      if (key) rollupById.set(key, r)
    }
  }

  let markedNextTarget = false
  const items: MilestoneExecutionItem[] = sorted.map((m, index) => {
    const targetAmount = safeNonNegativeInt(m.target_amount)
    const description = safeTrim(m.description) || null
    const rawUnlockNote = safeTrim(m.unlock_note) || null

    if (money.status !== "available" || money.raisedVnd === null) {
      return {
        id: m.id,
        stepNumber: index + 1,
        title: safeTrim(m.title) || `Mốc ${index + 1}`,
        description,
        targetAmount,
        asset: money.asset,
        isVnd: money.isVnd,
        sortOrder: safeSortOrder(m.sort_order),
        executionState: money.status === "prelaunch" ? "prelaunch" : "unavailable",
        reached: false,
        fundingPercent: null,
        remainingToUnlockVnd: null,
        unlockNote: null,
        disbursedVnd: null,
        disbursementCount: null,
        evidenceCount: null,
        disbursedTargetPercent: null,
      }
    }

    const raised = money.raisedVnd
    const reached = raised >= targetAmount
    const fundingPercent = targetAmount > 0 ? progressPercent(raised, targetAmount) : reached ? 100 : 0
    const remainingToUnlockVnd = Math.max(0, targetAmount - raised)
    const rollup = rollupById.get(safeTrim(m.id).toLowerCase())
    const disbursedVnd = rollup ? safeNonNegativeInt(rollup.disbursed_total) : null
    const disbursementCount = rollup ? safeNonNegativeInt(rollup.disbursement_count) : null
    const evidenceCount = rollup ? safeNonNegativeInt(rollup.evidence_count) : null
    const disbursedTargetPercent =
      rollup && targetAmount > 0 && disbursedVnd !== null && disbursedVnd > 0
        ? Math.min(100, Math.floor((disbursedVnd * 100) / targetAmount))
        : null

    let executionState: MilestoneExecutionState
    if (reached && disbursementCount !== null && disbursementCount > 0) {
      executionState = "disbursed"
    } else if (reached) {
      executionState = "reached"
    } else if (!markedNextTarget && raised > 0) {
      executionState = "in_progress"
      markedNextTarget = true
    } else {
      executionState = "upcoming"
    }

    return {
      id: m.id,
      stepNumber: index + 1,
      title: safeTrim(m.title) || `Mốc ${index + 1}`,
      description,
      targetAmount,
      asset: "VND",
      isVnd: true,
      sortOrder: safeSortOrder(m.sort_order),
      executionState,
      reached,
      fundingPercent,
      remainingToUnlockVnd,
      unlockNote: reached ? rawUnlockNote : null,
      disbursedVnd,
      disbursementCount,
      evidenceCount,
      disbursedTargetPercent,
    }
  })

  if (money.status !== "available") {
    return {
      items,
      summary: {
        totalCount: items.length,
        reachedCount: null,
        disbursedMilestonesCount: null,
        totalEvidenceCount: null,
        nextMilestone: null,
      },
    }
  }

  const reachedCount = items.filter((item) => item.reached).length
  const nextMilestone = items.find((item) => !item.reached) ?? null
  const disbursedMilestonesCount = transparency
    ? items.filter((item) => (item.disbursementCount ?? 0) > 0).length
    : null

  return {
    items,
    summary: {
      totalCount: items.length,
      reachedCount,
      disbursedMilestonesCount,
      totalEvidenceCount: transparency ? safeNonNegativeInt(transparency.evidence_count) : null,
      nextMilestone,
    },
  }
}

/** Builds the complete pure view model for `/chien-dich/[slug]/cap-nhat`. */
export function buildCampaignUpdatesHubModel({
  campaign,
  organizer,
  milestones,
  updates,
  totals,
  transparency,
  filters,
  signedIn,
  now = new Date(),
}: BuildCampaignUpdatesHubInput): CampaignUpdatesHubModel {
  const isPublicLiveOrEnded = isPublicStatus(campaign.status)
  const isPrelaunch = !isPublicLiveOrEnded && isPublicPrelaunch(campaign, now)
  const effectivePrelaunch = !isPublicLiveOrEnded || isPrelaunch

  const money = buildMoneySummary(
    campaign,
    effectivePrelaunch ? null : totals,
    effectivePrelaunch ? null : transparency,
    effectivePrelaunch
  )

  const { items: milestoneItems, summary: roadmapSummary } = buildMilestoneItems(
    milestones,
    money,
    effectivePrelaunch ? null : transparency
  )

  const normalizedUpdates = normalizePublishedUpdates(updates)
  const totalPublic = normalizedUpdates.filter((u) => u.visibility === "public").length
  const totalSupporters = normalizedUpdates.filter((u) => u.visibility === "backers").length
  const lockedCount = normalizedUpdates.filter((u) => u.locked).length
  const latestPublishedAt = normalizedUpdates[0]?.published_at ?? null

  const filteredUpdates = filterUpdatesByVisibility(normalizedUpdates, filters.visibility)
  const updatesPage = paginateUpdates(filteredUpdates, filters.page)

  // Strictly public, unlocked updates only for Schema.org JSON-LD.
  const publicUpdatesForJsonLd = normalizedUpdates
    .filter((u) => u.visibility === "public" && !u.locked)
    .slice(0, MAX_JSONLD_UPDATES)

  const campaignPath = `/chien-dich/${encodeURIComponent(campaign.slug)}`
  const currentHubHref = campaignUpdatesHref(campaign.slug, filters)
  const supportPath = isPublicLiveOrEnded ? resolveSupportPath(campaign, now) : null

  return {
    campaignId: campaign.id,
    slug: campaign.slug,
    title: campaign.title,
    summary: safeTrim(campaign.summary) || null,
    type: campaign.type,
    typeLabel: TYPE_LABELS[campaign.type],
    status: campaign.status,
    statusLabel: STATUS_LABELS[campaign.status],
    isPrelaunch: effectivePrelaunch,
    isPublicLiveOrEnded,
    category: campaign.category ? { slug: campaign.category.slug, name: campaign.category.name } : null,
    beneficiaryName: campaign.type === "give" ? safeTrim(campaign.beneficiary_name) || null : null,
    beneficiaryRelation: campaign.type === "give" ? safeTrim(campaign.beneficiary_relation) || null : null,
    startsAtText: campaign.starts_at ? formatDate(campaign.starts_at) : null,
    endsAtText: campaign.ends_at ? formatDate(campaign.ends_at) : null,
    organizer: buildHubOrganizer(organizer),
    money,
    milestones: milestoneItems,
    roadmapSummary,
    filters,
    counts: {
      totalAll: normalizedUpdates.length,
      totalPublic,
      totalSupporters,
      lockedCount,
      latestPublishedAt,
      latestPublishedAtText: latestPublishedAt ? formatDate(latestPublishedAt) : null,
    },
    updatesPage,
    publicUpdatesForJsonLd,
    signedIn,
    links: {
      campaignPath,
      updatesPath: campaignUpdatesHref(campaign.slug),
      statementPath: isPublicLiveOrEnded ? statementHref(campaign.slug, "all") : null,
      reportPath: isPublicLiveOrEnded ? campaignReportHref(campaign.slug) : null,
      supportPath,
      loginPath: `/auth/login?return_path=${encodeURIComponent(currentHubHref)}`,
    },
  }
}

/** Public meta description built strictly from public campaign fields (never update bodies). */
export function updatesHubMetaDescription(campaign: Pick<PublicCampaign, "title" | "summary">): string {
  const summary = safeTrim(campaign.summary)
  if (summary) {
    const cleaned = summary.replace(/\s+/g, " ")
    const text = `Theo dõi hành trình, lộ trình các mốc mục tiêu và nhật ký cập nhật của chiến dịch "${campaign.title}". ${cleaned}`
    return text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text
  }
  return `Theo dõi hành trình thực hiện, lộ trình các mốc mục tiêu và nhật ký cập nhật tiến độ công khai của chiến dịch "${campaign.title}" trên Give.`
}

/** Next.js Metadata builder: returns generic noindex/nofollow for invalid or non-public campaigns without leaking slug. */
export function buildUpdatesHubMetadata(campaign: PublicCampaign | null): Metadata {
  if (!campaign) {
    return {
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    }
  }

  const canonicalPath = campaignUpdatesHref(campaign.slug)
  const ogImageUrl = `/chien-dich/${encodeURIComponent(campaign.slug)}/cap-nhat/opengraph-image`
  const title = `Hành trình & Cập nhật: ${campaign.title}`
  const description = updatesHubMetaDescription(campaign)
  const rssPath = campaignUpdatesRssFeedPath(campaign.slug)
  const jsonFeedPath = campaignUpdatesJsonFeedPath(campaign.slug)
  const feedTitle = campaignUpdatesFeedTitle(campaign.title)

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
      ...(rssPath && jsonFeedPath
        ? {
            types: {
              "application/rss+xml": [{ url: rssPath, title: feedTitle }],
              "application/feed+json": [{ url: jsonFeedPath, title: feedTitle }],
            },
          }
        : {}),
    },
    openGraph: {
      type: "website",
      siteName: "Give",
      locale: "vi_VN",
      title: `${title} · Give`,
      description,
      url: canonicalPath,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: campaign.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} · Give`,
      description,
      images: [ogImageUrl],
    },
  }
}

function toCanonicalUrl(path: string, origin: string | undefined): string {
  const baseUrl = origin ? normalizeOrigin(origin) : ""
  return baseUrl ? new URL(path, `${baseUrl}/`).toString() : path
}

/** Schema.org `BreadcrumbList` JSON-LD for `/chien-dich/[slug]/cap-nhat`. */
export function buildUpdatesHubBreadcrumbJsonLd({
  origin,
  campaign,
}: {
  origin?: string
  campaign: Pick<PublicCampaign, "slug" | "title" | "type" | "category">
}) {
  const crumbs: { name: string; href: string }[] = [
    { name: "Trang chủ", href: "/" },
    { name: "Khám phá", href: "/chien-dich" },
    { name: TYPE_BREADCRUMB_NAMES[campaign.type], href: discoveryHref({ type: campaign.type }) },
    ...(campaign.category
      ? [
          {
            name: campaign.category.name,
            href: discoveryHref({ type: campaign.type, category: campaign.category.slug }),
          },
        ]
      : []),
    { name: campaign.title, href: `/chien-dich/${encodeURIComponent(campaign.slug)}` },
    { name: "Hành trình & Cập nhật", href: campaignUpdatesHref(campaign.slug) },
  ]

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: toCanonicalUrl(crumb.href, origin),
    })),
  }
}

/**
 * Schema.org `CollectionPage` + `ItemList` JSON-LD for `/chien-dich/[slug]/cap-nhat`.
 * Strictly filters to public, unlocked updates ONLY — NEVER emits locked or
 * supporter-only content.
 */
export function buildUpdatesHubCollectionJsonLd({
  origin,
  campaign,
  updates,
}: {
  origin?: string
  campaign: Pick<PublicCampaign, "slug" | "title" | "summary">
  updates: readonly ViewerCampaignUpdate[]
}) {
  const campaignUrl = toCanonicalUrl(`/chien-dich/${encodeURIComponent(campaign.slug)}`, origin)
  const pageUrl = toCanonicalUrl(campaignUpdatesHref(campaign.slug), origin)

  const publicItems = updates
    .filter(
      (u) => u.visibility === "public" && !u.locked && typeof u.published_at === "string" && u.published_at.trim()
    )
    .slice(0, MAX_JSONLD_UPDATES)

  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `Hành trình & Cập nhật: ${campaign.title} · Give`,
    description: updatesHubMetaDescription(campaign),
    url: pageUrl,
    isPartOf: {
      "@type": "WebPage",
      name: campaign.title,
      url: campaignUrl,
    },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: publicItems.length,
      itemListElement: publicItems.map((update, index) => {
        const updateUrl = toCanonicalUrl(campaignUpdateHubPermalinkPath(campaign.slug, update.id), origin)
        return {
          "@type": "ListItem",
          position: index + 1,
          url: updateUrl,
          item: {
            "@type": "Article",
            headline: safeTrim(update.title) || "Cập nhật tiến độ",
            url: updateUrl,
            ...(update.published_at ? { datePublished: update.published_at } : {}),
          },
        }
      }),
    },
  }
}
