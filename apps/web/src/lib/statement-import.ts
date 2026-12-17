import { bankByBin } from "./banks"
import type { Db } from "./campaigns"
import { VIA_CONTACT_EMAIL } from "./contact"
import { dbErrorMessage } from "./errors"
import { formatVnd } from "./format"
import { isUuid } from "./ids"
import { campaignOrganizers } from "./reconciliation"
import { inboundExplanationLabel } from "./statement"

/**
 * Statement uploads and the staff queue of ambiguous rows (design sections
 * 2.4 and 5.2; DDL in DOS-Me
 * `supabase/migrations/20261101170000_give_statement_import.sql`,
 * `20261116120000_give_statement_row_not_a_transaction.sql` and
 * `20261122090000_give_statement_import_followups.sql`).
 *
 * Reads run with the caller's token: RLS shows a batch and its rows to the
 * account's owner and to finance/admin staff, and the column grants leave
 * out the raw bank row, the uploader and the resolver. Every select names its
 * columns. Writes go through the import pipeline (src/server/channels) and
 * give.resolve_statement_import_row, both as the service role.
 */

export type RowStatus = "ready" | "duplicate" | "ambiguous" | "imported" | "not_a_transaction"
export type AmbiguousReason =
  | "provider_id_repeated"
  | "provider_id_conflict"
  | "overlap_mismatch"
  | "group_without_balance"
  | "format_without_identity"
  | "balance_break"
  | "file_mismatch"
  | "possible_recorded"
  | "event_dismissed"
  | "finance_review"
/** balance_confirmed: the system imported a row kept for its edge balance once a later file filled the gap (DOS/Give#57). */
export type Resolution = "import" | "duplicate" | "not_a_transaction" | "balance_confirmed"

export const ROW_STATUS_LABELS: Record<RowStatus, string> = {
  ready: "Chờ nhập",
  duplicate: "Trùng, đã bỏ qua",
  ambiguous: "Chờ nhân viên tài chính",
  imported: "Đã nhập",
  not_a_transaction: "Không phải giao dịch, đã bỏ qua",
}

/** Why a row went to staff, in the words a finance reviewer needs. */
export const AMBIGUOUS_REASON_LABELS: Record<AmbiguousReason, string> = {
  provider_id_repeated: "Mã giao dịch ngân hàng xuất hiện hai lần trong cùng file.",
  provider_id_conflict:
    "Mã giao dịch ngân hàng đã được ghi trước đó (hoặc trùng với giao dịch đã ghép qua Tingee), nhưng chiều, số tiền, ngày hoặc thông tin không khớp.",
  overlap_mismatch: "Các dòng của ngày này không khớp với lần tải sao kê trước của cùng ngày.",
  group_without_balance:
    "Có nhiều dòng giống hệt nhau mà file không ghi số dư sau giao dịch, nên không phân biệt được.",
  format_without_identity: "Định dạng sao kê không có mã giao dịch lẫn số dư chạy, nên không tự nhập được.",
  balance_break:
    "Số dư chạy không liền mạch ở dòng này (có thể thiếu dòng, hoặc ngân hàng đã chuyển dòng sang ngày khác).",
  file_mismatch:
    "Một ngày khác trong file không khớp với lần tải trước (ngân hàng có thể đã chuyển dòng sang ngày khác).",
  possible_recorded:
    "Có thể đã được ghi nhận: đã có giao dịch cùng chiều, cùng số tiền vào khoảng ngày này (từ sao kê trước hoặc Tingee).",
  event_dismissed:
    "Dòng của một lần tải sao kê mà đội tài chính đã bỏ qua. Đối chiếu với sao kê của ngân hàng: nhập nếu đây là giao dịch thật chưa được ghi, đánh dấu là giao dịch đã ghi nếu bị trùng, hoặc đánh dấu không phải giao dịch thật (ví dụ file thử, tải nhầm tài khoản).",
  finance_review:
    "Chờ đội tài chính duyệt: sao kê do người tổ chức tự tải lên, khi chiến dịch chưa có lần tải nào được đội tài chính duyệt, khi số tiền từ ngưỡng duyệt trở lên, hoặc khi tổng trong ngày chạm giới hạn mỗi ngày. Đội tài chính đối chiếu với sao kê trên trang của ngân hàng rồi mới ghi.",
}

export const RESOLUTION_LABELS: Record<Resolution, string> = {
  import: "Nhập thành giao dịch mới",
  duplicate: "Là giao dịch đã ghi",
  not_a_transaction: "Không phải giao dịch thật",
  balance_confirmed: "Tự nhập: số dư đã khớp nhờ sao kê tải sau",
}

/**
 * Reasons where a staged row can be fake or from another account, not a real
 * transaction of this account: a dismissed upload (DOS/Give#78), or an
 * organizer's row finance reviews and rejects (DOS/Give#57).
 */
export function allowsNotATransaction(reason: AmbiguousReason | string | null | undefined): boolean {
  return reason === "event_dismissed" || reason === "finance_review"
}

// ---------------------------------------------------------------------------
// Finance review of organizer uploads (DOS/Give#57)
// ---------------------------------------------------------------------------

/** A campaign whose statement trust a rejected finance_review row blocks (DOS/Give#57). */
export interface TrustBlock {
  campaign_id: string
  slug: string
  title: string
  rejected: number
  last_rejected_at: string
  last_restored_at: string | null
  /** The latest rejected row: the restore names it, so a newer rejection refuses the restore. */
  last_rejected_row_id: string
}

/**
 * Campaigns whose trust a rejection blocks, until finance restores it
 * (give.statement_trust_blocks, granted to the service role: pass dbService()
 * and the signed-in staff member, whose role the database checks again; it
 * gives no rows to anyone else). Null when it cannot be read (the database
 * migration is not applied yet, an outage), so the page says so instead of
 * "none blocked".
 */
export async function listTrustBlocks(service: Db, actorId: string): Promise<TrustBlock[] | null> {
  if (!isUuid(actorId)) return null
  const { data, error } = await service.rpc("statement_trust_blocks", { p_actor_id: actorId })
  if (error) {
    console.error("statement_trust_blocks failed:", error.code ?? "unknown")
    return null
  }
  return ((data ?? []) as TrustBlock[]).map((row) => ({ ...row, rejected: Number(row.rejected) }))
}

/** The database defaults of give.statement_review_settings. */
export const DEFAULT_REVIEW_THRESHOLD_VND = 20_000_000
export const DEFAULT_REVIEW_DAILY_LIMIT_VND = 100_000_000

export interface ReviewSettings {
  /** A row an organizer uploads at or above this waits for finance review. */
  thresholdVnd: number
  /**
   * A campaign's automatic organizer-upload rows of one day: once they would
   * reach this, every new row of that day waits too (against split amounts).
   */
  dailyLimitVnd: number
}

function positiveAmount(value: unknown): number | null {
  const amount = Number(value)
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null
}

/**
 * The finance review settings of organizer uploads (DOS/Give#57), readable
 * by every signed-in user. Null when they cannot be read (the database
 * migration is not applied yet), so pages leave them out rather than state a
 * wrong amount.
 */
export async function getReviewSettings(db: Db): Promise<ReviewSettings | null> {
  const { data, error } = await db
    .from("statement_review_settings")
    .select("threshold_vnd, daily_limit_vnd")
    .maybeSingle()
  if (error) {
    console.error("statement_review_settings read failed:", error.code ?? "unknown")
    return null
  }
  if (!data) return null
  const row = data as { threshold_vnd: unknown; daily_limit_vnd: unknown }
  const thresholdVnd = positiveAmount(row.threshold_vnd)
  const dailyLimitVnd = positiveAmount(row.daily_limit_vnd)
  return thresholdVnd === null || dailyLimitVnd === null ? null : { thresholdVnd, dailyLimitVnd }
}

// Plain digits, or groups of three after one separator kind ("20.000.000",
// "20,000,000", "20 000 000"); "1,5" (a decimal comma) is no amount.
const VND_TEXT = /^(\d{1,13}|\d{1,3}(\.\d{3})+|\d{1,3}(,\d{3})+|\d{1,3}( \d{3})+)$/

/** A threshold typed by staff, in whole VND. Null for anything else. */
export function parseThresholdVnd(text: string): number | null {
  const trimmed = text.trim().replace(/\s*(đ|₫|vnd)$/i, "")
  if (!VND_TEXT.test(trimmed)) return null
  const digits = trimmed.replace(/[., ]/g, "")
  if (digits.length > 13) return null
  const value = Number(digits)
  return value >= 1 ? value : null
}

export function rowStatusLabel(status: string): string {
  return Object.hasOwn(ROW_STATUS_LABELS, status) ? ROW_STATUS_LABELS[status as RowStatus] : status
}

export function resolutionLabel(resolution: string | null | undefined): string {
  if (!resolution) return "—"
  return Object.hasOwn(RESOLUTION_LABELS, resolution) ? RESOLUTION_LABELS[resolution as Resolution] : resolution
}

export function ambiguousReasonLabel(reason: string | null | undefined): string {
  if (!reason) return "—"
  return Object.hasOwn(AMBIGUOUS_REASON_LABELS, reason) ? AMBIGUOUS_REASON_LABELS[reason as AmbiguousReason] : reason
}

// ---------------------------------------------------------------------------
// Upload outcome
// ---------------------------------------------------------------------------

/** The largest file the upload form takes: the server action body limit is 4.5 MB (next.config.ts). */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024

const UPLOAD_MESSAGES: Record<string, string> = {
  STATEMENT_FILE_INVALID: "File trống hoặc quá lớn (tối đa 4 MB).",
  STATEMENT_ACCOUNT_NOT_FOUND: dbErrorMessage({ message: "GIVE_ACCOUNT_NOT_FOUND" }),
  STATEMENT_CHANNEL_NOT_SUPPORTED: "Tài khoản này không hỗ trợ tải sao kê ngân hàng lên.",
  STATEMENT_PARSER_UNKNOWN: "Định dạng sao kê này chưa được hỗ trợ.",
  STATEMENT_FORMAT_UNSUPPORTED: "Định dạng sao kê này chưa được hỗ trợ.",
  STATEMENT_PARSER_WRONG_BANK: "Định dạng sao kê này không phải của ngân hàng của tài khoản đã chọn.",
  STATEMENT_PARSER_FLAGS_CHANGED: `Định dạng sao kê này đã đổi cách ghi so với các lần tải trước của tài khoản. Hãy báo đội ngũ Give ${VIA_CONTACT_EMAIL}.`,
  STATEMENT_PARSE_FAILED:
    "Không đọc được file. Hãy tải đúng file sao kê xuất từ ngân hàng, đúng định dạng đã chọn, chưa chỉnh sửa.",
  STATEMENT_ROWS_INVALID:
    "File không có dòng giao dịch nào, hoặc có hơn 5.000 dòng. Hãy xuất sao kê theo khoảng thời gian ngắn hơn.",
  STATEMENT_ROW_INVALID: "Có một dòng giao dịch không hợp lệ (thiếu ngày, số tiền hoặc mã giao dịch).",
  STATEMENT_ROWS_NOT_CHRONOLOGICAL: "Các dòng giao dịch không theo thứ tự thời gian.",
  STATEMENT_ROW_OUTSIDE_PERIOD: "Có dòng giao dịch nằm ngoài khoảng thời gian ghi trên sao kê.",
  STATEMENT_PERIOD_INVALID: "Khoảng thời gian của sao kê không hợp lệ (ngày kết thúc không được sau hôm nay).",
  STATEMENT_PERIOD_REQUIRED: "Sao kê của định dạng này cần ghi rõ từ ngày, đến ngày.",
  STATEMENT_PARTIAL_EXPORT:
    "File chỉ có một phần giao dịch (lọc theo giờ, chỉ các giao dịch gần nhất, hoặc không ghi khoảng ngày). Hãy xuất sao kê đầy đủ theo khoảng ngày “Từ ngày … Đến ngày …”, từ đầu ngày, không lọc theo giờ hay loại giao dịch. Chỉ sao kê có ngày cuối là hôm nay mới được dừng ở giờ xuất file.",
  STATEMENT_COVERAGE_UNCLEAR: `Give chưa chắc file này là sao kê đầy đủ: phần đầu hoặc cuối file có ghi giờ, hoặc có chữ trông giống giờ (ví dụ tên có “4G”, “3H”). Nếu khi xuất bạn đã lọc theo giờ, hãy xuất lại đầy đủ theo khoảng ngày. Nếu không, đừng xuất lại: hãy gửi file cho đội tài chính của Give ${VIA_CONTACT_EMAIL} để được nhập.`,
  STATEMENT_BALANCE_INVALID: "Số dư ghi trên sao kê không hợp lệ.",
  GIVE_INBOUND_EVENT_DISMISSED: `Đội tài chính đã bỏ qua file này (hoặc một phần của nó), nên Give không nhập nữa. Nếu cần nhập lại, hãy liên hệ đội tài chính của Give ${VIA_CONTACT_EMAIL}.`,
  STATEMENT_PART_PREVIOUS_FAILED: "Phần trước của file không nhập được, nên phần này cũng không được nhập.",
  STATEMENT_TOO_LARGE: `Sao kê có một ngày nhiều giao dịch quá mức Give nhập được trong một lần. Hãy liên hệ đội tài chính của Give ${VIA_CONTACT_EMAIL}.`,
  GIVE_IMPORT_CHANNEL_NOT_SUPPORTED: "Tài khoản này không hỗ trợ tải sao kê ngân hàng lên.",
  GIVE_IMPORT_PARSER_INVALID: "Định dạng sao kê này chưa được hỗ trợ.",
  GIVE_IMPORT_PARSER_FLAGS_CHANGED: `Định dạng sao kê này đã đổi cách ghi so với các lần tải trước của tài khoản. Hãy báo đội ngũ Give ${VIA_CONTACT_EMAIL}.`,
  GIVE_IMPORT_PERIOD_INVALID: "Khoảng thời gian của sao kê không hợp lệ (ngày kết thúc không được sau hôm nay).",
  GIVE_IMPORT_PERIOD_REQUIRED: "Sao kê của định dạng này cần ghi rõ từ ngày, đến ngày.",
  GIVE_IMPORT_ROWS_INVALID:
    "File không có dòng giao dịch nào, hoặc có hơn 5.000 dòng. Hãy xuất sao kê theo khoảng thời gian ngắn hơn.",
  GIVE_IMPORT_ROW_INVALID: "Có một dòng giao dịch không hợp lệ (số tiền, ngày hoặc mã giao dịch).",
  GIVE_IMPORT_ROWS_NOT_CHRONOLOGICAL: "Các dòng giao dịch không theo thứ tự thời gian.",
  GIVE_IMPORT_ROW_OUTSIDE_PERIOD: "Có dòng giao dịch nằm ngoài khoảng thời gian ghi trên sao kê.",
}

/** True for a code the upload messages word (not a timeout or an unknown failure). */
export function isUploadCode(code: string): boolean {
  return Object.hasOwn(UPLOAD_MESSAGES, code)
}

/** A refused upload in words, with the file's row number when one row is at fault. */
export function uploadErrorMessage(code: string, row?: number): string {
  const text = Object.hasOwn(UPLOAD_MESSAGES, code) ? UPLOAD_MESSAGES[code] : dbErrorMessage({ message: code })
  if (row === undefined) return text
  return text.endsWith(".") ? `${text.slice(0, -1)} (dòng ${row} của file).` : `${text} (dòng ${row} của file)`
}

export interface ImportCounts {
  imported: number
  duplicate: number
  ambiguous: number
  ready: number
}

/** One line summing up an imported batch, e.g. "3 giao dịch mới, 1 dòng trùng đã bỏ qua". */
export function importSummary(counts: ImportCounts): string {
  const parts = [`${counts.imported} giao dịch được ghi`, `${counts.duplicate} dòng trùng đã bỏ qua`]
  if (counts.ambiguous > 0) parts.push(`${counts.ambiguous} dòng chờ nhân viên tài chính xem`)
  if (counts.ready > 0) parts.push(`${counts.ready} dòng chưa nhập xong`)
  return parts.join(", ")
}

// ---------------------------------------------------------------------------
// Accounts a statement can be uploaded for
// ---------------------------------------------------------------------------

/** Receiving-account channels that accept uploaded bank statements (DOS/Give#57). */
export const STATEMENT_UPLOAD_CHANNELS = ["statement_import", "tingee"] as const
export type StatementUploadChannel = (typeof STATEMENT_UPLOAD_CHANNELS)[number]

/** True when a receiving account's channel supports uploading bank statements. */
export function supportsStatementUpload(channel: string | null | undefined): channel is StatementUploadChannel {
  return channel === "statement_import" || channel === "tingee"
}

export interface UploadAccount {
  id: string
  owner_user_id: string
  channel?: StatementUploadChannel
  bank_bin: string | null
  account_number: string | null
  account_name: string | null
  verification_status: string
}

/**
 * Receiving accounts the caller may upload bank statements for (`statement_import`
 * and `tingee`, DOS/Give#57): their own, plus every verified one for finance/admin
 * staff. Rejected accounts never received money.
 */
export async function listUploadAccounts(db: Db, userId: string, staff: boolean): Promise<UploadAccount[]> {
  if (!isUuid(userId)) return []
  let query = db
    .from("receiving_accounts")
    .select("id, owner_user_id, channel, bank_bin, account_number, account_name, verification_status")
    .in("channel", [...STATEMENT_UPLOAD_CHANNELS])
    .neq("verification_status", "rejected")
  query = staff
    ? query.or(`owner_user_id.eq.${userId},verification_status.eq.verified`)
    : query.eq("owner_user_id", userId)
  const { data, error } = await query.order("created_at", { ascending: false }).limit(200)
  if (error) throw error
  const accounts = (data ?? []) as UploadAccount[]
  // Own accounts first.
  return [...accounts.filter((a) => a.owner_user_id === userId), ...accounts.filter((a) => a.owner_user_id !== userId)]
}

/** "VCB · ****6789 · NGUYEN VAN A" */
export function accountLabel(account: Pick<UploadAccount, "bank_bin" | "account_number" | "account_name">): string {
  const bank = bankByBin(account.bank_bin)?.shortName ?? account.bank_bin ?? "?"
  const number = account.account_number ? `****${account.account_number.slice(-4)}` : "—"
  return [bank, number, account.account_name].filter(Boolean).join(" · ")
}

/** Labels of the accounts batches belong to, by id (accounts the caller may read). */
export async function accountLabels(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return new Map()
  const { data, error } = await db
    .from("receiving_accounts")
    .select("id, bank_bin, account_number, account_name")
    .in("id", unique)
  if (error) throw error
  return new Map(((data ?? []) as (UploadAccount & { id: string })[]).map((a) => [a.id, accountLabel(a)]))
}

// ---------------------------------------------------------------------------
// Batches and rows
// ---------------------------------------------------------------------------

export interface StatementBatch {
  id: string
  batch_no: number
  receiving_account_id: string
  parser: string
  period_from: string | null
  period_to: string | null
  row_count: number
  staged_at: string
  imported_at: string | null
}

const BATCH_COLUMNS =
  "id, batch_no, receiving_account_id, parser, period_from, period_to, row_count, staged_at, imported_at"

export interface StatementRowView {
  id: string
  import_batch_id: string
  row_no: number
  booked_at: string
  booked_date_only: boolean
  direction: "in" | "out"
  amount: number
  description: string | null
  counterparty_name: string | null
  counterparty_account_masked: string | null
  balance_after: number | null
  provider_tx_id: string | null
  status: RowStatus
  ambiguous_reason: AmbiguousReason | null
  bank_transaction_id: string | null
  duplicate_of_row_id: string | null
  candidate_row_id: string | null
  resolution: Resolution | null
  resolved_at: string | null
  resolution_note: string | null
}

const ROW_COLUMNS =
  "id, import_batch_id, row_no, booked_at, booked_date_only, direction, amount, description, counterparty_name, " +
  "counterparty_account_masked, balance_after, provider_tx_id, status, ambiguous_reason, bank_transaction_id, " +
  "duplicate_of_row_id, candidate_row_id, resolution, resolved_at, resolution_note"

/** bigint columns may arrive as strings, depending on the PostgREST setup. */
function toRow(row: StatementRowView): StatementRowView {
  return {
    ...row,
    amount: Number(row.amount),
    balance_after: row.balance_after === null ? null : Number(row.balance_after),
  }
}

/** The latest batches the caller may read (their accounts', or all for finance/admin staff). */
export async function listBatches(db: Db, limit = 30): Promise<StatementBatch[]> {
  const { data, error } = await db
    .from("statement_import_batches")
    .select(BATCH_COLUMNS)
    .order("batch_no", { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as StatementBatch[]
}

export async function getBatch(db: Db, id: string): Promise<StatementBatch | null> {
  const { data, error } = await db.from("statement_import_batches").select(BATCH_COLUMNS).eq("id", id).maybeSingle()
  if (error) throw error
  return data as StatementBatch | null
}

/** PostgREST returns at most this many rows per request on Supabase. */
const PAGE = 1000

/** Every row of a batch (at most 5 000), in file order. */
export async function listBatchRows(db: Db, batchId: string): Promise<StatementRowView[]> {
  const rows: StatementRowView[] = []
  for (let from = 0; from < 5000; from += PAGE) {
    const { data, error } = await db
      .from("statement_import_rows")
      .select(ROW_COLUMNS)
      .eq("import_batch_id", batchId)
      .order("row_no", { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    const page = (data ?? []) as unknown as StatementRowView[]
    rows.push(...page.map(toRow))
    if (page.length < PAGE) break
  }
  return rows
}

/**
 * How many rows of each batch still wait for staff: one exact count per
 * batch, since a single row list would stop at PostgREST's row cap.
 */
export async function countWaitingRows(db: Db, batchIds: readonly string[]): Promise<Map<string, number>> {
  const counts = await Promise.all(
    batchIds.map(async (id) => {
      const { count, error } = await db
        .from("statement_import_rows")
        .select("id", { count: "exact", head: true })
        .eq("import_batch_id", id)
        .eq("status", "ambiguous")
      if (error) throw error
      return [id, count ?? 0] as const
    })
  )
  return new Map(counts)
}

export interface QueueRow extends StatementRowView {
  batch: StatementBatch
}

const QUEUE_COLUMNS = `${ROW_COLUMNS}, batch:statement_import_batches(${BATCH_COLUMNS})`

/**
 * Rows waiting for staff, oldest batch first (finance/admin; owners see their
 * own), and how many wait in all.
 */
export async function listAmbiguousRows(db: Db, limit = 50): Promise<{ rows: QueueRow[]; total: number }> {
  const { data, error, count } = await db
    .from("statement_import_rows")
    .select(QUEUE_COLUMNS, { count: "exact" })
    .eq("status", "ambiguous")
    .order("created_at", { ascending: true })
    .order("row_no", { ascending: true })
    .limit(limit)
  if (error) throw error
  const rows = ((data ?? []) as unknown as QueueRow[]).map((row) => ({ ...toRow(row), batch: row.batch }))
  return { rows, total: count ?? rows.length }
}

/** Rows staff resolved, most recent first. */
export async function listResolvedRows(db: Db, limit = 30): Promise<QueueRow[]> {
  const { data, error } = await db
    .from("statement_import_rows")
    .select(QUEUE_COLUMNS)
    .not("resolved_at", "is", null)
    .order("resolved_at", { ascending: false })
    .limit(limit)
  if (error) throw error
  return ((data ?? []) as unknown as QueueRow[]).map((row) => ({ ...toRow(row), batch: row.batch }))
}

/** Rows by id (the earlier rows that queued rows line up with). */
export async function getRows(db: Db, ids: readonly string[]): Promise<Map<string, StatementRowView>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return new Map()
  const { data, error } = await db.from("statement_import_rows").select(ROW_COLUMNS).in("id", unique)
  if (error) throw error
  return new Map(((data ?? []) as unknown as StatementRowView[]).map((row) => [row.id, toRow(row)]))
}

// ---------------------------------------------------------------------------
// Recorded transactions a queued row may repeat
// ---------------------------------------------------------------------------

export interface RecordedTransaction {
  id: string
  provider_tx_id: string
  booked_at: string
  booked_date_only: boolean
  amount: number
  description: string | null
  counterparty_name: string | null
  source: string
}

/** How far around a queued row to look for the transaction it may repeat (the database's orphan window). */
export const DUPLICATE_WINDOW_DAYS = 31

/** How many duplicate targets the queue shows per row. */
export const DUPLICATE_TARGETS_SHOWN = 20

const TARGET_COLUMNS = "id, provider_tx_id, booked_at, booked_date_only, amount, description, counterparty_name, source"

export interface DuplicateTargets {
  /** Closest to the row's date first; the candidate's transaction always among them. */
  shown: RecordedTransaction[]
  /** All transactions in the window, shown or not. */
  total: number
}

/**
 * Transactions of the row's account with its direction and amount, booked
 * within DUPLICATE_WINDOW_DAYS of it: what give.resolve_statement_import_row
 * accepts as the transaction a duplicate repeats (it checks again). Common
 * amounts give many, so the closest in time come first, and the transaction
 * of the earlier row the queued row lines up with (`includeId`) is always
 * shown.
 */
export async function listDuplicateTargets(
  db: Db,
  row: Pick<StatementRowView, "direction" | "amount" | "booked_at">,
  accountId: string,
  includeId: string | null = null
): Promise<DuplicateTargets> {
  const window = DUPLICATE_WINDOW_DAYS * 86_400_000
  const at = new Date(row.booked_at).getTime()
  const rowAt = new Date(at).toISOString()
  const query = (columns: string, options?: { count: "exact"; head: true }) =>
    db
      .from("bank_transactions")
      .select(columns, options)
      .eq("receiving_account_id", accountId)
      .eq("direction", row.direction)
      .eq("amount", row.amount)
  // The closest on each side of the row's time, and how many in the window.
  const [before, after, counted] = await Promise.all([
    query(TARGET_COLUMNS)
      .gte("booked_at", new Date(at - window).toISOString())
      .lte("booked_at", rowAt)
      .order("booked_at", { ascending: false })
      .limit(DUPLICATE_TARGETS_SHOWN),
    query(TARGET_COLUMNS)
      .gt("booked_at", rowAt)
      .lte("booked_at", new Date(at + window).toISOString())
      .order("booked_at", { ascending: true })
      .limit(DUPLICATE_TARGETS_SHOWN),
    query("id", { count: "exact", head: true })
      .gte("booked_at", new Date(at - window).toISOString())
      .lte("booked_at", new Date(at + window).toISOString()),
  ])
  for (const result of [before, after, counted]) if (result.error) throw result.error
  const distance = (tx: RecordedTransaction) => Math.abs(new Date(tx.booked_at).getTime() - at)
  const near = ([...(before.data ?? []), ...(after.data ?? [])] as unknown as RecordedTransaction[]).map((tx) => ({
    ...tx,
    amount: Number(tx.amount),
  }))
  let total = counted.count ?? near.length
  let shown = near.sort((a, b) => distance(a) - distance(b)).slice(0, DUPLICATE_TARGETS_SHOWN)
  if (includeId && !shown.some((tx) => tx.id === includeId)) {
    const extra = await db
      .from("bank_transactions")
      .select(TARGET_COLUMNS)
      .eq("id", includeId)
      .eq("receiving_account_id", accountId)
      .eq("direction", row.direction)
      .eq("amount", row.amount)
      .maybeSingle()
    if (extra.error) throw extra.error
    if (extra.data) {
      const tx = extra.data as RecordedTransaction
      shown = [{ ...tx, amount: Number(tx.amount) }, ...shown.slice(0, DUPLICATE_TARGETS_SHOWN - 1)]
      // Outside the window it was not counted.
      if (distance(tx) > window) total += 1
    }
  }
  return { shown, total: Math.max(total, shown.length) }
}

/**
 * Staff-only Tingee provenance context for `/admin/statements` (`dbService()`
 * only, after `isStaff(db, FINANCE_ROLES)` has succeeded; DOS/Give#57).
 */
export interface TingeeQueueContext {
  /** Unique queued `receiving_account_id`s that have any `source = 'tingee'` provenance row. */
  tingeeAccountIds: Set<string>
  /** Shown duplicate-target `bank_transaction_id`s that have a `source = 'tingee'` provenance row. */
  tingeeSourceTxIds: Set<string>
}

const TINGEE_TX_CHUNK_SIZE = 100

/**
 * Reads bounded Tingee provenance for the queued `/admin/statements` page:
 * one `limit(1)` probe per unique queued account, plus chunked `.in()` lookups
 * for shown duplicate-target transaction IDs (catching statement-first,
 * Tingee-second paired rows whose `bank_transactions.source` is still
 * `'statement_import'`).
 */
export async function getTingeeQueueContext(
  service: Db,
  accountIds: readonly string[],
  shownTxIds: readonly string[]
): Promise<TingeeQueueContext> {
  const uniqueAccounts = [...new Set(accountIds.filter(isUuid))]
  const uniqueTxIds = [...new Set(shownTxIds.filter(isUuid))]

  const txChunks: string[][] = []
  for (let i = 0; i < uniqueTxIds.length; i += TINGEE_TX_CHUNK_SIZE) {
    txChunks.push(uniqueTxIds.slice(i, i + TINGEE_TX_CHUNK_SIZE))
  }

  const [accountFlags, txSourceChunks] = await Promise.all([
    Promise.all(
      uniqueAccounts.map(async (accountId) => {
        const { data, error } = await service
          .from("bank_transaction_sources")
          .select("receiving_account_id")
          .eq("receiving_account_id", accountId)
          .eq("source", "tingee")
          .limit(1)
        if (error) {
          console.error("bank_transaction_sources account lookup failed:", error.code ?? "unknown")
          // Table not migrated yet: fail open; transient DB error: fail closed so staff still confirm.
          return error.code === "42P01" || error.code === "PGRST205" ? null : accountId
        }
        return Array.isArray(data) && data.length > 0 ? accountId : null
      })
    ),
    Promise.all(
      txChunks.map(async (chunk) => {
        const { data, error } = await service
          .from("bank_transaction_sources")
          .select("bank_transaction_id")
          .in("bank_transaction_id", chunk)
          .eq("source", "tingee")
        if (error) {
          console.error("bank_transaction_sources tx lookup failed:", error.code ?? "unknown")
          return [] as string[]
        }
        return ((data ?? []) as { bank_transaction_id: string }[]).map((row) => row.bank_transaction_id)
      })
    ),
  ])

  return {
    tingeeAccountIds: new Set(accountFlags.filter((id): id is string => id !== null)),
    tingeeSourceTxIds: new Set(txSourceChunks.flat()),
  }
}

/** "+200.000 ₫" or "−50.000 ₫" */
export function signedAmount(direction: "in" | "out", amount: number): string {
  return `${direction === "in" ? "+" : "−"}${formatVnd(amount)}`
}

// ---------------------------------------------------------------------------
// Audit trail (admin only under RLS)
// ---------------------------------------------------------------------------

export interface AuditEntry {
  id: number
  actor_id: string | null
  action: string
  entity: string
  entity_id: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  created_at: string
}

export const RECONCILIATION_AUDIT_ACTIONS = [
  "statement_import_row.resolve",
  "bank_transaction.manual_match",
  "bank_transaction.explain_inbound",
  // An explanation corrected to a contribution (DOS/Give#71) or returned to unmatched (DOS/Give#196).
  "bank_transaction.correct_explanation",
  "bank_transaction.return_explanation",
  // DOS/Give#57: rows the system imported once a gap was filled, threshold changes,
  // and Tingee cross-channel bank ID rules / bank reference enrichment.
  "statement_import_row.balance_confirmed",
  "statement_review_settings.update",
  "campaign_statement_trust.restore",
  "tingee_bank_id_rule.set",
  "bank_transaction_source.enrich_bank_reference",
] as const

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "statement_import_row.resolve": "Xử lý dòng sao kê",
  "bank_transaction.manual_match": "Khớp tay giao dịch",
  "bank_transaction.explain_inbound": "Giải trình tiền vào không phải tiền ủng hộ",
  "bank_transaction.correct_explanation": "Sửa giải trình thành tiền ủng hộ",
  "bank_transaction.return_explanation": "Đưa giải trình về chưa khớp",
  "statement_import_row.balance_confirmed": "Tự nhập dòng sao kê khi số dư đã khớp",
  "statement_review_settings.update": "Đổi ngưỡng duyệt sao kê",
  "campaign_statement_trust.restore": "Khôi phục tin cậy sao kê của chiến dịch",
  "tingee_bank_id_rule.set": "Cập nhật quy tắc khớp mã ngân hàng Tingee",
  "bank_transaction_source.enrich_bank_reference": "Bổ sung mã tham chiếu ngân hàng từ Tingee",
}

/** The latest reconciliation audit entries. give.audit_log is readable by admins only; others get none. */
export async function listReconciliationAudit(db: Db, limit = 50): Promise<AuditEntry[]> {
  const { data, error } = await db
    .from("audit_log")
    .select("id, actor_id, action, entity, entity_id, before, after, created_at")
    .in("action", [...RECONCILIATION_AUDIT_ACTIONS])
    .order("id", { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as AuditEntry[]
}

/** One-line summary of a reconciliation audit entry for /admin/statements. */
export function reconciliationAuditSummary(entry: AuditEntry): string {
  const after = entry.after ?? {}
  if (entry.action === "statement_import_row.resolve") {
    const label = resolutionLabel(typeof after.resolution === "string" ? after.resolution : null)
    const note = typeof after.note === "string" ? after.note : ""
    return `${label}${after.override_candidate === true ? " (xác nhận khác dòng trước)" : ""}: ${note}`
  }
  if (entry.action === "statement_import_row.balance_confirmed") {
    const before = entry.before ?? {}
    return `Dòng ${String(before.row_no ?? "—")} (${ambiguousReasonLabel(typeof before.reason === "string" ? before.reason : null)}) được nhập tự động: sao kê lần tải #${String(after.confirmed_by_batch_no ?? "—")} lấp khoảng trống và số dư khớp`
  }
  if (entry.action === "statement_review_settings.update") {
    const before = entry.before ?? {}
    const note = typeof after.note === "string" ? after.note : ""
    if (entry.entity_id === "daily_limit_vnd") {
      return `Giới hạn mỗi ngày từ ${formatVnd(Number(before.daily_limit_vnd ?? 0))} thành ${formatVnd(Number(after.daily_limit_vnd ?? 0))}: ${note}`
    }
    return `Ngưỡng duyệt từ ${formatVnd(Number(before.threshold_vnd ?? 0))} thành ${formatVnd(Number(after.threshold_vnd ?? 0))}: ${note}`
  }
  if (entry.action === "campaign_statement_trust.restore") {
    const before = entry.before ?? {}
    const note = typeof after.note === "string" ? after.note : ""
    return `Chiến dịch ${entry.entity_id} được khôi phục sau ${String(before.rejected_rows ?? "—")} dòng bị từ chối: ${note}`
  }
  if (entry.action === "tingee_bank_id_rule.set") {
    const bank = bankByBin(entry.entity_id)?.shortName ?? entry.entity_id
    const proven =
      after.id_equality_proven === true ? "đã chứng minh trùng mã giao dịch" : "chưa chứng minh trùng mã giao dịch"
    const note = typeof after.evidence_note === "string" ? after.evidence_note : ""
    return note ? `${bank}: ${proven}: ${note}` : `${bank}: ${proven}`
  }
  if (entry.action === "bank_transaction_source.enrich_bank_reference") {
    const ref = typeof after.bank_reference === "string" ? after.bank_reference : "—"
    const via = after.via === "reconcile" ? "đối soát Tingee" : after.via === "webhook" ? "webhook Tingee" : "Tingee"
    return `Bổ sung mã tham chiếu ${ref} cho giao dịch ${String(after.bank_transaction_id ?? "—")} qua ${via}`
  }
  if (entry.action === "bank_transaction.manual_match") {
    return `${formatVnd(Number(after.amount ?? 0))} chuyển từ "chưa khớp" sang "đã khớp", lượt ủng hộ ${String(after.contribution_id ?? "—")}`
  }
  if (entry.action === "bank_transaction.explain_inbound") {
    const kind = typeof after.kind === "string" ? inboundExplanationLabel(after.kind) : "—"
    const reason = typeof after.reason === "string" ? after.reason : ""
    const evidence = typeof after.evidence === "string" ? after.evidence : ""
    return `${formatVnd(Number(after.amount ?? 0))} chuyển từ "chưa khớp" sang "không phải tiền ủng hộ" (${kind}): ${reason}. Bằng chứng: ${evidence}`
  }
  if (entry.action === "bank_transaction.correct_explanation") {
    const reason = typeof after.reason === "string" ? after.reason : ""
    return `${formatVnd(Number(after.amount ?? 0))} chuyển từ "không phải tiền ủng hộ" sang "đã khớp", lượt ủng hộ ${String(after.contribution_id ?? "—")}: ${reason}`
  }
  if (entry.action === "bank_transaction.return_explanation") {
    const before = entry.before ?? {}
    const kind = typeof before.kind === "string" ? inboundExplanationLabel(before.kind) : "—"
    const reason = typeof after.reason === "string" ? after.reason : ""
    return `${formatVnd(Number(after.amount ?? 0))} chuyển từ "không phải tiền ủng hộ" (${kind}) về "chưa khớp": ${reason}`
  }
  return ""
}

// ---------------------------------------------------------------------------
// Void rows and candidates (DOS/Give#78)
// ---------------------------------------------------------------------------

/**
 * A row that stands for no transaction of the account: resolved as
 * not_a_transaction, or a staged duplicate of such a row (links are one hop).
 * `rows` must hold the row a duplicate points at; one missing from it is not
 * known to be void.
 */
export function isVoidRow(
  row: Pick<StatementRowView, "status" | "duplicate_of_row_id">,
  rows: ReadonlyMap<string, Pick<StatementRowView, "status">>
): boolean {
  if (row.status === "not_a_transaction") return true
  return row.duplicate_of_row_id !== null && rows.get(row.duplicate_of_row_id)?.status === "not_a_transaction"
}

/**
 * The candidates a queued row may be offered: every candidate that is not a
 * void row. Staging sets a candidate once and never changes it, so a row
 * queued before its candidate was voided still names it; the database never
 * pairs new rows with a void row, and neither does the queue.
 */
export function withoutVoidCandidates(
  candidates: ReadonlyMap<string, StatementRowView>,
  duplicateTargets: ReadonlyMap<string, Pick<StatementRowView, "status">>
): Map<string, StatementRowView> {
  return new Map([...candidates].filter(([, row]) => !isVoidRow(row, duplicateTargets)))
}

/**
 * The earlier rows that queued rows line up with: the ones the queue may
 * show, by id, and the ids of candidates that are void rows (offered to no
 * one; an import of such a row confirms "a different transaction" by itself,
 * since there is nothing it could repeat).
 */
export async function getCandidateRows(
  db: Db,
  ids: readonly string[]
): Promise<{ rows: Map<string, StatementRowView>; voidIds: Set<string> }> {
  const candidates = await getRows(db, ids)
  const targets = await getRows(
    db,
    [...candidates.values()].map((row) => row.duplicate_of_row_id).filter((id): id is string => Boolean(id))
  )
  const rows = withoutVoidCandidates(candidates, targets)
  return { rows, voidIds: new Set([...candidates.keys()].filter((id) => !rows.has(id))) }
}

// ---------------------------------------------------------------------------
// Self-review (DOS/Give#78, DOS/DOS.Me 20261116120000)
// ---------------------------------------------------------------------------

export interface AccountBindingView {
  receiving_account_id: string
  bound_at: string
  released_at: string | null
  /** The bound campaign's organizer; null when the campaign cannot be read. */
  organizer_id: string | null
}

/**
 * Every binding (current and past) of the accounts, with its campaign's
 * organizer. Finance/admin read every binding; campaigns.organizer_id is not
 * readable by authenticated, so it comes through give.managed_campaigns
 * (campaignOrganizers), which returns every campaign to staff.
 */
export async function listAccountBindings(db: Db, accountIds: readonly string[]): Promise<AccountBindingView[]> {
  const unique = [...new Set(accountIds)]
  if (unique.length === 0) return []
  const { data, error } = await db
    .from("account_bindings")
    .select("receiving_account_id, campaign_id, bound_at, released_at")
    .in("receiving_account_id", unique)
  if (error) throw error
  const bindings = (data ?? []) as (Omit<AccountBindingView, "organizer_id"> & { campaign_id: string })[]
  const organizers = await campaignOrganizers(
    db,
    bindings.map((b) => b.campaign_id)
  )
  return bindings.map(({ campaign_id, ...binding }) => ({
    ...binding,
    organizer_id: organizers.get(campaign_id) ?? null,
  }))
}

/** The owner of each account, by account id. */
export async function accountOwners(db: Db, accountIds: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(accountIds)]
  if (unique.length === 0) return new Map()
  const { data, error } = await db.from("receiving_accounts").select("id, owner_user_id").in("id", unique)
  if (error) throw error
  return new Map(((data ?? []) as { id: string; owner_user_id: string }[]).map((a) => [a.id, a.owner_user_id]))
}

const DAY_MS = 86_400_000

/**
 * Whether a statement row is the viewer's own money, which
 * give.resolve_statement_import_row refuses to let them resolve
 * (GIVE_SELF_REVIEW): they own the account, or organize a campaign the
 * account is bound to now, or was bound to when the row was booked (a
 * date-only row of the binding day counts), or, for an outgoing row, whose
 * binding ended before it with no later binding started by then (a refund or
 * payout after a swap). The same rule as the database, which checks it again.
 */
export function isOwnStatementRow(
  row: Pick<StatementRowView, "booked_at" | "booked_date_only" | "direction">,
  accountId: string,
  userId: string,
  owners: ReadonlyMap<string, string>,
  bindings: readonly AccountBindingView[]
): boolean {
  if (owners.get(accountId) === userId) return true
  const booked = new Date(row.booked_at).getTime()
  const ofAccount = bindings.filter((b) => b.receiving_account_id === accountId)
  return ofAccount.some((b) => {
    if (b.organizer_id !== userId) return false
    if (b.released_at === null) return true
    const bound = new Date(b.bound_at).getTime()
    const started = bound <= booked || (row.booked_date_only && bound < booked + DAY_MS)
    if (!started) return false
    if (new Date(b.released_at).getTime() > booked) return true
    return (
      row.direction === "out" &&
      !ofAccount.some((o) => {
        const at = new Date(o.bound_at).getTime()
        return at > bound && at <= booked
      })
    )
  })
}
