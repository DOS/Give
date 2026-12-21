"use server"

import { dosafeBankCodeFromBin, type ScreeningInput, type ScreeningReport } from "@/lib/ai-screening/types"
import { requireSession } from "@/lib/auth/session"
import { boundAccountOf } from "@/lib/campaign-account"
import { getMyCampaignRole } from "@/lib/campaign-members"
import {
  getCampaignById,
  getOrganizer,
  getPublicOrganizer,
  listMilestones,
  type CampaignWithRefs,
} from "@/lib/campaigns"
import { dbErrorMessage, type DbErrorLike } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { listMyAccounts } from "@/lib/receiving-accounts"
import { dbAs } from "@/lib/supabase"
import { checkScreeningRateLimit, deriveScreeningRateLimitKey, runTrustScreening } from "@/server/ai-screening"

export type OrganizerPrecheckScope = "full_owner" | "content_only"

export type OrganizerAiPrecheckResult =
  { ok: true; report: ScreeningReport; scope: OrganizerPrecheckScope } | { ok: false; errorVi: string }

const NOT_FOUND_ERROR = "Không tìm thấy chiến dịch hoặc bạn không có quyền kiểm tra."
const FORBIDDEN_ERROR = "Bạn không có quyền chạy kiểm tra AI cho chiến dịch này."

/**
 * Organizer Pre-Submission AI Self-Check Server Action (DOS/Give#557).
 *
 * Security & #264 Co-Organizer Isolation invariants:
 * - Strictly runs under the caller's authenticated JWT via `dbAs(session.accessToken)`.
 *   NEVER uses `dbService()`.
 * - Verifies caller is either the owning organizer (`campaign.organizer_id === session.user.id`)
 *   or an active accepted co-organizer editor (`getMyCampaignRole(db, campaign.id) === "editor"`).
 * - When the caller is an `"editor"`, screens ONLY campaign content and public organizer
 *   display metadata — NEVER queries or exposes owner phone, legal name, or receiving
 *   account details.
 * - Enforces per-user organizer rate limit (`10 checks / hour`).
 */
export async function runOrganizerAiPrecheckAction(campaignId: string): Promise<OrganizerAiPrecheckResult> {
  const safeReturnPath = isUuid(campaignId) ? `/quan-ly/chien-dich/${campaignId}` : "/quan-ly/chien-dich"
  const session = await requireSession(safeReturnPath)

  if (!isUuid(campaignId)) {
    return { ok: false, errorVi: NOT_FOUND_ERROR }
  }

  const db = dbAs(session.accessToken)

  let campaign: CampaignWithRefs | null
  try {
    campaign = await getCampaignById(db, campaignId)
  } catch (error) {
    return { ok: false, errorVi: dbErrorMessage(error as DbErrorLike) }
  }

  if (!campaign) {
    return { ok: false, errorVi: NOT_FOUND_ERROR }
  }

  const isOwner = campaign.organizer_id === session.user.id
  if (!isOwner) {
    try {
      const role = await getMyCampaignRole(db, campaign.id)
      if (role !== "editor") {
        return { ok: false, errorVi: FORBIDDEN_ERROR }
      }
    } catch (error) {
      return { ok: false, errorVi: dbErrorMessage(error as DbErrorLike) }
    }
  }

  const clientKey = deriveScreeningRateLimitKey("organizer", { userId: session.user.id })
  const rateLimit = await checkScreeningRateLimit("organizer", clientKey)
  if (!rateLimit.allowed) {
    const retryMinutes = Math.max(1, Math.ceil(rateLimit.retryAfterSeconds / 60))
    return {
      ok: false,
      errorVi: `Bạn đã dùng hết ${rateLimit.limit} lượt kiểm tra AI trong 1 giờ. Vui lòng thử lại sau khoảng ${retryMinutes} phút.`,
    }
  }

  const baseInput: ScreeningInput = {
    surface: "organizer",
    campaignId: campaign.id,
    campaignSlug: campaign.slug,
    campaignTitle: campaign.title,
    campaignSummary: campaign.summary ?? undefined,
    campaignStory: campaign.story ?? undefined,
    campaignType: campaign.type,
    goalAmountVnd: campaign.goal_amount,
    beneficiaryName: campaign.beneficiary_name ?? undefined,
    endsAt: campaign.ends_at ?? undefined,
  }

  if (isOwner) {
    const [milestones, organizer, accounts] = await Promise.all([
      listMilestones(db, campaign.id).catch(() => []),
      getOrganizer(db, session.user.id).catch(() => null),
      listMyAccounts(db, session.user.id).catch(() => []),
    ])
    const boundAccount = boundAccountOf(accounts, campaign.id)

    baseInput.milestones = milestones.map((m) => ({
      title: m.title,
      targetAmountVnd: m.target_amount,
    }))

    if (organizer) {
      baseInput.phone = organizer.phone ?? undefined
      baseInput.organizerLegalName = organizer.legal_name
      baseInput.organizerName = organizer.display_name
      baseInput.organizerNameSource = "database"
      baseInput.organizerHandle = organizer.handle ?? undefined
      baseInput.organizerVerificationStatus = organizer.verification_status
      baseInput.organizerKind = organizer.kind
    }

    if (boundAccount) {
      baseInput.bankBin = boundAccount.bank_bin ?? undefined
      baseInput.bankCode = dosafeBankCodeFromBin(boundAccount.bank_bin) ?? undefined
      baseInput.accountNumber = boundAccount.account_number ?? undefined
      baseInput.accountName = boundAccount.account_name ?? undefined
    }
  } else {
    // #264 co-organizer isolation: editors NEVER fetch or screen owner phone,
    // legal name, or receiving account numbers.
    const [milestones, publicOrganizer] = await Promise.all([
      listMilestones(db, campaign.id).catch(() => []),
      getPublicOrganizer(db, campaign.id).catch(() => null),
    ])

    baseInput.milestones = milestones.map((m) => ({
      title: m.title,
      targetAmountVnd: m.target_amount,
    }))

    if (publicOrganizer) {
      baseInput.organizerName = publicOrganizer.display_name
      baseInput.organizerVerificationStatus = publicOrganizer.verification_status
      baseInput.organizerKind = publicOrganizer.kind
    }
  }

  try {
    const report = await runTrustScreening(baseInput, { db })
    return {
      ok: true,
      report,
      scope: isOwner ? "full_owner" : "content_only",
    }
  } catch (error) {
    console.error("organizer ai precheck failed", error instanceof Error ? error.message : "unknown")
    return {
      ok: false,
      errorVi: "Không thể chạy kiểm tra AI lúc này. Vui lòng thử lại sau ít phút.",
    }
  }
}
