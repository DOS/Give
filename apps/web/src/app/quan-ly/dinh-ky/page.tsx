import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { CopyButton } from "@/components/CopyButton"
import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon, ClockIcon, DownloadIcon, QrCodeIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { RefCode } from "@/components/ui/RefCode"
import { TagLink } from "@/components/ui/Tag"
import { requireSession } from "@/lib/auth/session"
import { donationStatusLabel } from "@/lib/contributions"
import { formatDate, formatVnd } from "@/lib/format"
import {
  filterActiveIcsPlans,
  scrubIcsFreeText,
  stablePlanUidDigest,
  type MonthlyPlanIcsInput,
} from "@/lib/monthly-plan-ics"
import {
  buildUpcomingReminderSchedule,
  effectiveNextPlanPeriod,
  filterAndOrderPlans,
  groupPlanMetrics,
  listMonthlyPlans,
  MONTHLY_PLANS_STATUS_FILTERS,
  MONTHLY_PLANS_STATUS_LABELS,
  monthlyPlansExportFilename,
  monthlyPlansExportHref,
  monthlyPlansHref,
  parseMonthlyPlansStatusFilter,
  PLAN_CONTRIBUTIONS_MAX_ROWS,
  publicPlanCampaignHref,
  publicPlanStatementLink,
  scanPlanContributionsBounded,
  summarizeMonthlyPlansHub,
  UPCOMING_REMINDER_WINDOW_DAYS,
  type MonthlyPlanRow,
  type MonthlyPlansStatusFilter,
  type PerPlanMetrics,
  type PlanContributionRow,
  type UpcomingReminderItem,
} from "@/lib/monthly-plans-hub"
import {
  NEW_CODE_EVERY_MONTH,
  periodLabel,
  PLAN_ANONYMITY_WARNING,
  planAmountLabel,
  planDayLabel,
  planDonationPayable,
  planEndedReasonLabel,
  vnMonthStart,
} from "@/lib/plans"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

import { MePage } from "../_components/MePage"
import { DONATION_TONES, toneOf } from "../_components/tones"
import { cancelPlan, updatePlan } from "../dong-gop/actions"
import { MonthlyPlanIcsButton, MonthlyPlansPrintButton } from "./MonthlyPlanIcsButton"

export const metadata: Metadata = {
  title: "Ủng hộ hằng tháng",
  robots: { index: false, follow: false },
}

const COUNT = new Intl.NumberFormat("vi-VN")
const DAYS = Array.from({ length: 28 }, (_, i) => i + 1)
const PLAIN_NUMBER = new Intl.NumberFormat("vi-VN")
const INLINE_HISTORY_LIMIT = 12

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/dinh-ky` (DOS/Give#1284).
 * Kept local to this route so `globals.css` and sibling pages stay untouched while
 * enforcing A4 portrait margins, crisp dark-on-white ink, full-width print flow
 * inside `MePage`, and page-break protection on headings and individual plan/history
 * rows without trapping multi-plan lists in `break-inside: avoid`.
 */
const MONTHLY_PLANS_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-monthly-plans-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-monthly-plans-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-monthly-plans-root]) > div:not(:has([data-monthly-plans-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-monthly-plans-root]) > div:has([data-monthly-plans-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-monthly-plans-root] header > p:has(> a[href='/quan-ly/dong-gop']) {",
  "    display: none !important;",
  "  }",
  "  [data-monthly-plans-root] h1,",
  "  [data-monthly-plans-root] h2,",
  "  [data-monthly-plans-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-monthly-plans-root] [data-monthly-plans-summary],",
  "  [data-monthly-plans-root] [data-upcoming-reminder-item],",
  "  [data-monthly-plans-root] [data-monthly-plan-header],",
  "  [data-monthly-plans-root] [data-plan-history-row] {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

/**
 * Donor Monthly Recurring Giving Hub (/quan-ly/dinh-ky, DOS/Give#444):
 * - Reads strictly via caller-authenticated `dbAs(session.accessToken)` under
 *   RLS with explicit `.eq("contributor_user_id", session.user.id)` and zero
 *   PII columns (ZERO `dbService()` calls).
 * - Separates active voluntary monthly intention from lifetime confirmed VND
 *   (`status === "received"` `received_amount` only).
 * - Displays an upcoming 30-day Vietnam-time reminder schedule
 *   with direct VietQR links, `?status=all|active|ended` filter tabs with
 *   clean reset pills, per-plan monthly history timelines, and inline edit/stop
 *   controls reusing `updatePlan` / `cancelPlan`.
 * - Enforces Decree 93 Art. 4.3 voluntary copy and surfaces
 *   `NEW_CODE_EVERY_MONTH` and `PLAN_ANONYMITY_WARNING` via progressive
 *   disclosure (`<details>`) so summary & upcoming VietQR reminders sit above
 *   the fold on mobile.
 */
export default async function MyMonthlyPlansPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const resolvedSearch = searchParams ? await searchParams : {}
  const statusFilter = parseMonthlyPlansStatusFilter(resolvedSearch)
  const returnPath = monthlyPlansHref(statusFilter)
  const session = await requireSession(returnPath)

  const db = dbAs(session.accessToken)
  let plans: MonthlyPlanRow[] = []
  let isPlansTruncated = false
  let contributions: PlanContributionRow[] = []
  let isHistoryTruncated = false

  try {
    const [plansResult, contributionsResult] = await Promise.all([
      listMonthlyPlans(db, session.user.id),
      scanPlanContributionsBounded(db, session.user.id),
    ])
    plans = plansResult.plans
    isPlansTruncated = plansResult.isTruncated
    contributions = contributionsResult.rows
    isHistoryTruncated = contributionsResult.isTruncated
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const now = new Date()
  const month = vnMonthStart(now)
  const summary = summarizeMonthlyPlansHub(plans, contributions)
  const metricsByPlan = groupPlanMetrics(plans, contributions, now)
  const schedule = buildUpcomingReminderSchedule(plans, contributions, now, UPCOMING_REMINDER_WINDOW_DAYS)
  const visiblePlans = filterAndOrderPlans(plans, statusFilter)

  const exportHref = monthlyPlansExportHref(statusFilter)
  const exportFilename = monthlyPlansExportFilename(statusFilter)
  const isFiltered = statusFilter !== "all"

  const filterCounts: Record<MonthlyPlansStatusFilter, number> = {
    all: summary.totalPlansCount,
    active: summary.activePlansCount,
    ended: summary.endedPlansCount,
  }

  // Strictly minimal, zero-PII, zero-raw-UUID DTO for client-side RFC 5545 `.ics` generation (DOS/Give#1667).
  const activeIcsPlans: MonthlyPlanIcsInput[] = filterActiveIcsPlans(
    plans
      .filter((plan) => plan.campaign?.status === "live")
      .map((plan) => ({
        uidDigest: stablePlanUidDigest(plan.id),
        amount: plan.amount,
        dayOfMonth: plan.day_of_month,
        status: plan.status,
        campaignTitle: scrubIcsFreeText(plan.campaign!.title),
        campaignStatus: plan.campaign!.status,
        campaignEndsAt: plan.campaign!.ends_at,
        nextPeriod: plan.next_period,
      })),
    now
  )

  return (
    <MePage section="contributions">
      <div data-monthly-plans-root className="space-y-12 print:space-y-6">
        <style data-monthly-plans-print-css>{MONTHLY_PLANS_A4_PRINT_CSS}</style>
        <PageHeader
          back={{ href: "/quan-ly/dong-gop", label: "Ủng hộ của tôi" }}
          title="Ủng hộ hằng tháng"
          actions={
            <>
              {activeIcsPlans.length > 0 && <MonthlyPlanIcsButton plans={activeIcsPlans} />}
              {plans.length > 0 && <MonthlyPlansPrintButton />}
              <a
                href={exportHref}
                download={exportFilename}
                className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
              >
                <DownloadIcon aria-hidden />
                <span>{isFiltered ? "Tải bảng đang lọc (CSV)" : "Tải bảng tổng hợp (CSV)"}</span>
              </a>
            </>
          }
        >
          <p>Theo dõi kế hoạch nhắc ủng hộ hằng tháng tự nguyện và lịch nhắc 30 ngày tới theo giờ Việt Nam.</p>
        </PageHeader>

        {(isHistoryTruncated || isPlansTruncated) && (
          <Callout tone="warning" title="Dữ liệu hiển thị đang được giới hạn">
            <p className="tabular-nums">
              {isHistoryTruncated
                ? `Tổng số tiền đã xác nhận và lịch sử từng kỳ đang tính trên ${COUNT.format(PLAN_CONTRIBUTIONS_MAX_ROWS)} lượt ủng hộ hằng tháng mới nhất. `
                : ""}
              {isPlansTruncated ? "Danh sách kế hoạch đang hiển thị tối đa 200 kế hoạch mới nhất." : ""}
            </p>
          </Callout>
        )}

        {plans.length === 0 ? (
          <>
            <EmptyState
              level={2}
              icon={<ClockIcon width={40} height={40} />}
              title="Bạn chưa có kế hoạch ủng hộ hằng tháng nào."
              action={
                <ButtonLink href="/chien-dich" className="print:hidden">
                  Khám phá chiến dịch
                </ButtonLink>
              }
            >
              Khi chọn ủng hộ hằng tháng trên một chiến dịch từ thiện đang mở, Give sẽ gửi lời nhắc kèm mã VietQR mới
              vào đúng ngày bạn chọn mỗi tháng.
            </EmptyState>
            <MonthlyPlanNotesDisclosure />
          </>
        ) : (
          <>
            <section
              data-monthly-plans-summary
              aria-labelledby="plans-summary-heading"
              className="min-w-0 space-y-4 card p-4 sm:p-6"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <h2 id="plans-summary-heading" className="text-h3 text-fg">
                    Tổng quan ủng hộ hằng tháng
                  </h2>
                  <InfoTip label="Giải thích nguyên tắc ủng hộ hằng tháng tự nguyện" variant="info">
                    Mọi khoản chuyển khoản đều do bạn chủ động thực hiện mỗi tháng; nếu một tháng bạn không chuyển khoản
                    thì hoàn toàn không phát sinh nghĩa vụ nào.
                  </InfoTip>
                </div>
                <p className="text-sm text-muted tabular-nums">
                  {COUNT.format(summary.lifetimeIssuedCount)} kỳ đã tạo mã
                </p>
              </div>

              <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-3 [&>*]:min-w-0">
                <div>
                  <dt className="text-sm text-muted">Dự định hằng tháng đang bật</dt>
                  <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">
                    {formatVnd(summary.activeMonthlyIntentionVnd)}
                  </dd>
                  <dd className="mt-1 text-sm text-muted tabular-nums">
                    {COUNT.format(summary.activePlansCount)} kế hoạch đang nhắc · Hoàn toàn tự nguyện
                  </dd>
                </div>

                <div>
                  <dt className="text-sm text-muted">Tổng đã xác nhận qua kế hoạch</dt>
                  <dd className="mt-1 text-h2 font-bold text-primary tabular-nums">
                    {formatVnd(summary.lifetimeConfirmedVnd)}
                  </dd>
                  <dd className="mt-1 text-sm text-muted tabular-nums">
                    {COUNT.format(summary.lifetimeConfirmedCount)} kỳ đã khớp sao kê ngân hàng
                  </dd>
                </div>

                <div>
                  <dt className="text-sm text-muted">Kế hoạch đã dừng</dt>
                  <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">
                    {COUNT.format(summary.endedPlansCount)}
                  </dd>
                  <dd className="mt-1 text-sm text-muted tabular-nums">
                    Tổng {COUNT.format(summary.totalPlansCount)} kế hoạch đã đăng ký
                  </dd>
                </div>
              </dl>
            </section>

            <UpcomingScheduleSection items={schedule} />

            <MonthlyPlanNotesDisclosure />

            <section aria-labelledby="plans-list-heading" className="min-w-0 space-y-6">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                <h2 id="plans-list-heading" className="text-h2">
                  Danh sách kế hoạch &amp; lịch sử từng kỳ
                </h2>
                {isFiltered && (
                  <Link
                    href={monthlyPlansHref("all")}
                    className="inline-flex min-h-11 items-center text-sm link print:hidden"
                  >
                    Xem tất cả
                  </Link>
                )}
              </div>

              <nav
                aria-label="Lọc kế hoạch hằng tháng theo trạng thái"
                className="flex flex-wrap items-center gap-x-2 gap-y-4 print:hidden"
              >
                {MONTHLY_PLANS_STATUS_FILTERS.map((status) => (
                  <TagLink key={status} href={monthlyPlansHref(status)} current={statusFilter === status}>
                    <span>{MONTHLY_PLANS_STATUS_LABELS[status]}</span>
                    <span className="tabular-nums">({COUNT.format(filterCounts[status])})</span>
                  </TagLink>
                ))}
              </nav>

              {visiblePlans.length === 0 ? (
                <EmptyState
                  level={3}
                  title={`Không có kế hoạch nào ở mục “${MONTHLY_PLANS_STATUS_LABELS[statusFilter]}”.`}
                  action={
                    <ButtonLink href={monthlyPlansHref("all")} variant="secondary" className="print:hidden">
                      Xem tất cả kế hoạch
                    </ButtonLink>
                  }
                />
              ) : (
                <ul className="divide-y divide-border card">
                  {visiblePlans.map((plan) => (
                    <PlanHubItem
                      key={plan.id}
                      plan={plan}
                      metrics={
                        metricsByPlan.get(plan.id) ?? {
                          planId: plan.id,
                          confirmedVnd: 0,
                          confirmedCount: 0,
                          totalIssuedCount: 0,
                          history: [],
                          currentDonation: null,
                        }
                      }
                      month={month}
                      now={now}
                    />
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </MePage>
  )
}

function MonthlyPlanNotesDisclosure() {
  return (
    <details data-monthly-plan-notes-disclosure className="group/plan-notes min-w-0 card px-4 py-1 sm:px-6">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span>Lưu ý về mã ủng hộ mỗi tháng &amp; ẩn danh</span>
        <ChevronDownIcon
          width={16}
          height={16}
          aria-hidden
          className="shrink-0 text-muted transition-transform duration-150 group-open/plan-notes:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="space-y-2 border-t border-border pt-3 pb-4 text-sm text-muted">
        <p className="max-w-[68ch]">{NEW_CODE_EVERY_MONTH}</p>
        <p className="max-w-[68ch]">{PLAN_ANONYMITY_WARNING}</p>
      </div>
    </details>
  )
}

function UpcomingScheduleSection({ items }: { items: readonly UpcomingReminderItem[] }) {
  return (
    <section aria-labelledby="upcoming-reminders-heading" className="min-w-0 space-y-4">
      <div>
        <h2 id="upcoming-reminders-heading" className="text-h2">
          Lịch nhắc 30 ngày tới
        </h2>
        <p className="mt-1 max-w-[68ch] text-sm text-muted">
          Tính theo giờ Việt Nam, tự động điều chỉnh theo ngày cuối tháng ngắn và ngày kết thúc chiến dịch.
        </p>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-muted">Không có lịch nhắc hay mã chờ chuyển khoản nào trong 30 ngày tới.</p>
      ) : (
        <ul className="divide-y divide-border card">
          {items.map((item) => {
            const trimmedRefCode = item.referenceCode?.trim() ?? ""
            const scheduleVietQrHref =
              item.kind === "payable_now" && item.vietQrHref && trimmedRefCode.length > 0
                ? `/donations/${encodeURIComponent(trimmedRefCode)}`
                : null
            return (
              <li
                key={`${item.kind}:${item.planId}:${item.period}`}
                data-upcoming-reminder-item
                className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-6"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {item.kind === "payable_now" ? (
                      <Badge tone="warning" wrap>
                        Sẵn sàng chuyển khoản
                      </Badge>
                    ) : (
                      <Badge tone="info" wrap>
                        {item.daysUntil === 0 ? "Dự kiến hôm nay" : `Còn ${COUNT.format(item.daysUntil)} ngày`}
                      </Badge>
                    )}
                    <span className="text-sm text-muted tabular-nums">
                      Tháng {item.periodLabel} · Ngày {item.scheduledDateLabel}
                    </span>
                  </div>

                  {item.campaignHref ? (
                    <Link
                      href={item.campaignHref}
                      className="block text-h3 break-words text-fg hover:text-primary hover:underline"
                    >
                      {item.campaignTitle}
                    </Link>
                  ) : (
                    <p className="text-h3 break-words text-fg">{item.campaignTitle}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-fg tabular-nums">
                    <span className="font-semibold">{formatVnd(item.amount)}</span>
                    {item.kind === "payable_now" ? (
                      <>
                        {trimmedRefCode.length > 0 && (
                          <>
                            <span className="text-muted">· Mã kỳ này:</span>
                            <RefCode>{trimmedRefCode}</RefCode>
                            <CopyButton
                              value={trimmedRefCode}
                              name={`mã ủng hộ ${trimmedRefCode}`}
                              className="min-h-11 print:hidden"
                            />
                          </>
                        )}
                        {item.qrUntilIso && (
                          <span className="text-muted">· Mã QR hiển thị đến {formatDate(item.qrUntilIso)}</span>
                        )}
                      </>
                    ) : (
                      <span className="text-muted">· Give sẽ tạo mã ủng hộ mới và gửi lời nhắc vào ngày này.</span>
                    )}
                  </div>
                </div>

                {scheduleVietQrHref && (
                  <ButtonLink href={scheduleVietQrHref} className="shrink-0 print:hidden">
                    <QrCodeIcon aria-hidden />
                    <span>Mở mã VietQR</span>
                  </ButtonLink>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function PlanHubItem({
  plan,
  metrics,
  month,
  now,
}: {
  plan: MonthlyPlanRow
  metrics: PerPlanMetrics
  month: string
  now: Date
}) {
  const active = plan.status === "active"
  const current = metrics.currentDonation
  const payable =
    active &&
    current !== null &&
    plan.campaign !== null &&
    planDonationPayable({ status: current.status, plan_period: current.plan_period, campaign: plan.campaign }, now)

  const appliesThisMonth = active && current === null && effectiveNextPlanPeriod(plan.next_period, month) === month
  const campaignHref = publicPlanCampaignHref(plan.campaign)
  const statementHref = publicPlanStatementLink(plan.campaign)

  const recentHistory = metrics.history.slice(0, INLINE_HISTORY_LIMIT)
  const olderHistory = metrics.history.slice(INLINE_HISTORY_LIMIT)
  const currentCode = current?.reference_code.trim() ?? ""

  return (
    <li data-monthly-plan-item className="space-y-5 p-4 sm:p-6">
      <div data-monthly-plan-header className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <Badge tone={active ? "brand" : "neutral"} wrap>
              {active ? "Đang nhắc hằng tháng" : "Đã dừng"}
            </Badge>
            {!active && (
              <span className="text-sm text-muted">
                {planEndedReasonLabel(plan.ended_reason)}
                {plan.ended_at && ` · ${formatDate(plan.ended_at)}`}
              </span>
            )}
          </div>

          {plan.campaign ? (
            campaignHref ? (
              <Link
                href={campaignHref}
                className="block text-h3 break-words text-fg hover:text-primary hover:underline"
              >
                {plan.campaign.title}
              </Link>
            ) : (
              <p className="text-h3 break-words text-fg">{plan.campaign.title}</p>
            )
          ) : (
            <p className="text-h3 text-muted">Chiến dịch không còn công khai</p>
          )}

          <p className="text-fg tabular-nums">
            {planAmountLabel(plan.amount)} · {planDayLabel(plan.day_of_month)}
            {plan.campaign?.ends_at && (
              <span className="text-muted"> · Chiến dịch kết thúc {formatDate(plan.campaign.ends_at)}</span>
            )}
          </p>

          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted tabular-nums">
            <span>
              Đã xác nhận: <strong className="font-semibold text-primary">{formatVnd(metrics.confirmedVnd)}</strong> (
              {COUNT.format(metrics.confirmedCount)}/{COUNT.format(metrics.totalIssuedCount)} kỳ đã tạo)
            </span>
            {statementHref && (
              <Link href={statementHref} className="link print:hidden">
                Sao kê công khai
              </Link>
            )}
          </p>

          {active && <CurrentMonthStatus plan={plan} month={month} current={current} payable={payable} />}
        </div>

        {payable && current && currentCode.length > 0 && (
          <ButtonLink href={`/donations/${encodeURIComponent(currentCode)}`} className="shrink-0 print:hidden">
            Chuyển khoản tháng này
          </ButtonLink>
        )}
      </div>

      {active && (
        <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-start print:hidden">
          <details className="min-w-0 flex-1">
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-primary">
              Sửa số tiền hoặc ngày
            </summary>
            <ActionForm action={updatePlan.bind(null, plan.id)} className="mt-3 max-w-md space-y-4">
              <Field htmlFor={`hub-plan-amount-${plan.id}`} label="Số tiền mỗi tháng (đồng)">
                <input
                  id={`hub-plan-amount-${plan.id}`}
                  name="amount"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  defaultValue={PLAIN_NUMBER.format(plan.amount)}
                  className="field font-semibold tabular-nums"
                />
              </Field>
              <Field htmlFor={`hub-plan-day-${plan.id}`} label="Ngày nhắc hằng tháng">
                <select
                  id={`hub-plan-day-${plan.id}`}
                  name="day_of_month"
                  defaultValue={String(Math.min(28, plan.day_of_month))}
                  className="field"
                >
                  {DAYS.map((day) => (
                    <option key={day} value={day}>
                      Ngày {day}
                    </option>
                  ))}
                </select>
              </Field>
              <p className="hint">
                {appliesThisMonth
                  ? "Áp dụng từ mã ủng hộ tháng này."
                  : "Áp dụng từ tháng sau; mã ủng hộ tháng này giữ nguyên số tiền."}
              </p>
              <SubmitButton className={buttonClass({ variant: "secondary" })}>Lưu thay đổi</SubmitButton>
            </ActionForm>
          </details>

          <ActionForm
            action={cancelPlan.bind(null, plan.id)}
            confirm="Dừng ủng hộ hằng tháng cho chiến dịch này? Give sẽ không nhắc và không tạo mã mới nữa. Mã ủng hộ đã có của tháng này vẫn dùng được."
            className="shrink-0 sm:max-w-64"
          >
            <SubmitButton className={buttonClass({ variant: "secondary" })}>Dừng ủng hộ hằng tháng</SubmitButton>
            <p className="hint">Mã ủng hộ đã có của tháng này vẫn dùng được.</p>
          </ActionForm>
        </div>
      )}

      <div className="space-y-3 border-t border-border pt-4">
        <h3 className="text-sm font-semibold text-fg">Lịch sử từng kỳ</h3>
        {metrics.history.length === 0 ? (
          <p className="text-sm text-muted">Chưa có kỳ ủng hộ nào được tạo cho kế hoạch này.</p>
        ) : (
          <>
            <ol className="divide-y divide-border">
              {recentHistory.map((row) => (
                <HistoryRow key={row.id} row={row} plan={plan} now={now} />
              ))}
            </ol>
            {olderHistory.length > 0 && (
              <div>
                <details className="peer">
                  <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-primary print:hidden">
                    Xem thêm {COUNT.format(olderHistory.length)} kỳ trước đó
                  </summary>
                  <ol className="mt-2 divide-y divide-border border-t border-border">
                    {olderHistory.map((row) => (
                      <HistoryRow key={row.id} row={row} plan={plan} now={now} />
                    ))}
                  </ol>
                </details>
                <p
                  data-older-history-print-note
                  className="hidden text-sm text-muted tabular-nums print:block print:peer-open:hidden"
                >
                  Còn {COUNT.format(olderHistory.length)} kỳ trước đó (mở danh sách trên give.vn/quan-ly/dinh-ky để xem
                  hoặc in đầy đủ).
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  )
}

function CurrentMonthStatus({
  plan,
  month,
  current,
  payable,
}: {
  plan: MonthlyPlanRow
  month: string
  current: PlanContributionRow | null
  payable: boolean
}) {
  if (!current) {
    const next = effectiveNextPlanPeriod(plan.next_period, month)
    return (
      <p className="text-sm text-muted">
        {`Mã ủng hộ tháng ${periodLabel(next)} sẽ có vào ngày ${plan.day_of_month}/${periodLabel(next)}.`}
      </p>
    )
  }
  const monthLabel = periodLabel(month)
  const trimmedCode = current.reference_code.trim()
  const donationHref = trimmedCode.length > 0 ? `/donations/${encodeURIComponent(trimmedCode)}` : null
  return (
    <div data-current-month-status className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted">
      <span>Tháng {monthLabel}:</span>
      {current.status === "received" ? (
        <span className="text-fg tabular-nums">Đã nhận {formatVnd(current.received_amount)}. Cảm ơn bạn!</span>
      ) : payable ? (
        <>
          <span className="text-fg tabular-nums">
            Chờ chuyển khoản {formatVnd(current.intended_amount)}
            {trimmedCode.length > 0 && (
              <>
                , mã <RefCode>{trimmedCode}</RefCode>
              </>
            )}
          </span>
          {trimmedCode.length > 0 && (
            <CopyButton
              value={trimmedCode}
              name={`mã ủng hộ tháng ${monthLabel} ${trimmedCode}`}
              className="min-h-11 px-3 text-sm print:hidden"
            />
          )}
        </>
      ) : (
        <>
          <Badge tone={toneOf(DONATION_TONES, current.status)} wrap>
            {current.status === "awaiting_transfer"
              ? "Chiến dịch hiện không nhận chuyển khoản"
              : donationStatusLabel(current.status)}
          </Badge>
          {donationHref && (
            <Link href={donationHref} className="link print:hidden">
              Xem trạng thái
            </Link>
          )}
        </>
      )}
    </div>
  )
}

function HistoryRow({ row, plan, now }: { row: PlanContributionRow; plan: MonthlyPlanRow; now: Date }) {
  const rowPayable =
    plan.campaign !== null &&
    planDonationPayable({ status: row.status, plan_period: row.plan_period, campaign: plan.campaign }, now)
  const isReceived = row.status === "received"
  const trimmedCode = row.reference_code.trim()
  const donationHref = trimmedCode.length > 0 ? `/donations/${encodeURIComponent(trimmedCode)}` : null
  const statementHref =
    isReceived && trimmedCode ? publicPlanStatementLink(row.campaign ?? plan.campaign, undefined, trimmedCode) : ""

  return (
    <li
      data-plan-history-row
      className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-semibold text-fg tabular-nums">
            {row.plan_period ? `Tháng ${periodLabel(row.plan_period)}` : formatDate(row.created_at)}
          </span>
          <Badge tone={toneOf(DONATION_TONES, row.status)} wrap>
            {donationStatusLabel(row.status)}
          </Badge>
          {trimmedCode.length > 0 && (
            <>
              <RefCode>{trimmedCode}</RefCode>
              <CopyButton value={trimmedCode} name={`mã ủng hộ ${trimmedCode}`} className="min-h-11 print:hidden" />
            </>
          )}
          {row.is_anonymous && <span className="text-muted">· Ẩn danh</span>}
        </div>
        <p className="text-muted tabular-nums">
          {isReceived
            ? `Đã nhận ${formatVnd(row.received_amount)}`
            : rowPayable
              ? `Dự định ${formatVnd(row.intended_amount)} · Bạn có thể chuyển khoản bằng mã này hoặc bỏ qua kỳ này`
              : row.status === "expired"
                ? `Dự định ${formatVnd(row.intended_amount)} · Kỳ này không ghi nhận chuyển khoản (hoàn toàn tự nguyện)`
                : `Dự định ${formatVnd(row.intended_amount)} · Hoàn toàn tự nguyện`}
          {` · Tạo ngày ${formatDate(row.created_at)}`}
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 print:hidden">
        {statementHref && (
          <Link href={statementHref} className="inline-flex min-h-11 shrink-0 items-center link font-medium">
            Đối chiếu sao kê
          </Link>
        )}
        {donationHref && (
          <Link href={donationHref} className="inline-flex min-h-11 shrink-0 items-center link font-medium">
            {isReceived ? "Xem biên nhận" : rowPayable ? "Mở mã VietQR" : "Xem chi tiết"}
          </Link>
        )}
      </div>
    </li>
  )
}
