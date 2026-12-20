"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "@/lib/auth/session"
import { done, fail, surveyDbErrorMessage, type ActionResult, type DbErrorLike } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { dbAs } from "@/lib/supabase"
import { getCampaignSurvey, isSurveyFulfillmentLocked, validateSurveyAnswersInput } from "@/lib/surveys"
import { ownPledgeById } from "@/server/pledges"
import { isDonationCode } from "@/server/vietqr"

/**
 * Backer-only server action to submit or edit answers to a published, open
 * campaign survey on their own paid pledge (DOS/Give#339).
 *
 * Security invariants:
 * - Reads and writes exclusively through `dbAs(session.accessToken)` under RLS
 *   and `give.submit_pledge_survey_response` SECURITY DEFINER RPC (never `dbService()`).
 * - Verifies `ownPledgeById(db, session.user.id, contributionId)` and matching
 *   `reference_code` before invoking the RPC; the database remains authoritative
 *   on ownership, paid status, open survey, and unshipped/undelivered lock.
 */

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."
const ANSWER_FIELD_PREFIX = "answer_"

export async function submitPledgeSurveyResponse(
  contributionId: string,
  pledgeCode: string,
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)

  const notFound = surveyDbErrorMessage({ message: "GIVE_PLEDGE_NOT_FOUND" })
  if (!isUuid(contributionId) || !isDonationCode(pledgeCode)) return fail(notFound)

  const db = dbAs(session.accessToken)
  let pledge
  try {
    pledge = await ownPledgeById(db, session.user.id, contributionId)
  } catch (error) {
    return fail(surveyDbErrorMessage(error as DbErrorLike))
  }
  if (!pledge || pledge.reference_code !== pledgeCode) {
    return fail(notFound)
  }
  if (pledge.status !== "paid") {
    return fail(surveyDbErrorMessage({ message: "GIVE_SURVEY_PLEDGE_NOT_PAID" }))
  }
  if (isSurveyFulfillmentLocked(pledge.fulfillment_status)) {
    return fail(surveyDbErrorMessage({ message: "GIVE_SURVEY_FULFILLMENT_LOCKED" }))
  }

  let survey
  try {
    survey = await getCampaignSurvey(db, pledge.campaign_id)
  } catch (error) {
    return fail(surveyDbErrorMessage(error as DbErrorLike))
  }
  if (!survey || !survey.published_at) {
    return fail(surveyDbErrorMessage({ message: "GIVE_SURVEY_NOT_PUBLISHED" }))
  }
  if (survey.closed_at) {
    return fail(surveyDbErrorMessage({ message: "GIVE_SURVEY_CLOSED" }))
  }

  const rawAnswers: Record<string, unknown> = Object.create(null)
  for (const [key, value] of form.entries()) {
    if (!key.startsWith(ANSWER_FIELD_PREFIX)) continue
    const qid = key.slice(ANSWER_FIELD_PREFIX.length)
    if (!qid) continue
    rawAnswers[qid] = typeof value === "string" ? value : ""
  }

  const validated = validateSurveyAnswersInput(survey.questions, rawAnswers)
  if (!validated.ok) return fail(validated.error)

  const { error } = await db
    .rpc("submit_pledge_survey_response", {
      p_contribution_id: pledge.id,
      p_answers: validated.data,
    })
    .maybeSingle()

  if (error) return fail(surveyDbErrorMessage(error))

  revalidatePath(`/quan-ly/ung-ho/${pledge.reference_code}`)
  revalidatePath("/quan-ly/dong-gop")
  revalidatePath(`/quan-ly/chien-dich/${pledge.campaign_id}/giao-qua`)
  revalidatePath(`/quan-ly/chien-dich/${pledge.campaign_id}/giao-qua/khao-sat`)

  return done("Đã lưu câu trả lời khảo sát nhận quà. Cảm ơn bạn!")
}
