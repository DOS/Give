import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import {
  correctExplanation,
  explainTransaction,
  linkReturnedTransfer,
  returnToUnmatched,
} from "@/app/admin/unmatched/actions"
import { matchTransaction } from "@/app/quan-ly/chien-dich/[id]/chua-khop/actions"
import {
  InboundExplanationList,
  ManualMatchList,
  ReturnedTransferList,
  type CorrectionOffer,
  type ReturnToUnmatchedOffer,
} from "@/components/Reconciliation"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  ADMIN_UNMATCHED_SORT_LABELS,
  ADMIN_UNMATCHED_STATUS_LABELS,
  adminUnmatchedExportFilename,
  adminUnmatchedExportHref,
  adminUnmatchedHref,
  computeAdminUnmatchedSummary,
  countActiveAdminUnmatchedFilters,
  fetchAdminRecentClearingActivity,
  fetchAdminUnmatchedWorkbench,
  fetchCampaignOrganizersStrict,
  fetchCampaignRefsStrict,
  filterAndSortAdminUnmatchedItems,
  hasActiveAdminUnmatchedFilters,
  isAdminStaffStrict,
  isFinanceStaffStrict,
  paginateAdminUnmatchedItems,
  parseAdminUnmatchedFilters,
  type AdminRecentClearingActivity,
  type AdminUnmatchedWorkbenchData,
} from "@/lib/admin-unmatched-workbench"
import { requireSession } from "@/lib/auth/session"
import { bankLabel } from "@/lib/banks"
import { formatVnd } from "@/lib/format"
import { OWN_CONTRIBUTION_SCOPE, type Viewer } from "@/lib/own-contribution"
import type { CampaignRef } from "@/lib/receiving-accounts"
import {
  correctionBlocked,
  correctionCandidates,
  explainersOf,
  explanationOpen,
  listMatchCandidates,
  listReturnCandidates,
  returnToUnmatchedBlocked,
  type InboundExplanation,
  type MatchCandidate,
  type ReturnCandidate,
} from "@/lib/reconciliation"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { AdminPage } from "../_components/ui"

import { AdminUnmatchedWorkbench } from "./AdminUnmatchedWorkbench"
import { PrintUnmatchedAdminButton } from "./PrintUnmatchedAdminButton"
import { UnmatchedMetricsSummary } from "./UnmatchedMetricsSummary"

export const metadata: Metadata = {
  title: "Giao dịch chưa khớp",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/unmatched`
 * (DOS/Give#1349). Kept static and local inside `[data-admin-unmatched-root]`
 * so `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar,
 * filter drawer, pagination, and manual-match/explanation/return mutation forms
 * in print, keeps repeating `thead`/`tfoot` and multi-page pagination rules
 * intact, and avoids splitting headings, KPI cards, or individual transaction
 * cards across pages.
 */
const ADMIN_UNMATCHED_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-unmatched-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-unmatched-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-unmatched-root]) > div:not(:has([data-admin-unmatched-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-unmatched-root]) > div:has([data-admin-unmatched-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-unmatched-root] form,",
  "  [data-admin-unmatched-root] nav,",
  '  [data-admin-unmatched-root] section[aria-label="Bộ lọc đối soát giao dịch chưa khớp"],',
  "  [data-admin-unmatched-root] [data-unmatched-filters],",
  '  [data-admin-unmatched-root] a[href^="/admin/unmatched"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-unmatched-root] .overflow-x-auto,",
  '  [data-admin-unmatched-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-unmatched-root] ul,",
  "  [data-admin-unmatched-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-unmatched-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-unmatched-root] th,",
  "  [data-admin-unmatched-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-unmatched-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-unmatched-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-unmatched-root] h1,",
  "  [data-admin-unmatched-root] h2,",
  "  [data-admin-unmatched-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  '  [data-admin-unmatched-root] section[aria-label="Tổng quan đối soát tiền chưa khớp"] dl > div,',
  "  [data-admin-unmatched-root] ul > li,",
  "  [data-admin-unmatched-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Admin Central Financial Reconciliation & Unmatched Clearing Workbench 2.0
 * (`/admin/unmatched`, DOS/Give#455).
 *
 * Security, privacy & money invariants:
 * - Strictly caller-authenticated `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Strictly gated on `FINANCE_ROLES` (`finance`, `admin`) via `isFinanceStaffStrict`
 *   BEFORE any bank transaction query; unauthorized callers get `404` (`notFound()`),
 *   expired JWTs (`PGRST301`/`PGRST303`) cleanly redirect to `/auth/login?return_path=...`.
 * - Every DB/RPC query fails closed (bubbling to `error.tsx`; never swallowing errors
 *   into `0` KPI counts).
 * - Preserves all existing manual match, inbound explanation, returned-transfer,
 *   admin correction, and admin return-to-unmatched mutation actions.
 */
export default async function AdminUnmatchedPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseAdminUnmatchedFilters(searchParams ? await searchParams : {})
  const returnPath = adminUnmatchedHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let allowed = false
  try {
    allowed = await isFinanceStaffStrict(db)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!allowed) notFound()

  let workbench: AdminUnmatchedWorkbenchData
  let activity: AdminRecentClearingActivity
  let isAdmin = false
  let extraCampaignRefs: Map<string, CampaignRef>
  let candidatesByCampaignId: Map<string, MatchCandidate[]>
  let returnCandidates: ReturnCandidate[]
  let corrections: Map<string, CorrectionOffer>
  let returnOffers: Map<string, ReturnToUnmatchedOffer>

  try {
    ;[workbench, activity, isAdmin] = await Promise.all([
      fetchAdminUnmatchedWorkbench(db),
      fetchAdminRecentClearingActivity(db),
      isAdminStaffStrict(db),
    ])

    const filteredItems = filterAndSortAdminUnmatchedItems(workbench.items, filters)
    const pageSlice = paginateAdminUnmatchedItems(filteredItems, filters.page)

    const visibleUnmatchedCampaignIds = [
      ...new Set(
        pageSlice.rows
          .filter((item) => item.bucket === "unmatched" && item.campaignId !== null)
          .map((item) => item.campaignId as string)
      ),
    ]

    const extraHistoryCampaignIds = [
      ...new Set([
        ...activity.matches.map((m) => m.tx.campaign_id),
        ...activity.explanations.map((e) => e.tx.campaign_id),
        ...activity.returns.map((r) => r.tx.campaign_id),
      ]),
    ].filter((id) => !workbench.campaignsById.has(id))

    const [loadedExtraRefs, candidateLists, returnCandidateLists] = await Promise.all([
      fetchCampaignRefsStrict(db, extraHistoryCampaignIds),
      Promise.all(visibleUnmatchedCampaignIds.map((id) => listMatchCandidates(db, id, session.user))),
      Promise.all(visibleUnmatchedCampaignIds.map((id) => listReturnCandidates(db, id, session.user))),
    ])

    extraCampaignRefs = loadedExtraRefs
    candidatesByCampaignId = new Map(visibleUnmatchedCampaignIds.map((id, i) => [id, candidateLists[i]]))
    returnCandidates = returnCandidateLists.flat()

    const offers = await explanationOffers(
      db,
      session.user,
      activity.explanations,
      candidatesByCampaignId,
      isAdmin,
      workbench.organizersByCampaignId
    )
    corrections = offers.corrections
    returnOffers = offers.returns
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const summary = computeAdminUnmatchedSummary(workbench.items, activity, {
    isTruncated: workbench.isTruncated,
    limit: workbench.limit,
  })
  const filteredItems = filterAndSortAdminUnmatchedItems(workbench.items, filters)
  const pageSlice = paginateAdminUnmatchedItems(filteredItems, filters.page)
  const filteredUnmatchedCount = filteredItems.filter((item) => item.bucket === "unmatched").length
  const filteredOrphanCount = filteredItems.filter((item) => item.bucket === "orphan").length

  const allCampaignsById = new Map<string, CampaignRef>([...workbench.campaignsById, ...extraCampaignRefs])
  const titles = new Map([...allCampaignsById].map(([id, ref]) => [id, ref.title]))

  const hasFilters = hasActiveAdminUnmatchedFilters(filters)
  const activeFilterCount = countActiveAdminUnmatchedFilters(filters)
  const selectedAccountMeta = filters.account !== "all" ? workbench.accountsById.get(filters.account) : undefined
  const printFilterParts = [
    filters.status !== "all" ? `Trạng thái: ${ADMIN_UNMATCHED_STATUS_LABELS[filters.status]}` : null,
    filters.bank !== "all" ? `Ngân hàng: ${bankLabel(filters.bank)}` : null,
    filters.account !== "all" ? `Tài khoản: ${selectedAccountMeta?.maskedLabel ?? filters.account.slice(0, 8)}` : null,
    filters.minAmount !== null ? `Từ: ${formatVnd(filters.minAmount)}` : null,
    filters.maxAmount !== null ? `Đến: ${formatVnd(filters.maxAmount)}` : null,
    filters.dateFrom !== "" ? `Từ ngày: ${filters.dateFrom}` : null,
    filters.dateTo !== "" ? `Đến ngày: ${filters.dateTo}` : null,
  ].filter((part): part is string => part !== null)
  const printSortPart = filters.sort !== "newest" ? `Sắp xếp: ${ADMIN_UNMATCHED_SORT_LABELS[filters.sort]}` : null
  const printSummaryText = [
    activeFilterCount > 0
      ? `Đang lọc (${activeFilterCount.toLocaleString("vi-VN")}): ${printFilterParts.join(" · ")}`
      : null,
    printSortPart,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ")
  const exportHref = adminUnmatchedExportHref(filters)
  const exportFilename = adminUnmatchedExportFilename(filters)

  return (
    <div data-admin-unmatched-root="" className="min-w-0">
      <style data-admin-unmatched-print-css="">{ADMIN_UNMATCHED_A4_PRINT_CSS}</style>
      <AdminPage
        title="Giao dịch chưa khớp"
        action={
          <>
            <PrintUnmatchedAdminButton />
            <a
              href={exportHref}
              download={exportFilename}
              className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
            >
              <DownloadIcon aria-hidden />
              <span>{hasFilters ? "Tải CSV theo bộ lọc" : "Tải CSV đối soát"}</span>
            </a>
            {isAdmin && (
              <ButtonLink href="/admin/audit" variant="secondary" size="sm" className="print:hidden">
                Nhật ký kiểm toán
              </ButtonLink>
            )}
          </>
        }
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Khớp tay, giải trình hoặc ghi nhận tiền bị trả lại cho các giao dịch tiền vào không có mã ủng hộ hợp lệ.
            </p>
            <InfoTip
              id="admin-unmatched-rules-info"
              label="Quy định đối soát giao dịch chưa khớp, kiểm tra bốn mắt và giải trình"
              className="mt-0.5 shrink-0 print:hidden"
            >
              <span className="block space-y-2">
                <span className="block">
                  Tiền đã vào tài khoản nhận của chiến dịch nhưng không có mã ủng hộ hợp lệ, nên đang được tính là
                  &quot;chưa khớp&quot;. Khớp tay khi đã rõ khoản này của lượt ủng hộ nào; người tổ chức cũng khớp được
                  ở trang chiến dịch của họ. Khớp tay chỉ chuyển tiền từ &quot;chưa khớp&quot; sang &quot;đã khớp&quot;,
                  tổng đã thanh toán của chiến dịch không đổi. Mỗi giao dịch chỉ khớp được một lần, và mỗi lần được ghi
                  vào nhật ký kiểm toán.
                </span>
                <span className="block">
                  Không ai khớp tay, sửa giải trình hay ghi nhận tiền bị trả lại cho lượt ủng hộ của chính mình (
                  {OWN_CONTRIBUTION_SCOPE}): các lượt đó và các khoản hoàn tiền cho chúng không có trong danh sách của
                  bạn. Nhờ một nhân viên tài chính hoặc quản trị viên khác xử lý.
                </span>
                <span className="block">
                  Khoản không phải tiền ủng hộ (người tổ chức nạp thêm, ngân hàng hoàn phí, lãi) thì giải trình thay vì
                  khớp, kể cả khi chiến dịch đã hủy hoặc đã đóng: ghi lý do và bằng chứng đã kiểm tra. Sao kê công khai
                  chỉ hiện loại khoản tiền; tổng đã thanh toán không đổi, và giao dịch không còn chặn việc nhả tài khoản
                  nhận.
                </span>
                <span className="block">
                  Tiền của khoản chi hay khoản hoàn tiền bị ngân hàng trả lại thì ghi nhận ở từng giao dịch, mục
                  &quot;Tiền chuyển đi bị ngân hàng trả lại?&quot;. Giải trình nhầm một khoản thực ra là tiền ủng hộ:
                  quản trị viên dùng &quot;Sửa giải trình&quot; hoặc &quot;Đưa về chưa khớp&quot; ở mục &quot;Đã giải
                  trình gần đây&quot;.
                </span>
              </span>
            </InfoTip>
          </div>
        }
      >
        <UnmatchedMetricsSummary summary={summary} />

        {printSummaryText !== "" && (
          <p data-print-active-filters="" className="hidden text-sm break-words text-muted tabular-nums print:block">
            {printSummaryText}
          </p>
        )}

        {!pageSlice.isOutOfRange && pageSlice.totalPages > 1 && (
          <p data-admin-unmatched-print-range="" className="hidden text-sm text-muted tabular-nums print:block">
            Trang {pageSlice.page.toLocaleString("vi-VN")} / {pageSlice.totalPages.toLocaleString("vi-VN")} ·{" "}
            {pageSlice.total.toLocaleString("vi-VN")} giao dịch
          </p>
        )}

        <AdminUnmatchedWorkbench
          summary={summary}
          filters={filters}
          pageSlice={pageSlice}
          filteredUnmatchedCount={filteredUnmatchedCount}
          filteredOrphanCount={filteredOrphanCount}
          accountsById={workbench.accountsById}
          campaignsById={allCampaignsById}
          organizersByCampaignId={workbench.organizersByCampaignId}
          candidatesByCampaignId={candidatesByCampaignId}
          returnCandidates={returnCandidates}
          refusalReasonsByTxId={workbench.refusalReasonsByTxId}
          refusalCampaignsById={workbench.refusalCampaignsById}
          viewerId={session.user.id}
          actions={{
            matchTransaction,
            explainTransaction,
            linkReturnedTransfer,
          }}
        />

        <ManualMatchList matches={activity.matches} titles={titles} />

        <InboundExplanationList
          explanations={activity.explanations}
          titles={titles}
          corrections={corrections}
          returns={returnOffers}
        />

        <ReturnedTransferList returns={activity.returns} titles={titles} />
      </AdminPage>
    </div>
  )
}

/**
 * "Đưa về chưa khớp" (DOS/Give#196) and "Sửa giải trình" (DOS/Give#71) for
 * admins only. Runs strictly fail-closed under `dbAs(session.accessToken)`.
 */
async function explanationOffers(
  db: ReturnType<typeof dbAs>,
  viewer: Viewer,
  explanations: InboundExplanation[],
  knownCandidates: ReadonlyMap<string, MatchCandidate[]>,
  isAdmin: boolean,
  knownOrganizers: ReadonlyMap<string, string>
): Promise<{ corrections: Map<string, CorrectionOffer>; returns: Map<string, ReturnToUnmatchedOffer> }> {
  const corrections = new Map<string, CorrectionOffer>()
  const returns = new Map<string, ReturnToUnmatchedOffer>()
  const open = explanations.filter(explanationOpen)
  if (!isAdmin || open.length === 0) return { corrections, returns }

  const campaignIds = [...new Set(open.map((e) => e.tx.campaign_id))]
  const missingOrganizerIds = campaignIds.filter((id) => !knownOrganizers.has(id))
  const missingCandidateIds = campaignIds.filter((id) => !knownCandidates.has(id))

  const [extraOrganizers, explainers, missingCandidateLists] = await Promise.all([
    fetchCampaignOrganizersStrict(db, missingOrganizerIds),
    explainersOf(
      db,
      open.map((e) => e.bank_transaction_id)
    ),
    Promise.all(missingCandidateIds.map((id) => listMatchCandidates(db, id, viewer))),
  ])

  const organizers = new Map<string, string>([...knownOrganizers, ...extraOrganizers])
  const candidates = new Map<string, MatchCandidate[]>(knownCandidates)
  missingCandidateIds.forEach((id, i) => {
    candidates.set(id, missingCandidateLists[i])
  })

  for (const e of open) {
    const who = {
      id: viewer.id,
      isAdmin: true,
      organizerId: organizers.get(e.tx.campaign_id),
      explainerId: explainers.get(e.bank_transaction_id),
    }
    const returnBlocked = returnToUnmatchedBlocked(e, who)
    returns.set(
      e.bank_transaction_id,
      returnBlocked ? { blocked: returnBlocked } : { action: returnToUnmatched.bind(null, e.bank_transaction_id) }
    )
    const blocked = correctionBlocked(e, who)
    if (blocked) {
      corrections.set(e.bank_transaction_id, { blocked })
      continue
    }
    const list = candidates.get(e.tx.campaign_id)
    if (!list) continue
    corrections.set(e.bank_transaction_id, {
      action: correctExplanation.bind(null, e.bank_transaction_id),
      candidates: correctionCandidates(list, viewer.id),
    })
  }

  return { corrections, returns }
}
