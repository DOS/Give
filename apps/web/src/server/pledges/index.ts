import "server-only"

import type { Db } from "@/lib/campaigns"
import { awaitsPayment, PUBLIC_TIER_COLUMNS, type PublicRewardTier } from "@/lib/pledges"
import type { OrganizerTingeeLinkMode } from "@/lib/tingee-links"

/**
 * Server side of the pledge flow (section 4.2). Backers are always signed in:
 * they read their own pledges with their own token under RLS
 * (contributions_read), which also proves the token before anything runs
 * under the service role. The pledge functions and give.pledge_payment run as
 * the service role with the user id the server passes; the payment details
 * come only from give.pledge_payment, for a pledge the caller has just read
 * as theirs. Money tables are never selected with `*`.
 */

/** Columns of a pledge the pledge and payment pages need. */
export const PLEDGE_COLUMNS =
  "id, campaign_id, kind, intended_amount, received_amount, reference_code, status, reward_tier_id, " +
  "shipping_address, public_name, is_anonymous, message, payment_due_at, refund_due_at, fulfillment_status, " +
  "fulfillment_note, fulfillment_updated_at, created_at"

export interface OwnPledge {
  id: string
  campaign_id: string
  kind: "pledge"
  intended_amount: number
  received_amount: number
  reference_code: string
  status: string
  reward_tier_id: string | null
  shipping_address: unknown
  public_name: string | null
  is_anonymous: boolean
  message: string | null
  payment_due_at: string | null
  refund_due_at: string | null
  fulfillment_status: string | null
  fulfillment_note: string | null
  fulfillment_updated_at: string | null
  created_at: string
}

/** bigint columns may arrive as strings, depending on the PostgREST setup. */
function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

function toPledge(row: Record<string, unknown>): OwnPledge {
  return {
    ...(row as unknown as OwnPledge),
    intended_amount: num(row.intended_amount),
    received_amount: num(row.received_amount),
  }
}

/** The signed-in backer's pledge by reference code (RLS also lets organizers read, so match the user). */
export async function ownPledgeByCode(db: Db, userId: string, code: string): Promise<OwnPledge | null> {
  const { data, error } = await db
    .from("contributions")
    .select(PLEDGE_COLUMNS)
    .eq("reference_code", code)
    .eq("kind", "pledge")
    .eq("contributor_user_id", userId)
    .maybeSingle()
  if (error) throw error
  return data ? toPledge(data as unknown as Record<string, unknown>) : null
}

/** The signed-in backer's pledge by id. */
export async function ownPledgeById(db: Db, userId: string, id: string): Promise<OwnPledge | null> {
  const { data, error } = await db
    .from("contributions")
    .select(PLEDGE_COLUMNS)
    .eq("id", id)
    .eq("kind", "pledge")
    .eq("contributor_user_id", userId)
    .maybeSingle()
  if (error) throw error
  return data ? toPledge(data as unknown as Record<string, unknown>) : null
}

/** The backer's pledges on one campaign, newest first (at most one is open). */
export async function ownPledgesOnCampaign(db: Db, userId: string, campaignId: string): Promise<OwnPledge[]> {
  const { data, error } = await db
    .from("contributions")
    .select(PLEDGE_COLUMNS)
    .eq("campaign_id", campaignId)
    .eq("kind", "pledge")
    .eq("contributor_user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20)
  if (error) throw error
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(toPledge)
}

function toTier(row: Record<string, unknown>): PublicRewardTier {
  return {
    ...(row as unknown as PublicRewardTier),
    min_amount: num(row.min_amount),
    quantity_claimed: num(row.quantity_claimed),
    quantity_limit: row.quantity_limit === null || row.quantity_limit === undefined ? null : num(row.quantity_limit),
    quantity_remaining:
      row.quantity_remaining === null || row.quantity_remaining === undefined ? null : num(row.quantity_remaining),
    is_early_bird: Boolean(row.is_early_bird),
    available_until: typeof row.available_until === "string" ? row.available_until : null,
  }
}

/**
 * Whether the signed-in user organizes this campaign, so pages can skip a
 * form that give.create_pledge would refuse (GIVE_OWN_CAMPAIGN). Staff also
 * see other organizers' campaigns in managed_campaigns, hence the id check.
 * False on any error: the database still refuses.
 */
export async function organizesCampaign(db: Db, campaignId: string, userId: string): Promise<boolean> {
  const { data, error } = await db
    .rpc("managed_campaigns", { p_campaign_id: campaignId })
    .select("organizer_id")
    .maybeSingle()
  if (error || !data) return false
  return (data as { organizer_id: string }).organizer_id === userId
}

/** Active tiers of a public campaign, in the creator's order. */
export async function listPublicTiers(db: Db, campaignId: string): Promise<PublicRewardTier[]> {
  const { data, error } = await db
    .from("public_reward_tiers")
    .select(PUBLIC_TIER_COLUMNS)
    .eq("campaign_id", campaignId)
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true })
  if (error) throw error
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(toTier)
}

/** One active tier of a public campaign, or null. */
export async function getPublicTier(db: Db, campaignId: string, tierId: string): Promise<PublicRewardTier | null> {
  const { data, error } = await db
    .from("public_reward_tiers")
    .select(PUBLIC_TIER_COLUMNS)
    .eq("campaign_id", campaignId)
    .eq("id", tierId)
    .maybeSingle()
  if (error) throw error
  return data ? toTier(data as unknown as Record<string, unknown>) : null
}

/** A tier by id as the backer may read it (RLS: tiers of public campaigns), retired ones included. */
export async function getTierTitle(
  db: Db,
  tierId: string
): Promise<{ title: string; estimated_delivery: string | null } | null> {
  const { data, error } = await db
    .from("reward_tiers")
    .select("title, estimated_delivery")
    .eq("id", tierId)
    .maybeSingle()
  if (error) throw error
  return data as { title: string; estimated_delivery: string | null } | null
}

export interface PledgePaymentAccount {
  bank_bin: string
  account_number: string
  account_name: string
  tingee_va_account_number?: string | null
  tingee_link_mode?: OrganizerTingeeLinkMode | null
}

export interface PledgePayment {
  reference_code: string
  status: string
  intended_amount: number
  received_amount: number
  amount_due: number
  payment_due_at: string
  /** NULL when the campaign has no usable bank account right now. */
  account: PledgePaymentAccount | null
}

interface PledgePaymentRow {
  reference_code: string
  status: string
  intended_amount: unknown
  received_amount: unknown
  amount_due: unknown
  payment_due_at: string
  channel: string | null
  bank_bin: string | null
  account_number: string | null
  account_name: string | null
  tingee_va_account_number?: unknown
  tingee_link_mode?: unknown
}

const MISSING_COLUMN_CODES = new Set(["42703", "PGRST204"])
const PLEDGE_PAYMENT_BASE_SELECT =
  "reference_code, status, intended_amount, received_amount, amount_due, payment_due_at, channel, bank_bin, " +
  "account_number, account_name"
const PLEDGE_PAYMENT_SELECT = `${PLEDGE_PAYMENT_BASE_SELECT}, tingee_va_account_number, tingee_link_mode`

function parseTingeeLinkMode(raw: unknown): OrganizerTingeeLinkMode | null {
  return raw === "real_account" || raw === "va" ? raw : null
}

function parseTingeeVaAccountNumber(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  return trimmed !== "" ? trimmed : null
}

/**
 * What the backer pays and where, from give.pledge_payment: a row only for
 * their own pledge waiting for payment before payment_due_at. The account is
 * the campaign's usable bank account (the creator's own, verified, in their
 * legal name), or null when it has none; a wallet counts as none, since Give
 * shows bank transfers only.
 *
 * Pre-migration resilience (DOS/Give#863): tolerates databases before
 * `20270120000000_give_tingee_submerchant_and_va.sql` where
 * `tingee_va_account_number` / `tingee_link_mode` are absent (`42703`/`PGRST204`).
 */
export async function pledgePayment(
  service: Db,
  contributionId: string,
  userId: string
): Promise<PledgePayment | null> {
  const primary = await service
    .rpc("pledge_payment", { p_contribution_id: contributionId, p_user_id: userId })
    .select(PLEDGE_PAYMENT_SELECT)
    .maybeSingle()
  let rawData: unknown = primary.data
  let rawError = primary.error
  if (rawError && typeof rawError.code === "string" && MISSING_COLUMN_CODES.has(rawError.code)) {
    const fallback = await service
      .rpc("pledge_payment", { p_contribution_id: contributionId, p_user_id: userId })
      .select(PLEDGE_PAYMENT_BASE_SELECT)
      .maybeSingle()
    rawData = fallback.data
    rawError = fallback.error
  }
  if (rawError) throw rawError
  const row = rawData as PledgePaymentRow | null
  if (!row) return null
  const usable = row.channel !== "crypto" && !!row.bank_bin && !!row.account_number
  return {
    reference_code: row.reference_code,
    status: row.status,
    intended_amount: num(row.intended_amount),
    received_amount: num(row.received_amount),
    amount_due: num(row.amount_due),
    payment_due_at: row.payment_due_at,
    account: usable
      ? {
          bank_bin: row.bank_bin as string,
          account_number: row.account_number as string,
          account_name: row.account_name ?? "",
          tingee_va_account_number: parseTingeeVaAccountNumber(row.tingee_va_account_number),
          tingee_link_mode: parseTingeeLinkMode(row.tingee_link_mode),
        }
      : null,
  }
}

export interface PledgeBalance {
  status: string
  received_amount: number
  refunded_amount: number
  /** intended - (received - refunded) while the pledge waits for payment, 0 otherwise. */
  amount_due: number
  /** What the creator still owes back: a refund_due pledge's net, a paid pledge's excess (DOS/Give#89). */
  refund_owed_amount: number
  /** A moderator stopped the campaign's payment requests. */
  payments_stopped: boolean
}

/**
 * The money of the backer's own pledges net of refunds, from
 * give.pledge_balances (any status), by pledge id: one pledge, or all of the
 * user's pledges when no id is given. Only the user's own pledges.
 */
export async function pledgeBalances(
  service: Db,
  userId: string,
  contributionId?: string
): Promise<Map<string, PledgeBalance>> {
  const { data, error } = await service
    .rpc("pledge_balances", { p_user_id: userId, p_contribution_id: contributionId ?? null })
    .select(
      "contribution_id, status, received_amount, refunded_amount, amount_due, refund_owed_amount, payments_stopped"
    )
  if (error) throw error
  const rows = (data ?? []) as unknown as Record<string, unknown>[]
  return new Map(
    rows.map((row) => [
      String(row.contribution_id),
      {
        status: String(row.status),
        received_amount: num(row.received_amount),
        refunded_amount: num(row.refunded_amount),
        amount_due: num(row.amount_due),
        refund_owed_amount: num(row.refund_owed_amount),
        payments_stopped: row.payments_stopped === true,
      },
    ])
  )
}

/**
 * What the pledge page needs about the money: the payment details
 * (give.pledge_payment) and the balance net of refunds. While the campaign's
 * payment requests are stopped (DOS/Give#89) the payment details are never
 * asked for, whatever the database would answer. A failed balance read gives
 * null, so the page leaves the amounts out rather than show gross ones.
 */
export async function loadPledgeMoney(
  service: Db,
  pledge: Pick<OwnPledge, "id" | "status">,
  campaign: { payments_stopped_at: string | null },
  userId: string
): Promise<{ payment: PledgePayment | null; balance: PledgeBalance | null }> {
  const waiting = awaitsPayment(pledge.status)
  const [payment, balance] = await Promise.all([
    waiting && !campaign.payments_stopped_at ? pledgePayment(service, pledge.id, userId) : null,
    pledgeBalances(service, userId, pledge.id)
      .then((balances) => balances.get(pledge.id) ?? null)
      .catch((error: unknown) => {
        console.error("pledge page: pledge balance lookup failed", error)
        return null
      }),
  ])
  return { payment, balance }
}
