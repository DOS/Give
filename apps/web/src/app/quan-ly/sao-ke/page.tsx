import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { ChevronDownIcon, CloseIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { TagLink } from "@/components/ui/Tag"
import { requireSession } from "@/lib/auth/session"
import { isStaff } from "@/lib/campaigns"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import {
  ACCOUNT_FRESHNESS_LABELS,
  BATCH_STATE_FILTERS,
  BATCH_STATE_LABELS,
  classifyBatchState,
  computeAccountFreshness,
  countActiveStatementHubFilters,
  filterStatementBatches,
  hasActiveStatementHubFilters,
  listHubBatches,
  parseStatementHubFilters,
  statementHubHref,
  type AccountFreshnessItem,
  type AccountFreshnessStatus,
  type StatementHubFilters,
  type StatementHubFreshnessSummary,
} from "@/lib/statement-batches-workbench"
import {
  accountLabel,
  accountLabels,
  countWaitingRows,
  getReviewSettings,
  listUploadAccounts,
  MAX_UPLOAD_BYTES,
} from "@/lib/statement-import"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"
import { statementParsers } from "@/server/statement-parsers"

import { MeDetail } from "../_components/MePage"
import { Panel } from "../_components/Panel"

import { uploadStatement } from "./actions"
import { BankStatementExportGuide } from "./BankStatementExportGuide"
import { PrintStatementsButton } from "./PrintStatementsButton"
import { ReceiptForgeryVerifier } from "./ReceiptForgeryVerifier"
import { UploadForm, type UploadChoice } from "./UploadForm"

export const metadata: Metadata = { title: "Tải sao kê", robots: { index: false, follow: false } }

// The upload action processes the file inline; this stays below the inbound
// reprocess grace period (src/server/inbound REPROCESS_GRACE_MS).
export const maxDuration = 60

const COUNT = new Intl.NumberFormat("vi-VN")
const MAX_FRESHNESS_CARDS = 12

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/sao-ke`
 * (DOS/Give#1313). Kept static and local inside `[data-statement-hub-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `PageHeader` back link,
 * upload form, bank export guide, forgery verifier, and filter chrome in print,
 * lets the recent-batches table overflow visibly with repeating `thead`/`tfoot`,
 * and protects headings, freshness cards, and individual rows from mid-page splits.
 */
const STATEMENT_HUB_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-statement-hub-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-statement-hub-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  '  [data-statement-hub-root] > header > p:has(> a[href^="/quan-ly/"]) {',
  "    display: none !important;",
  "  }",
  "  [data-statement-hub-root] form,",
  "  [data-statement-hub-root] #upload,",
  "  [data-statement-hub-root] #verify-receipt,",
  "  [data-statement-hub-root] [data-bank-export-guide],",
  "  [data-statement-hub-root] [data-batches-filter-disclosure] {",
  "    display: none !important;",
  "  }",
  "  [data-statement-hub-root] .overflow-x-auto,",
  '  [data-statement-hub-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-statement-hub-root] [data-freshness-strip],",
  "  [data-statement-hub-root] ul,",
  "  [data-statement-hub-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-statement-hub-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-statement-hub-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-statement-hub-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-statement-hub-root] h1,",
  "  [data-statement-hub-root] h2,",
  "  [data-statement-hub-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-statement-hub-root] [data-freshness-account],",
  "  [data-statement-hub-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

const FRESHNESS_TONES: Record<AccountFreshnessStatus, BadgeTone> = {
  fresh: "brand",
  aging: "warning",
  stale: "danger",
  never: "neutral",
  outside_window: "neutral",
}

export default async function StatementsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const filters = parseStatementHubFilters(searchParams ? await searchParams : {})
  const returnPath = statementHubHref(filters)
  const session = await requireSession(returnPath)
  const db = dbAs(session.accessToken)

  let staff: boolean
  let accounts
  let hubBatches
  let reviewSettings
  let waiting
  let labels
  try {
    staff = await isStaff(db, FINANCE_ROLES)
    ;[accounts, hubBatches, reviewSettings] = await Promise.all([
      listUploadAccounts(db, session.user.id, staff),
      listHubBatches(db, { accountId: filters.account }),
      getReviewSettings(db),
    ])
    ;[waiting, labels] = await Promise.all([
      countWaitingRows(
        db,
        hubBatches.batches.map((b) => b.id)
      ),
      accountLabels(
        db,
        hubBatches.batches.map((b) => b.receiving_account_id)
      ),
    ])
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const { recentBatches, batches, isWindowCapped, windowLimit } = hubBatches

  const allAccountLabels = new Map<string, string>(labels)
  for (const account of accounts) {
    if (!allAccountLabels.has(account.id)) {
      allAccountLabels.set(account.id, accountLabel(account))
    }
  }

  // Always compute freshness from the global recent window (independent of `?account=`)
  // and pass `isWindowCapped` so accounts outside a saturated 50-batch window are
  // honestly labeled instead of falsely shown as "Chưa tải sao kê" / "0 dòng".
  const freshness = computeAccountFreshness({
    accounts,
    batches: recentBatches,
    waitingCounts: waiting,
    viewerId: session.user.id,
    isWindowCapped,
    windowLimit,
  })

  const filteredBatches = filterStatementBatches(batches, waiting, filters)
  const hasFilters = hasActiveStatementHubFilters(filters)
  const activeFilterCount = countActiveStatementHubFilters(filters)
  const resetHref = statementHubHref()

  const stateCounts: Record<Exclude<StatementHubFilters["state"], "all">, number> = {
    waiting: 0,
    imported: 0,
    processing: 0,
  }
  const accountScopedBatches =
    filters.account !== null ? batches.filter((b) => b.receiving_account_id.toLowerCase() === filters.account) : batches
  for (const batch of accountScopedBatches) {
    const state = classifyBatchState(batch, waiting.get(batch.id) ?? 0)
    stateCounts[state] += 1
  }

  const filterAccountOptions = [...allAccountLabels.entries()]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "vi"))

  const selectedAccountLabel = filters.account
    ? (allAccountLabels.get(filters.account) ??
      [...allAccountLabels.entries()].find(([id]) => id.toLowerCase() === filters.account)?.[1] ??
      "Tài khoản đã chọn")
    : null

  const choices: UploadChoice[] = accounts.map((account) => {
    const channelSuffix = account.channel === "tingee" ? " · Tự động <60 giây" : ""
    const ownerSuffix = account.owner_user_id === session.user.id ? "" : " (của người tổ chức khác)"
    return {
      id: account.id,
      bankBin: account.bank_bin ?? null,
      channel: account.channel,
      label: `${accountLabel(account)}${channelSuffix}${ownerSuffix}`,
      parsers: account.bank_bin
        ? statementParsers.forBank(account.bank_bin).map((p) => ({ name: p.name, label: p.label }))
        : [],
    }
  })

  const formKey = [filters.account ?? "", filters.state].join("\0")
  const collapseBatchFilters = batches.length <= 3 && !hasFilters
  const ownBankBins = accounts
    .filter((account) => account.owner_user_id === session.user.id)
    .map((account) => account.bank_bin)
    .filter((bin): bin is string => Boolean(bin))

  const batchFilterControls = (
    <>
      <div
        role="group"
        aria-label="Lọc nhanh theo trạng thái"
        className="flex flex-wrap items-center gap-2 print:hidden"
      >
        <TagLink href={resetHref} current={!hasFilters}>
          Tất cả ({COUNT.format(recentBatches.length)})
        </TagLink>
        {(["waiting", "imported", "processing"] as const).map((state) => {
          const active = filters.state === state
          const href = active
            ? statementHubHref({ account: filters.account, state: "all" })
            : statementHubHref({ account: filters.account, state })
          return (
            <TagLink key={state} href={href} current={active}>
              {BATCH_STATE_LABELS[state]} ({COUNT.format(stateCounts[state])})
            </TagLink>
          )
        })}
      </div>

      <form
        key={formKey}
        action={resetHref}
        method="get"
        aria-label="Lọc danh sách các lần tải sao kê"
        className="grid gap-4 card p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3 print:hidden [&>*]:min-w-0"
      >
        <div>
          <label htmlFor="hub-filter-account" className="label">
            Tài khoản nhận
          </label>
          <select id="hub-filter-account" name="account" className="field" defaultValue={filters.account ?? ""}>
            <option value="">Tất cả tài khoản</option>
            {filterAccountOptions.map((option) => (
              <option key={option.id} value={option.id.toLowerCase()}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="hub-filter-state" className="label">
            Trạng thái xử lý
          </label>
          <select id="hub-filter-state" name="state" className="field" defaultValue={filters.state}>
            {BATCH_STATE_FILTERS.map((state) => (
              <option key={state} value={state}>
                {BATCH_STATE_LABELS[state]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-end gap-3 sm:col-span-2 lg:col-span-1">
          <button type="submit" className={buttonClass({ variant: "secondary", size: "md" })}>
            Áp dụng bộ lọc
          </button>
          {hasFilters && (
            <Link href={resetHref} className="inline-flex min-h-11 items-center text-sm link">
              Xóa bộ lọc
            </Link>
          )}
        </div>
      </form>

      {activeFilterCount > 0 && (
        <div
          role="group"
          aria-label="Bộ lọc đang áp dụng"
          className="flex flex-wrap items-center gap-2 text-sm print:hidden"
        >
          <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
          {filters.account !== null && (
            <TagLink
              href={statementHubHref({ account: null, state: filters.state })}
              aria-label={`Bỏ lọc tài khoản ${selectedAccountLabel ?? ""}`}
              className="max-w-full"
            >
              <span className="min-w-0 truncate">Tài khoản: {selectedAccountLabel}</span>
              <CloseIcon width={16} height={16} className="shrink-0" />
            </TagLink>
          )}
          {filters.state !== "all" && (
            <TagLink
              href={statementHubHref({ account: filters.account, state: "all" })}
              aria-label={`Bỏ lọc trạng thái ${BATCH_STATE_LABELS[filters.state]}`}
              className="max-w-full"
            >
              <span className="min-w-0 truncate">Trạng thái: {BATCH_STATE_LABELS[filters.state]}</span>
              <CloseIcon width={16} height={16} className="shrink-0" />
            </TagLink>
          )}
          <Link href={resetHref} className="inline-flex min-h-11 items-center link">
            Xóa tất cả
          </Link>
        </div>
      )}
    </>
  )

  return (
    <MeDetail>
      <div data-statement-hub-root="" className="min-w-0 space-y-12 print:space-y-6">
        <style data-statement-hub-print-css="">{STATEMENT_HUB_A4_PRINT_CSS}</style>
        <PageHeader
          back={{ href: "/quan-ly/tai-khoan", label: "Tài khoản nhận tiền" }}
          title="Tải sao kê ngân hàng"
          actions={<PrintStatementsButton />}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span>Tự động nhận diện sao kê ngân hàng Việt Nam, ghi giao dịch và khớp mã ủng hộ.</span>
            <InfoTip label="Cách Give đối soát dòng sao kê và xử lý dòng chưa khớp" variant="info">
              Dòng nào Give chưa chắc (có thể trùng với lần tải trước, số dư không liền mạch) sẽ chờ nhân viên tài chính
              xem, không bao giờ bị bỏ qua. Tiền vào không có mã ủng hộ được ghi là &quot;chưa khớp&quot;; bạn khớp tay
              ở trang quản lý chiến dịch.
            </InfoTip>
          </div>
        </PageHeader>

        {freshness.verifiedAccountCount > 0 && (
          <AccountFreshnessStrip summary={freshness} filters={filters} resetHref={resetHref} />
        )}

        <Panel
          id="upload"
          title="Tải sao kê mới"
          className="print:hidden"
          action={
            <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 items-center text-sm link">
              Kiểm thử file sao kê cục bộ trước khi tải →
            </Link>
          }
        >
          {choices.length === 0 ? (
            <EmptyState
              title="Bạn chưa có tài khoản nhận nào hỗ trợ tải sao kê."
              action={<ButtonLink href="/quan-ly/tai-khoan">Khai báo tài khoản</ButtonLink>}
            />
          ) : (
            <>
              {/* Only the account's owner uploads as the organizer; staff uploads to others' accounts are not reviewed. */}
              {reviewSettings !== null && accounts.some((account) => account.owner_user_id === session.user.id) && (
                <div className="mb-4 flex flex-wrap items-center gap-1.5 text-sm text-muted">
                  <span>
                    Ngưỡng duyệt tài chính: từ{" "}
                    <span className="font-semibold text-fg tabular-nums">{formatVnd(reviewSettings.thresholdVnd)}</span>
                    /giao dịch hoặc{" "}
                    <span className="font-semibold text-fg tabular-nums">
                      {formatVnd(reviewSettings.dailyLimitVnd)}
                    </span>
                    /ngày chờ đối chiếu.
                  </span>
                  <InfoTip label="Quy tắc đội tài chính đối chiếu sao kê của người tổ chức" variant="info">
                    Với tài khoản của bạn, các giao dịch sau chỉ được ghi khi đội tài chính của Give đã đối chiếu với
                    ngân hàng: mọi dòng khi chiến dịch chưa có lần tải nào được duyệt, và mọi giao dịch từ{" "}
                    <span className="font-semibold text-fg tabular-nums">{formatVnd(reviewSettings.thresholdVnd)}</span>{" "}
                    trở lên, và mọi giao dịch trong ngày khi tổng các giao dịch tự ghi của chiến dịch trong ngày đó chạm{" "}
                    <span className="font-semibold text-fg tabular-nums">
                      {formatVnd(reviewSettings.dailyLimitVnd)}
                    </span>
                    .
                  </InfoTip>
                </div>
              )}
              <UploadForm action={uploadStatement} accounts={choices} maxBytes={MAX_UPLOAD_BYTES} />
            </>
          )}
        </Panel>

        <div className="print:hidden">
          <BankStatementExportGuide linkedBankBins={ownBankBins} defaultOpen={batches.length === 0} />
        </div>

        <section
          id="verify-receipt"
          aria-label="Kiểm tra thêm ảnh chứng từ / biên lai"
          className="min-w-0 scroll-mt-24 border-t border-border pt-6 print:hidden"
        >
          <details className="group/verify" data-verify-receipt-disclosure>
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span>Kiểm tra thêm ảnh chứng từ / biên lai</span>
                <Badge tone="neutral" wrap>
                  Tùy chọn
                </Badge>
              </span>
              <ChevronDownIcon
                width={16}
                height={16}
                className="shrink-0 text-muted transition-transform duration-150 group-open/verify:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="mt-4">
              <ReceiptForgeryVerifier accounts={choices.map(({ id, label, channel }) => ({ id, label, channel }))} />
            </div>
          </details>
        </section>

        <section aria-labelledby="batches-heading" className="min-w-0 border-t border-border pt-8">
          <div className="mb-6 flex min-w-0 flex-wrap items-center justify-between gap-3">
            <h2 id="batches-heading" className="flex min-w-0 flex-wrap items-center gap-3 text-h2">
              Các lần tải gần đây
              <Badge
                tone={hasFilters ? "brand" : "neutral"}
                wrap={hasFilters && filters.account !== null && isWindowCapped}
              >
                {hasFilters
                  ? filters.account !== null && isWindowCapped
                    ? `${COUNT.format(filteredBatches.length)} lần tải`
                    : `${COUNT.format(filteredBatches.length)} / ${COUNT.format(recentBatches.length)}`
                  : COUNT.format(recentBatches.length)}
              </Badge>
            </h2>
          </div>

          {(batches.length > 0 || hasFilters) &&
            (collapseBatchFilters ? (
              <details className="group/filters mb-4 print:hidden" data-batches-filter-disclosure>
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-muted transition-colors duration-150 hover:text-fg motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                  <span>Lọc lịch sử tải sao kê</span>
                  <ChevronDownIcon
                    width={16}
                    height={16}
                    className="shrink-0 text-muted transition-transform duration-150 group-open/filters:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <div className="mt-4 space-y-4">{batchFilterControls}</div>
              </details>
            ) : (
              <div className="mb-6 space-y-4 print:hidden">{batchFilterControls}</div>
            ))}

          {hasFilters && (
            <p data-statement-hub-print-filters="" className="mb-4 hidden text-sm text-muted print:block">
              Bộ lọc đang áp dụng:{" "}
              {[
                filters.account !== null ? `Tài khoản: ${selectedAccountLabel}` : null,
                filters.state !== "all" ? `Trạng thái: ${BATCH_STATE_LABELS[filters.state]}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}

          {batches.length === 0 ? (
            <EmptyState title="Chưa có sao kê nào được tải lên." />
          ) : filteredBatches.length === 0 ? (
            <EmptyState
              title="Không có lần tải sao kê nào khớp bộ lọc hiện tại."
              action={
                <ButtonLink href={resetHref} variant="secondary" className="print:hidden">
                  Xóa bộ lọc
                </ButtonLink>
              }
            />
          ) : (
            <Table
              regionLabel="Bảng các lần tải sao kê ngân hàng"
              wrapperClassName="card"
              scrollHint
              className="min-w-[44rem]"
            >
              <TableHeader>
                <TableRow className="hover:bg-surface">
                  <TableHead>Lần</TableHead>
                  <TableHead>Tài khoản</TableHead>
                  <TableHead>Khoảng thời gian</TableHead>
                  <TableHead numeric>Số dòng</TableHead>
                  <TableHead>Tải lúc</TableHead>
                  <TableHead>Trạng thái</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredBatches.map((batch) => {
                  const left = waiting.get(batch.id) ?? 0
                  return (
                    <TableRow key={batch.id}>
                      <TableCell>
                        <Link
                          href={`/quan-ly/sao-ke/${batch.id}`}
                          className="inline-flex min-h-11 items-center link tabular-nums"
                        >
                          #{batch.batch_no}
                        </Link>
                      </TableCell>
                      <TableCell>{allAccountLabels.get(batch.receiving_account_id) ?? "Tài khoản khác"}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {batch.period_from || batch.period_to
                          ? `${formatDate(batch.period_from)} – ${formatDate(batch.period_to)}`
                          : "—"}
                      </TableCell>
                      <TableCell numeric>{COUNT.format(batch.row_count)}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {formatDateTime(batch.staged_at)}
                      </TableCell>
                      <TableCell>
                        {left > 0 ? (
                          <Badge tone="warning" wrap>
                            {COUNT.format(left)} dòng chờ nhân viên tài chính
                          </Badge>
                        ) : batch.imported_at ? (
                          <Badge tone="brand" wrap>
                            Đã nhập
                          </Badge>
                        ) : (
                          <Badge wrap>Đang xử lý</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </section>
      </div>
    </MeDetail>
  )
}

/**
 * Account Statement Freshness Strip (DOS/Give#431).
 * Single flat `card` without nested bordered boxes (DESIGN.md 1.2 & 2.2):
 * shows last upload date, pending-review row count, and 1-click account filter
 * for each verified receiving account.
 */
function AccountFreshnessStrip({
  summary,
  filters,
  resetHref,
}: {
  summary: StatementHubFreshnessSummary
  filters: StatementHubFilters
  resetHref: string
}) {
  const prioritized: AccountFreshnessItem[] = summary.items.toSorted((a, b) => {
    if (a.isOwn !== b.isOwn) return a.isOwn ? -1 : 1
    const waitingA = a.waitingRowCount ?? -1
    const waitingB = b.waitingRowCount ?? -1
    if (waitingA !== waitingB) return waitingB - waitingA
    const rank: Record<AccountFreshnessStatus, number> = {
      stale: 0,
      never: 1,
      aging: 2,
      outside_window: 3,
      fresh: 4,
    }
    return rank[a.freshness] - rank[b.freshness]
  })
  const visible = prioritized.slice(0, MAX_FRESHNESS_CARDS)

  return (
    <section
      aria-labelledby="freshness-strip-heading"
      data-freshness-strip
      className="min-w-0 space-y-4 card p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="freshness-strip-heading" className="text-h3 text-fg">
          Độ mới sao kê theo tài khoản đã xác minh
        </h2>
        <p className="text-sm text-muted tabular-nums">
          {COUNT.format(summary.verifiedAccountCount)} tài khoản đã xác minh
          {summary.totalWaitingRows > 0 ? ` · ${COUNT.format(summary.totalWaitingRows)} dòng chờ tài chính duyệt` : ""}
          {summary.staleOrNeverCount > 0 ? ` · ${COUNT.format(summary.staleOrNeverCount)} tài khoản cần cập nhật` : ""}
        </p>
      </div>

      {summary.isWindowCapped && (
        <p className="text-sm text-muted">
          Tóm tắt độ mới dựa trên {COUNT.format(summary.windowLimit)} lần tải sao kê gần nhất trên hệ thống; chọn từng
          tài khoản để xem đầy đủ lịch sử của tài khoản đó.
        </p>
      )}

      <ul className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
        {visible.map((item) => {
          const isSelected = filters.account === item.accountId.toLowerCase()
          const isOutsideWindow = item.freshness === "outside_window"
          const filterHref = isSelected
            ? `${statementHubHref({ account: null, state: filters.state })}#batches-heading`
            : `${statementHubHref({ account: item.accountId, state: filters.state })}#batches-heading`

          return (
            <li key={item.accountId} data-freshness-account={item.accountId} className="min-w-0 space-y-2">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 font-semibold break-words text-fg">
                  {item.label}
                  {!item.isOwn && <span className="ml-1 font-normal text-muted">(khác)</span>}
                </p>
                <Badge tone={FRESHNESS_TONES[item.freshness]} wrap>
                  {ACCOUNT_FRESHNESS_LABELS[item.freshness]}
                </Badge>
              </div>

              <dl className="space-y-1 text-sm text-muted">
                <div className="flex flex-wrap justify-between gap-2">
                  <dt>Tải gần nhất</dt>
                  <dd className="text-fg tabular-nums">
                    {item.lastStagedAt
                      ? formatDateTime(item.lastStagedAt)
                      : isOutsideWindow
                        ? `Ngoài ${COUNT.format(summary.windowLimit)} lần gần nhất`
                        : "Chưa có lần tải"}
                  </dd>
                </div>
                {item.lastPeriodTo && (
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt>Sao kê tới ngày</dt>
                    <dd className="text-fg tabular-nums">{formatDate(item.lastPeriodTo)}</dd>
                  </div>
                )}
                <div className="flex flex-wrap justify-between gap-2">
                  <dt>Chờ nhân viên tài chính</dt>
                  <dd
                    className={
                      (item.waitingRowCount ?? 0) > 0
                        ? "font-semibold text-warning tabular-nums"
                        : "text-fg tabular-nums"
                    }
                  >
                    {item.waitingRowCount === null ? "—" : `${COUNT.format(item.waitingRowCount)} dòng`}
                  </dd>
                </div>
              </dl>

              <div>
                <Link href={filterHref} className="inline-flex min-h-11 items-center text-sm link print:hidden">
                  {isSelected
                    ? "Đang lọc tài khoản này (bỏ lọc)"
                    : isOutsideWindow
                      ? "Xem lần tải của tài khoản →"
                      : `Xem ${COUNT.format(item.batchCount)} lần tải →`}
                </Link>
                <span className="hidden text-sm text-muted tabular-nums print:inline">
                  {isOutsideWindow
                    ? `Ngoài ${COUNT.format(summary.windowLimit)} lần gần nhất`
                    : `${COUNT.format(item.batchCount)} lần tải`}
                </span>
              </div>
            </li>
          )
        })}
      </ul>

      {(summary.items.length > MAX_FRESHNESS_CARDS || filters.account !== null) && (
        <div
          className={
            summary.items.length > MAX_FRESHNESS_CARDS
              ? "flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted"
              : "flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted print:hidden"
          }
        >
          {summary.items.length > MAX_FRESHNESS_CARDS ? (
            <p className="tabular-nums">
              Đang hiển thị {COUNT.format(visible.length)} / {COUNT.format(summary.items.length)} tài khoản đã xác minh;
              dùng bộ lọc tài khoản bên dưới để chọn các tài khoản khác.
            </p>
          ) : (
            <span />
          )}
          {filters.account !== null && (
            <Link href={resetHref} className="inline-flex min-h-11 items-center link print:hidden">
              Hiện tất cả tài khoản
            </Link>
          )}
        </div>
      )}
    </section>
  )
}
