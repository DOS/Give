import type { Db } from "./campaigns"
import { isOwnContribution, type Viewer } from "./own-contribution"
import { MATCHABLE_STATUSES, type MatchCandidate } from "./reconciliation"

/**
 * Bounded paginated loader for matchable campaign contributions (DOS/Give#687).
 *
 * Security, privacy, and money invariants:
 * - Reads exclusively through the caller-authenticated `dbAs(session.accessToken)`
 *   client under RLS with an explicit column list (zero `*`, zero `dbService()`).
 * - Uses deterministic `.order("created_at", { ascending: false }).order("id", { ascending: false })`
 *   with `PGRST103`-safe `.range(from, to)` pagination and deduplication by `id`.
 * - Preserves the fail-closed `Array.isArray(row.refunds)` check when computing
 *   net received/refunded amounts (DOS/Give#93): never falls back to gross.
 * - Enforces `#199` self-review exclusion (`isOwnContribution(row, viewer)`)
 *   before mapping and strips `guest_email` (and raw `refunds`) at the mapping
 *   boundary so donor PII never enters client props.
 */

export const MATCH_CANDIDATES_MAX_ROWS = 1_000
export const MATCH_CANDIDATES_PAGE_SIZE = 200

/** Hard cap on pairs confirmed in a single `batchMatchTransactions` server action call. */
export const MAX_BATCH_MATCH_SIZE = 20

const LOOKAHEAD_PROBE_SIZE = 20

const CANDIDATE_COLUMNS =
  "id, kind, reference_code, intended_amount, received_amount, status, public_name, guest_name, is_anonymous, created_at, " +
  "contributor_user_id"

export interface PaginatedMatchCandidatesOptions {
  /** Maximum eligible candidates to return (clamped to `1..MATCH_CANDIDATES_MAX_ROWS`, default `1000`). */
  maxRows?: number
  /** Rows fetched per PostgREST `.range()` request (clamped to `1..MATCH_CANDIDATES_PAGE_SIZE`, default `200`). */
  pageSize?: number
}

export interface PaginatedMatchCandidatesResult {
  candidates: MatchCandidate[]
  /** True when at least one additional eligible candidate exists beyond `maxRows` (or scan cap was hit). */
  truncated: boolean
}

type RawCandidateRow = {
  id: string
  kind: "donation" | "pledge"
  reference_code: string
  intended_amount: unknown
  received_amount: unknown
  status: string
  public_name: string | null
  guest_name: string | null
  is_anonymous: boolean
  created_at: string
  contributor_user_id?: string | null
  guest_email?: string | null
  refunds?: { amount: unknown }[] | null
}

function clampPositiveInt(value: number | undefined, fallback: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  return Math.max(1, Math.min(max, Math.trunc(value)))
}

function toAmount(value: unknown): number {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) {
    throw new Error("Invalid money amount")
  }
  const n = Number(value)
  if (!Number.isFinite(n)) throw new Error("Invalid money amount")
  return n
}

/**
 * Paginates matchable contributions of a campaign up to `maxRows` (default 1,000),
 * newest first, computing ledger `refunded_amount` fail-closed and excluding the
 * viewer's own contributions (`#199`) while stripping `guest_email` at the boundary.
 */
export async function listMatchCandidatesPaginated(
  db: Db,
  campaignId: string,
  viewer: Viewer,
  options: PaginatedMatchCandidatesOptions = {}
): Promise<PaginatedMatchCandidatesResult> {
  const maxRows = clampPositiveInt(options.maxRows, MATCH_CANDIDATES_MAX_ROWS, MATCH_CANDIDATES_MAX_ROWS)
  const pageSize = clampPositiveInt(options.pageSize, MATCH_CANDIDATES_PAGE_SIZE, MATCH_CANDIDATES_PAGE_SIZE)
  const maxRawRows = maxRows + Math.max(pageSize, MATCH_CANDIDATES_PAGE_SIZE)

  const candidates: MatchCandidate[] = []
  const seenIds = new Set<string>()
  let truncated = false
  let from = 0

  while (from < maxRawRows) {
    const step = candidates.length >= maxRows ? Math.min(pageSize, LOOKAHEAD_PROBE_SIZE) : pageSize
    const to = Math.min(from + step, maxRawRows) - 1
    const expected = to - from + 1

    const { data, error } = await db
      .from("contributions")
      .select(`${CANDIDATE_COLUMNS}, guest_email, refunds:ledger_entries!contribution_id(amount)`)
      .eq("campaign_id", campaignId)
      .in("status", [...MATCHABLE_STATUSES])
      .eq("refunds.bucket", "refunded")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to)

    if (error?.code === "PGRST103") {
      break
    }
    if (error) throw error

    const page = (data ?? []) as unknown as RawCandidateRow[]
    for (const row of page) {
      if (!Array.isArray(row.refunds)) {
        throw new Error("Match candidate query did not return ledger refunds")
      }
      if (typeof row.id !== "string" || !row.id || seenIds.has(row.id)) continue
      seenIds.add(row.id)

      if (isOwnContribution({ contributor_user_id: row.contributor_user_id, guest_email: row.guest_email }, viewer)) {
        continue
      }

      if (candidates.length >= maxRows) {
        truncated = true
        break
      }

      candidates.push({
        id: row.id,
        kind: row.kind,
        reference_code: row.reference_code,
        intended_amount: toAmount(row.intended_amount),
        received_amount: toAmount(row.received_amount),
        refunded_amount: row.refunds.reduce((sum, r) => sum + toAmount(r.amount), 0),
        status: row.status,
        public_name: row.public_name ?? null,
        guest_name: row.guest_name ?? null,
        is_anonymous: Boolean(row.is_anonymous),
        created_at: row.created_at,
        contributor_user_id: row.contributor_user_id ?? null,
      })
    }

    if (truncated) break
    if (page.length < expected) break
    from += page.length
    if (from >= maxRawRows) {
      truncated = true
    }
  }

  return { candidates, truncated }
}
