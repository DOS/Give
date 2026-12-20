"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "@/lib/auth/session"
import { getCampaignById, isStaff } from "@/lib/campaigns"
import { dbErrorMessage, done, fail, type ActionResult, type DbErrorLike } from "@/lib/errors"
import { formatVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { isOwnContribution, OWN_CONTRIBUTION_MESSAGES } from "@/lib/own-contribution"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import {
  findContribution,
  getIncoming,
  MATCHABLE_STATUSES,
  normalizeReferenceCode,
  OWNER_MISMATCH_FOR_ORGANIZER,
  OWNER_MISMATCH_FOR_STAFF,
  paidAfterMatch,
  paidBreakdown,
  REFERENCE_CODE,
  UNATTRIBUTED_CAUSES,
} from "@/lib/reconciliation"
import { dbAs, dbService } from "@/lib/supabase"

/**
 * Manual match of an 'unmatched_in' transaction to a contribution of the same
 * campaign, by its organizer or finance/admin staff (design section 2.4,
 * test 14). give.match_transaction runs as the service role with the actor's
 * id as an argument and checks the campaign, the transaction and the
 * contribution under its locks. Because it trusts the id, the transaction,
 * the campaign and the contribution are first read with the actor's own
 * token: PostgREST verifies that token, so a forged session cookie fails
 * here. Used by /quan-ly/chien-dich/[id]/chua-khop and /admin/unmatched.
 */

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."
const TX_NOT_FOUND = dbErrorMessage({ message: "GIVE_TRANSACTION_NOT_FOUND" })

const MATCH_MESSAGES: Record<string, string> = {
  GIVE_TRANSACTION_ALREADY_MATCHED:
    "Giao dịch này đã được khớp với một lượt ủng hộ khác. Mỗi giao dịch chỉ được khớp một lần.",
  GIVE_CONTRIBUTION_NOT_MATCHABLE:
    "Lượt ủng hộ này không nhận thêm tiền được (đã hủy, đã hoàn tiền hoặc không thuộc chiến dịch của giao dịch).",
  GIVE_TRANSACTION_NOT_INBOUND: "Chỉ khớp được các khoản tiền vào.",
  GIVE_TRANSACTION_EXPLAINED:
    "Giao dịch này đã được nhân viên tài chính giải trình là không phải tiền ủng hộ, nên không khớp được nữa.",
  // Linked as money a bank returned (DOS/Give#72), possibly since the page loaded.
  GIVE_TRANSACTION_RETURNED:
    "Giao dịch này đã được nhân viên tài chính ghi nhận là tiền bị ngân hàng trả lại, nên không khớp được nữa. Hãy tải lại trang.",
  GIVE_TRANSACTION_UNATTRIBUTED: `Giao dịch này không thuộc chiến dịch nào, nên không khớp được. Lý do có thể là: ${UNATTRIBUTED_CAUSES}.`,
  // The account's owner is not the campaign's organizer (the database rule of
  // DOS/Give#119, worded in #136). Only an admin data repair clears it, so the
  // organizer is sent to the Give team.
  GIVE_ACCOUNT_OWNER_MISMATCH: OWNER_MISMATCH_FOR_ORGANIZER,
  // Nobody matches money to their own contribution, signed in or as a guest
  // with their email (DOS/Give#199); the organizer is told how it still gets matched.
  GIVE_SELF_REVIEW: OWN_CONTRIBUTION_MESSAGES.matchAsOrganizer,
}

/** The same code worded for finance staff, who are the Give team: it goes to an admin. */
const STAFF_MATCH_MESSAGES: Record<string, string> = {
  ...MATCH_MESSAGES,
  GIVE_ACCOUNT_OWNER_MISMATCH: OWNER_MISMATCH_FOR_STAFF,
  GIVE_SELF_REVIEW: OWN_CONTRIBUTION_MESSAGES.matchAsStaff,
}

export async function matchTransaction(
  transactionId: string,
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(transactionId)) return fail(TX_NOT_FOUND)
  const picked = String(form.get("contribution_id") ?? "")
  const typed = normalizeReferenceCode(String(form.get("reference_code") ?? ""))
  if (picked && typed) return fail("Chọn lượt ủng hộ trong danh sách hoặc nhập mã ủng hộ, không cả hai.")
  if (!picked && !typed) return fail("Chọn lượt ủng hộ cần khớp, hoặc nhập mã ủng hộ.")
  if (picked && !isUuid(picked)) return fail("Lượt ủng hộ không hợp lệ.")
  if (typed && !REFERENCE_CODE.test(typed)) return fail(`"${typed}" không phải mã ủng hộ hợp lệ (dạng GV và 7 ký tự).`)

  const db = dbAs(session.accessToken)
  let tx, campaign, contribution, before
  try {
    tx = await getIncoming(db, transactionId)
    if (!tx) return fail(TX_NOT_FOUND)
    if (tx.direction !== "in") return fail(MATCH_MESSAGES.GIVE_TRANSACTION_NOT_INBOUND)
    if (!tx.campaign_id) return fail(MATCH_MESSAGES.GIVE_TRANSACTION_UNATTRIBUTED)
    campaign = await getCampaignById(db, tx.campaign_id)
    // The account's owner may read the transaction too; matching is for the
    // campaign's organizer and finance/admin staff (give.actor_manages_campaign).
    if (!campaign || (campaign.organizer_id !== session.user.id && !(await isStaff(db, FINANCE_ROLES)))) {
      return fail(TX_NOT_FOUND)
    }
    contribution = await findContribution(db, campaign.id, picked ? { id: picked } : { referenceCode: typed })
    if (!contribution) return fail("Không tìm thấy lượt ủng hộ này trong chiến dịch của giao dịch.")
    if (tx.explained_as) return fail(MATCH_MESSAGES.GIVE_TRANSACTION_EXPLAINED)
    if (tx.returned_of) return fail(MATCH_MESSAGES.GIVE_TRANSACTION_RETURNED)
    if (tx.matched_to) {
      return tx.matched_to === contribution.id
        ? done(`Giao dịch đã được khớp với lượt ủng hộ ${contribution.reference_code} từ trước.`)
        : fail(MATCH_MESSAGES.GIVE_TRANSACTION_ALREADY_MATCHED)
    }
    if (!(MATCHABLE_STATUSES as readonly string[]).includes(contribution.status)) {
      return fail(MATCH_MESSAGES.GIVE_CONTRIBUTION_NOT_MATCHABLE)
    }
    // The picker leaves the viewer's own contributions out; a typed code may still name one.
    if (isOwnContribution(contribution, session.user)) {
      return fail(
        campaign.organizer_id === session.user.id
          ? OWN_CONTRIBUTION_MESSAGES.matchAsOrganizer
          : OWN_CONTRIBUTION_MESSAGES.matchAsStaff
      )
    }
    before = await paidBreakdown(db, campaign.id)
  } catch (error) {
    return fail(dbErrorMessage(error as DbErrorLike))
  }

  const { error } = await dbService()
    .rpc("match_transaction", {
      p_bank_transaction_id: tx.id,
      p_contribution_id: contribution.id,
      p_actor_id: session.user.id,
    })
    .single()
  if (error) {
    const asOrganizer = campaign.organizer_id === session.user.id
    return fail(dbErrorMessage(error, asOrganizer ? MATCH_MESSAGES : STAFF_MATCH_MESSAGES))
  }

  let after = null
  try {
    after = await paidBreakdown(db, campaign.id)
  } catch {
    // The match is recorded; only the totals line is left out.
  }

  revalidatePath(`/quan-ly/chien-dich/${campaign.id}/chua-khop`)
  revalidatePath(`/quan-ly/chien-dich/${campaign.id}`)
  revalidatePath("/admin/unmatched")
  revalidatePath(`/chien-dich/${campaign.slug}`)
  revalidatePath(`/chien-dich/${campaign.slug}/sao-ke`)
  return done(
    `Đã khớp giao dịch ${formatVnd(tx.amount)} với lượt ủng hộ ${contribution.reference_code}.${paidAfterMatch(before, after)}`
  )
}
