import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { StatusBadge, TypeBadge } from "@/components/badges"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { CloseIcon, DownloadIcon } from "@/components/ui/icons"
import { PageHeader } from "@/components/ui/PageHeader"
import { RefCode } from "@/components/ui/RefCode"
import { TagLink } from "@/components/ui/Tag"
import { requireSession } from "@/lib/auth/session"
import { getCampaignById, type CampaignType } from "@/lib/campaigns"
import { formatDateTime, formatVnd } from "@/lib/format"
import { fulfillmentLabel } from "@/lib/fulfillment"
import { isUuid } from "@/lib/ids"
import { awaitsPayment } from "@/lib/pledges"
import { listCampaignTiers, sortTiers } from "@/lib/reward-tiers"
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

export const metadata: Metadata = {
  title: "Danh sách người ủng hộ",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")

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
  } catch (error) {
    if (isSessionRejected(error)) redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    throw error
  }

  const tierTitle = new Map(tiers.map((tier) => [tier.id, tier.title]))
  const statusOptions = statusesForCampaignType(campaign.type)
  const activeFilterCount = countActiveSupportersFilters(filters)
  const hasFilters = hasActiveSupportersFilters(filters)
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
  const showRefundAttention =
    Boolean(totals && totals.refund_owed_amount > 0) || pageOverpaidCount > 0 || pageRefundDueCount > 0

  return (
    <MeDetail>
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
          <a href={exportHref} download={exportFilename} className={buttonClass({ variant: "secondary", size: "sm" })}>
            <DownloadIcon aria-hidden />
            <span>{hasFilters ? "Tải CSV đang lọc" : "Tải CSV đối soát"}</span>
          </a>
        }
      >
        Tra cứu lượt {isBack ? "cam kết" : "ủng hộ"} theo mã tham chiếu <RefCode>GV…</RefCode>, trạng thái
        {isBack ? ", phần thưởng" : ""} và số tiền thực nhận sau hoàn. Danh sách và file CSV đối soát không chứa thông
        tin liên hệ cá nhân; lượt chọn ẩn danh luôn hiển thị là &ldquo;Người ủng hộ ẩn danh&rdquo;.
      </PageHeader>

      <MoneyReconciliationHeader
        campaignId={campaign.id}
        campaignType={campaign.type}
        totals={totals}
        statusOptions={statusOptions}
        filters={filters}
        hasFilters={hasFilters}
        resetHref={resetHref}
      />

      {showRefundAttention && (
        <Callout
          tone={pageRefundDueCount > 0 || (totals && totals.refund_owed_amount > 0) ? "danger" : "warning"}
          title="Có khoản chuyển thừa hoặc cam kết chờ hoàn tiền"
        >
          <p className="tabular-nums">
            {totals && totals.refund_owed_amount > 0
              ? `Tổng tiền còn phải hoàn cho người ủng hộ hiện là ${formatVnd(totals.refund_owed_amount)}. `
              : ""}
            Khi bạn đã chuyển khoản hoàn trả từ tài khoản nhận tiền, hãy vào mục giải trình khoản chi để gắn khoản hoàn
            đúng lượt ủng hộ.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <ButtonLink href={`/quan-ly/chien-dich/${campaign.id}/giai-ngan`} variant="secondary" size="sm">
              Giải trình khoản chi &amp; hoàn tiền
            </ButtonLink>
            {isBack && filters.status !== "refund_due" && (
              <Link
                href={supportersRosterHref(campaign.id, { status: "refund_due" })}
                className="inline-flex min-h-11 items-center text-sm link"
              >
                Lọc cam kết chờ hoàn tiền
              </Link>
            )}
          </div>
        </Callout>
      )}

      <form
        key={formKey}
        action={resetHref}
        method="get"
        aria-label="Lọc và tìm kiếm người ủng hộ"
        className="space-y-4 card p-4 sm:p-6"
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

      {activeFilterCount > 0 && (
        <div role="group" aria-label="Bộ lọc đang áp dụng" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
          {filters.q && (
            <TagLink
              href={supportersRosterHref(campaign.id, { ...filters, q: null, page: 1 })}
              aria-label={`Bỏ tìm kiếm ${filters.q}`}
              className="max-w-full"
            >
              <span className="min-w-0 truncate">Tìm: “{filters.q}”</span>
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
                {filters.tier === "none" ? "Không nhận quà" : (tierTitle.get(filters.tier) ?? "Phần thưởng đã chọn")}
              </span>
              <CloseIcon width={16} height={16} className="shrink-0" />
            </TagLink>
          )}
        </div>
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
                >
                  Về trang {COUNT.format(totalPages)}
                </ButtonLink>
              ) : hasFilters ? (
                <ButtonLink href={resetHref} variant="secondary">
                  Xóa bộ lọc
                </ButtonLink>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-border card">
            {rows.map((row) => (
              <SupporterRowItem key={row.id} row={row} tierTitle={tierTitle} />
            ))}
          </ul>
        )}

        {(hasPrev || hasNext) && (
          <nav
            aria-label="Phân trang danh sách người ủng hộ"
            className="flex flex-wrap items-center justify-between gap-4"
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
    </MeDetail>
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
    <section aria-labelledby="reconciliation-summary-heading" className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="reconciliation-summary-heading" className="text-h3 text-fg">
          Tổng quan đối soát tiền chiến dịch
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
        <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
          <div>
            <dt className="text-sm text-muted">{isBack ? "Tổng cam kết" : "Đã gây quỹ"}</dt>
            <dd className="mt-1 text-h2 font-bold text-primary tabular-nums">
              {formatVnd(raisedAmount(totals, campaignType))}
            </dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">Mục tiêu {formatVnd(totals.goal_amount)}</dd>
          </div>

          <div>
            <dt className="text-sm text-muted">Tổng tiền vào tài khoản</dt>
            <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">{formatVnd(totals.paid_amount)}</dd>
            <dd className="mt-1 text-sm text-muted tabular-nums">
              {totals.other_in_amount > 0
                ? `Gồm ${formatVnd(totals.other_in_amount)} không phải tiền ủng hộ`
                : "Tiền vào đã ghi nhận trên sao kê"}
            </dd>
          </div>

          <div>
            <dt className="text-sm text-muted">Đã hoàn trả</dt>
            <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">{formatVnd(totals.refunded_amount)}</dd>
            <dd className="mt-1 text-sm text-muted">Tổng khoản hoàn đã đối soát</dd>
          </div>

          {isBack ? (
            <div>
              <dt className="text-sm text-muted">Còn phải hoàn</dt>
              <dd
                className={clsx(
                  "mt-1 text-h2 font-bold tabular-nums",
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
                  "mt-1 text-h2 font-bold tabular-nums",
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
        className="flex flex-wrap items-center gap-2 border-t border-border pt-4"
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

function SupporterRowItem({ row, tierTitle }: { row: SupporterRosterRow; tierTitle: ReadonlyMap<string, string> }) {
  const isPledge = row.kind === "pledge"
  const highlightClass = row.is_refund_due
    ? "border-l-4 border-l-danger"
    : row.is_overpaid
      ? "border-l-4 border-l-warning"
      : undefined

  return (
    <li className={clsx("space-y-3 p-4 sm:p-6", highlightClass)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <RefCode>{row.reference_code}</RefCode>
          <Badge tone={statusBadgeTone(row.kind, row.status)}>{rosterStatusLabel(row.kind, row.status)}</Badge>
          {row.is_overpaid && <Badge tone="warning">Chuyển thừa {formatVnd(row.overpaid_amount)}</Badge>}
          {row.is_refund_due && <Badge tone="danger">Chờ hoàn {formatVnd(row.refund_owed_amount)}</Badge>}
          {isPledge && row.status === "paid" && (
            <Badge tone={row.fulfillment_status ? FULFILLMENT_TONES[row.fulfillment_status] : "neutral"}>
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
    </li>
  )
}
