import { SWAP_STATUS_LABELS, type AccountSwapRequest, type SwapStatus } from "./account-swaps"
import { bankByBin, bankLabel } from "./banks"
import type { CampaignStatus, CampaignType, Db, Organizer, VerificationStatus } from "./campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import { formatDate } from "./format"
import {
  ACCOUNT_KIND_LABELS,
  ACCOUNT_STATUS_LABELS,
  accountUnusableReason,
  activeBinding,
  canAskRelease,
  maskAccountNumber,
  MAX_PENDING_ACCOUNTS,
  normalizePersonName,
  type AccountBinding,
  type AccountKind,
  type AccountStatus,
  type ReceivingAccount,
} from "./receiving-accounts"

/**
 * Organizer Multi-Bank Receiving Accounts & Lifecycle Verification Workbench
 * (`/quan-ly/tai-khoan` and `GET /quan-ly/tai-khoan/export`, DOS/Give#454).
 *
 * Security, privacy & Decree 93/2021 invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO
 *   `dbService()`).
 * - Explicitly scoped to the signed-in organizer's own rows
 *   (`.eq("user_id", userId)` / `.eq("owner_user_id", userId)` /
 *   `.eq("organizer_id", userId)` / `.in("campaign_id", ownCampaignIds)`) so
 *   finance/admin staff visiting `/quan-ly/tai-khoan` never pull other organizers'
 *   accounts, bindings, or swap requests.
 * - Explicit column lists everywhere (never `select("*")`). Export queries omit
 *   `owner_user_id`, `verification_code`, `review_note`, `decision_note`, and
 *   `reason`; exported account numbers are strictly masked to the last 4 digits
 *   (`maskAccountNumber`).
 * - Bounded scans with exact `+1` lookahead (`isTruncated` true iff rows exceed
 *   the cap; exact cap boundary returns `isTruncated: false`).
 * - Fail-closed on all DB/RPC errors (never swallows errors into empty arrays
 *   or fabricated `0` counts).
 * - Decree 93 legal-name parity comparison is explicitly framed as an advisory
 *   format check (never claiming legal verification or certification).
 */

/** Maximum receiving accounts fetched in one workbench render or export. */
export const ACCOUNTS_MAX_ROWS = 200
/** Maximum organizer campaigns fetched in one workbench render or export. */
export const CAMPAIGNS_MAX_ROWS = 500
/** Maximum account swap requests fetched across the organizer's campaigns. */
export const SWAPS_MAX_ROWS = 200

const IDS_PER_REQUEST = 100
const CONCURRENT_CHUNKS = 5

/** Explicit organizer columns (omits `phone`). */
export const WORKBENCH_ORGANIZER_COLUMNS =
  "user_id, kind, legal_name, display_name, verification_status, verified_at, created_at"

/** Explicit receiving-account columns for `/quan-ly/tai-khoan` page (owner-only). */
export const WORKBENCH_ACCOUNT_COLUMNS =
  "id, owner_user_id, channel, bank_bin, account_number, account_name, account_kind, " +
  "public_statement_url, verification_status, verification_code, review_note, verified_at, created_at, updated_at, " +
  "bindings:account_bindings(id, campaign_id, bound_at, released_at)"

/**
 * Explicit receiving-account columns for `/quan-ly/tai-khoan/export`.
 * Omits `owner_user_id`, `verification_code`, and `review_note`; `account_number`
 * is read only to compute its last-4 masked representation and is never emitted raw.
 */
export const EXPORT_ACCOUNT_COLUMNS =
  "id, channel, bank_bin, account_number, account_name, account_kind, " +
  "public_statement_url, verification_status, verified_at, created_at, updated_at, " +
  "bindings:account_bindings(id, campaign_id, bound_at, released_at)"

/** Explicit campaign columns returned by `give.managed_campaigns()` (omits `organizer_id` and `review_note`). */
export const WORKBENCH_CAMPAIGN_COLUMNS =
  "id, slug, title, type, status, ends_at, outcome_at, payments_stopped_at, created_at"

/** Explicit swap-request columns for `/quan-ly/tai-khoan` page (owner's own campaigns). */
export const WORKBENCH_SWAP_COLUMNS =
  "id, campaign_id, old_binding_id, new_receiving_account_id, new_binding_id, reason, status, decided_at, decision_note, public_note, created_at"

/** Explicit minimal swap-request columns for `/quan-ly/tai-khoan/export` (omits `reason`, `decision_note`, `public_note`). */
export const EXPORT_SWAP_COLUMNS =
  "id, campaign_id, old_binding_id, new_receiving_account_id, new_binding_id, status, decided_at, created_at"

// ---------------------------------------------------------------------------
// Filters & URL helpers
// ---------------------------------------------------------------------------

export const ACCOUNT_STATUS_FILTERS = ["all", "verified", "pending", "rejected", "disabled"] as const
export type AccountStatusFilter = (typeof ACCOUNT_STATUS_FILTERS)[number]

export const ACCOUNT_BINDING_FILTERS = ["all", "bound", "available", "released_history"] as const
export type AccountBindingFilter = (typeof ACCOUNT_BINDING_FILTERS)[number]

export const ACCOUNT_STATUS_FILTER_LABELS: Readonly<Record<AccountStatusFilter, string>> = {
  all: "Tất cả",
  verified: ACCOUNT_STATUS_LABELS.verified,
  pending: ACCOUNT_STATUS_LABELS.pending,
  rejected: ACCOUNT_STATUS_LABELS.rejected,
  disabled: ACCOUNT_STATUS_LABELS.disabled,
}

export const ACCOUNT_BINDING_FILTER_LABELS: Readonly<Record<AccountBindingFilter, string>> = {
  all: "Tất cả",
  bound: "Đang gắn chiến dịch",
  available: "Sẵn sàng gắn",
  released_history: "Từng nhả / đổi",
}

const STATUS_FILTER_SET: ReadonlySet<string> = new Set(ACCOUNT_STATUS_FILTERS)
const BINDING_FILTER_SET: ReadonlySet<string> = new Set(ACCOUNT_BINDING_FILTERS)

export interface AccountsWorkbenchFilters {
  status: AccountStatusFilter
  binding: AccountBindingFilter
  /** `"all"` or a valid 6-digit BIN from `BANKS`. */
  bank: string
}

export const DEFAULT_ACCOUNTS_FILTERS: Readonly<AccountsWorkbenchFilters> = {
  status: "all",
  binding: "all",
  bank: "all",
}

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return (value[0] ?? "").trim()
  return (value ?? "").trim()
}

/** Parses and allowlists `/quan-ly/tai-khoan` and `/quan-ly/tai-khoan/export` query parameters. */
export function parseAccountsWorkbenchFilters(
  searchParams: Record<string, string | string[] | undefined>
): AccountsWorkbenchFilters {
  const rawStatus = firstParam(searchParams.status).toLowerCase()
  const status: AccountStatusFilter = STATUS_FILTER_SET.has(rawStatus) ? (rawStatus as AccountStatusFilter) : "all"

  const rawBinding = firstParam(searchParams.binding).toLowerCase()
  const binding: AccountBindingFilter = BINDING_FILTER_SET.has(rawBinding)
    ? (rawBinding as AccountBindingFilter)
    : "all"

  const rawBank = firstParam(searchParams.bank)
  const bank = rawBank && bankByBin(rawBank) !== null ? rawBank : "all"

  return { status, binding, bank }
}

export function hasActiveAccountsFilters(filters: AccountsWorkbenchFilters): boolean {
  return filters.status !== "all" || filters.binding !== "all" || filters.bank !== "all"
}

function buildFilterSearchParams(filters: AccountsWorkbenchFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.status !== "all") params.set("status", filters.status)
  if (filters.binding !== "all") params.set("binding", filters.binding)
  if (filters.bank !== "all" && bankByBin(filters.bank) !== null) params.set("bank", filters.bank)
  return params
}

/** Builds a clean `/quan-ly/tai-khoan` URL (drops all defaults so "Tất cả" resets cleanly to `/quan-ly/tai-khoan`). */
export function accountsWorkbenchHref(filters: Partial<AccountsWorkbenchFilters> = {}): string {
  const merged: AccountsWorkbenchFilters = { ...DEFAULT_ACCOUNTS_FILTERS, ...filters }
  const query = buildFilterSearchParams(merged).toString()
  return query ? `/quan-ly/tai-khoan?${query}` : "/quan-ly/tai-khoan"
}

/** Builds a clean `/quan-ly/tai-khoan/export` URL with only active allowlisted filters. */
export function accountsExportHref(filters: Partial<AccountsWorkbenchFilters> = {}): string {
  const merged: AccountsWorkbenchFilters = { ...DEFAULT_ACCOUNTS_FILTERS, ...filters }
  const query = buildFilterSearchParams(merged).toString()
  return query ? `/quan-ly/tai-khoan/export?${query}` : "/quan-ly/tai-khoan/export"
}

/** Safe ASCII CSV filename reflecting active filters when filtered. */
export function accountsExportFilename(filters: AccountsWorkbenchFilters): string {
  const parts: string[] = []
  if (filters.status !== "all") parts.push(filters.status)
  if (filters.binding !== "all") parts.push(filters.binding.replaceAll("_", "-"))
  if (filters.bank !== "all") {
    const bank = bankByBin(filters.bank)
    parts.push(bank ? bank.shortName : filters.bank)
  }
  if (parts.length === 0) return "give-tai-khoan-nhan-tien.csv"
  return `give-tai-khoan-nhan-tien-${csvFilenameSlug(parts.join("-"), "filtered")}.csv`
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type WorkbenchOrganizer = Pick<
  Organizer,
  "user_id" | "kind" | "legal_name" | "display_name" | "verification_status" | "verified_at" | "created_at"
>

export interface WorkbenchCampaign {
  id: string
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  ends_at: string | null
  outcome_at: string | null
  payments_stopped_at: string | null
  created_at: string
}

/** Minimal receiving account shape used by both workbench and export builders. */
export interface WorkbenchAccountRecord {
  id: string
  owner_user_id?: string
  channel: ReceivingAccount["channel"]
  bank_bin: string | null
  account_number: string | null
  account_name: string | null
  account_kind: AccountKind | null
  public_statement_url: string | null
  verification_status: AccountStatus
  verification_code?: string
  review_note?: string | null
  verified_at: string | null
  created_at: string
  updated_at: string
  bindings: AccountBinding[]
}

export interface WorkbenchSwapRecord {
  id: string
  campaign_id: string
  old_binding_id: string
  new_receiving_account_id: string
  new_binding_id: string | null
  status: SwapStatus
  decided_at: string | null
  created_at: string
  reason?: string
  decision_note?: string | null
  public_note?: string | null
}

// ---------------------------------------------------------------------------
// Decree 93 Legal-Name Parity (Advisory Check)
// ---------------------------------------------------------------------------

export type LegalNameParityStatus = "exact_match" | "normalized_match" | "mismatch" | "missing" | "not_applicable"

export interface LegalNameParityResult {
  status: LegalNameParityStatus
  normalizedLegalName: string
  normalizedAccountName: string
  label: string
  detail: string
  /** True when normalized names match (or channel is crypto where bank holder name does not apply). */
  isParityOk: boolean
}

export const DECREE_93_ADVISORY_NOTE =
  "Kiểm tra đối chiếu tên pháp lý và danh mục sẵn sàng chỉ mang tính tham khảo kỹ thuật trên hệ thống Give theo tinh thần Nghị định 93/2021/NĐ-CP; không thay thế xác minh pháp lý hay quyết định kiểm duyệt của bộ phận tài chính."

/**
 * Advisory comparison between `organizers.legal_name` and `receiving_accounts.account_name`.
 * Handles Vietnamese diacritics, `đ`/`Đ` → `D`, case, punctuation, and extra whitespace.
 * Never claims legal certification — the database and finance review remain authoritative.
 */
export function evaluateLegalNameParity(
  accountName: string | null | undefined,
  legalName: string | null | undefined,
  channel: ReceivingAccount["channel"] = "statement_import"
): LegalNameParityResult {
  const normalizedLegalName = normalizePersonName(legalName)
  const normalizedAccountName = normalizePersonName(accountName)

  if (channel === "crypto") {
    return {
      status: "not_applicable",
      normalizedLegalName,
      normalizedAccountName,
      label: "Không áp dụng (ví tiền mã hóa)",
      detail: "Ví tiền mã hóa không có tên chủ tài khoản ngân hàng để đối chiếu tham khảo.",
      isParityOk: true,
    }
  }

  if (!normalizedLegalName || !normalizedAccountName) {
    return {
      status: "missing",
      normalizedLegalName,
      normalizedAccountName,
      label: "Thiếu tên để đối chiếu",
      detail:
        "Thiếu tên pháp lý hoặc tên chủ tài khoản để đối chiếu tham khảo (không thay thế bước xác minh của bộ phận tài chính).",
      isParityOk: false,
    }
  }

  if (normalizedAccountName === normalizedLegalName) {
    const canonicalRawLegal = (legalName ?? "").replace(/\s+/g, " ").trim().toUpperCase()
    const canonicalRawAccount = (accountName ?? "").replace(/\s+/g, " ").trim().toUpperCase()
    if (canonicalRawAccount === canonicalRawLegal) {
      return {
        status: "exact_match",
        normalizedLegalName,
        normalizedAccountName,
        label: "Khớp tên pháp lý (tham khảo)",
        detail:
          "Tên chủ tài khoản trùng khớp hoàn toàn với tên pháp lý trong hồ sơ (kiểm tra tham khảo; bộ phận tài chính vẫn đối chiếu qua giao dịch thực tế).",
        isParityOk: true,
      }
    }
    return {
      status: "normalized_match",
      normalizedLegalName,
      normalizedAccountName,
      label: "Khớp tên sau chuẩn hóa dấu/khoảng trắng (tham khảo)",
      detail: `Khớp sau khi chuẩn hóa dấu tiếng Việt, đ→D và chữ hoa (${normalizedAccountName}); chỉ là đối chiếu tham khảo, không thay thế xác minh pháp lý.`,
      isParityOk: true,
    }
  }

  return {
    status: "mismatch",
    normalizedLegalName,
    normalizedAccountName,
    label: "Chưa khớp tên pháp lý",
    detail: `Tên chủ tài khoản sau chuẩn hóa ("${normalizedAccountName}") khác tên pháp lý hiện tại ("${normalizedLegalName}"). Hệ thống sẽ không cho phép gắn hoặc tiếp tục nhận tiền cho đến khi khớp tên.`,
    isParityOk: false,
  }
}

// ---------------------------------------------------------------------------
// Binding Lifecycle, Release-Readiness & Swap Enrichment
// ---------------------------------------------------------------------------

export interface EnrichedBinding {
  id: string
  campaign_id: string
  campaignTitle: string
  campaignSlug: string | null
  campaignType: CampaignType | null
  campaignStatus: CampaignStatus | null
  bound_at: string
  released_at: string | null
}

export type ReleaseReadinessState =
  "unbound" | "releasable_immediately" | "releasable_if_no_tx" | "releasable_on_terms" | "locked_active_campaign"

export interface ReleaseReadiness {
  state: ReleaseReadinessState
  canRequestRelease: boolean
  label: string
  detail: string
}

export type AccountOperationalState =
  "ready_to_bind" | "bound_active" | "bound_blocked" | "awaiting_verification" | "needs_attention"

export interface EnrichedSwapRequest {
  id: string
  campaign_id: string
  campaignTitle: string
  campaignStatus: CampaignStatus | null
  old_binding_id: string
  oldAccountId: string | null
  oldAccountLabel: string
  new_receiving_account_id: string
  newAccountLabel: string
  new_binding_id: string | null
  status: SwapStatus
  statusLabel: string
  created_at: string
  decided_at: string | null
  reason: string | null
  decision_note: string | null
  public_note: string | null
}

export interface AccountWorkbenchItem {
  account: WorkbenchAccountRecord
  bankName: string
  maskedNumber: string
  legalNameParity: LegalNameParityResult
  /** Non-null when verified but unusable due to organizer status or legal-name drift. */
  unusableReason: string | null
  /** True when verified, usable, and not actively bound to any campaign. */
  canBind: boolean
  activeBinding: EnrichedBinding | null
  historicalBindings: EnrichedBinding[]
  releaseReadiness: ReleaseReadiness
  operationalState: AccountOperationalState
  operationalLabel: string
  pendingSwapCount: number
  relatedSwaps: EnrichedSwapRequest[]
}

export const OPERATIONAL_STATE_LABELS: Readonly<Record<AccountOperationalState, string>> = {
  ready_to_bind: "Sẵn sàng gắn chiến dịch",
  bound_active: "Đang gắn chiến dịch",
  bound_blocked: "Đang gắn nhưng tạm ngừng nhận tiền",
  awaiting_verification: "Chờ chuyển khoản xác minh",
  needs_attention: "Cần xử lý",
}

function toTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0
  const ms = new Date(iso).getTime()
  return Number.isFinite(ms) ? ms : 0
}

export function evaluateReleaseReadiness(binding: EnrichedBinding | null): ReleaseReadiness {
  if (!binding) {
    return {
      state: "unbound",
      canRequestRelease: false,
      label: "Chưa gắn chiến dịch",
      detail: "Tài khoản hiện không bị ràng buộc với chiến dịch nào.",
    }
  }

  const status = binding.campaignStatus ?? undefined
  const type = binding.campaignType ?? undefined
  const releasable = canAskRelease(status, type)

  if (status === "draft") {
    return {
      state: "releasable_immediately",
      canRequestRelease: true,
      label: "Có thể nhả ngay (bản nháp)",
      detail: "Chiến dịch vẫn ở trạng thái bản nháp nên bạn có thể nhả tài khoản ngay để chọn tài khoản khác.",
    }
  }

  if (status === "changes_requested" && releasable) {
    return {
      state: "releasable_if_no_tx",
      canRequestRelease: true,
      label: "Nhả được nếu chưa có giao dịch",
      detail:
        "Chiến dịch đang cần chỉnh sửa: có thể nhả ngay nếu tài khoản chưa nhận giao dịch nào; nếu đã có giao dịch thì cần gửi yêu cầu đổi tài khoản.",
    }
  }

  if (releasable) {
    return {
      state: "releasable_on_terms",
      canRequestRelease: true,
      label: "Có thể yêu cầu nhả khi xong đối soát",
      detail:
        "Chiến dịch đã kết thúc hoặc đã hủy; hệ thống chỉ cho phép nhả khi mọi giao dịch đã đối chiếu/giải trình xong (chiến dịch từ thiện cần tối thiểu 30 ngày sau khi kết thúc theo Nghị định 93/2021).",
    }
  }

  return {
    state: "locked_active_campaign",
    canRequestRelease: false,
    label: "Đang khóa theo chiến dịch",
    detail:
      "Chiến dịch đang chạy, chờ duyệt hoặc tạm dừng nên không thể tự nhả tài khoản. Nếu tài khoản gặp sự cố, hãy gửi yêu cầu đổi tài khoản trong mục quản lý chiến dịch.",
  }
}

function formatMaskedAccountShort(account: Pick<WorkbenchAccountRecord, "channel" | "bank_bin" | "account_number">) {
  if (account.channel === "crypto") return "Ví tiền mã hóa"
  return `${bankLabel(account.bank_bin)} ${maskAccountNumber(account.account_number)}`
}

export function enrichSwapRequests(
  swaps: readonly WorkbenchSwapRecord[],
  accounts: readonly WorkbenchAccountRecord[],
  campaignById: ReadonlyMap<string, WorkbenchCampaign>
): EnrichedSwapRequest[] {
  const accountById = new Map<string, WorkbenchAccountRecord>()
  const accountByBindingId = new Map<string, WorkbenchAccountRecord>()

  for (const account of accounts) {
    accountById.set(account.id, account)
    for (const binding of account.bindings ?? []) {
      accountByBindingId.set(binding.id, account)
    }
  }

  return swaps
    .toSorted((a, b) => {
      const diff = toTimestamp(b.created_at) - toTimestamp(a.created_at)
      return diff !== 0 ? diff : b.id.localeCompare(a.id)
    })
    .map((swap) => {
      const campaign = campaignById.get(swap.campaign_id)
      const oldAcc = accountByBindingId.get(swap.old_binding_id) ?? null
      const newAcc = accountById.get(swap.new_receiving_account_id) ?? null
      return {
        id: swap.id,
        campaign_id: swap.campaign_id,
        campaignTitle: campaign?.title ?? "Chiến dịch",
        campaignStatus: campaign?.status ?? null,
        old_binding_id: swap.old_binding_id,
        oldAccountId: oldAcc?.id ?? null,
        oldAccountLabel: oldAcc ? formatMaskedAccountShort(oldAcc) : "Tài khoản cũ",
        new_receiving_account_id: swap.new_receiving_account_id,
        newAccountLabel: newAcc ? formatMaskedAccountShort(newAcc) : "Tài khoản mới",
        new_binding_id: swap.new_binding_id,
        status: swap.status,
        statusLabel: SWAP_STATUS_LABELS[swap.status] ?? swap.status,
        created_at: swap.created_at,
        decided_at: swap.decided_at,
        reason: swap.reason ?? null,
        decision_note: swap.decision_note ?? null,
        public_note: swap.public_note ?? null,
      }
    })
}

export function buildAccountWorkbenchItems(
  accounts: readonly WorkbenchAccountRecord[],
  organizer: WorkbenchOrganizer | null,
  campaignById: ReadonlyMap<string, WorkbenchCampaign>,
  enrichedSwaps: readonly EnrichedSwapRequest[]
): AccountWorkbenchItem[] {
  const swapsByAccountId = new Map<string, EnrichedSwapRequest[]>()
  const pushSwap = (accountId: string | null, swap: EnrichedSwapRequest) => {
    if (!accountId) return
    const list = swapsByAccountId.get(accountId) ?? []
    if (!list.some((existing) => existing.id === swap.id)) {
      list.push(swap)
      swapsByAccountId.set(accountId, list)
    }
  }
  for (const swap of enrichedSwaps) {
    pushSwap(swap.oldAccountId, swap)
    pushSwap(swap.new_receiving_account_id, swap)
  }

  return accounts.map((account) => {
    const bindings = account.bindings ?? []
    const holderRaw = activeBinding({ bindings })
    const enrichBinding = (binding: AccountBinding): EnrichedBinding => {
      const campaign = campaignById.get(binding.campaign_id)
      return {
        id: binding.id,
        campaign_id: binding.campaign_id,
        campaignTitle: campaign?.title ?? "Chiến dịch",
        campaignSlug: campaign?.slug ?? null,
        campaignType: campaign?.type ?? null,
        campaignStatus: campaign?.status ?? null,
        bound_at: binding.bound_at,
        released_at: binding.released_at,
      }
    }

    const active = holderRaw ? enrichBinding(holderRaw) : null
    const historical = bindings
      .filter((b) => b.released_at !== null)
      .sort((a, b) => {
        const relDiff = toTimestamp(b.released_at) - toTimestamp(a.released_at)
        return relDiff !== 0 ? relDiff : toTimestamp(b.bound_at) - toTimestamp(a.bound_at)
      })
      .map(enrichBinding)

    const legalNameParity = evaluateLegalNameParity(account.account_name, organizer?.legal_name, account.channel)
    const unusableReason = account.verification_status === "verified" ? accountUnusableReason(account, organizer) : null
    const canBind = account.verification_status === "verified" && !unusableReason && !active
    const releaseReadiness = evaluateReleaseReadiness(active)

    let operationalState: AccountOperationalState
    if (active && (account.verification_status === "disabled" || unusableReason !== null)) {
      operationalState = "bound_blocked"
    } else if (active) {
      operationalState = "bound_active"
    } else if (canBind) {
      operationalState = "ready_to_bind"
    } else if (account.verification_status === "pending") {
      operationalState = "awaiting_verification"
    } else {
      operationalState = "needs_attention"
    }

    const relatedSwaps = swapsByAccountId.get(account.id) ?? []
    const pendingSwapCount = relatedSwaps.filter((s) => s.status === "pending").length

    return {
      account,
      bankName: bankLabel(account.bank_bin),
      maskedNumber: maskAccountNumber(account.account_number),
      legalNameParity,
      unusableReason,
      canBind,
      activeBinding: active,
      historicalBindings: historical,
      releaseReadiness,
      operationalState,
      operationalLabel: OPERATIONAL_STATE_LABELS[operationalState],
      pendingSwapCount,
      relatedSwaps,
    }
  })
}

export function filterAccountWorkbenchItems(
  items: readonly AccountWorkbenchItem[],
  filters: AccountsWorkbenchFilters
): AccountWorkbenchItem[] {
  return items.filter((item) => {
    if (filters.status !== "all" && item.account.verification_status !== filters.status) return false
    if (filters.bank !== "all" && item.account.bank_bin !== filters.bank) return false
    if (filters.binding === "bound" && item.activeBinding === null) return false
    if (filters.binding === "available" && !item.canBind) return false
    if (filters.binding === "released_history" && item.historicalBindings.length === 0) return false
    return true
  })
}

// ---------------------------------------------------------------------------
// Summary & Decree 93 Readiness Checklist
// ---------------------------------------------------------------------------

export interface BankOptionCount {
  bin: string
  label: string
  count: number
}

export interface AccountsWorkbenchSummary {
  totalAccounts: number
  verifiedCount: number
  pendingCount: number
  rejectedCount: number
  disabledCount: number
  boundActiveCount: number
  boundBlockedCount: number
  readyToBindCount: number
  releasedHistoryAccountCount: number
  unusableVerifiedCount: number
  parityMismatchCount: number
  transparentCharityCount: number
  publicStatementUrlCount: number
  distinctBankCount: number
  pendingSlotsRemaining: number
  totalActiveBindings: number
  totalReleasedBindings: number
  pendingSwapCount: number
  approvedSwapCount: number
  rejectedSwapCount: number
  totalSwapCount: number
  bankOptions: BankOptionCount[]
}

export function summarizeAccountsWorkbench(
  items: readonly AccountWorkbenchItem[],
  swaps: readonly EnrichedSwapRequest[]
): AccountsWorkbenchSummary {
  let verifiedCount = 0
  let pendingCount = 0
  let rejectedCount = 0
  let disabledCount = 0
  let boundActiveCount = 0
  let boundBlockedCount = 0
  let readyToBindCount = 0
  let releasedHistoryAccountCount = 0
  let unusableVerifiedCount = 0
  let parityMismatchCount = 0
  let transparentCharityCount = 0
  let publicStatementUrlCount = 0
  let totalActiveBindings = 0
  let totalReleasedBindings = 0

  const bankCounts = new Map<string, number>()

  for (const item of items) {
    const status = item.account.verification_status
    if (status === "verified") verifiedCount += 1
    else if (status === "pending") pendingCount += 1
    else if (status === "rejected") rejectedCount += 1
    else if (status === "disabled") disabledCount += 1

    if (item.activeBinding) {
      totalActiveBindings += 1
      boundActiveCount += 1
    }
    if (item.operationalState === "bound_blocked") boundBlockedCount += 1
    if (item.canBind) readyToBindCount += 1
    if (item.historicalBindings.length > 0) {
      releasedHistoryAccountCount += 1
      totalReleasedBindings += item.historicalBindings.length
    }
    if (item.unusableReason) unusableVerifiedCount += 1
    if (
      (status === "verified" || status === "pending") &&
      item.legalNameParity.status !== "exact_match" &&
      item.legalNameParity.status !== "normalized_match" &&
      item.legalNameParity.status !== "not_applicable"
    ) {
      parityMismatchCount += 1
    }
    if (item.account.account_kind === "transparent_charity") transparentCharityCount += 1
    if (item.account.public_statement_url) publicStatementUrlCount += 1

    const bin = item.account.bank_bin
    if (bin && bankByBin(bin) !== null) {
      bankCounts.set(bin, (bankCounts.get(bin) ?? 0) + 1)
    }
  }

  let pendingSwapCount = 0
  let approvedSwapCount = 0
  let rejectedSwapCount = 0
  for (const swap of swaps) {
    if (swap.status === "pending") pendingSwapCount += 1
    else if (swap.status === "approved") approvedSwapCount += 1
    else if (swap.status === "rejected") rejectedSwapCount += 1
  }

  const bankOptions: BankOptionCount[] = [...bankCounts.entries()]
    .map(([bin, count]) => ({ bin, label: bankLabel(bin), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "vi"))

  return {
    totalAccounts: items.length,
    verifiedCount,
    pendingCount,
    rejectedCount,
    disabledCount,
    boundActiveCount,
    boundBlockedCount,
    readyToBindCount,
    releasedHistoryAccountCount,
    unusableVerifiedCount,
    parityMismatchCount,
    transparentCharityCount,
    publicStatementUrlCount,
    distinctBankCount: bankOptions.length,
    pendingSlotsRemaining: Math.max(0, MAX_PENDING_ACCOUNTS - pendingCount),
    totalActiveBindings,
    totalReleasedBindings,
    pendingSwapCount,
    approvedSwapCount,
    rejectedSwapCount,
    totalSwapCount: swaps.length,
    bankOptions,
  }
}

export type ChecklistTone = "pass" | "warning" | "danger" | "neutral"

export interface Decree93ChecklistItem {
  id: string
  title: string
  statusLabel: string
  tone: ChecklistTone
  detail: string
}

/**
 * Builds an honest, advisory Decree 93/2021 readiness checklist for the organizer's
 * multi-bank receiving account setup. Never claims legal certification.
 */
export function buildDecree93ReadinessChecklist(
  organizer: WorkbenchOrganizer,
  summary: AccountsWorkbenchSummary
): Decree93ChecklistItem[] {
  const orgVerified = organizer.verification_status === "verified"
  const orgStatus: Decree93ChecklistItem = orgVerified
    ? {
        id: "organizer_identity",
        title: "Hồ sơ người tổ chức",
        statusLabel: "Đã xác minh",
        tone: "pass",
        detail: `Hồ sơ pháp lý "${organizer.legal_name}" đã được xác minh trên Give.`,
      }
    : {
        id: "organizer_identity",
        title: "Hồ sơ người tổ chức",
        statusLabel: organizer.verification_status === "rejected" ? "Cần cập nhật" : "Đang chờ xác minh",
        tone: organizer.verification_status === "rejected" ? "danger" : "warning",
        detail:
          "Bộ phận tài chính chỉ xác minh tài khoản nhận tiền sau khi hồ sơ người tổ chức đã được xác minh danh tính.",
      }

  const nameParity: Decree93ChecklistItem =
    summary.totalAccounts === 0
      ? {
          id: "legal_name_parity",
          title: "Đối chiếu tên pháp lý & chủ tài khoản (tham khảo)",
          statusLabel: "Chưa có tài khoản",
          tone: "neutral",
          detail: `Khi khai báo, hãy nhập tên chủ tài khoản trùng với "${normalizePersonName(organizer.legal_name)}".`,
        }
      : summary.parityMismatchCount === 0
        ? {
            id: "legal_name_parity",
            title: "Đối chiếu tên pháp lý & chủ tài khoản (tham khảo)",
            statusLabel: "Khớp định dạng",
            tone: "pass",
            detail:
              "Tất cả tài khoản đang hoạt động/chờ duyệt khớp tên pháp lý sau khi chuẩn hóa dấu tiếng Việt (kiểm tra tham khảo, không thay thế xác minh pháp lý).",
          }
        : {
            id: "legal_name_parity",
            title: "Đối chiếu tên pháp lý & chủ tài khoản (tham khảo)",
            statusLabel: `${summary.parityMismatchCount} tài khoản lệch tên`,
            tone: "danger",
            detail:
              "Có tài khoản chưa khớp tên pháp lý hiện tại sau khi chuẩn hóa. Các tài khoản lệch tên sẽ không thể gắn hoặc tiếp tục nhận tiền.",
          }

  const verifiedAccounts: Decree93ChecklistItem =
    summary.verifiedCount > 0 && summary.unusableVerifiedCount === 0
      ? {
          id: "verified_accounts",
          title: "Tài khoản ngân hàng sẵn sàng nhận tiền",
          statusLabel: `${summary.verifiedCount} tài khoản đã xác minh`,
          tone: "pass",
          detail: `${summary.readyToBindCount} tài khoản sẵn sàng gắn chiến dịch mới, ${summary.boundActiveCount} tài khoản đang gắn.`,
        }
      : summary.unusableVerifiedCount > 0
        ? {
            id: "verified_accounts",
            title: "Tài khoản ngân hàng sẵn sàng nhận tiền",
            statusLabel: `${summary.unusableVerifiedCount} tài khoản tạm không dùng được`,
            tone: "warning",
            detail:
              "Một hoặc nhiều tài khoản đã xác minh tạm ngừng nhận tiền do hồ sơ cần xác minh lại hoặc tên pháp lý thay đổi.",
          }
        : {
            id: "verified_accounts",
            title: "Tài khoản ngân hàng sẵn sàng nhận tiền",
            statusLabel: summary.pendingCount > 0 ? `${summary.pendingCount} tài khoản chờ xác minh` : "Chưa có",
            tone: "warning",
            detail:
              summary.pendingCount > 0
                ? "Hoàn tất chuyển khoản xác minh 10.000 ₫ với đúng mã xác minh để bộ phận tài chính đối chiếu."
                : "Khai báo tối thiểu một tài khoản ngân hàng dùng riêng cho hoạt động gây quỹ.",
          }

  const transparencyCoverage: Decree93ChecklistItem =
    summary.totalAccounts === 0
      ? {
          id: "transparency_coverage",
          title: "Tài khoản từ thiện minh bạch / sao kê công khai",
          statusLabel: "Khuyến nghị Nghị định 93",
          tone: "neutral",
          detail:
            "Ưu tiên tài khoản từ thiện minh bạch có trang sao kê công khai từ ngân hàng để tăng độ tin cậy với cộng đồng.",
        }
      : summary.transparentCharityCount > 0 || summary.publicStatementUrlCount > 0
        ? {
            id: "transparency_coverage",
            title: "Tài khoản từ thiện minh bạch / sao kê công khai",
            statusLabel: `${summary.transparentCharityCount}/${summary.totalAccounts} TK minh bạch`,
            tone: "pass",
            detail: `${summary.publicStatementUrlCount} tài khoản đã khai báo đường dẫn trang sao kê công khai.`,
          }
        : {
            id: "transparency_coverage",
            title: "Tài khoản từ thiện minh bạch / sao kê công khai",
            statusLabel: "Đang dùng tài khoản thường",
            tone: "neutral",
            detail:
              "Tất cả tài khoản hiện là tài khoản thường dùng riêng cho gây quỹ; bạn cần tải sao kê ngân hàng đều đặn tại mục Tải sao kê.",
          }

  const lifecycleHealth: Decree93ChecklistItem =
    summary.boundBlockedCount > 0
      ? {
          id: "binding_swap_lifecycle",
          title: "Gắn kết chiến dịch & đổi tài khoản",
          statusLabel: `${summary.boundBlockedCount} chiến dịch bị gián đoạn`,
          tone: "danger",
          detail:
            "Có chiến dịch đang gắn với tài khoản bị khóa hoặc tạm không dùng được. Hãy kiểm tra để nhả tài khoản hoặc gửi yêu cầu đổi tài khoản ngay.",
        }
      : summary.pendingSwapCount > 0
        ? {
            id: "binding_swap_lifecycle",
            title: "Gắn kết chiến dịch & đổi tài khoản",
            statusLabel: `${summary.pendingSwapCount} yêu cầu đổi chờ duyệt`,
            tone: "warning",
            detail:
              "Bộ phận tài chính đang xem xét yêu cầu đổi tài khoản của bạn. Theo dõi tiến độ ở mục Yêu cầu đổi tài khoản bên dưới.",
          }
        : {
            id: "binding_swap_lifecycle",
            title: "Gắn kết chiến dịch & đổi tài khoản",
            statusLabel: "Ổn định",
            tone: "pass",
            detail: `Đang có ${summary.totalActiveBindings} gắn kết hoạt động và ${summary.totalReleasedBindings} lượt nhả/đổi trong lịch sử.`,
          }

  return [orgStatus, nameParity, verifiedAccounts, transparencyCoverage, lifecycleHealth]
}

// ---------------------------------------------------------------------------
// Strictly Caller-Authenticated, Bounded, Fail-Closed Data Loaders
// ---------------------------------------------------------------------------

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = []
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size))
  return result
}

async function fetchOwnOrganizer(db: Db, userId: string): Promise<WorkbenchOrganizer | null> {
  const { data, error } = await db
    .from("organizers")
    .select(WORKBENCH_ORGANIZER_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle()
  if (error) throw error
  return (data as WorkbenchOrganizer | null) ?? null
}

async function fetchOwnAccountsBounded(
  db: Db,
  userId: string,
  columns: string
): Promise<{ accounts: WorkbenchAccountRecord[]; isTruncated: boolean }> {
  const { data, error } = await db
    .from("receiving_accounts")
    .select(columns)
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(ACCOUNTS_MAX_ROWS + 1)
  if (error) throw error
  const raw = (data ?? []) as unknown as WorkbenchAccountRecord[]
  const isTruncated = raw.length > ACCOUNTS_MAX_ROWS
  const accounts = raw.slice(0, ACCOUNTS_MAX_ROWS).map((row) => ({
    ...row,
    bindings: Array.isArray(row.bindings) ? row.bindings : [],
  }))
  return { accounts, isTruncated }
}

async function fetchOwnCampaignsBounded(
  db: Db,
  userId: string
): Promise<{ campaigns: WorkbenchCampaign[]; isTruncated: boolean }> {
  const { data, error } = await db
    .rpc("managed_campaigns", {})
    .select(WORKBENCH_CAMPAIGN_COLUMNS)
    .eq("organizer_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(CAMPAIGNS_MAX_ROWS + 1)
  if (error) throw error
  const raw = (data ?? []) as unknown as WorkbenchCampaign[]
  const isTruncated = raw.length > CAMPAIGNS_MAX_ROWS
  return { campaigns: raw.slice(0, CAMPAIGNS_MAX_ROWS), isTruncated }
}

async function fetchOwnSwapsBounded(
  db: Db,
  ownCampaignIds: readonly string[],
  columns: string
): Promise<{ swaps: WorkbenchSwapRecord[]; isTruncated: boolean }> {
  const uniqueIds = [...new Set(ownCampaignIds)]
  if (uniqueIds.length === 0) return { swaps: [], isTruncated: false }

  const idSet = new Set(uniqueIds)
  const idChunks = chunks(uniqueIds, IDS_PER_REQUEST)
  const merged: WorkbenchSwapRecord[] = []
  let anyChunkTruncated = false

  for (let i = 0; i < idChunks.length; i += CONCURRENT_CHUNKS) {
    const batch = idChunks.slice(i, i + CONCURRENT_CHUNKS)
    const responses = await Promise.all(
      batch.map((chunk) =>
        db
          .from("account_swap_requests")
          .select(columns)
          .in("campaign_id", chunk)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(SWAPS_MAX_ROWS + 1)
      )
    )
    for (const res of responses) {
      if (res.error) throw res.error
      const rows = (res.data ?? []) as unknown as WorkbenchSwapRecord[]
      if (rows.length > SWAPS_MAX_ROWS) anyChunkTruncated = true
      for (const row of rows) {
        if (idSet.has(row.campaign_id)) merged.push(row)
      }
    }
  }

  // Deduplicate by id and sort deterministically before applying cap.
  const deduped = [...new Map(merged.map((s) => [s.id, s])).values()].sort((a, b) => {
    const diff = toTimestamp(b.created_at) - toTimestamp(a.created_at)
    return diff !== 0 ? diff : b.id.localeCompare(a.id)
  })
  const isTruncated = anyChunkTruncated || deduped.length > SWAPS_MAX_ROWS
  return { swaps: deduped.slice(0, SWAPS_MAX_ROWS), isTruncated }
}

export interface AccountsWorkbenchData {
  organizer: WorkbenchOrganizer | null
  accounts: WorkbenchAccountRecord[]
  campaigns: WorkbenchCampaign[]
  swaps: EnrichedSwapRequest[]
  items: AccountWorkbenchItem[]
  summary: AccountsWorkbenchSummary
  isTruncated: boolean
  truncationFlags: {
    accounts: boolean
    campaigns: boolean
    swaps: boolean
  }
}

async function fetchWorkbenchCore(
  db: Db,
  userId: string,
  accountColumns: string,
  swapColumns: string
): Promise<AccountsWorkbenchData> {
  const organizer = await fetchOwnOrganizer(db, userId)
  if (!organizer) {
    const emptySummary = summarizeAccountsWorkbench([], [])
    return {
      organizer: null,
      accounts: [],
      campaigns: [],
      swaps: [],
      items: [],
      summary: emptySummary,
      isTruncated: false,
      truncationFlags: { accounts: false, campaigns: false, swaps: false },
    }
  }

  const [accountsRes, campaignsRes] = await Promise.all([
    fetchOwnAccountsBounded(db, userId, accountColumns),
    fetchOwnCampaignsBounded(db, userId),
  ])

  const campaignById = new Map<string, WorkbenchCampaign>(campaignsRes.campaigns.map((c) => [c.id, c]))
  const swapsRes = await fetchOwnSwapsBounded(
    db,
    campaignsRes.campaigns.map((c) => c.id),
    swapColumns
  )

  const enrichedSwaps = enrichSwapRequests(swapsRes.swaps, accountsRes.accounts, campaignById)
  const items = buildAccountWorkbenchItems(accountsRes.accounts, organizer, campaignById, enrichedSwaps)
  const summary = summarizeAccountsWorkbench(items, enrichedSwaps)

  const truncationFlags = {
    accounts: accountsRes.isTruncated,
    campaigns: campaignsRes.isTruncated,
    swaps: swapsRes.isTruncated,
  }

  return {
    organizer,
    accounts: accountsRes.accounts,
    campaigns: campaignsRes.campaigns,
    swaps: enrichedSwaps,
    items,
    summary,
    isTruncated: truncationFlags.accounts || truncationFlags.campaigns || truncationFlags.swaps,
    truncationFlags,
  }
}

/** Loads all data for `/quan-ly/tai-khoan` using caller-authenticated `dbAs(session.accessToken)`. */
export async function fetchAccountsWorkbenchData(db: Db, userId: string): Promise<AccountsWorkbenchData> {
  return fetchWorkbenchCore(db, userId, WORKBENCH_ACCOUNT_COLUMNS, WORKBENCH_SWAP_COLUMNS)
}

/**
 * Loads minimal data for `/quan-ly/tai-khoan/export` using caller-authenticated `dbAs(session.accessToken)`.
 * Omits `verification_code`, `review_note`, `owner_user_id`, `reason`, and `decision_note`.
 */
export async function fetchAccountsExportData(db: Db, userId: string): Promise<AccountsWorkbenchData> {
  return fetchWorkbenchCore(db, userId, EXPORT_ACCOUNT_COLUMNS, EXPORT_SWAP_COLUMNS)
}

// ---------------------------------------------------------------------------
// Privacy-Safe Masked Audit CSV Builder
// ---------------------------------------------------------------------------

export const ACCOUNTS_AUDIT_CSV_HEADERS = [
  "Mã tài khoản",
  "Ngân hàng",
  "Mã BIN",
  "Số tài khoản (đã che)",
  "Tên chủ tài khoản",
  "Đối chiếu tên pháp lý (tham khảo)",
  "Loại tài khoản",
  "Trạng thái xác minh",
  "Ngày xác minh",
  "Trạng thái gắn kết",
  "Chiến dịch đang gắn",
  "Ngày gắn hiện tại",
  "Tình trạng nhả tài khoản",
  "Số lượt đã nhả / đổi trước đây",
  "Yêu cầu đổi tài khoản đang chờ",
  "Trang sao kê công khai",
  "Ngày khai báo",
] as const

/**
 * Serializes filtered receiving-account items into a UTF-8 BOM + RFC-4180 DDE-safe
 * audit CSV. Account numbers are strictly masked to the last 4 digits; `owner_user_id`,
 * `organizer_id`, `verification_code`, and `review_note` are never included.
 */
export function buildAccountsAuditCsv(items: readonly AccountWorkbenchItem[]): string {
  const rows: CsvCell[][] = [
    [...ACCOUNTS_AUDIT_CSV_HEADERS],
    ...items.map((item): CsvCell[] => {
      const { account } = item
      const kindLabel = account.account_kind ? (ACCOUNT_KIND_LABELS[account.account_kind] ?? account.account_kind) : ""
      const statusLabel = ACCOUNT_STATUS_LABELS[account.verification_status] ?? account.verification_status
      return [
        account.id,
        item.bankName,
        account.bank_bin ?? "",
        // Always strictly masked (last 4 digits only); never raw account_number.
        maskAccountNumber(account.account_number),
        account.account_name ?? "",
        item.legalNameParity.label,
        kindLabel,
        statusLabel,
        account.verified_at ? formatDate(account.verified_at) : "",
        item.operationalLabel,
        item.activeBinding?.campaignTitle ?? "",
        item.activeBinding ? formatDate(item.activeBinding.bound_at) : "",
        item.releaseReadiness.label,
        item.historicalBindings.length,
        item.pendingSwapCount,
        account.public_statement_url ?? "",
        formatDate(account.created_at),
      ]
    }),
  ]

  return buildCsv(rows, { bom: true })
}

export type { AccountSwapRequest, VerificationStatus }
