"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "@/lib/auth/session"
import { getCampaignById } from "@/lib/campaigns"
import { done, fail, surveyDbErrorMessage, type ActionResult, type DbErrorLike } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { dbAs } from "@/lib/supabase"
import { canDraftSurvey, canPublishSurvey, validateSurveyDraftInput } from "@/lib/surveys"

/**
 * Owner-only server actions for post-funding Backer Surveys (DOS/Give#339).
 *
 * Security invariants:
 * - Strictly enforces DOS/Give#264 owner-only boundary (`campaign.organizer_id === session.user.id`).
 *   Co-organizer editors cannot manage surveys.
 * - Executes authenticated SECURITY DEFINER RPCs (`give.save_campaign_survey`,
 *   `give.close_campaign_survey`) exclusively via `dbAs(session.accessToken)` — never `dbService()`.
 */

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."

interface SaveSurveyRpcRow {
  published_at: string | null
  notified_count: number | null
}

function parseQuestionsJson(
  raw: FormDataEntryValue | null
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "Danh sách câu hỏi không hợp lệ." }
  }
  try {
    return { ok: true, value: JSON.parse(raw) }
  } catch {
    return { ok: false, error: "Danh sách câu hỏi không đúng định dạng." }
  }
}

export async function saveSurvey(campaignId: string, _state: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  const notFound = surveyDbErrorMessage({ message: "GIVE_CAMPAIGN_NOT_FOUND" })
  if (!isUuid(campaignId)) return fail(notFound)

  const rawIntent = form.get("intent")
  const intent = rawIntent === null ? "draft" : typeof rawIntent === "string" ? rawIntent : ""
  if (intent !== "draft" && intent !== "publish") {
    return fail("Thao tác khảo sát không hợp lệ.")
  }
  const publish = intent === "publish"

  const parsedJson = parseQuestionsJson(form.get("questions"))
  if (!parsedJson.ok) return fail(parsedJson.error)

  const validated = validateSurveyDraftInput({
    title: form.get("title") ?? "",
    intro: form.get("intro"),
    questions: parsedJson.value,
  })
  if (!validated.ok) return fail(validated.error)

  const db = dbAs(session.accessToken)
  let campaign
  try {
    campaign = await getCampaignById(db, campaignId)
  } catch (error) {
    return fail(surveyDbErrorMessage(error as DbErrorLike))
  }
  if (!campaign || campaign.organizer_id !== session.user.id || campaign.type !== "back") {
    return fail(notFound)
  }
  if (publish && !canPublishSurvey(campaign)) {
    return fail(surveyDbErrorMessage({ message: "GIVE_SURVEY_CAMPAIGN_NOT_SUCCEEDED" }))
  }
  if (!publish && !canDraftSurvey(campaign)) {
    return fail(surveyDbErrorMessage({ message: "GIVE_SURVEY_CAMPAIGN_STATUS_INVALID" }))
  }

  const { data, error } = await db
    .rpc("save_campaign_survey", {
      p_campaign_id: campaign.id,
      p_title: validated.data.title,
      p_questions: validated.data.questions,
      p_intro: validated.data.intro,
      p_publish: publish,
    })
    .maybeSingle()

  if (error) return fail(surveyDbErrorMessage(error))

  const row = (Array.isArray(data) ? data[0] : data) as SaveSurveyRpcRow | null
  const notified = typeof row?.notified_count === "number" ? row.notified_count : 0

  revalidatePath(`/quan-ly/chien-dich/${campaign.id}/giao-qua`)
  revalidatePath(`/quan-ly/chien-dich/${campaign.id}/giao-qua/khao-sat`)
  revalidatePath("/quan-ly/dong-gop")
  revalidatePath("/quan-ly/ung-ho/[code]", "page")
  revalidatePath("/quan-ly/thong-bao")

  if (!row?.published_at) {
    return done("Đã lưu bản nháp khảo sát người ủng hộ.")
  }
  if (notified > 0) {
    return done(`Đã gửi khảo sát và thông báo tới ${notified} lượt ủng hộ đã thanh toán.`)
  }
  if (publish) {
    return done("Đã lưu và phát hành khảo sát người ủng hộ.")
  }
  return done("Đã lưu thay đổi vào khảo sát đã phát hành.")
}

export async function toggleSurveyClosed(
  campaignId: string,
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  const notFound = surveyDbErrorMessage({ message: "GIVE_CAMPAIGN_NOT_FOUND" })
  if (!isUuid(campaignId)) return fail(notFound)

  const rawClosed = form.get("closed")
  if (rawClosed !== "true" && rawClosed !== "false") {
    return fail("Trạng thái đóng/mở khảo sát không hợp lệ.")
  }
  const closed = rawClosed === "true"

  const db = dbAs(session.accessToken)
  let campaign
  try {
    campaign = await getCampaignById(db, campaignId)
  } catch (error) {
    return fail(surveyDbErrorMessage(error as DbErrorLike))
  }
  if (!campaign || campaign.organizer_id !== session.user.id || campaign.type !== "back") {
    return fail(notFound)
  }
  if (!canPublishSurvey(campaign)) {
    return fail(surveyDbErrorMessage({ message: "GIVE_SURVEY_CAMPAIGN_NOT_SUCCEEDED" }))
  }

  const { error } = await db
    .rpc("close_campaign_survey", {
      p_campaign_id: campaign.id,
      p_closed: closed,
    })
    .maybeSingle()

  if (error) return fail(surveyDbErrorMessage(error))

  revalidatePath(`/quan-ly/chien-dich/${campaign.id}/giao-qua`)
  revalidatePath(`/quan-ly/chien-dich/${campaign.id}/giao-qua/khao-sat`)
  revalidatePath("/quan-ly/dong-gop")
  revalidatePath("/quan-ly/ung-ho/[code]", "page")

  return done(closed ? "Đã đóng khảo sát. Người ủng hộ không thể gửi hoặc sửa câu trả lời." : "Đã mở lại khảo sát.")
}
