"use server"

import { revalidatePath } from "next/cache"

import { isValidCampaignSlug } from "@/lib/ambassador-hub"
import { ambassadorFormSchema, getMyCampaignAmbassador, upsertMyCampaignAmbassador } from "@/lib/ambassadors"
import { getSession } from "@/lib/auth/session"
import { dbErrorMessage, type DbErrorLike } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { dbAs } from "@/lib/supabase"
import { firstError } from "@/lib/validation"
import { isSessionRejected } from "@/server/contributions"

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."
const AMBASSADOR_LINK_NOT_FOUND = "Không tìm thấy liên kết đồng hành của bạn cho chiến dịch này."

export interface AmbassadorProfileEditState {
  displayName?: string
  showOnLeaderboard?: boolean
  message?: string
  error?: string
}

/**
 * Updates display name and leaderboard opt-in visibility for an existing
 * ambassador link from `/quan-ly/dai-su` (DOS/Give#443).
 *
 * Security invariants:
 * - Strictly caller-authenticated via `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Validates `campaign_id` (`isUuid`) and `display_name` (`ambassadorFormSchema`) before opening DB.
 * - Verifies an existing ambassador row via `getMyCampaignAmbassador` before calling
 *   `upsertMyCampaignAmbassador` so a tampered form can never accidentally create a new link.
 * - Handles expired/rejected JWT (`isSessionRejected`) cleanly with Vietnamese sign-in copy.
 * - Revalidates `/quan-ly/dai-su`, `/quan-ly/dai-su/chung-nhan`, `/quan-ly`, and strictly validated
 *   `/chien-dich/${slug}` only.
 */
export async function updateMyAmbassadorProfileAction(
  state: AmbassadorProfileEditState,
  form: FormData
): Promise<AmbassadorProfileEditState> {
  const session = await getSession()
  if (!session) {
    return {
      displayName: state.displayName,
      showOnLeaderboard: state.showOnLeaderboard,
      error: SIGNED_OUT,
    }
  }

  const campaignId = String(form.get("campaign_id") ?? "")
  const slug = String(form.get("campaign_slug") ?? "")
  if (!isUuid(campaignId)) {
    return {
      displayName: state.displayName,
      showOnLeaderboard: state.showOnLeaderboard,
      error: AMBASSADOR_LINK_NOT_FOUND,
    }
  }

  const rawDisplayName = String(form.get("display_name") ?? "")
  const rawShowValues = form.getAll("show_on_leaderboard").map((value) => String(value))
  const showOnLeaderboardInput = rawShowValues.some((value) => value === "on" || value === "true")

  const parsed = ambassadorFormSchema.safeParse({
    display_name: rawDisplayName,
    show_on_leaderboard: showOnLeaderboardInput,
  })
  if (!parsed.success) {
    return {
      displayName: state.displayName,
      showOnLeaderboard: state.showOnLeaderboard,
      error: firstError(parsed.error),
    }
  }

  const db = dbAs(session.accessToken)
  let knownDisplayName = state.displayName
  let knownShowOnLeaderboard = state.showOnLeaderboard

  try {
    const existing = await getMyCampaignAmbassador(db, campaignId)
    if (!existing) {
      return {
        displayName: knownDisplayName,
        showOnLeaderboard: knownShowOnLeaderboard,
        error: AMBASSADOR_LINK_NOT_FOUND,
      }
    }
    knownDisplayName = existing.display_name
    knownShowOnLeaderboard = existing.show_on_leaderboard

    const saved = await upsertMyCampaignAmbassador(db, {
      campaignId,
      displayName: parsed.data.display_name,
      showOnLeaderboard: parsed.data.show_on_leaderboard,
    })

    revalidatePath("/quan-ly/dai-su")
    revalidatePath("/quan-ly/dai-su/chung-nhan")
    revalidatePath("/quan-ly")
    if (isValidCampaignSlug(slug)) {
      revalidatePath(`/chien-dich/${slug}`)
    }

    return {
      displayName: saved.display_name,
      showOnLeaderboard: saved.show_on_leaderboard,
      message: "Đã lưu cài đặt đại sứ.",
    }
  } catch (error: unknown) {
    if (isSessionRejected(error)) {
      return {
        displayName: knownDisplayName,
        showOnLeaderboard: knownShowOnLeaderboard,
        error: SIGNED_OUT,
      }
    }
    return {
      displayName: knownDisplayName,
      showOnLeaderboard: knownShowOnLeaderboard,
      error: dbErrorMessage(error as DbErrorLike | null),
    }
  }
}
