import type { Db } from "./campaigns"

/**
 * Caller-authenticated read model and UI helpers for organizer Tingee
 * automatic bank-transfer links (`/quan-ly/tai-khoan`, DOS/Give#25 Phase 2).
 *
 * Security invariants:
 * - Reads run strictly through caller-authenticated `dbAs(session.accessToken)`.
 * - Explicit column list matches `#24`'s `authenticated` column grants and
 *   NEVER selects `session_nonce` or `*`.
 */

export type OrganizerTingeeLinkStatus = "pending" | "active" | "unlinked" | "failed"
export type OrganizerTingeeLinkMode = "real_account" | "va"
export type OrganizerTingeeAccountType = "personal-account" | "business-household-account" | "business-account"

export interface OrganizerTingeeLink {
  id: string
  receiving_account_id: string
  bank_bin: string
  account_number: string
  va_account_number: string
  link_mode: OrganizerTingeeLinkMode
  notifies_debit: boolean
  status: OrganizerTingeeLinkStatus
  linked_at: string | null
  unlinked_at: string | null
  created_at: string
}

export interface TingeeUiConfig {
  configured: boolean
  enabledBankBins: readonly string[]
  /** True when per-organizer sub-merchant auto-provisioning is active and the organizer needs a valid 10-digit VN mobile phone before linking. */
  needsValidPhone?: boolean
}

export interface OrganizerTingeeProfile {
  phone: string | null
  tingeeMerchantId: string | null
}

/**
 * Normalizes a Vietnam phone number (`+84xxxxxxxxx`, `84xxxxxxxxx`, spaces,
 * dashes, dots, parentheses) into Tingee's required 10-digit local format
 * (`0xxxxxxxxx`, `/^0\d{9}$/`). Returns `null` if invalid or empty.
 */
export function normalizeVnMobilePhone(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const compact = raw.replace(/[\s.\-()]+/g, "")
  if (compact === "") return null
  let digits: string
  if (compact.startsWith("+84")) {
    const rest = compact.slice(3)
    if (!/^[1-9]\d{8}$/.test(rest)) return null
    digits = `0${rest}`
  } else if (compact.startsWith("84") && compact.length === 11) {
    const rest = compact.slice(2)
    if (!/^[1-9]\d{8}$/.test(rest)) return null
    digits = `0${rest}`
  } else {
    digits = compact
  }
  return /^0\d{9}$/.test(digits) ? digits : null
}

export type StartTingeeLinkResult =
  { ok: true; url: string; linkId: string; message: string } | { ok: false; message: string }

export const TINGEE_ACCOUNT_TYPE_OPTIONS: readonly {
  value: OrganizerTingeeAccountType
  label: string
}[] = [
  { value: "personal-account", label: "Tài khoản cá nhân" },
  { value: "business-household-account", label: "Tài khoản hộ kinh doanh" },
  { value: "business-account", label: "Tài khoản doanh nghiệp / tổ chức" },
]

/**
 * Explicit columns granted to `authenticated` on `give.tingee_links`
 * (`20270118100000_give_tingee_channels.sql`). Deliberately omits `session_nonce`.
 */
export const ORGANIZER_TINGEE_LINK_COLUMNS =
  "id, receiving_account_id, bank_bin, account_number, va_account_number, link_mode, notifies_debit, status, linked_at, unlinked_at, created_at"

const STATUS_PRIORITY: Record<OrganizerTingeeLinkStatus, number> = {
  active: 3,
  pending: 2,
  failed: 1,
  unlinked: 0,
}

/**
 * Picks the single most relevant Tingee link state to display per receiving
 * account (`active` > `pending` > most recent `failed` only when no newer
 * `unlinked` row superseded it; `rows` are ordered newest-first).
 */
export function selectDisplayTingeeLinks(rows: readonly OrganizerTingeeLink[]): Record<string, OrganizerTingeeLink> {
  const result: Record<string, OrganizerTingeeLink> = {}
  const sawNewerUnlinked = new Set<string>()
  for (const row of rows) {
    if (row.status === "unlinked") {
      sawNewerUnlinked.add(row.receiving_account_id)
      continue
    }
    if (row.status === "failed" && sawNewerUnlinked.has(row.receiving_account_id)) {
      continue
    }
    const existing = result[row.receiving_account_id]
    if (!existing || STATUS_PRIORITY[row.status] > STATUS_PRIORITY[existing.status]) {
      result[row.receiving_account_id] = row
    }
  }
  return result
}

export interface MyTingeeLinkSummary {
  linksByAccount: Record<string, OrganizerTingeeLink>
  hasAnyLink: boolean
}

/**
 * Fetches Tingee link rows for the caller's own receiving accounts using
 * caller-authenticated `dbAs(session.accessToken)` (RLS enforces owner-only),
 * returning both the display map and whether any historical row exists.
 */
export async function fetchMyTingeeLinkSummary(db: Db, accountIds: readonly string[]): Promise<MyTingeeLinkSummary> {
  const uniqueIds = [...new Set(accountIds)]
  if (uniqueIds.length === 0) return { linksByAccount: {}, hasAnyLink: false }

  const { data, error } = await db
    .from("tingee_links")
    .select(ORGANIZER_TINGEE_LINK_COLUMNS)
    .in("receiving_account_id", uniqueIds)
    .order("created_at", { ascending: false })
  if (error) {
    // Defense-in-depth for Safe Mode / pre-migration deploys where give.tingee_links does not exist yet.
    if (error.code === "42P01" || error.code === "PGRST205") return { linksByAccount: {}, hasAnyLink: false }
    throw error
  }

  const rows = (Array.isArray(data) ? data : []) as unknown as OrganizerTingeeLink[]
  return {
    linksByAccount: selectDisplayTingeeLinks(rows),
    hasAnyLink: rows.length > 0,
  }
}

/**
 * Fetches Tingee link rows for the caller's own receiving accounts using
 * caller-authenticated `dbAs(session.accessToken)` (RLS enforces owner-only).
 */
export async function fetchMyTingeeLinks(
  db: Db,
  accountIds: readonly string[]
): Promise<Record<string, OrganizerTingeeLink>> {
  const summary = await fetchMyTingeeLinkSummary(db, accountIds)
  return summary.linksByAccount
}

const MISSING_COLUMN_CODES = new Set(["42703", "PGRST204"])

/**
 * Reads the signed-in organizer's phone and optional `tingee_merchant_id` via
 * caller-authenticated `dbAs(session.accessToken)`. Degrades gracefully when
 * `give.organizers.tingee_merchant_id` has not yet been deployed (`42703` /
 * `PGRST204`).
 */
export async function fetchMyOrganizerTingeeProfile(db: Db, userId: string): Promise<OrganizerTingeeProfile | null> {
  const { data, error } = await db
    .from("organizers")
    .select("phone, tingee_merchant_id")
    .eq("user_id", userId)
    .maybeSingle()
  if (error) {
    if (typeof error.code === "string" && MISSING_COLUMN_CODES.has(error.code)) {
      const fallback = await db.from("organizers").select("phone").eq("user_id", userId).maybeSingle()
      if (fallback.error) throw fallback.error
      if (!fallback.data || typeof fallback.data !== "object") return null
      const row = fallback.data as Record<string, unknown>
      return {
        phone: typeof row.phone === "string" ? row.phone : null,
        tingeeMerchantId: null,
      }
    }
    throw error
  }
  if (!data || typeof data !== "object") return null
  const row = data as Record<string, unknown>
  const rawMerchant = row.tingee_merchant_id
  const tingeeMerchantId =
    typeof rawMerchant === "string" && rawMerchant.trim() !== ""
      ? rawMerchant.trim()
      : typeof rawMerchant === "number" && Number.isFinite(rawMerchant)
        ? String(rawMerchant)
        : null
  return {
    phone: typeof row.phone === "string" ? row.phone : null,
    tingeeMerchantId,
  }
}
