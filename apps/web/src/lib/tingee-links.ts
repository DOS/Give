import type { Db } from "./campaigns"

/**
 * Caller-authenticated read model and UI helpers for organizer Tingee
 * automatic bank-transfer links (`/me/accounts`, DOS/Give#25 Phase 2).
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

/**
 * Fetches Tingee link rows for the caller's own receiving accounts using
 * caller-authenticated `dbAs(session.accessToken)` (RLS enforces owner-only).
 */
export async function fetchMyTingeeLinks(
  db: Db,
  accountIds: readonly string[]
): Promise<Record<string, OrganizerTingeeLink>> {
  const uniqueIds = [...new Set(accountIds)]
  if (uniqueIds.length === 0) return {}

  const { data, error } = await db
    .from("tingee_links")
    .select(ORGANIZER_TINGEE_LINK_COLUMNS)
    .in("receiving_account_id", uniqueIds)
    .order("created_at", { ascending: false })
  if (error) {
    // Defense-in-depth for Safe Mode / pre-migration deploys where give.tingee_links does not exist yet.
    if (error.code === "42P01" || error.code === "PGRST205") return {}
    throw error
  }

  const rows = (Array.isArray(data) ? data : []) as unknown as OrganizerTingeeLink[]
  return selectDisplayTingeeLinks(rows)
}
