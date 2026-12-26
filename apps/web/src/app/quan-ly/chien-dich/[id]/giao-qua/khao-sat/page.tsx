import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { StatusBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { requireSession } from "@/lib/auth/session"
import { getCampaignById } from "@/lib/campaigns"
import { csvFilenameSlug } from "@/lib/csv"
import { formatDateTime } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { dbAs } from "@/lib/supabase"
import {
  answeredQuestionIds,
  canDraftSurvey,
  canPublishSurvey,
  chosenOptionsByQuestion,
  countCampaignSurveyResponses,
  fulfillmentExportHref,
  getCampaignSurvey,
  listAllCampaignSurveyResponses,
  surveyState,
} from "@/lib/surveys"

import { MeDetail } from "../../../../_components/MePage"

import { saveSurvey, toggleSurveyClosed } from "./actions"
import { SurveyBuilderForm } from "./SurveyBuilderForm"

export const metadata: Metadata = {
  title: "Khảo sát người ủng hộ",
  robots: { index: false, follow: false },
}

const SURVEY_STATE_LABELS = {
  none: { label: "Chưa tạo", tone: "neutral" as const },
  draft: { label: "Bản nháp", tone: "warning" as const },
  open: { label: "Đang mở nhận phản hồi", tone: "brand" as const },
  closed: { label: "Đã đóng nhận phản hồi", tone: "neutral" as const },
}

/**
 * Owner-only Survey Builder for a `back` campaign (DOS/Give#339).
 *
 * Security invariants:
 * - Strictly enforces DOS/Give#264 owner-only boundary (`campaign.organizer_id === session.user.id`).
 * - Reads exclusively through `dbAs(session.accessToken)` under RLS (never `dbService()`).
 * - Draft allowed in `live` or `succeeded`; publish & close/reopen strictly in `succeeded`.
 */
export default async function CampaignSurveyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireSession(`/quan-ly/chien-dich/${id}/giao-qua/khao-sat`)
  if (!isUuid(id)) notFound()

  const db = dbAs(session.accessToken)
  const campaign = await getCampaignById(db, id)
  if (!campaign || campaign.organizer_id !== session.user.id || campaign.type !== "back") notFound()

  const draftable = canDraftSurvey(campaign)
  const publishable = canPublishSurvey(campaign)

  const survey = draftable ? await getCampaignSurvey(db, campaign.id) : null
  const isPublished = survey?.published_at !== null && survey?.published_at !== undefined

  const [responseCount, responses] = isPublished
    ? await Promise.all([
        countCampaignSurveyResponses(db, campaign.id),
        listAllCampaignSurveyResponses(db, campaign.id),
      ])
    : [0, []]

  const state = surveyState(survey)
  const stateBadge = SURVEY_STATE_LABELS[state]
  const answeredIds = [...answeredQuestionIds(responses)]
  const chosenOptions = chosenOptionsByQuestion(responses, survey?.questions ?? [])

  return (
    <MeDetail>
      <PageHeader
        back={{ href: `/quan-ly/chien-dich/${campaign.id}/giao-qua`, label: "Giao quà cho người ủng hộ" }}
        eyebrow={
          <Badge tone={stateBadge.tone} wrap>
            {stateBadge.label}
          </Badge>
        }
        title="Khảo sát người ủng hộ"
        actions={
          publishable ? (
            <a
              href={fulfillmentExportHref(campaign.id)}
              download={`giao-qua-${csvFilenameSlug(campaign.slug, "giao-qua")}.csv`}
              className={buttonClass({ variant: "secondary" })}
            >
              <DownloadIcon aria-hidden />
              <span>Tải danh sách giao quà (CSV)</span>
            </a>
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <span>Thu thập kích cỡ, màu sắc hoặc ghi chú nhận quà từ người ủng hộ đã thanh toán đủ.</span>
          <InfoTip variant="info" label="Cách gửi khảo sát cho người ủng hộ">
            Khi gửi lần đầu, Give tự động gửi thông báo trong ứng dụng tới các lượt ủng hộ đã thanh toán đủ và chưa gửi
            quà. Người ủng hộ điền trực tiếp trong mục Ủng hộ của tôi.
          </InfoTip>
        </div>
      </PageHeader>

      {!draftable ? (
        <Callout>
          Chỉ soạn khảo sát người ủng hộ khi dự án đang gây quỹ hoặc đã gây quỹ thành công. Trạng thái hiện tại:{" "}
          <StatusBadge status={campaign.status} />
        </Callout>
      ) : (
        <div className="space-y-8">
          {!publishable && (
            <Callout tone="info">
              Dự án đang gây quỹ. Bạn có thể soạn và lưu sẵn bản nháp khảo sát ngay bây giờ; nút gửi cho người ủng hộ sẽ
              mở khi dự án gây quỹ thành công.
            </Callout>
          )}

          {isPublished && survey && (
            <section aria-labelledby="survey-status-heading" className="min-w-0 space-y-4 card p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 id="survey-status-heading" className="text-h3 text-fg">
                      Trạng thái khảo sát
                    </h2>
                    {answeredIds.length > 0 && (
                      <InfoTip variant="info" label="Quy tắc chỉnh sửa câu hỏi đã có phản hồi">
                        Các câu hỏi đã có người trả lời không thể xóa hoặc đổi loại; các phương án đã có người chọn
                        không thể xóa hoặc đổi tên. Bạn vẫn có thể sửa nội dung nhãn, thêm phương án mới hoặc thêm câu
                        hỏi mới.
                      </InfoTip>
                    )}
                  </div>
                  <p className="text-sm text-fg">
                    Đã nhận <span className="font-semibold tabular-nums">{responseCount}</span> phản hồi từ người ủng
                    hộ.
                    {survey.published_at && ` Gửi lần đầu lúc ${formatDateTime(survey.published_at)}.`}
                    {survey.closed_at && ` Đã đóng lúc ${formatDateTime(survey.closed_at)}.`}
                  </p>
                </div>
                {publishable && (
                  <ActionForm action={toggleSurveyClosed.bind(null, campaign.id)}>
                    {survey.closed_at ? (
                      <SubmitButton name="closed" value="false" className={buttonClass({ variant: "secondary" })}>
                        Mở lại khảo sát
                      </SubmitButton>
                    ) : (
                      <SubmitButton
                        name="closed"
                        value="true"
                        className={buttonClass({ variant: "danger" })}
                        confirm="Đóng khảo sát? Người ủng hộ sẽ không thể gửi hoặc chỉnh sửa câu trả lời cho tới khi bạn mở lại."
                      >
                        Đóng khảo sát
                      </SubmitButton>
                    )}
                  </ActionForm>
                )}
              </div>
            </section>
          )}

          <SurveyBuilderForm
            formKey={survey?.updated_at ?? "new"}
            action={saveSurvey.bind(null, campaign.id)}
            initialTitle={survey?.title ?? "Khảo sát thông tin nhận quà"}
            initialIntro={survey?.intro ?? ""}
            initialQuestions={survey?.questions ?? []}
            isPublished={isPublished}
            canPublish={publishable}
            answeredIds={answeredIds}
            chosenOptions={chosenOptions}
          />
        </div>
      )}
    </MeDetail>
  )
}
