import {
  CAMPAIGN_DOSSIER_DISCLAIMER,
  DOSSIER_DECREE_REFERENCE,
  DOSSIER_SPONSOR_OPEN_NOTE_PENDING,
  DOSSIER_SPONSOR_OPEN_NOTE_WITH_UNRECONCILED,
  isAccruingOpenSponsorMatch,
  isEndedActiveSponsorMatch,
  isExhaustedActiveSponsorMatch,
  isNotStartedActiveSponsorMatch,
  isReconciledSettledSponsorMatch,
  isUnreconciledFulfilledSponsorMatch,
  type CampaignDossierModel,
  type DossierImpactReport,
  type DossierMilestoneRow,
  type DossierSponsorMatch,
} from "./campaign-dossier"
import { buildCsv, csvFilenameSlug, type CsvCell } from "./csv"
import {
  buildDecree93SummaryExportJson,
  DECREE_93_PRIVACY_NOTICE,
  formatVndBigInt,
  parseNonNegativeBigInt,
  sanitizeDecree93Origin,
  type Decree93LedgerBigInt,
  type Decree93SummaryExportPayload,
} from "./decree-93-report"

/**
 * Pure, 100% client-safe Decree 93/2021 dossier file serializers for the
 * 1-click `.zip` export bundle (DOS/Give#707).
 *
 * Security, privacy & money invariants:
 * - Zero server, database, Supabase, or network imports (passes `client-boundary.test.ts`).
 * - Exact `BigInt` VND arithmetic & formatting (`formatVndBigInt`) — zero float drift
 *   even above `Number.MAX_SAFE_INTEGER`.
 * - Strict honesty cap: `disbursementsExplainedPercent` NEVER exceeds `99` when
 *   `unexplainedOutCount > 0 || unexplainedOutVnd > 0n`.
 * - Strict Decree 13/2023 zero-PII boundary: explicitly whitelists public fields only;
 *   never spreads raw objects and never exposes `campaignId`, `organizer_id`,
 *   `review_note`, `updated_by`, `legal_name`, emails, phone numbers, CCCD, raw bank
 *   account numbers, transfer memos, or private evidence URLs.
 * - Conditional published closing impact report (`05-bao-cao-tong-ket.md`): emitted ONLY
 *   when `dossier.impactReport !== null` with a non-empty `publishedAt` and `summary`.
 * - RFC-4180 formula-safe CSV via `buildCsv` (UTF-8 BOM + DDE neutralization).
 */

export const DECREE_93_DOSSIER_SCHEMA_VERSION = "give.decree93.dossier.v1" as const

export const DECREE_93_DOSSIER_FILES = {
  SUMMARY_JSON: "01-tom-tat-nghi-dinh-93.json",
  REPORT_MARKDOWN: "02-bao-cao-minh-bach.md",
  STATEMENT_CSV: "03-sao-ke-cong-khai.csv",
  ALLOCATION_CSV: "04-phan-bo-giai-ngan.csv",
  IMPACT_REPORT_MARKDOWN: "05-bao-cao-tong-ket.md",
  README_TXT: "README.txt",
} as const

export type Decree93DossierFilename = (typeof DECREE_93_DOSSIER_FILES)[keyof typeof DECREE_93_DOSSIER_FILES]

export const DECREE_93_ALLOCATION_CSV_HEADERS = [
  "Loại mục",
  "Tên mục",
  "Số tiền (VND)",
  "Số giao dịch",
  "Tỷ trọng (%)",
  "Ghi chú",
] as const

export interface Decree93DossierTextFile {
  name: string
  content: string
}

export interface Decree93StatementExportMeta {
  exportedRowCount: number
  maxRows: number
  truncated: boolean
}

export interface BuildDecree93DossierFilesInput {
  dossier: CampaignDossierModel
  bigIntLedger: Decree93LedgerBigInt
  reportUrl: string
  statementUrl: string
  verifyUrl?: string
  statementExport: Decree93StatementExportMeta
}

export interface Decree93DossierSummaryExportPayload extends Decree93SummaryExportPayload {
  dossierSchemaVersion: typeof DECREE_93_DOSSIER_SCHEMA_VERSION
  statementExport: Decree93StatementExportMeta
}

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/
const ISO_YMD_RE = /^\d{4}-\d{2}-\d{2}$/
const ISO_YMD_HMS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000
const MAX_HOSTNAME_LENGTH = 253

function formatVietnamDateYmd(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return "unknown-date"
  const shifted = new Date(ms + VIETNAM_OFFSET_MS)
  if (!Number.isFinite(shifted.getTime())) return "unknown-date"
  const ymd = shifted.toISOString().slice(0, 10)
  return ISO_YMD_RE.test(ymd) ? ymd : "unknown-date"
}

function formatVietnamIsoTimestamp(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return sanitizeInlineText(iso) || "unknown-date"
  const shifted = new Date(ms + VIETNAM_OFFSET_MS)
  if (!Number.isFinite(shifted.getTime())) return sanitizeInlineText(iso) || "unknown-date"
  const ymdHms = shifted.toISOString().slice(0, 19)
  return ISO_YMD_HMS_RE.test(ymdHms) ? `${ymdHms}+07:00` : sanitizeInlineText(iso) || "unknown-date"
}

/**
 * Generates a filesystem-safe ASCII `.zip` filename in Vietnam time (`+07:00`),
 * e.g. `ho-so-nd93-xay-truong-ban-may-2026-12-13.zip`.
 */
export function decree93DossierZipFilename(slug: string, generatedAtIso: string): string {
  const safeSlug = csvFilenameSlug(slug, "chien-dich")
  const datePart = formatVietnamDateYmd(generatedAtIso)
  return `ho-so-nd93-${safeSlug}-${datePart}.zip`
}

function sanitizeInlineText(value: string | null | undefined): string {
  if (typeof value !== "string") return ""
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function sanitizeMultilineText(value: string | null | undefined): string {
  if (typeof value !== "string") return ""
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim()
}

function escapeMarkdownCell(value: string): string {
  return sanitizeInlineText(value).replaceAll("\\", "\\\\").replaceAll("|", "\\|")
}

function sanitizeHttpUrl(url: string | undefined, fallback: string): string {
  if (typeof url !== "string" || CONTROL_CHAR_RE.test(url)) return fallback
  const trimmed = url.trim()
  if (trimmed === "") return fallback
  try {
    const parsed = new URL(trimmed)
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      !parsed.hostname ||
      parsed.hostname.length > MAX_HOSTNAME_LENGTH ||
      parsed.origin === "null"
    ) {
      return fallback
    }
    return parsed.toString()
  } catch {
    return fallback
  }
}

function normalizeNonNegativeInt(value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0
  return Math.trunc(value)
}

function normalizeStatementExportMeta(meta: Decree93StatementExportMeta): Decree93StatementExportMeta {
  return {
    exportedRowCount: normalizeNonNegativeInt(meta.exportedRowCount),
    maxRows: normalizeNonNegativeInt(meta.maxRows),
    truncated: Boolean(meta.truncated),
  }
}

function honestExplainedPercent(ledger: Decree93LedgerBigInt): number | null {
  if (ledger.disbursementsExplainedPercent === null || !Number.isFinite(ledger.disbursementsExplainedPercent)) {
    return null
  }
  const clamped = Math.min(100, Math.max(0, Math.trunc(ledger.disbursementsExplainedPercent)))
  if (ledger.unexplainedOutCount > 0 || ledger.unexplainedOutVnd > 0n) {
    return Math.min(99, clamped)
  }
  return clamped
}

function formatLedgerAmount(amount: bigint, ledger: Decree93LedgerBigInt): string {
  if (ledger.isNonVndCampaign) {
    return `${formatVndBigInt(amount, { withSymbol: false })} ${sanitizeInlineText(ledger.asset) || "ASSET"}`
  }
  return formatVndBigInt(amount)
}

function formatLedgerCell(amount: bigint, ledger: Decree93LedgerBigInt): string {
  if (ledger.isNonVndCampaign) {
    const safeAsset = escapeMarkdownCell(ledger.asset) || "ASSET"
    return `${formatVndBigInt(amount, { withSymbol: false })} ${safeAsset}`
  }
  return formatVndBigInt(amount)
}

function formatCount(value: number): string {
  return formatVndBigInt(parseNonNegativeBigInt(value), { withSymbol: false })
}

function hasPublishedImpactReport(report: DossierImpactReport | null): report is DossierImpactReport {
  return (
    report !== null &&
    typeof report.publishedAt === "string" &&
    report.publishedAt.trim() !== "" &&
    typeof report.summary === "string" &&
    report.summary.trim() !== ""
  )
}

function buildSummaryJsonContent(
  dossier: CampaignDossierModel,
  bigIntLedger: Decree93LedgerBigInt,
  reportUrl: string,
  statementUrl: string,
  statementExport: Decree93StatementExportMeta
): string {
  const safeLedger: Decree93LedgerBigInt = {
    ...bigIntLedger,
    disbursementsExplainedPercent: honestExplainedPercent(bigIntLedger),
  }
  const base = JSON.parse(
    buildDecree93SummaryExportJson(dossier, safeLedger, { reportUrl, statementUrl })
  ) as Decree93SummaryExportPayload

  const payload: Decree93DossierSummaryExportPayload = {
    schemaVersion: base.schemaVersion,
    dossierSchemaVersion: DECREE_93_DOSSIER_SCHEMA_VERSION,
    generatedAt: base.generatedAt,
    campaign: base.campaign,
    organizer: base.organizer,
    accountingVnd: base.accountingVnd,
    statementExport,
    verificationUrls: base.verificationUrls,
    privacyNotice: base.privacyNotice,
  }

  return `${JSON.stringify(payload, null, 2)}\n`
}

function renderSponsorMatchesSection(sponsorMatches: readonly DossierSponsorMatch[]): string[] {
  const lines: string[] = ["## 3. Tài trợ đối ứng từ doanh nghiệp", ""]
  if (sponsorMatches.length === 0) {
    lines.push("Không ghi nhận chương trình tài trợ đối ứng công khai.", "")
    return lines
  }

  const fulfilled = sponsorMatches.filter(isReconciledSettledSponsorMatch)
  const open = sponsorMatches.filter((match) => !isReconciledSettledSponsorMatch(match))
  const hasAccruingOpen = open.some(isAccruingOpenSponsorMatch)
  const hasUnreconciledOpen = open.some(isUnreconciledFulfilledSponsorMatch)

  lines.push("### Đã đối soát sao kê ngân hàng", "")
  if (fulfilled.length === 0) {
    lines.push("Chưa có khoản tài trợ đối ứng nào hoàn tất đối soát sao kê.", "")
  } else {
    lines.push("| Đơn vị tài trợ | Tỷ lệ | Hạn mức | Đã xác nhận vào tài khoản | Ngày ghi nhận | Trạng thái |")
    lines.push("| --- | --- | --- | --- | --- | --- |")
    for (const match of fulfilled) {
      const verified = formatVndBigInt(parseNonNegativeBigInt(match.verifiedAmountVnd))
      const name = match.sponsorTagline
        ? `${escapeMarkdownCell(match.sponsorName)} (${escapeMarkdownCell(match.sponsorTagline)})`
        : escapeMarkdownCell(match.sponsorName)
      lines.push(
        `| ${name} | ${match.ratioNum}:${match.ratioDen} | ${formatVndBigInt(parseNonNegativeBigInt(match.matchCapVnd))} | ${verified} | ${escapeMarkdownCell(match.transferDateText ?? "—")} | ${escapeMarkdownCell(match.statusLabel)} |`
      )
    }
    lines.push("")
  }

  lines.push(
    open.length > 0 && !hasAccruingOpen
      ? "### Chờ chuyển khoản / Chờ đối soát sao kê"
      : "### Đang mở / Chờ chuyển khoản & đối soát",
    ""
  )
  if (open.length === 0) {
    lines.push("Không có khoản tài trợ đối ứng nào đang mở hoặc chờ đối soát.", "")
  } else {
    lines.push(
      "| Đơn vị tài trợ | Tỷ lệ | Hạn mức | Cộng đồng hợp lệ | Cam kết đối ứng | Hạn mức còn lại | Thời hạn | Trạng thái |"
    )
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |")
    for (const match of open) {
      const name = match.sponsorTagline
        ? `${escapeMarkdownCell(match.sponsorName)} (${escapeMarkdownCell(match.sponsorTagline)})`
        : escapeMarkdownCell(match.sponsorName)
      const period = match.endsAtText ? `${match.startsAtText} – ${match.endsAtText}` : `Từ ${match.startsAtText}`
      const safeStatusLabel = isUnreconciledFulfilledSponsorMatch(match)
        ? "Chờ đối soát"
        : isExhaustedActiveSponsorMatch(match)
          ? "Đã chạm trần đối ứng"
          : isEndedActiveSponsorMatch(match)
            ? "Đã hết thời gian đối ứng"
            : isNotStartedActiveSponsorMatch(match)
              ? "Sắp mở đối ứng"
              : match.statusLabel
      lines.push(
        `| ${name} | ${match.ratioNum}:${match.ratioDen} | ${formatVndBigInt(parseNonNegativeBigInt(match.matchCapVnd))} | ${formatVndBigInt(parseNonNegativeBigInt(match.eligibleCommunityVnd))} | ${formatVndBigInt(parseNonNegativeBigInt(match.matchedCommitmentVnd))} | ${formatVndBigInt(parseNonNegativeBigInt(match.remainingCapVnd))} | ${escapeMarkdownCell(period)} | ${escapeMarkdownCell(safeStatusLabel)} |`
      )
    }
    const openNote = hasUnreconciledOpen
      ? DOSSIER_SPONSOR_OPEN_NOTE_WITH_UNRECONCILED
      : DOSSIER_SPONSOR_OPEN_NOTE_PENDING
    lines.push("", `> Lưu ý: ${openNote}`, "")
  }

  return lines
}

function renderMilestoneTableSection(dossier: CampaignDossierModel, bigIntLedger: Decree93LedgerBigInt): string[] {
  const lines: string[] = ["## 6. Phân bổ giải ngân theo mốc mục tiêu", ""]
  if (dossier.milestoneSource === "none") {
    lines.push("> Lưu ý: Chưa có dữ liệu phân bổ giải ngân theo mốc tại thời điểm xuất hồ sơ (không giả lập số 0).", "")
  } else if (dossier.milestoneSource === "rollup") {
    lines.push("> Nguồn số liệu: Tổng hợp toàn bộ lịch sử sao kê trên hệ thống.", "")
  } else if (dossier.caveats.isBreakdownTruncated) {
    lines.push(
      `> Lưu ý cắt giới hạn: Số liệu theo mốc được tính từ ${formatCount(dossier.breakdownScannedRows ?? 0)} dòng chi mới nhất (giới hạn ${formatCount(dossier.breakdownMaxRows ?? 0)} dòng).`,
      ""
    )
  }

  if (dossier.milestones.length === 0) {
    lines.push("Chiến dịch không khai báo mốc mục tiêu công khai.", "")
    return lines
  }

  const assetHeader = escapeMarkdownCell(sanitizeInlineText(bigIntLedger.asset) || "ASSET")
  const targetHeader = bigIntLedger.isNonVndCampaign ? `Mục tiêu (${assetHeader})` : "Mục tiêu (VND)"
  const useNonVndDisbursed = bigIntLedger.isNonVndCampaign && dossier.milestoneSource === "rollup"
  const disbursedHeader = useNonVndDisbursed ? `Đã giải ngân (${assetHeader})` : "Đã giải ngân (VND)"

  lines.push(
    `| Mốc mục tiêu | ${targetHeader} | ${disbursedHeader} | Số giao dịch | Chứng từ | Tỷ trọng (%) | Tiến độ mốc (%) |`
  )
  lines.push("| --- | --- | --- | --- | --- | --- | --- |")

  for (const row of dossier.milestones) {
    const targetText = formatLedgerCell(parseNonNegativeBigInt(row.targetAmountVnd), bigIntLedger)
    const disbursedText =
      row.disbursedVnd !== null
        ? useNonVndDisbursed
          ? formatLedgerCell(parseNonNegativeBigInt(row.disbursedVnd), bigIntLedger)
          : formatVndBigInt(parseNonNegativeBigInt(row.disbursedVnd))
        : "—"
    const txText = row.disbursementCount !== null ? formatCount(row.disbursementCount) : "—"
    const evidenceText = row.evidenceCount !== null ? formatCount(row.evidenceCount) : "—"
    const shareText = row.sharePercent !== null ? `${row.sharePercent}%` : "—"
    const progressText = row.targetPercent !== null ? `${row.targetPercent}%` : "—"
    lines.push(
      `| ${escapeMarkdownCell(row.title)} | ${targetText} | ${disbursedText} | ${txText} | ${evidenceText} | ${shareText} | ${progressText} |`
    )
  }

  if (dossier.unassignedMilestoneVnd !== null && dossier.unassignedMilestoneVnd > 0) {
    const unassignedAmount = useNonVndDisbursed
      ? formatLedgerCell(parseNonNegativeBigInt(dossier.unassignedMilestoneVnd), bigIntLedger)
      : formatVndBigInt(parseNonNegativeBigInt(dossier.unassignedMilestoneVnd))
    const unassignedTx = dossier.unassignedMilestoneCount !== null ? formatCount(dossier.unassignedMilestoneCount) : "—"
    const unassignedShare =
      dossier.unassignedMilestoneSharePercent !== null ? `${dossier.unassignedMilestoneSharePercent}%` : "—"
    lines.push(`| Chưa gắn mốc mục tiêu | — | ${unassignedAmount} | ${unassignedTx} | — | ${unassignedShare} | — |`)
  }

  lines.push("")
  return lines
}

function buildReportMarkdownContent(
  dossier: CampaignDossierModel,
  bigIntLedger: Decree93LedgerBigInt,
  reportUrl: string,
  statementUrl: string,
  statementExport: Decree93StatementExportMeta
): string {
  const explainedPercent = honestExplainedPercent(bigIntLedger)
  const snapshotVietnamIso = formatVietnamIsoTimestamp(dossier.generatedAtIso)
  const lines: string[] = [
    `# ${sanitizeInlineText(dossier.documentTitle)} — ${sanitizeInlineText(dossier.title)}`,
    "",
    `> Tham chiếu: ${DOSSIER_DECREE_REFERENCE} · ${sanitizeInlineText(dossier.documentBadgeLabel)}`,
    "",
    "## 1. Thông tin chiến dịch",
    "",
    `- **Tên chiến dịch:** ${sanitizeInlineText(dossier.title)}`,
    `- **Mã đường dẫn (slug):** \`${sanitizeInlineText(dossier.slug)}\``,
    `- **Loại chiến dịch:** ${sanitizeInlineText(dossier.typeLabel)} (\`${dossier.type}\`)`,
    `- **Trạng thái:** ${sanitizeInlineText(dossier.statusLabel)} (\`${dossier.status}\`)`,
  ]

  if (dossier.categoryName) {
    lines.push(`- **Danh mục:** ${sanitizeInlineText(dossier.categoryName)}`)
  }

  if (dossier.organizer) {
    const handleSuffix = dossier.organizer.handle ? ` · @${sanitizeInlineText(dossier.organizer.handle)}` : ""
    lines.push(
      `- **Đơn vị / Cá nhân tổ chức:** ${sanitizeInlineText(dossier.organizer.displayName)} (${sanitizeInlineText(dossier.organizer.kindLabel)} · ${sanitizeInlineText(dossier.organizer.verificationLabel)}${handleSuffix})`
    )
  } else {
    lines.push("- **Đơn vị / Cá nhân tổ chức:** Chưa có thông tin công khai")
  }

  if (dossier.beneficiaryName) {
    const relationSuffix = dossier.beneficiaryRelation ? ` (${sanitizeInlineText(dossier.beneficiaryRelation)})` : ""
    lines.push(`- **Đối tượng thụ hưởng:** ${sanitizeInlineText(dossier.beneficiaryName)}${relationSuffix}`)
  }

  if (dossier.startsAtText || dossier.endsAtText) {
    lines.push(
      `- **Thời gian vận động:** ${sanitizeInlineText(dossier.startsAtText ?? "—")} → ${sanitizeInlineText(dossier.endsAtText ?? "—")}`
    )
  }
  if (dossier.approvedAtText) {
    lines.push(`- **Ngày duyệt công khai:** ${sanitizeInlineText(dossier.approvedAtText)}`)
  }
  if (dossier.outcomeAtText) {
    lines.push(`- **Ngày ghi nhận kết quả:** ${sanitizeInlineText(dossier.outcomeAtText)}`)
  }
  if (dossier.lastStatementAtText) {
    lines.push(`- **Sao kê cập nhật gần nhất:** ${sanitizeInlineText(dossier.lastStatementAtText)}`)
  }

  lines.push(
    `- **Thời điểm xuất hồ sơ (+07:00):** ${sanitizeInlineText(dossier.generatedAtText)} (\`${snapshotVietnamIso}\`)`,
    `- **Báo cáo công khai trực tuyến:** ${reportUrl}`,
    `- **Sao kê công khai trực tuyến:** ${statementUrl}`,
    ""
  )

  lines.push("## 2. Tổng hợp thu – chi công khai", "")

  const caveats: string[] = []
  if (dossier.caveats.isInterim) {
    caveats.push(
      "Chiến dịch đang trong giai đoạn hoạt động/tất toán; số liệu trong gói hồ sơ này là ảnh chụp tạm thời tại thời điểm xuất."
    )
  }
  if (bigIntLedger.isNonVndCampaign) {
    caveats.push(
      `Chiến dịch sử dụng đơn vị tiền tệ/tài sản \`${sanitizeInlineText(bigIntLedger.asset)}\` (không phải VND); không cộng gộp vào tổng VND.`
    )
  }
  if (bigIntLedger.excludedNonVndCount > 0) {
    caveats.push(
      `Có ${formatCount(bigIntLedger.excludedNonVndCount)} dòng giao dịch ra không phải VND đã được tách riêng khỏi bảng phân bổ VND.`
    )
  }
  if (!bigIntLedger.isReconciled) {
    caveats.push(
      "Cảnh báo đối khớp: các đẳng thức thu – chi không khớp hoàn toàn tại thời điểm xuất; vui lòng kiểm tra trực tiếp trên sao kê trực tuyến."
    )
  }
  if (bigIntLedger.unexplainedOutCount > 0 || bigIntLedger.unexplainedOutVnd > 0n) {
    caveats.push(
      `Còn ${formatCount(bigIntLedger.unexplainedOutCount)} khoản chi chưa giải trình với tổng giá trị ${formatLedgerAmount(bigIntLedger.unexplainedOutVnd, bigIntLedger)}. Tỷ lệ giải trình được giữ trung thực tối đa 99% cho đến khi mọi khoản chi được giải trình đầy đủ.`
    )
  }
  if (statementExport.truncated) {
    caveats.push(
      `Cắt giới hạn sao kê CSV: tệp \`${DECREE_93_DOSSIER_FILES.STATEMENT_CSV}\` chỉ bao gồm ${formatCount(statementExport.exportedRowCount)} giao dịch mới nhất (giới hạn ${formatCount(statementExport.maxRows)} dòng). Tổng thu – chi trong bảng dưới đây vẫn tính đầy đủ toàn bộ lịch sử sổ cái; xem toàn bộ giao dịch tại ${statementUrl}.`
    )
  }

  if (caveats.length > 0) {
    for (const note of caveats) {
      lines.push(`> - ${note}`)
    }
    lines.push("")
  }

  const goalAmountBigInt = parseNonNegativeBigInt(dossier.ledger.goalAmountVnd)
  const disbursedShareNote =
    bigIntLedger.disbursedSharePercent !== null
      ? `${bigIntLedger.disbursedSharePercent}% tổng tiền đã nhận`
      : "Chưa phát sinh tiền vào"
  const explainedNote =
    explainedPercent !== null
      ? `${explainedPercent}% tổng đã chi${bigIntLedger.unexplainedOutCount > 0 || bigIntLedger.unexplainedOutVnd > 0n ? " (giới hạn trung thực ≤ 99% khi còn khoản chưa giải trình)" : ""}`
      : "Chưa phát sinh khoản chi"

  lines.push(
    "| Chỉ tiêu | Giá trị | Ghi chú |",
    "| --- | --- | --- |",
    `| Mục tiêu chiến dịch | ${formatLedgerCell(goalAmountBigInt, bigIntLedger)} | Tiến độ mục tiêu: ${dossier.ledger.goalProgressPercent}% |`,
    `| Tổng tiền đã nhận vào tài khoản | ${formatLedgerCell(bigIntLedger.paidVnd, bigIntLedger)} | Bao gồm tiền ủng hộ và khoản vào khác |`,
    `| — Tiền ủng hộ / đóng góp | ${formatLedgerCell(bigIntLedger.donationsInVnd, bigIntLedger)} | ${formatCount(dossier.ledger.supportersCount)} lượt ủng hộ |`,
    `| — Đã khớp lượt ủng hộ | ${bigIntLedger.matchedIncomingVnd !== null ? formatLedgerCell(bigIntLedger.matchedIncomingVnd, bigIntLedger) : "Chưa có dữ liệu"} | Theo bảng tổng hợp minh bạch |`,
    `| — Chưa khớp lượt ủng hộ | ${bigIntLedger.unmatchedIncomingVnd !== null ? formatLedgerCell(bigIntLedger.unmatchedIncomingVnd, bigIntLedger) : "Chưa có dữ liệu"} | Tiền vào chưa gắn mã giao dịch ủng hộ |`,
    `| — Khoản vào khác không phải ủng hộ | ${formatLedgerCell(bigIntLedger.otherInVnd, bigIntLedger)} | Nạp thêm, hoàn phí, lãi ngân hàng, tài trợ đối ứng |`,
    `| Tổng đã chi / giải ngân | ${formatLedgerCell(bigIntLedger.disbursedVnd, bigIntLedger)} | ${disbursedShareNote} |`,
    `| — Đã giải trình chi | ${formatLedgerCell(bigIntLedger.explainedOutVnd, bigIntLedger)} | ${explainedNote} |`,
    `| — Chưa giải trình chi | ${formatLedgerCell(bigIntLedger.unexplainedOutVnd, bigIntLedger)} | ${formatCount(bigIntLedger.unexplainedOutCount)} giao dịch chưa giải trình |`,
    `| Tổng đã hoàn tiền | ${formatLedgerCell(bigIntLedger.refundedVnd, bigIntLedger)} | Tiền hoàn trả người ủng hộ / đồng hành |`,
    `| Số dư còn lại trên sổ cái | ${formatLedgerCell(bigIntLedger.remainingVnd, bigIntLedger)} | Tổng nhận − Đã chi − Đã hoàn (không âm) |`
  )

  if (dossier.ledger.ownTransferVnd > 0) {
    lines.push(
      `| Chuyển nội bộ giữa tài khoản chiến dịch | ${formatLedgerCell(parseNonNegativeBigInt(dossier.ledger.ownTransferVnd), bigIntLedger)} | Đã loại trừ khỏi tổng thu và tổng chi |`
    )
  }
  if (dossier.ledger.evidenceCount !== null) {
    lines.push(
      `| Số lượng chứng từ công khai | ${formatCount(dossier.ledger.evidenceCount)} | Hóa đơn, biên bản bàn giao, ảnh chứng từ đã công khai |`
    )
  }
  if (dossier.type === "back") {
    lines.push(
      `| Tổng cam kết ủng hộ (Back) | ${formatLedgerCell(parseNonNegativeBigInt(dossier.ledger.pledgedVnd), bigIntLedger)} | ${formatCount(dossier.ledger.backersCount)} người đồng hành |`
    )
    if (dossier.ledger.refundOwedVnd > 0) {
      lines.push(
        `| Số tiền còn phải hoàn trả | ${formatLedgerCell(parseNonNegativeBigInt(dossier.ledger.refundOwedVnd), bigIntLedger)} | Đang chờ hoàn tất hoàn tiền |`
      )
    }
  }

  lines.push(
    `| Trạng thái đối khớp sổ cái | ${bigIntLedger.isReconciled ? "Đã đối khớp (chính xác từng đồng)" : "Chưa đối khớp hoàn toàn"} | Đơn vị tài sản: ${escapeMarkdownCell(bigIntLedger.asset)} |`,
    ""
  )

  lines.push(...renderSponsorMatchesSection(dossier.sponsorMatches))

  lines.push("## 4. Lịch sử thay đổi tài khoản nhận công khai", "")
  if (dossier.accountChanges.length === 0) {
    lines.push("Không ghi nhận thay đổi tài khoản nhận.", "")
  } else {
    lines.push("| Thời điểm | Nội dung thay đổi (đã che số tài khoản) | Ghi chú công khai |")
    lines.push("| --- | --- | --- |")
    for (const change of dossier.accountChanges) {
      lines.push(
        `| ${escapeMarkdownCell(change.changedAtText)} | ${escapeMarkdownCell(change.description)} | ${escapeMarkdownCell(change.publicNote ?? "—")} |`
      )
    }
    lines.push("")
  }

  lines.push("## 5. Phân bổ chi theo danh mục", "")
  if (dossier.caveats.isBreakdownUnavailable) {
    lines.push("> Lưu ý: Không tải được dữ liệu phân bổ chi theo danh mục tại thời điểm xuất hồ sơ.", "")
  } else if (dossier.caveats.isBreakdownTruncated) {
    lines.push(
      `> Lưu ý cắt giới hạn: Bảng phân bổ theo danh mục chỉ quét ${formatCount(dossier.breakdownScannedRows ?? 0)} dòng tiền ra mới nhất (giới hạn ${formatCount(dossier.breakdownMaxRows ?? 0)} dòng).`,
      ""
    )
  }

  if (dossier.categories.length === 0) {
    lines.push("Chưa có dữ liệu phân bổ chi theo danh mục.", "")
  } else {
    lines.push("| Danh mục chi | Số tiền (VND) | Số giao dịch | Tỷ trọng (%) |")
    lines.push("| --- | --- | --- | --- |")
    for (const item of dossier.categories) {
      lines.push(
        `| ${escapeMarkdownCell(item.label)} | ${formatVndBigInt(parseNonNegativeBigInt(item.amountVnd))} | ${formatCount(item.transactionCount)} | ${item.sharePercent}% |`
      )
    }
    lines.push("")
  }

  lines.push(...renderMilestoneTableSection(dossier, bigIntLedger))

  if (hasPublishedImpactReport(dossier.impactReport)) {
    const impact = dossier.impactReport
    lines.push("## 7. Báo cáo tổng kết tác động (đã công bố)", "")
    lines.push(`- **Ngày công bố:** ${sanitizeInlineText(impact.publishedAtText)}`)
    if (impact.updatedAfterPublish && impact.updatedAtText) {
      lines.push(`- **Cập nhật gần nhất:** ${sanitizeInlineText(impact.updatedAtText)}`)
    }
    lines.push(`- **Bản đầy đủ độc lập trong gói hồ sơ:** \`${DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN}\``, "")
    lines.push(sanitizeMultilineText(impact.summary), "")
    if (impact.highlights.length > 0) {
      lines.push("### Chỉ số tác động nổi bật", "")
      for (const highlight of impact.highlights) {
        const label = sanitizeInlineText(highlight.label)
        const value = sanitizeInlineText(highlight.value)
        if (label && value) {
          lines.push(`- **${label}:** ${value}`)
        }
      }
      lines.push("")
    }
  }

  lines.push(
    "## Lưu ý pháp lý & Bảo vệ dữ liệu cá nhân",
    "",
    `- **Tham chiếu quy định:** ${DOSSIER_DECREE_REFERENCE}`,
    `- **Tuyên bố miễn trừ trách nhiệm:** ${CAMPAIGN_DOSSIER_DISCLAIMER}`,
    `- **Bảo vệ dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP):** ${DECREE_93_PRIVACY_NOTICE}`,
    ""
  )

  return lines.join("\n")
}

function buildMilestoneNote(
  row: DossierMilestoneRow,
  bigIntLedger: Decree93LedgerBigInt,
  milestoneSource: CampaignDossierModel["milestoneSource"],
  isTruncatedBreakdown: boolean
): string {
  const targetAmountText = formatLedgerAmount(parseNonNegativeBigInt(row.targetAmountVnd), bigIntLedger)
  const parts: string[] = [`Mục tiêu: ${targetAmountText}`]
  if (bigIntLedger.isNonVndCampaign && milestoneSource === "rollup") {
    parts.push(`Đơn vị: ${sanitizeInlineText(bigIntLedger.asset) || "ASSET"}`)
  }
  if (row.targetPercent !== null) {
    parts.push(`Đạt ${row.targetPercent}% mục tiêu`)
  }
  if (row.evidenceCount !== null) {
    parts.push(`${formatCount(row.evidenceCount)} chứng từ`)
  }
  if (isTruncatedBreakdown) {
    parts.push("Dữ liệu quét cắt giới hạn")
  }
  return parts.join(" · ")
}

function buildAllocationCsvContent(
  dossier: CampaignDossierModel,
  bigIntLedger: Decree93LedgerBigInt,
  statementExport: Decree93StatementExportMeta
): string {
  const rows: (readonly CsvCell[])[] = [DECREE_93_ALLOCATION_CSV_HEADERS]

  if (dossier.caveats.isBreakdownUnavailable) {
    rows.push([
      "Danh mục chi",
      "Không khả dụng",
      "",
      "",
      "",
      "Không tải được dữ liệu phân bổ chi tại thời điểm xuất hồ sơ.",
    ])
  } else if (dossier.categories.length === 0) {
    const emptyCategoryNote =
      bigIntLedger.isNonVndCampaign || bigIntLedger.excludedNonVndCount > 0
        ? "Chưa phát sinh khoản chi VND hợp lệ nào trên sao kê công khai."
        : "Chưa phát sinh khoản chi hợp lệ nào trên sao kê công khai."
    rows.push(["Danh mục chi", "Chưa có khoản chi", 0, 0, 0, emptyCategoryNote])
  } else {
    const truncatedSuffix = dossier.caveats.isBreakdownTruncated
      ? `Dữ liệu quét cắt giới hạn (${formatCount(dossier.breakdownScannedRows ?? 0)}/${formatCount(dossier.breakdownMaxRows ?? 0)} dòng chi)`
      : ""
    for (const item of dossier.categories) {
      const noteParts: string[] = []
      if (item.key === "unexplained") {
        noteParts.push("Khoản chi chưa giải trình")
      } else if (item.key === "returned_bank_fee") {
        noteParts.push("Phí ngân hàng giữ lại từ giao dịch bị trả lại")
      }
      if (truncatedSuffix) {
        noteParts.push(truncatedSuffix)
      }
      rows.push([
        "Danh mục chi",
        item.label,
        item.amountVnd,
        item.transactionCount,
        item.sharePercent,
        noteParts.join(" · "),
      ])
    }
  }

  if (dossier.milestones.length === 0) {
    if (dossier.milestoneSource === "none") {
      rows.push([
        "Mốc mục tiêu",
        "Không khả dụng",
        "",
        "",
        "",
        "Chưa có dữ liệu phân bổ theo mốc tại thời điểm xuất hồ sơ.",
      ])
    } else {
      rows.push([
        "Mốc mục tiêu",
        "Không có mốc mục tiêu",
        "",
        "",
        "",
        "Chiến dịch không khai báo mốc mục tiêu công khai.",
      ])
    }
  } else if (dossier.milestoneSource === "none") {
    for (const milestone of dossier.milestones) {
      rows.push([
        "Mốc mục tiêu",
        milestone.title,
        "",
        "",
        "",
        `Mục tiêu: ${formatLedgerAmount(parseNonNegativeBigInt(milestone.targetAmountVnd), bigIntLedger)} · Chưa có dữ liệu phân bổ giải ngân tại thời điểm xuất.`,
      ])
    }
  } else {
    const isTruncatedBreakdown = dossier.milestoneSource === "breakdown" && dossier.caveats.isBreakdownTruncated
    for (const milestone of dossier.milestones) {
      rows.push([
        "Mốc mục tiêu",
        milestone.title,
        milestone.disbursedVnd ?? "",
        milestone.disbursementCount ?? "",
        milestone.sharePercent ?? "",
        buildMilestoneNote(milestone, bigIntLedger, dossier.milestoneSource, isTruncatedBreakdown),
      ])
    }
    if (dossier.unassignedMilestoneVnd !== null && dossier.unassignedMilestoneVnd > 0) {
      const unassignedPrefix =
        bigIntLedger.isNonVndCampaign && dossier.milestoneSource === "rollup"
          ? `Đơn vị: ${sanitizeInlineText(bigIntLedger.asset) || "ASSET"} · `
          : ""
      rows.push([
        "Mốc mục tiêu",
        "Chưa gắn mốc mục tiêu",
        dossier.unassignedMilestoneVnd,
        dossier.unassignedMilestoneCount ?? "",
        dossier.unassignedMilestoneSharePercent ?? "",
        `${unassignedPrefix}Bao gồm khoản chi chưa gắn mốc, khoản chưa giải trình hoặc phí ngân hàng.`,
      ])
    }
  }

  if (bigIntLedger.isNonVndCampaign) {
    rows.push([
      "Ghi chú đối soát",
      `Tài sản phi VND (${bigIntLedger.asset})`,
      "",
      "",
      "",
      `Chiến dịch sử dụng đơn vị ${bigIntLedger.asset}; không cộng gộp vào tổng VND.`,
    ])
  }
  if (bigIntLedger.excludedNonVndCount > 0) {
    rows.push([
      "Ghi chú đối soát",
      "Dòng ngoại tệ bị loại khỏi bảng VND",
      "",
      bigIntLedger.excludedNonVndCount,
      "",
      "Các giao dịch ra có đơn vị khác VND được loại khỏi phân bổ VND.",
    ])
  }
  if (statementExport.truncated) {
    rows.push([
      "Ghi chú đối soát",
      "Sao kê CSV cắt giới hạn",
      "",
      statementExport.exportedRowCount,
      "",
      `Tệp ${DECREE_93_DOSSIER_FILES.STATEMENT_CSV} chỉ xuất ${formatCount(statementExport.exportedRowCount)}/${formatCount(statementExport.maxRows)} dòng mới nhất.`,
    ])
  }

  return buildCsv(rows)
}

function buildImpactReportMarkdownContent(
  dossier: CampaignDossierModel,
  impact: DossierImpactReport,
  reportUrl: string
): string {
  const lines: string[] = [
    `# Báo cáo tổng kết tác động — ${sanitizeInlineText(dossier.title)}`,
    "",
    `- **Chiến dịch:** ${sanitizeInlineText(dossier.title)} (\`${sanitizeInlineText(dossier.slug)}\`)`,
  ]

  if (dossier.organizer) {
    lines.push(`- **Đơn vị / Cá nhân tổ chức:** ${sanitizeInlineText(dossier.organizer.displayName)}`)
  }

  lines.push(
    `- **Ngày công bố:** ${sanitizeInlineText(impact.publishedAtText)} (\`${formatVietnamIsoTimestamp(impact.publishedAt)}\`)`
  )
  if (impact.updatedAfterPublish && impact.updatedAtText) {
    lines.push(`- **Cập nhật gần nhất sau công bố:** ${sanitizeInlineText(impact.updatedAtText)}`)
  }
  lines.push(`- **Báo cáo minh bạch trực tuyến:** ${reportUrl}`, "")

  lines.push("## Tóm tắt kết quả thực hiện", "", sanitizeMultilineText(impact.summary), "")

  if (impact.highlights.length > 0) {
    const validHighlights = impact.highlights
      .map((item) => ({
        label: sanitizeInlineText(item.label),
        value: sanitizeInlineText(item.value),
      }))
      .filter((item) => item.label !== "" && item.value !== "")

    if (validHighlights.length > 0) {
      lines.push("## Các chỉ số tác động nổi bật", "", "| Chỉ số | Kết quả |", "| --- | --- |")
      for (const item of validHighlights) {
        lines.push(`| ${escapeMarkdownCell(item.label)} | ${escapeMarkdownCell(item.value)} |`)
      }
      lines.push("")
    }
  }

  lines.push("---", "", `Tham chiếu: ${DOSSIER_DECREE_REFERENCE}`, "", DECREE_93_PRIVACY_NOTICE, "")

  return lines.join("\n")
}

function buildReadmeTxtContent(
  dossier: CampaignDossierModel,
  reportUrl: string,
  statementUrl: string,
  verifyUrl: string,
  statementExport: Decree93StatementExportMeta,
  includeImpactReport: boolean
): string {
  const snapshotVietnamIso = formatVietnamIsoTimestamp(dossier.generatedAtIso)
  const statementSuffix = statementExport.truncated
    ? ` (LƯU Ý: cắt giới hạn ${formatCount(statementExport.exportedRowCount)}/${formatCount(statementExport.maxRows)} dòng mới nhất)`
    : ` (${formatCount(statementExport.exportedRowCount)} giao dịch)`

  const lines: string[] = [
    `HỒ SƠ MINH BẠCH CÔNG KHAI THEO ${DOSSIER_DECREE_REFERENCE.toUpperCase()}`,
    "================================================================",
    "",
    `Chiến dịch       : ${sanitizeInlineText(dossier.title)} (${sanitizeInlineText(dossier.slug)})`,
    `Trạng thái       : ${sanitizeInlineText(dossier.statusLabel)} (${dossier.status})`,
    `Thời điểm xuất   : ${sanitizeInlineText(dossier.generatedAtText)} (${snapshotVietnamIso})`,
    "",
    "1. DANH MỤC TỆP TRONG GÓI HỒ SƠ",
    "-------------------------------",
    `- ${DECREE_93_DOSSIER_FILES.SUMMARY_JSON}: Tóm tắt sổ cái công khai (số tiền VND ghi chính xác từng đồng dạng chuỗi số nguyên, không chứa dữ liệu cá nhân).`,
    `- ${DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN}: Báo cáo minh bạch tài chính định dạng Markdown.`,
    `- ${DECREE_93_DOSSIER_FILES.STATEMENT_CSV}: Sao kê giao dịch công khai chuẩn tiếng Việt cho Excel, đã vô hiệu hóa công thức bảng tính${statementSuffix}.`,
    `- ${DECREE_93_DOSSIER_FILES.ALLOCATION_CSV}: Phân bổ giải ngân theo danh mục chi và mốc mục tiêu.`,
  ]

  if (includeImpactReport) {
    lines.push(`- ${DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN}: Báo cáo tổng kết tác động đã công bố.`)
  }

  lines.push(
    "- MANIFEST.txt: Bảng mã băm SHA-256 của từng tệp trong gói hồ sơ.",
    `- ${DECREE_93_DOSSIER_FILES.README_TXT}: Tài liệu hướng dẫn đọc và kiểm chứng toàn vẹn này.`,
    "",
    "2. KIỂM CHỨNG TOÀN VẸN SHA-256",
    "------------------------------",
    "Cách 1 — Kiểm chứng trực tiếp trên trình duyệt (100% cục bộ, không tải tệp lên máy chủ):",
    `  ${verifyUrl}`,
    "",
    "Cách 2 — Kiểm chứng ngoại tuyến bằng dòng lệnh (giải nén gói .zip và chạy trong thư mục vừa giải nén):",
    "  macOS / Linux : shasum -a 256 -c MANIFEST.txt",
    "  Linux (GNU)   : sha256sum -c MANIFEST.txt",
    "",
    "3. PHẠM VI Ý NGHĨA CỦA MÃ BĂM SHA-256 & ĐỐI CHIẾU TRỰC TUYẾN",
    "------------------------------------------------------------",
    "Mã băm SHA-256 trong MANIFEST.txt chứng minh tính toàn vẹn từng byte của các tệp",
    "kể từ thời điểm Give xuất gói hồ sơ (phát hiện mọi chỉnh sửa sau khi tải về).",
    "SHA-256 KHÔNG chứng minh số dư tài khoản tại thời điểm sau khi xuất và KHÔNG thay thế",
    "báo cáo kiểm toán độc lập hay xác nhận pháp lý của cơ quan nhà nước có thẩm quyền.",
    "",
    "Để đối chiếu số liệu mới nhất và từng giao dịch gốc theo thời gian thực, truy cập:",
    `  - Báo cáo công khai : ${reportUrl}`,
    `  - Sao kê trực tuyến : ${statementUrl}`,
    "",
    "4. BẢO VỆ DỮ LIỆU CÁ NHÂN",
    "-------------------------",
    DECREE_93_PRIVACY_NOTICE,
    ""
  )

  return lines.join("\n")
}

/**
 * Deterministically serializes the text files of a Decree 93/2021 public dossier
 * bundle (`01-tom-tat-nghi-dinh-93.json`, `02-bao-cao-minh-bach.md`,
 * `04-phan-bo-giai-ngan.csv`, conditional `05-bao-cao-tong-ket.md`, and `README.txt`).
 *
 * The companion `03-sao-ke-cong-khai.csv` is loaded server-side via
 * `loadPublicStatementCsvSnapshot` and `MANIFEST.txt` is appended during ZIP assembly.
 */
export function buildDecree93DossierFiles(input: BuildDecree93DossierFilesInput): readonly Decree93DossierTextFile[] {
  const { dossier, bigIntLedger } = input
  const fallbackOrigin = sanitizeDecree93Origin(dossier.links.reportUrl)
  const safeReportUrl = sanitizeHttpUrl(input.reportUrl, `${fallbackOrigin}${dossier.links.reportPath}`)
  const safeStatementUrl = sanitizeHttpUrl(input.statementUrl, `${fallbackOrigin}${dossier.links.statementPath}`)
  const defaultVerifyUrl = `${sanitizeDecree93Origin(safeReportUrl)}/minh-bach#kiem-chung-ho-so`
  const safeVerifyUrl = sanitizeHttpUrl(input.verifyUrl, defaultVerifyUrl)
  const statementExport = normalizeStatementExportMeta(input.statementExport)

  const includeImpactReport = hasPublishedImpactReport(dossier.impactReport)

  const files: Decree93DossierTextFile[] = [
    {
      name: DECREE_93_DOSSIER_FILES.SUMMARY_JSON,
      content: buildSummaryJsonContent(dossier, bigIntLedger, safeReportUrl, safeStatementUrl, statementExport),
    },
    {
      name: DECREE_93_DOSSIER_FILES.REPORT_MARKDOWN,
      content: buildReportMarkdownContent(dossier, bigIntLedger, safeReportUrl, safeStatementUrl, statementExport),
    },
    {
      name: DECREE_93_DOSSIER_FILES.ALLOCATION_CSV,
      content: buildAllocationCsvContent(dossier, bigIntLedger, statementExport),
    },
  ]

  if (includeImpactReport && dossier.impactReport) {
    files.push({
      name: DECREE_93_DOSSIER_FILES.IMPACT_REPORT_MARKDOWN,
      content: buildImpactReportMarkdownContent(dossier, dossier.impactReport, safeReportUrl),
    })
  }

  files.push({
    name: DECREE_93_DOSSIER_FILES.README_TXT,
    content: buildReadmeTxtContent(
      dossier,
      safeReportUrl,
      safeStatementUrl,
      safeVerifyUrl,
      statementExport,
      includeImpactReport
    ),
  })

  return files
}
