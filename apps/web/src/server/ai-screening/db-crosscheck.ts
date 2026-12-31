import "server-only"

import type { ScreeningInput } from "@/lib/ai-screening/types"
import type { Db } from "@/lib/campaigns"
import { normalizeAccountNumber } from "@/lib/receiving-accounts"
import { callReadonlyRpc } from "@/lib/rpc-retry"

/**
 * RLS-scoped Give database cross-check for the AI screening engine.
 *
 * SECURITY INVARIANT:
 * - NEVER imports or calls `dbService()`.
 * - Always runs exclusively against the caller-supplied RLS-scoped `Db`
 *   (`dbAs(accessToken)` or `dbAs()`).
 * - Every query names explicit granted columns (never `select("*")`) and
 *   catches RLS/permission errors so unauthorized/anon scopes degrade cleanly.
 */

export interface GiveDbCrossCheckResult {
  available: boolean
  phone: {
    matchedOrganizerCount: number
    rejectedOrganizerCount: number
    haltedCampaignCount: number
  }
  bankAccount: {
    matchedRecordCount: number
    matchedStatus: "pending" | "verified" | "rejected" | "disabled" | null
    matchedKind: "transparent_charity" | "standard" | null
    priorRejectedOrDisabledCount: number
    activeOtherCampaignBindingCount: number
    historicalBindingCount: number
    distinctOwnerCount: number
  }
  organizer: {
    verificationStatus: string | null
    kind: string | null
    haltedCampaignCount: number
    openReportCount: number
    actionedReportCount: number
    pendingSwapCount: number
    approvedSwapCount: number
    rejectedSwapCount: number
    lastStatementAt: string | null
  }
}

export function emptyDbCrossCheckResult(available = false): GiveDbCrossCheckResult {
  return {
    available,
    phone: {
      matchedOrganizerCount: 0,
      rejectedOrganizerCount: 0,
      haltedCampaignCount: 0,
    },
    bankAccount: {
      matchedRecordCount: 0,
      matchedStatus: null,
      matchedKind: null,
      priorRejectedOrDisabledCount: 0,
      activeOtherCampaignBindingCount: 0,
      historicalBindingCount: 0,
      distinctOwnerCount: 0,
    },
    organizer: {
      verificationStatus: null,
      kind: null,
      haltedCampaignCount: 0,
      openReportCount: 0,
      actionedReportCount: 0,
      pendingSwapCount: 0,
      approvedSwapCount: 0,
      rejectedSwapCount: 0,
      lastStatementAt: null,
    },
  }
}

function buildPhoneQueryVariants(rawPhone?: string): string[] {
  if (!rawPhone) return []
  const digits = rawPhone.replace(/\D/g, "")
  if (digits.length < 9 || digits.length > 12) return []

  const variants = new Set<string>()
  const trimmed = rawPhone.trim()
  if (trimmed) variants.add(trimmed)

  if (digits.startsWith("84") && digits.length === 11) {
    const local = `0${digits.slice(2)}`
    variants.add(local)
    variants.add(`+${digits}`)
    variants.add(digits)
  } else if (digits.startsWith("0") && digits.length === 10) {
    variants.add(digits)
    variants.add(`+84${digits.slice(1)}`)
    variants.add(`84${digits.slice(1)}`)
  } else {
    variants.add(digits)
  }

  return [...variants]
}

interface OrganizerRow {
  user_id?: string
  kind?: string | null
  verification_status?: string | null
  phone?: string | null
}

interface ReceivingAccountRow {
  id?: string
  owner_user_id?: string | null
  bank_bin?: string | null
  account_number?: string | null
  account_name?: string | null
  account_kind?: "transparent_charity" | "standard" | null
  verification_status?: "pending" | "verified" | "rejected" | "disabled" | null
  bindings?: Array<{ id?: string; campaign_id?: string; released_at?: string | null }> | null
}

interface ReportRow {
  status?: string | null
  action_taken?: string | null
}

interface SwapRow {
  status?: string | null
}

interface ManagedCampaignRow {
  id?: string
  status?: string | null
  payments_stopped_at?: string | null
}

async function safeQuery<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch {
    return fallback
  }
}

async function queryPhoneMatches(db: Db, input: ScreeningInput): Promise<GiveDbCrossCheckResult["phone"]> {
  const variants = buildPhoneQueryVariants(input.phone)
  if (variants.length === 0) {
    return { matchedOrganizerCount: 0, rejectedOrganizerCount: 0, haltedCampaignCount: 0 }
  }

  const organizers = await safeQuery<OrganizerRow[]>(async () => {
    const { data, error } = await db
      .from("organizers")
      .select("user_id, kind, verification_status, phone")
      .in("phone", variants)
      .limit(20)
    if (error || !Array.isArray(data)) return []
    return data as OrganizerRow[]
  }, [])

  const userIds = [...new Set(organizers.map((o) => o.user_id).filter((id): id is string => typeof id === "string"))]
  const rejectedOrganizerCount = organizers.filter((o) => o.verification_status === "rejected").length

  let haltedCampaignCount = 0
  if (userIds.length > 0) {
    const halted = await safeQuery<ManagedCampaignRow[]>(async () => {
      const { data, error } = await db
        .rpc("managed_campaigns")
        .select("id, status, payments_stopped_at")
        .in("organizer_id", userIds)
        .limit(50)
      if (error || !Array.isArray(data)) return []
      return data as ManagedCampaignRow[]
    }, [])

    haltedCampaignCount = halted.filter((c) => c.status === "suspended" || Boolean(c.payments_stopped_at)).length
  }

  return {
    matchedOrganizerCount: userIds.length,
    rejectedOrganizerCount,
    haltedCampaignCount,
  }
}

async function queryBankAccountMatches(db: Db, input: ScreeningInput): Promise<GiveDbCrossCheckResult["bankAccount"]> {
  const empty = emptyDbCrossCheckResult(true).bankAccount
  if (!input.accountNumber?.trim()) return empty

  const normalizedNumber = normalizeAccountNumber(input.accountNumber)
  if (!normalizedNumber) return empty

  const accounts = await safeQuery<ReceivingAccountRow[]>(async () => {
    let query = db
      .from("receiving_accounts")
      .select(
        "id, owner_user_id, bank_bin, account_number, account_name, account_kind, verification_status, bindings:account_bindings(id, campaign_id, bound_at, released_at)"
      )
      .eq("account_number", normalizedNumber)
      .limit(20)

    if (input.bankBin?.trim()) {
      query = query.eq("bank_bin", input.bankBin.trim())
    }

    const { data, error } = await query
    if (error || !Array.isArray(data)) return []
    return data as ReceivingAccountRow[]
  }, [])

  if (accounts.length === 0) return empty

  const owners = new Set<string>()
  const activeOtherCampaignIds = new Set<string>()
  const allCampaignIds = new Set<string>()
  let priorRejectedOrDisabledCount = 0

  for (const acc of accounts) {
    if (typeof acc.owner_user_id === "string" && acc.owner_user_id) {
      owners.add(acc.owner_user_id)
    }
    if (acc.verification_status === "rejected" || acc.verification_status === "disabled") {
      priorRejectedOrDisabledCount += 1
    }
    for (const binding of acc.bindings ?? []) {
      if (typeof binding.campaign_id === "string" && binding.campaign_id) {
        allCampaignIds.add(binding.campaign_id)
        if (binding.released_at === null && binding.campaign_id !== input.campaignId) {
          activeOtherCampaignIds.add(binding.campaign_id)
        }
      }
    }
  }

  const primary = accounts.find((a) => a.verification_status === "verified") ?? accounts[0]
  return {
    matchedRecordCount: accounts.length,
    matchedStatus: primary?.verification_status ?? null,
    matchedKind: primary?.account_kind ?? null,
    priorRejectedOrDisabledCount,
    activeOtherCampaignBindingCount: activeOtherCampaignIds.size,
    historicalBindingCount: allCampaignIds.size,
    distinctOwnerCount: owners.size,
  }
}

async function queryOrganizerAndCampaignHistory(
  db: Db,
  input: ScreeningInput
): Promise<GiveDbCrossCheckResult["organizer"]> {
  const result = emptyDbCrossCheckResult(true).organizer

  const tasks: Promise<void>[] = []

  // 1. Organizer lookup by handle (when available under RLS)
  if (input.organizerHandle?.trim()) {
    const handle = input.organizerHandle.trim().toLowerCase()
    tasks.push(
      safeQuery(async () => {
        const { data, error } = await db
          .from("organizers")
          .select("user_id, kind, verification_status")
          .eq("handle", handle)
          .maybeSingle()
        if (error || !data) return
        const row = data as OrganizerRow
        result.verificationStatus = row.verification_status ?? null
        result.kind = row.kind ?? null

        if (row.user_id) {
          const { data: campaigns, error: campErr } = await db
            .rpc("managed_campaigns")
            .select("id, status, payments_stopped_at")
            .eq("organizer_id", row.user_id)
            .limit(50)
          if (!campErr && Array.isArray(campaigns)) {
            result.haltedCampaignCount = (campaigns as ManagedCampaignRow[]).filter(
              (c) => c.status === "suspended" || Boolean(c.payments_stopped_at)
            ).length
          }
        }
      }, undefined)
    )
  }

  // 2. Campaign-scoped reports, swaps, status, and statement freshness
  if (input.campaignId?.trim()) {
    const campaignId = input.campaignId.trim()

    tasks.push(
      safeQuery(async () => {
        const { data, error } = await db
          .from("campaigns")
          .select("id, status, payments_stopped_at")
          .eq("id", campaignId)
          .maybeSingle()
        if (!error && data) {
          const row = data as ManagedCampaignRow
          if (row.status === "suspended" || Boolean(row.payments_stopped_at)) {
            result.haltedCampaignCount = Math.max(result.haltedCampaignCount, 1)
          }
        }
      }, undefined)
    )

    tasks.push(
      safeQuery(async () => {
        const { data, error } = await db
          .from("campaign_reports")
          .select("id, campaign_id, reason_code, status, action_taken")
          .eq("campaign_id", campaignId)
          .limit(50)
        if (error || !Array.isArray(data)) return
        for (const row of data as ReportRow[]) {
          if (row.status === "open" || row.status === "awaiting_organizer") {
            result.openReportCount += 1
          } else if (row.status === "actioned" && row.action_taken !== "dismissed") {
            result.actionedReportCount += 1
          }
        }
      }, undefined)
    )

    tasks.push(
      safeQuery(async () => {
        const { data, error } = await db
          .from("account_swap_requests")
          .select("id, campaign_id, status")
          .eq("campaign_id", campaignId)
          .limit(20)
        if (error || !Array.isArray(data)) return
        for (const row of data as SwapRow[]) {
          if (row.status === "pending") result.pendingSwapCount += 1
          else if (row.status === "approved") result.approvedSwapCount += 1
          else if (row.status === "rejected") result.rejectedSwapCount += 1
        }
      }, undefined)
    )

    tasks.push(
      safeQuery(async () => {
        const { data, error } = await callReadonlyRpc(db, "public_campaign_statement_freshness", {
          p_campaign_ids: [campaignId],
        })
        if (error || !Array.isArray(data)) return
        const row = data[0] as { last_statement_at?: unknown } | undefined
        if (typeof row?.last_statement_at === "string" && !Number.isNaN(Date.parse(row.last_statement_at))) {
          result.lastStatementAt = row.last_statement_at
        }
      }, undefined)
    )
  }

  await Promise.all(tasks)
  return result
}

/**
 * Runs parallel, strictly RLS-scoped cross-checks against Give's database.
 * When `db` is omitted, returns an empty non-error structure immediately.
 */
export async function runGiveDbCrossCheck(input: ScreeningInput, db?: Db): Promise<GiveDbCrossCheckResult> {
  if (!db) {
    return emptyDbCrossCheckResult(false)
  }

  const [phone, bankAccount, organizer] = await Promise.all([
    queryPhoneMatches(db, input),
    queryBankAccountMatches(db, input),
    queryOrganizerAndCampaignHistory(db, input),
  ])

  return {
    available: true,
    phone,
    bankAccount,
    organizer,
  }
}
