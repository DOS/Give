import "server-only"

import type { Db } from "@/lib/campaigns"

import { isTingeeLinkableBankBin } from "./banks"
import { isTingeeConfigured } from "./config"
import { getPublicTingeeRealtimeSummary } from "./public-copy"

/**
 * Server-only public realtime reconciliation status lookups (DOS/Give#879, DOS/Give#934).
 *
 * Security & Safe Mode invariants:
 * - Zero DB migrations: queries existing `give.account_bindings` (`released_at IS NULL`)
 *   and `give.tingee_links` (`status = 'active'`) with explicit minimal columns ONLY
 *   (`campaign_id`, `receiving_account_id`, `bank_bin`). NEVER selects `*`,
 *   `session_nonce`, `account_number`, `va_account_number`, or raw Tingee metadata.
 * - Verifies that the active link's `bank_bin` is included in the runtime enabled
 *   `TINGEE_ENABLED_BANKS` BIN set (`getPublicTingeeRealtimeSummary()`).
 * - Callers MUST only pass campaign IDs already authorized as public (e.g. from
 *   `listPublicCampaigns` or `getCampaignBySlug` + `isPublicStatus`).
 * - Returns ONLY `Set<string>` of public campaign IDs (or `boolean`) — zero PII or
 *   raw account identifiers ever cross to client components.
 * - Safe Mode (`!isTingeeConfigured()`), missing/excluded `bank_bin`, pre-migration
 *   schema errors (`42P01`, `PGRST205`), and any DB/network error fail closed cleanly
 *   (`new Set()` / `false`).
 */

export const PUBLIC_REALTIME_LOOKUP_CHUNK_SIZE = 100

const PRE_MIGRATION_TABLE_CODES = new Set(["42P01", "PGRST205"])

export interface PublicRealtimeLookupOptions {
  /** Override Tingee configuration check (defaults to `isTingeeConfigured`). */
  isConfigured?: () => boolean
  /** Override runtime enabled Tingee bank BINs (defaults to `getPublicTingeeRealtimeSummary()`). */
  enabledBankBins?: ReadonlySet<string>
  /** Override PostgREST `.in(...)` chunk size (defaults to 100). */
  chunkSize?: number
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function extractDbErrorCode(error: unknown): string | null {
  if (!isPlainRecord(error)) return null
  return typeof error.code === "string" && error.code.trim() !== "" ? error.code.trim() : null
}

function logFailClosed(context: string, error: unknown): void {
  const code = extractDbErrorCode(error)
  if (code && PRE_MIGRATION_TABLE_CODES.has(code)) {
    console.warn(`tingee public-status: ${context} (${code}); failing closed`)
    return
  }
  console.error(`tingee public-status: ${context}${code ? ` (${code})` : ""}; failing closed`)
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

function normalizeChunkSize(raw: number | undefined): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return PUBLIC_REALTIME_LOOKUP_CHUNK_SIZE
  }
  return Math.max(1, Math.floor(raw))
}

function resolveEnabledBankBins(override?: ReadonlySet<string>): ReadonlySet<string> {
  if (override !== undefined) {
    const normalized = new Set<string>()
    for (const raw of override) {
      const trimmed = typeof raw === "string" ? raw.trim() : ""
      if (trimmed !== "" && isTingeeLinkableBankBin(trimmed)) {
        normalized.add(trimmed)
      }
    }
    return normalized
  }

  const summary = getPublicTingeeRealtimeSummary()
  if (!summary.isRealtimeEnabled) {
    return new Set<string>()
  }
  return new Set(summary.enabledBanks.map((bank) => bank.bankBin))
}

/**
 * Returns the subset of caller-supplied public `campaignIds` whose currently
 * active receiving account binding (`released_at IS NULL`) has an active Tingee
 * link (`status = 'active'`) whose `bank_bin` is enabled in runtime
 * `TINGEE_ENABLED_BANKS`. Fails closed to an empty set on Safe Mode,
 * missing/excluded BIN, pre-migration `42P01`/`PGRST205`, or any DB error.
 */
export async function listRealtimeCampaignIds(
  service: Db,
  campaignIds: readonly string[],
  options: PublicRealtimeLookupOptions = {}
): Promise<Set<string>> {
  const checkConfigured = options.isConfigured ?? isTingeeConfigured
  if (!checkConfigured()) {
    return new Set<string>()
  }

  const enabledBankBins = resolveEnabledBankBins(options.enabledBankBins)
  if (enabledBankBins.size === 0) {
    return new Set<string>()
  }

  const uniqueCampaignIds = Array.from(
    new Set(
      campaignIds
        .filter((id): id is string => typeof id === "string")
        .map((id) => id.trim())
        .filter((id) => id !== "")
    )
  )
  if (uniqueCampaignIds.length === 0) {
    return new Set<string>()
  }

  const allowedCampaignIds = new Set(uniqueCampaignIds)
  const chunkSize = normalizeChunkSize(options.chunkSize)

  try {
    const campaignsByAccount = new Map<string, Set<string>>()

    for (const campaignChunk of chunkArray(uniqueCampaignIds, chunkSize)) {
      const { data, error } = await service
        .from("account_bindings")
        .select("campaign_id, receiving_account_id")
        .in("campaign_id", campaignChunk)
        .is("released_at", null)

      if (error) {
        logFailClosed("account_bindings lookup failed", error)
        return new Set<string>()
      }

      const rows: unknown[] = Array.isArray(data) ? data : []
      for (const raw of rows) {
        if (!isPlainRecord(raw)) continue
        if (raw.released_at !== undefined && raw.released_at !== null) continue
        const campaignId = typeof raw.campaign_id === "string" ? raw.campaign_id.trim() : ""
        const accountId = typeof raw.receiving_account_id === "string" ? raw.receiving_account_id.trim() : ""
        if (!campaignId || !accountId || !allowedCampaignIds.has(campaignId)) continue

        let boundCampaigns = campaignsByAccount.get(accountId)
        if (!boundCampaigns) {
          boundCampaigns = new Set<string>()
          campaignsByAccount.set(accountId, boundCampaigns)
        }
        boundCampaigns.add(campaignId)
      }
    }

    if (campaignsByAccount.size === 0) {
      return new Set<string>()
    }

    const realtimeCampaignIds = new Set<string>()
    const accountIds = [...campaignsByAccount.keys()]

    for (const accountChunk of chunkArray(accountIds, chunkSize)) {
      const { data, error } = await service
        .from("tingee_links")
        .select("receiving_account_id, bank_bin")
        .in("receiving_account_id", accountChunk)
        .eq("status", "active")

      if (error) {
        logFailClosed("tingee_links lookup failed", error)
        return new Set<string>()
      }

      const rows: unknown[] = Array.isArray(data) ? data : []
      for (const raw of rows) {
        if (!isPlainRecord(raw)) continue
        if (raw.status !== undefined && raw.status !== "active") continue
        const accountId = typeof raw.receiving_account_id === "string" ? raw.receiving_account_id.trim() : ""
        const bankBin = typeof raw.bank_bin === "string" ? raw.bank_bin.trim() : ""
        if (!accountId || !bankBin || !enabledBankBins.has(bankBin)) continue
        const linkedCampaigns = campaignsByAccount.get(accountId)
        if (!linkedCampaigns) continue
        for (const campaignId of linkedCampaigns) {
          realtimeCampaignIds.add(campaignId)
        }
      }
    }

    return realtimeCampaignIds
  } catch (error: unknown) {
    logFailClosed("unexpected error during lookup", error)
    return new Set<string>()
  }
}

/**
 * Convenience single-campaign check for public pages (such as `/chien-dich/[slug]/sao-ke`).
 * Fails closed to `false` on Safe Mode, missing tables, or any DB error.
 */
export async function hasCampaignRealtimeReconcile(
  service: Db,
  campaignId: string,
  options: PublicRealtimeLookupOptions = {}
): Promise<boolean> {
  const trimmed = typeof campaignId === "string" ? campaignId.trim() : ""
  if (!trimmed) return false
  const ids = await listRealtimeCampaignIds(service, [trimmed], options)
  return ids.has(trimmed)
}
