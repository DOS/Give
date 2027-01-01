import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { CopyButton } from "@/components/CopyButton"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon, CloseIcon, DownloadIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { RefCode } from "@/components/ui/RefCode"
import { TagLink } from "@/components/ui/Tag"
import { requireSession } from "@/lib/auth/session"
import { getCampaignById, isPublicStatus, type CampaignType, type Db } from "@/lib/campaigns"
import { formatDateTime, formatVnd } from "@/lib/format"
import { fulfillmentLabel } from "@/lib/fulfillment"
import { isUuid } from "@/lib/ids"
import { awaitsPayment } from "@/lib/pledges"
import { maskPrintableCampaignQuery } from "@/lib/print-query-mask"
import { listCampaignTiers, sortTiers } from "@/lib/reward-tiers"
import { SLUG_PATTERN } from "@/lib/slug"
import { getMoneyTotals, raisedAmount, type MoneyTotals } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"
import {
  countActiveSupportersFilters,
  hasActiveSupportersFilters,
  listSupportersRoster,
  parseSupportersRosterFilters,
  rosterStatusLabel,
  statusesForCampaignType,
  SUPPORTERS_QUERY_MAX_LENGTH,
  SUPPORTERS_ROSTER_PAGE_SIZE,
  supportersExportFilename,
  supportersExportHref,
  supportersRosterHref,
  type RosterStatus,
  type SupporterRosterRow,
  type SupportersRosterFilters,
} from "@/lib/supporters-roster"
import { isSessionRejected } from "@/server/contributions"

import { MeDetail } from "../../../_components/MePage"
import { DONATION_TONES, FULFILLMENT_TONES, toneOf } from "../../../_components/tones"
import { PrintSupportersButton } from "./PrintSupportersButton"
import { ThankDonorButton } from "./ThankDonorButton"

export const metadata: Metadata = {
  title: "Danh sách người ủng hộ",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/chien-dich/[id]/nguoi-ung-ho`
 * (DOS/Give#1299). Kept static and local inside `[data-organizer-supporters-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4 portrait
 * margins and dark-on-white ink, hides the `PageHeader` back link and interactive
 * filter/search/pagination chrome in print, repeats `thead` across multi-page tables,
 * and keeps individual supporter rows and summary cards unbroken across A4 pages.
 */
const ORGANIZER_SUPPORTERS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-organizer-supporters-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-organizer-supporters-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  '  [data-organizer-supporters-root] > header > p:has(> a[href^="/quan-ly/"]) {',
  "    display: none !important;",
  "  }",
  "  [data-organizer-supporters-root] form,",
  "  [data-organizer-supporters-root] nav,",
  "  [data-organizer-supporters-root] [data-supporters-filters-disclosure] {",
  "    display: none !important;",
  "  }",
  "  [data-organizer-supporters-root] ul,",
  "  [data-organizer-supporters-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-organizer-supporters-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-organizer-supporters-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-organizer-supporters-root] h1,",
  "  [data-organizer-supporters-root] h2,",
  "  [data-organizer-supporters-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-organizer-supporters-root] [data-supporters-next-step],",
  "  [data-organizer-supporters-root] [data-supporters-reconciliation-summary],",
  "  [data-organizer-supporters-root] [data-supporter-row],",
  "  [data-organizer-supporters-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

const PLEDGE_STATUS_TONES: Record<string, BadgeTone> = {
  pledged: "info",
  payment_due: "warning",
  partially_paid: "warning",
  paid: "brand",
  refund_due: "danger",
  refunded: "neutral",
  lapsed: "neutral",
  cancelled: "neutral",
}

function statusBadgeTone(kind: string, status: string): BadgeTone {
  return kind === "pledge" ? toneOf(PLEDGE_STATUS_TONES, status) : toneOf(DONATION_TONES, status)
}

async function countRefundDuePledges(db: Db, campaignId: string): Promise<number> {
  const { count, error } = await db
    .from("contributions")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId)
    .eq("kind", "pledge")
    .eq("status", "refund_due")
  if (error) throw error
  return count ?? 0
}

/**
 * Owner-only Campaign Supporters & Pledges Roster (DOS/Give#433):
 * - Enforces DOS/Give#264 strict owner-only isolation (`campaign.organizer_id ===
 *   session.user.id`); co-organizer editors and non-owners receive `404`.
 * - Reads exclusively via `dbAs(session.accessToken)` (ZERO `dbService()`).
 * - Zero donor PII & strict anonymous masking (`"Người ủng hộ ẩn danh"`).
 * - Honest net-refund accounting (`net_received = received_amount - refunded_amount`)
 *   with explicit `overpaid` & `refund_due` highlights.
 * - Bounded 50-row/page UI (`PGRST103`-safe) + Zero-PII reconciliation CSV export.
 */
export default async function CampaignSupportersPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const resolvedSearch = searchParams ? await searchParams : {}
  const initialFilters = parseSupportersRosterFilters(resolvedSearch)
  const returnPath = isUuid(id) ? supportersRosterHref(id, initialFilters) : "/quan-ly/chien-dich"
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
  if (!campaign || campaign.organizer_id !== session.user.id) notFound()

  const isBack = campaign.type === "back"
  const filters = parseSupportersRosterFilters(resolvedSearch, campaign.type)

  let totals: MoneyTotals | null = null
  let tiers: Awaited<ReturnType<typeof listCampaignTiers>> = []
  let rows: SupporterRosterRow[] = []
  let total = 0
  let campaignRefundDueCount: number | null = null

  try {
    const [fetchedTotals, fetchedTiers, roster] = await Promise.all([
      getMoneyTotals(db, campaign.id),
      isBack ? listCampaignTiers(db, campaign.id) : Promise.resolve([]),
      listSupportersRoster(db, campaign.id, filters),
    ])
    totals = fetchedTotals
    tiers = fetchedTiers
    rows = roster.rows
    total = roster.total

    if (isBack && (totals === null || totals.refund_owed_amount > 0)) {
      if (filters.status === "refund_due" && !filters.tier && !filters.q) {
        campaignRefundDueCount = total
      } else {
        campaignRefundDueCount = await countRefundDuePledges(db, campaign.id)
      }
    }
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const tierTitle = new Map(tiers.map((tier) => [tier.id, tier.title]))
  const statusOptions = statusesForCampaignType(campaign.type)
  const trimmedQuery = filters.q?.trim() ?? ""
  const maskedQuery = trimmedQuery ? maskPrintableCampaignQuery(trimmedQuery) : ""
  const normalizedFilters = { ...filters, q: trimmedQuery || null }
  const activeFilterCount = countActiveSupportersFilters(normalizedFilters)
  const hasFilters = hasActiveSupportersFilters(normalizedFilters)
  const totalPages = Math.max(1, Math.ceil(total / SUPPORTERS_ROSTER_PAGE_SIZE))
  const hasPrev = filters.page > 1
  const hasNext = filters.page < totalPages
  const rangeStart = (filters.page - 1) * SUPPORTERS_ROSTER_PAGE_SIZE + 1
  const rangeEnd = rangeStart + rows.length - 1

  const resetHref = supportersRosterHref(campaign.id)
  const exportHref = supportersExportHref(campaign.id, filters)
  const exportFilename = supportersExportFilename(campaign)
  const formKey = [filters.status ?? "", filters.tier ?? "", filters.q ?? ""].join("\0")

  const pageOverpaidCount = rows.filter((row) => row.is_overpaid).length
  const pageRefundDueCount = rows.filter((row) => row.is_refund_due).length
  const publicStatementSlug =
    isPublicStatus(campaign.status) && campaign.slug.length <= 80 && SLUG_PATTERN.test(campaign.slug)
      ? campaign.slug
      : null
  const nextStep = computeSupportersNextStep({
    campaignId: campaign.id,
    campaignType: campaign.type,
    campaignStatus: campaign.status,
    totals,
    filters,
    hasFilters,
    total,
    campaignRefundDueCount,
    pageOverpaidCount,
    pageRefundDueCount,
    resetHref,
  })

  return (
    <MeDetail>
      <div data-organizer-supporters-root="" className="min-w-0 space-y-12 print:space-y-6">
        <style data-organizer-supporters-print-css="">{ORGANIZER_SUPPORTERS_A4_PRINT_CSS}</style>
        <PageHeader
          back={{ href: `/quan-ly/chien-dich/${campaign.id}`, label: campaign.title }}
          eyebrow={
            <>
              <TypeBadge type={campaign.type} />
              <StatusBadge status={campaign.status} />
            </>
          }
          title={isBack ? "Danh sách cam kết & người ủng hộ" : "Danh sách người ủng hộ"}
          actions={
            <>
              <PrintSupportersButton />
              <a
                href={exportHref}
                download={exportFilename}
                className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
              >
                <DownloadIcon aria-hidden />
                <span>{hasFilters ? "Tải danh sách đang lọc (CSV)" : "Tải danh sách (CSV)"}</span>
              </a>
            </>
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <span>Theo dõi từng lượt {isBack ? "cam kết" : "ủng hộ"} và số tiền thực nhận sau hoàn.</span>
            <InfoTip variant="info" label="Quy định bảo mật danh sách người ủng hộ và file CSV tải về">
              Tra cứu theo mã <RefCode>GV…</RefCode>, trạng thái{isBack ? ", phần thưởng" : ""} và số tiền thực nhận sau
              hoàn. Danh sách và file CSV tải về không chứa thông tin liên hệ cá nhân; lượt chọn ẩn danh luôn hiển thị
              là &ldquo;Người ủng hộ ẩn danh&rdquo;.
            </InfoTip>
          </div>
        </PageHeader>

        <SupportersNextStepCard nextStep={nextStep} />

        <MoneyReconciliationHeader
          campaignId={campaign.id}
          campaignType={campaign.type}
          totals={totals}
          statusOptions={statusOptions}
          filters={filters}
          hasFilters={hasFilters}
          resetHref={resetHref}
        />

        <details
          key={hasFilters ? `supporters-filters-open-${formKey}` : "supporters-filters-closed"}
          open={hasFilters}
          data-supporters-filters-disclosure="true"
          className="group/supporters-filters min-w-0 card p-4 sm:p-6 print:hidden"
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
                  Mã GV…, tên người ủng hộ, trạng thái{isBack ? ", phần thưởng" : ""}
                </span>
              )}
            </span>
            <span className="inline-flex shrink-0 items-center gap-2 text-sm font-normal text-muted tabular-nums">
              <span>{COUNT.format(total)} lượt</span>
              <ChevronDownIcon
                width={16}
                height={16}
                aria-hidden
                className="shrink-0 text-muted transition-transform duration-150 group-open/supporters-filters:rotate-180 motion-reduce:transition-none"
              />
            </span>
          </summary>

          <form
            key={formKey}
            action={resetHref}
            method="get"
            aria-label="Lọc và tìm kiếm người ủng hộ"
            className="mt-4 space-y-4 border-t border-border pt-4"
          >
            <div className={clsx("grid gap-4 [&>*]:min-w-0", isBack ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
              <div>
                <label htmlFor="roster_q" className="label">
                  Tìm mã {isBack ? "cam kết" : "ủng hộ"} (GV…) hoặc tên
                </label>
                <input
                  id="roster_q"
                  name="q"
                  type="search"
                  className="field"
                  maxLength={SUPPORTERS_QUERY_MAX_LENGTH}
                  defaultValue={filters.q ?? ""}
                  placeholder="Ví dụ: GVA7K3M9P hoặc Nguyễn Minh"
                />
              </div>

              <div>
                <label htmlFor="roster_status" className="label">
                  Trạng thái
                </label>
                <select id="roster_status" name="status" className="field" defaultValue={filters.status ?? ""}>
                  <option value="">Tất cả trạng thái</option>
                  {statusOptions.map((status) => (
                    <option key={status} value={status}>
                      {rosterStatusLabel(isBack ? "pledge" : "donation", status)}
                    </option>
                  ))}
                </select>
              </div>

              {isBack && (
                <div>
                  <label htmlFor="roster_tier" className="label">
                    Phần thưởng
                  </label>
                  <select id="roster_tier" name="tier" className="field" defaultValue={filters.tier ?? ""}>
                    <option value="">Tất cả phần thưởng</option>
                    {sortTiers(tiers).map((tier) => (
                      <option key={tier.id} value={tier.id}>
                        {tier.title}
                      </option>
                    ))}
                    <option value="none">Không nhận quà</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <button type="submit" className={buttonClass({ variant: "secondary", size: "sm" })}>
                  Áp dụng bộ lọc
                </button>
                {hasFilters && (
                  <Link href={resetHref} className="inline-flex min-h-11 items-center text-sm link">
                    Xóa bộ lọc
                  </Link>
                )}
              </div>
              <p className="text-sm text-muted tabular-nums">
                {total > 0 && rows.length > 0
                  ? `Hiện ${COUNT.format(rangeStart)}–${COUNT.format(rangeEnd)} trong ${COUNT.format(total)} lượt${hasFilters ? " khớp bộ lọc" : ""}`
                  : `${COUNT.format(total)} lượt${hasFilters ? " khớp bộ lọc" : ""}`}
              </p>
            </div>
          </form>
        </details>

        {activeFilterCount > 0 && (
          <>
            <div
              role="group"
              aria-label="Bộ lọc đang áp dụng"
              className="flex flex-wrap items-center gap-x-2 gap-y-4 text-sm print:hidden"
            >
              <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
              {trimmedQuery && (
                <TagLink
                  href={supportersRosterHref(campaign.id, { ...filters, q: null, page: 1 })}
                  aria-label={`Bỏ tìm kiếm ${maskedQuery}`}
                  className="max-w-full"
                >
                  <span className="min-w-0 truncate">Tìm: “{maskedQuery}”</span>
                  <CloseIcon width={16} height={16} className="shrink-0" />
                </TagLink>
              )}
              {filters.status && (
                <TagLink
                  href={supportersRosterHref(campaign.id, { ...filters, status: null, page: 1 })}
                  aria-label="Bỏ lọc trạng thái"
                  className="max-w-full"
                >
                  <span className="min-w-0 truncate">
                    Trạng thái: {rosterStatusLabel(isBack ? "pledge" : "donation", filters.status)}
                  </span>
                  <CloseIcon width={16} height={16} className="shrink-0" />
                </TagLink>
              )}
              {isBack && filters.tier && (
                <TagLink
                  href={supportersRosterHref(campaign.id, { ...filters, tier: null, page: 1 })}
                  aria-label="Bỏ lọc phần thưởng"
                  className="max-w-full"
                >
                  <span className="min-w-0 truncate">
                    Phần thưởng:{" "}
                    {filters.tier === "none"
                      ? "Không nhận quà"
                      : (tierTitle.get(filters.tier) ?? "Phần thưởng đã chọn")}
                  </span>
                  <CloseIcon width={16} height={16} className="shrink-0" />
                </TagLink>
              )}
            </div>
            <p data-print-active-filters="" className="hidden text-sm break-words text-muted tabular-nums print:block">
              Đang lọc ({COUNT.format(activeFilterCount)}):{" "}
              {[
                trimmedQuery ? `Tìm: “${maskedQuery}”` : null,
                filters.status
                  ? `Trạng thái: ${rosterStatusLabel(isBack ? "pledge" : "donation", filters.status)}`
                  : null,
                isBack && filters.tier
                  ? `Phần thưởng: ${filters.tier === "none" ? "Không nhận quà" : (tierTitle.get(filters.tier) ?? "Phần thưởng đã chọn")}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </>
        )}

        <section aria-labelledby="supporters-list-heading" className="space-y-6">
          <h2 id="supporters-list-heading" className="sr-only">
            Chi tiết từng lượt {isBack ? "cam kết" : "ủng hộ"}
          </h2>

          {rows.length === 0 ? (
            <EmptyState
              level={2}
              title={
                hasPrev && total > 0
                  ? "Trang này không còn lượt nào."
                  : hasFilters
                    ? "Không có lượt nào khớp bộ lọc."
                    : isBack
                      ? "Chưa có lượt cam kết nào."
                      : "Chưa có lượt ủng hộ nào."
              }
              action={
                hasPrev && total > 0 ? (
                  <ButtonLink
                    href={supportersRosterHref(campaign.id, { ...filters, page: totalPages })}
                    variant="secondary"
                    className="print:hidden"
                  >
                    Về trang {COUNT.format(totalPages)}
                  </ButtonLink>
                ) : hasFilters ? (
                  <ButtonLink href={resetHref} variant="secondary" className="print:hidden">
                    Xóa bộ lọc
                  </ButtonLink>
                ) : undefined
              }
            />
          ) : (
            <>
              <p data-supporters-print-range="" className="hidden text-sm text-muted tabular-nums print:block">
                Hiện {COUNT.format(rangeStart)}–{COUNT.format(rangeEnd)} trong {COUNT.format(total)} lượt
                {hasFilters ? " khớp bộ lọc" : ""}
                {totalPages > 1 ? ` (trang ${COUNT.format(filters.page)} / ${COUNT.format(totalPages)})` : ""}
              </p>
              <ul className="divide-y divide-border card">
                {rows.map((row) => (
                  <SupporterRowItem
                    key={row.id}
                    row={row}
                    tierTitle={tierTitle}
                    campaignId={campaign.id}
                    campaignTitle={campaign.title}
                    campaignType={campaign.type}
                    publicStatementSlug={publicStatementSlug}
                  />
                ))}
              </ul>
            </>
          )}

          {(hasPrev || hasNext) && (
            <nav
              aria-label="Phân trang danh sách người ủng hộ"
              className="flex flex-wrap items-center justify-between gap-4 print:hidden"
            >
              <p className="text-sm text-muted tabular-nums">
                Trang {COUNT.format(filters.page)} / {COUNT.format(Math.max(filters.page, totalPages))} (
                {COUNT.format(total)} lượt)
              </p>
              <div className="flex flex-wrap gap-2">
                {hasPrev && (
                  <ButtonLink
                    href={supportersRosterHref(campaign.id, {
                      ...filters,
                      page: Math.min(filters.page - 1, totalPages),
                    })}
                    variant="secondary"
                  >
                    Trang trước
                  </ButtonLink>
                )}
                {hasNext && (
                  <ButtonLink
                    href={supportersRosterHref(campaign.id, {
                      ...filters,
                      page: filters.page + 1,
                    })}
                    variant="secondary"
                  >
                    Trang sau
                  </ButtonLink>
                )}
              </div>
            </nav>
          )}
        </section>
      </div>
    </MeDetail>
  )
}

interface SupportersNextStep {
  kind: "refund_due" | "unexplained_out" | "fulfillment_ready" | "empty" | "filtered_empty" | "all_clear"
  tone: BadgeTone
  badgeLabel: string
  title: string
  detail: string
  primary: { href: string; label: string; variant: "primary" | "secondary" }
  secondary?: { href: string; label: string }
}

function computeSupportersNextStep({
  campaignId,
  campaignType,
  campaignStatus,
  totals,
  filters,
  hasFilters,
  total,
  campaignRefundDueCount,
  pageOverpaidCount,
  pageRefundDueCount,
  resetHref,
}: {
  campaignId: string
  campaignType: CampaignType
  campaignStatus: string
  totals: MoneyTotals | null
  filters: SupportersRosterFilters
  hasFilters: boolean
  total: number
  campaignRefundDueCount: number | null
  pageOverpaidCount: number
  pageRefundDueCount: number
  resetHref: string
}): SupportersNextStep {
  const isBack = campaignType === "back"
  const refundOwed = totals?.refund_owed_amount ?? 0
  const effectiveRefundDueCount = campaignRefundDueCount ?? pageRefundDueCount

  if (refundOwed > 0 || effectiveRefundDueCount > 0 || pageOverpaidCount > 0) {
    const isDanger = refundOwed > 0 || effectiveRefundDueCount > 0
    const title =
      refundOwed > 0
        ? `Cần hoàn trả ${formatVnd(refundOwed)} cho người ủng hộ`
        : effectiveRefundDueCount > 0
          ? `Có ${COUNT.format(effectiveRefundDueCount)} ${isBack ? "cam kết" : "lượt ủng hộ"} đang chờ hoàn tiền`
          : `Có ${COUNT.format(pageOverpaidCount)} lượt chuyển thừa cần hoàn lại`
    const detail =
      "Sau khi chuyển khoản hoàn trả từ tài khoản nhận tiền, hãy vào mục giải trình khoản chi để gắn khoản hoàn đúng lượt ủng hộ."
    const disburseHref = `/quan-ly/chien-dich/${campaignId}/giai-ngan`
    const hasRefundDuePledges = isBack && effectiveRefundDueCount > 0
    if (hasRefundDuePledges && filters.status !== "refund_due") {
      return {
        kind: "refund_due",
        tone: isDanger ? "danger" : "warning",
        badgeLabel: "Cần hoàn tiền",
        title,
        detail,
        primary: {
          href: supportersRosterHref(campaignId, { status: "refund_due" }),
          label: "Lọc cam kết chờ hoàn tiền",
          variant: "primary",
        },
        secondary: {
          href: disburseHref,
          label: "Giải trình khoản chi & hoàn tiền",
        },
      }
    }
    return {
      kind: "refund_due",
      tone: isDanger ? "danger" : "warning",
      badgeLabel: "Cần hoàn tiền",
      title,
      detail,
      primary: {
        href: disburseHref,
        label: "Giải trình khoản chi & hoàn tiền",
        variant: "primary",
      },
    }
  }

  if (!isBack && totals && totals.unexplained_out_count > 0) {
    return {
      kind: "unexplained_out",
      tone: "warning",
      badgeLabel: "Cần giải trình",
      title: `Còn ${COUNT.format(totals.unexplained_out_count)} khoản chi chưa giải trình (${formatVnd(totals.unexplained_out_amount)})`,
      detail: "Giải trình từng khoản tiền ra để người ủng hộ theo dõi rõ ràng trên sao kê công khai.",
      primary: {
        href: `/quan-ly/chien-dich/${campaignId}/giai-ngan`,
        label: "Giải trình khoản chi",
        variant: "primary",
      },
    }
  }

  if (isBack && campaignStatus === "succeeded" && (totals ? totals.backers_count > 0 : total > 0)) {
    return {
      kind: "fulfillment_ready",
      tone: "brand",
      badgeLabel: "Sẵn sàng giao quà",
      title: "Dự án đã đạt mục tiêu — theo dõi tiến độ giao quà",
      detail: "Mở bảng giao quà để cập nhật trạng thái gửi hàng, xem khảo sát người ủng hộ và in phiếu đóng gói.",
      primary: {
        href: `/quan-ly/chien-dich/${campaignId}/giao-qua`,
        label: "Mở bảng giao quà",
        variant: "primary",
      },
      secondary:
        filters.status !== "paid"
          ? {
              href: supportersRosterHref(campaignId, { status: "paid" }),
              label: "Lọc người đã thanh toán đủ",
            }
          : undefined,
    }
  }

  if (!hasFilters && total === 0) {
    return {
      kind: "empty",
      tone: "neutral",
      badgeLabel: "Chưa có dữ liệu",
      title: isBack ? "Chưa có lượt cam kết nào" : "Chưa có lượt ủng hộ nào",
      detail: "Chia sẻ trang chiến dịch để đón những người ủng hộ đầu tiên. Mọi lượt mới sẽ hiển thị ngay tại đây.",
      primary: {
        href: `/quan-ly/chien-dich/${campaignId}`,
        label: "Về trang quản lý chiến dịch",
        variant: "secondary",
      },
    }
  }

  if (hasFilters && total === 0) {
    return {
      kind: "filtered_empty",
      tone: "neutral",
      badgeLabel: "Đang lọc",
      title: "Không có lượt nào khớp bộ lọc hiện tại",
      detail: "Bỏ bộ lọc để xem toàn bộ danh sách người ủng hộ của chiến dịch.",
      primary: {
        href: resetHref,
        label: "Xóa bộ lọc",
        variant: "secondary",
      },
    }
  }

  if (isBack) {
    return {
      kind: "all_clear",
      tone: "brand",
      badgeLabel: "Ổn định",
      title: "Danh sách cam kết đang ổn định",
      detail:
        "Không có khoản hoàn tiền tồn đọng. Bạn có thể lọc nhanh các cam kết chờ thanh toán hoặc tải file CSV khi cần.",
      primary:
        filters.status !== "payment_due"
          ? {
              href: supportersRosterHref(campaignId, { status: "payment_due" }),
              label: "Lọc cam kết chờ thanh toán",
              variant: "secondary",
            }
          : {
              href: resetHref,
              label: "Xem tất cả cam kết",
              variant: "secondary",
            },
    }
  }

  return {
    kind: "all_clear",
    tone: "brand",
    badgeLabel: "Ổn định",
    title: "Danh sách người ủng hộ đang ổn định",
    detail: "Không có khoản hoàn tiền hay khoản chi tồn đọng. Bạn có thể lọc nhanh theo trạng thái hoặc tải file CSV.",
    primary:
      filters.status !== "awaiting_transfer"
        ? {
            href: supportersRosterHref(campaignId, { status: "awaiting_transfer" }),
            label: "Lọc lượt chờ chuyển khoản",
            variant: "secondary",
          }
        : {
            href: resetHref,
            label: "Xem tất cả lượt ủng hộ",
            variant: "secondary",
          },
  }
}

function SupportersNextStepCard({ nextStep }: { nextStep: SupportersNextStep }) {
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
      aria-labelledby="supporters-next-step-heading"
      data-supporters-next-step={nextStep.kind}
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
            <h2 id="supporters-next-step-heading" className="text-h3 text-balance text-fg tabular-nums">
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
        <ButtonLink href={nextStep.primary.href} variant={nextStep.primary.variant}>
          {nextStep.primary.label}
        </ButtonLink>
        {nextStep.secondary && (
          <ButtonLink href={nextStep.secondary.href} variant="secondary">
            {nextStep.secondary.label}
          </ButtonLink>
        )}
      </div>
    </section>
  )
}

function MoneyReconciliationHeader({
  campaignId,
  campaignType,
  totals,
  statusOptions,
  filters,
  hasFilters,
  resetHref,
}: {
  campaignId: string
  campaignType: CampaignType
  totals: MoneyTotals | null
  statusOptions: readonly RosterStatus[]
  filters: SupportersRosterFilters
  hasFilters: boolean
  resetHref: string
}) {
  const isBack = campaignType === "back"
  const statusPillHref = (target: RosterStatus) =>
    supportersRosterHref(campaignId, {
      ...filters,
      status: filters.status === target ? null : target,
      page: 1,
    })

  return (
    <section
      aria-labelledby="reconciliation-summary-heading"
      data-supporters-reconciliation-summary=""
      className="min-w-0 space-y-4 card p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="reconciliation-summary-heading" className="text-h3 text-fg">
          Tổng quan tiền ủng hộ
        </h2>
        {totals ? (
          <p className="text-sm text-muted tabular-nums">
            {isBack
              ? `${COUNT.format(totals.backers_count)} người cam kết giữ suất`
              : `${COUNT.format(totals.supporters_count)} người ủng hộ đã ghi nhận`}
          </p>
        ) : (
          <p className="text-sm text-muted">Số liệu sao kê công khai hiển thị khi chiến dịch mở gây quỹ.</p>
        )}
      </div>

      {totals && (
        <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4 sm:gap-6 lg:grid-cols-4 [&>*]:min-w-0">
          <div>
            <dt className="text-sm text-muted">{isBack ? "Tổng cam kết" : "Đã gây quỹ"}</dt>
            <dd className="mt-1 text-h3 font-bold text-primary tabular-nums sm:text-h2">
              {formatVnd(raisedAmount(totals, campaignType))}
            </dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">Mục tiêu {formatVnd(totals.goal_amount)}</dd>
          </div>

          <div>
            <dt className="text-sm text-muted">Tổng tiền vào tài khoản</dt>
            <dd className="mt-1 text-h3 font-bold text-fg tabular-nums sm:text-h2">{formatVnd(totals.paid_amount)}</dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {totals.other_in_amount > 0
                ? `Gồm ${formatVnd(totals.other_in_amount)} không phải tiền ủng hộ`
                : "Tiền vào đã ghi nhận trên sao kê"}
            </dd>
          </div>

          <div>
            <dt className="text-sm text-muted">Đã hoàn trả</dt>
            <dd className="mt-1 text-h3 font-bold text-fg tabular-nums sm:text-h2">
              {formatVnd(totals.refunded_amount)}
            </dd>
            <dd className="mt-1 text-sm text-muted">Tổng tiền đã hoàn trả</dd>
          </div>

          {isBack ? (
            <div>
              <dt className="text-sm text-muted">Còn phải hoàn</dt>
              <dd
                className={clsx(
                  "mt-1 text-h3 font-bold tabular-nums sm:text-h2",
                  totals.refund_owed_amount > 0 ? "text-danger" : "text-fg"
                )}
              >
                {formatVnd(totals.refund_owed_amount)}
              </dd>
              <dd className="mt-1 text-sm text-muted">
                {totals.refund_owed_amount > 0 ? "Từ cam kết quá hạn hoặc chuyển thừa" : "Không có khoản hoàn tồn đọng"}
              </dd>
            </div>
          ) : (
            <div>
              <dt className="text-sm text-muted">Chưa giải trình chi</dt>
              <dd
                className={clsx(
                  "mt-1 text-h3 font-bold tabular-nums sm:text-h2",
                  totals.unexplained_out_count > 0 ? "text-warning" : "text-fg"
                )}
              >
                {formatVnd(totals.unexplained_out_amount)}
              </dd>
              <dd className="mt-1 text-sm text-muted tabular-nums">
                {totals.unexplained_out_count > 0
                  ? `${COUNT.format(totals.unexplained_out_count)} khoản chi cần giải trình`
                  : "Mọi khoản chi đã được giải trình"}
              </dd>
            </div>
          )}
        </dl>
      )}

      <div
        role="group"
        aria-label="Lọc nhanh theo trạng thái"
        className="flex flex-wrap items-center gap-x-2 gap-y-4 border-t border-border pt-4 print:hidden"
      >
        <TagLink href={resetHref} current={!hasFilters}>
          Tất cả
        </TagLink>
        {statusOptions.map((status) => (
          <TagLink key={status} href={statusPillHref(status)} current={filters.status === status}>
            {rosterStatusLabel(isBack ? "pledge" : "donation", status)}
          </TagLink>
        ))}
      </div>
    </section>
  )
}

function SupporterRowItem({
  row,
  tierTitle,
  campaignId,
  campaignTitle,
  campaignType,
  publicStatementSlug,
}: {
  row: SupporterRosterRow
  tierTitle: ReadonlyMap<string, string>
  campaignId: string
  campaignTitle: string
  campaignType: CampaignType
  publicStatementSlug: string | null
}) {
  const isPledge = row.kind === "pledge"
  const referenceCode = row.reference_code
  const hasReceivedTransfer = row.net_received > 0 || row.received_amount > 0
  const thankAmountVnd =
    isPledge && row.is_overpaid ? Math.min(row.net_received, row.intended_amount) : row.net_received
  const canThankDonor =
    thankAmountVnd > 0 && !row.is_refund_due && (isPledge ? row.status === "paid" : row.status === "received")
  const statementVerifyHref =
    publicStatementSlug && hasReceivedTransfer && referenceCode.length > 0
      ? `/chien-dich/${encodeURIComponent(publicStatementSlug)}/sao-ke?filter=in`
      : null
  const unmatchedHref =
    row.status === "awaiting_transfer" || awaitsPayment(row.status)
      ? `/quan-ly/chien-dich/${encodeURIComponent(campaignId)}/chua-khop`
      : null
  const highlightClass = row.is_refund_due
    ? "border-l-4 border-l-danger"
    : row.is_overpaid
      ? "border-l-4 border-l-warning"
      : undefined

  return (
    <li data-supporter-row="" className={clsx("min-w-0 space-y-3 p-4 sm:p-6", highlightClass)}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <RefCode>{referenceCode}</RefCode>
          {referenceCode.length > 0 && (
            <CopyButton
              value={referenceCode}
              label="Sao chép mã"
              name={`mã đối chiếu ${referenceCode}`}
              className="min-h-11 px-3 text-sm print:hidden"
            />
          )}
          <Badge tone={statusBadgeTone(row.kind, row.status)} wrap>
            {rosterStatusLabel(row.kind, row.status)}
          </Badge>
          {row.is_overpaid && (
            <Badge tone="warning" wrap>
              Chuyển thừa {formatVnd(row.overpaid_amount)}
            </Badge>
          )}
          {row.is_refund_due && (
            <Badge tone="danger" wrap>
              Chờ hoàn {formatVnd(row.refund_owed_amount)}
            </Badge>
          )}
          {isPledge && row.status === "paid" && (
            <Badge tone={row.fulfillment_status ? FULFILLMENT_TONES[row.fulfillment_status] : "neutral"} wrap>
              {fulfillmentLabel(row.fulfillment_status)}
            </Badge>
          )}
        </div>
        <p className="text-sm text-muted tabular-nums">{formatDateTime(row.created_at)}</p>
      </div>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-fg">
        <span className="min-w-0 font-semibold break-words">{row.display_name}</span>
        {isPledge && (
          <span className="min-w-0 text-sm break-words text-muted">
            · {row.reward_tier_id ? (tierTitle.get(row.reward_tier_id) ?? "Phần thưởng") : "Không nhận quà"}
          </span>
        )}
        {row.payment_due_at && awaitsPayment(row.status) && (
          <span className="text-sm text-muted tabular-nums">
            · Hạn thanh toán: {formatDateTime(row.payment_due_at)}
          </span>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border pt-3 text-sm sm:grid-cols-4 [&>*]:min-w-0">
        <div>
          <dt className="text-muted">{isPledge ? "Cam kết" : "Dự kiến"}</dt>
          <dd className="font-medium text-fg tabular-nums">{formatVnd(row.intended_amount)}</dd>
        </div>
        <div>
          <dt className="text-muted">Đã nhận</dt>
          <dd className="font-medium text-fg tabular-nums">{formatVnd(row.received_amount)}</dd>
        </div>
        <div>
          <dt className="text-muted">Đã hoàn</dt>
          <dd className={clsx("font-medium tabular-nums", row.refunded_amount > 0 ? "text-warning" : "text-fg")}>
            {formatVnd(row.refunded_amount)}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Thực nhận</dt>
          <dd className={clsx("font-semibold tabular-nums", row.net_received > 0 ? "text-primary" : "text-fg")}>
            {formatVnd(row.net_received)}
          </dd>
        </div>
      </dl>

      {row.is_refund_due && (
        <p className="text-sm font-medium text-danger tabular-nums">
          Cần hoàn trả {formatVnd(row.refund_owed_amount)} cho người ủng hộ.
        </p>
      )}
      {!row.is_refund_due && row.is_overpaid && (
        <p className="text-sm font-medium text-warning tabular-nums">
          Đã chuyển thừa {formatVnd(row.overpaid_amount)} so với cam kết — cần hoàn lại phần thừa.
        </p>
      )}
      {!row.needs_refund_attention && isPledge && row.amount_due > 0 && (
        <p className="text-sm text-muted tabular-nums">Còn cần thanh toán {formatVnd(row.amount_due)}.</p>
      )}

      {(statementVerifyHref || unmatchedHref || canThankDonor) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-2 text-sm print:hidden">
          {canThankDonor && (
            <ThankDonorButton
              input={{
                campaignTitle,
                campaignSlug: publicStatementSlug,
                campaignType,
                campaignIsPublic: publicStatementSlug !== null,
                donorName: row.is_anonymous ? null : row.display_name,
                isAnonymous: row.is_anonymous,
                amountVnd: thankAmountVnd,
                dateIso: row.created_at,
              }}
            />
          )}
          {statementVerifyHref && (
            <Link href={statementVerifyHref} className="inline-flex min-h-11 items-center link font-medium">
              Đối chiếu sao kê
            </Link>
          )}
          {unmatchedHref && (
            <Link href={unmatchedHref} className="inline-flex min-h-11 items-center link font-medium">
              Kiểm tra giao dịch chưa khớp
            </Link>
          )}
        </div>
      )}
    </li>
  )
}
