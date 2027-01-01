import clsx from "clsx"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { buttonClass, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { CloseIcon, DownloadIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { PageHeader } from "@/components/ui/PageHeader"
import { MachineId } from "@/components/ui/RefCode"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { TagLink } from "@/components/ui/Tag"
import { requireSession } from "@/lib/auth/session"
import { isStaff } from "@/lib/campaigns"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { FINANCE_ROLES, getAccount } from "@/lib/receiving-accounts"
import {
  BATCH_ROW_DIRECTION_FILTERS,
  BATCH_ROW_DIRECTION_LABELS,
  batchExportFilename,
  batchExportHref,
  batchInspectorHref,
  canAccessStatementBatch,
  countActiveBatchRowFilters,
  hasActiveBatchRowFilters,
  listBatchRowsPage,
  loadBatchKpiSummary,
  parseBatchInspectorFilters,
  type BatchInspectorFilters,
  type BatchKpiSummary,
} from "@/lib/statement-batches-workbench"
import {
  accountLabel,
  ambiguousReasonLabel,
  getBatch,
  resolutionLabel,
  rowStatusLabel,
  signedAmount,
  type RowStatus,
} from "@/lib/statement-import"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"
import { statementParsers } from "@/server/statement-parsers"

import { MeDetail } from "../../_components/MePage"
import { ROW_TONES } from "../../_components/tones"
import { PrintStatementsButton } from "../PrintStatementsButton"

export const metadata: Metadata = { title: "Sao kê đã tải", robots: { index: false, follow: false } }

const COUNT = new Intl.NumberFormat("vi-VN")

const ROW_STATUS_ORDER: readonly RowStatus[] = ["imported", "ambiguous", "duplicate", "not_a_transaction", "ready"]
const UNIVERSAL_PARSER_NAME = "universal-vn"

/**
 * Route-scoped A4 portrait print stylesheet for `/quan-ly/sao-ke/[batchId]`
 * (DOS/Give#1299). Kept static and local inside `[data-statement-batch-root]` so
 * `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4 portrait
 * margins and dark-on-white ink, hides the `PageHeader` back link and interactive
 * filters/pagination in print, lets the statement table overflow visibly and split
 * cleanly across A4 pages with repeating `thead`/`tfoot`, and protects headings,
 * summary cards, and individual table rows from mid-page splits.
 */
const STATEMENT_BATCH_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-statement-batch-root] {",
  "    background: #ffffff !important;",
  "    color: #111318 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-statement-batch-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  '  [data-statement-batch-root] > header > p:has(> a[href^="/quan-ly/"]) {',
  "    display: none !important;",
  "  }",
  "  [data-statement-batch-root] .overflow-x-auto,",
  '  [data-statement-batch-root] [data-slot="table-container"] {',
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-statement-batch-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-statement-batch-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-statement-batch-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-statement-batch-root] h1,",
  "  [data-statement-batch-root] h2,",
  "  [data-statement-batch-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-statement-batch-root] [data-batch-outcome-card],",
  "  [data-statement-batch-root] [data-batch-kpi-strip],",
  "  [data-statement-batch-root] [data-batch-metadata],",
  "  [data-statement-batch-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

function humanizeStatementParser(parserName: string): string {
  if (parserName === UNIVERSAL_PARSER_NAME) return "Chuẩn chung ngân hàng Việt Nam"
  return statementParsers.get(parserName)?.label ?? "Định dạng sao kê ngân hàng"
}

export default async function BatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ batchId: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const { batchId } = await params
  const filters = parseBatchInspectorFilters(searchParams ? await searchParams : {})
  const returnPath = isUuid(batchId) ? batchInspectorHref(batchId, filters) : "/quan-ly/sao-ke"
  const session = await requireSession(returnPath)
  if (!isUuid(batchId)) notFound()

  const db = dbAs(session.accessToken)
  let batch
  let account
  let staff: boolean
  try {
    batch = await getBatch(db, batchId)
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }
  if (!batch) notFound()

  try {
    ;[account, staff] = await Promise.all([getAccount(db, batch.receiving_account_id), isStaff(db, FINANCE_ROLES)])
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  // Explicit defense-in-depth authorization: only account owner or finance/admin staff.
  // Unauthorized callers receive 404 (never 403 leaking batch existence).
  if (!canAccessStatementBatch(account, session.user.id, staff)) {
    notFound()
  }

  let kpis: BatchKpiSummary
  let pageResult
  try {
    ;[kpis, pageResult] = await Promise.all([
      loadBatchKpiSummary(db, batch.id),
      listBatchRowsPage(db, batch.id, filters),
    ])
  } catch (error) {
    if (isSessionRejected(error)) {
      redirect(`/auth/login?return_path=${encodeURIComponent(returnPath)}`)
    }
    throw error
  }

  const hasFilters = hasActiveBatchRowFilters(filters)
  const activeFilterCount = countActiveBatchRowFilters(filters)
  const resetHref = batchInspectorHref(batch.id)
  const fullExportHref = batchExportHref(batch.id)
  const fullExportFilename = batchExportFilename(batch)
  const filteredExportHref = batchExportHref(batch.id, { status: filters.status, direction: filters.direction })
  const filteredExportFilename = batchExportFilename(batch, { status: filters.status, direction: filters.direction })
  const parserLabel = humanizeStatementParser(batch.parser)

  const totalRowsLabel = `${COUNT.format(kpis.totalRows)}${kpis.isTruncated ? "+" : ""}`
  const hasPrev = !pageResult.isOutOfRange && pageResult.rows.length > 0 && pageResult.page > 1
  const hasNext = !pageResult.isOutOfRange && pageResult.rows.length > 0 && pageResult.page < pageResult.totalPages
  const rangeStart = pageResult.rows.length > 0 ? (pageResult.page - 1) * pageResult.pageSize + 1 : 0
  const rangeEnd = rangeStart > 0 ? rangeStart + pageResult.rows.length - 1 : 0

  return (
    <MeDetail>
      <div data-statement-batch-root="" className="min-w-0 space-y-12 print:space-y-6">
        <style data-statement-batch-print-css="">{STATEMENT_BATCH_A4_PRINT_CSS}</style>
        <PageHeader
          back={{ href: "/quan-ly/sao-ke", label: "Tải sao kê" }}
          title={`Sao kê lần #${batch.batch_no}`}
          actions={
            <>
              <PrintStatementsButton />
              <a
                href={fullExportHref}
                download={fullExportFilename}
                className={buttonClass({ variant: "secondary", size: "sm", className: "print:hidden" })}
              >
                <DownloadIcon aria-hidden />
                <span>Tải CSV kiểm toán</span>
              </a>
            </>
          }
        />

        <BatchOutcomeCard batch={batch} kpis={kpis} staff={staff} />

        <BatchKpiStrip batchId={batch.id} kpis={kpis} filters={filters} />

        <dl
          data-batch-metadata=""
          className="grid gap-x-6 gap-y-4 card p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-4 [&>*]:min-w-0"
        >
          <div className="min-w-0">
            <dt className="text-sm text-muted">Tài khoản</dt>
            <dd className="mt-1 font-medium break-words text-fg">{account ? accountLabel(account) : "—"}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm text-muted">Định dạng</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-1.5 text-fg">
              <span className="break-words">{parserLabel}</span>
              <InfoTip label="Mã kỹ thuật của bộ đọc định dạng sao kê" variant="info">
                Bộ đọc định dạng đã dùng: <MachineId>{batch.parser}</MachineId>.
              </InfoTip>
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Khoảng thời gian</dt>
            <dd className="mt-1 text-fg">
              {batch.period_from || batch.period_to
                ? `${formatDate(batch.period_from)} – ${formatDate(batch.period_to)}`
                : "File không ghi"}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Tải lúc</dt>
            <dd className="mt-1 text-fg">{formatDateTime(batch.staged_at)}</dd>
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <dt className="text-sm text-muted">Kết quả</dt>
            <dd className="mt-1 font-medium break-words text-fg tabular-nums">
              {ROW_STATUS_ORDER.filter((status) => kpis.statusCounts[status] > 0)
                .map((status) => `${COUNT.format(kpis.statusCounts[status])} ${rowStatusLabel(status).toLowerCase()}`)
                .join(" · ") || "—"}
            </dd>
          </div>
        </dl>

        <section aria-labelledby="rows-heading" className="min-w-0 space-y-6">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <h2 id="rows-heading" className="flex min-w-0 flex-wrap items-center gap-3 text-h2">
              Các dòng của sao kê
              <Badge tone={hasFilters ? "brand" : "neutral"}>
                {hasFilters ? `${COUNT.format(pageResult.total)} / ${totalRowsLabel}` : totalRowsLabel}
              </Badge>
            </h2>
            {pageResult.rows.length > 0 && (
              <p className="text-sm text-muted tabular-nums">
                Dòng {COUNT.format(rangeStart)}–{COUNT.format(rangeEnd)} / {COUNT.format(pageResult.total)}
              </p>
            )}
          </div>

          {(kpis.totalRows > 0 || hasFilters) && (
            <div className="space-y-4 print:hidden">
              <div
                role="group"
                aria-label="Lọc nhanh theo trạng thái dòng"
                className="flex flex-wrap items-center gap-x-2 gap-y-4"
              >
                <TagLink href={resetHref} current={!hasFilters}>
                  Tất cả ({totalRowsLabel})
                </TagLink>
                {ROW_STATUS_ORDER.map((status) => {
                  const count = kpis.statusCounts[status]
                  if (count === 0 && filters.status !== status && !kpis.isTruncated) return null
                  const active = filters.status === status
                  const href = batchInspectorHref(batch.id, {
                    status: active ? "all" : status,
                    direction: filters.direction,
                  })
                  return (
                    <TagLink key={status} href={href} current={active}>
                      {rowStatusLabel(status)} ({COUNT.format(count)}
                      {kpis.isTruncated ? "+" : ""})
                    </TagLink>
                  )
                })}
              </div>

              <div
                role="group"
                aria-label="Lọc theo chiều giao dịch"
                className="flex flex-wrap items-center gap-x-2 gap-y-4"
              >
                {BATCH_ROW_DIRECTION_FILTERS.map((direction) => {
                  const active = filters.direction === direction
                  const href = batchInspectorHref(batch.id, {
                    status: filters.status,
                    direction,
                  })
                  const countSuffix =
                    direction === "in"
                      ? ` (${COUNT.format(kpis.inCount)})`
                      : direction === "out"
                        ? ` (${COUNT.format(kpis.outCount)})`
                        : ""
                  return (
                    <TagLink key={direction} href={href} current={active}>
                      {BATCH_ROW_DIRECTION_LABELS[direction]}
                      {countSuffix}
                    </TagLink>
                  )
                })}
              </div>

              {activeFilterCount > 0 && (
                <div
                  role="group"
                  aria-label="Bộ lọc đang áp dụng"
                  className="flex flex-wrap items-center gap-x-2 gap-y-4 text-sm"
                >
                  <span className="text-muted">Đang lọc ({activeFilterCount}):</span>
                  {filters.status !== "all" && (
                    <TagLink
                      href={batchInspectorHref(batch.id, { status: "all", direction: filters.direction })}
                      aria-label={`Bỏ lọc trạng thái ${rowStatusLabel(filters.status)}`}
                      className="max-w-full"
                    >
                      <span className="min-w-0 truncate">Trạng thái: {rowStatusLabel(filters.status)}</span>
                      <CloseIcon width={16} height={16} className="shrink-0" />
                    </TagLink>
                  )}
                  {filters.direction !== "all" && (
                    <TagLink
                      href={batchInspectorHref(batch.id, { status: filters.status, direction: "all" })}
                      aria-label={`Bỏ lọc chiều ${BATCH_ROW_DIRECTION_LABELS[filters.direction]}`}
                      className="max-w-full"
                    >
                      <span className="min-w-0 truncate">Chiều: {BATCH_ROW_DIRECTION_LABELS[filters.direction]}</span>
                      <CloseIcon width={16} height={16} className="shrink-0" />
                    </TagLink>
                  )}
                  <Link href={resetHref} className="inline-flex min-h-11 items-center link">
                    Xóa bộ lọc
                  </Link>
                  <a
                    href={filteredExportHref}
                    download={filteredExportFilename}
                    className="inline-flex min-h-11 items-center gap-2 link"
                  >
                    <DownloadIcon width={16} height={16} aria-hidden />
                    <span>Tải CSV theo bộ lọc</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {(hasFilters || (!pageResult.isOutOfRange && pageResult.rows.length > 0 && pageResult.totalPages > 1)) && (
            <div data-statement-batch-print-notes="" className="hidden space-y-1 text-sm text-muted print:block">
              {hasFilters && (
                <p className="tabular-nums">
                  Bộ lọc đang áp dụng:{" "}
                  {[
                    filters.status !== "all" ? `Trạng thái: ${rowStatusLabel(filters.status)}` : null,
                    filters.direction !== "all" ? `Chiều: ${BATCH_ROW_DIRECTION_LABELS[filters.direction]}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}{" "}
                  (tổng quan ở trên tính trên{" "}
                  {kpis.isTruncated
                    ? `${COUNT.format(kpis.totalRows)}+ dòng đầu, không theo bộ lọc`
                    : "toàn bộ file sao kê, không theo bộ lọc"}
                  ).
                </p>
              )}
              {!pageResult.isOutOfRange && pageResult.rows.length > 0 && pageResult.totalPages > 1 && (
                <p className="tabular-nums">
                  Bản in chỉ gồm trang {COUNT.format(pageResult.page)} / {COUNT.format(pageResult.totalPages)} (
                  {COUNT.format(pageResult.total)} dòng);{" "}
                  {kpis.isTruncated
                    ? `CSV kiểm toán chỉ gồm ${COUNT.format(kpis.totalRows)} dòng đầu của file; in từng trang để có các dòng còn lại.`
                    : "tải CSV kiểm toán để có đầy đủ các dòng."}
                </p>
              )}
            </div>
          )}

          {kpis.totalRows === 0 && !hasFilters ? (
            <EmptyState title="File này không có dòng giao dịch nào." />
          ) : pageResult.isOutOfRange ? (
            <EmptyState
              title={`Trang ${COUNT.format(pageResult.page)} không có dòng sao kê nào.`}
              action={
                <ButtonLink
                  href={batchInspectorHref(batch.id, {
                    status: filters.status,
                    direction: filters.direction,
                    page: pageResult.totalPages,
                  })}
                  variant="secondary"
                  className="print:hidden"
                >
                  Về trang {COUNT.format(pageResult.totalPages)}
                </ButtonLink>
              }
            >
              Danh sách hiện có {COUNT.format(pageResult.totalPages)} trang ({COUNT.format(pageResult.total)} dòng).
            </EmptyState>
          ) : pageResult.rows.length === 0 ? (
            <EmptyState
              title="Không có dòng sao kê nào khớp bộ lọc hiện tại."
              action={
                <ButtonLink href={resetHref} variant="secondary" className="print:hidden">
                  Xóa bộ lọc
                </ButtonLink>
              }
            />
          ) : (
            <Table
              regionLabel="Bảng chi tiết các dòng giao dịch sao kê"
              wrapperClassName="card"
              scrollHint
              className="min-w-[56rem]"
            >
              <TableHeader>
                <TableRow className="hover:bg-surface">
                  <TableHead>Dòng</TableHead>
                  <TableHead>Ngày</TableHead>
                  <TableHead numeric>Số tiền</TableHead>
                  <TableHead>Nội dung</TableHead>
                  <TableHead numeric>Số dư sau</TableHead>
                  <TableHead>Trạng thái</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageResult.rows.map((row) => {
                  const trimmedProviderTxId = row.provider_tx_id?.trim() ?? ""
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="text-muted tabular-nums">{row.row_no}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {row.booked_date_only ? formatDate(row.booked_at) : formatDateTime(row.booked_at)}
                      </TableCell>
                      <TableCell
                        numeric
                        className={clsx(
                          "font-semibold whitespace-nowrap",
                          row.direction === "in" ? "text-primary" : "text-fg"
                        )}
                      >
                        {signedAmount(row.direction, row.amount)}
                      </TableCell>
                      <TableCell className="max-w-xs break-words">
                        {row.description ?? "—"}
                        {row.counterparty_name && <div className="text-sm text-muted">{row.counterparty_name}</div>}
                        {trimmedProviderTxId.length > 0 && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">
                            <MachineId>{trimmedProviderTxId}</MachineId>
                            <CopyButton
                              value={trimmedProviderTxId}
                              label="Sao chép"
                              name={`mã giao dịch ${trimmedProviderTxId}`}
                              className="min-h-11 px-3 text-sm print:hidden"
                            />
                          </div>
                        )}
                      </TableCell>
                      <TableCell numeric className="whitespace-nowrap">
                        {row.balance_after === null ? "—" : formatVnd(row.balance_after)}
                      </TableCell>
                      <TableCell>
                        <Badge tone={ROW_TONES[row.status]} wrap>
                          {rowStatusLabel(row.status)}
                        </Badge>
                        {row.ambiguous_reason && (
                          <div className="mt-1 text-sm text-fg">{ambiguousReasonLabel(row.ambiguous_reason)}</div>
                        )}
                        {row.resolution && (
                          <div className="mt-1 text-sm text-fg">
                            {resolutionLabel(row.resolution)}, {formatDateTime(row.resolved_at)}: {row.resolution_note}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}

          {(hasPrev || hasNext) && (
            <nav
              aria-label="Phân trang dòng sao kê"
              className="flex flex-wrap items-center justify-between gap-4 print:hidden"
            >
              <p className="text-sm text-muted tabular-nums">
                Trang {COUNT.format(pageResult.page)} / {COUNT.format(pageResult.totalPages)} (
                {COUNT.format(pageResult.total)} dòng)
              </p>
              <div className="flex flex-wrap gap-2">
                {hasPrev && (
                  <ButtonLink
                    href={batchInspectorHref(batch.id, {
                      status: filters.status,
                      direction: filters.direction,
                      page: pageResult.page - 1,
                    })}
                    variant="secondary"
                  >
                    Trang trước
                  </ButtonLink>
                )}
                {hasNext && (
                  <ButtonLink
                    href={batchInspectorHref(batch.id, {
                      status: filters.status,
                      direction: filters.direction,
                      page: pageResult.page + 1,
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

/**
 * Plain-Vietnamese batch outcome summary at the top of `/quan-ly/sao-ke/[batchId]`
 * (DOS/Give#1098, truncation honesty DOS/Give#1105): answers immediately whether
 * rows entered the public ledger or await Give finance review, plus the clear
 * next step. When `kpis.isTruncated` is true (>5,000 rows), frames counts with `+`
 * over the first `N+` rows and drops any "đầy đủ" completeness claim.
 */
function BatchOutcomeCard({
  batch,
  kpis,
  staff,
}: {
  batch: { id: string; imported_at: string | null }
  kpis: BatchKpiSummary
  staff: boolean
}) {
  const truncatedPrefix = `Đã kiểm tra ${COUNT.format(kpis.totalRows)}+ dòng đầu: `

  if (kpis.ambiguousCount > 0) {
    const ambiguousHref = `${batchInspectorHref(batch.id, { status: "ambiguous", direction: "all" })}#rows-heading`
    const plus = kpis.isTruncated ? "+" : ""
    return (
      <Callout tone="warning" title="Chờ đội ngũ Give đối chiếu" data-batch-outcome-card="waiting">
        <p className="tabular-nums">
          {kpis.isTruncated ? truncatedPrefix : ""}
          {kpis.importedCount > 0
            ? `${kpis.isTruncated ? "đã" : "Đã"} vào sổ cái ${COUNT.format(kpis.importedCount)}${plus} dòng. Còn ${COUNT.format(kpis.ambiguousCount)}${plus} dòng (${formatVnd(kpis.ambiguousAmountVnd)}${plus}) chưa ghi thành giao dịch và đang chờ đội ngũ Give đối chiếu với ngân hàng.`
            : `${kpis.isTruncated ? "có" : "Có"} ${COUNT.format(kpis.ambiguousCount)}${plus} dòng (${formatVnd(kpis.ambiguousAmountVnd)}${plus}) chưa ghi thành giao dịch và đang chờ đội ngũ Give đối chiếu với ngân hàng.`}
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="text-muted">
            {staff
              ? "Bước tiếp theo: Mở hàng chờ tài chính để kiểm tra và quyết định từng dòng."
              : "Bước tiếp theo: Bạn không cần tải lại file; đội ngũ Give sẽ đối chiếu và cập nhật kết quả tại đây."}
          </span>
          <Link href={ambiguousHref} className="inline-flex min-h-11 items-center link font-semibold print:hidden">
            Xem {COUNT.format(kpis.ambiguousCount)}
            {plus} dòng chờ đối chiếu →
          </Link>
          {staff && (
            <Link
              href="/admin/statements"
              className="inline-flex min-h-11 items-center link font-semibold print:hidden"
            >
              Mở hàng chờ xử lý →
            </Link>
          )}
        </div>
      </Callout>
    )
  }

  if (kpis.readyCount > 0 || !batch.imported_at) {
    const pendingCount = kpis.readyCount > 0 ? kpis.readyCount : kpis.totalRows
    return (
      <Callout tone="neutral" title="Đang xử lý nhập sổ cái" data-batch-outcome-card="processing">
        <p className="tabular-nums">
          {kpis.isTruncated
            ? `${truncatedPrefix}hệ thống đang xử lý ${COUNT.format(pendingCount)}+ dòng trong file sao kê này. Bước tiếp theo: Tải lại trang sau ít phút để cập nhật tiến độ xử lý.`
            : `${
                pendingCount > 0
                  ? `Hệ thống đang xử lý ${COUNT.format(pendingCount)} dòng trong file sao kê này.`
                  : "Hệ thống đang xử lý file sao kê này."
              } Bước tiếp theo: Tải lại trang sau ít phút để xem kết quả đầy đủ.`}
        </p>
      </Callout>
    )
  }

  if (kpis.totalRows === 0) {
    return (
      <Callout tone="neutral" title="Không có dòng giao dịch để nhập" data-batch-outcome-card="empty">
        <p>
          File sao kê này không có dòng giao dịch nào. Bước tiếp theo: Kiểm tra lại khoảng ngày khi xuất sao kê từ ngân
          hàng nếu bạn kỳ vọng có phát sinh.
        </p>
      </Callout>
    )
  }

  if (kpis.isTruncated) {
    const skippedParts = [
      kpis.duplicateCount > 0 ? `${COUNT.format(kpis.duplicateCount)}+ dòng trùng` : null,
      kpis.notATransactionCount > 0 ? `${COUNT.format(kpis.notATransactionCount)}+ dòng bỏ qua` : null,
    ].filter(Boolean)
    return (
      <Callout
        tone="neutral"
        title={kpis.importedCount > 0 ? "Đã kiểm tra phần đầu file sao kê" : "Đã kiểm tra phần đầu — chưa có dòng mới"}
        data-batch-outcome-card="truncated"
      >
        <p className="tabular-nums">
          {kpis.importedCount > 0
            ? `${truncatedPrefix}${COUNT.format(kpis.importedCount)}+ giao dịch hợp lệ đã được ghi vào sổ cái minh bạch${skippedParts.length > 0 ? ` (${skippedParts.join(", ")}).` : "."}`
            : `${truncatedPrefix}chưa có giao dịch mới trong phần đầu file (các dòng này đã có từ lần tải trước hoặc không phải giao dịch).`}
        </p>
        <p className="text-sm text-muted">
          Bước tiếp theo: File có hơn {COUNT.format(kpis.totalRows)} dòng nên tóm tắt này chỉ phản ánh{" "}
          {COUNT.format(kpis.totalRows)} dòng đầu; hãy dùng bộ lọc hoặc bảng chi tiết bên dưới để kiểm tra toàn bộ các
          dòng còn lại.
        </p>
      </Callout>
    )
  }

  if (kpis.importedCount > 0) {
    const skippedParts = [
      kpis.duplicateCount > 0 ? `${COUNT.format(kpis.duplicateCount)} dòng trùng` : null,
      kpis.notATransactionCount > 0 ? `${COUNT.format(kpis.notATransactionCount)} dòng bỏ qua` : null,
    ].filter(Boolean)
    return (
      <Callout tone="success" title="Đã vào sổ cái" data-batch-outcome-card="imported">
        <p className="tabular-nums">
          {COUNT.format(kpis.importedCount)} giao dịch hợp lệ đã được ghi vào sổ cái minh bạch
          {skippedParts.length > 0 ? ` (${skippedParts.join(", ")}).` : "."}
        </p>
        <p className="text-sm text-muted">
          Bước tiếp theo: Khoản có mã GV… sẽ được tự động khớp theo mã đối chiếu; nếu có khoản chưa có mã, hãy vào trang
          quản lý chiến dịch để khớp tay.
        </p>
      </Callout>
    )
  }

  return (
    <Callout tone="neutral" title="Không có giao dịch mới cần nhập" data-batch-outcome-card="no-new">
      <p className="tabular-nums">
        Tất cả {COUNT.format(kpis.totalRows)} dòng trong file đều đã được ghi ở lần tải trước hoặc không phải giao dịch.
        Bước tiếp theo: Không cần thao tác thêm; sổ cái của tài khoản vẫn đang đầy đủ.
      </p>
    </Callout>
  )
}

/**
 * Batch VND In/Out & Outcome KPI Strip (DOS/Give#431).
 * Single flat `card` without nested boxes (DESIGN.md 1.2 & 2.2), tabular VND
 * totals, and 1-click filter shortcuts.
 */
function BatchKpiStrip({
  batchId,
  kpis,
  filters,
}: {
  batchId: string
  kpis: BatchKpiSummary
  filters: BatchInspectorFilters
}) {
  const inActive = filters.direction === "in"
  const outActive = filters.direction === "out"
  const importedActive = filters.status === "imported"
  const ambiguousActive = filters.status === "ambiguous"

  return (
    <section aria-labelledby="batch-kpi-heading" data-batch-kpi-strip className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="batch-kpi-heading" className="text-h3 text-fg">
          Tổng quan tiền vào, tiền ra và kết quả nhập
        </h2>
        <p className="text-sm text-muted tabular-nums">
          Tổng {COUNT.format(kpis.totalRows)}
          {kpis.isTruncated ? "+" : ""} dòng trong file sao kê
        </p>
      </div>

      {kpis.isTruncated && (
        <Callout tone="warning">
          File sao kê này có hơn {COUNT.format(kpis.totalRows)} dòng. Tổng tiền vào/ra và số đếm theo trạng thái, chiều
          giao dịch ở bảng tóm tắt này chỉ tính trên {COUNT.format(kpis.totalRows)} dòng đầu tiên (theo thứ tự dòng);
          bảng chi tiết bên dưới vẫn phân trang toàn bộ các dòng trong file.
        </Callout>
      )}

      <dl className="grid gap-6 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
        <div data-kpi="batch-in">
          <dt className="text-sm text-muted">Tiền vào</dt>
          <dd className="mt-1 text-h2 font-bold text-primary tabular-nums">+{formatVnd(kpis.inAmountVnd)}</dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {kpis.inCount > 0 || inActive ? (
              <>
                <Link
                  href={`${batchInspectorHref(batchId, { status: filters.status, direction: inActive ? "all" : "in" })}#rows-heading`}
                  className="inline-flex min-h-11 items-center link print:hidden"
                >
                  {inActive ? "Đang lọc tiền vào (bỏ lọc)" : `Xem ${COUNT.format(kpis.inCount)} dòng vào →`}
                </Link>
                <span className="hidden print:inline">{COUNT.format(kpis.inCount)} dòng vào</span>
              </>
            ) : (
              "0 dòng tiền vào"
            )}
          </dd>
        </div>

        <div data-kpi="batch-out">
          <dt className="text-sm text-muted">Tiền ra</dt>
          <dd className="mt-1 text-h2 font-bold text-fg tabular-nums">−{formatVnd(kpis.outAmountVnd)}</dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {kpis.outCount > 0 || outActive ? (
              <>
                <Link
                  href={`${batchInspectorHref(batchId, { status: filters.status, direction: outActive ? "all" : "out" })}#rows-heading`}
                  className="inline-flex min-h-11 items-center link print:hidden"
                >
                  {outActive ? "Đang lọc tiền ra (bỏ lọc)" : `Xem ${COUNT.format(kpis.outCount)} dòng ra →`}
                </Link>
                <span className="hidden print:inline">{COUNT.format(kpis.outCount)} dòng ra</span>
              </>
            ) : (
              "0 dòng tiền ra"
            )}
          </dd>
        </div>

        <div data-kpi="batch-imported">
          <dt className="text-sm text-muted">Đã nhập vào sổ</dt>
          <dd
            className={clsx("mt-1 text-h2 font-bold tabular-nums", kpis.importedCount > 0 ? "text-primary" : "text-fg")}
          >
            {COUNT.format(kpis.importedCount)} dòng
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {kpis.importedCount > 0 || importedActive ? (
              <>
                <Link
                  href={`${batchInspectorHref(batchId, { status: importedActive ? "all" : "imported", direction: filters.direction })}#rows-heading`}
                  className="inline-flex min-h-11 items-center link print:hidden"
                >
                  {importedActive
                    ? "Đang lọc dòng đã nhập (bỏ lọc)"
                    : `Vào ${formatVnd(kpis.importedInVnd)} · Ra ${formatVnd(kpis.importedOutVnd)}`}
                </Link>
                <span className="hidden print:inline">
                  Vào {formatVnd(kpis.importedInVnd)} · Ra {formatVnd(kpis.importedOutVnd)}
                </span>
              </>
            ) : (
              "Chưa có dòng nào được ghi"
            )}
          </dd>
        </div>

        <div data-kpi="batch-ambiguous">
          <dt className="text-sm text-muted">Chờ nhân viên tài chính</dt>
          <dd
            className={clsx(
              "mt-1 text-h2 font-bold tabular-nums",
              kpis.ambiguousCount > 0 ? "text-warning" : "text-fg"
            )}
          >
            {COUNT.format(kpis.ambiguousCount)} dòng
          </dd>
          <dd className="mt-1 text-sm text-muted tabular-nums">
            {kpis.ambiguousCount > 0 || ambiguousActive ? (
              <>
                <Link
                  href={`${batchInspectorHref(batchId, { status: ambiguousActive ? "all" : "ambiguous", direction: filters.direction })}#rows-heading`}
                  className="inline-flex min-h-11 items-center link print:hidden"
                >
                  {ambiguousActive ? "Đang lọc dòng chờ duyệt (bỏ lọc)" : `Lọc ${formatVnd(kpis.ambiguousAmountVnd)} →`}
                </Link>
                <span className="hidden print:inline">{formatVnd(kpis.ambiguousAmountVnd)}</span>
              </>
            ) : kpis.isTruncated ? (
              "Chưa thấy dòng chờ duyệt trong phần đầu file"
            ) : kpis.duplicateCount > 0 || kpis.notATransactionCount > 0 ? (
              `${COUNT.format(kpis.duplicateCount)} trùng · ${COUNT.format(kpis.notATransactionCount)} bỏ qua`
            ) : (
              "Không có dòng chờ duyệt"
            )}
          </dd>
        </div>
      </dl>
    </section>
  )
}
