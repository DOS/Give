"use server"

import { z } from "zod"

import {
  dosafeBankCodeFromBin,
  maskBankAccountForDisplay,
  maskPhoneForDisplay,
  type ScreeningInput,
} from "@/lib/ai-screening/types"
import { requireSession } from "@/lib/auth/session"
import { bankLabel } from "@/lib/banks"
import { isStaff, listMilestones, type CampaignType, type Db } from "@/lib/campaigns"
import { isUuid } from "@/lib/ids"
import { normalizeAccountNumber } from "@/lib/receiving-accounts"
import { callReadonlyRpc } from "@/lib/rpc-retry"
import { dbAs } from "@/lib/supabase"
import { checkScreeningRateLimit, deriveScreeningRateLimitKey, runTrustScreening } from "@/server/ai-screening"

import type { AdminScreeningActionResult } from "./types"

/**
 * Staff Server Actions for `/admin/ai-screening` (DOS/Give#556).
 *
 * Security & privacy invariants:
 * - ZERO `dbService()` / service-role bypass: every query runs strictly
 *   through caller-authenticated `dbAs(session.accessToken)` under staff RLS.
 * - Strictly gated by `requireSession("/admin/ai-screening")` +
 *   `isStaff(db, ["moderator", "finance", "admin"])`.
 * - Rate-limited per authenticated staff user (60 checks / hour).
 * - Never logs raw phone numbers or raw bank account numbers; display labels
 *   and DOSafe verdicts use `****XXXX` masking.
 */

const ADMIN_SCREENING_ROLES = ["moderator", "finance", "admin"] as const

interface ManagedCampaignScreenRow {
  id: string
  slug: string
  type: CampaignType
  status: string
  organizer_id: string
  title: string
  summary: string | null
  story: string | null
  beneficiary_name: string | null
  goal_amount: number
  ends_at: string | null
  organizer: {
    user_id: string
    kind: string | null
    legal_name: string | null
    display_name: string | null
    phone: string | null
    handle: string | null
    verification_status: string | null
  } | null
}

interface ReceivingAccountScreenRow {
  id: string
  owner_user_id: string
  bank_bin: string | null
  account_number: string | null
  account_name: string | null
  account_kind: "transparent_charity" | "standard" | null
  public_statement_url: string | null
  verification_status: "pending" | "verified" | "rejected" | "disabled"
  bindings?: Array<{ id: string; campaign_id: string; released_at: string | null }> | null
  organizer?: {
    user_id: string
    kind: string | null
    legal_name: string | null
    display_name: string | null
    phone: string | null
    handle: string | null
    verification_status: string | null
  } | null
}

const MANAGED_CAMPAIGN_SCREEN_COLUMNS = [
  "id",
  "slug",
  "type",
  "status",
  "organizer_id",
  "title",
  "summary",
  "story",
  "beneficiary_name",
  "goal_amount",
  "ends_at",
  "organizer:organizers(user_id, kind, legal_name, display_name, phone, handle, verification_status)",
].join(", ")

const RECEIVING_ACCOUNT_SCREEN_COLUMNS = [
  "id",
  "owner_user_id",
  "bank_bin",
  "account_number",
  "account_name",
  "account_kind",
  "public_statement_url",
  "verification_status",
  "bindings:account_bindings(id, campaign_id, released_at)",
  "organizer:organizers(user_id, kind, legal_name, display_name, phone, handle, verification_status)",
].join(", ")

const BOUND_ACCOUNT_COLUMNS =
  "id, owner_user_id, bank_bin, account_number, account_name, account_kind, public_statement_url, verification_status"

function isSafeHttpOrDomainInput(value: string): boolean {
  if (!value) return true
  const trimmed = value.trim()
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return false
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const parsed = new URL(withProtocol)
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.hostname.includes(".")
  } catch {
    return false
  }
}

const adHocAdminScreeningSchema = z.object({
  phone: z.string().trim().max(30, "Số điện thoại quá dài."),
  bankBin: z
    .string()
    .trim()
    .max(12, "Mã BIN ngân hàng không hợp lệ.")
    .refine((v) => v === "" || /^\d{6}$/.test(v), "Mã BIN ngân hàng gồm 6 chữ số."),
  bankCode: z.string().trim().max(24, "Mã ngân hàng quá dài."),
  accountNumber: z.string().trim().max(40, "Số tài khoản quá dài."),
  accountName: z.string().trim().max(120, "Tên chủ tài khoản quá dài."),
  organizerName: z.string().trim().max(150, "Tên người tổ chức quá dài."),
  organizerHandle: z.string().trim().max(80, "Handle người tổ chức quá dài."),
  socialUrl: z
    .string()
    .trim()
    .max(500, "Đường dẫn quá dài.")
    .refine(isSafeHttpOrDomainInput, "Đường dẫn không hợp lệ (dùng https:// hoặc tên miền hợp lệ)."),
  campaignTitle: z.string().trim().max(200, "Tiêu đề chiến dịch quá dài."),
  campaignText: z.string().trim().max(15_000, "Nội dung chiến dịch tối đa 15.000 ký tự."),
})

async function authorizeAdminScreening(): Promise<{ ok: true; userId: string; db: Db } | { ok: false; error: string }> {
  const session = await requireSession("/admin/ai-screening")
  const db = dbAs(session.accessToken)
  const allowed = await isStaff(db, [...ADMIN_SCREENING_ROLES])
  if (!allowed) {
    return {
      ok: false,
      error: "Bạn không có quyền sử dụng công cụ thẩm định AI (yêu cầu quyền kiểm duyệt, tài chính hoặc quản trị).",
    }
  }
  return { ok: true, userId: session.user.id, db }
}

type AdminRateLimitOutcome =
  { allowed: true; remaining: number; limit: number } | { allowed: false; result: AdminScreeningActionResult }

async function consumeAdminRateLimit(userId: string): Promise<AdminRateLimitOutcome> {
  const rateKey = deriveScreeningRateLimitKey("admin", { userId })
  const rate = await checkScreeningRateLimit("admin", rateKey)
  if (!rate.allowed) {
    const waitMinutes = Math.max(1, Math.ceil(rate.retryAfterSeconds / 60))
    return {
      allowed: false,
      result: {
        ok: false,
        error: `Bạn đã đạt giới hạn ${rate.limit} lượt thẩm định/giờ. Vui lòng thử lại sau khoảng ${waitMinutes} phút.`,
        retryAfterSeconds: rate.retryAfterSeconds,
      },
    }
  }
  return { allowed: true, remaining: rate.remaining, limit: rate.limit }
}

async function fetchBoundReceivingAccountForCampaign(
  db: Db,
  campaignId: string
): Promise<ReceivingAccountScreenRow | null> {
  try {
    const { data: bindings, error: bindErr } = await db
      .from("account_bindings")
      .select("id, receiving_account_id")
      .eq("campaign_id", campaignId)
      .is("released_at", null)
      .limit(1)
    if (bindErr || !Array.isArray(bindings) || bindings.length === 0) return null
    const accountId = (bindings[0] as { receiving_account_id?: unknown })?.receiving_account_id
    if (typeof accountId !== "string" || !isUuid(accountId)) return null

    const { data: account, error: accErr } = await db
      .from("receiving_accounts")
      .select(BOUND_ACCOUNT_COLUMNS)
      .eq("id", accountId)
      .maybeSingle()
    if (accErr || !account) return null
    return account as unknown as ReceivingAccountScreenRow
  } catch {
    // Moderator-only staff may not hold finance RLS rights on receiving_accounts.
    return null
  }
}

async function fetchStatementFreshnessForCampaign(db: Db, campaignId: string): Promise<string | null> {
  try {
    const { data, error } = await callReadonlyRpc(db, "public_campaign_statement_freshness", {
      p_campaign_ids: [campaignId],
    })
    if (error || !Array.isArray(data) || data.length === 0) return null
    const row = data[0] as { last_statement_at?: unknown } | undefined
    if (typeof row?.last_statement_at === "string" && !Number.isNaN(Date.parse(row.last_statement_at))) {
      return row.last_statement_at
    }
    return null
  } catch {
    return null
  }
}

function buildAdHocTargetLabel(
  data: z.infer<typeof adHocAdminScreeningSchema>,
  inspectedDomain?: string | null
): string {
  const parts: string[] = []
  if (data.phone) parts.push(`SĐT ${maskPhoneForDisplay(data.phone)}`)
  if (data.accountNumber) {
    const bank = data.bankBin ? bankLabel(data.bankBin) : data.bankCode || "TK"
    parts.push(`${bank} ${maskBankAccountForDisplay(data.accountNumber)}`)
  }
  if (data.organizerName) parts.push(data.organizerName.slice(0, 60))
  else if (data.organizerHandle) parts.push(`@${data.organizerHandle.replace(/^@/, "").slice(0, 40)}`)
  if (data.campaignTitle) parts.push(data.campaignTitle.slice(0, 60))
  else if (parts.length === 0 && data.socialUrl) {
    const safeDomain = inspectedDomain?.trim().slice(0, 80)
    parts.push(safeDomain ? `Liên kết (${safeDomain})` : "Liên kết kiểm tra")
  } else if (parts.length === 0) parts.push("Nội dung chiến dịch")
  return parts.join(" · ")
}

/**
 * Action 1: Runs the 4-layer AI & DOSafe screening engine on a Give campaign
 * fetched strictly through caller-scoped `dbAs(session.accessToken)`.
 */
export async function screenCampaignForAdminAction(campaignId: string): Promise<AdminScreeningActionResult> {
  const auth = await authorizeAdminScreening()
  if (!auth.ok) return auth

  if (!isUuid(campaignId)) {
    return { ok: false, error: "Mã chiến dịch không hợp lệ." }
  }

  const rate = await consumeAdminRateLimit(auth.userId)
  if (!rate.allowed) return rate.result

  try {
    const { data: campaignData, error: campaignError } = await auth.db
      .rpc("managed_campaigns", { p_campaign_id: campaignId })
      .select(MANAGED_CAMPAIGN_SCREEN_COLUMNS)
      .maybeSingle()

    if (campaignError) {
      console.error("admin ai-screening campaign fetch failed", campaignError.code ?? "unknown")
      return { ok: false, error: "Không tải được thông tin chiến dịch để thẩm định." }
    }
    const campaign = campaignData as unknown as ManagedCampaignScreenRow | null
    if (!campaign) {
      return { ok: false, error: "Không tìm thấy chiến dịch hoặc bạn không có quyền xem chiến dịch này." }
    }

    const [boundAccount, milestones, statementFreshness] = await Promise.all([
      fetchBoundReceivingAccountForCampaign(auth.db, campaign.id),
      listMilestones(auth.db, campaign.id).catch(() => []),
      fetchStatementFreshnessForCampaign(auth.db, campaign.id),
    ])

    const input: ScreeningInput = {
      surface: "admin",
      phone: campaign.organizer?.phone ?? undefined,
      bankBin: boundAccount?.bank_bin ?? undefined,
      bankCode: dosafeBankCodeFromBin(boundAccount?.bank_bin) ?? undefined,
      accountNumber: boundAccount?.account_number ?? undefined,
      accountName: boundAccount?.account_name ?? undefined,
      organizerName: campaign.organizer?.display_name ?? undefined,
      organizerLegalName: campaign.organizer?.legal_name ?? undefined,
      organizerNameSource: "database",
      organizerHandle: campaign.organizer?.handle ?? undefined,
      organizerVerificationStatus: campaign.organizer?.verification_status ?? undefined,
      organizerKind: campaign.organizer?.kind ?? undefined,
      socialUrl: boundAccount?.public_statement_url ?? undefined,
      campaignId: campaign.id,
      campaignSlug: campaign.slug,
      campaignTitle: campaign.title,
      campaignSummary: campaign.summary ?? undefined,
      campaignStory: campaign.story ?? undefined,
      campaignType: campaign.type,
      goalAmountVnd: String(campaign.goal_amount),
      milestones: milestones.map((m) => ({
        title: m.title,
        targetAmountVnd: String(m.target_amount),
      })),
      beneficiaryName: campaign.beneficiary_name ?? undefined,
      endsAt: campaign.ends_at ?? undefined,
      statementFreshness: statementFreshness ?? undefined,
    }

    const report = await runTrustScreening(input, { db: auth.db })
    return {
      ok: true,
      report,
      targetLabel: campaign.title,
      remaining: rate.remaining,
      limit: rate.limit,
    }
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "unknown"
    console.error("admin ai-screening campaign action failed", code)
    return { ok: false, error: "Không thể hoàn tất thẩm định AI cho chiến dịch này. Vui lòng thử lại sau." }
  }
}

/**
 * Action 2: Runs the 4-layer AI & DOSafe screening engine on a receiving
 * account (focusing on bank account, Decree 93 reuse cross-check, organizer
 * legal name match, and DOSafe signals) strictly via `dbAs(session.accessToken)`.
 */
export async function screenReceivingAccountForAdminAction(accountId: string): Promise<AdminScreeningActionResult> {
  const auth = await authorizeAdminScreening()
  if (!auth.ok) return auth

  if (!isUuid(accountId)) {
    return { ok: false, error: "Mã tài khoản nhận tiền không hợp lệ." }
  }

  const rate = await consumeAdminRateLimit(auth.userId)
  if (!rate.allowed) return rate.result

  try {
    const { data: accountData, error: accountError } = await auth.db
      .from("receiving_accounts")
      .select(RECEIVING_ACCOUNT_SCREEN_COLUMNS)
      .eq("id", accountId)
      .maybeSingle()

    if (accountError) {
      console.error("admin ai-screening account fetch failed", accountError.code ?? "unknown")
      return { ok: false, error: "Không tải được thông tin tài khoản nhận tiền để thẩm định." }
    }

    const account = accountData as unknown as ReceivingAccountScreenRow | null
    if (!account) {
      return {
        ok: false,
        error: "Không tìm thấy tài khoản nhận tiền hoặc tài khoản này yêu cầu quyền tài chính/quản trị.",
      }
    }

    const activeBinding = (account.bindings ?? []).find((b) => b.released_at === null)
    const input: ScreeningInput = {
      surface: "admin",
      phone: account.organizer?.phone ?? undefined,
      bankBin: account.bank_bin ?? undefined,
      bankCode: dosafeBankCodeFromBin(account.bank_bin) ?? undefined,
      accountNumber: account.account_number ?? undefined,
      accountName: account.account_name ?? undefined,
      organizerName: account.organizer?.display_name ?? undefined,
      organizerLegalName: account.organizer?.legal_name ?? undefined,
      organizerNameSource: "database",
      organizerHandle: account.organizer?.handle ?? undefined,
      organizerVerificationStatus: account.organizer?.verification_status ?? undefined,
      organizerKind: account.organizer?.kind ?? undefined,
      socialUrl: account.public_statement_url ?? undefined,
      campaignId: activeBinding?.campaign_id ?? undefined,
    }

    const report = await runTrustScreening(input, { db: auth.db })
    const maskedAccount = maskBankAccountForDisplay(account.account_number)
    return {
      ok: true,
      report,
      targetLabel: `${bankLabel(account.bank_bin)} ${maskedAccount}`,
      remaining: rate.remaining,
      limit: rate.limit,
    }
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "unknown"
    console.error("admin ai-screening account action failed", code)
    return { ok: false, error: "Không thể hoàn tất thẩm định AI cho tài khoản này. Vui lòng thử lại sau." }
  }
}

/**
 * Action 3: Staff ad-hoc entity lookup across Give DB (caller RLS), DOSafe,
 * deterministic Decree 93 rules, and AI structured audit.
 */
export async function runAdHocAdminScreeningAction(
  _prevState: AdminScreeningActionResult | null,
  formData: FormData
): Promise<AdminScreeningActionResult> {
  const auth = await authorizeAdminScreening()
  if (!auth.ok) return auth

  const parsed = adHocAdminScreeningSchema.safeParse({
    phone: String(formData.get("phone") ?? ""),
    bankBin: String(formData.get("bankBin") ?? ""),
    bankCode: String(formData.get("bankCode") ?? ""),
    accountNumber: String(formData.get("accountNumber") ?? ""),
    accountName: String(formData.get("accountName") ?? ""),
    organizerName: String(formData.get("organizerName") ?? ""),
    organizerHandle: String(formData.get("organizerHandle") ?? ""),
    socialUrl: String(formData.get("socialUrl") ?? ""),
    campaignTitle: String(formData.get("campaignTitle") ?? ""),
    campaignText: String(formData.get("campaignText") ?? ""),
  })

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Dữ liệu tra cứu không hợp lệ."
    return { ok: false, error: firstIssue }
  }

  const data = parsed.data
  const hasAnySignalInput = Boolean(
    data.phone ||
    data.accountNumber ||
    data.organizerName ||
    data.organizerHandle ||
    data.socialUrl ||
    data.campaignTitle ||
    data.campaignText
  )

  if (!hasAnySignalInput) {
    return {
      ok: false,
      error:
        "Vui lòng nhập ít nhất một thông tin cần tra cứu (số điện thoại, số tài khoản, người tổ chức, đường dẫn hoặc nội dung chiến dịch).",
    }
  }

  const rate = await consumeAdminRateLimit(auth.userId)
  if (!rate.allowed) return rate.result

  try {
    const normalizedAccount = data.accountNumber ? normalizeAccountNumber(data.accountNumber) : undefined
    const resolvedBankCode =
      data.bankCode.toUpperCase() || dosafeBankCodeFromBin(data.bankBin || undefined) || undefined

    const input: ScreeningInput = {
      surface: "admin",
      phone: data.phone || undefined,
      bankBin: data.bankBin || undefined,
      bankCode: resolvedBankCode,
      accountNumber: normalizedAccount || undefined,
      accountName: data.accountName || undefined,
      organizerName: data.organizerName || undefined,
      organizerLegalName: data.organizerName || undefined,
      organizerNameSource: "user_input",
      organizerHandle: data.organizerHandle.replace(/^@/, "") || undefined,
      socialUrl: data.socialUrl || undefined,
      campaignTitle: data.campaignTitle || undefined,
      campaignStory: data.campaignText || undefined,
    }

    const report = await runTrustScreening(input, { db: auth.db })
    return {
      ok: true,
      report,
      targetLabel: buildAdHocTargetLabel(data, report.linkInspection?.domain),
      remaining: rate.remaining,
      limit: rate.limit,
    }
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "unknown"
    console.error("admin ai-screening ad-hoc action failed", code)
    return { ok: false, error: "Không thể hoàn tất tra cứu lúc này. Vui lòng thử lại sau." }
  }
}
