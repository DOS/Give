"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "@/lib/auth/session"
import { getMyCampaignRole } from "@/lib/campaign-members"
import type { CampaignStatus } from "@/lib/campaigns"
import { dbErrorMessage, done, fail, type ActionResult, type DbErrorLike } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { dbAs } from "@/lib/supabase"
import { canEditImpactReport, impactReportSchema, readImpactHighlightsFromForm } from "@/lib/transparency"
import { firstError } from "@/lib/validation"
import { scheduleCampaignImpactReportEmailAlert } from "@/server/email/campaign-alerts"

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."
const NOT_FOUND = "Không tìm thấy chiến dịch của bạn."
const PRIOR_STATUS_READ_FAILED =
  "Hệ thống tạm thời chưa kiểm tra được trạng thái công bố của báo cáo. Hãy thử lại sau ít giây."
const PRIOR_STATUS_MAX_ATTEMPTS = 2
const PRIOR_STATUS_RETRY_DELAY_MS = 100

function sanitizeErrorCode(code: unknown): string | undefined {
  return typeof code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : undefined
}

async function readPriorImpactReportPublishStatus(
  db: ReturnType<typeof dbAs>,
  campaignId: string
): Promise<
  | { status: "published" }
  | { status: "unpublished" }
  | { status: "error"; dbError: DbErrorLike | null; thrownName?: string }
> {
  let lastDbError: DbErrorLike | null = null
  let lastThrownName: string | undefined

  for (let attempt = 1; attempt <= PRIOR_STATUS_MAX_ATTEMPTS; attempt++) {
    try {
      const { data: existingReport, error: existingError } = await db
        .from("campaign_impact_reports")
        .select("published_at")
        .eq("campaign_id", campaignId)
        .maybeSingle()
      if (!existingError) {
        const published = Boolean((existingReport as { published_at?: string | null } | null)?.published_at)
        return { status: published ? "published" : "unpublished" }
      }
      lastDbError = existingError
      lastThrownName = undefined
    } catch (thrown) {
      lastDbError = null
      lastThrownName = thrown instanceof Error ? thrown.name : "UnknownError"
    }

    if (attempt < PRIOR_STATUS_MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, PRIOR_STATUS_RETRY_DELAY_MS))
    }
  }

  return { status: "error", dbError: lastDbError, thrownName: lastThrownName }
}

interface ManagedCampaignRow {
  id: string
  slug: string
  status: CampaignStatus
  organizer_id: string
}

/**
 * Drafts, publishes, or updates a campaign's Closing Impact Report via
 * `give.upsert_campaign_impact_report` (DOS/Give#314).
 *
 * Allowed for the owning organizer OR an active accepted co-organizer editor
 * (#264 narrative scope), strictly when campaign status is `closed`,
 * `succeeded`, or `settling`. Executes under the caller's authenticated JWT
 * (`dbAs(session.accessToken)`), never `dbService()`.
 */
export async function saveImpactReport(
  campaignId: string,
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(campaignId)) return fail(NOT_FOUND)

  const parsed = impactReportSchema.safeParse({
    summary: String(form.get("summary") ?? ""),
    highlights: readImpactHighlightsFromForm(form),
    intent: String(form.get("intent") ?? "draft"),
  })
  if (!parsed.success) return fail(firstError(parsed.error))

  const db = dbAs(session.accessToken)
  const { data: campaignData, error: campaignError } = await db
    .rpc("managed_campaigns", { p_campaign_id: campaignId })
    .select("id, slug, status, organizer_id")
    .maybeSingle()
  if (campaignError) return fail(dbErrorMessage(campaignError))

  const campaign = campaignData as ManagedCampaignRow | null
  if (!campaign) return fail(NOT_FOUND)

  const isOwner = campaign.organizer_id === session.user.id
  if (!isOwner) {
    try {
      const role = await getMyCampaignRole(db, campaign.id)
      if (role !== "editor") return fail(NOT_FOUND)
    } catch (roleError) {
      return fail(dbErrorMessage(roleError as DbErrorLike))
    }
  }

  if (!canEditImpactReport(campaign.status)) {
    return fail(dbErrorMessage({ message: "GIVE_IMPACT_REPORT_STATUS_NOT_ALLOWED" }))
  }

  const publish = parsed.data.intent === "publish"
  let alreadyPublished = false
  if (publish) {
    const prior = await readPriorImpactReportPublishStatus(db, campaign.id)
    if (prior.status === "error") {
      const safeCode = sanitizeErrorCode(prior.dbError?.code)
      console.warn("impact_report.prior_status_read_failed", {
        campaignId: campaign.id,
        attempts: PRIOR_STATUS_MAX_ATTEMPTS,
        ...(safeCode ? { code: safeCode } : {}),
        ...(prior.thrownName ? { error: prior.thrownName } : {}),
      })
      return fail(prior.dbError ? dbErrorMessage(prior.dbError) : PRIOR_STATUS_READ_FAILED)
    }
    alreadyPublished = prior.status === "published"
  }

  const { error } = await db
    .rpc("upsert_campaign_impact_report", {
      p_campaign_id: campaign.id,
      p_summary: parsed.data.summary,
      p_highlights: parsed.data.highlights,
      p_publish: publish,
    })
    .single()
  if (error) return fail(dbErrorMessage(error))

  if (publish && !alreadyPublished) {
    scheduleCampaignImpactReportEmailAlert({
      campaignId: campaign.id,
      campaignSlug: campaign.slug,
      summary: parsed.data.summary,
    })
  }

  revalidatePath(`/quan-ly/chien-dich/${campaign.id}`)
  revalidatePath(`/chien-dich/${campaign.slug}`)
  revalidatePath("/u/[handle]", "page")

  return done(
    publish
      ? "Đã công bố báo cáo tổng kết tác động lên trang chiến dịch."
      : "Đã lưu bản nháp báo cáo tổng kết (chưa công khai)."
  )
}
