import "server-only"

import { cache } from "react"

import { listCommentReports } from "./campaign-comments"
import { isStaff, type Db } from "./campaigns"
import { listReportedContributionMessages } from "./donor-wishes"
import { THROTTLE_HOLD_PREFIX } from "./email-outbox"
import { MODERATION_ROLES } from "./evidence-moderation"
import { FINANCE_ROLES } from "./receiving-accounts"
import { dbAs, dbService } from "./supabase"

/**
 * Role-scoped live pending queue counts for `/admin` navigation badges and
 * the `/admin` triage summary strip (DOS/Give#380).
 *
 * Security & RLS model:
 * - Moderation and finance counts ALWAYS run on the caller-authenticated
 *   `dbAs(session.accessToken)` client under staff RLS.
 * - Strict role isolation: queries execute ONLY for roles the caller actually
 *   holds (`moderates`, `finance`, `admin`). Non-staff callers execute ZERO
 *   queries.
 * - `give.outbox` has no client-role grants in Postgres (see
 *   `apps/web/src/app/admin/emails/page.tsx`): ONLY when `roles.admin === true`
 *   and the caller supplies `options.getOutboxDb` (a lazy getter resolving
 *   `dbService()` inside `Promise.allSettled` after verifying
 *   `isStaff(dbAs(token), ["admin"])`) do we run `head: true` integer counts
 *   on `outbox`. Zero row data and zero PII are read, and a missing
 *   `SUPABASE_SERVICE_ROLE_KEY` degrades only `heldOrDeadEmails` to `null`.
 * - Every individual queue count is fail-isolated via `Promise.allSettled`:
 *   a failed table/RPC logs an error and resolves to `null` (omitting that
 *   badge) without breaking `/admin`.
 */

export interface AdminRoles {
  moderates: boolean
  finance: boolean
  admin: boolean
}

export interface AdminQueueCounts {
  // Moderation (`moderates`)
  reviewCampaigns: number | null
  waitingForAccount: number | null
  recoveryCampaigns: number | null
  pendingOrganizers: number | null
  campaignReports: number | null
  commentReports: number | null
  wishReports: number | null
  evidenceReports: number | null
  // Finance (`finance`)
  pendingAccounts: number | null
  pendingAccountSwaps: number | null
  ambiguousStatementRows: number | null
  unmatchedTransactions: number | null
  pendingRefunds: number | null
  parkedInboundEvents: number | null
  pendingSponsorMatches: number | null
  // Admin (`admin`)
  heldOrDeadEmails: number | null
}

export interface AdminQueueCountOptions {
  /**
   * Optional lazy getter returning a service-role client used ONLY for
   * `give.outbox` integer counts when `roles.admin === true` (mirroring
   * `/admin/emails/page.tsx`). Resolved inside `Promise.allSettled` so a
   * misconfigured service-role key degrades only `heldOrDeadEmails` to `null`.
   * Callers MUST verify `isStaff(dbAs(token), ["admin"])` before supplying this
   * getter. Never used for moderation or finance queues.
   */
  getOutboxDb?: () => Db
  /**
   * Optional counts already fetched by the calling page (for example `/admin`
   * already loads `#queue`, `#waiting`, and `#recovery`), avoiding duplicate
   * roundtrips while keeping numbers consistent with the page's sections.
   */
  precomputed?: Partial<AdminQueueCounts>
}

export interface AdminTriageItem {
  id: string
  label: string
  href: string
  count: number
  group: "moderation" | "finance" | "admin"
}

export const EMPTY_ADMIN_QUEUE_COUNTS: AdminQueueCounts = {
  reviewCampaigns: null,
  waitingForAccount: null,
  recoveryCampaigns: null,
  pendingOrganizers: null,
  campaignReports: null,
  commentReports: null,
  wishReports: null,
  evidenceReports: null,
  pendingAccounts: null,
  pendingAccountSwaps: null,
  ambiguousStatementRows: null,
  unmatchedTransactions: null,
  pendingRefunds: null,
  parkedInboundEvents: null,
  pendingSponsorMatches: null,
  heldOrDeadEmails: null,
}

/** Formats a positive queue count for compact badges; caps counts above 99 as "99+". */
export function formatQueueBadge(count: number | null | undefined): string | null {
  if (count == null || !Number.isFinite(count)) return null
  const whole = Math.trunc(count)
  if (whole <= 0) return null
  return whole > 99 ? "99+" : String(whole)
}

/**
 * Sums all available (non-null, finite, non-negative) counts. Returns `null`
 * when every input is unavailable so callers omit a badge instead of showing 0.
 */
export function sumAvailable(...values: readonly (number | null | undefined)[]): number | null {
  let total = 0
  let hasAny = false
  for (const value of values) {
    if (value != null && Number.isFinite(value) && value >= 0) {
      total += Math.trunc(value)
      hasAny = true
    }
  }
  return hasAny ? total : null
}

function exactCount(result: { count: number | null; error: { code?: string; message?: string } | null }): number {
  if (result.error) throw result.error
  if (typeof result.count !== "number" || !Number.isFinite(result.count)) {
    throw new Error("Missing exact count")
  }
  return Math.max(0, Math.trunc(result.count))
}

async function countReviewCampaigns(db: Db): Promise<number> {
  const result = await db.from("campaigns").select("id", { count: "exact", head: true }).eq("status", "in_review")
  return exactCount(result)
}

async function countWaitingForAccount(db: Db): Promise<number> {
  const { data, error } = await db.rpc("campaigns_waiting_for_account")
  if (error) throw error
  return Array.isArray(data) ? data.length : 0
}

async function countRecoveryCampaigns(db: Db): Promise<number> {
  const { data, error } = await db.rpc("campaigns_needing_recovery")
  if (error) throw error
  return Array.isArray(data) ? data.length : 0
}

/** Actionable organizer profiles (`pending` / `unverified`), matching `listOrganizersToVerify`. */
async function countPendingOrganizers(db: Db): Promise<number> {
  const result = await db
    .from("organizers")
    .select("user_id", { count: "exact", head: true })
    .in("verification_status", ["pending", "unverified"])
  return exactCount(result)
}

/** Unresolved campaign reports (`open` + `awaiting_organizer`), matching `/admin/reports`. */
async function countCampaignReports(db: Db): Promise<number> {
  const result = await db
    .from("campaign_reports")
    .select("id", { count: "exact", head: true })
    .in("status", ["open", "awaiting_organizer"])
  return exactCount(result)
}

/** Open comment reports, matching `/admin/reports/comments` default filter. */
async function countCommentReports(db: Db): Promise<number> {
  const { totalCount } = await listCommentReports(db, { status: "open", limit: 1, offset: 0 })
  return Math.max(0, Math.trunc(totalCount))
}

/** Open donor wish reports, matching `/admin/reports/wishes` default filter. */
async function countWishReports(db: Db): Promise<number> {
  const { totalCount } = await listReportedContributionMessages(db, { status: "open", limit: 1 })
  return Math.max(0, Math.trunc(totalCount))
}

/** Open disbursement evidence reports (`resolution IS NULL`), matching `/admin/evidence`. */
async function countEvidenceReports(db: Db): Promise<number> {
  const result = await db.from("evidence_reports").select("id", { count: "exact", head: true }).is("resolution", null)
  return exactCount(result)
}

/** Pending receiving accounts, matching `/admin/accounts`. */
async function countPendingAccounts(db: Db): Promise<number> {
  const result = await db
    .from("receiving_accounts")
    .select("id", { count: "exact", head: true })
    .eq("verification_status", "pending")
  return exactCount(result)
}

/** Pending receiving-account swap requests, matching `/admin/account-swaps`. */
async function countPendingAccountSwaps(db: Db): Promise<number> {
  const result = await db
    .from("account_swap_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending")
  return exactCount(result)
}

/** Ambiguous/waiting statement import rows, matching `/admin/statements`. */
async function countAmbiguousStatementRows(db: Db): Promise<number> {
  const result = await db
    .from("statement_import_rows")
    .select("id", { count: "exact", head: true })
    .eq("status", "ambiguous")
  return exactCount(result)
}

/**
 * Unmatched incoming attributed transactions, mirroring the two disjoint sets
 * in `listUnmatched` (`reconciliation.ts`): never explained, plus previously
 * explained transactions whose explanation was returned to unmatched.
 */
async function countUnmatchedTransactions(db: Db): Promise<number> {
  const [open, returned] = await Promise.all([
    db
      .from("bank_transactions")
      .select(
        "id, transaction_matches(bank_transaction_id), own_in:own_account_transfers!in_transaction_id(id), returned_transfers!bank_transaction_id(bank_transaction_id), inbound_explanations(bank_transaction_id)",
        { count: "exact", head: true }
      )
      .eq("direction", "in")
      .not("campaign_id", "is", null)
      .is("transaction_matches", null)
      .is("own_in", null)
      .is("returned_transfers", null)
      .is("inbound_explanations", null),
    db
      .from("bank_transactions")
      .select(
        "id, transaction_matches(bank_transaction_id), own_in:own_account_transfers!in_transaction_id(id), returned_transfers!bank_transaction_id(bank_transaction_id), explanation:inbound_explanations!inner(bank_transaction_id, returned:inbound_explanation_returns!inner(returned_at))",
        { count: "exact", head: true }
      )
      .eq("direction", "in")
      .not("campaign_id", "is", null)
      .is("transaction_matches", null)
      .is("own_in", null)
      .is("returned_transfers", null),
  ])
  return exactCount(open) + exactCount(returned)
}

/**
 * Unexplained outgoing attributed transfers (not disbursed, not an own-account
 * transfer, not returned by the bank), matching `/admin/refunds`.
 */
async function countPendingRefunds(db: Db): Promise<number> {
  const result = await db
    .from("bank_transactions")
    .select(
      "id, disbursements(bank_transaction_id), own_out:own_account_transfers!out_transaction_id(id), returned_transfers!original_transaction_id(linked_at)",
      { count: "exact", head: true }
    )
    .eq("direction", "out")
    .not("campaign_id", "is", null)
    .is("disbursements", null)
    .is("own_out", null)
    .is("returned_transfers", null)
  return exactCount(result)
}

/** Parked inbound events, matching `/admin/inbound`. */
async function countParkedInboundEvents(db: Db): Promise<number> {
  const result = await db.from("parked_inbound_events").select("id", { count: "exact", head: true })
  return exactCount(result)
}

/** Corporate sponsor matches awaiting bank transfer reconciliation, matching `/admin/matches`. */
async function countPendingSponsorMatches(db: Db): Promise<number> {
  const result = await db
    .from("campaign_sponsor_matches")
    .select("id", { count: "exact", head: true })
    .eq("status", "closed_pending_transfer")
  return exactCount(result)
}

/**
 * Held (SES-throttled) and dead email outbox rows, matching `/admin/emails`.
 * Disjoint predicates: `status = 'dead'` vs `status = 'pending' AND last_error LIKE 'THROTTLE:%'`.
 */
async function countHeldOrDeadEmails(outboxDb: Db): Promise<number> {
  const [dead, held] = await Promise.all([
    outboxDb.from("outbox").select("id", { count: "exact", head: true }).eq("status", "dead"),
    outboxDb
      .from("outbox")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .like("last_error", `${THROTTLE_HOLD_PREFIX}%`),
  ])
  return exactCount(dead) + exactCount(held)
}

type QueueKey = keyof AdminQueueCounts

/**
 * Fetches live pending queue counts strictly for the roles the caller holds.
 * Each queue query is independently fail-isolated so one slow or failing read
 * omits only its own badge (`null`) and never breaks `/admin`.
 */
export async function getAdminQueueCounts(
  db: Db,
  roles: AdminRoles,
  options: AdminQueueCountOptions = {}
): Promise<AdminQueueCounts> {
  const counts: AdminQueueCounts = { ...EMPTY_ADMIN_QUEUE_COUNTS }
  if (!roles.moderates && !roles.finance && !roles.admin) {
    return counts
  }

  const precomputed = options.precomputed ?? {}
  const tasks: Array<{ key: QueueKey; run: () => Promise<number> }> = []

  const schedule = (key: QueueKey, run: () => Promise<number>) => {
    if (Object.hasOwn(precomputed, key)) {
      const value = precomputed[key]
      counts[key] = value != null && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null
      return
    }
    tasks.push({ key, run })
  }

  if (roles.moderates) {
    schedule("reviewCampaigns", () => countReviewCampaigns(db))
    schedule("waitingForAccount", () => countWaitingForAccount(db))
    schedule("recoveryCampaigns", () => countRecoveryCampaigns(db))
    schedule("pendingOrganizers", () => countPendingOrganizers(db))
    schedule("campaignReports", () => countCampaignReports(db))
    schedule("commentReports", () => countCommentReports(db))
    schedule("wishReports", () => countWishReports(db))
    schedule("evidenceReports", () => countEvidenceReports(db))
  }

  if (roles.finance) {
    schedule("pendingAccounts", () => countPendingAccounts(db))
    schedule("pendingAccountSwaps", () => countPendingAccountSwaps(db))
    schedule("ambiguousStatementRows", () => countAmbiguousStatementRows(db))
    schedule("unmatchedTransactions", () => countUnmatchedTransactions(db))
    schedule("pendingRefunds", () => countPendingRefunds(db))
    schedule("parkedInboundEvents", () => countParkedInboundEvents(db))
    schedule("pendingSponsorMatches", () => countPendingSponsorMatches(db))
  }

  if (roles.admin && options.getOutboxDb) {
    const resolveOutboxDb = options.getOutboxDb
    schedule("heldOrDeadEmails", async () => countHeldOrDeadEmails(resolveOutboxDb()))
  }

  const settled = await Promise.allSettled(tasks.map((task) => task.run()))
  settled.forEach((outcome, index) => {
    const key = tasks[index].key
    if (outcome.status === "fulfilled") {
      counts[key] = outcome.value
    } else {
      const err = outcome.reason as { code?: string; message?: string } | null
      console.error(`admin queue count "${key}" failed`, err?.code ?? "unknown", err?.message ?? "")
      counts[key] = null
    }
  })

  return counts
}

/**
 * Per-request memoized staff role resolution shared between `AdminLayout` and
 * `/admin`. Always derives roles strictly via `isStaff(dbAs(accessToken), ...)`
 * so callers cannot forge or transpose role booleans.
 */
export const getCachedAdminRoles = cache(async (accessToken: string): Promise<AdminRoles> => {
  const db = dbAs(accessToken)
  const [moderates, finance] = await Promise.all([isStaff(db, MODERATION_ROLES), isStaff(db, FINANCE_ROLES)])
  // Both `MODERATION_ROLES` and `FINANCE_ROLES` include `"admin"`, so an
  // `"admin"` caller always satisfies both checks. Skipping the third RPC when
  // either is false saves a roundtrip for non-staff, moderator-only, and
  // finance-only callers while failing closed on read errors.
  const admin = moderates && finance ? await isStaff(db, ["admin"]) : false
  return { moderates, finance, admin }
})

/**
 * Per-request memoized queue counts shared between `AdminLayout` and `/admin`
 * so navigating to `/admin` runs each role-scoped count query only once per
 * RSC render and keeps navigation badges consistent with `TriageStrip`.
 *
 * Accepts ONLY `accessToken` and resolves roles internally via
 * `getCachedAdminRoles(accessToken)` so no caller can supply unverified role
 * booleans to reach `dbService()`. `dbService()` is resolved lazily inside
 * `Promise.allSettled` strictly for `give.outbox` integer counts when
 * `roles.admin === true` (mirroring `/admin/emails/page.tsx`).
 */
export const getCachedAdminQueueCounts = cache(async (accessToken: string): Promise<AdminQueueCounts> => {
  const roles = await getCachedAdminRoles(accessToken)
  if (!roles.moderates && !roles.finance && !roles.admin) {
    return { ...EMPTY_ADMIN_QUEUE_COUNTS }
  }
  const db = dbAs(accessToken)
  return getAdminQueueCounts(db, roles, roles.admin ? { getOutboxDb: () => dbService() } : undefined)
})

interface QueueSpec {
  key: QueueKey
  label: string
  href: string
  group: AdminTriageItem["group"]
}

const QUEUE_SPECS: readonly QueueSpec[] = [
  // Moderation
  { key: "reviewCampaigns", label: "Chiến dịch chờ duyệt", href: "#queue", group: "moderation" },
  { key: "waitingForAccount", label: "Đã duyệt, chờ tài khoản nhận", href: "#waiting", group: "moderation" },
  { key: "recoveryCampaigns", label: "Cần xử lý trước khi mở", href: "#recovery", group: "moderation" },
  { key: "pendingOrganizers", label: "Hồ sơ chờ xác minh", href: "#organizers", group: "moderation" },
  { key: "campaignReports", label: "Báo cáo chiến dịch", href: "/admin/reports", group: "moderation" },
  { key: "commentReports", label: "Báo cáo bình luận", href: "/admin/reports/comments", group: "moderation" },
  { key: "wishReports", label: "Báo cáo lời chúc", href: "/admin/reports/wishes", group: "moderation" },
  { key: "evidenceReports", label: "Báo cáo ảnh chứng từ", href: "/admin/evidence", group: "moderation" },
  // Finance
  { key: "pendingAccounts", label: "Tài khoản nhận chờ xác minh", href: "/admin/accounts", group: "finance" },
  { key: "pendingAccountSwaps", label: "Yêu cầu đổi tài khoản", href: "/admin/account-swaps", group: "finance" },
  { key: "ambiguousStatementRows", label: "Dòng sao kê chờ đối soát", href: "/admin/statements", group: "finance" },
  { key: "unmatchedTransactions", label: "Giao dịch chưa khớp", href: "/admin/unmatched", group: "finance" },
  { key: "pendingRefunds", label: "Khoản tiền ra chờ giải trình", href: "/admin/refunds", group: "finance" },
  { key: "parkedInboundEvents", label: "Sự kiện tiền vào bị dừng", href: "/admin/inbound", group: "finance" },
  {
    key: "pendingSponsorMatches",
    label: "Tài trợ đối ứng chờ chuyển khoản",
    href: "/admin/matches",
    group: "finance",
  },
  // Admin
  { key: "heldOrDeadEmails", label: "Email đang giữ / lỗi", href: "/admin/emails", group: "admin" },
]

function roleAllows(group: AdminTriageItem["group"], roles: AdminRoles): boolean {
  if (group === "moderation") return roles.moderates
  if (group === "finance") return roles.finance
  return roles.admin
}

/**
 * Builds the non-zero triage jump links for `/admin`'s "Cần xử lý ngay" strip,
 * scoped to the caller's roles, plus whether any in-scope queue failed to load.
 */
export function buildAdminTriageSummary(
  counts: AdminQueueCounts,
  roles: AdminRoles
): { items: AdminTriageItem[]; failedCount: number } {
  const items: AdminTriageItem[] = []
  let failedCount = 0

  for (const spec of QUEUE_SPECS) {
    if (!roleAllows(spec.group, roles)) continue
    const value = counts[spec.key]
    if (value === null) {
      failedCount += 1
      continue
    }
    if (value > 0) {
      items.push({
        id: spec.key,
        label: spec.label,
        href: spec.href,
        count: value,
        group: spec.group,
      })
    }
  }

  return { items, failedCount }
}
