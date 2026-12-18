import { buildCsv, csvFilenameSlug, type CsvCell } from "@/lib/csv"
import type { TingeeSlaMetrics, TingeeSlaWindowKey } from "@/server/channels/tingee/sla-metrics"

/**
 * Pure, client-safe, formula-injection-neutralized UTF-8 BOM CSV serializer for
 * the M2 Tingee Live SLA panel on `/admin/inbound` (DOS/Give#892).
 *
 * Security & privacy invariants:
 * - Zero PII, zero bank account numbers, zero donor info, zero transaction IDs.
 * - Uses RFC-4180 CRLF quoting, UTF-8 BOM (`\uFEFF`), and spreadsheet formula
 *   neutralization covering `=`, `+`, `-`, `@`, `\t`, `\r`, and leading `\n`.
 */

export const TINGEE_SLA_CSV_HEADERS = [
  "section",
  "metric_key",
  "metric_label",
  "window",
  "value",
  "unit",
  "generated_at",
] as const

const EXTRA_LEADING_NEWLINE = /^[\p{Cc}\p{Cf}\s]*\n/u

function safeCsvCell(value: CsvCell): CsvCell {
  if (typeof value !== "string") return value
  if (EXTRA_LEADING_NEWLINE.test(value)) {
    return `'${value}`
  }
  return value
}

function formatRatePercentCsv(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return ""
  return String(Math.round(rate * 10_000) / 100)
}

function formatNullableNumberCsv(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return ""
  return String(value)
}

/** Deterministic ASCII filename for downloaded Tingee SLA CSV snapshots. */
export function tingeeSlaExportFilename(windowKey: TingeeSlaWindowKey, generatedAt?: string): string {
  const datePart =
    typeof generatedAt === "string" && /^\d{4}-\d{2}-\d{2}/.test(generatedAt) ? generatedAt.slice(0, 10) : ""
  const parts = ["give-tingee-sla", windowKey, ...(datePart ? [datePart] : [])]
  return `${csvFilenameSlug(parts.join("-"), "give-tingee-sla")}.csv`
}

/**
 * Serializes the M2 Tingee SLA snapshot for the selected time window (`7d` or `30d`)
 * into a UTF-8 BOM, RFC-4180, DDE-safe CSV string with zero PII.
 */
export function buildTingeeSlaCsv(metrics: TingeeSlaMetrics, windowKey: TingeeSlaWindowKey): string {
  const win = metrics.windows[windowKey]
  const ts = metrics.generatedAt
  const unavailable = metrics.availability === "error"
  const metricOrEmpty = (value: number): CsvCell => (unavailable ? "" : value)

  const rows: CsvCell[][] = [
    [...TINGEE_SLA_CSV_HEADERS],
    ["status", "availability", "Trạng thái dữ liệu SLA", windowKey, metrics.availability, "status", ts],
    ["status", "missing_tables", "Bảng M2 chưa sẵn sàng", windowKey, metrics.missingTables.join(";"), "tables", ts],
    ["status", "error_code", "Mã lỗi truy vấn (nếu có)", windowKey, metrics.errorCode ?? "", "code", ts],
    ["status", "window_since", "Bắt đầu khung thời gian", windowKey, win.since, "iso8601", ts],
    ["status", "window_until", "Kết thúc khung thời gian", windowKey, win.until, "iso8601", ts],
    [
      "status",
      "is_truncated",
      "Dữ liệu bị giới hạn ngưỡng quét",
      windowKey,
      win.isTruncated ? "true" : "false",
      "bool",
      ts,
    ],

    ["links", "links_total", "Tổng liên kết Tingee", "snapshot", metricOrEmpty(metrics.links.total), "links", ts],
    ["links", "links_active", "Liên kết đang hoạt động", "snapshot", metricOrEmpty(metrics.links.active), "links", ts],
    [
      "links",
      "links_pending",
      "Liên kết đang chờ kích hoạt",
      "snapshot",
      metricOrEmpty(metrics.links.pending),
      "links",
      ts,
    ],
    ["links", "links_failed", "Liên kết lỗi", "snapshot", metricOrEmpty(metrics.links.failed), "links", ts],
    [
      "links",
      "links_paused",
      "Liên kết tạm dừng / đã ngắt",
      "snapshot",
      metricOrEmpty(metrics.links.paused),
      "links",
      ts,
    ],
    [
      "links",
      "links_real_account_active",
      "Liên kết tài khoản thực đang hoạt động",
      "snapshot",
      metricOrEmpty(metrics.links.byMode.realAccount.active),
      "links",
      ts,
    ],
    [
      "links",
      "links_real_account_pending",
      "Liên kết tài khoản thực đang chờ",
      "snapshot",
      metricOrEmpty(metrics.links.byMode.realAccount.pending),
      "links",
      ts,
    ],
    [
      "links",
      "links_real_account_failed",
      "Liên kết tài khoản thực lỗi",
      "snapshot",
      metricOrEmpty(metrics.links.byMode.realAccount.failed),
      "links",
      ts,
    ],
    [
      "links",
      "links_real_account_paused",
      "Liên kết tài khoản thực tạm dừng / đã ngắt",
      "snapshot",
      metricOrEmpty(metrics.links.byMode.realAccount.paused),
      "links",
      ts,
    ],
    [
      "links",
      "links_va_active",
      "Liên kết VA đang hoạt động",
      "snapshot",
      metricOrEmpty(metrics.links.byMode.va.active),
      "links",
      ts,
    ],
    [
      "links",
      "links_va_pending",
      "Liên kết VA đang chờ",
      "snapshot",
      metricOrEmpty(metrics.links.byMode.va.pending),
      "links",
      ts,
    ],
    [
      "links",
      "links_va_failed",
      "Liên kết VA lỗi",
      "snapshot",
      metricOrEmpty(metrics.links.byMode.va.failed),
      "links",
      ts,
    ],
    [
      "links",
      "links_va_paused",
      "Liên kết VA tạm dừng / đã ngắt",
      "snapshot",
      metricOrEmpty(metrics.links.byMode.va.paused),
      "links",
      ts,
    ],

    [
      "alerts",
      "open_alerts_total",
      "Cảnh báo đối soát đang mở",
      "snapshot",
      metricOrEmpty(metrics.alerts.openCount),
      "alerts",
      ts,
    ],
    [
      "alerts",
      "open_alerts_error",
      "Cảnh báo đối soát mức lỗi",
      "snapshot",
      metricOrEmpty(metrics.alerts.errorCount),
      "alerts",
      ts,
    ],
    [
      "alerts",
      "open_alerts_warning",
      "Cảnh báo đối soát mức cảnh báo",
      "snapshot",
      metricOrEmpty(metrics.alerts.warningCount),
      "alerts",
      ts,
    ],

    [
      "reconciliation",
      "incoming_transactions",
      "Tổng giao dịch tiền vào",
      windowKey,
      metricOrEmpty(win.incomingCount),
      "transactions",
      ts,
    ],
    [
      "reconciliation",
      "tingee_incoming_transactions",
      "Giao dịch tiền vào có nguồn Tingee",
      windowKey,
      metricOrEmpty(win.tingeeIncomingCount),
      "transactions",
      ts,
    ],
    [
      "reconciliation",
      "matched_transactions",
      "Giao dịch đã khớp",
      windowKey,
      metricOrEmpty(win.matchedCount),
      "transactions",
      ts,
    ],
    [
      "reconciliation",
      "auto_matched_transactions",
      "Giao dịch khớp tự động (auto_reference)",
      windowKey,
      metricOrEmpty(win.autoMatchedCount),
      "transactions",
      ts,
    ],
    [
      "reconciliation",
      "manual_matched_transactions",
      "Giao dịch khớp thủ công (manual)",
      windowKey,
      metricOrEmpty(win.manualMatchedCount),
      "transactions",
      ts,
    ],
    [
      "reconciliation",
      "unmatched_transactions",
      "Giao dịch chưa khớp",
      windowKey,
      metricOrEmpty(win.unmatchedCount),
      "transactions",
      ts,
    ],
    [
      "reconciliation",
      "auto_match_rate_pct",
      "Tỷ lệ khớp tự động trên tổng tiền vào",
      windowKey,
      unavailable ? "" : formatRatePercentCsv(win.autoMatchRate),
      "percent",
      ts,
    ],
    [
      "reconciliation",
      "auto_share_of_matched_pct",
      "Tỷ trọng khớp tự động trong nhóm đã khớp",
      windowKey,
      unavailable ? "" : formatRatePercentCsv(win.autoShareOfMatchedRate),
      "percent",
      ts,
    ],

    [
      "latency",
      "latency_sample_count",
      "Số mẫu đo độ trễ khớp tự động Tingee",
      windowKey,
      metricOrEmpty(win.latency.sampleCount),
      "transactions",
      ts,
    ],
    [
      "latency",
      "latency_p50_seconds",
      "Độ trễ trung vị (p50)",
      windowKey,
      unavailable ? "" : formatNullableNumberCsv(win.latency.p50Seconds),
      "seconds",
      ts,
    ],
    [
      "latency",
      "latency_p95_seconds",
      "Độ trễ phân vị 95 (p95)",
      windowKey,
      unavailable ? "" : formatNullableNumberCsv(win.latency.p95Seconds),
      "seconds",
      ts,
    ],
    [
      "latency",
      "latency_within_60s_count",
      "Số giao dịch xác nhận trong <= 60 giây",
      windowKey,
      metricOrEmpty(win.latency.withinSlaCount),
      "transactions",
      ts,
    ],
    [
      "latency",
      "latency_within_60s_rate_pct",
      "Tỷ lệ đạt SLA <= 60 giây",
      windowKey,
      unavailable ? "" : formatRatePercentCsv(win.latency.withinSlaRate),
      "percent",
      ts,
    ],

    [
      "source_coverage",
      "source_tingee_only",
      "Chỉ từ Tingee",
      windowKey,
      metricOrEmpty(win.sourceCoverage.tingeeOnly),
      "transactions",
      ts,
    ],
    [
      "source_coverage",
      "source_statement_only",
      "Chỉ từ sao kê tải lên",
      windowKey,
      metricOrEmpty(win.sourceCoverage.statementOnly),
      "transactions",
      ts,
    ],
    [
      "source_coverage",
      "source_cross_paired",
      "Ghép chéo (Tingee + sao kê)",
      windowKey,
      metricOrEmpty(win.sourceCoverage.crossPaired),
      "transactions",
      ts,
    ],
    [
      "source_coverage",
      "source_other",
      "Nguồn khác",
      windowKey,
      metricOrEmpty(win.sourceCoverage.other),
      "transactions",
      ts,
    ],
    [
      "source_coverage",
      "source_tingee_via_webhook",
      "Tingee qua webhook trực tiếp",
      windowKey,
      metricOrEmpty(win.sourceCoverage.tingeeViaWebhook),
      "transactions",
      ts,
    ],
    [
      "source_coverage",
      "source_tingee_via_reconcile",
      "Tingee qua đối soát bù (reconcile)",
      windowKey,
      metricOrEmpty(win.sourceCoverage.tingeeViaReconcile),
      "transactions",
      ts,
    ],
  ]

  return buildCsv(
    rows.map((row) => row.map(safeCsvCell)),
    { bom: true, newline: "\r\n" }
  )
}
