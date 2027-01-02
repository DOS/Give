import type { Db } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { formatDate, formatDateTime } from "./format"
import { INVISIBLE_CHARS_RE } from "./pii-guard"
import { normalizePersonName } from "./receiving-accounts"
import { transactionSourceLabel, type MatchCandidate, type PaidBreakdown, type UnmatchedRow } from "./reconciliation"
import { inboundExplanationLabel } from "./statement"
import {
  buildSmartUnmatchedSuggestions,
  SMART_MATCH_REASON_LABELS,
  type SmartMatchReason,
  type SmartMatchSuggestion,
} from "./unmatched-assistant"

/**
 * Organizer Unmatched Reconciliation Workbench 2.0 data, Reconciliation Health
 * KPIs, deterministic server-side candidate ranking, URL-driven filters, and
 * zero-PII formula-safe audit CSV helpers (DOS/Give#419).
 *
 * Security, privacy, and money invariants:
 * - Reads exclusively through the caller-authenticated `dbAs(session.accessToken)`
 *   client under RLS with explicit column lists (zero `*`, zero `dbService()`).
 * - Preserves `#199` own-contribution exclusion (via `listMatchCandidates`) and
 *   `#119`/`#148` `ownerMismatchNotice` blocking; manual organizer confirmation
 *   remains mandatory (zero auto-matching).
 * - Preserves `#196` private return-reason confidentiality: organizer views and
 *   exports never select or display `inbound_explanation_returns.reason`.
 * - Audit CSV exports never select or emit raw bank account numbers, raw
 *   `counterparty_name`, raw `counterparty_account_masked`, raw transfer memos
 *   (`description`), or donor PII (suggestions emit only opaque `GV...` codes).
 * - Bounded deterministic pagination (`PGRST103`-safe, deduped by `id`, exact
 *   1-row lookahead truncation detection up to `UNMATCHED_WORKBENCH_MAX_ROWS`).
 */

export const UNMATCHED_WORKBENCH_MAX_ROWS = 5_000
export const UNMATCHED_WORKBENCH_PAGE_SIZE = 500
export const UNMATCHED_UI_PAGE_LIMIT = 100
export const UNMATCHED_MAX_SUGGESTIONS_PER_TX = 3
export const UNMATCHED_QUERY_MAX_LENGTH = 100

export const UNMATCHED_FILTERS = ["all", "suggested", "after_close", "returned"] as const
export type UnmatchedFilter = (typeof UNMATCHED_FILTERS)[number]

export const UNMATCHED_SORTS = ["newest", "oldest", "amount_desc"] as const
export type UnmatchedSort = (typeof UNMATCHED_SORTS)[number]

export const UNMATCHED_FILTER_LABELS: Record<UnmatchedFilter, string> = {
  all: "Tất cả giao dịch",
  suggested: "Có gợi ý khớp cao",
  after_close: "Tiền vào sau khi đóng",
  returned: "Giải trình bị đưa về",
}

export const UNMATCHED_SORT_LABELS: Record<UnmatchedSort, string> = {
  newest: "Mới nhất",
  oldest: "Cũ nhất",
  amount_desc: "Số tiền lớn nhất",
}

export interface UnmatchedWorkbenchFilters {
  filter: UnmatchedFilter
  q: string
  sort: UnmatchedSort
}

export type CandidateMatchReason =
  SmartMatchReason | "code_hint" | "counterparty_name_match" | "memo_name_match" | "name_tokens_match"

export type CandidateConfidence = "high" | "medium" | "low"

export const CANDIDATE_REASON_LABELS: Record<CandidateMatchReason, string> = {
  ...SMART_MATCH_REASON_LABELS,
  exact_code: "Trùng mã ủng hộ trong nội dung",
  code_hint: "Gần khớp mã ủng hộ",
  exact_amount: "Đúng số tiền chờ khớp",
  counterparty_name_match: "Trùng tên người chuyển",
  memo_name_match: "Tên xuất hiện trong nội dung",
  name_tokens_match: "Trùng nhiều từ tên",
  date_close: "Gần ngày tạo lượt ủng hộ",
  date_week: "Trong vòng 7 ngày tạo lượt ủng hộ",
}

export const CANDIDATE_CONFIDENCE_LABELS: Record<CandidateConfidence, string> = {
  high: "Gợi ý khớp cao",
  medium: "Khả năng trung bình",
  low: "Khả năng thấp",
}

export interface RankedCandidate {
  candidate: MatchCandidate
  score: number
  confidence: CandidateConfidence
  reasons: CandidateMatchReason[]
  exactAmount: boolean
  timeDiffMs: number
  repairedFromToken?: string | null
}

export interface UnmatchedWorkbenchItem {
  tx: UnmatchedRow
  matchBlocked: string | null
  suggestions: RankedCandidate[]
  topConfidence: CandidateConfidence | null
}

/**
 * Explicit columns for the organizer UI workbench.
 * Never selects raw bank account numbers (`account_number` / `counterparty_account`).
 */
const WORKBENCH_UNMATCHED_COLUMNS =
  "id, campaign_id, receiving_account_id, provider_tx_id, asset, amount, booked_at, booked_date_only, description, " +
  "counterparty_name, counterparty_account_masked, source, after_close"

/**
 * Zero-PII minimal columns for the owner-only audit CSV export:
 * omits `description`, `counterparty_name`, and `counterparty_account_masked` at
 * the query layer so raw memos and counterparty PII cannot enter the export path.
 */
const EXPORT_UNMATCHED_COLUMNS =
  "id, campaign_id, receiving_account_id, provider_tx_id, asset, amount, booked_at, booked_date_only, source, after_close"

const WORKBENCH_UNMATCHED_EMBEDS =
  "transaction_matches(bank_transaction_id), own_in:own_account_transfers!in_transaction_id(id), " +
  "returned_transfers!bank_transaction_id(bank_transaction_id), " +
  "account:receiving_accounts!receiving_account_id(owner_user_id), " +
  "binding:account_bindings!binding_id(receiving_account_id)"

type ReturnRef = { returned_at: string }
type ExplanationEmbed = { kind: string; returned?: ReturnRef | ReturnRef[] | null }
type UnmatchedReadRow = Omit<
  UnmatchedRow,
  | "account_owner_id"
  | "binding_account_id"
  | "returned_explanation"
  | "description"
  | "counterparty_name"
  | "counterparty_account_masked"
> & {
  description?: string | null
  counterparty_name?: string | null
  counterparty_account_masked?: string | null
  transaction_matches?: unknown
  inbound_explanations?: unknown
  explanation?: ExplanationEmbed | ExplanationEmbed[] | null
  own_in?: unknown
  returned_transfers?: unknown
  account?: { owner_user_id: string } | { owner_user_id: string }[] | null
  binding?: { receiving_account_id: string } | { receiving_account_id: string }[] | null
}

function one<T>(value: T | T[] | null | undefined): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null
}

function safeNonNegativeAmount(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

function isVndAsset(asset: string | null | undefined): boolean {
  return typeof asset === "string" && asset.trim().toUpperCase() === "VND"
}

function normalizePositiveInt(value: number | undefined, fallback: number, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  const floored = Math.max(1, Math.trunc(value))
  return max !== undefined ? Math.min(max, floored) : floored
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function isUnmatchedFilter(value: string): value is UnmatchedFilter {
  return (UNMATCHED_FILTERS as readonly string[]).includes(value)
}

function isUnmatchedSort(value: string): value is UnmatchedSort {
  return (UNMATCHED_SORTS as readonly string[]).includes(value)
}

// ---------------------------------------------------------------------------
// URL-driven Filters, Search & Sort
// ---------------------------------------------------------------------------

function normalizeUnmatchedQuery(raw: string): string {
  return Array.from(raw.replace(INVISIBLE_CHARS_RE, "").trim()).slice(0, UNMATCHED_QUERY_MAX_LENGTH).join("").trim()
}

/** Validates and normalizes workbench query params strictly against allowlists. */
export function parseUnmatchedWorkbenchFilters(
  params: Record<string, string | string[] | undefined>
): UnmatchedWorkbenchFilters {
  const rawFilter = firstParam(params.filter)
  const rawSort = firstParam(params.sort)
  const rawQ = normalizeUnmatchedQuery(firstParam(params.q))

  return {
    filter: isUnmatchedFilter(rawFilter) ? rawFilter : "all",
    q: rawQ,
    sort: isUnmatchedSort(rawSort) ? rawSort : "newest",
  }
}

export function countActiveUnmatchedFilters(filters: UnmatchedWorkbenchFilters): number {
  let count = 0
  if (filters.filter !== "all") count += 1
  if (normalizeUnmatchedQuery(filters.q) !== "") count += 1
  if (filters.sort !== "newest") count += 1
  return count
}

export function hasActiveUnmatchedFilters(filters: UnmatchedWorkbenchFilters): boolean {
  return countActiveUnmatchedFilters(filters) > 0
}

function buildWorkbenchQuery(
  filters: Partial<UnmatchedWorkbenchFilters>,
  { includeQuery = true }: { includeQuery?: boolean } = {}
): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.filter && isUnmatchedFilter(filters.filter) && filters.filter !== "all") {
    params.set("filter", filters.filter)
  }
  if (includeQuery && typeof filters.q === "string") {
    const trimmed = normalizeUnmatchedQuery(filters.q)
    if (trimmed) params.set("q", trimmed)
  }
  if (filters.sort && isUnmatchedSort(filters.sort) && filters.sort !== "newest") {
    params.set("sort", filters.sort)
  }
  return params
}

/** Builds a canonical `/quan-ly/chien-dich/[id]/chua-khop` URL omitting default params. */
export function unmatchedWorkbenchHref(campaignId: string, filters: Partial<UnmatchedWorkbenchFilters> = {}): string {
  const query = buildWorkbenchQuery(filters, { includeQuery: true }).toString()
  return `/quan-ly/chien-dich/${campaignId}/chua-khop${query ? `?${query}` : ""}`
}

/**
 * Builds a `/quan-ly/chien-dich/[id]/chua-khop/export` URL preserving structured
 * `filter` and `sort` params. Free-text `q` is intentionally excluded so search
 * terms containing counterparty names or memo fragments never enter export URLs
 * or audit filenames.
 */
export function unmatchedExportHref(campaignId: string, filters: Partial<UnmatchedWorkbenchFilters> = {}): string {
  const query = buildWorkbenchQuery(filters, { includeQuery: false }).toString()
  return `/quan-ly/chien-dich/${campaignId}/chua-khop/export${query ? `?${query}` : ""}`
}

/** Safe ASCII `Content-Disposition` filename restricted to `[a-z0-9-]`. */
export function unmatchedExportFilename(
  campaign: { slug?: string | null; id: string },
  filters: Partial<Pick<UnmatchedWorkbenchFilters, "filter">> = {}
): string {
  const baseSlug = csvFilenameSlug(campaign.slug || campaign.id, "chua-khop")
  const parts = ["giao-dich-chua-khop", baseSlug]
  if (filters.filter && isUnmatchedFilter(filters.filter) && filters.filter !== "all") {
    parts.push(filters.filter.replace(/_/g, "-"))
  }
  return `${csvFilenameSlug(parts.join("-"), "giao-dich-chua-khop")}.csv`
}

// ---------------------------------------------------------------------------
// Deterministic Candidate Ranking (Delegated to Smart Unmatched Engine)
// ---------------------------------------------------------------------------

function containsWholePhrase(haystack: string, phrase: string): boolean {
  return haystack !== "" && phrase !== "" && ` ${haystack} `.includes(` ${phrase} `)
}

function countMatchedTokens(haystackWords: ReadonlySet<string>, candidateTokens: readonly string[]): number {
  let matched = 0
  for (const token of candidateTokens) {
    if (haystackWords.has(token)) matched += 1
  }
  return matched
}

/**
 * Preserves granular legacy workbench name-match labels (`counterparty_name_match`,
 * `memo_name_match`, `name_tokens_match`) when mapping the Smart Engine's `name_match`
 * reason onto `RankedCandidate`.
 */
function classifyNameMatchReason(
  tx: Pick<UnmatchedRow, "counterparty_name" | "description">,
  candidate: Pick<MatchCandidate, "public_name" | "guest_name">
): "counterparty_name_match" | "memo_name_match" | "name_tokens_match" | "name_match" {
  const rawName = candidate.public_name ?? candidate.guest_name
  if (!rawName) return "name_match"

  const candNorm = normalizePersonName(rawName)
  if (candNorm.length < 4) return "name_match"

  const candTokens = [...new Set(candNorm.split(" ").filter((t) => t.length >= 2))]
  if (candTokens.length === 0) return "name_match"

  const counterpartyNorm = normalizePersonName(tx.counterparty_name)
  const counterpartyWords = new Set(counterpartyNorm ? counterpartyNorm.split(" ") : [])
  const descNorm = normalizePersonName(tx.description)
  const descWords = new Set(descNorm ? descNorm.split(" ") : [])

  const eligibleFullPhrase = candTokens.length >= 2 || candNorm.length >= 5
  const counterpartyMatchesAll =
    candTokens.length >= 2 && countMatchedTokens(counterpartyWords, candTokens) === candTokens.length
  const descMatchesAll = candTokens.length >= 2 && countMatchedTokens(descWords, candTokens) === candTokens.length

  if (eligibleFullPhrase && (containsWholePhrase(counterpartyNorm, candNorm) || counterpartyMatchesAll)) {
    return "counterparty_name_match"
  }
  if (eligibleFullPhrase && (containsWholePhrase(descNorm, candNorm) || descMatchesAll)) {
    return "memo_name_match"
  }
  if (candTokens.length >= 2) {
    const overlapCounterparty = countMatchedTokens(counterpartyWords, candTokens)
    const overlapDesc = countMatchedTokens(descWords, candTokens)
    const bestOverlap = Math.max(overlapCounterparty, overlapDesc)
    if (bestOverlap >= 2 && bestOverlap * 2 >= candTokens.length) {
      return "name_tokens_match"
    }
  }

  return "name_match"
}

function mapSmartSuggestion(
  tx: Pick<UnmatchedRow, "counterparty_name" | "description">,
  suggestion: SmartMatchSuggestion<MatchCandidate>
): RankedCandidate {
  const reasons: CandidateMatchReason[] = suggestion.reasons.map((reason) => {
    if (reason === "name_match") return classifyNameMatchReason(tx, suggestion.candidate)
    return reason
  })
  return {
    candidate: suggestion.candidate,
    score: suggestion.score,
    confidence: suggestion.confidence,
    reasons,
    exactAmount: suggestion.exactAmount,
    timeDiffMs: suggestion.timeDiffMs,
    repairedFromToken: suggestion.repairedFromToken,
  }
}

type RankableTxFields = "amount" | "booked_at" | "booked_date_only" | "description" | "counterparty_name"
type RankableTransaction = Pick<UnmatchedRow, RankableTxFields> & Partial<Pick<UnmatchedRow, "id" | "asset">>

/**
 * Deterministically ranks match candidates for one unmatched incoming bank
 * transfer by delegating to the Give v34 Smart Unmatched Engine
 * (`buildSmartUnmatchedSuggestions`). Pure, explainable, and strictly read-only
 * (manual organizer confirmation remains mandatory).
 */
export function rankCandidatesForTransaction(
  tx: RankableTransaction,
  candidates: readonly MatchCandidate[],
  { maxResults = UNMATCHED_MAX_SUGGESTIONS_PER_TX }: { maxResults?: number } = {}
): RankedCandidate[] {
  const cap = normalizePositiveInt(maxResults, UNMATCHED_MAX_SUGGESTIONS_PER_TX)
  if (candidates.length === 0) return []

  const singleTx = {
    id: tx.id ?? "__single__",
    asset: tx.asset ?? "VND",
    amount: tx.amount,
    booked_at: tx.booked_at,
    booked_date_only: tx.booked_date_only,
    description: tx.description,
    counterparty_name: tx.counterparty_name,
  }
  const result = buildSmartUnmatchedSuggestions([singleTx], candidates, { maxSuggestionsPerTx: cap })

  const item = result.items[0]
  if (!item) return []
  return item.suggestions.map((suggestion) => mapSmartSuggestion(tx, suggestion))
}

/**
 * Enriches unmatched transactions with owner-mismatch status (`#119`/`#148`)
 * and deterministic ranked suggestions from the Give v34 Smart Unmatched Engine
 * (`buildSmartUnmatchedSuggestions`). Evaluates the full batch in one pass so
 * split-cluster detection, KPI health counts, and zero-PII audit CSV exports
 * stay 100% consistent with the Smart Reconciliation Assistant UI. Blocked
 * transactions never receive actionable match suggestions.
 */
export function buildUnmatchedWorkbenchItems({
  transactions,
  candidates,
  organizerId,
  viewerId,
}: {
  transactions: readonly UnmatchedRow[]
  candidates: readonly MatchCandidate[]
  organizerId: string
  viewerId: string
}): UnmatchedWorkbenchItem[] {
  if (transactions.length === 0) return []

  const result = buildSmartUnmatchedSuggestions(transactions, candidates, {
    organizerId,
    viewerId,
    maxSuggestionsPerTx: UNMATCHED_MAX_SUGGESTIONS_PER_TX,
  })

  return result.items.map((item) => ({
    tx: item.tx,
    matchBlocked: item.matchBlocked,
    suggestions: item.suggestions.map((suggestion) => mapSmartSuggestion(item.tx, suggestion)),
    topConfidence: item.topConfidence,
  }))
}

// ---------------------------------------------------------------------------
// Filtering & Sorting
// ---------------------------------------------------------------------------

function matchesSearchQuery(item: UnmatchedWorkbenchItem, rawQuery: string): boolean {
  const q = normalizeUnmatchedQuery(rawQuery)
  if (!q) return true

  const qLower = q.toLowerCase()
  const qNorm = normalizePersonName(q)
  const qDigits = q.replace(/[^0-9]/g, "")
  const { tx, suggestions } = item

  if (tx.id.toLowerCase().includes(qLower)) return true
  if (tx.provider_tx_id.toLowerCase().includes(qLower)) return true
  if (tx.counterparty_account_masked?.toLowerCase().includes(qLower)) return true
  if (qDigits.length >= 3 && String(safeNonNegativeAmount(tx.amount)).includes(qDigits)) return true

  if (qNorm !== "") {
    if (normalizePersonName(tx.counterparty_name).includes(qNorm)) return true
    if (normalizePersonName(tx.description).includes(qNorm)) return true
    for (const s of suggestions) {
      if (s.candidate.reference_code.toUpperCase().includes(qNorm)) return true
      const candName = s.candidate.public_name ?? s.candidate.guest_name
      if (candName && normalizePersonName(candName).includes(qNorm)) return true
    }
  }

  return false
}

/** Filters and sorts enriched unmatched workbench items deterministically. */
export function filterAndSortUnmatchedItems(
  items: readonly UnmatchedWorkbenchItem[],
  filters: UnmatchedWorkbenchFilters
): UnmatchedWorkbenchItem[] {
  const filtered = items.filter((item) => {
    if (filters.filter === "suggested") {
      if (item.matchBlocked !== null || item.topConfidence !== "high") return false
    } else if (filters.filter === "after_close") {
      if (!item.tx.after_close) return false
    } else if (filters.filter === "returned") {
      if (item.tx.returned_explanation === null) return false
    }
    return matchesSearchQuery(item, filters.q)
  })

  return filtered.sort((a, b) => {
    const aTime = Date.parse(a.tx.booked_at)
    const bTime = Date.parse(b.tx.booked_at)
    const safeATime = Number.isFinite(aTime) ? aTime : 0
    const safeBTime = Number.isFinite(bTime) ? bTime : 0

    if (filters.sort === "oldest") {
      return safeATime - safeBTime || a.tx.id.localeCompare(b.tx.id)
    }
    if (filters.sort === "amount_desc") {
      return b.tx.amount - a.tx.amount || safeBTime - safeATime || b.tx.id.localeCompare(a.tx.id)
    }
    return safeBTime - safeATime || b.tx.id.localeCompare(a.tx.id)
  })
}

// ---------------------------------------------------------------------------
// Reconciliation Health KPI Computation
// ---------------------------------------------------------------------------

export interface UnmatchedHealthSummary {
  unmatchedCount: number
  unmatchedAmountVnd: number
  suggestedReadyCount: number
  suggestedReadyAmountVnd: number
  afterCloseCount: number
  afterCloseAmountVnd: number
  returnedCount: number
  returnedAmountVnd: number
  blockedCount: number
  isTruncated: boolean
  maxRows: number
  totalsSource: "ledger" | "computed"
}

export function computeUnmatchedHealth({
  items,
  breakdown = null,
  isTruncated = false,
  maxRows = UNMATCHED_WORKBENCH_MAX_ROWS,
}: {
  items: readonly UnmatchedWorkbenchItem[]
  breakdown?: PaidBreakdown | null
  isTruncated?: boolean
  maxRows?: number
}): UnmatchedHealthSummary {
  let computedAmountVnd = 0
  let suggestedReadyCount = 0
  let suggestedReadyAmountVnd = 0
  let afterCloseCount = 0
  let afterCloseAmountVnd = 0
  let returnedCount = 0
  let returnedAmountVnd = 0
  let blockedCount = 0

  for (const item of items) {
    const vnd = isVndAsset(item.tx.asset) ? safeNonNegativeAmount(item.tx.amount) : 0
    computedAmountVnd += vnd

    if (item.matchBlocked !== null) {
      blockedCount += 1
    } else if (item.topConfidence === "high") {
      suggestedReadyCount += 1
      suggestedReadyAmountVnd += vnd
    }

    if (item.tx.after_close) {
      afterCloseCount += 1
      afterCloseAmountVnd += vnd
    }

    if (item.tx.returned_explanation !== null) {
      returnedCount += 1
      returnedAmountVnd += vnd
    }
  }

  const hasLedgerBreakdown = breakdown !== null && Number.isFinite(breakdown.unmatched)

  return {
    unmatchedCount: items.length,
    unmatchedAmountVnd: hasLedgerBreakdown ? safeNonNegativeAmount(breakdown.unmatched) : computedAmountVnd,
    suggestedReadyCount,
    suggestedReadyAmountVnd,
    afterCloseCount,
    afterCloseAmountVnd,
    returnedCount,
    returnedAmountVnd,
    blockedCount,
    isTruncated,
    maxRows: normalizePositiveInt(maxRows, UNMATCHED_WORKBENCH_MAX_ROWS),
    totalsSource: hasLedgerBreakdown ? "ledger" : "computed",
  }
}

// ---------------------------------------------------------------------------
// Bounded Deterministic Paginated Loader (caller-scoped dbAs only)
// ---------------------------------------------------------------------------

export interface PaginatedUnmatchedOptions {
  pageSize?: number
  maxRows?: number
  /** Omit `description`, `counterparty_name`, and `counterparty_account_masked` for zero-PII export. */
  exportMinimal?: boolean
}

export interface PaginatedUnmatchedResult {
  transactions: UnmatchedRow[]
  isTruncated: boolean
}

async function paginateUnmatchedBranch(
  db: Db,
  campaignId: string,
  {
    explanationEmbed,
    neverExplained,
    columns,
    exportMinimal,
    pageSize,
    maxRows,
  }: {
    explanationEmbed: string
    neverExplained: boolean
    columns: string
    exportMinimal: boolean
    pageSize: number
    maxRows: number
  }
): Promise<{ rows: UnmatchedRow[]; isTruncated: boolean }> {
  const select = `${columns}, ${WORKBENCH_UNMATCHED_EMBEDS}, ${explanationEmbed}`
  const rows: UnmatchedRow[] = []
  const seenIds = new Set<string>()
  let hitCap = false
  let overflowed = false

  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1
    const expected = to - from + 1
    let query = db
      .from("bank_transactions")
      .select(select)
      .eq("direction", "in")
      .eq("campaign_id", campaignId)
      .is("transaction_matches", null)
      .is("own_in", null)
      .is("returned_transfers", null)
    if (neverExplained) query = query.is("inbound_explanations", null)
    const { data, error } = await query
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to)

    if (error?.code === "PGRST103") {
      hitCap = false
      break
    }
    if (error) throw error

    const page = (data ?? []) as unknown as UnmatchedReadRow[]
    for (const {
      transaction_matches: _match,
      inbound_explanations: _exp,
      explanation,
      own_in: _own,
      returned_transfers: _ret,
      account,
      binding,
      ...tx
    } of page) {
      if (typeof tx.id !== "string" || !tx.id || seenIds.has(tx.id)) continue
      if (rows.length >= maxRows) {
        overflowed = true
        break
      }
      seenIds.add(tx.id)
      const e = one(explanation)
      const r = one(e?.returned)
      rows.push({
        id: tx.id,
        campaign_id: tx.campaign_id,
        receiving_account_id: tx.receiving_account_id,
        provider_tx_id: tx.provider_tx_id,
        asset: tx.asset,
        amount: safeNonNegativeAmount(tx.amount),
        booked_at: tx.booked_at,
        booked_date_only: Boolean(tx.booked_date_only),
        description: exportMinimal ? null : (tx.description ?? null),
        counterparty_name: exportMinimal ? null : (tx.counterparty_name ?? null),
        counterparty_account_masked: exportMinimal ? null : (tx.counterparty_account_masked ?? null),
        source: tx.source,
        after_close: Boolean(tx.after_close),
        account_owner_id: one(account)?.owner_user_id ?? null,
        binding_account_id: one(binding)?.receiving_account_id ?? null,
        // Private admin return reason is intentionally never selected or surfaced to organizers (#196).
        returned_explanation: e && r ? { kind: e.kind, reason: "", returned_at: r.returned_at } : null,
      })
    }

    if (overflowed || page.length < expected) {
      hitCap = overflowed
      break
    }
    if (from + page.length >= maxRows) {
      hitCap = true
      break
    }
  }

  let isTruncated = overflowed
  if (hitCap && !isTruncated) {
    let probe = db
      .from("bank_transactions")
      .select(`id, ${WORKBENCH_UNMATCHED_EMBEDS}, ${explanationEmbed}`)
      .eq("direction", "in")
      .eq("campaign_id", campaignId)
      .is("transaction_matches", null)
      .is("own_in", null)
      .is("returned_transfers", null)
    if (neverExplained) probe = probe.is("inbound_explanations", null)
    const { data, error } = await probe
      .order("booked_at", { ascending: false })
      .order("id", { ascending: false })
      .range(maxRows, maxRows)

    if (error && error.code !== "PGRST103") throw error
    isTruncated = !error && Array.isArray(data) && data.length > 0
  }

  return { rows, isTruncated }
}

/**
 * Deterministically paginates unmatched incoming transactions for a campaign
 * across the two disjoint PostgREST sets (never-explained and admin-returned
 * explanations per `#196`), `PGRST103`-safe, deduped by `id`, up to `maxRows`
 * with exact lookahead truncation detection.
 */
export async function listUnmatchedPaginated(
  db: Db,
  campaignId: string,
  options: PaginatedUnmatchedOptions = {}
): Promise<PaginatedUnmatchedResult> {
  const pageSize = normalizePositiveInt(options.pageSize, UNMATCHED_WORKBENCH_PAGE_SIZE, UNMATCHED_WORKBENCH_PAGE_SIZE)
  const maxRows = normalizePositiveInt(options.maxRows, UNMATCHED_WORKBENCH_MAX_ROWS)
  const exportMinimal = Boolean(options.exportMinimal)
  const columns = exportMinimal ? EXPORT_UNMATCHED_COLUMNS : WORKBENCH_UNMATCHED_COLUMNS

  const [open, returned] = await Promise.all([
    paginateUnmatchedBranch(db, campaignId, {
      explanationEmbed: "inbound_explanations(bank_transaction_id)",
      neverExplained: true,
      columns,
      exportMinimal,
      pageSize,
      maxRows,
    }),
    paginateUnmatchedBranch(db, campaignId, {
      explanationEmbed:
        "explanation:inbound_explanations!inner(kind, returned:inbound_explanation_returns!inner(returned_at))",
      neverExplained: false,
      columns,
      exportMinimal,
      pageSize,
      maxRows,
    }),
  ])

  const deduped = new Map<string, UnmatchedRow>()
  for (const row of open.rows) deduped.set(row.id, row)
  for (const row of returned.rows) deduped.set(row.id, row)

  const safeTime = (iso: string) => {
    const ms = Date.parse(iso)
    return Number.isFinite(ms) ? ms : 0
  }
  const merged = [...deduped.values()].sort(
    (a, b) => safeTime(b.booked_at) - safeTime(a.booked_at) || b.id.localeCompare(a.id)
  )

  const isTruncated = open.isTruncated || returned.isTruncated || merged.length > maxRows
  return {
    transactions: merged.slice(0, maxRows),
    isTruncated,
  }
}

// ---------------------------------------------------------------------------
// Owner-Only Zero-PII Audit CSV Builder (UTF-8 BOM + RFC-4180 + DDE-safe)
// ---------------------------------------------------------------------------

export const UNMATCHED_AUDIT_CSV_HEADERS = [
  "Mã giao dịch",
  "Mã giao dịch ngân hàng",
  "Thời gian giao dịch (ISO)",
  "Thời gian hiển thị",
  "Loại tiền",
  "Số tiền (VND)",
  "Nguồn ghi nhận",
  "Trạng thái đối soát",
  "Sau khi chiến dịch đóng",
  "Giải trình cũ bị đưa về",
  "Thời gian đưa về chưa khớp (ISO)",
  "Bị chặn khớp",
  "Số gợi ý khớp phù hợp",
  "Mã gợi ý hàng đầu",
  "Mức độ gợi ý",
] as const

export interface BuildUnmatchedAuditCsvInput {
  items: readonly UnmatchedWorkbenchItem[]
  maxRows?: number
}

export interface BuildUnmatchedAuditCsvResult {
  csv: string
  rowCount: number
  truncated: boolean
}

function displayedBookedTime(tx: Pick<UnmatchedRow, "booked_at" | "booked_date_only">): string {
  return tx.booked_date_only ? formatDate(tx.booked_at) : formatDateTime(tx.booked_at)
}

function unmatchedStatusLabel(item: UnmatchedWorkbenchItem): string {
  if (item.matchBlocked !== null) return "Chặn khớp (lệch chủ tài khoản)"
  if (item.tx.returned_explanation !== null) return "Đưa về từ giải trình nhầm"
  return "Chờ khớp"
}

/**
 * Strips donor display names from candidates before running ranking on the
 * zero-PII export path. Combined with `listUnmatchedPaginated(..., { exportMinimal: true })`
 * (which strips `description`, `counterparty_name`, and `counterparty_account_masked`),
 * the export path evaluates only non-PII signals (`exact_amount` / `near_amount` +
 * booking-date proximity) and emits only opaque `GV...` reference codes as suggestion
 * identifiers.
 */
export function anonymizeCandidatesForExport(candidates: readonly MatchCandidate[]): MatchCandidate[] {
  return candidates.map((c) => ({
    ...c,
    public_name: null,
    guest_name: null,
  }))
}

/**
 * Builds a UTF-8 BOM, RFC-4180, DDE-safe audit CSV of unmatched incoming
 * transactions. Strictly omits raw bank account numbers, `counterparty_name`,
 * `counterparty_account_masked`, transfer `description`, private return
 * reasons, and donor names/emails/phones.
 */
export function buildUnmatchedAuditCsv({
  items,
  maxRows = UNMATCHED_WORKBENCH_MAX_ROWS,
}: BuildUnmatchedAuditCsvInput): BuildUnmatchedAuditCsvResult {
  const cap = normalizePositiveInt(maxRows, UNMATCHED_WORKBENCH_MAX_ROWS)
  const truncated = items.length > cap
  const slice = items.slice(0, cap)

  const rows: CsvCell[][] = [
    [...UNMATCHED_AUDIT_CSV_HEADERS],
    ...slice.map((item): CsvCell[] => {
      const { tx, matchBlocked, suggestions } = item
      const isVnd = isVndAsset(tx.asset)
      const top = matchBlocked === null ? (suggestions[0] ?? null) : null
      return [
        tx.id,
        tx.provider_tx_id,
        tx.booked_at,
        displayedBookedTime(tx),
        tx.asset,
        isVnd ? safeNonNegativeAmount(tx.amount) : "",
        transactionSourceLabel(tx.source),
        unmatchedStatusLabel(item),
        tx.after_close ? "Có" : "Không",
        tx.returned_explanation ? inboundExplanationLabel(tx.returned_explanation.kind) : "",
        tx.returned_explanation?.returned_at ?? "",
        matchBlocked !== null ? "Có" : "Không",
        matchBlocked !== null ? 0 : suggestions.length,
        top ? top.candidate.reference_code : "",
        top ? CANDIDATE_CONFIDENCE_LABELS[top.confidence] : "",
      ]
    }),
  ]

  return {
    csv: buildCsv(rows, { bom: true, newline: "\r\n" }),
    rowCount: slice.length,
    truncated,
  }
}
