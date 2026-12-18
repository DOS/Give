import type { Db } from "@/lib/campaigns"
import { isUploadCode, uploadErrorMessage, type AuditEntry } from "@/lib/statement-import"

/**
 * Parked inbound events for finance/admin staff (DOS/Give#73): events whose
 * automatic attempts are used up (DOS-Me migration 20261103180000). Staff
 * send one back to the reprocess cron (give.retry_inbound_event) or end it
 * with a note (give.dismiss_inbound_event, 20261104100000). Both are written
 * to give.audit_log.
 */

export interface ParkedInboundEvent {
  id: string
  channel: string
  dedupe_key: string
  received_at: string
  attempts: number
  last_attempt_at: string | null
  last_error: string | null
  parked_at: string
}

/** Events shown at once, oldest parked first. */
export const PARKED_PAGE = 100
/** give.dismiss_inbound_event keeps notes up to this many characters. */
export const MAX_DISMISS_NOTE_LENGTH = 1000

export const INBOUND_CHANNEL_LABELS: Record<string, string> = {
  statement_import: "Sao kê tải lên",
  tingee: "Tingee",
  bank_api: "API ngân hàng",
  payos: "PayOS",
  crypto: "Tiền mã hóa",
}

export const INBOUND_AUDIT_ACTIONS = [
  "inbound_event.retry",
  "inbound_event.dismiss",
  "tingee_reconcile_alert.dismiss",
] as const

export const INBOUND_AUDIT_LABELS: Record<string, string> = {
  "inbound_event.retry": "Gửi lại để xử lý tự động",
  "inbound_event.dismiss": "Bỏ qua sự kiện",
  "tingee_reconcile_alert.dismiss": "Đánh dấu đã xử lý cảnh báo đối soát Tingee",
}

/** Allowlisted `give.tingee_reconcile_alerts.alert_code` values (DOS/Give#855). */
export const TINGEE_RECONCILE_ALERT_CODES = [
  "reconcile_conflict_for_staff",
  "reconcile_ambiguous_for_staff",
  "card_payment_refused",
  "non_vnd_refused",
  "unsupported_cash_flow_source",
  "account_mismatch",
  "normalize_failed",
  "inactive_link",
  "plan_lapsed",
  "api_error",
  "rpc_error",
  "give_tx_missing_in_tingee",
  "incomplete_paging",
] as const

export type TingeeReconcileAlertCode = (typeof TINGEE_RECONCILE_ALERT_CODES)[number]

export interface TingeeReconcileAlert {
  id: string
  receiving_account_id: string
  tingee_link_id: string | null
  alert_code: string
  severity: "warning" | "error"
  dedupe_ref: string
  transaction_id: string | null
  details: Record<string, unknown>
  occurrence_count: number
  first_seen_at: string
  last_seen_at: string
  dismissed_at: string | null
  dismissed_by: string | null
  dismiss_note: string | null
}

/** Explicit columns granted to `authenticated` on `give.tingee_reconcile_alerts`. */
export const TINGEE_RECONCILE_ALERT_COLUMNS =
  "id, receiving_account_id, tingee_link_id, alert_code, severity, dedupe_ref, transaction_id, details, occurrence_count, first_seen_at, last_seen_at, dismissed_at, dismissed_by, dismiss_note"

export const RECONCILE_ALERTS_PAGE = 100

const RECONCILE_ALERT_LABELS: Record<TingeeReconcileAlertCode, string> = {
  reconcile_conflict_for_staff:
    "Giao dịch Tingee mâu thuẫn dữ liệu với giao dịch đã ghi từ sao kê, cần bộ phận tài chính đối chiếu.",
  reconcile_ambiguous_for_staff:
    "Giao dịch Tingee trùng khớp nhiều dòng sao kê cùng lúc, cần bộ phận tài chính xác định đúng giao dịch.",
  card_payment_refused:
    "Từ chối giao dịch thanh toán bằng thẻ qua Tingee (Give chỉ nhận chuyển khoản ngân hàng trực tiếp vào tài khoản tổ chức).",
  non_vnd_refused: "Từ chối giao dịch không phải tiền đồng Việt Nam (VND) từ Tingee.",
  unsupported_cash_flow_source:
    "Từ chối giao dịch từ nguồn tiền chưa được hỗ trợ trên Tingee (chỉ hỗ trợ chuyển khoản ngân hàng).",
  account_mismatch: "Giao dịch hoặc liên kết Tingee không khớp ngân hàng hoặc số tài khoản nhận đã đăng ký trên Give.",
  normalize_failed: "Không đọc được định dạng dữ liệu giao dịch từ Tingee để ghi nhận tự động.",
  inactive_link: "Liên kết tự động Tingee của tài khoản nhận đang không hoạt động, bị khóa hoặc cấu hình không hợp lệ.",
  plan_lapsed: "Gói dịch vụ hoặc quyền truy cập Tingee của tài khoản có dấu hiệu hết hạn hay bị tạm ngưng.",
  api_error: "Gặp lỗi khi truy vấn dữ liệu đối soát từ hệ thống Tingee.",
  rpc_error: "Gặp lỗi cơ sở dữ liệu khi lưu giao dịch trong phiên đối soát tự động Tingee.",
  give_tx_missing_in_tingee:
    "Có giao dịch đã ghi nhận trên Give nhưng không xuất hiện trong danh sách trả về từ Tingee.",
  incomplete_paging:
    "Phiên đối soát Tingee chưa tải trọn vẹn toàn bộ trang giao dịch (quá giới hạn trang, thiếu dữ liệu hoặc quá thời gian).",
}

/** Plain-Vietnamese description of a Tingee reconcile alert code for finance/admin staff. */
export function reconcileAlertLabel(code: string | null | undefined): string {
  if (!code) return "Cảnh báo đối soát Tingee cần bộ phận tài chính kiểm tra."
  if (Object.hasOwn(RECONCILE_ALERT_LABELS, code)) {
    return RECONCILE_ALERT_LABELS[code as TingeeReconcileAlertCode]
  }
  return "Cảnh báo đối soát Tingee cần bộ phận tài chính kiểm tra."
}

export interface OpenTingeeReconcileAlertsResult {
  alerts: TingeeReconcileAlert[]
  isTruncated: boolean
}

/**
 * Open (undismissed) Tingee reconciliation staff alerts, most recently seen
 * first (`give.tingee_reconcile_alerts` RLS restricts reads to finance/admin).
 * Fetches `RECONCILE_ALERTS_PAGE + 1` rows so callers can detect truncation
 * without an extra exact-count query.
 *
 * Pre-migration safe: returns `{ alerts: [], isTruncated: false }` ONLY on
 * missing-table codes (`42P01`, `PGRST205`); rethrows JWT (`PGRST301`/`PGRST303`)
 * and other DB errors so callers fail closed.
 */
export async function listOpenTingeeReconcileAlerts(db: Db): Promise<OpenTingeeReconcileAlertsResult> {
  const { data, error } = await db
    .from("tingee_reconcile_alerts")
    .select(TINGEE_RECONCILE_ALERT_COLUMNS)
    .is("dismissed_at", null)
    .order("last_seen_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(RECONCILE_ALERTS_PAGE + 1)
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") {
      return { alerts: [], isTruncated: false }
    }
    throw error
  }
  const rows = (data ?? []) as unknown as TingeeReconcileAlert[]
  const isTruncated = rows.length > RECONCILE_ALERTS_PAGE
  return {
    alerts: isTruncated ? rows.slice(0, RECONCILE_ALERTS_PAGE) : rows,
    isTruncated,
  }
}

/**
 * Parked events, oldest first. give.parked_inbound_events runs with the
 * caller's rights, so inbound_events RLS shows them to finance/admin staff
 * only; it carries no payloads.
 */
export async function listParkedInbound(db: Db): Promise<{ events: ParkedInboundEvent[]; total: number }> {
  const { data, error, count } = await db
    .from("parked_inbound_events")
    .select("id, channel, dedupe_key, received_at, attempts, last_attempt_at, last_error, parked_at", {
      count: "exact",
    })
    .order("parked_at", { ascending: true })
    .limit(PARKED_PAGE)
  if (error) throw error
  const events = (data ?? []) as ParkedInboundEvent[]
  return { events, total: count ?? events.length }
}

/** One parked event as the caller sees it, or null when it is not parked (or not visible). */
export async function getParkedInbound(db: Db, id: string): Promise<ParkedInboundEvent | null> {
  const { data, error } = await db
    .from("parked_inbound_events")
    .select("id, channel, dedupe_key, received_at, attempts, last_attempt_at, last_error, parked_at")
    .eq("id", id)
    .maybeSingle()
  if (error) throw error
  return (data as ParkedInboundEvent | null) ?? null
}

const STATEMENT_KEY =
  /^v1:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):[0-9a-f]{64}(?::part(\d{1,4})of(\d{1,4}):\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2})?$/

/**
 * The receiving account and part of a statement upload's event, read from its
 * dedupe key (v1:<account>:<file sha256>[:part<i>of<n>:<first day>..<last day>], see
 * statementPartDedupeKey). Null for keys of other shapes.
 */
export function statementEventRef(
  dedupeKey: string
): { accountId: string; part: { number: number; count: number } | null } | null {
  const match = STATEMENT_KEY.exec(dedupeKey)
  if (!match) return null
  const part = match[2] ? { number: Number(match[2]), count: Number(match[3]) } : null
  return { accountId: match[1], part }
}

/** Why an event was parked, in words for staff. The stored code is shown next to it. */
export function parkedReasonLabel(code: string | null): string {
  if (!code) return "Không có mã lỗi."
  if (code === "processing_timeout") return "Lần nào xử lý cũng quá thời gian cho phép."
  if (code === "processing_failed")
    return "Lỗi khi xử lý, không có mã lỗi cụ thể (có thể do mất kết nối cơ sở dữ liệu)."
  if (code.startsWith("processing_unfinished")) {
    return "Lần xử lý cuối không kết thúc (máy chủ dừng giữa chừng) và đã hết lượt thử."
  }
  if (code === "STATEMENT_PAYLOAD_INVALID") {
    return "Phiên bản Give hiện tại không đọc được dữ liệu đã lưu của sự kiện này. Tải lại đúng file sao kê sẽ xử lý lại nó."
  }
  if (code === "GIVE_NOT_ALLOWED") {
    return "Người tải sao kê lên không còn quyền với tài khoản nhận này. Người có quyền tải lại đúng file sẽ xử lý tiếp."
  }
  if (code === "GIVE_ACCOUNT_NOT_FOUND") return "Không tìm thấy tài khoản nhận của sao kê."
  if (code === "STATEMENT_PART_WAITING") {
    return "Phần trước của cùng file sao kê chưa được nhập, nên phần này chờ. Xử lý phần trước (gửi lại hoặc bỏ qua) trước."
  }
  if (code === "TINGEE_TX_NOT_INDEXED_YET") {
    return "Tingee Open API chưa trả về giao dịch khớp với webhook này sau khi thử lại."
  }
  if (code === "TINGEE_UNKNOWN_ACCOUNT") {
    return "Không tìm thấy liên kết tài khoản Tingee đang hoạt động khớp với webhook này."
  }
  if (code === "TINGEE_UNSUPPORTED_CASH_FLOW_SOURCE" || code === "TINGEE_UNSUPPORTED_CURRENCY") {
    return "Giao dịch Tingee không phải chuyển khoản ngân hàng VND trực tiếp vào tài khoản tổ chức."
  }
  if (code === "TINGEE_API_MISMATCH" || code.startsWith("TINGEE_MISMATCH_")) {
    return "Dữ liệu webhook Tingee không khớp với bản ghi đối chiếu trên Tingee Open API."
  }
  if (code === "TINGEE_CONFLICT_FOR_STAFF" || code === "TINGEE_AMBIGUOUS_FOR_STAFF") {
    return "Giao dịch Tingee trùng tham chiếu hoặc mâu thuẫn với sao kê, cần bộ phận tài chính đối soát."
  }
  if (code.startsWith("TINGEE_")) {
    return "Sự kiện Tingee không hợp lệ hoặc cần bộ phận tài chính kiểm tra."
  }
  if (isUploadCode(code) || code.startsWith("GIVE_")) return uploadErrorMessage(code)
  return "Lỗi khác."
}

/** The latest retries and dismissals. give.audit_log is readable by admins only; others get none. */
export async function listInboundAudit(db: Db, limit = 50): Promise<AuditEntry[]> {
  const { data, error } = await db
    .from("audit_log")
    .select("id, actor_id, action, entity, entity_id, before, after, created_at")
    .in("action", [...INBOUND_AUDIT_ACTIONS])
    .order("id", { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as AuditEntry[]
}
