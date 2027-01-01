import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { StatusBadge } from "@/components/badges"
import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { AlertCircleIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { RefCode } from "@/components/ui/RefCode"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { requireSession } from "@/lib/auth/session"
import { getCampaignById } from "@/lib/campaigns"
import { formatDateTime, formatVnd } from "@/lib/format"
import { canUpdateFulfillment, FULFILLMENT_LABELS } from "@/lib/fulfillment"
import {
  buildPackingSlipsBatch,
  fulfillmentWorkbenchHref,
  hasActiveWorkbenchFilters,
  listFulfillmentWorkbenchPledges,
  PACKING_SLIPS_BATCH_MAX,
  packingSlipsHref,
  parseFulfillmentWorkbenchFilters,
  SURVEY_FILTER_LABELS,
  WORKBENCH_SCAN_MAX_ROWS,
  type FulfillmentWorkbenchFilters,
} from "@/lib/fulfillment-workbench"
import { isUuid } from "@/lib/ids"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
import { listCampaignTiers } from "@/lib/reward-tiers"
import { dbAs } from "@/lib/supabase"
import { getCampaignSurvey, type CampaignSurvey } from "@/lib/surveys"
import { isSessionRejected } from "@/server/contributions"

import { MeDetail } from "../../../../_components/MePage"
import { FULFILLMENT_TONES } from "../../../../_components/tones"

import { PrintPackingSlipsButton } from "./PrintPackingSlipsButton"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Phiếu đóng gói & danh sách gửi quà",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/chien-dich/[id]/giao-qua/phieu-dong-goi`
 * (DOS/Give#1272). Kept static and local inside `[data-packing-slips-root]` so `globals.css`
 * stays untouched, unmounts cleanly on navigation, enforces A4 margins and dark-on-white ink,
 * allows tall multi-tier shipping manifests to paginate across pages with repeating `<thead>`,
 * and protects individual table rows and packing slip cards from mid-page splits.
 */
const PACKING_SLIPS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-packing-slips-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-packing-slips-root]) {",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  [data-packing-slips-root] [data-shipping-manifest] {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "    overflow: visible !important;",
  "  }",
  "  [data-packing-slips-root] .overflow-x-auto,",
  '  [data-packing-slips-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "  }",
  "  [data-packing-slips-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-packing-slips-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-packing-slips-root] tr,",
  "  [data-packing-slips-root] [data-packing-slip] {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "  [data-packing-slips-root] h2,",
  "  [data-packing-slips-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Private, owner-only Printable A4 Packing Slips & Shipping Manifest view
 * (`/quan-ly/chien-dich/[id]/giao-qua/phieu-dong-goi`, DOS/Give#420).
 *
 * Security & privacy invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (zero `dbService()`).
 * - Enforces DOS/Give#264 owner-only boundary (`campaign.organizer_id === session.user.id
 *   && campaign.type === "back"`, `404` otherwise), unlocked only when `canUpdateFulfillment`.
 * - Dynamic uncached SSR (`force-dynamic`) with `robots: { index: false, follow: false }`.
 * - Includes ONLY `status === "paid"` pledges (`kind === "pledge"`).
 * - Caps printable slips per batch at `PACKING_SLIPS_BATCH_MAX` (100) with explicit
 *   batch pagination/truncation banner and prominent privacy warning.
 */
export default async function PackingSlipsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const returnPath = isUuid(id) ? `/quan-ly/chien-dich/${id}/giao-qua/phieu-dong-goi` : "/quan-ly/chien-dich"
  const session = await requireSession(returnPath)
  if (!isUuid(id)) notFound()

  const db = dbAs(session.accessToken)
  let campaign: Awaited<ReturnType<typeof getCampaignById>>
  try {
    campaign = await getCampaignById(db, id)
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }
  if (!campaign || campaign.organizer_id !== session.user.id || campaign.type !== "back") notFound()

  const open = canUpdateFulfillment(campaign)
  const filters = parseFulfillmentWorkbenchFilters(searchParams ? await searchParams : {})

  if (!open) {
    return (
      <MeDetail>
        <PageHeader
          back={{ href: `/quan-ly/chien-dich/${campaign.id}/giao-qua`, label: "Giao quà cho người ủng hộ" }}
          title="Phiếu đóng gói & danh sách gửi quà"
        >
          Trang in phiếu đóng gói A4 chỉ dành riêng cho người tạo dự án sau khi dự án gây quỹ thành công.
        </PageHeader>
        <Callout>
          Chỉ in phiếu đóng gói được khi dự án đã gây quỹ thành công. Trạng thái hiện tại:{" "}
          <StatusBadge status={campaign.status} />
        </Callout>
      </MeDetail>
    )
  }

  let tiers: Awaited<ReturnType<typeof listCampaignTiers>>
  let survey: CampaignSurvey | null
  let surveyPublished = false
  let effectiveFilters: FulfillmentWorkbenchFilters
  let workbench: Awaited<ReturnType<typeof listFulfillmentWorkbenchPledges>>
  try {
    ;[tiers, survey] = await Promise.all([listCampaignTiers(db, campaign.id), getCampaignSurvey(db, campaign.id)])
    surveyPublished = Boolean(survey?.published_at)
    effectiveFilters = {
      ...filters,
      survey: surveyPublished ? filters.survey : null,
    }
    workbench = await listFulfillmentWorkbenchPledges(db, campaign.id, {
      filters: effectiveFilters,
      surveyPublished,
      pageSize: PACKING_SLIPS_BATCH_MAX,
    })
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const rangeStart = (workbench.page - 1) * PACKING_SLIPS_BATCH_MAX + 1
  const batch = buildPackingSlipsBatch({
    pledges: workbench.pledges,
    startIndex: rangeStart,
    tiers,
    survey: surveyPublished ? survey : null,
    responsesByContributionId: workbench.surveyResponses,
  })

  const rangeEnd = batch.slips.length > 0 ? rangeStart + batch.slips.length - 1 : 0
  const hasPrev = workbench.page > 1
  const hasNext = workbench.page < workbench.totalPages
  const displayTotalPages = Math.max(workbench.page, workbench.totalPages)
  const totalLabel = `${COUNT.format(workbench.total)}${workbench.scanTruncated ? "+" : ""}`
  const totalPagesLabel = `${displayTotalPages}${workbench.scanTruncated ? "+" : ""}`
  const filtered = hasActiveWorkbenchFilters(effectiveFilters, surveyPublished)
  const tierTitle = new Map(tiers.map((t) => [t.id, t.title]))

  const filterSummaryParts: string[] = []
  if (effectiveFilters.tier) {
    filterSummaryParts.push(
      `Phần thưởng: ${
        effectiveFilters.tier === "none"
          ? "Không nhận quà"
          : (tierTitle.get(effectiveFilters.tier) ?? "Phần thưởng đã chọn")
      }`
    )
  }
  if (effectiveFilters.status) {
    filterSummaryParts.push(
      `Tình trạng: ${
        effectiveFilters.status === "none" ? "Chưa cập nhật" : FULFILLMENT_LABELS[effectiveFilters.status]
      }`
    )
  }
  if (effectiveFilters.q) {
    const maskedQ = maskPrintableCampaignQuery(effectiveFilters.q).trim()
    if (maskedQ) filterSummaryParts.push(`Từ khóa: “${maskedQ}”`)
  }
  if (effectiveFilters.survey) {
    filterSummaryParts.push(`Khảo sát: ${SURVEY_FILTER_LABELS[effectiveFilters.survey]}`)
  }

  const backToFulfillmentHref = fulfillmentWorkbenchHref(campaign.id, {
    tier: effectiveFilters.tier,
    status: effectiveFilters.status,
    q: effectiveFilters.q,
    survey: effectiveFilters.survey,
    page: 1,
  })
  const missingSurveyHref = fulfillmentWorkbenchHref(campaign.id, {
    tier: effectiveFilters.tier,
    status: effectiveFilters.status,
    q: effectiveFilters.q,
    survey: "missing",
    page: 1,
  })
  const surveyOpenForReadiness = surveyPublished && survey?.closed_at == null
  const readyCount = batch.slips.filter(
    (slip) =>
      !(slip.requiresShipping && !slip.hasShippingAddress) &&
      !(surveyOpenForReadiness && slip.surveyPublished && !slip.surveyAnswered)
  ).length
  const allReady =
    batch.slips.length > 0 &&
    batch.missingAddressCount === 0 &&
    (!surveyOpenForReadiness || batch.missingSurveyCount === 0)

  const generatedAtText = formatDateTime(new Date().toISOString())

  return (
    <MeDetail>
      <div data-packing-slips-root="" className="space-y-12 print:space-y-6">
        <style data-packing-slips-print-css="">{PACKING_SLIPS_A4_PRINT_CSS}</style>
        <div className="space-y-4 print:hidden">
          <PageHeader
            back={{ href: backToFulfillmentHref, label: "Quay lại quản lý giao quà" }}
            title="Phiếu đóng gói & danh sách gửi quà"
            actions={<PrintPackingSlipsButton disabled={batch.slips.length === 0} />}
          >
            Bản in A4 dành cho khâu soạn hàng và đóng gói các lượt ủng hộ đã thanh toán đủ.
          </PageHeader>

          <div
            role="note"
            aria-label="Lưu ý bảo mật thông tin người ủng hộ"
            className="flex flex-wrap items-center gap-2 rounded-md bg-warning-soft px-4 py-3 text-sm text-fg"
          >
            <ShieldIcon width={16} height={16} className="shrink-0 text-warning" aria-hidden />
            <p data-privacy-notice="" className="min-w-0 flex-1">
              <span className="font-semibold">Thông tin giao quà nội bộ:</span> Không chụp màn hình, đăng công khai hoặc
              chia sẻ cho bên ngoài khâu đóng gói.
            </p>
            <InfoTip variant="info" label="Chi tiết quy định bảo mật thông tin giao quà">
              Trang này chỉ dành riêng cho người tạo dự án và chứa thông tin cá nhân của người ủng hộ (tên, số điện
              thoại, địa chỉ giao quà, câu trả lời khảo sát). Chỉ sử dụng cho việc đóng gói và vận chuyển.
            </InfoTip>
          </div>

          {(workbench.total > PACKING_SLIPS_BATCH_MAX || workbench.scanTruncated) && (
            <div className="space-y-2 rounded-md bg-surface px-4 py-3 text-sm text-fg">
              {workbench.total > PACKING_SLIPS_BATCH_MAX && (
                <div className="flex flex-wrap items-center gap-2">
                  <p data-batch-cap-notice="" className="min-w-0 flex-1 tabular-nums">
                    <span className="font-semibold">
                      Giới hạn {COUNT.format(PACKING_SLIPS_BATCH_MAX)} phiếu mỗi đợt in:
                    </span>{" "}
                    Đang hiển thị{" "}
                    {batch.slips.length > 0 ? `phiếu ${COUNT.format(rangeStart)}–${COUNT.format(rangeEnd)}` : "0 phiếu"}{" "}
                    trong tổng số {totalLabel} lượt ủng hộ (Đợt {workbench.page} / {totalPagesLabel}).
                  </p>
                  <InfoTip variant="info" label="Vì sao giới hạn số phiếu mỗi đợt in">
                    Để trình duyệt in A4 ổn định và không bị tràn bộ nhớ, mỗi đợt chỉ hiển thị tối đa{" "}
                    {COUNT.format(PACKING_SLIPS_BATCH_MAX)} phiếu đóng gói. Hãy in xong đợt này rồi chuyển sang đợt tiếp
                    theo.
                  </InfoTip>
                </div>
              )}

              {workbench.scanTruncated && (
                <div className="flex flex-wrap items-center gap-2">
                  <AlertCircleIcon width={16} height={16} className="shrink-0 text-warning" aria-hidden />
                  <p data-scan-truncated-notice="" className="min-w-0 flex-1 text-warning tabular-nums">
                    Bộ lọc tìm kiếm / khảo sát giới hạn trong {COUNT.format(WORKBENCH_SCAN_MAX_ROWS)} lượt đầu — hãy thu
                    hẹp bộ lọc theo phần thưởng hoặc tình trạng giao quà trước khi in.
                  </p>
                  <InfoTip variant="info" label="Chi tiết giới hạn phạm vi quét bộ lọc">
                    Dự án có hơn {COUNT.format(WORKBENCH_SCAN_MAX_ROWS)} lượt đã thanh toán khớp phần thưởng &amp; trạng
                    thái hiện tại. Thu hẹp bộ lọc giúp đảm bảo không bỏ sót phiếu nào.
                  </InfoTip>
                </div>
              )}
            </div>
          )}

          {batch.slips.length > 0 && (
            <section
              aria-labelledby="preprint-readiness-heading"
              data-preprint-readiness=""
              className="min-w-0 space-y-3 card p-4 sm:p-6"
            >
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h2 id="preprint-readiness-heading" className="text-sm font-semibold text-fg">
                    Sẵn sàng trước khi in
                  </h2>
                  {allReady ? (
                    <Badge tone="brand" wrap>
                      Sẵn sàng in
                    </Badge>
                  ) : (
                    <Badge tone="warning" wrap>
                      Cần bổ sung thông tin
                    </Badge>
                  )}
                  <InfoTip variant="help" label="Cách tính số phiếu sẵn sàng in">
                    Một phiếu được tính là sẵn sàng khi đã có địa chỉ giao hàng (với phần thưởng cần vận chuyển) và đã
                    phản hồi khảo sát (nếu dự án đang mở khảo sát).
                  </InfoTip>
                </div>
                <p className="text-sm text-muted tabular-nums">
                  Đợt {workbench.page} / {totalPagesLabel} · Phiếu {COUNT.format(rangeStart)}–{COUNT.format(rangeEnd)}
                </p>
              </div>

              <dl
                className={`grid grid-cols-2 gap-4 ${surveyPublished ? "sm:grid-cols-4" : "sm:grid-cols-3"} [&>*]:min-w-0`}
              >
                <div data-readiness-metric="batch">
                  <dt className="text-sm text-muted">Phiếu trong đợt</dt>
                  <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">{COUNT.format(batch.slips.length)}</dd>
                </div>

                <div data-readiness-metric="ready">
                  <dt className="text-sm text-muted">Sẵn sàng đóng gói</dt>
                  <dd className={`mt-1 text-h3 font-bold tabular-nums ${allReady ? "text-primary" : "text-fg"}`}>
                    {COUNT.format(readyCount)} / {COUNT.format(batch.slips.length)}
                  </dd>
                </div>

                <div data-readiness-metric="missing-address">
                  <dt className="text-sm text-muted">Thiếu địa chỉ</dt>
                  <dd
                    className={`mt-1 text-h3 font-bold tabular-nums ${batch.missingAddressCount > 0 ? "text-warning" : "text-fg"}`}
                  >
                    {COUNT.format(batch.missingAddressCount)}
                  </dd>
                  {batch.missingAddressCount > 0 && (
                    <dd className="mt-1 text-sm">
                      <Link
                        href={backToFulfillmentHref}
                        data-readiness-fix="address"
                        className="font-medium text-primary underline hover:text-primary-hover"
                      >
                        Xem &amp; liên hệ trên Giao quà
                      </Link>
                    </dd>
                  )}
                </div>

                {surveyPublished && (
                  <div data-readiness-metric="missing-survey">
                    <dt className="text-sm text-muted">Chưa trả lời khảo sát</dt>
                    <dd
                      className={`mt-1 text-h3 font-bold tabular-nums ${surveyOpenForReadiness && batch.missingSurveyCount > 0 ? "text-warning" : "text-fg"}`}
                    >
                      {COUNT.format(batch.missingSurveyCount)}
                    </dd>
                    {batch.missingSurveyCount > 0 && (
                      <dd className="mt-1 text-sm">
                        <Link
                          href={missingSurveyHref}
                          data-readiness-fix="survey"
                          className="font-medium text-primary underline hover:text-primary-hover"
                        >
                          Lọc chưa khảo sát
                        </Link>
                      </dd>
                    )}
                  </div>
                )}
              </dl>
            </section>
          )}
        </div>

        {batch.slips.length === 0 ? (
          <div className="space-y-6">
            <EmptyState
              level={2}
              title={
                hasPrev && workbench.total > 0
                  ? "Đợt in này không còn phiếu đóng gói nào."
                  : filtered
                    ? "Không có lượt ủng hộ đã thanh toán nào khớp bộ lọc."
                    : "Chưa có người ủng hộ nào thanh toán đủ để in phiếu đóng gói."
              }
              action={
                <ButtonLink href={backToFulfillmentHref} variant="secondary">
                  Quay lại quản lý giao quà
                </ButtonLink>
              }
            />
            {hasPrev && (
              <nav
                aria-label="Phân trang đợt in phiếu đóng gói"
                className="flex flex-wrap items-center justify-between gap-4 print:hidden"
              >
                <p className="text-sm text-muted tabular-nums">
                  Đợt {workbench.page} / {totalPagesLabel} ({totalLabel} phiếu)
                </p>
                <ButtonLink
                  href={packingSlipsHref(campaign.id, {
                    ...effectiveFilters,
                    page: Math.min(workbench.page - 1, workbench.totalPages),
                  })}
                  variant="secondary"
                >
                  Đợt trước
                </ButtonLink>
              </nav>
            )}
          </div>
        ) : (
          <div className="space-y-8 print:space-y-6">
            <section
              aria-labelledby="packing-manifest-heading"
              data-shipping-manifest=""
              className="min-w-0 space-y-4 rounded-md border border-border bg-raised p-4 sm:p-6 print:break-inside-auto print:border print:border-border print:bg-bg print:p-4 print:shadow-none"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4 print:break-inside-avoid print:break-after-avoid">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-muted">Give · Bảng tổng hợp soạn hàng (A4)</p>
                  <h2 id="packing-manifest-heading" className="text-h2 break-words text-fg">
                    {campaign.title}
                  </h2>
                  {filterSummaryParts.length > 0 && (
                    <p className="text-sm break-words text-muted">Bộ lọc: {filterSummaryParts.join(" · ")}</p>
                  )}
                </div>
                <div className="text-sm text-muted tabular-nums sm:text-right print:text-right">
                  <p className="font-semibold text-fg">
                    Đợt {workbench.page} / {totalPagesLabel} · Phiếu {COUNT.format(rangeStart)}–{COUNT.format(rangeEnd)}{" "}
                    / {totalLabel}
                  </p>
                  <p>Xuất lúc {generatedAtText} (GMT+7)</p>
                </div>
              </div>

              <Table regionLabel="Bảng tổng hợp soạn hàng theo phần thưởng" scrollHint className="border-collapse">
                <TableHeader className="bg-raised print:bg-bg">
                  <TableRow className="hover:bg-raised">
                    <TableHead className="px-0 py-2 pr-4 font-semibold">Phần thưởng</TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Số phiếu
                    </TableHead>
                    <TableHead numeric className="px-0 py-2 pr-4 font-semibold">
                      Có địa chỉ
                    </TableHead>
                    {surveyPublished && (
                      <TableHead numeric className="px-0 py-2 font-semibold">
                        Đã trả lời khảo sát
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {batch.manifest.map((row) => (
                    <TableRow key={row.tierId ?? "none"} className="print:break-inside-avoid">
                      <TableCell className="px-0 py-2 pr-4 font-medium break-words">{row.tierTitle}</TableCell>
                      <TableCell numeric className="px-0 py-2 pr-4 font-semibold">
                        {COUNT.format(row.count)}
                      </TableCell>
                      <TableCell numeric className="px-0 py-2 pr-4">
                        {COUNT.format(row.withAddressCount)} / {COUNT.format(row.count)}
                      </TableCell>
                      {surveyPublished && (
                        <TableCell numeric className="px-0 py-2">
                          {COUNT.format(row.surveyAnsweredCount)} / {COUNT.format(row.count)}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {(batch.missingAddressCount > 0 || batch.missingSurveyCount > 0) && (
                <p className="border-t border-border pt-3 text-sm text-warning tabular-nums print:text-fg">
                  Lưu ý trước khi đóng gói:
                  {batch.missingAddressCount > 0
                    ? ` ${COUNT.format(batch.missingAddressCount)} phiếu cần vận chuyển nhưng chưa có địa chỉ.`
                    : ""}
                  {batch.missingSurveyCount > 0
                    ? ` ${COUNT.format(batch.missingSurveyCount)} phiếu chưa có phản hồi khảo sát.`
                    : ""}
                </p>
              )}

              {workbench.scanTruncated && (
                <p
                  data-manifest-truncated-caveat=""
                  className="border-t border-border pt-3 text-sm text-warning tabular-nums print:text-fg"
                >
                  Lưu ý phạm vi quét: Kết quả lọc chỉ quét {COUNT.format(WORKBENCH_SCAN_MAX_ROWS)} lượt đã thanh toán
                  đầu tiên nên tổng số phiếu có thể còn thêm — hãy thu hẹp bộ lọc theo phần thưởng hoặc tình trạng giao
                  quà trước khi đóng gói toàn bộ.
                </p>
              )}
            </section>

            <ol aria-label="Danh sách phiếu đóng gói" className="space-y-6 print:space-y-4">
              {batch.slips.map((slip) => {
                const trimmedReferenceCode = (slip.referenceCode ?? "").trim()
                return (
                  <li
                    key={slip.contributionId}
                    data-packing-slip={slip.referenceCode}
                    className="min-w-0 card p-4 sm:p-6 print:break-inside-avoid print:border print:border-border print:bg-bg print:p-4 print:shadow-none"
                  >
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-dashed border-border pb-3">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm text-muted tabular-nums">
                          Phiếu #{COUNT.format(slip.slipNumber)} · {campaign.title}
                        </p>
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <h3 className="text-h3 break-words text-fg">{slip.backerName}</h3>
                          {slip.isAnonymous && (
                            <span className="text-sm text-muted">(ẩn danh trên trang công khai)</span>
                          )}
                        </div>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
                        {trimmedReferenceCode.length > 0 && (
                          <>
                            <RefCode>{trimmedReferenceCode}</RefCode>
                            <CopyButton
                              value={trimmedReferenceCode}
                              name={`mã phiếu ${trimmedReferenceCode}`}
                              className="min-h-11 px-3 text-sm print:hidden"
                            />
                          </>
                        )}
                        <Badge
                          tone={slip.fulfillmentStatus ? FULFILLMENT_TONES[slip.fulfillmentStatus] : "warning"}
                          wrap
                          className="print:border print:border-border print:bg-bg print:text-fg"
                        >
                          {slip.fulfillmentStatusLabel}
                        </Badge>
                      </div>
                    </div>

                    <div className="grid gap-6 pt-4 sm:grid-cols-2 print:grid-cols-2 [&>*]:min-w-0">
                      <div className="space-y-3">
                        <div>
                          <p className="text-sm font-medium text-muted">Phần thưởng</p>
                          <p className="mt-1 font-semibold break-words text-fg">{slip.tierTitle}</p>
                          <p className="mt-1 text-sm text-muted tabular-nums">
                            Đã thanh toán đủ · {formatVnd(slip.intendedAmount)}
                          </p>
                        </div>

                        <div>
                          <p className="text-sm font-medium text-muted">Địa chỉ giao quà</p>
                          {slip.hasShippingAddress ? (
                            <address className="mt-1 space-y-1 text-sm text-fg not-italic">
                              {slip.shippingAddressLines.map((line, index) => (
                                <span key={index} className="block break-words">
                                  {line}
                                </span>
                              ))}
                            </address>
                          ) : (
                            <p className="mt-1 text-sm text-muted">
                              {slip.requiresShipping
                                ? "Chưa có địa chỉ giao hàng — cần liên hệ người ủng hộ."
                                : "Phần thưởng không yêu cầu vận chuyển vật lý."}
                            </p>
                          )}
                        </div>

                        {slip.fulfillmentNote && (
                          <div>
                            <p className="text-sm font-medium text-muted">Ghi chú giao quà</p>
                            <p className="mt-1 text-sm break-words text-fg">{slip.fulfillmentNote}</p>
                          </div>
                        )}
                      </div>

                      <div className="space-y-4">
                        {slip.surveyPublished && (
                          <div className="rounded-md bg-surface p-3 text-sm print:border print:border-border print:bg-bg">
                            <p className="font-semibold text-fg">
                              Thông tin khảo sát
                              {slip.surveySubmittedAt && (
                                <span className="ml-1 font-normal text-muted">
                                  ({formatDateTime(slip.surveySubmittedAt)})
                                </span>
                              )}
                            </p>
                            {slip.surveyAnswered ? (
                              slip.surveyEntries.length > 0 ? (
                                <dl className="mt-2 space-y-1">
                                  {slip.surveyEntries.map((entry) => (
                                    <div key={entry.questionId} className="break-words">
                                      <dt className="inline text-muted">{entry.label}: </dt>
                                      <dd className="inline font-medium whitespace-pre-line text-fg">{entry.answer}</dd>
                                    </div>
                                  ))}
                                </dl>
                              ) : (
                                <p className="mt-1 text-muted">Đã gửi khảo sát (chưa điền câu trả lời nào).</p>
                              )
                            ) : (
                              <p className="mt-1 font-medium text-warning print:text-fg">Chưa trả lời khảo sát</p>
                            )}
                          </div>
                        )}

                        <div>
                          <p className="text-sm font-medium text-muted">Kiểm tra đóng gói</p>
                          <div className="mt-2 space-y-2 text-sm text-fg">
                            {slip.checklistItems.map((item, idx) => (
                              <div key={idx} className="flex items-start gap-2">
                                <span
                                  aria-hidden
                                  className="mt-1 inline-block size-4 shrink-0 rounded border border-border bg-bg"
                                />
                                <span className="min-w-0 break-words">{item}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>

            {(hasPrev || hasNext) && (
              <nav
                aria-label="Phân trang đợt in phiếu đóng gói"
                className="flex flex-wrap items-center justify-between gap-4 print:hidden"
              >
                <p className="text-sm text-muted tabular-nums">
                  Đợt {workbench.page} / {totalPagesLabel} ({totalLabel} phiếu)
                </p>
                <div className="flex flex-wrap gap-2">
                  {hasPrev && (
                    <ButtonLink
                      href={packingSlipsHref(campaign.id, {
                        ...effectiveFilters,
                        page: Math.min(workbench.page - 1, workbench.totalPages),
                      })}
                      variant="secondary"
                    >
                      Đợt trước
                    </ButtonLink>
                  )}
                  {hasNext && (
                    <ButtonLink
                      href={packingSlipsHref(campaign.id, {
                        ...effectiveFilters,
                        page: workbench.page + 1,
                      })}
                      variant="secondary"
                    >
                      Đợt sau
                    </ButtonLink>
                  )}
                </div>
              </nav>
            )}
          </div>
        )}
      </div>
    </MeDetail>
  )
}
