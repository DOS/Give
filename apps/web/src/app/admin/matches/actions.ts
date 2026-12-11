"use server"

import { revalidatePath } from "next/cache"

import {
  isMatchesFinanceStaffStrict,
  MAX_SPONSOR_MATCH_CAP_VND,
  MIN_SPONSOR_MATCH_CAP_VND,
  parseVietnamMatchTimestamp,
  SPONSOR_LOGO_URL_MAX,
  SPONSOR_MATCH_STATUS_LABELS,
  SPONSOR_NOTE_MAX,
  SPONSOR_WEBSITE_URL_MAX,
  validateOptionalHttpsUrl,
  validateSponsorName,
  validateSponsorTagline,
  type SponsorMatchStatus,
} from "@/lib/admin-matches-workbench"
import { getSession } from "@/lib/auth/session"
import { dbErrorMessage, done, fail, SPONSOR_MATCH_MESSAGES, type ActionResult, type DbErrorLike } from "@/lib/errors"
import { formatVnd, parseVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { dbAs, dbService } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

/**
 * Finance server actions for `/admin/matches` (DOS/Give#491):
 * - `upsertSponsorMatch` -> `give.admin_upsert_sponsor_match`
 * - `updateSponsorMatchStatus` -> `give.admin_set_sponsor_match_status`
 * - `reconcileSponsorMatch` -> `give.reconcile_sponsor_match_transfer`
 *
 * Security invariants:
 * - Every action verifies `getSession()` AND strict `FINANCE_ROLES` via
 *   `isMatchesFinanceStaffStrict(dbAs(session.accessToken))` BEFORE touching
 *   `dbService()`.
 * - Expired/invalid JWTs return a clean sign-in prompt; non-finance callers
 *   are rejected before `dbService()` is ever called.
 * - Four-eyes enforcement (`GIVE_SELF_REVIEW`) is enforced in Postgres and
 *   surfaced cleanly in Vietnamese.
 */

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."

const CREATE_STATUSES = ["active", "draft"] as const
const EDIT_STATUSES = ["draft", "active", "paused", "closed_pending_transfer"] as const
const SETTABLE_STATUSES = ["draft", "active", "paused", "closed_pending_transfer", "cancelled"] as const
type SettableStatus = (typeof SETTABLE_STATUSES)[number]

const SAFE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function revalidateMatchPaths(rawSlug: unknown) {
  revalidatePath("/admin/matches")
  revalidatePath("/admin/unmatched")
  const slug = typeof rawSlug === "string" ? rawSlug.trim() : ""
  if (slug && SAFE_SLUG.test(slug)) {
    revalidatePath(`/chien-dich/${slug}`)
    revalidatePath(`/chien-dich/${slug}/sao-ke`)
    revalidatePath(`/chien-dich/${slug}/bao-cao`)
  } else {
    revalidatePath("/chien-dich/[slug]", "page")
    revalidatePath("/chien-dich/[slug]/sao-ke", "page")
    revalidatePath("/chien-dich/[slug]/bao-cao", "page")
  }
}

async function requireFinanceActor(): Promise<{ ok: true; actorId: string } | { ok: false; result: ActionResult }> {
  const session = await getSession()
  if (!session) return { ok: false, result: fail(SIGNED_OUT) }

  let allowed = false
  try {
    allowed = await isMatchesFinanceStaffStrict(dbAs(session.accessToken))
  } catch (error) {
    if (isSessionRejected(error)) {
      return { ok: false, result: fail(SIGNED_OUT) }
    }
    return { ok: false, result: fail(dbErrorMessage(error as DbErrorLike, SPONSOR_MATCH_MESSAGES)) }
  }

  if (!allowed) {
    return { ok: false, result: fail(SPONSOR_MATCH_MESSAGES.GIVE_NOT_ADMIN) }
  }

  return { ok: true, actorId: session.user.id }
}

/** Creates or updates a 1:1 corporate sponsor matching commitment. */
export async function upsertSponsorMatch(_state: ActionResult, form: FormData): Promise<ActionResult> {
  const auth = await requireFinanceActor()
  if (!auth.ok) return auth.result

  const rawMatchId = String(form.get("match_id") ?? "").trim()
  const isEdit = rawMatchId !== ""
  if (isEdit && !isUuid(rawMatchId)) {
    return fail(dbErrorMessage({ message: "GIVE_SPONSOR_MATCH_NOT_FOUND" }))
  }

  const campaignId = String(form.get("campaign_id") ?? "").trim()
  if (!isUuid(campaignId)) {
    return fail("Hãy chọn chiến dịch từ thiện cần cấu hình tài trợ đối ứng.")
  }

  const nameCheck = validateSponsorName(String(form.get("sponsor_name") ?? ""))
  if (!nameCheck.ok) return fail(nameCheck.message)

  const taglineCheck = validateSponsorTagline(String(form.get("sponsor_tagline") ?? ""))
  if (!taglineCheck.ok) return fail(taglineCheck.message)

  const websiteCheck = validateOptionalHttpsUrl(String(form.get("sponsor_website_url") ?? ""), "Website nhà tài trợ", {
    maxLength: SPONSOR_WEBSITE_URL_MAX,
  })
  if (!websiteCheck.ok) return fail(websiteCheck.message)

  const logoCheck = validateOptionalHttpsUrl(String(form.get("sponsor_logo_url") ?? ""), "Logo nhà tài trợ", {
    maxLength: SPONSOR_LOGO_URL_MAX,
    blockSvg: true,
  })
  if (!logoCheck.ok) return fail(logoCheck.message)

  const capVnd = parseVnd(String(form.get("match_cap_vnd") ?? ""))
  if (capVnd === null || capVnd < MIN_SPONSOR_MATCH_CAP_VND || capVnd > MAX_SPONSOR_MATCH_CAP_VND) {
    return fail(dbErrorMessage({ message: "GIVE_SPONSOR_MATCH_CAP_INVALID" }))
  }

  const startsRaw = String(form.get("starts_at") ?? "").trim()
  if (!startsRaw) {
    return fail("Hãy nhập ngày bắt đầu đợt tài trợ đối ứng.")
  }
  const startsParsed = parseVietnamMatchTimestamp(startsRaw, "start")
  if (!startsParsed.ok || !startsParsed.value) {
    return fail(startsParsed.ok ? "Hãy nhập ngày bắt đầu đợt tài trợ đối ứng." : startsParsed.message)
  }

  const endsRaw = String(form.get("ends_at") ?? "").trim()
  const endsParsed = parseVietnamMatchTimestamp(endsRaw, "end")
  if (!endsParsed.ok) return fail(endsParsed.message)
  if (endsParsed.value && Date.parse(endsParsed.value) <= Date.parse(startsParsed.value)) {
    return fail(dbErrorMessage({ message: "GIVE_SPONSOR_MATCH_WINDOW_INVALID" }))
  }

  const rawStatus = String(form.get("status") ?? (isEdit ? "active" : "draft")).trim()
  if (rawStatus === "fulfilled") {
    return fail(dbErrorMessage({ message: "GIVE_SPONSOR_MATCH_USE_RECONCILE" }))
  }
  const allowedStatuses: readonly string[] = isEdit ? EDIT_STATUSES : CREATE_STATUSES
  if (!allowedStatuses.includes(rawStatus)) {
    return fail(dbErrorMessage({ message: "GIVE_SPONSOR_MATCH_INVALID_STATUS" }))
  }

  const { error } = await dbService().rpc("admin_upsert_sponsor_match", {
    p_match_id: isEdit ? rawMatchId : null,
    p_campaign_id: campaignId,
    p_sponsor_name: nameCheck.value,
    p_sponsor_tagline: taglineCheck.value,
    p_sponsor_website_url: websiteCheck.value,
    p_sponsor_logo_url: logoCheck.value,
    p_match_cap_vnd: capVnd,
    p_starts_at: startsParsed.value,
    p_ends_at: endsParsed.value,
    p_status: rawStatus as SponsorMatchStatus,
    p_actor_id: auth.actorId,
  })

  if (error) {
    return fail(dbErrorMessage(error, SPONSOR_MATCH_MESSAGES))
  }

  revalidateMatchPaths(form.get("campaign_slug"))
  return done(
    isEdit
      ? `Đã cập nhật đợt tài trợ đối ứng của ${nameCheck.value} (hạn mức ${formatVnd(capVnd)}).`
      : `Đã tạo đợt tài trợ đối ứng 1:1 của ${nameCheck.value} với hạn mức ${formatVnd(capVnd)}.`
  )
}

/** Transitions a non-terminal sponsor match between draft, active, paused, closed_pending_transfer, or cancelled. */
export async function updateSponsorMatchStatus(
  matchId: string,
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const auth = await requireFinanceActor()
  if (!auth.ok) return auth.result

  if (!isUuid(matchId)) {
    return fail(dbErrorMessage({ message: "GIVE_SPONSOR_MATCH_NOT_FOUND" }))
  }

  const rawStatus = String(form.get("status") ?? "").trim()
  if (rawStatus === "fulfilled") {
    return fail(dbErrorMessage({ message: "GIVE_SPONSOR_MATCH_USE_RECONCILE" }))
  }
  if (!SETTABLE_STATUSES.includes(rawStatus as SettableStatus)) {
    return fail(dbErrorMessage({ message: "GIVE_SPONSOR_MATCH_INVALID_STATUS" }))
  }
  const nextStatus = rawStatus as SettableStatus

  const reason = String(form.get("reason") ?? "").trim()
  if (reason.length > SPONSOR_NOTE_MAX) {
    return fail(`Lý do hoặc ghi chú tối đa ${SPONSOR_NOTE_MAX} ký tự.`)
  }

  const { error } = await dbService().rpc("admin_set_sponsor_match_status", {
    p_match_id: matchId,
    p_status: nextStatus,
    p_actor_id: auth.actorId,
    p_reason: reason || null,
  })

  if (error) {
    return fail(dbErrorMessage(error, SPONSOR_MATCH_MESSAGES))
  }

  revalidateMatchPaths(form.get("campaign_slug"))
  return done(`Đã chuyển trạng thái đợt tài trợ đối ứng sang “${SPONSOR_MATCH_STATUS_LABELS[nextStatus]}”.`)
}

interface ReconcileRpcRow {
  match_id?: string
  bank_transaction_id?: string
  verified_amount_vnd?: number | string | null
  eligible_at_fulfillment_vnd?: number | string | null
}

/** Reconciles a sponsor match against an open incoming VND `unmatched_in` bank transfer. */
export async function reconcileSponsorMatch(
  matchId: string,
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const auth = await requireFinanceActor()
  if (!auth.ok) return auth.result

  if (!isUuid(matchId)) {
    return fail(dbErrorMessage({ message: "GIVE_SPONSOR_MATCH_NOT_FOUND" }))
  }

  const bankTransactionId = String(form.get("bank_transaction_id") ?? "").trim()
  if (!isUuid(bankTransactionId)) {
    return fail("Hãy chọn một giao dịch ngân hàng tiền vào thực tế để đối soát.")
  }

  const note = String(form.get("note") ?? "").trim()
  if (note.length > SPONSOR_NOTE_MAX) {
    return fail(`Ghi chú đối soát tối đa ${SPONSOR_NOTE_MAX} ký tự.`)
  }

  const { data, error } = await dbService().rpc("reconcile_sponsor_match_transfer", {
    p_match_id: matchId,
    p_bank_transaction_id: bankTransactionId,
    p_actor_id: auth.actorId,
    p_note: note || null,
  })

  if (error) {
    return fail(dbErrorMessage(error, SPONSOR_MATCH_MESSAGES))
  }

  const resultRow = (Array.isArray(data) ? data[0] : data) as ReconcileRpcRow | null | undefined
  const verifiedAmount = Number(resultRow?.verified_amount_vnd)

  revalidateMatchPaths(form.get("campaign_slug"))
  if (Number.isFinite(verifiedAmount) && verifiedAmount > 0) {
    return done(
      `Đã đối soát chuyển khoản tài trợ đối ứng thành công (thực nhận ${formatVnd(verifiedAmount)}). Trang chiến dịch và sao kê công khai đã cập nhật.`
    )
  }
  return done("Đã đối soát chuyển khoản tài trợ đối ứng thành công. Trang chiến dịch và sao kê công khai đã cập nhật.")
}
