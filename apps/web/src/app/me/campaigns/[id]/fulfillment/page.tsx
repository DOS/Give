import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { StatusBadge } from "@/components/badges"
import { ActionForm, SubmitButton } from "@/components/forms"
import { SelectAll } from "@/components/SelectAll"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { DownloadIcon } from "@/components/ui/icons"
import { EmptyState } from "@/components/ui/EmptyState"
import { PageHeader } from "@/components/ui/PageHeader"
import { RefCode } from "@/components/ui/RefCode"
import { requireSession } from "@/lib/auth/session"
import { getCampaignById } from "@/lib/campaigns"
import { csvFilenameSlug } from "@/lib/csv"
import { formatDateTime, formatVnd } from "@/lib/format"
import {
  canUpdateFulfillment,
  countByStatus,
  FULFILLMENT_BATCH_MAX,
  FULFILLMENT_LABELS,
  FULFILLMENT_NOTE_MAX,
  FULFILLMENT_STATUSES,
  fulfillmentHref,
  fulfillmentLabel,
  isFulfillmentStatus,
  listFulfillmentPledges,
  parseFulfillmentFilters,
  shippingLines,
  type FulfillmentFilters,
} from "@/lib/fulfillment"
import { isUuid } from "@/lib/ids"
import { listCampaignTiers, sortTiers } from "@/lib/reward-tiers"
import { dbAs } from "@/lib/supabase"
import {
  countCampaignSurveyResponses,
  fulfillmentExportHref,
  getCampaignSurvey,
  listCampaignSurveyResponses,
  surveyState,
  type CampaignSurvey,
  type PledgeSurveyResponse,
} from "@/lib/surveys"

import { MeDetail } from "../../../_components/MePage"
import { checkInputClass } from "../../../_components/Panel"
import { FULFILLMENT_TONES } from "../../../_components/tones"

import { setFulfillment } from "./actions"

export const metadata: Metadata = { title: "Giao quà cho người ủng hộ", robots: { index: false } }

/**
 * The creator's delivery report for a succeeded back campaign (DOS/Give#83):
 * the paid pledges, filtered by tier and delivery status, each with its own
 * status and note, plus one status and note for every ticked pledge. Read
 * under RLS with the creator's token.
 */
export default async function FulfillmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const session = await requireSession(`/me/campaigns/${id}/fulfillment`)
  if (!isUuid(id)) notFound()
  const db = dbAs(session.accessToken)
  const campaign = await getCampaignById(db, id)
  if (!campaign || campaign.organizer_id !== session.user.id || campaign.type !== "back") notFound()

  const open = canUpdateFulfillment(campaign)
  const filters = parseFulfillmentFilters(await searchParams)
  const [tiers, { pledges, total }, survey] = open
    ? await Promise.all([
        listCampaignTiers(db, campaign.id),
        listFulfillmentPledges(db, campaign.id, filters),
        getCampaignSurvey(db, campaign.id),
      ])
    : [[], { pledges: [], total: 0 }, null]
  const surveyPublished = Boolean(survey?.published_at)
  const [surveyResponseCount, surveyResponses] =
    open && surveyPublished
      ? await Promise.all([
          countCampaignSurveyResponses(db, campaign.id),
          pledges.length > 0
            ? listCampaignSurveyResponses(
                db,
                campaign.id,
                pledges.map((p) => p.id)
              )
            : Promise.resolve(new Map<string, PledgeSurveyResponse>()),
        ])
      : [0, new Map<string, PledgeSurveyResponse>()]
  const tierTitle = new Map(tiers.map((t) => [t.id, t.title]))
  const counts = countByStatus(pledges)
  const filtered = filters.tier !== null || filters.status !== null
  const totalPages = Math.max(1, Math.ceil(total / FULFILLMENT_BATCH_MAX))
  const hasPrev = filters.page > 1
  const hasNext = filters.page < totalPages
  const currentSurveyState = surveyState(survey)
  const exportHref = fulfillmentExportHref(campaign.id, filters)
  const safeSlug = csvFilenameSlug(campaign.slug, "giao-qua")

  return (
    <MeDetail>
      <PageHeader
        back={{ href: `/me/campaigns/${campaign.id}`, label: campaign.title }}
        title="Giao quà cho người ủng hộ"
      >
        Danh sách người đã thanh toán đủ. Cập nhật tình trạng giao quà (kèm ghi chú như mã vận đơn) cho từng người, hoặc
        đánh dấu nhiều người rồi cập nhật cùng lúc. Người ủng hộ thấy trạng thái và ghi chú trong mục Ủng hộ của tôi;
        ghi chú không hiện công khai. Không ghi thông tin riêng của người khác vào ghi chú.
      </PageHeader>

      {!open ? (
        <div className="space-y-4">
          <Callout>
            Chỉ cập nhật giao quà được khi dự án đã gây quỹ thành công. Trạng thái hiện tại:{" "}
            <StatusBadge status={campaign.status} />
          </Callout>
          {campaign.status === "live" && (
            <div className="flex flex-wrap items-center justify-between gap-4 card p-4 sm:p-6">
              <div className="min-w-0 space-y-1">
                <h2 className="text-h3 text-fg">Khảo sát người ủng hộ</h2>
                <p className="text-sm text-muted">
                  Bạn có thể soạn sẵn bản nháp khảo sát (kích cỡ, màu sắc, ghi chú nhận quà) ngay trong lúc dự án đang
                  gây quỹ, và gửi tới người ủng hộ khi dự án đạt mục tiêu.
                </p>
              </div>
              <ButtonLink href={`/me/campaigns/${campaign.id}/fulfillment/survey`} variant="secondary">
                Soạn trước khảo sát người ủng hộ
              </ButtonLink>
            </div>
          )}
        </div>
      ) : (
        <>
          <section
            aria-labelledby="fulfillment-survey-bar-heading"
            className="flex flex-wrap items-center justify-between gap-4 card p-4 sm:p-6"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="fulfillment-survey-bar-heading" className="text-h3 text-fg">
                  Khảo sát người ủng hộ &amp; xuất dữ liệu
                </h2>
                {currentSurveyState === "draft" && <Badge tone="warning">Bản nháp</Badge>}
                {currentSurveyState === "open" && <Badge tone="brand">Đang mở khảo sát</Badge>}
                {currentSurveyState === "closed" && <Badge tone="neutral">Đã đóng khảo sát</Badge>}
              </div>
              <p className="text-sm text-muted">
                {surveyPublished && survey ? (
                  <>
                    <span className="font-medium text-fg">{survey.title}</span> · Đã nhận{" "}
                    <span className="font-semibold text-fg tabular-nums">{surveyResponseCount}</span> phản hồi.
                  </>
                ) : currentSurveyState === "draft" ? (
                  "Bạn đã có bản nháp khảo sát chưa phát hành. Mở trình soạn thảo để hoàn tất và gửi tới người ủng hộ."
                ) : (
                  "Tạo khảo sát để thu thập kích cỡ, màu sắc hoặc ghi chú nhận quà từ người ủng hộ đã thanh toán đủ."
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ButtonLink href={`/me/campaigns/${campaign.id}/fulfillment/survey`} variant="secondary">
                {currentSurveyState === "none"
                  ? "Tạo khảo sát người ủng hộ"
                  : currentSurveyState === "draft"
                    ? "Tiếp tục soạn khảo sát"
                    : "Quản lý khảo sát"}
              </ButtonLink>
              <a
                href={exportHref}
                download={`giao-qua-${safeSlug}.csv`}
                className={buttonClass({ variant: "secondary" })}
              >
                <DownloadIcon aria-hidden />
                <span>Tải CSV giao quà &amp; khảo sát</span>
              </a>
            </div>
          </section>

          <form
            method="get"
            aria-label="Lọc người ủng hộ"
            className="grid gap-4 card p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:p-6 [&>*]:min-w-0"
          >
            <div>
              <label htmlFor="filter_tier" className="label">
                Phần thưởng
              </label>
              <select id="filter_tier" name="tier" className="field" defaultValue={filters.tier ?? ""}>
                <option value="">Tất cả</option>
                {sortTiers(tiers).map((tier) => (
                  <option key={tier.id} value={tier.id}>
                    {tier.title}
                  </option>
                ))}
                <option value="none">Không nhận quà</option>
              </select>
            </div>
            <div>
              <label htmlFor="filter_status" className="label">
                Tình trạng giao quà
              </label>
              <select id="filter_status" name="status" className="field" defaultValue={filters.status ?? ""}>
                <option value="">Tất cả</option>
                <option value="none">Chưa cập nhật</option>
                {FULFILLMENT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {FULFILLMENT_LABELS[status]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={buttonClass({ variant: "secondary" })}>
                Lọc
              </button>
              {filtered && (
                <Link href={fulfillmentHref(campaign.id)} className="inline-flex min-h-11 items-center link">
                  Bỏ lọc
                </Link>
              )}
            </div>
          </form>

          <div className="space-y-6">
            {pledges.length === 0 ? (
              <EmptyState
                level={2}
                title={
                  hasPrev && total > 0
                    ? "Trang này không còn lượt ủng hộ nào."
                    : filtered
                      ? "Không có lượt ủng hộ nào khớp bộ lọc."
                      : "Chưa có người ủng hộ nào thanh toán đủ."
                }
              />
            ) : (
              <FulfillmentForm
                campaignId={campaign.id}
                pledges={pledges}
                total={total}
                tierTitle={tierTitle}
                counts={counts}
                filters={filters}
                survey={surveyPublished ? survey : null}
                surveyResponses={surveyResponses}
              />
            )}

            {(hasPrev || hasNext) && (
              <nav aria-label="Phân trang người ủng hộ" className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-muted">
                  Trang {filters.page} / {Math.max(filters.page, totalPages)} ({total} lượt ủng hộ)
                </p>
                <div className="flex flex-wrap gap-2">
                  {hasPrev && (
                    <ButtonLink
                      href={fulfillmentHref(campaign.id, { ...filters, page: Math.min(filters.page - 1, totalPages) })}
                      variant="secondary"
                    >
                      Trang trước
                    </ButtonLink>
                  )}
                  {hasNext && (
                    <ButtonLink
                      href={fulfillmentHref(campaign.id, { ...filters, page: filters.page + 1 })}
                      variant="secondary"
                    >
                      Trang sau
                    </ButtonLink>
                  )}
                </div>
              </nav>
            )}
          </div>
        </>
      )}
    </MeDetail>
  )
}

function FulfillmentForm({
  campaignId,
  pledges,
  total,
  tierTitle,
  counts,
  filters,
  survey,
  surveyResponses,
}: {
  campaignId: string
  pledges: Awaited<ReturnType<typeof listFulfillmentPledges>>["pledges"]
  total: number
  tierTitle: Map<string, string>
  counts: ReturnType<typeof countByStatus>
  filters: FulfillmentFilters
  survey: CampaignSurvey | null
  surveyResponses: Map<string, PledgeSurveyResponse>
}) {
  const rangeStart = (filters.page - 1) * FULFILLMENT_BATCH_MAX + 1
  const rangeEnd = rangeStart + pledges.length - 1
  const multiPage = total > pledges.length || filters.page > 1
  const savedStateKey = pledges
    .map(
      (p) => `${p.id}:${p.fulfillment_status ?? "none"}:${p.fulfillment_updated_at ?? ""}:${p.fulfillment_note ?? ""}`
    )
    .join("|")

  return (
    <ActionForm action={setFulfillment.bind(null, campaignId)} resetOnSuccess className="space-y-6">
      {/* Enter in a field must not submit: the default button is disabled (each row and the bulk bar have their own). */}
      <button type="submit" disabled hidden aria-hidden tabIndex={-1} />

      <p className="max-w-[68ch] text-fg">
        {multiPage
          ? `Hiện ${rangeStart}–${rangeEnd} trong ${total} lượt ủng hộ${filters.tier || filters.status ? " khớp bộ lọc" : ""} (tối đa ${FULFILLMENT_BATCH_MAX} mỗi trang).`
          : `${pledges.length} lượt ủng hộ${filters.tier || filters.status ? " khớp bộ lọc" : ""}.`}{" "}
        {counts.none > 0 && `${counts.none} chưa cập nhật. `}
        {FULFILLMENT_STATUSES.filter((s) => counts[s] > 0)
          .map((s) => `${counts[s]} ${FULFILLMENT_LABELS[s].toLowerCase()}`)
          .join(", ")}
      </p>

      <fieldset className="min-w-0 rounded-md bg-surface p-4 sm:p-6">
        <legend className="float-left w-full text-h3 text-fg">Cập nhật nhiều người cùng lúc</legend>
        <div key={savedStateKey} className="clear-left space-y-4 pt-2">
          <SelectAll name="contribution_id" label="Chọn tất cả trong danh sách" />
          <div className="grid gap-4 sm:grid-cols-[12rem_1fr] lg:grid-cols-[12rem_1fr_auto] lg:items-end [&>*]:min-w-0">
            <div>
              <label htmlFor="bulk_status" className="label">
                Trạng thái
              </label>
              <select id="bulk_status" name="status" className="field" defaultValue="in_progress">
                {FULFILLMENT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {FULFILLMENT_LABELS[status]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="bulk_note" className="label">
                Ghi chú (thay ghi chú cũ của những người đã chọn; để trống là xóa ghi chú cũ)
              </label>
              <input
                id="bulk_note"
                name="note"
                className="field"
                maxLength={FULFILLMENT_NOTE_MAX}
                placeholder="Ví dụ: đã gửi qua Giao Hàng Nhanh ngày 10/03"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-1">
              <SubmitButton className={buttonClass()}>Cập nhật những người đã chọn</SubmitButton>
            </div>
          </div>
        </div>
      </fieldset>

      <ul className="divide-y divide-border card">
        {pledges.map((pledge) => {
          const address = shippingLines(pledge.shipping_address)
          const status = isFulfillmentStatus(pledge.fulfillment_status) ? pledge.fulfillment_status : null
          const rowStateKey = `${pledge.fulfillment_status ?? "none"}:${pledge.fulfillment_updated_at ?? ""}:${pledge.fulfillment_note ?? ""}`
          const surveyResponse = survey ? (surveyResponses.get(pledge.id) ?? null) : null
          return (
            <li key={pledge.id} className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
              <div className="flex min-w-0 gap-1">
                {/* The box sits in a 44px hit area; its name stays the aria-label. */}
                <label className="-mt-3 -ml-3 flex size-11 shrink-0 cursor-pointer items-center justify-center">
                  <input
                    key={rowStateKey}
                    type="checkbox"
                    name="contribution_id"
                    value={pledge.id}
                    aria-label={`Chọn lượt ${pledge.reference_code}`}
                    className={checkInputClass}
                  />
                </label>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 font-semibold break-words text-fg">
                      {pledge.public_name ?? "Người ủng hộ"}
                    </span>
                    {pledge.is_anonymous && <span className="text-sm text-muted">(ẩn danh trên trang công khai)</span>}
                    <Badge tone={status ? FULFILLMENT_TONES[status] : "warning"}>{fulfillmentLabel(status)}</Badge>
                    {survey && (
                      <Badge tone={surveyResponse ? "info" : "neutral"}>
                        {surveyResponse ? "Đã trả lời khảo sát" : "Chưa trả lời khảo sát"}
                      </Badge>
                    )}
                  </div>
                  <p className="break-words text-fg">
                    {pledge.reward_tier_id ? (tierTitle.get(pledge.reward_tier_id) ?? "Phần thưởng") : "Không nhận quà"}{" "}
                    · <span className="tabular-nums">{formatVnd(pledge.intended_amount)}</span> · Mã{" "}
                    <RefCode>{pledge.reference_code}</RefCode>
                  </p>
                  {address.length > 0 && (
                    <address className="text-fg not-italic">
                      {address.map((line, i) => (
                        <span key={i} className="block break-words">
                          {line}
                        </span>
                      ))}
                    </address>
                  )}
                  {pledge.fulfillment_note && <p className="break-words text-fg">Ghi chú: {pledge.fulfillment_note}</p>}
                  {pledge.fulfillment_updated_at && (
                    <p className="text-sm text-muted">Cập nhật lúc {formatDateTime(pledge.fulfillment_updated_at)}</p>
                  )}
                  {survey && surveyResponse && (
                    <div className="mt-2 rounded-md bg-surface p-3 text-sm">
                      <p className="font-medium text-fg">
                        Câu trả lời khảo sát{" "}
                        <span className="font-normal text-muted">
                          (gửi lúc {formatDateTime(surveyResponse.updated_at || surveyResponse.submitted_at)})
                        </span>
                      </p>
                      {survey.questions.some((q) => Boolean(surveyResponse.answers[q.id])) ? (
                        <dl className="mt-1.5 space-y-1">
                          {survey.questions.map((q) => {
                            const answer = surveyResponse.answers[q.id]
                            if (!answer) return null
                            return (
                              <div key={q.id} className="break-words">
                                <dt className="inline text-muted">{q.label}: </dt>
                                <dd className="inline whitespace-pre-line text-fg">{answer}</dd>
                              </div>
                            )
                          })}
                        </dl>
                      ) : (
                        <p className="mt-1 text-muted">Đã gửi khảo sát (chưa điền câu trả lời nào).</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {/* Keyed on the saved state: mounted controls ignore a new defaultValue, so after a bulk
                  update the row would otherwise still show, and save back, its old status/note. */}
              <div
                key={rowStateKey}
                className="grid min-w-0 content-start items-start gap-2 self-start sm:grid-cols-[10rem_1fr] [&>*]:min-w-0"
              >
                <select
                  name={`status_${pledge.id}`}
                  aria-label={`Trạng thái giao quà của ${pledge.reference_code}`}
                  className="field"
                  defaultValue={status ?? "pending"}
                >
                  {FULFILLMENT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {FULFILLMENT_LABELS[s]}
                    </option>
                  ))}
                </select>
                <input
                  name={`note_${pledge.id}`}
                  aria-label={`Ghi chú giao quà của ${pledge.reference_code}`}
                  className="field"
                  maxLength={FULFILLMENT_NOTE_MAX}
                  placeholder="Ghi chú"
                  defaultValue={pledge.fulfillment_note ?? ""}
                />
                <div className="sm:col-span-2">
                  <SubmitButton className={buttonClass({ variant: "secondary" })} name="only" value={pledge.id}>
                    Lưu cho người này<span className="sr-only"> ({pledge.reference_code})</span>
                  </SubmitButton>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </ActionForm>
  )
}
