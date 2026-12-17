import type { Db } from "@/lib/campaigns"
import { buildCsv, csvFilenameSlug, type CsvCell } from "@/lib/csv"
import { formatDateTime } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { INBOUND_AUDIT_LABELS } from "@/lib/inbound"
import { REFUSAL_REASON_LABELS } from "@/lib/reconciliation"
import { roleLabel, type StaffMember } from "@/lib/staff"
import { AUDIT_ACTION_LABELS, type AuditEntry } from "@/lib/statement-import"

/**
 * Unified Admin Audit Log Explorer & Compliance Export helpers for `/admin/audit`
 * and `GET /admin/audit/export` (DOS/Give#421).
 *
 * Security & privacy invariants:
 * - Every query uses the caller-authenticated `dbAs(session.accessToken)` client
 *   with an explicit column list (ZERO `*`, ZERO `dbService()`). `give.audit_log`
 *   RLS restricts SELECT strictly to `give.is_admin(ARRAY['admin'])`.
 * - Every rendered summary and CSV cell passes through recursive key + value
 *   sanitization (`sanitizeAuditPayload`), redacting emails, phones, tokens,
 *   secrets, raw bank memos, bank account numbers, and shipping/personal addresses.
 * - UI pagination is bounded (`ADMIN_AUDIT_MAX_PAGE`) and `PGRST103`-safe; CSV
 *   export uses deterministic `id DESC` keyset pagination bounded at `5,000` rows
 *   with `limit + 1` lookahead (`X-Export-Truncated: true` when more rows exist).
 * - Date bounds (`from`/`to`) are interpreted in Vietnam time (`Asia/Ho_Chi_Minh`,
 *   fixed UTC+07:00) as exact half-open `[gte, lt)` UTC instants.
 */

export const ADMIN_AUDIT_COLUMNS: string = "id, actor_id, action, entity, entity_id, before, after, created_at"

export const ADMIN_AUDIT_PAGE_SIZE = 50
export const ADMIN_AUDIT_MAX_PAGE = 500
export const ADMIN_AUDIT_EXPORT_MAX_ROWS = 5_000
export const ADMIN_AUDIT_EXPORT_BATCH_SIZE = 500

export const ADMIN_AUDIT_YEAR_MIN = 2020
export const ADMIN_AUDIT_YEAR_MAX = 2100

export const REDACTED_VALUE = "[đã ẩn]"
const MAX_SANITIZE_DEPTH = 8
const MAX_STRING_LENGTH = 200
const MAX_SUMMARY_LENGTH = 400
const MAX_ARRAY_PREVIEW = 10

export const ADMIN_AUDIT_DOMAINS = [
  "all",
  "reconciliation",
  "campaigns",
  "accounts",
  "moderation",
  "roles",
  "system",
] as const

export type AdminAuditDomain = (typeof ADMIN_AUDIT_DOMAINS)[number]
export type AdminAuditBucket = Exclude<AdminAuditDomain, "all"> | "other"

export const ADMIN_AUDIT_DOMAIN_LABELS: Record<AdminAuditDomain, string> = {
  all: "Tất cả",
  reconciliation: "Đối soát",
  campaigns: "Chiến dịch",
  accounts: "Tài khoản",
  moderation: "Kiểm duyệt",
  roles: "Phân quyền",
  system: "Hệ thống",
}

export const ADMIN_AUDIT_BUCKET_LABELS: Record<AdminAuditBucket, string> = {
  reconciliation: "Đối soát",
  campaigns: "Chiến dịch",
  accounts: "Tài khoản",
  moderation: "Kiểm duyệt",
  roles: "Phân quyền",
  system: "Hệ thống",
  other: "Khác",
}

/** Allowlisted `give.audit_log.entity` values written across the Give schema. */
export const ADMIN_AUDIT_ENTITIES = [
  "bank_transaction",
  "bank_transaction_source",
  "statement_import_row",
  "statement_review_settings",
  "tingee_bank_id_rule",
  "own_account_transfer",
  "campaign",
  "campaign_ambassador",
  "campaign_faq",
  "campaign_impact_report",
  "campaign_member",
  "campaign_member_invite",
  "reward_tier",
  "receiving_account",
  "account_binding",
  "account_swap_request",
  "organizer",
  "campaign_report",
  "campaign_comment",
  "comment_report",
  "contribution",
  "contribution_message_report",
  "disbursement_evidence",
  "admin",
  "outbox",
  "inbound_event",
] as const

export type AdminAuditEntity = (typeof ADMIN_AUDIT_ENTITIES)[number]

export const ADMIN_AUDIT_ENTITY_LABELS: Record<AdminAuditEntity, string> = {
  bank_transaction: "Giao dịch ngân hàng",
  bank_transaction_source: "Nguồn giao dịch ngân hàng",
  statement_import_row: "Dòng sao kê",
  statement_review_settings: "Ngưỡng duyệt sao kê",
  tingee_bank_id_rule: "Quy tắc khớp mã Tingee",
  own_account_transfer: "Chuyển giữa tài khoản cùng chủ",
  campaign: "Chiến dịch",
  campaign_ambassador: "Đại sứ chiến dịch",
  campaign_faq: "Câu hỏi thường gặp",
  campaign_impact_report: "Báo cáo tác động",
  campaign_member: "Thành viên chiến dịch",
  campaign_member_invite: "Lời mời thành viên",
  reward_tier: "Mức phần thưởng",
  receiving_account: "Tài khoản nhận",
  account_binding: "Liên kết tài khoản",
  account_swap_request: "Yêu cầu đổi tài khoản",
  organizer: "Người tổ chức",
  campaign_report: "Báo cáo chiến dịch",
  campaign_comment: "Bình luận chiến dịch",
  comment_report: "Báo cáo bình luận",
  contribution: "Lượt ủng hộ / lời chúc",
  contribution_message_report: "Báo cáo lời chúc",
  disbursement_evidence: "Ảnh chứng từ",
  admin: "Nhân sự quản trị",
  outbox: "Hàng chờ email",
  inbound_event: "Sự kiện tiền vào",
}

const RECONCILIATION_ENTITIES = [
  "bank_transaction",
  "bank_transaction_source",
  "statement_import_row",
  "statement_review_settings",
  "tingee_bank_id_rule",
  "own_account_transfer",
] as const

const CAMPAIGN_ENTITIES = [
  "campaign",
  "campaign_ambassador",
  "campaign_faq",
  "campaign_impact_report",
  "campaign_member",
  "campaign_member_invite",
  "reward_tier",
] as const

const ACCOUNT_ENTITIES = ["receiving_account", "account_binding", "account_swap_request", "organizer"] as const

const MODERATION_ENTITIES = [
  "campaign_report",
  "campaign_comment",
  "comment_report",
  "contribution",
  "contribution_message_report",
  "disbursement_evidence",
] as const

const SYSTEM_ENTITIES = ["outbox", "inbound_event"] as const

const RECONCILIATION_EXTRA_ACTIONS = ["campaign_statement_trust.restore"] as const
const MODERATION_EXTRA_ACTIONS = ["campaign_reports.moderate"] as const
const SYSTEM_EXTRA_ACTIONS = [
  "campaign.finalize",
  "campaign.finalize_failed",
  "campaign.lapse_pledges",
  "campaign.lapse_failed",
] as const

const CAMPAIGN_EXCLUDED_ACTIONS = [
  ...RECONCILIATION_EXTRA_ACTIONS,
  ...MODERATION_EXTRA_ACTIONS,
  ...SYSTEM_EXTRA_ACTIONS,
] as const

const RECONCILIATION_ENTITY_SET = new Set<string>(RECONCILIATION_ENTITIES)
const CAMPAIGN_ENTITY_SET = new Set<string>(CAMPAIGN_ENTITIES)
const ACCOUNT_ENTITY_SET = new Set<string>(ACCOUNT_ENTITIES)
const MODERATION_ENTITY_SET = new Set<string>(MODERATION_ENTITIES)
const SYSTEM_ENTITY_SET = new Set<string>(SYSTEM_ENTITIES)
const RECONCILIATION_EXTRA_ACTION_SET = new Set<string>(RECONCILIATION_EXTRA_ACTIONS)
const MODERATION_EXTRA_ACTION_SET = new Set<string>(MODERATION_EXTRA_ACTIONS)
const SYSTEM_EXTRA_ACTION_SET = new Set<string>(SYSTEM_EXTRA_ACTIONS)

export const ADMIN_AUDIT_ACTION_LABELS: Record<string, string> = {
  ...AUDIT_ACTION_LABELS,
  ...INBOUND_AUDIT_LABELS,
  ...REFUSAL_REASON_LABELS,
  "admin.grant": "Cấp quyền nhân sự",
  "admin.change": "Đổi quyền nhân sự",
  "admin.revoke": "Thu quyền nhân sự",
  "bank_transaction.explain": "Giải trình khoản chi",
  "bank_transaction.link_returned": "Liên kết khoản chuyển bị trả lại",
  "bank_transaction.own_account_transfer": "Đánh dấu chuyển giữa tài khoản cùng chủ",
  "disbursement.set_milestone": "Gắn khoản chi vào mốc chiến dịch",
  "campaign.transition": "Chuyển trạng thái chiến dịch",
  "campaign.finalize": "Tự động kết thúc chiến dịch",
  "campaign.finalize_failed": "Lỗi tự động kết thúc chiến dịch",
  "campaign.lapse_pledges": "Tự động xử lý cam kết quá hạn",
  "campaign.lapse_failed": "Lỗi xử lý cam kết quá hạn",
  "campaign.payment_requests_stop": "Tạm dừng yêu cầu thanh toán",
  "campaign.payment_requests_resume": "Mở lại yêu cầu thanh toán",
  "campaign.allow_monthly": "Cập nhật ủng hộ định kỳ hằng tháng",
  "campaign.duplicate_draft": "Nhân bản nháp chiến dịch",
  "campaign.prelaunch_public": "Cập nhật trang giới thiệu trước khi mở",
  "campaign.report": "Báo cáo chiến dịch",
  "campaign_reports.moderate": "Xử lý báo cáo chiến dịch",
  "pledge.fulfillment": "Cập nhật giao phần thưởng cam kết",
  "receiving_account.register": "Đăng ký tài khoản nhận",
  "receiving_account.review": "Xét duyệt tài khoản nhận",
  "account_binding.bind": "Gắn tài khoản nhận vào chiến dịch",
  "account_binding.release": "Nhả liên kết tài khoản nhận",
  "account_binding.swap": "Đổi tài khoản nhận của chiến dịch",
  "account_swap.request": "Gửi yêu cầu đổi tài khoản nhận",
  "account_swap.cancel": "Hủy yêu cầu đổi tài khoản nhận",
  "account_swap.reject": "Từ chối yêu cầu đổi tài khoản nhận",
  "organizer.verification": "Xét duyệt xác minh người tổ chức",
  "disbursement_evidence.hide": "Ẩn ảnh chứng từ",
  "disbursement_evidence.unhide": "Hiện lại ảnh chứng từ",
  "campaign_comment.hide": "Ẩn bình luận",
  "campaign_comment.delete": "Xóa bình luận",
  "campaign_comment.report": "Báo cáo bình luận",
  "campaign_comment.moderate_hide": "Kiểm duyệt ẩn bình luận",
  "campaign_comment.moderate_unhide": "Kiểm duyệt hiện lại bình luận",
  "comment_report.resolve": "Xử lý báo cáo bình luận",
  "comment_reports.moderate": "Kiểm duyệt báo cáo bình luận",
  "contribution_message.hide": "Ẩn lời chúc ủng hộ",
  "contribution_message.restore": "Khôi phục lời chúc ủng hộ",
  "contribution_message.report": "Báo cáo lời chúc ủng hộ",
  "contribution_message.moderate_hide": "Kiểm duyệt ẩn lời chúc ủng hộ",
  "contribution_message.moderate_restore": "Kiểm duyệt khôi phục lời chúc",
  "contribution_message_reports.resolve": "Xử lý báo cáo lời chúc",
  "contribution_message_reports.dismiss": "Bỏ qua báo cáo lời chúc",
  "campaign_member_invite.create": "Mời thành viên đồng tổ chức",
  "campaign_member_invite.revoke": "Thu hồi lời mời thành viên",
  "campaign_member.accept": "Chấp nhận lời mời thành viên",
  "campaign_member.remove": "Gỡ thành viên khỏi chiến dịch",
  "ambassador.create": "Tạo liên kết đại sứ",
  "ambassador.update": "Cập nhật đại sứ chiến dịch",
  "campaign_faq.create": "Thêm câu hỏi thường gặp",
  "campaign_faq.update": "Cập nhật câu hỏi thường gặp",
  "campaign_faq.delete": "Xóa câu hỏi thường gặp",
  "campaign_faq.reorder": "Sắp xếp câu hỏi thường gặp",
  "reward_tier.retire": "Ngừng mở mức phần thưởng",
  "outbox.retry": "Gửi lại email trong hàng chờ",
}

export interface AdminAuditFilters {
  domain: AdminAuditDomain
  entity: AdminAuditEntity | null
  entityId: string | null
  /** True when caller supplied a non-empty `entity_id` that is not a valid UUID. */
  invalidEntityId: boolean
  /** Original trimmed `entity_id` input (for rendering back in the filter field when invalid). */
  rawEntityId: string
  /** `"all"`, `"system"` (`actor_id IS NULL`), or a canonical staff UUID. */
  actor: "all" | "system" | string
  /** Inclusive start calendar date in Vietnam time (`YYYY-MM-DD`). */
  from: string | null
  /** Inclusive end calendar date in Vietnam time (`YYYY-MM-DD`). */
  to: string | null
  page: number
}

export interface AdminAuditPageResult {
  entries: AuditEntry[]
  total: number
  page: number
  totalPages: number
  clamped: boolean
}

export interface AdminAuditExportResult {
  rows: AuditEntry[]
  truncated: boolean
}

export interface SanitizedAuditSummary {
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  beforeSummary: string
  afterSummary: string
  changeSummary: string
}

export function isAdminAuditDomain(value: string): value is AdminAuditDomain {
  return (ADMIN_AUDIT_DOMAINS as readonly string[]).includes(value)
}

export function isAdminAuditEntity(value: string): value is AdminAuditEntity {
  return (ADMIN_AUDIT_ENTITIES as readonly string[]).includes(value)
}

export function auditDomainLabel(domain: AdminAuditBucket | AdminAuditDomain): string {
  if (domain === "all") return ADMIN_AUDIT_DOMAIN_LABELS.all
  return Object.hasOwn(ADMIN_AUDIT_BUCKET_LABELS, domain) ? ADMIN_AUDIT_BUCKET_LABELS[domain] : "Khác"
}

export function auditEntityLabel(entity: string): string {
  return Object.hasOwn(ADMIN_AUDIT_ENTITY_LABELS, entity)
    ? ADMIN_AUDIT_ENTITY_LABELS[entity as AdminAuditEntity]
    : entity
}

export function auditActionLabel(action: string): string {
  return Object.hasOwn(ADMIN_AUDIT_ACTION_LABELS, action) ? ADMIN_AUDIT_ACTION_LABELS[action] : action
}

/**
 * Maps an `audit_log` row into its primary domain bucket, matching the exact
 * SQL predicates applied by `applyAdminAuditFilters`.
 */
export function auditDomainOf(entry: Pick<AuditEntry, "entity" | "action">): AdminAuditBucket {
  if (RECONCILIATION_EXTRA_ACTION_SET.has(entry.action)) return "reconciliation"
  if (MODERATION_EXTRA_ACTION_SET.has(entry.action)) return "moderation"
  if (SYSTEM_EXTRA_ACTION_SET.has(entry.action)) return "system"
  if (entry.entity === "admin") return "roles"
  if (RECONCILIATION_ENTITY_SET.has(entry.entity)) return "reconciliation"
  if (CAMPAIGN_ENTITY_SET.has(entry.entity)) return "campaigns"
  if (ACCOUNT_ENTITY_SET.has(entry.entity)) return "accounts"
  if (MODERATION_ENTITY_SET.has(entry.entity)) return "moderation"
  if (SYSTEM_ENTITY_SET.has(entry.entity)) return "system"
  return "other"
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""
}

function parsePage(raw: string): number {
  if (!/^\d+$/.test(raw)) return 1
  const normalized = raw.replace(/^0+/, "")
  if (!normalized) return 1
  if (normalized.length > 9) return ADMIN_AUDIT_MAX_PAGE
  const parsed = Number.parseInt(normalized, 10)
  if (!Number.isSafeInteger(parsed) || parsed < 1) return 1
  return Math.min(parsed, ADMIN_AUDIT_MAX_PAGE)
}

/**
 * Validates a calendar date string (`YYYY-MM-DD`) in Vietnam time, rejecting
 * impossible dates such as `2026-02-30` or out-of-range years.
 */
export function parseVnDate(raw: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < ADMIN_AUDIT_YEAR_MIN || year > ADMIN_AUDIT_YEAR_MAX) return null
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null
  }
  return `${match[1]}-${match[2]}-${match[3]}`
}

/**
 * Exact UTC ISO start instant (`00:00:00.000+07:00`) for a Vietnam calendar date.
 * Example: `"2026-11-10"` -> `"2026-11-09T17:00:00.000Z"`.
 */
export function vnDayStartUtc(ymd: string): string | null {
  const valid = parseVnDate(ymd)
  if (!valid) return null
  const [y, m, d] = valid.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d, -7, 0, 0, 0)).toISOString()
}

/**
 * Exact UTC ISO exclusive end instant (`00:00:00.000+07:00` of the following day)
 * for a Vietnam calendar date, for half-open `[gte, lt)` filtering.
 * Example: `"2026-11-10"` -> `"2026-11-10T17:00:00.000Z"`.
 */
export function vnNextDayStartUtc(ymd: string): string | null {
  const valid = parseVnDate(ymd)
  if (!valid) return null
  const [y, m, d] = valid.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1, -7, 0, 0, 0)).toISOString()
}

/** Computes exact half-open `[gte, lt)` UTC bounds for Vietnam `from`/`to` dates. */
export function vnDateRangeBounds(from: string | null, to: string | null): { gte: string | null; lt: string | null } {
  return {
    gte: from ? vnDayStartUtc(from) : null,
    lt: to ? vnNextDayStartUtc(to) : null,
  }
}

/** Parses and normalizes `/admin/audit` and `/admin/audit/export` query parameters. */
export function parseAdminAuditFilters(params: Record<string, string | string[] | undefined>): AdminAuditFilters {
  const rawDomain = firstParam(params.domain)
  const rawEntity = firstParam(params.entity)
  const rawEntityId = firstParam(params.entity_id)
  const rawActor = firstParam(params.actor)
  const rawFrom = firstParam(params.from)
  const rawTo = firstParam(params.to)
  const rawPage = firstParam(params.page)

  const domain: AdminAuditDomain = isAdminAuditDomain(rawDomain) ? rawDomain : "all"
  const entity: AdminAuditEntity | null = isAdminAuditEntity(rawEntity) ? rawEntity : null

  let entityId: string | null = null
  let invalidEntityId = false
  if (rawEntityId.length > 0) {
    if (isUuid(rawEntityId)) {
      entityId = rawEntityId.toLowerCase()
    } else {
      invalidEntityId = true
    }
  }

  let actor: "all" | "system" | string = "all"
  if (rawActor === "system") {
    actor = "system"
  } else if (isUuid(rawActor)) {
    actor = rawActor.toLowerCase()
  }

  let from = parseVnDate(rawFrom)
  let to = parseVnDate(rawTo)
  if (from && to && from > to) {
    const tmp = from
    from = to
    to = tmp
  }

  const page = parsePage(rawPage)

  return {
    domain,
    entity,
    entityId,
    invalidEntityId,
    rawEntityId,
    actor,
    from,
    to,
    page,
  }
}

export function hasActiveAdminAuditFilters(
  filters: Pick<AdminAuditFilters, "domain" | "entity" | "entityId" | "invalidEntityId" | "actor" | "from" | "to">
): boolean {
  return (
    filters.domain !== "all" ||
    filters.entity !== null ||
    filters.entityId !== null ||
    filters.invalidEntityId ||
    filters.actor !== "all" ||
    filters.from !== null ||
    filters.to !== null
  )
}

function buildFilterSearchParams(filters: Partial<AdminAuditFilters>, includePage: boolean): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.domain && filters.domain !== "all" && isAdminAuditDomain(filters.domain)) {
    params.set("domain", filters.domain)
  }
  if (filters.entity && isAdminAuditEntity(filters.entity)) {
    params.set("entity", filters.entity)
  }
  if (filters.entityId && isUuid(filters.entityId)) {
    params.set("entity_id", filters.entityId.toLowerCase())
  }
  if (filters.actor === "system") {
    params.set("actor", "system")
  } else if (filters.actor && filters.actor !== "all" && isUuid(filters.actor)) {
    params.set("actor", filters.actor.toLowerCase())
  }
  if (filters.from) {
    const validFrom = parseVnDate(filters.from)
    if (validFrom) params.set("from", validFrom)
  }
  if (filters.to) {
    const validTo = parseVnDate(filters.to)
    if (validTo) params.set("to", validTo)
  }
  if (includePage && typeof filters.page === "number" && Number.isFinite(filters.page)) {
    const safePage = Math.min(ADMIN_AUDIT_MAX_PAGE, Math.trunc(filters.page))
    if (safePage > 1) params.set("page", String(safePage))
  }
  return params
}

/** Builds a canonical `/admin/audit` URL preserving active filters and omitting defaults. */
export function adminAuditHref(filters: Partial<AdminAuditFilters> = {}): string {
  const query = buildFilterSearchParams(filters, true).toString()
  return query ? `/admin/audit?${query}` : "/admin/audit"
}

/** Builds a `/admin/audit/export` URL preserving active filters (never includes `page`). */
export function adminAuditExportHref(filters: Partial<AdminAuditFilters> = {}): string {
  const query = buildFilterSearchParams(filters, false).toString()
  return query ? `/admin/audit/export?${query}` : "/admin/audit/export"
}

/**
 * Safe ASCII `Content-Disposition` filename restricted to `[a-z0-9-]`, e.g.
 * `give-nhat-ky-kiem-toan.csv` or `give-nhat-ky-kiem-toan-reconciliation-2026-11-01-2026-11-30.csv`.
 */
export function adminAuditExportFilename(filters: Partial<AdminAuditFilters> = {}): string {
  const parts = ["give-nhat-ky-kiem-toan"]
  if (filters.domain && filters.domain !== "all" && isAdminAuditDomain(filters.domain)) {
    parts.push(filters.domain)
  }
  if (filters.entity && isAdminAuditEntity(filters.entity)) {
    parts.push(filters.entity)
  }
  if (filters.from) {
    const validFrom = parseVnDate(filters.from)
    if (validFrom) parts.push(validFrom)
  }
  if (filters.to) {
    const validTo = parseVnDate(filters.to)
    if (validTo) parts.push(validTo)
  }
  return `${csvFilenameSlug(parts.join("-"), "give-nhat-ky-kiem-toan")}.csv`
}

// ---------------------------------------------------------------------------
// Recursive sanitization & redaction (privacy & compliance invariant)
// ---------------------------------------------------------------------------

/** Exact normalized key names that always hold sensitive PII, secrets, or raw bank details. */
const SENSITIVE_EXACT_KEYS = new Set([
  "email",
  "e_mail",
  "phone",
  "mobile",
  "tel",
  "telephone",
  "sdt",
  "so_dien_thoai",
  "token",
  "secret",
  "password",
  "passwd",
  "pwd",
  "apikey",
  "api_key",
  "access_key",
  "private_key",
  "client_secret",
  "authorization",
  "cookie",
  "cookies",
  "jwt",
  "otp",
  "pin",
  "signature",
  "memo",
  "raw_memo",
  "raw_description",
  "transfer_description",
  "transfer_content",
  "bank_description",
  "raw_row",
  "raw_payload",
  "payload",
  "account_number",
  "account_no",
  "account_name",
  "bank_account",
  "bank_account_number",
  "counterparty_account",
  "counterparty_name",
  "sender_name",
  "payer_name",
  "beneficiary_name",
  "legal_name",
  "iban",
  "card_number",
  "cccd",
  "cmnd",
  "id_number",
  "national_id",
  "tax_code",
  "mst",
  "address",
  "shipping_address",
  "delivery_address",
  "home_address",
  "recipient_address",
  "full_address",
  "street",
  "street_address",
  "postal_code",
  "zip",
  "zip_code",
])

/** Substring fragments on normalized snake_case keys that indicate sensitive values. */
const SENSITIVE_KEY_FRAGMENTS = [
  "email",
  "e_mail",
  "phone",
  "mobile",
  "telephone",
  "so_dien_thoai",
  "token",
  "secret",
  "password",
  "passwd",
  "api_key",
  "apikey",
  "private_key",
  "access_key",
  "authorization",
  "cookie",
  "session_id",
  "session_key",
  "raw_memo",
  "raw_description",
  "transfer_description",
  "transfer_content",
  "bank_description",
  "raw_row",
  "raw_payload",
  "account_number",
  "account_no",
  "account_name",
  "bank_account",
  "card_number",
  "shipping_address",
  "delivery_address",
  "home_address",
  "recipient_address",
  "street_address",
  "postal_code",
  "legal_name",
  "sender_name",
  "payer_name",
  "counterparty_name",
  "counterparty_account",
  "national_id",
  "id_number",
  "tax_code",
] as const

const SENSITIVE_TOKEN_WORDS = new Set([
  "email",
  "phone",
  "mobile",
  "tel",
  "telephone",
  "sdt",
  "token",
  "secret",
  "password",
  "passwd",
  "pwd",
  "jwt",
  "otp",
  "cookie",
  "cookies",
  "auth",
  "authorization",
  "bearer",
  "credential",
  "credentials",
  "memo",
  "iban",
  "cccd",
  "cmnd",
  "address",
  "street",
  "zip",
])

function normalizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[\s.-]+/g, "_")
    .replace(/^_+|_+$/g, "")
}

/** True when an audit JSON key represents PII, credentials, raw memos, account numbers, or addresses. */
export function isSensitiveAuditKey(key: string): boolean {
  const norm = normalizeKey(key)
  if (!norm) return false
  if (SENSITIVE_EXACT_KEYS.has(norm)) return true
  if (SENSITIVE_KEY_FRAGMENTS.some((fragment) => norm.includes(fragment))) return true
  const parts = norm.split("_")
  return parts.some((part) => SENSITIVE_TOKEN_WORDS.has(part))
}

const HAS_EMAIL_RE = /(?<![A-Z0-9._%+-])[A-Z0-9._%+-]{1,64}@(?:[A-Z0-9-]{1,63}\.)+[A-Z]{2,24}\b/i
const INLINE_EMAIL_RE = /(?<![A-Z0-9._%+-])[A-Z0-9._%+-]{1,64}@(?:[A-Z0-9-]{1,63}\.)+[A-Z]{2,24}\b/gi
const INLINE_BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}\b/gi
const INLINE_JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g
const INLINE_SECRET_PREFIX_RE = /\b(?:sk_(?:live|test)|sb_secret)_[A-Za-z0-9_-]{10,}\b/g
const INLINE_VN_PHONE_RE =
  /(?<![0-9a-fA-F-])(?:\+84[\s.-]?|0)(?:[35789]\d{2}[\s.-]?\d{3}[\s.-]?\d{3}|[35789]\d[\s.-]?\d{3}[\s.-]?\d{4})(?![0-9a-fA-F-])/g

function stripControlChars(value: string): string {
  let out = ""
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += " "
    } else if (code >= 0x20 && code !== 0x7f) {
      out += value[i]
    }
  }
  return out.replace(/\s+/g, " ").trim()
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text
  const sliced = text.slice(0, maxLen - 1)
  const lastCode = sliced.charCodeAt(sliced.length - 1)
  const safeSliced = lastCode >= 0xd800 && lastCode <= 0xdbff ? sliced.slice(0, -1) : sliced
  return `${safeSliced}…`
}

/** Redacts inline emails, tokens/JWTs, and Vietnamese phone numbers from free-text values. */
export function redactSensitiveString(value: string): string {
  const cleaned = stripControlChars(value)
    .replace(INLINE_BEARER_RE, REDACTED_VALUE)
    .replace(INLINE_JWT_RE, REDACTED_VALUE)
    .replace(INLINE_SECRET_PREFIX_RE, REDACTED_VALUE)
    .replace(INLINE_EMAIL_RE, REDACTED_VALUE)
    .replace(INLINE_VN_PHONE_RE, REDACTED_VALUE)

  return truncateText(cleaned, MAX_STRING_LENGTH)
}

function sanitizeAuditValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return null
  if (typeof value === "string") return redactSensitiveString(value)
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value === "boolean") return value

  if (typeof value !== "object") return redactSensitiveString(String(value))
  if (depth >= MAX_SANITIZE_DEPTH) return REDACTED_VALUE
  if (seen.has(value)) return REDACTED_VALUE
  seen.add(value)

  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeAuditValue(item, depth + 1, seen))
    }

    const out = Object.create(null) as Record<string, unknown>
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveAuditKey(k)) {
        out[k] = REDACTED_VALUE
      } else {
        out[k] = sanitizeAuditValue(v, depth + 1, seen)
      }
    }
    return out
  } finally {
    seen.delete(value)
  }
}

/**
 * Recursively sanitizes a JSONB `before` or `after` object, replacing every
 * sensitive key subtree with `"[đã ẩn]"` and redacting inline PII in strings.
 */
export function sanitizeAuditPayload(
  payload: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null
  const seen = new WeakSet<object>()
  const sanitized = sanitizeAuditValue(payload, 0, seen)
  if (!sanitized || typeof sanitized !== "object" || Array.isArray(sanitized)) return null
  return sanitized as Record<string, unknown>
}

function formatCompactValue(value: unknown, depth = 0): string {
  if (value === null || value === undefined) return "—"
  if (typeof value === "string") return value || "—"
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (depth >= 2) return "{…}"
  if (Array.isArray(value)) {
    const shown = value.slice(0, MAX_ARRAY_PREVIEW).map((item) => formatCompactValue(item, depth + 1))
    const suffix = value.length > MAX_ARRAY_PREVIEW ? `, …+${value.length - MAX_ARRAY_PREVIEW}` : ""
    return `[${shown.join(", ")}${suffix}]`
  }
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length === 0) return "{}"
  const parts = entries.map(([k, v]) => `${k}: ${formatCompactValue(v, depth + 1)}`)
  return `{${parts.join(", ")}}`
}

function formatObjectSummary(obj: Record<string, unknown> | null): string {
  if (!obj) return ""
  const entries = Object.entries(obj)
  if (entries.length === 0) return ""
  const joined = entries.map(([k, v]) => `${k}: ${formatCompactValue(v)}`).join(" · ")
  return truncateText(joined, MAX_SUMMARY_LENGTH)
}

/**
 * Produces sanitized `before`, `after`, and compact diff summaries suitable for
 * both `/admin/audit` rendering and CSV compliance export.
 */
export function summarizeAuditEntry(entry: Pick<AuditEntry, "before" | "after">): SanitizedAuditSummary {
  const before = sanitizeAuditPayload(entry.before)
  const after = sanitizeAuditPayload(entry.after)
  const beforeSummary = formatObjectSummary(before)
  const afterSummary = formatObjectSummary(after)

  const parts: string[] = []
  const keys = new Set<string>([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  for (const key of keys) {
    const hasBefore = before !== null && Object.hasOwn(before, key)
    const hasAfter = after !== null && Object.hasOwn(after, key)
    const beforeVal = hasBefore ? formatCompactValue(before[key]) : null
    const afterVal = hasAfter ? formatCompactValue(after[key]) : null

    if (hasBefore && hasAfter) {
      if (beforeVal === afterVal) {
        parts.push(`${key}: ${afterVal}`)
      } else {
        parts.push(`${key}: ${beforeVal} → ${afterVal}`)
      }
    } else if (hasAfter) {
      parts.push(`${key}: ${afterVal}`)
    } else if (hasBefore) {
      parts.push(`${key}: ${beforeVal} → —`)
    }
  }

  return {
    before,
    after,
    beforeSummary,
    afterSummary,
    changeSummary: truncateText(parts.join(" · "), MAX_SUMMARY_LENGTH),
  }
}

/**
 * Privacy-safe display label for a staff actor: uses `display_name` (if it does
 * not look like an email) + role label, or role label + short UUID prefix.
 * Never exposes raw staff email addresses in UI tables or CSV exports.
 */
export function formatStaffOptionLabel(member: Pick<StaffMember, "user_id" | "role" | "display_name">): string {
  const role = roleLabel(member.role)
  const rawName = member.display_name?.trim() ?? ""
  const safeName = rawName && !HAS_EMAIL_RE.test(rawName) ? redactSensitiveString(rawName) : ""
  if (safeName && safeName !== REDACTED_VALUE) return `${safeName} (${role})`
  return `${role} (${member.user_id.slice(0, 8)})`
}

export function buildStaffLabelMap(
  staff: readonly Pick<StaffMember, "user_id" | "role" | "display_name">[]
): Map<string, string> {
  return new Map(staff.map((member) => [member.user_id.toLowerCase(), formatStaffOptionLabel(member)]))
}

export function auditActorLabel(actorId: string | null, staffLabels: ReadonlyMap<string, string>): string {
  if (!actorId) return "Hệ thống (tự động)"
  return staffLabels.get(actorId.toLowerCase()) ?? actorId
}

// ---------------------------------------------------------------------------
// PostgREST query filters, PGRST103-safe pagination, and keyset CSV export
// ---------------------------------------------------------------------------

type AuditFilterableQuery = {
  eq(column: string, value: string): unknown
  in(column: string, values: readonly string[]): unknown
  is(column: string, value: null): unknown
  not(column: string, operator: string, value: string): unknown
  or(filters: string): unknown
  gte(column: string, value: string): unknown
  lt(column: string, value: unknown): unknown
}

function postgrestQuotedList(values: readonly string[]): string {
  return `(${values.map((v) => `"${v}"`).join(",")})`
}

/** Applies domain, exact entity, UUID entity_id, actor, and Vietnam UTC+07:00 date bounds. */
export function applyAdminAuditFilters<Q extends AuditFilterableQuery>(
  query: Q,
  filters: Pick<AdminAuditFilters, "domain" | "entity" | "entityId" | "actor" | "from" | "to">
): Q {
  let next = query

  switch (filters.domain) {
    case "roles":
      next = next.eq("entity", "admin") as Q
      break
    case "accounts":
      next = next.in("entity", [...ACCOUNT_ENTITIES]) as Q
      break
    case "reconciliation":
      next = next.or(
        `entity.in.(${RECONCILIATION_ENTITIES.join(",")}),action.in.${postgrestQuotedList(RECONCILIATION_EXTRA_ACTIONS)}`
      ) as Q
      break
    case "moderation":
      next = next.or(
        `entity.in.(${MODERATION_ENTITIES.join(",")}),action.in.${postgrestQuotedList(MODERATION_EXTRA_ACTIONS)}`
      ) as Q
      break
    case "system":
      next = next.or(
        `entity.in.(${SYSTEM_ENTITIES.join(",")}),action.in.${postgrestQuotedList(SYSTEM_EXTRA_ACTIONS)}`
      ) as Q
      break
    case "campaigns":
      next = (next.in("entity", [...CAMPAIGN_ENTITIES]) as Q).not(
        "action",
        "in",
        postgrestQuotedList(CAMPAIGN_EXCLUDED_ACTIONS)
      ) as Q
      break
    case "all":
    default:
      break
  }

  if (filters.entity && isAdminAuditEntity(filters.entity)) {
    next = next.eq("entity", filters.entity) as Q
  }

  if (filters.entityId && isUuid(filters.entityId)) {
    next = next.eq("entity_id", filters.entityId.toLowerCase()) as Q
  }

  if (filters.actor === "system") {
    next = next.is("actor_id", null) as Q
  } else if (filters.actor !== "all" && isUuid(filters.actor)) {
    next = next.eq("actor_id", filters.actor.toLowerCase()) as Q
  }

  const bounds = vnDateRangeBounds(filters.from, filters.to)
  if (bounds.gte) next = next.gte("created_at", bounds.gte) as Q
  if (bounds.lt) next = next.lt("created_at", bounds.lt) as Q

  return next
}

function normalizeAuditRows(data: unknown): AuditEntry[] {
  if (!Array.isArray(data)) return []
  return data.map((raw) => {
    const row = raw as Record<string, unknown>
    return {
      id: Number(row.id),
      actor_id: typeof row.actor_id === "string" ? row.actor_id : null,
      action: String(row.action ?? ""),
      entity: String(row.entity ?? ""),
      entity_id: String(row.entity_id ?? ""),
      before:
        row.before && typeof row.before === "object" && !Array.isArray(row.before)
          ? (row.before as Record<string, unknown>)
          : null,
      after:
        row.after && typeof row.after === "object" && !Array.isArray(row.after)
          ? (row.after as Record<string, unknown>)
          : null,
      created_at: String(row.created_at ?? ""),
    }
  })
}

function clampPageSize(pageSize: number): number {
  if (!Number.isFinite(pageSize)) return ADMIN_AUDIT_PAGE_SIZE
  return Math.max(1, Math.min(100, Math.trunc(pageSize)))
}

function clampRequestedPage(page: number): number {
  if (!Number.isFinite(page)) return 1
  return Math.max(1, Math.min(ADMIN_AUDIT_MAX_PAGE, Math.trunc(page)))
}

function computeTotalPages(total: number, pageSize: number): number {
  if (total <= 0) return 1
  return Math.max(1, Math.min(ADMIN_AUDIT_MAX_PAGE, Math.ceil(total / pageSize)))
}

function buildAuditPageQuery(
  db: Db,
  filters: Pick<AdminAuditFilters, "domain" | "entity" | "entityId" | "actor" | "from" | "to">,
  columns: string,
  options?: { count?: "exact"; head?: boolean }
) {
  const base = options ? db.from("audit_log").select(columns, options) : db.from("audit_log").select(columns)
  return applyAdminAuditFilters(base, filters)
}

/**
 * Reads one bounded page of `give.audit_log` ordered by `id DESC` under the
 * caller's admin JWT (`dbAs`). Recovers cleanly from PostgREST `PGRST103`
 * out-of-range page errors by counting and clamping to the last valid page.
 */
export async function listAdminAuditPage(
  db: Db,
  filters: AdminAuditFilters,
  pageSize = ADMIN_AUDIT_PAGE_SIZE
): Promise<AdminAuditPageResult> {
  if (filters.invalidEntityId) {
    return { entries: [], total: 0, page: 1, totalPages: 1, clamped: false }
  }

  const safePageSize = clampPageSize(pageSize)
  const requestedPage = clampRequestedPage(filters.page)
  const from = (requestedPage - 1) * safePageSize
  const to = from + safePageSize - 1

  const { data, error, count } = await buildAuditPageQuery(db, filters, ADMIN_AUDIT_COLUMNS, {
    count: "exact",
    head: false,
  })
    .order("id", { ascending: false })
    .range(from, to)

  if (error?.code === "PGRST103") {
    const counted = await buildAuditPageQuery(db, filters, "id", {
      count: "exact",
      head: true,
    })
    if (counted.error) throw counted.error
    const total = typeof counted.count === "number" && counted.count >= 0 ? counted.count : 0
    if (total === 0) {
      return { entries: [], total: 0, page: 1, totalPages: 1, clamped: requestedPage > 1 }
    }
    const totalPages = computeTotalPages(total, safePageSize)
    const clampedPage = Math.min(requestedPage, totalPages)
    const clampedFrom = (clampedPage - 1) * safePageSize
    const clampedTo = clampedFrom + safePageSize - 1

    const retry = await buildAuditPageQuery(db, filters, ADMIN_AUDIT_COLUMNS, {
      count: "exact",
      head: false,
    })
      .order("id", { ascending: false })
      .range(clampedFrom, clampedTo)
    if (retry.error?.code === "PGRST103") {
      return { entries: [], total: 0, page: 1, totalPages: 1, clamped: true }
    }
    if (retry.error) throw retry.error

    const retryRows = normalizeAuditRows(retry.data)
    const retryTotal =
      typeof retry.count === "number" && retry.count >= 0
        ? retry.count
        : retryRows.length > 0
          ? clampedFrom + retryRows.length
          : total
    const retryTotalPages = computeTotalPages(retryTotal, safePageSize)
    return {
      entries: retryRows,
      total: retryTotal,
      page: Math.min(clampedPage, retryTotalPages),
      totalPages: retryTotalPages,
      clamped: true,
    }
  }
  if (error) throw error

  const rows = normalizeAuditRows(data)
  const total = typeof count === "number" && count >= 0 ? count : rows.length > 0 ? from + rows.length : 0
  const totalPages = computeTotalPages(total, safePageSize)

  if (rows.length === 0 && total > 0 && requestedPage > totalPages) {
    const clampedPage = totalPages
    const clampedFrom = (clampedPage - 1) * safePageSize
    const clampedTo = clampedFrom + safePageSize - 1

    const retry = await buildAuditPageQuery(db, filters, ADMIN_AUDIT_COLUMNS, {
      count: "exact",
      head: false,
    })
      .order("id", { ascending: false })
      .range(clampedFrom, clampedTo)
    if (retry.error?.code === "PGRST103") {
      return { entries: [], total: 0, page: 1, totalPages: 1, clamped: true }
    }
    if (retry.error) throw retry.error

    const retryRows = normalizeAuditRows(retry.data)
    const retryTotal =
      typeof retry.count === "number" && retry.count >= 0
        ? retry.count
        : retryRows.length > 0
          ? clampedFrom + retryRows.length
          : total
    const retryTotalPages = computeTotalPages(retryTotal, safePageSize)
    return {
      entries: retryRows,
      total: retryTotal,
      page: Math.min(clampedPage, retryTotalPages),
      totalPages: retryTotalPages,
      clamped: true,
    }
  }

  return {
    entries: rows,
    total,
    page: total === 0 ? 1 : Math.min(requestedPage, totalPages),
    totalPages,
    clamped: total === 0 && requestedPage > 1,
  }
}

/**
 * Fetches one keyset batch strictly older than `cursorId` in deterministic
 * `id DESC` order with `limit + 1` lookahead (zero `COUNT(*)`, zero OFFSET).
 */
export async function listAdminAuditKeyset(
  db: Db,
  filters: Pick<AdminAuditFilters, "domain" | "entity" | "entityId" | "actor" | "from" | "to">,
  cursorId: number | null = null,
  limit = ADMIN_AUDIT_EXPORT_BATCH_SIZE
): Promise<{ rows: AuditEntry[]; nextCursorId: number | null; hasMore: boolean }> {
  const normalizedLimit = Number.isFinite(limit) ? Math.trunc(limit) : ADMIN_AUDIT_EXPORT_BATCH_SIZE
  const safeLimit = Math.max(1, Math.min(ADMIN_AUDIT_EXPORT_BATCH_SIZE, normalizedLimit))

  const base = buildAuditPageQuery(db, filters, ADMIN_AUDIT_COLUMNS)
  const query = cursorId !== null && Number.isSafeInteger(cursorId) ? base.lt("id", cursorId) : base

  const { data, error } = await query.order("id", { ascending: false }).limit(safeLimit + 1)
  if (error) throw error

  const fetched = normalizeAuditRows(data)
  const hasMore = fetched.length > safeLimit
  const rows = hasMore ? fetched.slice(0, safeLimit) : fetched
  const last = rows.at(-1)
  const nextCursorId = hasMore && last && Number.isSafeInteger(last.id) ? last.id : null
  return { rows, nextCursorId, hasMore }
}

/**
 * Bounded keyset-paginated export of `give.audit_log` (`id DESC`) up to
 * `maxRows` (default `5,000`). Sets `truncated: true` if and only if lookahead
 * detects at least one additional matching row beyond `maxRows`.
 */
export async function listAdminAuditExport(
  db: Db,
  filters: Pick<AdminAuditFilters, "domain" | "entity" | "entityId" | "actor" | "from" | "to">,
  options: { maxRows?: number; batchSize?: number } = {}
): Promise<AdminAuditExportResult> {
  const maxRows = Math.max(
    1,
    Math.min(
      ADMIN_AUDIT_EXPORT_MAX_ROWS,
      Number.isFinite(options.maxRows) ? Math.trunc(options.maxRows!) : ADMIN_AUDIT_EXPORT_MAX_ROWS
    )
  )
  const batchSize = Math.max(
    1,
    Math.min(
      ADMIN_AUDIT_EXPORT_BATCH_SIZE,
      Number.isFinite(options.batchSize) ? Math.trunc(options.batchSize!) : ADMIN_AUDIT_EXPORT_BATCH_SIZE
    )
  )

  const rows: AuditEntry[] = []
  const seenIds = new Set<number>()
  let cursorId: number | null = null
  let hasMore = true
  let overflowed = false
  let batches = 0
  const maxBatches = Math.ceil(maxRows / batchSize) + 2

  while (hasMore && rows.length < maxRows && batches < maxBatches) {
    const remaining = maxRows - rows.length
    const take = Math.min(batchSize, remaining)
    const prevCursorId = cursorId
    const batch = await listAdminAuditKeyset(db, filters, cursorId, take)
    batches += 1

    let added = 0
    for (const item of batch.rows) {
      if (seenIds.has(item.id)) continue
      seenIds.add(item.id)
      if (rows.length < maxRows) {
        rows.push(item)
        added += 1
      } else {
        overflowed = true
      }
    }

    hasMore = batch.hasMore
    cursorId = batch.nextCursorId
    if (added === 0) break
    if (cursorId !== null && prevCursorId !== null && cursorId >= prevCursorId) break
  }

  return { rows, truncated: hasMore || overflowed }
}

// ---------------------------------------------------------------------------
// Compliance CSV serialization (UTF-8 BOM + RFC-4180 + DDE neutralization)
// ---------------------------------------------------------------------------

export const ADMIN_AUDIT_CSV_HEADERS = [
  "ID",
  "Thời gian (VN)",
  "Miền",
  "Hành động",
  "Mã hành động",
  "Đối tượng",
  "Mã đối tượng",
  "Người thực hiện",
  "Mã người thực hiện",
  "Tóm tắt thay đổi",
  "Trước (đã ẩn dữ liệu nhạy cảm)",
  "Sau (đã ẩn dữ liệu nhạy cảm)",
] as const

export function adminAuditCsvRow(
  entry: AuditEntry,
  staffLabels: ReadonlyMap<string, string>
): [number, string, string, string, string, string, string, string, string, string, string, string] {
  const summary = summarizeAuditEntry(entry)
  return [
    entry.id,
    formatDateTime(entry.created_at),
    auditDomainLabel(auditDomainOf(entry)),
    auditActionLabel(entry.action),
    entry.action,
    auditEntityLabel(entry.entity),
    entry.entity_id,
    auditActorLabel(entry.actor_id, staffLabels),
    entry.actor_id ?? "system",
    summary.changeSummary,
    summary.beforeSummary,
    summary.afterSummary,
  ]
}

/** Builds a UTF-8 BOM, RFC-4180, DDE-safe compliance CSV string over sanitized audit rows. */
export function buildAdminAuditCsv(entries: readonly AuditEntry[], staffLabels: ReadonlyMap<string, string>): string {
  const csvRows: (readonly CsvCell[])[] = [
    ADMIN_AUDIT_CSV_HEADERS,
    ...entries.map((entry) => adminAuditCsvRow(entry, staffLabels)),
  ]
  return buildCsv(csvRows)
}
