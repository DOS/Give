import type { SupabaseClient } from "@supabase/supabase-js"

import { VIA_CONTACT_EMAIL } from "./contact"
import { callReadonlyRpc } from "./rpc-retry"

/**
 * Campaign data layer over the shared Supabase `give` schema (DDL lives in
 * DOS-Me `supabase/migrations/20261031130000_give_schema_foundation.sql`).
 *
 * Every query takes the client it runs with, so the caller decides whose
 * rights apply: `dbAs()` for an anonymous visitor, `dbAs(token)` for the
 * signed-in user under RLS. Nothing here uses the service role.
 *
 * anon and authenticated may select every campaign column except
 * `organizer_id` and `review_note` (DOS-Me
 * `20261101090000_give_campaign_read_hardening.sql`); a `select=*` on the
 * table fails. Organizers and staff read full rows through the
 * `give.managed_campaigns()` RPC instead.
 */

// The client is created without generated types, so rows come back untyped
// and are cast to the shapes below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = SupabaseClient<any, any, any>

export type CampaignType = "give" | "back"
export type FundingModel = "flexible" | "all_or_nothing"
export type CampaignStatus =
  | "draft"
  | "in_review"
  | "changes_requested"
  | "approved"
  | "live"
  | "settling"
  | "succeeded"
  | "failed"
  | "closed"
  | "suspended"
  | "cancelled"
export type VerificationStatus = "unverified" | "pending" | "verified" | "rejected"
export type OrganizerKind = "individual" | "organization"

export interface Category {
  id: string
  slug: string
  name: string
  description: string | null
  icon: string | null
  color: string | null
  applies_to: CampaignType | "both"
  sort_order: number
}

export interface DisplayOptions {
  progress_bar: boolean
  backers_count: boolean
  time_remaining: boolean
}

export interface Campaign {
  id: string
  slug: string
  type: CampaignType
  funding_model: FundingModel
  organizer_id: string
  category_id: string | null
  title: string
  summary: string | null
  story: string | null
  beneficiary_name: string | null
  beneficiary_relation: string | null
  cover_media_id: string | null
  asset: "VND"
  goal_amount: number
  min_contribution: number
  stretch_goal_amount: number | null
  display_options: DisplayOptions
  starts_at: string | null
  ends_at: string | null
  payment_window_days: number
  status: CampaignStatus
  prelaunch_public?: boolean
  review_note: string | null
  submitted_at: string | null
  approved_at: string | null
  outcome_at: string | null
  payments_stopped_at?: string | null
  created_at: string
  updated_at: string
}

export interface CampaignWithRefs extends Campaign {
  category: Pick<Category, "id" | "slug" | "name" | "icon" | "color"> | null
  cover: Pick<Media, "storage_path" | "alt"> | null
}

/** What public pages load: no organizer user id, no review note. */
export type PublicCampaign = Omit<CampaignWithRefs, "organizer_id" | "review_note">

/** What a campaign card and the home hero show of a campaign. */
export type CardCampaign = Pick<
  PublicCampaign,
  "id" | "slug" | "type" | "title" | "goal_amount" | "ends_at" | "status" | "display_options" | "cover"
> & {
  starts_at?: string | null
  prelaunch_public?: boolean
}

/**
 * A campaign as discovery and the home page list it: the card columns plus
 * the organizer's public card (display name, kind, verification), or null
 * when the lookup has no row for it or failed.
 */
export interface ListedCampaign extends CardCampaign {
  organizer: PublicOrganizer | null
}

export interface Milestone {
  id: string
  campaign_id: string
  title: string
  description: string | null
  target_amount: number
  unlock_note: string | null
  sort_order: number
}

export interface Media {
  id: string
  campaign_id: string
  kind: "image" | "youtube"
  storage_path: string | null
  youtube_id: string | null
  alt: string | null
  sort_order: number
}

export type CampaignUpdateVisibility = "public" | "backers"

/** author_id is withheld from clients: it is always the campaign's organizer or editor. */
export interface CampaignUpdate {
  id: string
  campaign_id: string
  title: string
  body: string
  visibility: CampaignUpdateVisibility
  published_at: string | null
  created_at: string
}

/**
 * Published campaign update returned by `give.list_campaign_updates_for_viewer`:
 * for `visibility = 'backers'` viewed by an unauthenticated or non-supporter
 * caller, PostgreSQL redacts `body` to `null` and sets `locked = true`.
 */
export interface ViewerCampaignUpdate {
  id: string
  campaign_id: string
  title: string
  body: string | null
  visibility: CampaignUpdateVisibility
  published_at: string | null
  created_at: string
  locked: boolean
}

export function campaignUpdateAnchor(updateId: string): string {
  return `cap-nhat-${updateId}`
}

export function campaignUpdatePath(slug: string, updateId: string): string {
  return `/chien-dich/${encodeURIComponent(slug)}#${campaignUpdateAnchor(updateId)}`
}

export interface Organizer {
  user_id: string
  kind: OrganizerKind
  legal_name: string
  display_name: string
  phone: string | null
  handle?: string | null
  bio?: string | null
  verification_status: VerificationStatus
  verified_at: string | null
  created_at: string
}

export interface PublicOrganizer {
  display_name: string
  kind: OrganizerKind
  verification_status: VerificationStatus
  handle?: string | null
}

// ---------------------------------------------------------------------------
// Status rules (mirrors give.is_public_status / give.is_editable_status and
// give.transition_campaign; the database stays the authority)
// ---------------------------------------------------------------------------

export const PUBLIC_STATUSES: readonly CampaignStatus[] = ["live", "settling", "succeeded", "failed", "closed"]
export const EDITABLE_STATUSES: readonly CampaignStatus[] = ["draft", "changes_requested"]

export function isPublicStatus(status: CampaignStatus): boolean {
  return PUBLIC_STATUSES.includes(status)
}

/**
 * Mirrors give.is_public_prelaunch (DOS-Me 20261201120000): an approved
 * campaign that opted into public pre-launch teaser visibility and whose
 * scheduled starts_at is still in the future.
 */
export function isPublicPrelaunch(
  campaign: { status: CampaignStatus; prelaunch_public?: boolean | null; starts_at?: string | null },
  now: Date = new Date()
): boolean {
  if (campaign.status !== "approved" || campaign.prelaunch_public !== true || !campaign.starts_at) return false
  const startsAt = new Date(campaign.starts_at)
  return !Number.isNaN(startsAt.getTime()) && startsAt.getTime() > now.getTime()
}

/** Mirrors give.is_public_campaign_visible: public lifecycle status OR active public pre-launch teaser. */
export function isPublicCampaignVisible(
  campaign: { status: CampaignStatus; prelaunch_public?: boolean | null; starts_at?: string | null },
  now: Date = new Date()
): boolean {
  return isPublicStatus(campaign.status) || isPublicPrelaunch(campaign, now)
}

export function isEditableStatus(status: CampaignStatus): boolean {
  return EDITABLE_STATUSES.includes(status)
}

export function organizerCanCancel(status: CampaignStatus): boolean {
  return status === "draft" || status === "in_review" || status === "changes_requested" || status === "approved"
}

/** Organizers can post updates at any stage except cancelled or suspended. */
export function canPostUpdate(status: CampaignStatus): boolean {
  return status !== "cancelled" && status !== "suspended"
}

export const STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: "Bản nháp",
  in_review: "Đang chờ duyệt",
  changes_requested: "Cần chỉnh sửa",
  approved: "Đã duyệt, chờ mở",
  live: "Đang gây quỹ",
  settling: "Đang tất toán",
  succeeded: "Thành công",
  failed: "Không đạt mục tiêu",
  closed: "Đã kết thúc",
  suspended: "Tạm dừng",
  cancelled: "Đã hủy",
}

export const TYPE_LABELS: Record<CampaignType, string> = {
  give: "Từ thiện",
  back: "Dự án",
}

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  unverified: "Chưa xác minh",
  pending: "Đang xác minh",
  verified: "Đã xác minh",
  rejected: "Bị từ chối xác minh",
}

export function fundingModelFor(type: CampaignType): FundingModel {
  return type === "give" ? "flexible" : "all_or_nothing"
}

export function categoriesFor(categories: readonly Category[], type: CampaignType): Category[] {
  return categories.filter((c) => c.applies_to === "both" || c.applies_to === type)
}

// ---------------------------------------------------------------------------
// Discovery filters
// ---------------------------------------------------------------------------

/** Which public campaigns discovery lists: live, pre-launch teasers, ended, or all. */
export type DiscoveryStatus = "live" | "prelaunch" | "ended" | "all"

/**
 * Discovery orders & verified highlight filters, as give.discover_campaigns
 * defines them (DOS-Me `20261111173000_give_discover_campaigns.sql`,
 * `20261201120000`, and `20261202120000_give_discovery_v2_filters.sql`):
 * - featured ("Nổi bật"): live first, then most supporters (backers for back
 *   campaigns), then the highest share of the goal raised;
 * - newest ("Mới nhất"): most recently approved first;
 * - ending ("Sắp kết thúc"): live by end date, soonest first, then ended
 *   ones, most recently ended first;
 * - near_goal ("Gần đạt mục tiêu"): live first, campaigns under their goal
 *   before those that reached it, then the highest share raised;
 * - ending_soon ("Sắp hết hạn"): live campaigns closing within 7 days,
 *   soonest first;
 * - almost_funded ("Sắp đạt mục tiêu"): live campaigns at 60%–<100% of goal
 *   (honest raised math, excluding other_in), highest completion ratio first;
 * - recently_audited ("Mới cập nhật sao kê"): public-status campaigns with a
 *   verified bank statement import timestamp, newest statement first.
 */
export type DiscoverySort =
  "featured" | "newest" | "ending" | "near_goal" | "ending_soon" | "almost_funded" | "recently_audited"

/** Discovery 2.0 filtering sort modes that narrow the result set. */
export type DiscoveryHighlightSort = "ending_soon" | "almost_funded" | "recently_audited"

export const DISCOVERY_STATUSES: readonly { value: DiscoveryStatus; label: string }[] = [
  { value: "live", label: "Đang gây quỹ" },
  { value: "prelaunch", label: "Sắp ra mắt" },
  { value: "ended", label: "Đã kết thúc" },
  { value: "all", label: "Tất cả" },
]

export const DISCOVERY_SORTS: readonly { value: DiscoverySort; label: string }[] = [
  { value: "featured", label: "Nổi bật" },
  { value: "newest", label: "Mới nhất" },
  { value: "ending", label: "Sắp kết thúc" },
  { value: "near_goal", label: "Gần đạt mục tiêu" },
  { value: "ending_soon", label: "Sắp hết hạn" },
  { value: "almost_funded", label: "Sắp đạt mục tiêu" },
  { value: "recently_audited", label: "Mới cập nhật sao kê" },
]

/** Quick-filter pills rendered under the /chien-dich filter bar (DOS/Give#318). */
export const DISCOVERY_HIGHLIGHT_PILLS: readonly { value: DiscoveryHighlightSort; label: string }[] = [
  { value: "ending_soon", label: "Sắp hết hạn" },
  { value: "almost_funded", label: "Sắp đạt mục tiêu" },
  { value: "recently_audited", label: "Mới cập nhật sao kê" },
]

export function isDiscoveryHighlightSort(sort: DiscoverySort): sort is DiscoveryHighlightSort {
  return sort === "ending_soon" || sort === "almost_funded" || sort === "recently_audited"
}

/** Cards per "Xem thêm" step. */
export const DISCOVERY_PAGE_SIZE = 24

/**
 * The deepest page discovery renders: page N shows the first N pages'
 * cards in one response, so this caps one request at 480 cards.
 */
export const DISCOVERY_MAX_PAGE = 20

export interface DiscoveryFilters {
  type: CampaignType | null
  category: string | null
  q: string | null
  status: DiscoveryStatus
  sort: DiscoverySort
  /** 1-based; page N shows the first N * DISCOVERY_PAGE_SIZE matches. */
  page: number
}

export const DEFAULT_DISCOVERY: DiscoveryFilters = {
  type: null,
  category: null,
  q: null,
  status: "live",
  sort: "featured",
  page: 1,
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

/**
 * Reduces a free-text search to letters, digits and single spaces, so no
 * query syntax or LIKE wildcard (`%_`) reaches the database (which escapes
 * wildcards as well). Returns null when nothing searchable is left.
 */
export function normalizeSearch(input: string): string | null {
  const cleaned = input
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim()
  return cleaned.length >= 2 ? cleaned : null
}

function oneOf<T extends string>(value: string, options: readonly { value: T }[]): T | null {
  return options.find((o) => o.value === value)?.value ?? null
}

/** A positive whole page number, at most DISCOVERY_MAX_PAGE; anything else is page 1. */
function parsePage(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) return 1
  return Math.min(Number(value), DISCOVERY_MAX_PAGE)
}

/**
 * Reads discovery's query parameters. Every invalid or unknown value falls
 * back to its default, so a hand-edited URL still shows a page.
 */
export function parseDiscoveryFilters(params: Record<string, string | string[] | undefined>): DiscoveryFilters {
  const type = firstParam(params.type)
  const category = firstParam(params.category)
  return {
    type: type === "give" || type === "back" ? type : null,
    category: /^[a-z0-9]+(-[a-z0-9]+)*$/.test(category) && category.length <= 60 ? category : null,
    q: normalizeSearch(firstParam(params.q)),
    status: oneOf(firstParam(params.status), DISCOVERY_STATUSES) ?? DEFAULT_DISCOVERY.status,
    sort: oneOf(firstParam(params.sort), DISCOVERY_SORTS) ?? DEFAULT_DISCOVERY.sort,
    page: parsePage(firstParam(params.page)),
  }
}

/** Builds a /chien-dich URL for the given filters, dropping empty and default ones. */
export function discoveryHref(filters: Partial<DiscoveryFilters>, hash?: string): string {
  const params = new URLSearchParams()
  if (filters.type) params.set("type", filters.type)
  if (filters.category) params.set("category", filters.category)
  if (filters.q) params.set("q", filters.q)
  if (filters.status && filters.status !== DEFAULT_DISCOVERY.status) params.set("status", filters.status)
  if (filters.sort && filters.sort !== DEFAULT_DISCOVERY.sort) params.set("sort", filters.sort)
  if (filters.page && filters.page > 1) params.set("page", String(filters.page))
  const query = params.toString()
  return (query ? `/chien-dich?${query}` : "/chien-dich") + (hash ? `#${hash}` : "")
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

const REFS =
  "category:categories(id, slug, name, icon, color), cover:campaign_media!campaigns_cover_media_fk(storage_path, alt)"

const CAMPAIGN_WITH_REFS = `*, ${REFS}`

/**
 * Every column anon and authenticated may select from the table: all but the
 * organizer's user id and the review note.
 */
const PUBLIC_CAMPAIGN_WITH_REFS = `id, slug, type, funding_model, category_id, title, summary, story, beneficiary_name,
  beneficiary_relation, cover_media_id, asset, goal_amount, min_contribution, stretch_goal_amount, display_options,
  starts_at, ends_at, payment_window_days, status, prelaunch_public, submitted_at, approved_at, outcome_at, created_at, updated_at,
  ${REFS}`.replace(/\s+/g, " ")

/**
 * Only what the cards show: a discovery page reads up to 480 rows, so the
 * story and other long columns stay out.
 */
const CARD_COLUMNS =
  "id, slug, type, title, goal_amount, starts_at, ends_at, status, prelaunch_public, display_options, cover:campaign_media!campaigns_cover_media_fk(storage_path, alt)"

/** Cache lifetime (seconds) for anonymous public active categories. */
export const PUBLIC_CATEGORIES_REVALIDATE_SECONDS = 300

export async function listCategories(db: Db): Promise<Category[]> {
  const { data, error } = await db
    .from("categories")
    .select("id, slug, name, description, icon, color, applies_to, sort_order")
    .eq("is_active", true)
    .order("sort_order")
  if (error) throw error
  return (data ?? []) as Category[]
}

type UnstableCacheFn = typeof import("next/cache").unstable_cache

function isServerRuntime(): boolean {
  if (typeof window !== "undefined") return false
  if (typeof process === "undefined" || process.env.NEXT_RUNTIME === "") return false
  return (
    process.env.NEXT_RUNTIME === "nodejs" ||
    process.env.NEXT_RUNTIME === "edge" ||
    typeof process.versions?.node === "string"
  )
}

async function createAnonymousPublicDb(): Promise<Db> {
  if (!isServerRuntime()) {
    throw new Error("loadCachedPublicCategories is only available on the server")
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set")
  if (!anonKey) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set")
  const { createClient } = await import("@supabase/supabase-js")
  return createClient(url, anonKey, {
    db: { schema: "give" },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

let cachedPublicCategoriesLoader: (() => Promise<Category[]>) | null = null

/**
 * Anonymous, cached (300s) active categories loader (`give.categories` where
 * `is_active = true`). Initialized lazily so client components and server-action
 * unit tests that partially mock `next/cache` can import `@/lib/campaigns` safely.
 * Rejects on DB errors so transient failures are never cached as an empty list.
 */
export async function loadCachedPublicCategories(): Promise<Category[]> {
  if (!isServerRuntime()) {
    throw new Error("loadCachedPublicCategories is only available on the server")
  }
  if (!cachedPublicCategoriesLoader) {
    const nextCache = (await import("next/cache")) as { unstable_cache?: UnstableCacheFn }
    if (typeof nextCache.unstable_cache !== "function") {
      return listCategories(await createAnonymousPublicDb())
    }
    cachedPublicCategoriesLoader = nextCache.unstable_cache(
      async () => listCategories(await createAnonymousPublicDb()),
      ["give-public-categories-v1"],
      { revalidate: PUBLIC_CATEGORIES_REVALIDATE_SECONDS }
    )
  }
  try {
    return await cachedPublicCategoriesLoader()
  } catch (cacheError) {
    // Outside a Next.js request context (e.g. unit tests without mocked next/cache),
    // unstable_cache throws "incrementalCache missing"; fall back to a direct read.
    if (cacheError instanceof Error && cacheError.message.includes("incrementalCache")) {
      return await listCategories(await createAnonymousPublicDb())
    }
    throw cacheError
  }
}

export interface CampaignPage {
  campaigns: ListedCampaign[]
  /** Every public campaign that matches the filters, not just those loaded. */
  total: number
}

/** PostgREST filters travel in the URL, so id lists go in chunks of this size. */
const IDS_PER_REQUEST = 100

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/**
 * Public campaigns for discovery and the home page. The database filters,
 * orders and counts them (give.discover_campaigns, DOS-Me
 * `20261111173000_give_discover_campaigns.sql`) and returns the first `limit`
 * ids; their card columns are then read by id, and each gets its
 * organizer's public card for the campaign cards (DESIGN.md 6, Card).
 */
export async function listPublicCampaigns(
  db: Db,
  filters: Pick<DiscoveryFilters, "type" | "category" | "q" | "status" | "sort">,
  categories: readonly Category[],
  limit = DISCOVERY_PAGE_SIZE
): Promise<CampaignPage> {
  let categoryId: string | null = null
  if (filters.category) {
    const category = categories.find((c) => c.slug === filters.category)
    if (!category) return { campaigns: [], total: 0 }
    categoryId = category.id
  }
  const { data, error } = await callReadonlyRpc(db, "discover_campaigns", {
    p_status: filters.status,
    p_type: filters.type,
    p_category_id: categoryId,
    p_search: filters.q,
    p_sort: filters.sort,
    p_limit: limit,
  })
  if (error) throw error
  const found = (data ?? []) as { campaign_id: string; total_count: number | string }[]
  // bigint may arrive as a string, depending on the PostgREST setup.
  const total = found.length > 0 ? Number(found[0].total_count) || 0 : 0
  const ids = found.map((r) => r.campaign_id)
  if (ids.length === 0) return { campaigns: [], total }

  // Run card-column reads and public organizer lookup concurrently to eliminate a 3rd sequential DB hop (DOS/Give#777).
  // `give.public_campaign_organizers` itself enforces public-campaign visibility in SQL, and any id absent from `byId`
  // (a campaign that left public view between `discover_campaigns` and `campaigns`) is dropped below so its organizer
  // is never attached or returned.
  const readCards = Promise.all(
    chunks(ids, IDS_PER_REQUEST).map((chunk) => db.from("campaigns").select(CARD_COLUMNS).in("id", chunk))
  )
  const [reads, organizers] = await Promise.all([readCards, listCampaignOrganizers(db, ids)])
  const byId = new Map<string, CardCampaign>()
  for (const rows of reads) {
    if (rows.error) throw rows.error
    for (const row of (rows.data ?? []) as unknown as CardCampaign[]) byId.set(row.id, row)
  }
  // Keep the database's order; a campaign that left public view in between is dropped.
  const campaigns = ids.flatMap((id) => byId.get(id) ?? [])
  return { campaigns: campaigns.map((c) => ({ ...c, organizer: organizers.get(c.id) ?? null })), total }
}

/** give.public_campaign_organizers reads at most this many ids per call. */
const ORGANIZERS_PER_CALL = IDS_PER_REQUEST

const CONCURRENT_ORGANIZER_CHUNKS = 5

/**
 * Public organizer cards of public campaigns, by campaign id, through
 * give.public_campaign_organizers (DOS-Me
 * `20261111120000_give_public_campaign_organizers.sql`): only the display
 * name, kind and verification, as give.public_organizer. A card without an
 * organizer line is still a working card, so a failed lookup is logged and
 * leaves every card without one instead of failing the page.
 */
export async function listCampaignOrganizers(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, PublicOrganizer>> {
  const organizers = new Map<string, PublicOrganizer>()
  const uniqueIds = [...new Set(campaignIds)]
  if (uniqueIds.length === 0) return organizers
  try {
    for (const batch of chunks(chunks(uniqueIds, ORGANIZERS_PER_CALL), CONCURRENT_ORGANIZER_CHUNKS)) {
      const pages = await Promise.all(
        batch.map(async (chunk) => {
          const { data, error } = await callReadonlyRpc(db, "public_campaign_organizers", {
            p_campaign_ids: chunk,
          })
          if (error) throw error
          return (data ?? []) as (PublicOrganizer & { campaign_id: string })[]
        })
      )
      for (const rows of pages) {
        for (const row of rows) {
          organizers.set(row.campaign_id, {
            display_name: row.display_name,
            kind: row.kind,
            verification_status: row.verification_status,
            handle: row.handle ?? null,
          })
        }
      }
    }
  } catch (error) {
    console.error("public_campaign_organizers failed; campaign cards show no organizer", error)
    return new Map()
  }
  return organizers
}

/**
 * Verified bank statement freshness timestamps for public-status campaigns,
 * by campaign id, through give.public_campaign_statement_freshness (DOS-Me
 * `20261202120000_give_discovery_v2_filters.sql`). Fail-closed: a failed
 * lookup is logged and returns an empty map so cards still render cleanly.
 */
export async function listCampaignStatementFreshness(
  db: Db,
  campaignIds: readonly string[]
): Promise<Map<string, string>> {
  const freshness = new Map<string, string>()
  const uniqueIds = [...new Set(campaignIds)]
  if (uniqueIds.length === 0) return freshness
  try {
    for (const chunk of chunks(uniqueIds, IDS_PER_REQUEST)) {
      const { data, error } = await callReadonlyRpc(db, "public_campaign_statement_freshness", {
        p_campaign_ids: chunk,
      })
      if (error) throw error
      for (const row of (data ?? []) as { campaign_id?: unknown; last_statement_at?: unknown }[]) {
        if (
          typeof row.campaign_id === "string" &&
          typeof row.last_statement_at === "string" &&
          !Number.isNaN(Date.parse(row.last_statement_at))
        ) {
          freshness.set(row.campaign_id, row.last_statement_at)
        }
      }
    }
  } catch (error) {
    console.error("public_campaign_statement_freshness failed; campaign cards omit statement date", error)
    return new Map()
  }
  return freshness
}

/**
 * A campaign by slug, as far as the client may see it: anonymous clients only
 * get public statuses, the organizer and staff also see unpublished ones.
 */
export async function getCampaignBySlug(db: Db, slug: string): Promise<PublicCampaign | null> {
  const { data, error } = await db.from("campaigns").select(PUBLIC_CAMPAIGN_WITH_REFS).eq("slug", slug).maybeSingle()
  if (error) throw error
  return data as unknown as PublicCampaign | null
}

/**
 * Full rows (organizer id and review note included) of the campaigns the
 * caller organizes, plus every campaign for staff. Filters and embeds apply
 * to the RPC result like to the table.
 */
function managedCampaigns(db: Db, campaignId?: string) {
  return db.rpc("managed_campaigns", campaignId ? { p_campaign_id: campaignId } : {})
}

/** A campaign the caller organizes or, for staff, any campaign. */
export async function getCampaignById(db: Db, id: string): Promise<CampaignWithRefs | null> {
  const { data, error } = await managedCampaigns(db, id).select(CAMPAIGN_WITH_REFS).maybeSingle()
  if (error) throw error
  return data as CampaignWithRefs | null
}

export async function listMilestones(db: Db, campaignId: string): Promise<Milestone[]> {
  const { data, error } = await db
    .from("campaign_milestones")
    .select("id, campaign_id, title, description, target_amount, unlock_note, sort_order")
    .eq("campaign_id", campaignId)
    .order("sort_order")
    .order("target_amount")
  if (error) throw error
  return (data ?? []) as Milestone[]
}

/** Published public updates (what anonymous visitors see directly under RLS). */
export async function listPublishedUpdates(db: Db, campaignId: string): Promise<CampaignUpdate[]> {
  const { data, error } = await db
    .from("campaign_updates")
    .select("id, campaign_id, title, body, visibility, published_at, created_at")
    .eq("campaign_id", campaignId)
    .eq("visibility", "public")
    .not("published_at", "is", null)
    .order("published_at", { ascending: false })
  if (error) throw error
  return (data ?? []) as CampaignUpdate[]
}

/**
 * Published campaign updates tailored to the caller's session via
 * `give.list_campaign_updates_for_viewer(uuid)` (DOS/Give#377):
 * public updates include their full body; backers-only updates include their
 * body only for verified supporters, the campaign owner, accepted co-organizer
 * editors, and Give staff, and are redacted (`body: null, locked: true`) inside
 * PostgreSQL for everyone else.
 */
export async function listViewerCampaignUpdates(db: Db, campaignId: string): Promise<ViewerCampaignUpdate[]> {
  const { data, error } = await callReadonlyRpc(db, "list_campaign_updates_for_viewer", { p_campaign_id: campaignId })
  if (error) throw error
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const visibility: CampaignUpdateVisibility = row.visibility === "backers" ? "backers" : "public"
    const locked = row.locked === true || (visibility === "backers" && typeof row.body !== "string")
    return {
      id: String(row.id),
      campaign_id: String(row.campaign_id),
      title: String(row.title),
      body: locked ? null : typeof row.body === "string" ? row.body : null,
      visibility,
      published_at: typeof row.published_at === "string" ? row.published_at : null,
      created_at: String(row.created_at),
      locked,
    }
  })
}

/** Display name, kind, verification and optional handle of a published campaign's organizer. */
export async function getPublicOrganizer(db: Db, campaignId: string): Promise<PublicOrganizer | null> {
  const { data, error } = await callReadonlyRpc(db, "public_organizer", { p_campaign_id: campaignId })
  if (error) throw error
  const row = ((data ?? []) as PublicOrganizer[])[0]
  if (!row) return null
  return {
    display_name: row.display_name,
    kind: row.kind,
    verification_status: row.verification_status,
    handle: row.handle ?? null,
  }
}

const ORGANIZER_COLUMNS =
  "user_id, kind, legal_name, display_name, phone, handle, bio, verification_status, verified_at, created_at"

export async function getOrganizer(db: Db, userId: string): Promise<Organizer | null> {
  const { data, error } = await db.from("organizers").select(ORGANIZER_COLUMNS).eq("user_id", userId).maybeSingle()
  if (error) throw error
  return data as Organizer | null
}

export async function listMyCampaigns(db: Db, userId: string): Promise<CampaignWithRefs[]> {
  const { data, error } = await managedCampaigns(db)
    .select(CAMPAIGN_WITH_REFS)
    .eq("organizer_id", userId)
    .order("created_at", { ascending: false })
  if (error) throw error
  return (data ?? []) as CampaignWithRefs[]
}

/**
 * Loads specific campaigns through `give.managed_campaigns()` by id in bounded
 * chunks, ordered newest first. Used with `give.my_campaign_roles()` so `/quan-ly/chien-dich`
 * lists the caller's owned and co-organized campaigns without pulling unrelated
 * staff-visible campaigns.
 */
export async function listManagedCampaignsByIds(db: Db, ids: readonly string[]): Promise<CampaignWithRefs[]> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return []
  const reads = await Promise.all(
    chunks(unique, IDS_PER_REQUEST).map((chunk) => managedCampaigns(db).select(CAMPAIGN_WITH_REFS).in("id", chunk))
  )
  const rows: CampaignWithRefs[] = []
  for (const read of reads) {
    if (read.error) throw read.error
    for (const row of (read.data ?? []) as CampaignWithRefs[]) rows.push(row)
  }
  return rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
}

/** Every update of a campaign the caller organizes, drafts included. */
export async function listAllUpdates(db: Db, campaignId: string): Promise<CampaignUpdate[]> {
  const { data, error } = await db
    .from("campaign_updates")
    .select("id, campaign_id, title, body, visibility, published_at, created_at")
    .eq("campaign_id", campaignId)
    .order("created_at", { ascending: false })
  if (error) throw error
  return (data ?? []) as CampaignUpdate[]
}

/** True when the signed-in caller holds one of the staff roles. */
export async function isStaff(db: Db, roles: readonly string[] = ["moderator", "admin"]): Promise<boolean> {
  const { data, error } = await db.rpc("is_admin", { p_roles: roles })
  if (error) return false
  return data === true
}

export interface ReviewItem extends CampaignWithRefs {
  organizer: Pick<Organizer, "user_id" | "kind" | "legal_name" | "display_name" | "verification_status"> | null
}

/** Campaigns waiting for review, oldest submission first (staff only under RLS). */
export async function listReviewQueue(db: Db): Promise<ReviewItem[]> {
  const { data, error } = await managedCampaigns(db)
    .select(`${CAMPAIGN_WITH_REFS}, organizer:organizers(user_id, kind, legal_name, display_name, verification_status)`)
    .eq("status", "in_review")
    .order("submitted_at", { ascending: true })
  if (error) throw error
  return (data ?? []) as ReviewItem[]
}

/**
 * Why an approved give campaign has no usable receiving account, as
 * give.campaigns_waiting_for_account reports it (DOS/Give#64).
 */
export type AccountProblem =
  "no_account" | "account_not_verified" | "account_not_owned" | "organizer_not_verified" | "name_mismatch"

export const ACCOUNT_PROBLEM_LABELS: Record<AccountProblem, string> = {
  no_account: "Không có tài khoản nhận tiền nào đang gắn.",
  account_not_verified: "Tài khoản đang gắn không còn ở trạng thái đã xác minh (có thể đã bị bộ phận tài chính khóa).",
  account_not_owned: "Tài khoản đang gắn không đứng tên người tổ chức của chiến dịch.",
  organizer_not_verified:
    "Hồ sơ người tổ chức chưa được xác minh (người tổ chức vừa đổi tên hoặc loại hồ sơ, hoặc hồ sơ bị đặt lại trạng thái xác minh).",
  name_mismatch: "Tên chủ tài khoản không còn trùng tên pháp lý của người tổ chức.",
}

export function accountProblemLabel(problem: string): string {
  return Object.hasOwn(ACCOUNT_PROBLEM_LABELS, problem)
    ? ACCOUNT_PROBLEM_LABELS[problem as AccountProblem]
    : "Tài khoản nhận tiền không dùng được."
}

export interface WaitingAdvice {
  /** The reason prefilled in the send-back form, or null when sending back would not help now. */
  sendBackReason: string | null
  /** What the moderator should know or do (instead of, or besides, sending it back), or null. */
  note: string | null
}

/**
 * What a moderator should do with an approved campaign waiting for an
 * account, from what the organizer can do after a send-back:
 * - A binding that recorded a transaction is never released before the
 *   campaign ends (money history; the swap is DOS/Give#55), so only finance
 *   re-enabling a disabled account heals it; any other problem with money
 *   history has no way forward in Give yet.
 * - An account the organizer does not own (a data defect) is released by
 *   finance or an admin once the campaign is sent back.
 * - An unverified organizer can neither verify nor bind an account until a
 *   moderator verifies the profile again, which alone may heal it (when the
 *   legal name did not change; otherwise it comes back as name_mismatch).
 * - An approved campaign may still take an account in the editor.
 * - A campaign past its end date never opens, so it is always sent back to
 *   fix its dates (the organizer resubmits once its account is usable).
 * Anything else is sent back to replace the account.
 */
export function waitingAdvice(
  row: Pick<WaitingForAccount, "account_problem" | "account_has_transactions" | "ends_at"> & {
    organizer: Pick<Organizer, "verification_status"> | null
  },
  now = new Date()
): WaitingAdvice {
  const ended = row.ends_at !== null && new Date(row.ends_at) <= now
  const problem = row.account_problem
  // The queue and the organizer row are read separately; trust the queue.
  const verified = row.organizer?.verification_status === "verified" && problem !== "organizer_not_verified"
  const money = row.account_has_transactions
  const waitFinance = money && problem === "account_not_verified"

  if (money && !waitFinance && problem !== "organizer_not_verified") {
    return {
      sendBackReason: null,
      note:
        "Tài khoản đang gắn đã nhận giao dịch (lịch sử tiền của chiến dịch, chỉ nhả được 30 ngày sau khi chiến dịch bị hủy hoặc kết thúc) nhưng không dùng được vì lý do khác, và Give chưa hỗ trợ đổi tài khoản trong trường hợp này. Hãy liên hệ quản trị viên hệ thống." +
        (ended
          ? " Chiến dịch đã quá ngày kết thúc nên sẽ không bao giờ tự mở: nếu không xử lý được tài khoản, hãy hủy chiến dịch."
          : " Nếu không thể chờ, hãy hủy chiến dịch."),
    }
  }

  // What the organizer does about the account after a send-back, if anything.
  const accountStep =
    problem === "organizer_not_verified" || waitFinance
      ? null
      : problem === "no_account"
        ? "gắn một tài khoản đã xác minh đứng tên bạn"
        : problem === "account_not_owned"
          ? "chờ đội ngũ Give nhả tài khoản không đứng tên bạn, sau đó gắn một tài khoản đã xác minh đứng tên bạn"
          : "nhả tài khoản đang gắn, gắn một tài khoản đã xác minh đứng tên pháp lý hiện tại của bạn"

  // A send-back helps only when the organizer then has something to do.
  // Staff release a foreign account whatever the organizer's state.
  const sendBack = ended || problem === "account_not_owned" || (verified && !waitFinance && problem !== "no_account")

  const notes: string[] = []
  if (!verified) {
    notes.push(
      "Hồ sơ người tổ chức chưa được xác minh, nên người tổ chức không gắn được tài khoản nào: hãy xác minh lại hồ sơ (với tên pháp lý hiện tại) ở mục Xác minh người tổ chức." +
        (problem === "organizer_not_verified"
          ? " Nếu tên pháp lý không đổi, tài khoản đang gắn dùng được trở lại."
          : problem === "no_account"
            ? " Sau đó người tổ chức gắn tài khoản trong trang sửa chiến dịch."
            : sendBack || waitFinance
              ? ""
              : " Sau đó, nếu tài khoản vẫn không dùng được, hãy yêu cầu chỉnh sửa để người tổ chức đổi tài khoản.")
    )
  }
  if (waitFinance) {
    notes.push(
      "Tài khoản đang gắn đã nhận giao dịch: đó là lịch sử tiền của chiến dịch, nên chỉ nhả được 30 ngày sau khi chiến dịch bị hủy hoặc kết thúc. Hãy liên hệ bộ phận tài chính để mở lại tài khoản nếu được; nếu không, hãy hủy chiến dịch."
    )
  }
  if (problem === "account_not_owned") {
    notes.push(
      "Tài khoản đang gắn không thuộc người tổ chức: sau khi yêu cầu chỉnh sửa, hãy nhờ bộ phận tài chính hoặc quản trị viên nhả tài khoản đó."
    )
  }

  if (!sendBack) {
    notes.push(
      verified && problem === "no_account"
        ? "Chiến dịch đã duyệt vẫn gắn được tài khoản: người tổ chức chỉ cần gắn một tài khoản đã xác minh trong trang sửa chiến dịch, rồi chiến dịch tự mở. Không cần yêu cầu chỉnh sửa."
        : problem === "organizer_not_verified" || problem === "no_account" || waitFinance
          ? "Không cần yêu cầu chỉnh sửa lúc này; khi tài khoản dùng được, chiến dịch tự mở."
          : "Chưa cần yêu cầu chỉnh sửa lúc này."
    )
    return { sendBackReason: null, note: notes.join(" ") }
  }
  if (ended) {
    notes.push(
      "Chiến dịch đã quá ngày kết thúc nên không tự mở kể cả khi có tài khoản dùng được: hãy yêu cầu chỉnh sửa ngay để người tổ chức sửa ngày."
    )
  }

  const lead = ended
    ? "Chiến dịch đã quá ngày kết thúc mà chưa mở được vì không có tài khoản nhận tiền dùng được."
    : problem === "name_mismatch"
      ? "Tên chủ tài khoản nhận tiền đang gắn không còn trùng tên pháp lý của bạn."
      : problem === "account_not_owned"
        ? "Tài khoản nhận tiền đang gắn không đứng tên bạn."
        : "Tài khoản nhận tiền đang gắn không còn dùng được."
  // Non-empty: an ended campaign fixes its dates, and any other send-back
  // has an account step (a foreign account, or a verified organizer with no
  // finance wait and a bound account).
  const steps = [ended ? "sửa ngày kết thúc" : null, accountStep].filter((x): x is string => x !== null)
  const parts = [lead, `Hãy ${steps.join(", ")} rồi gửi duyệt lại.`]
  if (!verified) parts.push("Hồ sơ người tổ chức của bạn cần được xác minh lại trước khi gắn hay dùng được tài khoản.")
  if (waitFinance) {
    parts.push(
      "Tài khoản đang gắn đã nhận giao dịch nên không nhả được: chiến dịch chỉ gửi duyệt lại được khi bộ phận tài chính mở lại tài khoản đó."
    )
  }
  if (accountStep?.startsWith("nhả"))
    parts.push(`Nếu không nhả được tài khoản, hãy liên hệ đội ngũ Give ${VIA_CONTACT_EMAIL}.`)
  if (ended) parts.push("Nếu không còn cần gây quỹ, hãy hủy chiến dịch.")
  return { sendBackReason: parts.join(" "), note: notes.length > 0 ? notes.join(" ") : null }
}

export interface WaitingForAccount extends ReviewItem {
  account_problem: string
  /** The bound account already recorded a bank transaction, so the organizer cannot release it. */
  account_has_transactions: boolean
}

export type RecoveryKind = "approved_past_end" | "suspended_before_start"

export interface RecoveryCampaign extends ReviewItem {
  recovery_kind: RecoveryKind
  /** Why the bound receiving account is unusable, or null when usable. */
  account_problem: string | null
  /** The bound account already recorded a bank transaction, so the organizer cannot release it. */
  account_has_transactions: boolean
}

/** Hydrates full review rows (with organizer) for a list of campaign ids. */
async function loadReviewItemsByIds(db: Db, ids: readonly string[]): Promise<Map<string, ReviewItem>> {
  const byId = new Map<string, ReviewItem>()
  if (ids.length === 0) return byId
  const uniqueIds = [...new Set(ids)]
  const reads = await Promise.all(
    chunks(uniqueIds, IDS_PER_REQUEST).map((chunk) =>
      managedCampaigns(db)
        .select(
          `${CAMPAIGN_WITH_REFS}, organizer:organizers(user_id, kind, legal_name, display_name, verification_status)`
        )
        .in("id", chunk)
    )
  )
  for (const read of reads) {
    if (read.error) throw read.error
    for (const campaign of (read.data ?? []) as ReviewItem[]) byId.set(campaign.id, campaign)
  }
  return byId
}

/**
 * Approved campaigns (give and, since DOS/Give#85, back) without a usable receiving account, which the
 * activation cron skips, earliest start first (moderators and admins; others
 * get none). The database picks them; the rows come from managed_campaigns.
 */
export async function listWaitingForAccount(db: Db): Promise<WaitingForAccount[]> {
  const waiting = await db.rpc("campaigns_waiting_for_account")
  if (waiting.error) throw waiting.error
  const rows = (waiting.data ?? []) as {
    campaign_id: string
    account_problem: string
    account_has_transactions: boolean
  }[]
  if (rows.length === 0) return []
  const byId = await loadReviewItemsByIds(
    db,
    rows.map((r) => r.campaign_id)
  )
  return rows.flatMap((r) => {
    const campaign = byId.get(r.campaign_id)
    return campaign
      ? [{ ...campaign, account_problem: r.account_problem, account_has_transactions: r.account_has_transactions }]
      : []
  })
}

/**
 * Pre-launch campaigns needing moderator recovery, disjoint from
 * give.campaigns_waiting_for_account (DOS/Give#77):
 * - approved_past_end: approved campaigns past ends_at with a usable account;
 * - suspended_before_start: campaigns suspended with starts_at > now() that
 *   were never live and have no contributions.
 */
export async function listCampaignsNeedingRecovery(db: Db): Promise<RecoveryCampaign[]> {
  const recovery = await db.rpc("campaigns_needing_recovery")
  if (recovery.error) throw recovery.error
  const rows = (recovery.data ?? []) as {
    campaign_id: string
    recovery_kind: RecoveryKind
    account_problem: string | null
    account_has_transactions: boolean
  }[]
  if (rows.length === 0) return []
  const byId = await loadReviewItemsByIds(
    db,
    rows.map((r) => r.campaign_id)
  )
  return rows.flatMap((r) => {
    const campaign = byId.get(r.campaign_id)
    return campaign
      ? [
          {
            ...campaign,
            recovery_kind: r.recovery_kind,
            account_problem: r.account_problem,
            account_has_transactions: r.account_has_transactions,
          },
        ]
      : []
  })
}

/**
 * What a moderator should do with a pre-launch campaign in
 * give.campaigns_needing_recovery (DOS/Give#77):
 * - approved_past_end: usable account, but ends_at already passed so the
 *   activation cron will never open it; send back so the organizer updates
 *   dates and resubmits.
 * - suspended_before_start: never live and no contributions, so a reviewer can
 *   send it to changes_requested (suspended -> changes_requested) to fix
 *   issues or replace an unusable account without cancelling. Replacing a
 *   receiving account stays owner-only (DOS/Give#264), and bindings with
 *   recorded transactions still cannot be released early (both give and back
 *   campaigns use the #55/#92 finance-approved swap).
 */
export function recoveryAdvice(
  row: Pick<RecoveryCampaign, "recovery_kind" | "type" | "account_problem" | "account_has_transactions"> & {
    organizer: Pick<Organizer, "verification_status"> | null
  }
): WaitingAdvice {
  if (row.recovery_kind === "approved_past_end") {
    return {
      note: "Chiến dịch đã quá ngày kết thúc nên hệ thống không tự mở dù tài khoản nhận tiền vẫn dùng được. Hãy yêu cầu chỉnh sửa để người tổ chức cập nhật ngày rồi gửi duyệt lại, hoặc hủy nếu không còn gây quỹ.",
      sendBackReason:
        "Chiến dịch đã quá ngày kết thúc nên chưa thể tự mở. Hãy sửa ngày kết thúc rồi gửi duyệt lại. Nếu không còn cần gây quỹ, hãy hủy chiến dịch.",
    }
  }

  const problem = row.account_problem
  if (problem === null) {
    return {
      note: "Chiến dịch đang tạm dừng trước ngày bắt đầu (chưa từng công khai và chưa có lượt ủng hộ) và tài khoản nhận tiền vẫn dùng được. Nếu cần người tổ chức sửa nội dung rồi gửi duyệt lại, hãy gửi yêu cầu chỉnh sửa bên dưới.",
      sendBackReason: "",
    }
  }

  const verified = row.organizer?.verification_status === "verified" && problem !== "organizer_not_verified"
  const money = row.account_has_transactions

  if (problem === "organizer_not_verified") {
    if (money) {
      return {
        note: "Hồ sơ người tổ chức chưa được xác minh và tài khoản đang gắn đã nhận giao dịch (lịch sử tiền của chiến dịch, không nhả sớm được): hãy xác minh lại hồ sơ ở mục Xác minh người tổ chức trước. Nếu tên pháp lý đã đổi, chủ chiến dịch cần gửi yêu cầu đổi tài khoản (bộ phận tài chính duyệt) sau khi hồ sơ được xác minh.",
        sendBackReason:
          "Chiến dịch đang tạm dừng trước ngày bắt đầu và hồ sơ người tổ chức của bạn cần được xác minh lại trước khi dùng tài khoản nhận tiền. Tài khoản đang gắn đã nhận giao dịch nên không nhả được; nếu cần đổi tài khoản sau khi hồ sơ được xác minh, hãy gửi yêu cầu đổi tài khoản trong mục Tài khoản nhận tiền để bộ phận tài chính duyệt, rồi gửi duyệt lại.",
      }
    }
    return {
      note: "Hồ sơ người tổ chức chưa được xác minh: hãy xác minh lại hồ sơ (với tên pháp lý hiện tại) ở mục Xác minh người tổ chức. Nếu cần người tổ chức chỉnh sửa hoặc gắn tài khoản mới, bạn vẫn có thể yêu cầu chỉnh sửa.",
      sendBackReason:
        "Chiến dịch đang tạm dừng trước ngày bắt đầu và hồ sơ người tổ chức của bạn cần được xác minh lại trước khi dùng tài khoản nhận tiền. Hãy kiểm tra lại thông tin và tài khoản nhận tiền rồi gửi duyệt lại.",
    }
  }

  if (money) {
    if (problem === "account_not_owned") {
      return {
        note: "Tài khoản đang gắn không thuộc người tổ chức và đã nhận giao dịch (lịch sử tiền của chiến dịch, chỉ nhả được 30 ngày sau khi chiến dịch bị hủy hoặc kết thúc), nên chủ chiến dịch không tự đổi tài khoản được. Hãy liên hệ quản trị viên hệ thống; nếu không thể xử lý, hãy hủy chiến dịch.",
        sendBackReason: null,
      }
    }
    const notes = [
      "Tài khoản đang gắn đã nhận giao dịch (lịch sử tiền của chiến dịch, không nhả sớm được). Sau khi yêu cầu chỉnh sửa, chủ chiến dịch có thể gửi yêu cầu đổi tài khoản (bộ phận tài chính duyệt) trong mục Tài khoản nhận tiền.",
    ]
    const parts = [
      "Chiến dịch đang tạm dừng trước ngày bắt đầu và tài khoản nhận tiền đang gắn không còn dùng được. Vì tài khoản đã nhận giao dịch nên không nhả được, hãy gửi yêu cầu đổi tài khoản trong mục Tài khoản nhận tiền của chiến dịch để bộ phận tài chính duyệt, rồi gửi duyệt lại.",
    ]
    if (!verified) {
      notes.unshift(
        "Hồ sơ người tổ chức chưa được xác minh: hãy xác minh lại hồ sơ (với tên pháp lý hiện tại) ở mục Xác minh người tổ chức trước để chủ chiến dịch có thể gửi yêu cầu đổi tài khoản."
      )
      parts.push("Hồ sơ người tổ chức của bạn cần được xác minh lại trước khi gửi yêu cầu đổi tài khoản.")
    }
    return {
      note: notes.join(" "),
      sendBackReason: parts.join(" "),
    }
  }

  const notes: string[] = []
  if (!verified) {
    notes.push(
      "Hồ sơ người tổ chức chưa được xác minh: hãy xác minh lại hồ sơ (với tên pháp lý hiện tại) ở mục Xác minh người tổ chức để chủ chiến dịch có thể gắn tài khoản mới."
    )
  }
  if (problem === "account_not_owned") {
    notes.push(
      "Tài khoản đang gắn không thuộc người tổ chức: sau khi yêu cầu chỉnh sửa, hãy nhờ bộ phận tài chính hoặc quản trị viên nhả tài khoản đó."
    )
  }

  const lead =
    problem === "no_account"
      ? "Chiến dịch đang tạm dừng trước ngày bắt đầu và chưa có tài khoản nhận tiền dùng được."
      : problem === "name_mismatch"
        ? "Tên chủ tài khoản nhận tiền đang gắn không còn trùng tên pháp lý của bạn."
        : problem === "account_not_owned"
          ? "Tài khoản nhận tiền đang gắn không đứng tên bạn."
          : "Tài khoản nhận tiền đang gắn không còn dùng được."
  const step =
    problem === "no_account"
      ? "gắn một tài khoản đã xác minh đứng tên bạn"
      : problem === "account_not_owned"
        ? "chờ đội ngũ Give nhả tài khoản không đứng tên bạn, sau đó gắn một tài khoản đã xác minh đứng tên bạn"
        : "nhả tài khoản đang gắn, gắn một tài khoản đã xác minh đứng tên pháp lý hiện tại của bạn"

  const parts = [lead, `Hãy ${step} rồi gửi duyệt lại.`]
  if (!verified) parts.push("Hồ sơ người tổ chức của bạn cần được xác minh lại trước khi gắn hay dùng được tài khoản.")
  if (step.startsWith("nhả")) parts.push(`Nếu không nhả được tài khoản, hãy liên hệ đội ngũ Give ${VIA_CONTACT_EMAIL}.`)

  return { sendBackReason: parts.join(" "), note: notes.length > 0 ? notes.join(" ") : null }
}

/**
 * Organizers who are not verified, actionable (`pending` / `unverified`)
 * oldest-first ahead of `rejected` so rejected profiles never starve fresh
 * organizers, using `rejected` only to fill remaining slots up to `limit`
 * (staff only under RLS).
 */
export async function listOrganizersToVerify(db: Db, limit = 50): Promise<Organizer[]> {
  if (limit <= 0) return []
  const actionable = await db
    .from("organizers")
    .select(ORGANIZER_COLUMNS)
    .in("verification_status", ["pending", "unverified"])
    .order("created_at", { ascending: true })
    .order("user_id", { ascending: true })
    .limit(limit)
  if (actionable.error) throw actionable.error
  const pendingRows = (actionable.data ?? []) as Organizer[]
  const remaining = limit - pendingRows.length
  if (remaining <= 0) return pendingRows.slice(0, limit)

  const rejected = await db
    .from("organizers")
    .select(ORGANIZER_COLUMNS)
    .eq("verification_status", "rejected")
    .order("created_at", { ascending: true })
    .order("user_id", { ascending: true })
    .limit(remaining)
  if (rejected.error) throw rejected.error
  const seen = new Set(pendingRows.map((o) => o.user_id))
  const rejectedRows = ((rejected.data ?? []) as Organizer[]).filter((o) => !seen.has(o.user_id))
  return [...pendingRows, ...rejectedRows].slice(0, limit)
}
