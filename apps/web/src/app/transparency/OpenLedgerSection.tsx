import clsx from "clsx"
import Link from "next/link"
import type { ReactNode } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CodeIcon, DownloadIcon, HeartIcon, SparkIcon } from "@/components/ui/icons"
import { discoveryHref } from "@/lib/campaigns"
import { formatDateTime, formatVnd } from "@/lib/format"
import {
  UNCATEGORIZED_KEY,
  type OpenLedgerBreakdownRow,
  type OpenTransparencyLedger,
} from "@/lib/open-transparency-ledger"

const COUNT = new Intl.NumberFormat("vi-VN")
const SAFE_CATEGORY_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function formatCount(value: number): string {
  return COUNT.format(value)
}

function explainedPercentClass(percent: number | null, unexplainedOutCount: number): string {
  if (percent === null) return "text-muted"
  if (percent === 100 && unexplainedOutCount === 0) return "text-primary"
  return "text-warning"
}

/**
 * Public Open Transparency Data Portal section for `/transparency` (DOS/Give#429).
 *
 * Renders live Campaign-Type & Category breakdowns plus downloadable open-data
 * controls (`GET /transparency/export` CSV and `GET /transparency/ledger.json`).
 * When `ledger` is `null` (DB unavailable), fails cleanly without fabricating `0 ₫`.
 */
export function OpenLedgerSection({ ledger }: { ledger: OpenTransparencyLedger | null }) {
  const isUnavailable = ledger === null
  const isTruncated = ledger?.isTruncated === true
  const excludedNonVnd = ledger?.summary.excludedNonVndCampaignCount ?? 0

  return (
    <section
      id="du-lieu-mo"
      aria-labelledby="du-lieu-mo-heading"
      data-open-ledger={isUnavailable ? "unavailable" : "live"}
      className="container-page scroll-mt-24 pt-16 lg:pt-24"
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h2 id="du-lieu-mo-heading" className="text-h2">
            Cổng dữ liệu minh bạch mở
          </h2>
          <p className="mt-2 max-w-[68ch] text-muted">
            Toàn bộ thống kê theo hình thức gây quỹ và danh mục được tổng hợp trực tiếp từ sổ cái công khai. Tải tệp CSV
            hoặc bản chụp JSON để tự kiểm chứng bằng Excel, Google Sheets hoặc công cụ phân tích độc lập.
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center">
          <a
            href="/transparency/export"
            download
            data-open-ledger-download="csv"
            className={buttonClass({ variant: "primary", size: "md", className: "max-sm:w-full" })}
          >
            <DownloadIcon width={20} height={20} />
            <span>Tải sổ cái CSV</span>
          </a>
          <a
            href="/transparency/ledger.json"
            target="_blank"
            rel="noopener noreferrer"
            data-open-ledger-download="json"
            className={buttonClass({ variant: "secondary", size: "md", className: "max-sm:w-full" })}
          >
            <CodeIcon width={20} height={20} />
            <span>Dữ liệu JSON</span>
          </a>
        </div>
      </div>

      {isUnavailable ? (
        <div className="mt-6 rounded-md bg-surface p-4 text-sm text-muted sm:p-6" data-open-ledger-unavailable>
          Bảng phân tích trực tiếp theo hình thức và danh mục tạm thời chưa tải được. Bạn có thể tải lại trang sau ít
          phút hoặc kiểm tra lại liên kết tải CSV / JSON ở trên.
        </div>
      ) : (
        <>
          <p className="mt-4 text-sm text-muted">
            Cập nhật lúc <span className="tabular-nums">{formatDateTime(ledger.generatedAt)}</span> · Chỉ tổng hợp chiến
            dịch công khai, không chứa thông tin cá nhân hay số tài khoản ngân hàng.
          </p>

          {(isTruncated || excludedNonVnd > 0) && (
            <div
              data-open-ledger-disclosure
              className={clsx(
                "mt-4 space-y-1 rounded-md p-4 text-sm",
                isTruncated ? "bg-warning-soft text-fg" : "bg-surface text-muted"
              )}
            >
              {isTruncated && (
                <p>
                  <strong className="font-semibold text-warning">Giới hạn dữ liệu:</strong> Cổng dữ liệu mở và tệp tải
                  xuống hiện bao gồm tối đa{" "}
                  <span className="font-semibold tabular-nums">{formatCount(ledger.limit)}</span> chiến dịch công khai
                  đầu tiên (theo thứ tự mã định danh). Hệ thống hiện có nhiều hơn{" "}
                  <span className="font-semibold tabular-nums">{formatCount(ledger.limit)}</span> chiến dịch công khai.
                </p>
              )}
              {excludedNonVnd > 0 && (
                <p>
                  Các tổng tiền chỉ tính bằng VND ({formatCount(excludedNonVnd)} chiến dịch dùng đơn vị tiền tệ khác
                  được tách riêng khỏi tổng VND để không trộn lẫn tiền tệ).
                </p>
              )}
            </div>
          )}

          <div className="mt-8">
            <h3 className="text-h3">Phân bổ theo hình thức gây quỹ</h3>
            <div className="mt-4 grid gap-6 md:grid-cols-2" data-open-ledger-types>
              {ledger.byType.map((row) => (
                <TypeBreakdownPanel key={row.key} row={row} />
              ))}
            </div>
          </div>

          <div className="mt-8">
            <h3 className="text-h3">Phân bổ theo danh mục</h3>
            {ledger.byCategory.length === 0 ? (
              <p className="mt-3 text-sm text-muted" data-open-ledger-categories-empty>
                Chưa có chiến dịch công khai nào để thống kê theo danh mục.
              </p>
            ) : (
              <div className="mt-4 overflow-hidden card" data-open-ledger-categories>
                <div className="overflow-x-auto">
                  <table className="min-w-full border-collapse text-left text-sm">
                    <caption className="sr-only">
                      Thống kê tiền ủng hộ đã vào tài khoản và tỷ lệ giải trình theo danh mục chiến dịch công khai
                    </caption>
                    <thead>
                      <tr className="border-b border-border bg-surface text-muted">
                        <th scope="col" className="px-4 py-3 font-medium">
                          Danh mục
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-medium whitespace-nowrap">
                          Chiến dịch
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-medium whitespace-nowrap">
                          Tiền ủng hộ đã vào
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-medium whitespace-nowrap">
                          Đã chi
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-medium whitespace-nowrap">
                          Giải trình
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-medium whitespace-nowrap">
                          Lượt đóng góp
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {ledger.byCategory.map((row) => {
                        const isLinkable =
                          row.key !== UNCATEGORIZED_KEY && SAFE_CATEGORY_SLUG_RE.test(row.key) && row.key.length <= 60
                        const pctClass = explainedPercentClass(
                          row.disbursementsExplainedPercent,
                          row.unexplainedOutCount
                        )
                        return (
                          <tr key={row.key} data-category-row={row.key}>
                            <th scope="row" className="min-w-40 px-4 py-3 font-medium text-fg">
                              {isLinkable ? (
                                <Link href={discoveryHref({ category: row.key, status: "all" })} className="link">
                                  {row.label}
                                </Link>
                              ) : (
                                <span>{row.label}</span>
                              )}
                            </th>
                            <td className="px-4 py-3 text-right whitespace-nowrap text-fg tabular-nums">
                              <span>{formatCount(row.campaignCount)}</span>
                              {row.liveCampaignCount > 0 && (
                                <span className="ml-1.5 text-muted">
                                  ({formatCount(row.liveCampaignCount)} đang chạy)
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold whitespace-nowrap text-fg tabular-nums">
                              {formatVnd(row.verifiedInflowVnd)}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap text-fg tabular-nums">
                              {formatVnd(row.disbursedVnd)}
                            </td>
                            <td
                              className={clsx(
                                "px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums",
                                pctClass
                              )}
                            >
                              {row.disbursementsExplainedPercent !== null
                                ? `${row.disbursementsExplainedPercent}%`
                                : "—"}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap text-fg tabular-nums">
                              {formatCount(row.contributorsCount)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  )
}

function TypeBreakdownPanel({ row }: { row: OpenLedgerBreakdownRow }) {
  const isBack = row.key === "back"
  const tileClass = isBack ? "bg-accent-soft text-accent" : "bg-primary-soft text-primary"
  const icon: ReactNode = isBack ? <SparkIcon width={20} height={20} /> : <HeartIcon width={20} height={20} />
  const pctClass = explainedPercentClass(row.disbursementsExplainedPercent, row.unexplainedOutCount)

  return (
    <div className="min-w-0 rounded-md bg-surface p-4 sm:p-6" data-type-breakdown={row.key}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={clsx("inline-flex size-10 shrink-0 items-center justify-center rounded", tileClass)}>
            {icon}
          </span>
          <div className="min-w-0">
            <h4 className="text-base font-semibold text-fg">{row.label}</h4>
            <p className="text-sm text-muted tabular-nums">
              {formatCount(row.campaignCount)} chiến dịch công khai
              {row.liveCampaignCount > 0 ? ` · ${formatCount(row.liveCampaignCount)} đang gây quỹ` : ""}
            </p>
          </div>
        </div>
        <Link
          href={discoveryHref({ type: isBack ? "back" : "give", status: "all" })}
          className="inline-flex min-h-11 shrink-0 items-center text-sm link"
        >
          Xem danh sách
        </Link>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-sm text-muted">Tiền ủng hộ đã vào tài khoản</dt>
          <dd className="mt-1 text-lg font-bold break-words text-fg tabular-nums">
            {formatVnd(row.verifiedInflowVnd)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Chi tiêu đã giải trình</dt>
          <dd className={clsx("mt-1 text-lg font-bold tabular-nums", pctClass)}>
            {row.disbursementsExplainedPercent !== null ? `${row.disbursementsExplainedPercent}%` : "—"}
          </dd>
          <dd className="mt-0.5 text-sm text-muted tabular-nums">
            {row.disbursedVnd > 0 ? (
              row.unexplainedOutCount > 0 ? (
                <>
                  Đã chi {formatVnd(row.disbursedVnd)} · còn {formatCount(row.unexplainedOutCount)} khoản chưa giải
                  trình
                </>
              ) : (
                <>Đã chi {formatVnd(row.disbursedVnd)}</>
              )
            ) : (
              "Chưa phát sinh khoản chi"
            )}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">{isBack ? "Lượt đồng hành" : "Lượt ủng hộ"}</dt>
          <dd className="mt-1 text-base font-semibold text-fg tabular-nums">{formatCount(row.contributorsCount)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted">Báo cáo tổng kết công khai</dt>
          <dd className="mt-1 text-base font-semibold text-fg tabular-nums">
            {formatCount(row.publishedImpactReportCount)}
          </dd>
        </div>
      </dl>
    </div>
  )
}
