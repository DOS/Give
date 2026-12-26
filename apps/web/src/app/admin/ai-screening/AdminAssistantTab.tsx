"use client"

import { useId } from "react"

import { DosClawChatPanel } from "@/components/assistant/DosClawChatPanel"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  RISK_LEVEL_LABELS_VI,
  SCREENING_PILLARS,
  type RiskLevel,
  type RiskSignal,
  type ScreeningLinkFetchStatus,
  type ScreeningReport,
  type SignalSeverity,
} from "@/lib/ai-screening/types"
import type { CampaignType } from "@/lib/campaigns"
import { DOSCLAW_CHAT_MAX_MESSAGE_CHARS } from "@/lib/dosclaw-chat/types"

/**
 * Scope notice displayed inside the Admin DOS Claw Investigation Assistant
 * (`DOS/Give#576`) reminding staff of Decree 13/2023 PII minimization and
 * strict reporter anonymity.
 */
export const ADMIN_ASSISTANT_SCOPE_NOTICE_VI =
  "Phiên thẩm định nội bộ cho quản trị viên — dữ liệu nhạy cảm được lọc theo Nghị định 13 và giữ ẩn danh người báo cáo."

const CAMPAIGN_TYPE_LABEL_VI: Readonly<Record<CampaignType, string>> = {
  give: "Từ thiện",
  back: "Dự án sáng tạo",
}

const DOSAFE_STATUS_SUMMARY_VI: Readonly<Record<ScreeningReport["dosafe"]["status"], string>> = {
  ok: "đã đối chiếu",
  partial: "đối chiếu một phần",
  skipped: "bỏ qua",
  unavailable: "tạm thời không khả dụng",
  rate_limited: "giới hạn tốc độ",
}

const RISK_TONE: Readonly<Record<RiskLevel, BadgeTone>> = {
  low: "brand",
  medium: "warning",
  high: "danger",
  critical: "danger",
}

const SEVERITY_PRIORITY: Readonly<Record<SignalSeverity, number>> = {
  flag: 0,
  warn: 1,
  info: 2,
  pass: 3,
}

const LINK_FETCH_STATUS_CONTEXT_VI: Readonly<Record<ScreeningLinkFetchStatus, string>> = {
  fetched: "đã đọc nội dung công khai",
  oembed: "đã đọc siêu dữ liệu công khai (oEmbed)",
  login_wall: "bị chặn đăng nhập (login wall)",
  blocked: "bị chặn an toàn (SSRF)",
  timeout: "quá thời gian truy xuất",
  error: "không truy xuất được",
  skipped: "bỏ qua truy xuất ngoài",
}

const MAX_TITLE_CHARS = 160
const MAX_SIGNAL_TITLE_CHARS = 120
const MAX_TOP_SIGNALS = 5
const MAX_MISSING_FACTS = 4
const MAX_SCAM_INDICATORS = 4
const MAX_ACCURACY_ASSESSMENT_CHARS = 220

/**
 * Removes raw PII (emails, UUIDs, CCCD/CMND, bank account numbers, phone
 * numbers, and URL query/hash tokens) from free text before inserting it into
 * an AI assistant context prompt, in compliance with Decree 13/2023 and Give
 * reporter anonymity rules.
 */
export function scrubPiiFromContextText(raw: string, maxChars?: number): string {
  let cleaned = raw
    // Strip URL query strings and fragments to prevent leaking tokens/secrets
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, "$1")
    // Emails
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[đã ẩn email]")
    // UUIDs (e.g., user/reporter/organizer IDs)
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[đã ẩn mã]")
    // Explicitly labeled national IDs (CCCD/CMND)
    .replace(/(?:cccd|cmnd|cmt|căn\s*cước)\s*[:#-]?\s*(?:\d[\s.-]?){8,14}/gi, "[đã ẩn CCCD]")
    // Explicitly labeled bank account numbers or DOSafe BANK:ACCOUNT tokens
    .replace(/(?:stk|số\s*tài\s*khoản|tài\s*khoản)\s*[:#-]?\s*(?:\d[\s.-]?){6,20}/gi, "[đã ẩn STK]")
    .replace(/\b[A-Z]{2,8}:(?:\d[\s.-]?){6,20}\b/g, "[đã ẩn STK]")
    // Vietnamese phone numbers (+84 / 84 / 0 followed by 8-10 digits with optional separators)
    .replace(/(?<!\d)(?:\+?84[\s.-]?[1-9]|0[1-9])(?:[\s.-]?\d){7,9}(?!\d)/g, "[đã ẩn SĐT]")
    // Remaining long numeric sequences (CCCD 9/12 digits, raw bank account numbers)
    .replace(/(?<!\d)\d{8,20}(?!\d)/g, "[đã ẩn dãy số]")
    // Grouped numeric sequences (e.g., 1903 4567 8901 or 0011-0123-45678) without matching YYYY-MM-DD
    .replace(/(?<!\d)(?:\d{3,4}[\s-]){2,4}\d{2,6}(?!\d)/g, "[đã ẩn dãy số]")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()

  if (maxChars !== undefined && cleaned.length > maxChars) {
    cleaned = `${cleaned.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`
  }

  return cleaned
}

export interface AdminCampaignContextPromptInput {
  campaignTitle: string
  campaignType?: CampaignType | null
  report?: ScreeningReport | null
  openReportCount?: number
  openReportReasons?: readonly string[]
}

function collectTopNonPiiSignalTitles(report: ScreeningReport): string[] {
  const seen = new Set<string>()
  const collected: RiskSignal[] = []

  for (const pillarKey of SCREENING_PILLARS) {
    for (const signal of report.pillars[pillarKey].signals) {
      if (seen.has(signal.id)) continue
      seen.add(signal.id)
      collected.push(signal)
    }
  }

  for (const signal of report.signals) {
    if (seen.has(signal.id)) continue
    seen.add(signal.id)
    collected.push(signal)
  }

  collected.sort((a, b) => SEVERITY_PRIORITY[a.severity] - SEVERITY_PRIORITY[b.severity])

  const attentionSignals = collected.filter((signal) => signal.severity === "flag" || signal.severity === "warn")
  const source = attentionSignals.length > 0 ? attentionSignals : collected.slice(0, 2)

  return source
    .slice(0, MAX_TOP_SIGNALS)
    .map((signal) => scrubPiiFromContextText(signal.titleVi, MAX_SIGNAL_TITLE_CHARS))
    .filter((title) => title.length > 0)
}

/**
 * Builds a sanitized, non-PII Vietnamese investigation prompt for the Admin
 * DOS Claw assistant from campaign metadata and optional 4-layer screening
 * results.
 *
 * Security & privacy invariants:
 * - Includes ONLY campaign title/type, risk score/band, top non-PII signal
 *   titles, DOSafe status, and aggregated open-report reason categories.
 * - NEVER accepts or emits raw phone numbers, full bank account numbers,
 *   email addresses, CCCD, reporter IDs, or free-text reporter details.
 */
export function buildAdminCampaignContextPrompt(input: AdminCampaignContextPromptInput): string {
  const safeTitle = scrubPiiFromContextText(input.campaignTitle, MAX_TITLE_CHARS) || "Chiến dịch cần thẩm định"
  const typeLabel = input.campaignType ? CAMPAIGN_TYPE_LABEL_VI[input.campaignType] : null

  const lines: string[] = [
    typeLabel
      ? `Hỗ trợ thẩm định nội bộ chiến dịch "${safeTitle}" (loại: ${typeLabel}).`
      : `Hỗ trợ thẩm định nội bộ chiến dịch "${safeTitle}".`,
  ]

  if (input.report) {
    const { report } = input
    const riskBandLabel = RISK_LEVEL_LABELS_VI[report.riskLevel]
    const dosafeStatusLabel = DOSAFE_STATUS_SUMMARY_VI[report.dosafe.status]
    const flaggedCount = report.dosafe.verdicts.filter((verdict) => verdict.flagged).length
    const dosafeClause =
      flaggedCount > 0 ? `${dosafeStatusLabel}, ${flaggedCount} thực thể có cờ cảnh báo` : dosafeStatusLabel

    lines.push(
      `Kết quả sàng lọc 4 lớp: điểm rủi ro ${report.overallScore}/100 (${riskBandLabel}); trạng thái DOSafe: ${dosafeClause}.`
    )

    const topSignals = collectTopNonPiiSignalTitles(report)
    if (topSignals.length > 0) {
      lines.push(`Các tín hiệu nổi bật cần kiểm chứng: ${topSignals.join("; ")}.`)
    }

    if (report.completeness) {
      const clampedCompleteness = Number.isFinite(report.completeness.score)
        ? Math.max(0, Math.min(100, Math.round(report.completeness.score)))
        : 0
      const safeMissing = report.completeness.missingFactsVi
        .slice(0, MAX_MISSING_FACTS)
        .map((fact) => scrubPiiFromContextText(fact, 80))
        .filter((fact) => fact.length > 0)
      const missingClause = safeMissing.length > 0 ? `; còn thiếu: ${safeMissing.join("; ")}` : ""
      lines.push(
        `Độ đầy đủ dữ liệu đối chiếu: ${clampedCompleteness}% (${report.completeness.providedCount} nhóm thông tin${missingClause}).`
      )
    }

    if (report.linkInspection) {
      const link = report.linkInspection
      const safePlatform = scrubPiiFromContextText(link.platformLabelVi, 40) || "Liên kết"
      const safeDomain = scrubPiiFromContextText(link.domain, 80)
      const safeFinalDomain =
        link.finalDomain && link.finalDomain !== link.domain ? scrubPiiFromContextText(link.finalDomain, 80) : ""
      const statusLabel = LINK_FETCH_STATUS_CONTEXT_VI[link.fetchStatus]
      const flags: string[] = [link.isHttps ? "HTTPS" : "không dùng HTTPS"]
      if (link.truncated && (link.fetchStatus === "fetched" || link.fetchStatus === "oembed")) {
        flags.push("chỉ đọc phần đầu trang do vượt giới hạn dung lượng")
      }
      if (link.isShortener) flags.push("liên kết rút gọn")
      if (safeFinalDomain) flags.push(`chuyển hướng sang ${safeFinalDomain}`)
      if (link.dosafeVerifiedExact) flags.push("DOSafe đã đối chiếu URL")
      if (link.extractedPhoneCount > 0 || link.extractedBankAccountCount > 0) {
        flags.push(`trích xuất ${link.extractedPhoneCount} SĐT và ${link.extractedBankAccountCount} STK`)
      }
      const domainClause = safeDomain ? `, tên miền ${safeDomain}` : ""
      lines.push(`Kiểm tra liên kết (${safePlatform}${domainClause}): ${statusLabel} (${flags.join("; ")}).`)
    }

    if (report.ai.accuracyAssessmentVi) {
      const safeAccuracy = scrubPiiFromContextText(
        report.ai.accuracyAssessmentVi,
        MAX_ACCURACY_ASSESSMENT_CHARS
      ).replace(/\.+$/, "")
      if (safeAccuracy) {
        lines.push(`Đánh giá độ chính xác AI: ${safeAccuracy}.`)
      }
    }

    if (report.ai.scamIndicatorsVi && report.ai.scamIndicatorsVi.length > 0) {
      const safeIndicators = report.ai.scamIndicatorsVi
        .slice(0, MAX_SCAM_INDICATORS)
        .map((indicator) => scrubPiiFromContextText(indicator, MAX_SIGNAL_TITLE_CHARS).replace(/\.+$/, ""))
        .filter((indicator) => indicator.length > 0)
      if (safeIndicators.length > 0) {
        lines.push(`Dấu hiệu nghi vấn AI phát hiện: ${safeIndicators.join("; ")}.`)
      }
    }
  }

  if (input.openReportCount && input.openReportCount > 0) {
    const safeReasons = (input.openReportReasons ?? [])
      .map((reason) => scrubPiiFromContextText(reason, 80))
      .filter((reason) => reason.length > 0)
    const reasonsClause = safeReasons.length > 0 ? ` (nhóm lý do: ${safeReasons.join(", ")})` : ""
    lines.push(`Chiến dịch hiện có ${input.openReportCount} báo cáo cộng đồng đang mở${reasonsClause}.`)
  }

  lines.push(
    "Hãy phân tích các điểm cần xác minh theo Nghị định 93/2021/NĐ-CP, dấu hiệu rủi ro cần đối chiếu và danh sách kiểm tra thủ công cho quản trị viên (không dùng thông tin cá nhân nhạy cảm và giữ ẩn danh người báo cáo)."
  )

  return scrubPiiFromContextText(lines.join("\n"), DOSCLAW_CHAT_MAX_MESSAGE_CHARS)
}

export interface AdminAssistantCampaignContext {
  campaignId: string
  campaignTitle: string
  campaignType?: CampaignType | null
  riskScore?: number
  riskLevel?: RiskLevel
  dosafeStatus?: ScreeningReport["dosafe"]["status"]
  completenessScore?: number
  scamIndicatorCount?: number
  openReportCount?: number
  initialContextPrompt: string
}

export interface AdminAssistantTabProps {
  linkedCampaign: AdminAssistantCampaignContext | null
  onClearCampaignContext: () => void
  /** Optional `fetch` override forwarded to `DosClawChatPanel` for tests. */
  fetchImpl?: typeof fetch
}

/**
 * Admin DOS Claw Investigation Assistant tab (`DOS/Give#576`) mounted inside
 * `/admin/ai-screening`. Uses flat `bg-surface` layout (zero nested `.card`),
 * Give semantic tokens only, and `min-h-11` interactive targets.
 */
export function AdminAssistantTab({ linkedCampaign, onClearCampaignContext, fetchImpl }: AdminAssistantTabProps) {
  const headingId = useId()
  const safeLinkedTitle = linkedCampaign
    ? scrubPiiFromContextText(linkedCampaign.campaignTitle, MAX_TITLE_CHARS) || "Chiến dịch đang chọn"
    : null

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-6" data-admin-assistant-tab>
      {/* Flat borderless context strip (DESIGN.md: zero nested .card .card) */}
      <div className="min-w-0 space-y-4 rounded-md bg-surface p-4 sm:p-6" data-admin-assistant-context>
        <div className="min-w-0 space-y-1">
          <div className="flex items-start gap-2">
            <h2 id={headingId} className="min-w-0 flex-1 text-h2">
              Trợ lý DOS Claw hỗ trợ điều tra &amp; thẩm định
            </h2>
            <InfoTip
              id="admin-assistant-policy-info"
              label="Phạm vi hỗ trợ và nguyên tắc bảo vệ dữ liệu cá nhân của DOS Claw"
              className="mt-1 shrink-0"
            >
              Trao đổi trực tiếp với DOS Claw về quy định Nghị định 93/2021/NĐ-CP, cờ đỏ gian lận và danh sách kiểm tra
              thủ công. Hệ thống chỉ truyền ngữ cảnh chiến dịch đã lược bỏ dữ liệu cá nhân nhạy cảm và luôn giữ ẩn danh
              người báo cáo theo Nghị định 13/2023/NĐ-CP.
            </InfoTip>
          </div>
          <p className="max-w-[68ch] text-sm text-muted">
            Hỏi đáp về Nghị định 93/2021/NĐ-CP, dấu hiệu rủi ro và danh sách kiểm tra thủ công.
          </p>
        </div>

        {linkedCampaign && safeLinkedTitle ? (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-primary-soft px-4 py-3"
            data-linked-campaign-pill
            data-campaign-id={linkedCampaign.campaignId}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Badge tone="brand" wrap>
                  Đang gắn ngữ cảnh chiến dịch
                </Badge>
                {linkedCampaign.campaignType && (
                  <Badge tone="neutral" wrap>
                    {CAMPAIGN_TYPE_LABEL_VI[linkedCampaign.campaignType]}
                  </Badge>
                )}
                {linkedCampaign.riskScore !== undefined && linkedCampaign.riskLevel && (
                  <Badge tone={RISK_TONE[linkedCampaign.riskLevel]} wrap className="tabular-nums">
                    {linkedCampaign.riskScore}/100 · {RISK_LEVEL_LABELS_VI[linkedCampaign.riskLevel]}
                  </Badge>
                )}
                {linkedCampaign.completenessScore !== undefined &&
                  Number.isFinite(linkedCampaign.completenessScore) && (
                    <Badge tone="neutral" wrap className="tabular-nums" data-linked-completeness>
                      Độ đầy đủ {Math.max(0, Math.min(100, Math.round(linkedCampaign.completenessScore)))}%
                    </Badge>
                  )}
                {linkedCampaign.scamIndicatorCount !== undefined && linkedCampaign.scamIndicatorCount > 0 && (
                  <Badge tone="danger" wrap className="tabular-nums" data-linked-scam-indicators>
                    {linkedCampaign.scamIndicatorCount} dấu hiệu AI
                  </Badge>
                )}
                {linkedCampaign.openReportCount !== undefined && linkedCampaign.openReportCount > 0 && (
                  <Badge tone="danger" wrap className="tabular-nums">
                    {linkedCampaign.openReportCount} báo cáo mở
                  </Badge>
                )}
              </div>
              <p className="text-sm font-semibold break-words text-fg" data-linked-campaign-title>
                {safeLinkedTitle}
              </p>
            </div>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onClearCampaignContext}
              className="min-h-11 shrink-0"
              data-clear-campaign-context
            >
              Gỡ ngữ cảnh chiến dịch
            </Button>
          </div>
        ) : (
          <p className="max-w-[68ch] text-sm text-muted" data-general-assistant-hint>
            Chưa gắn chiến dịch cụ thể — bạn có thể đặt câu hỏi thẩm định tổng quát hoặc chọn{" "}
            <strong className="font-semibold text-fg">“Hỏi DOS Claw về chiến dịch này”</strong> từ hàng chờ thẩm định để
            đối chiếu sâu một chiến dịch.
          </p>
        )}
      </div>

      {/* Streaming DOS Claw panel in admin mode (secondary send button keeps 0 extra primary CTAs) */}
      <DosClawChatPanel
        key={linkedCampaign?.campaignId ?? "general"}
        mode="admin"
        campaignId={linkedCampaign?.campaignId}
        initialContextPrompt={linkedCampaign?.initialContextPrompt}
        sendButtonVariant="secondary"
        compact={false}
        headingLevel="h3"
        scopeNoticeVi={ADMIN_ASSISTANT_SCOPE_NOTICE_VI}
        fetchImpl={fetchImpl}
      />
    </section>
  )
}
