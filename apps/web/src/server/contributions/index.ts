import "server-only"

import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { isIP } from "node:net"

import { cookieName, isLocalhost } from "@/lib/auth/cookies"
import type { Db } from "@/lib/campaigns"
import { isStatusToken, type ContributionStatus } from "@/lib/contributions"
import { resolvePayableBankAccount, type ResolvedPayableBankAccount } from "@/lib/payable-account"
import type { OrganizerTingeeLinkMode } from "@/lib/tingee-links"
import { isDonationCode } from "@/server/vietqr"

export { resolvePayableBankAccount, type ResolvedPayableBankAccount }

/**
 * Server side of the donate flow. Money tables are never selected with `*`
 * (the grants refuse it and new columns must stay hidden), so every read
 * lists its columns.
 *
 * Who reads what:
 * - Guests have no database identity. Their status token is checked by
 *   give.get_contribution_status() (API callers that hold the token) or, for
 *   the payment page and its polling, against the stored sha256 under the
 *   service role. The hash is compared here, so it never goes into a query
 *   string.
 * - Signed-in donors read their own contributions with their own token under
 *   RLS (contributions_read).
 * - The campaign's receiving account is readable only by its owner and
 *   finance staff, so the payment details come through the service role,
 *   for a contribution the caller has already proven is theirs.
 */

/**
 * Columns of a contribution the payment page needs. plan_id and plan_period
 * mark a monthly plan's donation (DOS/Give#276), whose QR follows its month
 * instead of the 24 hours of a one-off donation.
 */
const PAYMENT_COLUMNS =
  "id, campaign_id, intended_amount, received_amount, reference_code, status, created_at, plan_id, plan_period"

/**
 * Signed-in donors viewing their own contribution under RLS may also read
 * their chosen public display name and anonymity flag for the thank-you card
 * (DOS/Give#313). Guest tracking lookups never read these columns.
 */
const OWN_PAYMENT_COLUMNS = `${PAYMENT_COLUMNS}, public_name, is_anonymous`

export interface PaymentContribution {
  id: string
  campaign_id: string
  intended_amount: number
  received_amount: number
  reference_code: string
  status: string
  created_at: string
  /** The monthly plan that issued this donation, if any. */
  plan_id: string | null
  /** The first day of the plan month this donation is for (YYYY-MM-DD), with plan_id. */
  plan_period: string | null
  /** Populated only for signed-in ownContribution reads (never guest tracking lookups). */
  public_name?: string | null
  /** Populated only for signed-in ownContribution reads (never guest tracking lookups). */
  is_anonymous?: boolean
}

/** The hex form of sha256(token bytes), as give.create_donation stores it in status_token_hash. */
export function statusTokenHash(token: string): string {
  return createHash("sha256").update(Buffer.from(token, "hex")).digest("hex")
}

/**
 * The cookie that keeps a guest's status token for one donation, so its
 * payment page survives a reload and can poll its status without putting the
 * token in the page URL (a saved tracking link exchanges its token back into
 * this cookie and redirects cleanly, DOS/Give#50). `__Host-` on deployed
 * hosts stops a sibling subdomain from planting one (it requires Path=/).
 */
export function donationCookie(code: string, hostname: string) {
  return {
    name: cookieName(`give_dn_${code}`, hostname),
    options: { httpOnly: true, secure: !isLocalhost(hostname), sameSite: "lax" as const, path: "/" },
  }
}

/** The hostname from a Host header, as getSession() reads it, so cookie names agree everywhere. */
export function hostnameFrom(host: string | null): string {
  return (host ?? "localhost").replace(/:\d+$/, "")
}

/**
 * The client's network address for the donation rate limit, from
 * x-real-ip, else the first x-forwarded-for entry. These are only as good as
 * the proxy that sets them: Vercel overwrites both, but Next.js alone keeps
 * whatever the client sent, so requestClientKeys reads them only on Vercel
 * deployments. A CDN in front of Vercel would make every visitor look like
 * the CDN.
 *
 * An IPv6 address counts as its /64 network, since one connection usually
 * holds a whole /64 (a wider prefix would put many mobile subscribers in one
 * bucket); an IPv4-mapped IPv6 address counts as its IPv4 address. Null when
 * neither header holds an address.
 */
export function clientAddress(headers: { get(name: string): string | null }): string | null {
  for (const raw of [headers.get("x-real-ip"), headers.get("x-forwarded-for")?.split(",")[0]]) {
    const address = normalizeAddress(raw?.trim().replace(/%.*$/, "") ?? "")
    if (address) return address
  }
  return null
}

function normalizeAddress(ip: string): string | null {
  if (isIP(ip) === 4) return ip
  if (isIP(ip) !== 6) return null
  const groups = ipv6Groups(ip)
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join(".")
  }
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`
}

/** The eight 16-bit groups of a valid IPv6 address (isIP has checked it). */
function ipv6Groups(ip: string): number[] {
  const parts = (s: string) =>
    s === ""
      ? []
      : s.split(":").flatMap((p) => {
          if (!p.includes(".")) return [parseInt(p, 16)]
          const [a, b, c, d] = p.split(".").map(Number)
          return [(a << 8) | b, (c << 8) | d]
        })
  const [head, tail] = ip.split("::")
  const left = parts(head)
  if (tail === undefined) return left
  const right = parts(tail)
  return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right]
}

/**
 * The wider network give.create_donation also counts a guest under: the /48
 * of an IPv6 /64, which one site or tunnel commonly holds whole, so rotating
 * through its 65,536 /64 networks does not multiply the limit. Null for IPv4.
 */
export function clientNetwork(address: string | null): string | null {
  const match = /^([0-9a-f]+:[0-9a-f]+:[0-9a-f]+):[0-9a-f]+::\/64$/.exec(address ?? "")
  return match ? `${match[1]}::/48` : null
}

/**
 * The key give.create_donation counts a guest's donations under: an
 * HMAC-SHA256 of the address under a server secret, so the database never
 * sees the address and, without the secret, nobody can turn a key back into
 * one by trying every IPv4 address. Null when the address or the secret is
 * missing; the database then counts the guest in one shared bucket per
 * campaign.
 */
export function donationClientKey(address: string | null, secret: string | undefined): string | null {
  if (!address || !secret) return null
  return createHmac("sha256", secret).update(`give:donation-rate:${address}`).digest("hex")
}

export interface DonationClientKeys {
  clientKey: string | null
  networkKey: string | null
}

/**
 * The rate-limit keys for this request. Only Vercel production and preview
 * deployments get keys: elsewhere (`next start`, or `vercel env pull` output,
 * which sets VERCEL=1 but VERCEL_ENV=development) the address headers are the
 * client's own. The secret is GIVE_RATE_LIMIT_SECRET; previews may fall back to
 * the service-role key, Production may not, since every service on the shared
 * project holds that key. Rotating the secret only restarts the counts.
 */
export function requestClientKeys(headers: { get(name: string): string | null }): DonationClientKeys {
  const deployment = process.env.VERCEL_ENV
  if (deployment !== "production" && deployment !== "preview") return { clientKey: null, networkKey: null }
  const secret =
    process.env.GIVE_RATE_LIMIT_SECRET || (deployment === "preview" ? process.env.SUPABASE_SERVICE_ROLE_KEY : undefined)
  const address = clientAddress(headers)
  const keys = {
    clientKey: donationClientKey(address, secret),
    networkKey: donationClientKey(clientNetwork(address), secret),
  }
  if (!keys.clientKey) {
    // Without a key every guest of a campaign shares one bucket, which one
    // visitor can fill. Say so where the logs are watched.
    console.error(
      `donation rate limit: no client key on ${deployment} (${secret ? "no address header" : "GIVE_RATE_LIMIT_SECRET is not set"})`
    )
  }
  return keys
}

/** At most this many guest donation cookies are kept; Path=/ sends each one with every request. */
export const MAX_DONATION_COOKIES = 20

/**
 * Names of guest donation cookies to drop before adding one more, oldest
 * first (browsers send cookies in creation order), so the request header
 * stays small. When `hostname` is given, only cookies matching that host's
 * prefix (`__Host-` on deployed hosts, unprefixed on localhost) are counted,
 * so unprefixed sibling-subdomain cookies cannot evict `__Host-` ones.
 */
export function donationCookiesToDrop(names: readonly string[], hostname?: string): string[] {
  const prefix = hostname === undefined ? "(__Host-)?" : isLocalhost(hostname) ? "" : "__Host-"
  const pattern = new RegExp(`^${prefix}give_dn_GV[0-9A-Z]{6,7}$`)
  const own = names.filter((name) => pattern.test(name))
  return own.slice(0, Math.max(0, own.length - (MAX_DONATION_COOKIES - 1)))
}

/** The status token in a guest's cookie for this donation, if it looks like one. */
export function donationCookieToken(
  cookies: { get(name: string): { value: string } | undefined },
  code: string,
  hostname: string
): string | null {
  const value = cookies.get(donationCookie(code, hostname).name)?.value
  return isStatusToken(value) ? value : null
}

interface GuestRow extends PaymentContribution {
  status_token_hash: string | null
  status_token_expires_at: string | null
}

// PostgREST returns bytea as a backslash, "x" and the hex digits.
const BYTEA_SHA256 = /^\\x([0-9a-f]{64})$/

/** Expiry of an unexpired receipt tracking token of this contribution, by its hash. */
async function receiptTokenExpiry(service: Db, contributionId: string, hash: string, now: Date): Promise<Date | null> {
  const { data, error } = await service
    .from("contribution_access_tokens")
    .select("expires_at")
    .eq("token_hash", `\\x${hash}`)
    .eq("contribution_id", contributionId)
    .gt("expires_at", now.toISOString())
    .maybeSingle()
  if (error) throw error
  const expiresAt = (data as { expires_at?: string } | null)?.expires_at
  const date = expiresAt ? new Date(expiresAt) : null
  return date && !Number.isNaN(date.getTime()) && date > now ? date : null
}

export interface GuestContributionAccess {
  donation: PaymentContribution
  expiresAt: Date
}

/**
 * A guest's donation and token expiry by reference code, if the status token
 * belongs to it and has not expired. Selects payment-status columns only
 * (never donor name, email or message) and compares the token hash in
 * constant time.
 */
export async function guestContributionAccess(
  service: Db,
  code: string,
  token: string | null | undefined,
  now = new Date()
): Promise<GuestContributionAccess | null> {
  if (!isDonationCode(code) || !isStatusToken(token)) return null
  const { data, error } = await service
    .from("contributions")
    .select(`${PAYMENT_COLUMNS}, status_token_hash, status_token_expires_at`)
    .eq("reference_code", code)
    .eq("kind", "donation")
    .is("contributor_user_id", null)
    .maybeSingle()
  if (error) throw error
  const row = data as GuestRow | null
  if (!row) return null
  const hash = statusTokenHash(token)
  const stored = BYTEA_SHA256.exec(row.status_token_hash ?? "")?.[1]
  const statusExpiry = row.status_token_expires_at ? new Date(row.status_token_expires_at) : null
  const statusTokenValid =
    !!stored &&
    !!statusExpiry &&
    !Number.isNaN(statusExpiry.getTime()) &&
    statusExpiry > now &&
    timingSafeEqual(Buffer.from(stored, "hex"), Buffer.from(hash, "hex"))
  // Otherwise a tracking token from the guest's receipt email (DOS/Give#254):
  // the outbox stores only its hash, looked up exactly by that hash.
  const expiresAt = statusTokenValid ? statusExpiry : await receiptTokenExpiry(service, row.id, hash, now)
  if (!expiresAt) return null
  return {
    donation: {
      id: row.id,
      campaign_id: row.campaign_id,
      intended_amount: row.intended_amount,
      received_amount: row.received_amount,
      reference_code: row.reference_code,
      status: row.status,
      created_at: row.created_at,
      plan_id: row.plan_id ?? null,
      plan_period: row.plan_period ?? null,
    },
    expiresAt,
  }
}

/** A guest's donation by reference code, if the status token belongs to it and has not expired. */
export async function guestContribution(
  service: Db,
  code: string,
  token: string | null | undefined,
  now = new Date()
): Promise<PaymentContribution | null> {
  return (await guestContributionAccess(service, code, token, now))?.donation ?? null
}

/** A signed-in donor's own donation by reference code (RLS also lets organizers read, so match the user). */
export async function ownContribution(db: Db, userId: string, code: string): Promise<PaymentContribution | null> {
  const { data, error } = await db
    .from("contributions")
    .select(OWN_PAYMENT_COLUMNS)
    .eq("reference_code", code)
    .eq("kind", "donation")
    .eq("contributor_user_id", userId)
    .maybeSingle()
  if (error) throw error
  return data as PaymentContribution | null
}

/** Status of a guest donation by its token; null for a wrong, malformed or expired token. */
export async function guestStatus(service: Db, token: string): Promise<ContributionStatus | null> {
  if (!isStatusToken(token)) return null
  const { data, error } = await service
    .rpc("get_contribution_status", { p_status_token: token })
    .select("status, received_amount")
    .maybeSingle()
  if (error) throw error
  return data as ContributionStatus | null
}

/** Status of a signed-in donor's own donation. */
export async function ownStatus(db: Db, userId: string, code: string): Promise<ContributionStatus | null> {
  const { data, error } = await db
    .from("contributions")
    .select("status, received_amount")
    .eq("reference_code", code)
    .eq("contributor_user_id", userId)
    .maybeSingle()
  if (error) throw error
  return data as ContributionStatus | null
}

/** Minimal non-PII live status payload for `/api/donations/[code]/status` (DOS/Give#29). */
export interface DonationLiveStatus {
  id: string
  status: string
  received_amount: number
}

interface LiveStatusRow {
  id: string
  status: string
  received_amount: number | string
}

interface GuestLiveStatusRow extends LiveStatusRow {
  status_token_hash: string | null
  status_token_expires_at: string | null
}

function toDonationLiveStatus(row: LiveStatusRow): DonationLiveStatus {
  const receivedAmount = Number(row.received_amount)
  return {
    id: row.id,
    status: row.status,
    received_amount: Number.isFinite(receivedAmount) ? receivedAmount : 0,
  }
}

/**
 * Earliest immutable `matched_at` timestamp from append-only `give.transaction_matches`
 * for a confirmed donation (never uses mutable `contributions.updated_at`).
 */
export async function firstContributionConfirmedAt(service: Db, contributionId: string): Promise<string | null> {
  const { data, error } = await service
    .from("transaction_matches")
    .select("matched_at")
    .eq("contribution_id", contributionId)
    .order("matched_at", { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  const matchedAt = (data as { matched_at?: unknown } | null)?.matched_at
  return typeof matchedAt === "string" && matchedAt.trim() !== "" ? matchedAt : null
}

/** Live status of a signed-in donor's own donation under RLS (zero PII columns selected). */
export async function ownDonationLiveStatus(db: Db, userId: string, code: string): Promise<DonationLiveStatus | null> {
  if (!isDonationCode(code)) return null
  const { data, error } = await db
    .from("contributions")
    .select("id, status, received_amount")
    .eq("reference_code", code)
    .eq("kind", "donation")
    .eq("contributor_user_id", userId)
    .maybeSingle()
  if (error) throw error
  const row = data as LiveStatusRow | null
  return row ? toDonationLiveStatus(row) : null
}

/**
 * Live status of a guest donation verified by constant-time SHA-256 hash match
 * against its status token (or unexpired receipt tracking token). Strictly
 * selects status/amount + hash columns only — zero PII.
 */
export async function guestDonationLiveStatus(
  service: Db,
  code: string,
  token: string | null | undefined,
  now = new Date()
): Promise<DonationLiveStatus | null> {
  if (!isDonationCode(code) || !isStatusToken(token)) return null
  const { data, error } = await service
    .from("contributions")
    .select("id, status, received_amount, status_token_hash, status_token_expires_at")
    .eq("reference_code", code)
    .eq("kind", "donation")
    .is("contributor_user_id", null)
    .maybeSingle()
  if (error) throw error
  const row = data as GuestLiveStatusRow | null
  if (!row) return null
  const hash = statusTokenHash(token)
  const stored = BYTEA_SHA256.exec(row.status_token_hash ?? "")?.[1]
  const statusExpiry = row.status_token_expires_at ? new Date(row.status_token_expires_at) : null
  const statusTokenValid =
    !!stored &&
    !!statusExpiry &&
    !Number.isNaN(statusExpiry.getTime()) &&
    statusExpiry > now &&
    timingSafeEqual(Buffer.from(stored, "hex"), Buffer.from(hash, "hex"))
  const expiresAt = statusTokenValid ? statusExpiry : await receiptTokenExpiry(service, row.id, hash, now)
  if (!expiresAt) return null
  return toDonationLiveStatus(row)
}

/** PostgREST rejected the session token (expired or invalid). */
export function isSessionRejected(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === "PGRST301" || code === "PGRST303"
}

export interface PaymentCampaign {
  id: string
  slug: string
  title: string
  type: "give" | "back"
  status: string
  starts_at: string | null
  ends_at: string | null
  /** Back campaigns: set while a moderator stopped the payment requests (DOS/Give#89). */
  payments_stopped_at: string | null
  payments_stopped_note: string | null
}

export async function paymentCampaign(service: Db, campaignId: string): Promise<PaymentCampaign | null> {
  const { data, error } = await service
    .from("campaigns")
    .select("id, slug, title, type, status, starts_at, ends_at, payments_stopped_at, payments_stopped_note")
    .eq("id", campaignId)
    .maybeSingle()
  if (error) throw error
  return data as PaymentCampaign | null
}

/**
 * A live give campaign inside its dates, as give.create_donation checks it.
 * Pages use it for wording (closed or not ready yet) and to skip the account
 * lookup; it can only hide payment details, never show more than
 * give.payment_account() in paymentAccount() allows.
 */
export function acceptsDonations(
  campaign: Pick<PaymentCampaign, "type" | "status" | "starts_at" | "ends_at">,
  now = new Date()
): boolean {
  return (
    campaign.type === "give" &&
    campaign.status === "live" &&
    (!campaign.starts_at || new Date(campaign.starts_at) <= now) &&
    (!campaign.ends_at || new Date(campaign.ends_at) > now)
  )
}

export interface PaymentAccount {
  bank_bin: string
  account_number: string
  account_name: string
  /** Bank-issued automated receiving number when an active Tingee link exists, else null. */
  tingee_va_account_number?: string | null
  /** Active Tingee link mode (`"real_account"` or `"va"`), or null when unlinked / pre-migration. */
  tingee_link_mode?: OrganizerTingeeLinkMode | null
}

interface PaymentAccountRow {
  channel: string
  bank_bin: string | null
  account_number: string | null
  account_name: string | null
  tingee_va_account_number?: unknown
  tingee_link_mode?: unknown
}

const MISSING_COLUMN_CODES = new Set(["42703", "PGRST204"])
const PAYMENT_ACCOUNT_BASE_SELECT = "channel, bank_bin, account_number, account_name"
const PAYMENT_ACCOUNT_SELECT = `${PAYMENT_ACCOUNT_BASE_SELECT}, tingee_va_account_number, tingee_link_mode`

function parseTingeeLinkMode(raw: unknown): OrganizerTingeeLinkMode | null {
  return raw === "real_account" || raw === "va" ? raw : null
}

function parseTingeeVaAccountNumber(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  return trimmed !== "" ? trimmed : null
}

/**
 * The bank account a donor pays into. give.payment_account() returns the
 * account give.create_donation accepts a donation for right now (a live give
 * campaign inside its dates, an active binding to a verified account, the
 * organizer verified, a bank account still in the organizer's legal name),
 * so the rule lives in the database only. Give shows bank transfers only, so
 * a wallet counts as no payment details. When there are none Give shows no
 * payment details at all, also for donations created earlier.
 *
 * Pre-migration resilience (DOS/Give#863): tolerates databases before
 * `20270120000000_give_tingee_submerchant_and_va.sql` where
 * `tingee_va_account_number` / `tingee_link_mode` are absent (`42703`/`PGRST204`).
 */
export async function paymentAccount(service: Db, campaignId: string): Promise<PaymentAccount | null> {
  const primary = await service
    .rpc("payment_account", { p_campaign_id: campaignId })
    .select(PAYMENT_ACCOUNT_SELECT)
    .maybeSingle()
  let rawData: unknown = primary.data
  let rawError = primary.error
  if (rawError && typeof rawError.code === "string" && MISSING_COLUMN_CODES.has(rawError.code)) {
    const fallback = await service
      .rpc("payment_account", { p_campaign_id: campaignId })
      .select(PAYMENT_ACCOUNT_BASE_SELECT)
      .maybeSingle()
    rawData = fallback.data
    rawError = fallback.error
  }
  if (rawError) throw rawError
  const a = rawData as PaymentAccountRow | null
  if (!a || a.channel === "crypto" || !a.bank_bin || !a.account_number) return null
  return {
    bank_bin: a.bank_bin,
    account_number: a.account_number,
    account_name: a.account_name ?? "",
    tingee_va_account_number: parseTingeeVaAccountNumber(a.tingee_va_account_number),
    tingee_link_mode: parseTingeeLinkMode(a.tingee_link_mode),
  }
}

/** Maximum concurrent give.payment_account RPCs in one batch lookup. */
export const PAYMENT_ACCOUNT_BATCH_CONCURRENCY = 5

/**
 * Looks up give.payment_account for a set of campaigns with deduplication and
 * bounded concurrency, isolating per-campaign failures so one failed lookup
 * does not block or hide other campaigns. Failed lookups are omitted from the
 * returned map (leaving their status unknown); a campaign with no usable bank
 * account maps to null.
 */
export async function paymentAccounts(
  service: Db,
  campaignIds: readonly string[],
  options: { concurrency?: number; onError?: (campaignId: string, error: unknown) => void } = {}
): Promise<Map<string, PaymentAccount | null>> {
  const ids = [...new Set(campaignIds)]
  const accounts = new Map<string, PaymentAccount | null>()
  if (ids.length === 0) return accounts

  const rawConcurrency = options.concurrency
  const limit =
    typeof rawConcurrency === "number" && Number.isFinite(rawConcurrency)
      ? Math.floor(rawConcurrency)
      : PAYMENT_ACCOUNT_BATCH_CONCURRENCY
  const workers = Math.max(1, Math.min(limit, ids.length))
  let next = 0
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < ids.length) {
        const id = ids[next++]!
        try {
          accounts.set(id, await paymentAccount(service, id))
        } catch (error: unknown) {
          options.onError?.(id, error)
        }
      }
    })
  )
  return accounts
}
