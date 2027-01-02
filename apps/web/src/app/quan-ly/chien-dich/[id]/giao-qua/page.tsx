import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { StatusBadge } from "@/components/badges"
import { CopyButton } from "@/components/CopyButton"
import { ActionForm, SubmitButton } from "@/components/forms"
import { SelectAll } from "@/components/SelectAll"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import {
  AlertCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  DownloadIcon,
  PrinterIcon,
  ShieldIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { Progress } from "@/components/ui/Progress"
import { RefCode } from "@/components/ui/RefCode"
import { TagLink } from "@/components/ui/Tag"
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
  shippingLines,
  type FulfillmentPledge,
} from "@/lib/fulfillment"
import {
  computeFulfillmentHealthSummary,
  countActiveWorkbenchFilters,
  FULFILLMENT_QUERY_MAX,
  fulfillmentWorkbenchHref,
  getFulfillmentStatusCounts,
  hasActiveWorkbenchFilters,
  isSurveyFilter,
  listFulfillmentWorkbenchPledges,
  packingSlipsHref,
  parseFulfillmentWorkbenchFilters,
  SURVEY_FILTER_LABELS,
  SURVEY_FILTER_VALUES,
  WORKBENCH_SCAN_MAX_ROWS,
  type FulfillmentHealthSummary,
  type FulfillmentWorkbenchFilters,
} from "@/lib/fulfillment-workbench"
import { isUuid } from "@/lib/ids"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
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
import {
  evaluateCarrierRow,
  MISSING_FIELD_LABELS,
  type CarrierExportRowInput,
  type EvaluatedCarrierRow,
} from "@/lib/vietnam-carrier-export"
import { isSessionRejected } from "@/server/contributions"

import { MeDetail } from "../../../_components/MePage"
import { checkInputClass } from "../../../_components/Panel"
import { FULFILLMENT_TONES } from "../../../_components/tones"

import { setFulfillment } from "./actions"
import { CarrierExportPanel } from "./CarrierExportPanel"
import { PrintFulfillmentButton } from "./PrintFulfillmentButton"

export const metadata: Metadata = {
  title: "Giao quà cho người ủng hộ",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/chien-dich/[id]/giao-qua`
 * (DOS/Give#1299). Kept static and local inside `[data-organizer-fulfillment-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4 portrait
 * margins and dark-on-white ink, hides the `PageHeader` back link, filter chrome, bulk
 * update fieldset, and inline fulfillment controls in print, lets the fulfillment ledger
 * paginate across multiple A4 pages, and protects headings, summary strips, and individual
 * backer rows from mid-page splits.
 */
const ORGANIZER_FULFILLMENT_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-organizer-fulfillment-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-organizer-fulfillment-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  '  [data-organizer-fulfillment-root] > header > p:has(> a[href^="/quan-ly/"]) {',
  "    display: none !important;",
  "  }",
  "  [data-organizer-fulfillment-root] fieldset,",
  "  [data-organizer-fulfillment-root] nav,",
  "  [data-organizer-fulfillment-root] [data-fulfillment-filters-disclosure],",
  "  [data-organizer-fulfillment-root] [data-fulfillment-carrier-export],",
  "  [data-organizer-fulfillment-root] [data-fulfillment-row-controls] {",
  "    display: none !important;",
  "  }",
  "  [data-organizer-fulfillment-root] ul {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-organizer-fulfillment-root] [data-fulfillment-row] {",
  "    display: block !important;",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  [data-organizer-fulfillment-root] h1,",
  "  [data-organizer-fulfillment-root] h2,",
  "  [data-organizer-fulfillment-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-organizer-fulfillment-root] [data-fulfillment-next-step],",
  "  [data-organizer-fulfillment-root] [data-fulfillment-health],",
  "  [data-organizer-fulfillment-root] [data-fulfillment-survey-bar] {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Backer Fulfillment Command Center 2.0 for a succeeded `back` campaign
 * (DOS/Give#83, #339, #420):
 * - Campaign-wide Fulfillment Health KPI strip with true totals across all paid
 *   pledges and 1-click status/survey filter pills.
 * - `?q=` search (reference code / backer display name), `?survey=answered|missing`,
 *   reward tier & delivery status filters, plus active filter chips.
 * - Direct link to owner-only printable A4 Packing Slips & Shipping Manifest.
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (zero `dbService()`),
 *   enforcing DOS/Give#264 owner-only isolation.
 */
export default async function FulfillmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const returnPath = isUuid(id) ? `/quan-ly/chien-dich/${id}/giao-qua` : "/quan-ly/chien-dich"
  const session = await requireSession(returnPath)
  if (!isUuid(id)) notFound()
  const db = dbAs(session.accessToken)
  let campaign
  try {
    campaign = await getCampaignById(db, id)
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }
  if (!campaign || campaign.organizer_id !== session.user.id || campaign.type !== "back") notFound()

  const open = canUpdateFulfillment(campaign)
  const filters = parseFulfillmentWorkbenchFilters(await searchParams)

  let tiers: Awaited<ReturnType<typeof listCampaignTiers>> = []
  let survey: CampaignSurvey | null = null
  let pledges: FulfillmentPledge[] = []
  let total = 0
  let totalPages = 1
  let surveyResponseCount = 0
  let surveyResponses = new Map<string, PledgeSurveyResponse>()
  let scanTruncated = false
  let health: FulfillmentHealthSummary | null = null

  if (open) {
    try {
      if (filters.q === null && filters.survey === null) {
        const [fetchedTiers, fetchedPledges, fetchedSurvey, statusCounts] = await Promise.all([
          listCampaignTiers(db, campaign.id),
          listFulfillmentPledges(db, campaign.id, filters),
          getCampaignSurvey(db, campaign.id),
          getFulfillmentStatusCounts(db, campaign.id),
        ])
        tiers = fetchedTiers
        survey = fetchedSurvey
        pledges = fetchedPledges.pledges
        total = fetchedPledges.total
        totalPages = Math.max(1, Math.ceil(total / FULFILLMENT_BATCH_MAX))
        const surveyPublished = Boolean(survey?.published_at)
        if (surveyPublished) {
          ;[surveyResponseCount, surveyResponses] = await Promise.all([
            countCampaignSurveyResponses(db, campaign.id),
            pledges.length > 0
              ? listCampaignSurveyResponses(
                  db,
                  campaign.id,
                  pledges.map((p) => p.id)
                )
              : Promise.resolve(new Map<string, PledgeSurveyResponse>()),
          ])
        }
        health = computeFulfillmentHealthSummary(statusCounts, {
          published: surveyPublished,
          respondedCount: surveyResponseCount,
        })
      } else {
        const [fetchedTiers, fetchedSurvey, statusCounts] = await Promise.all([
          listCampaignTiers(db, campaign.id),
          getCampaignSurvey(db, campaign.id),
          getFulfillmentStatusCounts(db, campaign.id),
        ])
        tiers = fetchedTiers
        survey = fetchedSurvey
        const surveyPublished = Boolean(survey?.published_at)
        const [workbench, responseCount] = await Promise.all([
          listFulfillmentWorkbenchPledges(db, campaign.id, {
            filters,
            surveyPublished,
            pageSize: FULFILLMENT_BATCH_MAX,
          }),
          surveyPublished ? countCampaignSurveyResponses(db, campaign.id) : Promise.resolve(0),
        ])
        pledges = workbench.pledges
        total = workbench.total
        totalPages = workbench.totalPages
        surveyResponses = workbench.surveyResponses
        scanTruncated = workbench.scanTruncated
        surveyResponseCount = responseCount
        health = computeFulfillmentHealthSummary(statusCounts, {
          published: surveyPublished,
          respondedCount: surveyResponseCount,
        })
      }
    } catch (error) {
      if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
      throw error
    }
  }

  const surveyPublished = Boolean(survey?.published_at)
  const effectiveFilters: FulfillmentWorkbenchFilters = {
    ...filters,
    survey: surveyPublished ? filters.survey : null,
  }
  const tierById = new Map(tiers.map((t) => [t.id, t]))
  const tierTitle = new Map(tiers.map((t) => [t.id, t.title]))
  const carrierExportRows: CarrierExportRowInput[] = open
    ? pledges.map((pledge) => {
        const tier = pledge.reward_tier_id ? (tierById.get(pledge.reward_tier_id) ?? null) : null
        const hasAddressObject =
          pledge.shipping_address !== null &&
          typeof pledge.shipping_address === "object" &&
          !Array.isArray(pledge.shipping_address) &&
          Object.keys(pledge.shipping_address).length > 0
        // If a pledge's tier row is missing from the loaded list (e.g. deleted/archived),
        // preserve shipping eligibility whenever a shipping address was recorded.
        const requiresShipping = tier ? tier.requires_shipping : Boolean(pledge.reward_tier_id && hasAddressObject)
        const response = surveyPublished ? (surveyResponses.get(pledge.id) ?? null) : null
        const surveyParts: string[] = []
        if (surveyPublished && survey && response) {
          for (const q of survey.questions) {
            const answer = response.answers[q.id]
            if (typeof answer === "string" && answer.trim().length > 0) {
              surveyParts.push(`${q.label}: ${answer.trim()}`)
            }
          }
        }
        return {
          id: pledge.id,
          referenceCode: pledge.reference_code,
          backerName: pledge.public_name ?? "Người ủng hộ",
          tierTitle: pledge.reward_tier_id ? (tier?.title ?? "Phần thưởng") : "Không nhận quà",
          requiresShipping,
          intendedAmount: pledge.intended_amount,
          declaredValue: tier?.min_amount ?? pledge.intended_amount,
          shippingAddress: pledge.shipping_address,
          fulfillmentStatus: isFulfillmentStatus(pledge.fulfillment_status) ? pledge.fulfillment_status : null,
          fulfillmentNote: pledge.fulfillment_note,
          surveySummary: surveyParts.length > 0 ? surveyParts.join("; ") : null,
        }
      })
    : []
  const rowReadinessById = new Map<string, EvaluatedCarrierRow>()
  for (const input of carrierExportRows) {
    rowReadinessById.set(input.id, evaluateCarrierRow(input))
  }
  const counts = countByStatus(pledges)
  const activeFilterCount = countActiveWorkbenchFilters(effectiveFilters, surveyPublished)
  const filtered = hasActiveWorkbenchFilters(effectiveFilters, surveyPublished)
  const hasPrev = effectiveFilters.page > 1
  const hasNext = effectiveFilters.page < totalPages
  const currentSurveyState = surveyState(survey)
  const exportHref = fulfillmentExportHref(campaign.id, effectiveFilters)
  const slipsLinkHref = packingSlipsHref(campaign.id, {
    tier: effectiveFilters.tier,
    status: effectiveFilters.status,
    q: effectiveFilters.q,
    survey: effectiveFilters.survey,
  })
  const safeSlug = csvFilenameSlug(campaign.slug, "giao-qua")
  const formKey = [
    effectiveFilters.tier ?? "",
    effectiveFilters.status ?? "",
    effectiveFilters.q ?? "",
    effectiveFilters.survey ?? "",
  ].join("\0")

  const fullExportHref = fulfillmentExportHref(campaign.id, {})
  const nextStep = health
    ? computeFulfillmentNextStep({
        campaignId: campaign.id,
        health,
        filters: effectiveFilters,
        exportHref: fullExportHref,
        safeSlug,
      })
    : null

  const maskedQuery = effectiveFilters.q ? maskPrintableCampaignQuery(effectiveFilters.q).trim() : ""
  const printFilterLabels: string[] = []
  if (open && activeFilterCount > 0) {
    if (maskedQuery.length > 0) {
      printFilterLabels.push(`Tìm: “${maskedQuery}”`)
    }
    if (effectiveFilters.tier) {
      const tierLabel =
        effectiveFilters.tier === "none"
          ? "Không nhận quà"
          : (tierTitle.get(effectiveFilters.tier) ?? "Phần thưởng đã chọn")
      printFilterLabels.push(`Phần thưởng: ${tierLabel}`)
    }
    if (effectiveFilters.status) {
      if (effectiveFilters.status === "none") {
        printFilterLabels.push("Tình trạng: Chưa cập nhật")
      } else if (isFulfillmentStatus(effectiveFilters.status)) {
        printFilterLabels.push(`Tình trạng: ${FULFILLMENT_LABELS[effectiveFilters.status]}`)
      }
    }
    if (effectiveFilters.survey && isSurveyFilter(effectiveFilters.survey)) {
      printFilterLabels.push(SURVEY_FILTER_LABELS[effectiveFilters.survey])
    }
  }

  return (
    <MeDetail>
      <div data-organizer-fulfillment-root="" className="min-w-0 space-y-12 print:space-y-6">
        <style data-organizer-fulfillment-print-css="">{ORGANIZER_FULFILLMENT_A4_PRINT_CSS}</style>
        <PageHeader
          back={{ href: `/quan-ly/chien-dich/${campaign.id}`, label: campaign.title }}
          title="Giao quà cho người ủng hộ"
          actions={open ? <PrintFulfillmentButton /> : undefined}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span>Cập nhật tiến độ giao quà và mã vận đơn cho người đã thanh toán đủ.</span>
            <InfoTip variant="info" label="Quy định hiển thị ghi chú giao quà và quyền riêng tư">
              Bạn có thể cập nhật từng người hoặc đánh dấu nhiều người cùng lúc. Người ủng hộ thấy trạng thái và ghi chú
              trong mục Ủng hộ của tôi; ghi chú không hiện công khai. Không ghi thông tin riêng của người khác vào ghi
              chú.
            </InfoTip>
          </div>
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
                <ButtonLink
                  href={`/quan-ly/chien-dich/${campaign.id}/giao-qua/khao-sat`}
                  variant="secondary"
                  className="print:hidden"
                >
                  Soạn trước khảo sát người ủng hộ
                </ButtonLink>
              </div>
            )}
          </div>
        ) : (
          <>
            {nextStep && <FulfillmentNextStepCard nextStep={nextStep} />}

            {health && <FulfillmentHealthStrip campaignId={campaign.id} health={health} filters={effectiveFilters} />}

            <section
              aria-labelledby="fulfillment-survey-bar-heading"
              data-fulfillment-survey-bar=""
              className="flex min-w-0 flex-wrap items-center justify-between gap-4 card p-4 sm:p-6"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h2 id="fulfillment-survey-bar-heading" className="text-h3 text-fg">
                    Khảo sát người ủng hộ &amp; xuất dữ liệu
                  </h2>
                  {currentSurveyState === "draft" && (
                    <Badge tone="warning" wrap>
                      Bản nháp
                    </Badge>
                  )}
                  {currentSurveyState === "open" && (
                    <Badge tone="brand" wrap>
                      Đang mở khảo sát
                    </Badge>
                  )}
                  {currentSurveyState === "closed" && (
                    <Badge tone="neutral" wrap>
                      Đã đóng khảo sát
                    </Badge>
                  )}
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
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <ButtonLink href={`/quan-ly/chien-dich/${campaign.id}/giao-qua/khao-sat`} variant="secondary">
                  {currentSurveyState === "none"
                    ? "Tạo khảo sát người ủng hộ"
                    : currentSurveyState === "draft"
                      ? "Tiếp tục soạn khảo sát"
                      : "Quản lý khảo sát"}
                </ButtonLink>
                <ButtonLink href={slipsLinkHref} variant="secondary">
                  <PrinterIcon aria-hidden />
                  <span>In phiếu đóng gói (A4)</span>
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

            <CarrierExportPanel
              key={`${formKey}\0${effectiveFilters.page}`}
              campaignSlug={campaign.slug}
              rows={carrierExportRows}
              totalInQuery={total}
              scanTruncated={scanTruncated}
            />

            <details
              key={filtered ? `fulfillment-filters-open-${formKey}` : "fulfillment-filters-closed"}
              open={filtered}
              data-fulfillment-filters-disclosure="true"
              className="group/fulfillment-filters min-w-0 card p-4 sm:p-6 print:hidden"
            >
              <summary className="flex min-h-11 min-w-0 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span>Tìm kiếm &amp; lọc chi tiết</span>
                  {activeFilterCount > 0 ? (
                    <Badge tone="brand" wrap>
                      Đang lọc ({COUNT.format(activeFilterCount)})
                    </Badge>
                  ) : (
                    <span className="hidden font-normal text-muted sm:inline">
                      Mã cam kết, tên, phần thưởng, tình trạng giao quà{surveyPublished ? ", khảo sát" : ""}
                    </span>
                  )}
                </span>
                <span className="inline-flex shrink-0 items-center gap-2 text-sm font-normal text-muted tabular-nums">
                  <span>
                    {COUNT.format(total)}
                    {scanTruncated ? "+" : ""} lượt
                  </span>
                  <ChevronDownIcon
                    width={16}
                    height={16}
                    aria-hidden
                    className="shrink-0 text-muted transition-transform duration-150 group-open/fulfillment-filters:rotate-180 motion-reduce:transition-none"
                  />
                </span>
              </summary>

              <form
                key={formKey}
                method="get"
                aria-label="Lọc người ủng hộ"
                className="mt-4 space-y-4 border-t border-border pt-4"
              >
                <div
                  className={clsx(
                    "grid gap-4 [&>*]:min-w-0",
                    surveyPublished ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3"
                  )}
                >
                  <div>
                    <label htmlFor="filter_q" className="label">
                      Tìm mã cam kết hoặc tên
                    </label>
                    <input
                      id="filter_q"
                      name="q"
                      type="search"
                      className="field"
                      maxLength={FULFILLMENT_QUERY_MAX}
                      defaultValue={effectiveFilters.q ?? ""}
                      placeholder="Ví dụ: GVBK1001 hoặc Nguyễn Minh"
                    />
                  </div>
                  <div>
                    <label htmlFor="filter_tier" className="label">
                      Phần thưởng
                    </label>
                    <select id="filter_tier" name="tier" className="field" defaultValue={effectiveFilters.tier ?? ""}>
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
                    <select
                      id="filter_status"
                      name="status"
                      className="field"
                      defaultValue={effectiveFilters.status ?? ""}
                    >
                      <option value="">Tất cả</option>
                      <option value="none">Chưa cập nhật</option>
                      {FULFILLMENT_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {FULFILLMENT_LABELS[status]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {surveyPublished && (
                    <div>
                      <label htmlFor="filter_survey" className="label">
                        Trạng thái khảo sát
                      </label>
                      <select
                        id="filter_survey"
                        name="survey"
                        className="field"
                        defaultValue={effectiveFilters.survey ?? ""}
                      >
                        <option value="">Tất cả</option>
                        {SURVEY_FILTER_VALUES.map((value) => (
                          <option key={value} value={value}>
                            {SURVEY_FILTER_LABELS[value]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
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
            </details>

            {activeFilterCount > 0 && (
              <div
                role="group"
                aria-label="Bộ lọc đang áp dụng"
                className="flex flex-wrap items-center gap-x-2 gap-y-4 text-sm print:hidden"
              >
                <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
                {effectiveFilters.q && (
                  <TagLink
                    href={fulfillmentWorkbenchHref(campaign.id, { ...effectiveFilters, q: null, page: 1 })}
                    aria-label={maskedQuery ? `Bỏ tìm kiếm ${maskedQuery}` : "Bỏ tìm kiếm"}
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">{maskedQuery ? `Tìm: “${maskedQuery}”` : "Tìm kiếm"}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                {effectiveFilters.tier && (
                  <TagLink
                    href={fulfillmentWorkbenchHref(campaign.id, { ...effectiveFilters, tier: null, page: 1 })}
                    aria-label="Bỏ lọc phần thưởng"
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">
                      Phần thưởng:{" "}
                      {effectiveFilters.tier === "none"
                        ? "Không nhận quà"
                        : (tierTitle.get(effectiveFilters.tier) ?? "Phần thưởng đã chọn")}
                    </span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                {effectiveFilters.status && (
                  <TagLink
                    href={fulfillmentWorkbenchHref(campaign.id, { ...effectiveFilters, status: null, page: 1 })}
                    aria-label="Bỏ lọc tình trạng giao quà"
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">
                      Tình trạng:{" "}
                      {effectiveFilters.status === "none"
                        ? "Chưa cập nhật"
                        : FULFILLMENT_LABELS[effectiveFilters.status]}
                    </span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
                {effectiveFilters.survey && (
                  <TagLink
                    href={fulfillmentWorkbenchHref(campaign.id, { ...effectiveFilters, survey: null, page: 1 })}
                    aria-label={`Bỏ lọc ${SURVEY_FILTER_LABELS[effectiveFilters.survey]}`}
                    className="max-w-full"
                  >
                    <span className="min-w-0 truncate">{SURVEY_FILTER_LABELS[effectiveFilters.survey]}</span>
                    <CloseIcon width={16} height={16} className="shrink-0" />
                  </TagLink>
                )}
              </div>
            )}

            {scanTruncated && (
              <Callout
                tone="warning"
                title={`Kết quả tìm kiếm / khảo sát giới hạn trong ${COUNT.format(WORKBENCH_SCAN_MAX_ROWS)} lượt đầu`}
              >
                <p className="tabular-nums">
                  Dự án có nhiều hơn {COUNT.format(WORKBENCH_SCAN_MAX_ROWS)} lượt ủng hộ đã thanh toán khớp phần thưởng
                  &amp; trạng thái hiện tại. Hãy thu hẹp thêm theo phần thưởng hoặc tình trạng giao quà để tìm chính xác
                  hơn.
                </p>
              </Callout>
            )}

            {printFilterLabels.length > 0 && (
              <p
                data-print-active-filters=""
                className="hidden text-sm break-words text-muted tabular-nums print:block"
              >
                Đang lọc ({COUNT.format(printFilterLabels.length)}): {printFilterLabels.join(" · ")}
              </p>
            )}

            <div id="fulfillment-list" className="scroll-mt-24 space-y-6">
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
                  filters={effectiveFilters}
                  filtered={filtered}
                  scanTruncated={scanTruncated}
                  survey={surveyPublished ? survey : null}
                  surveyResponses={surveyResponses}
                  rowReadinessById={rowReadinessById}
                />
              )}

              {(hasPrev || hasNext) && (
                <nav
                  aria-label="Phân trang người ủng hộ"
                  className="flex flex-wrap items-center justify-between gap-4 print:hidden"
                >
                  <p className="text-sm text-muted tabular-nums">
                    Trang {effectiveFilters.page} / {Math.max(effectiveFilters.page, totalPages)}
                    {scanTruncated ? "+" : ""} ({total}
                    {scanTruncated ? "+" : ""} lượt ủng hộ)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {hasPrev && (
                      <ButtonLink
                        href={fulfillmentWorkbenchHref(campaign.id, {
                          ...effectiveFilters,
                          page: Math.min(effectiveFilters.page - 1, totalPages),
                        })}
                        variant="secondary"
                      >
                        Trang trước
                      </ButtonLink>
                    )}
                    {hasNext && (
                      <ButtonLink
                        href={fulfillmentWorkbenchHref(campaign.id, {
                          ...effectiveFilters,
                          page: effectiveFilters.page + 1,
                        })}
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
      </div>
    </MeDetail>
  )
}

interface FulfillmentNextStep {
  kind: "empty" | "issue" | "survey_missing" | "unupdated" | "ready_to_ship" | "shipped" | "all_clear"
  tone: BadgeTone
  badgeLabel: string
  title: string
  detail: string
  primary: { href: string; label: string; variant: "primary" | "secondary"; download?: string }
  secondary?: { href: string; label: string }
}

function computeFulfillmentNextStep({
  campaignId,
  health,
  filters,
  exportHref,
  safeSlug,
}: {
  campaignId: string
  health: FulfillmentHealthSummary
  filters: FulfillmentWorkbenchFilters
  exportHref: string
  safeSlug: string
}): FulfillmentNextStep {
  if (health.totalPaid === 0) {
    return {
      kind: "empty",
      tone: "neutral",
      badgeLabel: "Chưa có đơn quà",
      title: "Chưa có người ủng hộ nào thanh toán đủ",
      detail: "Khi có người hoàn tất thanh toán cam kết, danh sách giao quà sẽ tự động hiển thị tại đây.",
      primary: {
        href: `/quan-ly/chien-dich/${campaignId}/nguoi-ung-ho`,
        label: "Xem danh sách người ủng hộ",
        variant: "secondary",
      },
    }
  }

  const hasNarrowingTextOrTier = Boolean(filters.tier || filters.q)

  if (health.counts.issue > 0) {
    const alreadyFiltered = filters.status === "issue" && !filters.survey && !hasNarrowingTextOrTier
    return {
      kind: "issue",
      tone: "danger",
      badgeLabel: "Cần xử lý ngay",
      title: `Có ${COUNT.format(health.counts.issue)} lượt giao quà gặp vấn đề`,
      detail: "Kiểm tra địa chỉ, liên hệ lại người ủng hộ hoặc cập nhật ghi chú xử lý cho các lượt đang có sự cố.",
      primary: alreadyFiltered
        ? {
            href: "#fulfillment-list",
            label: "Xem lượt có vấn đề bên dưới",
            variant: "primary",
          }
        : {
            href: fulfillmentWorkbenchHref(campaignId, { status: "issue" }),
            label: `Lọc lượt có vấn đề (${COUNT.format(health.counts.issue)})`,
            variant: "primary",
          },
    }
  }

  if (health.surveyPublished && health.surveyMissingCount > 0) {
    const alreadyFiltered = filters.survey === "missing" && !filters.status && !hasNarrowingTextOrTier
    return {
      kind: "survey_missing",
      tone: "warning",
      badgeLabel: "Thiếu khảo sát",
      title: `Còn ${COUNT.format(health.surveyMissingCount)} người chưa trả lời khảo sát`,
      detail: "Lọc danh sách chưa điền khảo sát để nhắc bổ sung thông tin nhận quà trước khi đóng gói.",
      primary: alreadyFiltered
        ? {
            href: "#fulfillment-list",
            label: "Xem danh sách chưa trả lời bên dưới",
            variant: "primary",
          }
        : {
            href: fulfillmentWorkbenchHref(campaignId, { survey: "missing" }),
            label: `Lọc người chưa trả lời (${COUNT.format(health.surveyMissingCount)})`,
            variant: "primary",
          },
      secondary: {
        href: `/quan-ly/chien-dich/${campaignId}/giao-qua/khao-sat`,
        label: "Quản lý khảo sát",
      },
    }
  }

  if (health.counts.none > 0) {
    const alreadyFiltered = filters.status === "none" && !filters.survey && !hasNarrowingTextOrTier
    return {
      kind: "unupdated",
      tone: "warning",
      badgeLabel: "Chưa cập nhật",
      title: `Còn ${COUNT.format(health.counts.none)} lượt chưa cập nhật tình trạng giao quà`,
      detail: "Cập nhật trạng thái chuẩn bị hoặc mã vận đơn để người ủng hộ theo dõi tiến độ giao quà.",
      primary: alreadyFiltered
        ? {
            href: "#fulfillment-list",
            label: "Xem lượt chưa cập nhật bên dưới",
            variant: "primary",
          }
        : {
            href: fulfillmentWorkbenchHref(campaignId, { status: "none" }),
            label: `Lọc lượt chưa cập nhật (${COUNT.format(health.counts.none)})`,
            variant: "primary",
          },
    }
  }

  if (health.counts.pending > 0 || health.counts.in_progress > 0) {
    const targetStatus = health.counts.pending > 0 ? "pending" : "in_progress"
    const count = targetStatus === "pending" ? health.counts.pending : health.counts.in_progress
    const alreadyFiltered = filters.status === targetStatus && !filters.survey && !hasNarrowingTextOrTier
    return {
      kind: "ready_to_ship",
      tone: "brand",
      badgeLabel: "Sẵn sàng gửi quà",
      title:
        targetStatus === "pending"
          ? `Có ${COUNT.format(count)} lượt đang chờ chuẩn bị quà`
          : `Có ${COUNT.format(count)} lượt đang chuẩn bị — sẵn sàng gửi đi`,
      detail: "Mở danh sách cần đóng gói, in phiếu A4 và cập nhật mã vận đơn sau khi bàn giao đơn vị vận chuyển.",
      primary: alreadyFiltered
        ? {
            href: "#fulfillment-list",
            label: targetStatus === "pending" ? "Xem lượt chờ chuẩn bị bên dưới" : "Xem lượt đang chuẩn bị bên dưới",
            variant: "primary",
          }
        : {
            href: fulfillmentWorkbenchHref(campaignId, { status: targetStatus }),
            label:
              targetStatus === "pending"
                ? `Lọc lượt chờ chuẩn bị (${COUNT.format(count)})`
                : `Lọc lượt đang chuẩn bị (${COUNT.format(count)})`,
            variant: "primary",
          },
      secondary: {
        href: packingSlipsHref(campaignId, { status: targetStatus }),
        label: "In phiếu đóng gói (A4)",
      },
    }
  }

  if (health.counts.shipped > 0) {
    const alreadyFiltered = filters.status === "shipped" && !filters.survey && !hasNarrowingTextOrTier
    return {
      kind: "shipped",
      tone: "brand",
      badgeLabel: "Đang vận chuyển",
      title: `Có ${COUNT.format(health.counts.shipped)} lượt đã gửi đi — chờ xác nhận đã giao`,
      detail: "Khi đơn hàng đã tới tay người ủng hộ, hãy chuyển sang trạng thái Đã giao để hoàn tất tiến độ.",
      primary: alreadyFiltered
        ? {
            href: "#fulfillment-list",
            label: "Xem lượt đã gửi đi bên dưới",
            variant: "primary",
          }
        : {
            href: fulfillmentWorkbenchHref(campaignId, { status: "shipped" }),
            label: `Lọc lượt đã gửi đi (${COUNT.format(health.counts.shipped)})`,
            variant: "primary",
          },
    }
  }

  return {
    kind: "all_clear",
    tone: "brand",
    badgeLabel: "Hoàn tất 100%",
    title: "Đã giao quà xong cho toàn bộ người ủng hộ",
    detail: `Tất cả ${COUNT.format(health.totalPaid)} lượt đã thanh toán đủ đều hoàn tất giao quà. Bạn có thể tải file CSV lưu trữ bất cứ lúc nào.`,
    primary: {
      href: exportHref,
      label: "Tải danh sách giao quà (CSV)",
      variant: "secondary",
      download: `giao-qua-${safeSlug}.csv`,
    },
  }
}

function FulfillmentNextStepCard({ nextStep }: { nextStep: FulfillmentNextStep }) {
  const iconToneClass =
    nextStep.tone === "danger"
      ? "bg-danger-soft text-danger"
      : nextStep.tone === "warning"
        ? "bg-warning-soft text-warning"
        : nextStep.tone === "brand"
          ? "bg-primary-soft text-primary"
          : "bg-surface text-muted"

  return (
    <section
      aria-labelledby="fulfillment-next-step-heading"
      data-fulfillment-next-step={nextStep.kind}
      className="min-w-0 space-y-4 card p-4 sm:p-6"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            aria-hidden
            className={clsx("hidden size-10 shrink-0 items-center justify-center rounded sm:flex", iconToneClass)}
          >
            {nextStep.tone === "brand" ? (
              <ShieldIcon width={20} height={20} />
            ) : (
              <AlertCircleIcon width={20} height={20} />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium text-muted">Việc cần làm tiếp</p>
            <h2 id="fulfillment-next-step-heading" className="text-h3 text-balance text-fg tabular-nums">
              {nextStep.title}
            </h2>
            <p className="max-w-[68ch] text-sm text-fg tabular-nums">{nextStep.detail}</p>
          </div>
        </div>
        <Badge
          tone={nextStep.tone}
          wrap
          icon={
            nextStep.tone === "brand" ? (
              <CheckIcon width={14} height={14} />
            ) : (
              <AlertCircleIcon width={14} height={14} />
            )
          }
        >
          {nextStep.badgeLabel}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-3 print:hidden">
        {nextStep.primary.download || nextStep.primary.href.startsWith("#") ? (
          <a
            href={nextStep.primary.href}
            download={nextStep.primary.download}
            className={buttonClass({ variant: nextStep.primary.variant })}
          >
            {nextStep.primary.label}
          </a>
        ) : (
          <ButtonLink href={nextStep.primary.href} variant={nextStep.primary.variant}>
            {nextStep.primary.label}
          </ButtonLink>
        )}
        {nextStep.secondary && (
          <ButtonLink href={nextStep.secondary.href} variant="secondary">
            {nextStep.secondary.label}
          </ButtonLink>
        )}
      </div>
    </section>
  )
}

function FulfillmentHealthStrip({
  campaignId,
  health,
  filters,
}: {
  campaignId: string
  health: FulfillmentHealthSummary
  filters: FulfillmentWorkbenchFilters
}) {
  const statusPillHref = (target: FulfillmentWorkbenchFilters["status"]) =>
    fulfillmentWorkbenchHref(campaignId, {
      ...filters,
      status: filters.status === target ? null : target,
      page: 1,
    })

  const surveyPillHref = (target: FulfillmentWorkbenchFilters["survey"]) =>
    fulfillmentWorkbenchHref(campaignId, {
      ...filters,
      survey: filters.survey === target ? null : target,
      page: 1,
    })

  return (
    <section
      aria-labelledby="fulfillment-health-heading"
      data-fulfillment-health=""
      className="min-w-0 space-y-4 card p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="fulfillment-health-heading" className="text-h3 text-fg">
          Tiến độ giao quà toàn dự án
        </h2>
        <p className="text-sm text-muted tabular-nums">Tổng {COUNT.format(health.totalPaid)} lượt đã thanh toán đủ</p>
      </div>

      <Progress
        value={health.deliveredPct}
        max={100}
        size="md"
        track="surface"
        tone="primary"
        aria-label="Tỷ lệ giao quà hoàn tất"
      />

      <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        <div data-kpi="delivered">
          <dt className="text-sm text-muted">Đã giao hoàn tất</dt>
          <dd className="mt-1 text-h3 font-bold text-primary tabular-nums sm:text-h2">{health.deliveredPct}%</dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {COUNT.format(health.counts.delivered)} / {COUNT.format(health.totalPaid)} lượt đã giao
          </dd>
        </div>

        <div data-kpi="shipped">
          <dt className="text-sm text-muted">Đã gửi đi</dt>
          <dd className="mt-1 text-h3 font-bold text-fg tabular-nums sm:text-h2">
            {COUNT.format(health.counts.shipped)}
          </dd>
          <dd className="mt-1 text-sm text-muted">Đang vận chuyển tới người ủng hộ</dd>
        </div>

        <div data-kpi="in-progress">
          <dt className="text-sm text-muted">Đang chuẩn bị</dt>
          <dd className="mt-1 text-h3 font-bold text-fg tabular-nums sm:text-h2">
            {COUNT.format(health.counts.in_progress)}
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            Chờ chuẩn bị: {COUNT.format(health.counts.pending)} lượt
          </dd>
        </div>

        <div data-kpi="unupdated">
          <dt className="text-sm text-muted">Chưa cập nhật</dt>
          <dd
            className={clsx(
              "mt-1 text-h3 font-bold tabular-nums sm:text-h2",
              health.counts.none > 0 ? "text-warning" : "text-fg"
            )}
          >
            {COUNT.format(health.counts.none)}
          </dd>
          <dd className="mt-1 text-sm text-muted">Chưa ghi nhận tình trạng giao quà</dd>
        </div>

        <div data-kpi="issue">
          <dt className="text-sm text-muted">Có vấn đề</dt>
          <dd
            className={clsx(
              "mt-1 text-h3 font-bold tabular-nums sm:text-h2",
              health.counts.issue > 0 ? "text-danger" : "text-fg"
            )}
          >
            {COUNT.format(health.counts.issue)}
          </dd>
          <dd className="mt-1 text-sm text-muted">Cần rà soát hoặc liên hệ người ủng hộ</dd>
        </div>

        {health.surveyPublished && health.surveyResponseRatePct !== null && (
          <div data-kpi="survey-rate">
            <dt className="text-sm text-muted">Phản hồi khảo sát</dt>
            <dd className="mt-1 text-h3 font-bold text-fg tabular-nums sm:text-h2">{health.surveyResponseRatePct}%</dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {COUNT.format(health.surveyRespondedCount)} đã trả lời · {COUNT.format(health.surveyMissingCount)} chưa
              trả lời
            </dd>
          </div>
        )}
      </dl>

      <div
        role="group"
        aria-label="Lọc nhanh theo tình trạng giao quà"
        className="flex flex-wrap items-center gap-x-2 gap-y-4 border-t border-border pt-4 print:hidden"
      >
        <TagLink
          href={fulfillmentWorkbenchHref(campaignId, { ...filters, status: null, survey: null, page: 1 })}
          current={filters.status === null && filters.survey === null}
        >
          Tất cả ({COUNT.format(health.totalPaid)})
        </TagLink>
        <TagLink href={statusPillHref("none")} current={filters.status === "none"}>
          Chưa cập nhật ({COUNT.format(health.counts.none)})
        </TagLink>
        <TagLink href={statusPillHref("pending")} current={filters.status === "pending"}>
          {FULFILLMENT_LABELS.pending} ({COUNT.format(health.counts.pending)})
        </TagLink>
        <TagLink href={statusPillHref("in_progress")} current={filters.status === "in_progress"}>
          {FULFILLMENT_LABELS.in_progress} ({COUNT.format(health.counts.in_progress)})
        </TagLink>
        <TagLink href={statusPillHref("shipped")} current={filters.status === "shipped"}>
          {FULFILLMENT_LABELS.shipped} ({COUNT.format(health.counts.shipped)})
        </TagLink>
        <TagLink href={statusPillHref("delivered")} current={filters.status === "delivered"}>
          {FULFILLMENT_LABELS.delivered} ({COUNT.format(health.counts.delivered)})
        </TagLink>
        <TagLink href={statusPillHref("issue")} current={filters.status === "issue"}>
          {FULFILLMENT_LABELS.issue} ({COUNT.format(health.counts.issue)})
        </TagLink>
        {health.surveyPublished && (
          <>
            <TagLink href={surveyPillHref("missing")} current={filters.survey === "missing"}>
              Chưa trả lời khảo sát ({COUNT.format(health.surveyMissingCount)})
            </TagLink>
            <TagLink href={surveyPillHref("answered")} current={filters.survey === "answered"}>
              Đã trả lời khảo sát ({COUNT.format(health.surveyRespondedCount)})
            </TagLink>
          </>
        )}
      </div>
    </section>
  )
}

function FulfillmentForm({
  campaignId,
  pledges,
  total,
  tierTitle,
  counts,
  filters,
  filtered,
  scanTruncated,
  survey,
  surveyResponses,
  rowReadinessById,
}: {
  campaignId: string
  pledges: FulfillmentPledge[]
  total: number
  tierTitle: Map<string, string>
  counts: ReturnType<typeof countByStatus>
  filters: FulfillmentWorkbenchFilters
  filtered: boolean
  scanTruncated: boolean
  survey: CampaignSurvey | null
  surveyResponses: Map<string, PledgeSurveyResponse>
  rowReadinessById: ReadonlyMap<string, EvaluatedCarrierRow>
}) {
  const rangeStart = (filters.page - 1) * FULFILLMENT_BATCH_MAX + 1
  const rangeEnd = rangeStart + pledges.length - 1
  const multiPage = total > pledges.length || filters.page > 1
  const totalLabel = `${total}${scanTruncated ? "+" : ""}`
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
          ? `Hiện ${rangeStart}–${rangeEnd} trong ${totalLabel} lượt ủng hộ${filtered ? " khớp bộ lọc" : ""} (tối đa ${FULFILLMENT_BATCH_MAX} mỗi trang).`
          : `${pledges.length}${scanTruncated ? "+" : ""} lượt ủng hộ${filtered ? " khớp bộ lọc" : ""}.`}{" "}
        {counts.none > 0 && `${counts.none} chưa cập nhật. `}
        {FULFILLMENT_STATUSES.filter((s) => counts[s] > 0)
          .map((s) => `${counts[s]} ${FULFILLMENT_LABELS[s].toLowerCase()}`)
          .join(", ")}
      </p>

      <fieldset className="min-w-0 rounded-md bg-surface p-4 sm:p-6 print:hidden">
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
          const referenceCode = pledge.reference_code
          const rowReadiness = rowReadinessById.get(pledge.id)
          return (
            <li
              key={pledge.id}
              id={`pledge-row-${pledge.id}`}
              data-fulfillment-row=""
              data-shipping-readiness={rowReadiness?.readiness}
              className="grid scroll-mt-24 gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_24rem] print:block"
            >
              <div className="flex min-w-0 gap-1">
                {/* The box sits in a 44px hit area; its name stays the aria-label. */}
                <label className="-mt-3 -ml-3 flex size-11 shrink-0 cursor-pointer items-center justify-center print:hidden">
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
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="min-w-0 font-semibold break-words text-fg">
                      {pledge.public_name ?? "Người ủng hộ"}
                    </span>
                    {pledge.is_anonymous && <span className="text-sm text-muted">(ẩn danh trên trang công khai)</span>}
                    <Badge tone={status ? FULFILLMENT_TONES[status] : "warning"} wrap>
                      {fulfillmentLabel(status)}
                    </Badge>
                    {rowReadiness?.readiness === "missing_address" && (
                      <Badge tone="warning" wrap>
                        {rowReadiness.missingFields.map((field) => MISSING_FIELD_LABELS[field]).join(", ")}
                      </Badge>
                    )}
                    {survey && (
                      <Badge tone={surveyResponse ? "info" : "neutral"} wrap>
                        {surveyResponse ? "Đã trả lời khảo sát" : "Chưa trả lời khảo sát"}
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 break-words text-fg">
                    <span>
                      {pledge.reward_tier_id
                        ? (tierTitle.get(pledge.reward_tier_id) ?? "Phần thưởng")
                        : "Không nhận quà"}{" "}
                      · <span className="tabular-nums">{formatVnd(pledge.intended_amount)}</span> · Mã
                    </span>
                    <RefCode>{referenceCode}</RefCode>
                    {referenceCode.length > 0 && (
                      <CopyButton
                        value={referenceCode}
                        label="Sao chép mã"
                        name={`mã cam kết ${referenceCode}`}
                        className="min-h-11 px-3 text-sm print:hidden"
                      />
                    )}
                  </div>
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
                        <dl className="mt-2 space-y-1">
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
                data-fulfillment-row-controls=""
                className="grid min-w-0 content-start items-start gap-2 self-start sm:grid-cols-[10rem_1fr] print:hidden [&>*]:min-w-0"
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
