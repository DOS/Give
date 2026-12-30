"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "@/lib/auth/session"
import {
  dbErrorMessage,
  done,
  fail,
  OPEN_MESSAGES,
  REVIEW_MESSAGES,
  SEND_BACK_MESSAGES,
  SUSPENDED_SEND_BACK_MESSAGES,
  type ActionResult,
} from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { dbAs } from "@/lib/supabase"
import { scheduleCampaignLaunchedEmailAlert } from "@/server/email/campaign-alerts"

/**
 * Staff actions. They run with the moderator's own token: the database
 * functions check the staff role, block self-review and record history and
 * audit rows, so this file adds no authority of its own.
 */

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."
const STATUS_CHANGED = "Chiến dịch đã đổi trạng thái từ khi trang này tải. Hãy tải lại trang rồi xem lại."

/** Approves a campaign; if its start time has come it also goes live now. */
export async function approveCampaign(
  campaignId: string,
  _state: ActionResult,
  _form: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(campaignId)) return fail(dbErrorMessage({ message: "GIVE_CAMPAIGN_NOT_FOUND" }))
  const db = dbAs(session.accessToken)

  const { data, error: readError } = await db
    .from("campaigns")
    .select("slug, starts_at, ends_at")
    .eq("id", campaignId)
    .maybeSingle()
  if (readError) return fail(dbErrorMessage(readError))
  const campaign = data as { slug: string; starts_at: string | null; ends_at: string | null } | null
  if (!campaign) return fail(dbErrorMessage({ message: "GIVE_CAMPAIGN_NOT_FOUND" }))
  // transition_campaign does not check dates on approval, and an approved
  // campaign past its end date would never go live; send it back instead.
  if (campaign.ends_at && new Date(campaign.ends_at) <= new Date()) {
    return fail("Chiến dịch đã quá ngày kết thúc. Hãy yêu cầu người tổ chức sửa ngày thay vì duyệt.")
  }

  const approved = await db.rpc("transition_campaign", {
    p_campaign_id: campaignId,
    p_to_status: "approved",
    p_expected_status: "in_review",
  })
  if (approved.error) return fail(dbErrorMessage(approved.error, REVIEW_MESSAGES))

  let message = "Đã duyệt. Chiến dịch sẽ tự mở khi tới ngày bắt đầu."
  if (!campaign.starts_at || new Date(campaign.starts_at) <= new Date()) {
    const live = await db.rpc("transition_campaign", {
      p_campaign_id: campaignId,
      p_to_status: "live",
      p_expected_status: "approved",
    })
    message = live.error
      ? `Đã duyệt, nhưng chưa mở được: ${dbErrorMessage(live.error, OPEN_MESSAGES)}`
      : "Đã duyệt và mở chiến dịch công khai."
    if (!live.error) {
      scheduleCampaignLaunchedEmailAlert({ campaignId, campaignSlug: campaign.slug })
    }
  }
  revalidatePath("/admin")
  revalidatePath(`/quan-ly/chien-dich/${campaignId}`)
  revalidatePath("/quan-ly/chien-dich")
  revalidatePath("/quan-ly/thong-bao")
  revalidatePath(`/chien-dich/${campaign.slug}`)
  revalidatePath("/chien-dich")
  revalidatePath("/u/[handle]", "page")
  revalidatePath("/")
  return done(message)
}

/**
 * Sends a campaign back for changes, from review, after approval (DOS/Give#64,
 * #85), or when suspended before its start (DOS/Give#77). Each form says which
 * status it was shown for, and give.transition_campaign checks
 * p_expected_status atomically under its row lock so a stale form left open
 * while another moderator moved the campaign cannot overwrite their decision.
 */
export async function requestChanges(campaignId: string, _state: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(campaignId)) return fail(dbErrorMessage({ message: "GIVE_CAMPAIGN_NOT_FOUND" }))
  const reason = String(form.get("reason") ?? "")
    .trim()
    .slice(0, 2000)
  if (!reason) return fail("Ghi rõ người tổ chức cần sửa gì.")
  const fromStatus = String(form.get("from_status") ?? "")
  if (fromStatus !== "in_review" && fromStatus !== "approved" && fromStatus !== "suspended") return fail(STATUS_CHANGED)
  const db = dbAs(session.accessToken)

  const { data, error: readError } = await db
    .from("campaigns")
    .select("status, slug")
    .eq("id", campaignId)
    .maybeSingle()
  if (readError) return fail(dbErrorMessage(readError))
  const current = data as { status: string; slug?: string | null } | null
  if (!current) return fail(dbErrorMessage({ message: "GIVE_CAMPAIGN_NOT_FOUND" }))
  if (current.status !== fromStatus) return fail(STATUS_CHANGED)

  const { error } = await db.rpc("transition_campaign", {
    p_campaign_id: campaignId,
    p_to_status: "changes_requested",
    p_reason: reason,
    p_expected_status: fromStatus,
  })
  if (error) {
    const overrides =
      fromStatus === "approved"
        ? SEND_BACK_MESSAGES
        : fromStatus === "suspended"
          ? SUSPENDED_SEND_BACK_MESSAGES
          : undefined
    return fail(dbErrorMessage(error, overrides))
  }
  revalidatePath("/admin")
  revalidatePath(`/quan-ly/chien-dich/${campaignId}`)
  revalidatePath("/quan-ly/chien-dich")
  revalidatePath("/quan-ly/thong-bao")
  if (current.slug) {
    revalidatePath(`/chien-dich/${current.slug}`)
  } else {
    revalidatePath("/chien-dich/[slug]", "page")
  }
  return done("Đã gửi yêu cầu chỉnh sửa cho người tổ chức.")
}

/**
 * Sets an organizer's verification. The names and kind the moderator saw
 * travel with the form; the database refuses if the organizer changed them since.
 */
export async function setVerification(userId: string, _state: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(userId)) return fail(dbErrorMessage({ message: "GIVE_ORGANIZER_NOT_FOUND" }))
  const status = String(form.get("status") ?? "")
  if (status !== "verified" && status !== "rejected")
    return fail(dbErrorMessage({ message: "GIVE_VERIFICATION_STATUS_INVALID" }))

  const { error } = await dbAs(session.accessToken).rpc("set_organizer_verification", {
    p_user_id: userId,
    p_status: status,
    p_expected_legal_name: String(form.get("expected_legal_name") ?? ""),
    p_expected_display_name: String(form.get("expected_display_name") ?? ""),
    p_expected_kind: String(form.get("expected_kind") ?? ""),
    p_reason:
      String(form.get("reason") ?? "")
        .trim()
        .slice(0, 500) || null,
  })
  if (error) return fail(dbErrorMessage(error))
  revalidatePath("/admin")
  revalidatePath("/admin/reports")
  revalidatePath("/tao-chien-dich")
  revalidatePath("/quan-ly")
  revalidatePath("/quan-ly/chien-dich/[id]", "page")
  revalidatePath("/quan-ly/tai-khoan")
  revalidatePath("/quan-ly/thong-bao")
  revalidatePath("/chien-dich/[slug]", "page")
  revalidatePath("/u/[handle]", "page")
  revalidatePath("/chien-dich")
  revalidatePath("/")
  return done(status === "verified" ? "Đã xác minh người tổ chức." : "Đã từ chối xác minh.")
}
