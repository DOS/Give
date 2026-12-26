"use client"

import clsx from "clsx"
import Link from "next/link"
import { useActionState, useId, useRef, useState, useTransition, type KeyboardEvent } from "react"

import { AccountStatusBadge, StatusBadge, TypeBadge, VerificationBadge } from "@/components/badges"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { EmptyState } from "@/components/ui/EmptyState"
import { Field } from "@/components/ui/Field"
import { ChevronDownIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Progress, type ProgressTone } from "@/components/ui/Progress"
import {
  DOSAFE_ORGANIZATION_VERDICT_NOTE_VI,
  dosafeBankCodeFromBin,
  dosafeVerdictBadgeTone,
  formatDosafeEntityTypeVi,
  formatDosafeVerdictLabelVi,
  PILLAR_LABELS_VI,
  RISK_LEVEL_LABELS_VI,
  SCREENING_DISCLAIMER_VI,
  SCREENING_PILLARS,
  type RiskLevel,
  type RiskSignal,
  type ScreeningLinkFetchStatus,
  type ScreeningReport,
  type SignalSeverity,
} from "@/lib/ai-screening/types"
import { BANKS } from "@/lib/banks"
import type { CampaignType } from "@/lib/campaigns"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { ACCOUNT_KIND_LABELS } from "@/lib/receiving-accounts"

import { AdminSection, Fact, Facts, ItemCard, ItemList } from "../_components/ui"
import {
  AdminAssistantTab,
  buildAdminCampaignContextPrompt,
  type AdminAssistantCampaignContext,
} from "./AdminAssistantTab"
import { OrgVerificationCard } from "./OrgVerificationCard"
import type {
  AdminScreeningActionResult,
  AdminScreeningInitialTarget,
  AdminScreeningTab,
  QueueAccountSummary,
  QueueCampaignSummary,
  QueueReportSummary,
} from "./types"

const RISK_TONE: Record<RiskLevel, BadgeTone> = {
  low: "brand",
  medium: "warning",
  high: "danger",
  critical: "danger",
}

const SEVERITY_TONE: Record<SignalSeverity, BadgeTone> = {
  pass: "brand",
  info: "neutral",
  warn: "warning",
  flag: "danger",
}

const SEVERITY_LABEL_VI: Record<SignalSeverity, string> = {
  pass: "Đạt",
  info: "Thông tin",
  warn: "Lưu ý",
  flag: "Cảnh báo",
}

const SIGNAL_SOURCE_LABEL_VI: Record<RiskSignal["source"], string> = {
  rules: "Quy tắc NĐ 93",
  give_db: "Đối chiếu Give DB",
  dosafe: "DOSafe",
  ai: "Phân tích AI",
}

const DOSAFE_STATUS_LABEL_VI: Record<ScreeningReport["dosafe"]["status"], string> = {
  ok: "DOSafe: đã đối chiếu",
  partial: "DOSafe: đối chiếu một phần",
  skipped: "DOSafe: bỏ qua",
  unavailable: "DOSafe: tạm thời không khả dụng",
  rate_limited: "DOSafe: giới hạn tốc độ",
}

const AI_STATUS_LABEL_VI: Record<ScreeningReport["ai"]["status"], string> = {
  ok: "AI: đã phân tích",
  skipped_no_key: "AI: chưa cấu hình khóa",
  skipped: "AI: bỏ qua",
  timeout: "AI: quá thời gian chờ",
  error: "AI: tạm thời không khả dụng",
}

const LINK_FETCH_STATUS_LABEL_VI: Readonly<Record<ScreeningLinkFetchStatus, string>> = {
  fetched: "Đã đọc nội dung công khai",
  oembed: "Đã đọc siêu dữ liệu công khai (oEmbed)",
  login_wall: "Bị chặn đăng nhập (login wall)",
  blocked: "Bị chặn an toàn (SSRF)",
  timeout: "Quá thời gian truy xuất",
  error: "Không truy xuất được",
  skipped: "Bỏ qua truy xuất ngoài",
}

const LINK_FETCH_STATUS_TONE: Readonly<Record<ScreeningLinkFetchStatus, BadgeTone>> = {
  fetched: "brand",
  oembed: "brand",
  login_wall: "warning",
  blocked: "danger",
  timeout: "warning",
  error: "warning",
  skipped: "neutral",
}

function completenessMeta(score: number): {
  clamped: number
  labelVi: string
  badgeTone: BadgeTone
  progressTone: ProgressTone
} {
  const clamped = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0
  if (clamped >= 75) {
    return { clamped, labelVi: "Dữ liệu đối chiếu khá đầy đủ", badgeTone: "brand", progressTone: "primary" }
  }
  if (clamped >= 40) {
    return { clamped, labelVi: "Dữ liệu đối chiếu một phần", badgeTone: "warning", progressTone: "warning" }
  }
  return { clamped, labelVi: "Thiếu nhiều dữ liệu đối chiếu", badgeTone: "danger", progressTone: "danger" }
}

const TAB_ORDER: readonly AdminScreeningTab[] = ["queue", "lookup", "assistant"] as const

function ScreeningReportPanel({
  result,
  campaignId,
  campaignTitle,
  onAskAssistant,
}: {
  result: Extract<AdminScreeningActionResult, { ok: true }>
  campaignId?: string
  campaignTitle?: string
  onAskAssistant?: () => void
}) {
  const { report, targetLabel, remaining, limit } = result
  const attentionSignalCount = SCREENING_PILLARS.reduce(
    (sum, pillarKey) =>
      sum + report.pillars[pillarKey].signals.filter((s) => s.severity === "flag" || s.severity === "warn").length,
    0
  )
  const flaggedVerdictCount = report.dosafe.verdicts.filter(
    (v) => dosafeVerdictBadgeTone(v) === "danger" || v.clusterLinked
  ).length
  const scamIndicators = report.ai.scamIndicatorsVi ?? []
  const hasAiAudit = Boolean(
    report.ai.summaryVi ||
    report.ai.accuracyAssessmentVi ||
    scamIndicators.length > 0 ||
    report.ai.decree93Gaps.length > 0 ||
    report.ai.recommendedChecksVi.length > 0
  )
  const completeness = report.completeness ? completenessMeta(report.completeness.score) : null
  const linkInspection = report.linkInspection
  const hasDistinctRedirectDomain = Boolean(
    linkInspection?.finalDomain && linkInspection.finalDomain !== linkInspection.domain
  )

  return (
    <div className="space-y-4 border-t border-border pt-6" aria-live="polite">
      {/* Top verdict strip (borderless surface panel — DESIGN.md: zero nested bordered cards) */}
      <div className="space-y-3 rounded-md bg-surface p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge tone={RISK_TONE[report.riskLevel]} size="md" wrap>
                {RISK_LEVEL_LABELS_VI[report.riskLevel]}
              </Badge>
              <Badge tone="neutral" wrap>
                {DOSAFE_STATUS_LABEL_VI[report.dosafe.status]}
              </Badge>
              <Badge tone="neutral" wrap>
                {AI_STATUS_LABEL_VI[report.ai.status]}
              </Badge>
            </div>
            <h4 className="text-h3 break-words">
              {report.trustLabelVi} · <span className="text-muted">{targetLabel}</span>
            </h4>
            <p className="max-w-[68ch] text-sm text-fg">{report.summaryVi}</p>
          </div>
          <div className="shrink-0 text-left sm:text-right">
            <p className="text-sm text-muted">Điểm rủi ro tổng hợp</p>
            <p className="text-figure font-bold text-fg tabular-nums">
              {report.overallScore}
              <span className="text-base font-normal text-muted">/100</span>
            </p>
            <p className="text-xs text-muted tabular-nums">
              Kiểm tra lúc {formatDateTime(report.checkedAt)} · Còn {remaining}/{limit} lượt/giờ
            </p>
          </div>
        </div>

        {onAskAssistant && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <p className="max-w-[68ch] text-sm text-muted">
              Phân tích sâu tín hiệu rủi ro và danh sách kiểm tra theo Nghị định 93 với trợ lý điều tra.
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onAskAssistant}
              className="min-h-11 shrink-0"
              data-ask-dosclaw-campaign={campaignId}
              data-ask-dosclaw-source="screening-report"
            >
              Hỏi DOS Claw về chiến dịch này
              {campaignTitle && <span className="sr-only">: {campaignTitle}</span>}
            </Button>
          </div>
        )}
      </div>

      {/* Give v101 Completeness progress bar & missing facts (borderless surface panel) */}
      {report.completeness && completeness && (
        <div className="min-w-0 space-y-3 rounded-md bg-surface p-4" data-screening-section="completeness">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-sm font-semibold text-fg">
              Độ đầy đủ dữ liệu đối chiếu{" "}
              <span className="font-normal text-muted tabular-nums">
                ({report.completeness.providedCount} nhóm thông tin)
              </span>
            </p>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge tone={completeness.badgeTone} wrap data-completeness-tier>
                {completeness.labelVi}
              </Badge>
              <span className="text-sm font-semibold text-fg tabular-nums" data-completeness-score>
                {completeness.clamped}%
              </span>
            </div>
          </div>

          <Progress
            value={completeness.clamped}
            max={100}
            size="md"
            track="border"
            tone={completeness.progressTone}
            aria-label={`Độ đầy đủ dữ liệu đối chiếu ${completeness.clamped}%`}
          />

          {report.completeness.missingFactsVi.length > 0 ? (
            <div className="min-w-0 space-y-1.5" data-completeness-missing-facts>
              <p className="text-sm font-medium text-warning">Thông tin còn thiếu để đối chiếu đầy đủ</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-fg">
                {report.completeness.missingFactsVi.map((fact, idx) => (
                  <li key={idx} className="break-words">
                    {fact}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-muted">Đã có đủ các nhóm thông tin cơ bản để đối chiếu.</p>
          )}
        </div>
      )}

      {/* Give v101 Link Inspector summary (borderless surface panel, never renders untrusted links as clickable) */}
      {linkInspection && (
        <div className="min-w-0 space-y-3 rounded-md bg-surface p-4" data-screening-section="link-inspection">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-sm font-semibold text-fg">Kiểm tra liên kết (Link Inspector)</p>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge tone="neutral" wrap data-link-platform={linkInspection.platform}>
                {linkInspection.platformLabelVi}
              </Badge>
              <Badge
                tone={
                  linkInspection.truncated &&
                  (linkInspection.fetchStatus === "fetched" || linkInspection.fetchStatus === "oembed")
                    ? "warning"
                    : LINK_FETCH_STATUS_TONE[linkInspection.fetchStatus]
                }
                wrap
                data-link-fetch-status={linkInspection.fetchStatus}
              >
                {LINK_FETCH_STATUS_LABEL_VI[linkInspection.fetchStatus]}
              </Badge>
              <Badge
                tone={linkInspection.isHttps ? "brand" : "warning"}
                wrap
                data-link-https={linkInspection.isHttps ? "true" : "false"}
              >
                {linkInspection.isHttps ? "HTTPS" : "Không dùng HTTPS"}
              </Badge>
              {linkInspection.isShortener && (
                <Badge tone="warning" wrap data-link-shortener>
                  Liên kết rút gọn
                </Badge>
              )}
              {linkInspection.truncated &&
                (linkInspection.fetchStatus === "fetched" || linkInspection.fetchStatus === "oembed") && (
                  <Badge tone="warning" wrap data-link-truncated>
                    Chỉ đọc phần đầu
                  </Badge>
                )}
              {hasDistinctRedirectDomain && (
                <Badge tone="warning" wrap data-link-redirect>
                  Chuyển hướng tên miền
                </Badge>
              )}
              {linkInspection.dosafeVerifiedExact && (
                <Badge tone="neutral" wrap data-link-dosafe-exact>
                  DOSafe đã đối chiếu URL
                </Badge>
              )}
            </div>
          </div>

          <div className="min-w-0 space-y-1.5 rounded bg-raised p-3 text-sm">
            <p className="min-w-0 break-all text-fg">
              <span className="font-medium text-muted">Liên kết (đã ẩn tham số): </span>
              <span data-link-url-masked>{linkInspection.urlMasked}</span>
            </p>
            {hasDistinctRedirectDomain ? (
              <p className="min-w-0 break-words text-fg" data-link-redirect-chain>
                <span className="font-medium text-muted">Chuỗi chuyển hướng: </span>
                {linkInspection.domain} → {linkInspection.finalDomain}
              </p>
            ) : linkInspection.domain ? (
              <p className="min-w-0 break-words text-fg" data-link-domain>
                <span className="font-medium text-muted">Tên miền: </span>
                {linkInspection.domain}
              </p>
            ) : null}
            {linkInspection.pageTitle && (
              <p className="min-w-0 break-words text-fg" data-link-page-title>
                <span className="font-medium text-muted">Tiêu đề trang: </span>
                {linkInspection.pageTitle}
              </p>
            )}
            {(linkInspection.extractedPhoneCount > 0 || linkInspection.extractedBankAccountCount > 0) && (
              <p className="text-muted tabular-nums" data-link-extracted-counts>
                Trích xuất tự động: {linkInspection.extractedPhoneCount} SĐT ·{" "}
                {linkInspection.extractedBankAccountCount} STK ngân hàng
              </p>
            )}
            {linkInspection.fetchNoteVi && (
              <p className="max-w-[68ch] break-words text-muted" data-link-fetch-note>
                {linkInspection.fetchNoteVi}
              </p>
            )}
          </div>
        </div>
      )}

      {/* 4-pillar diagnostic breakdown inside named <details> disclosure */}
      <details className="group/pillars rounded-md bg-surface px-4 py-2" data-screening-section="pillars">
        <summary className="flex min-h-11 w-full min-w-0 cursor-pointer list-none flex-wrap items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
          <ChevronDownIcon
            width={20}
            height={20}
            className="shrink-0 -rotate-90 transition-transform duration-150 group-open/pillars:rotate-0 motion-reduce:transition-none"
          />
          <span>Phân tích 4 lớp thẩm định</span>
          {attentionSignalCount > 0 ? (
            <Badge tone="warning" wrap className="tabular-nums">
              {attentionSignalCount} điểm lưu ý
            </Badge>
          ) : (
            <Badge tone="neutral">4 lớp</Badge>
          )}
        </summary>
        <div className="mt-3 grid gap-4 pb-2 sm:grid-cols-2 [&>*]:min-w-0">
          {SCREENING_PILLARS.map((pillarKey) => {
            const pillar = report.pillars[pillarKey]
            return (
              <div key={pillarKey} className="space-y-3 rounded-md bg-raised p-4">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-fg">{PILLAR_LABELS_VI[pillarKey]}</p>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-fg tabular-nums">{pillar.score}/100</span>
                    {pillar.checked ? (
                      <Badge tone={RISK_TONE[pillar.level]} wrap>
                        {RISK_LEVEL_LABELS_VI[pillar.level]}
                      </Badge>
                    ) : (
                      <Badge tone="neutral" wrap>
                        Chưa kiểm tra
                      </Badge>
                    )}
                  </div>
                </div>

                {pillar.signals.length === 0 ? (
                  <p className="text-sm text-muted">
                    {pillar.checked
                      ? "Không ghi nhận tín hiệu bất thường ở lớp này."
                      : "Chưa có dữ liệu đầu vào cho lớp này."}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {pillar.signals.map((signal) => (
                      <li key={signal.id} className="space-y-1 text-sm">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <Badge tone={SEVERITY_TONE[signal.severity]} wrap>
                            {SEVERITY_LABEL_VI[signal.severity]}
                          </Badge>
                          <span className="text-xs text-muted">{SIGNAL_SOURCE_LABEL_VI[signal.source]}</span>
                        </div>
                        <p className="font-medium text-fg">{signal.titleVi}</p>
                        <p className="text-muted">{signal.detailVi}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      </details>

      {/* DOSafe entity verdicts inside named <details> disclosure */}
      {report.dosafe.verdicts.length > 0 && (
        <details className="group/dosafe rounded-md bg-surface px-4 py-2" data-screening-section="dosafe">
          <summary className="flex min-h-11 w-full min-w-0 cursor-pointer list-none flex-wrap items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/dosafe:rotate-0 motion-reduce:transition-none"
            />
            <span>Đối chiếu thực thể DOSafe ({report.dosafe.verdicts.length})</span>
            {flaggedVerdictCount > 0 && (
              <Badge tone="danger" wrap className="tabular-nums">
                {flaggedVerdictCount} cờ cảnh báo
              </Badge>
            )}
          </summary>
          <ul className="mt-2 divide-y divide-border pb-2">
            {report.dosafe.verdicts.map((verdict, index) => {
              const isOrganization = verdict.entityType.trim().toLowerCase() === "organization"
              return (
                <li
                  key={`${verdict.entityType}-${verdict.entityIdMasked}-${index}`}
                  className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm"
                  data-dosafe-verdict={verdict.entityType}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-semibold text-fg">{formatDosafeEntityTypeVi(verdict.entityType)}</span>
                      <span className="text-fg tabular-nums">{verdict.entityIdMasked}</span>
                      <Badge tone={dosafeVerdictBadgeTone(verdict)} wrap data-dosafe-verdict-badge>
                        {formatDosafeVerdictLabelVi(verdict)}
                      </Badge>
                      {verdict.clusterLinked && (
                        <Badge tone="danger" wrap>
                          Liên kết cụm lừa đảo
                        </Badge>
                      )}
                    </div>
                    {isOrganization && <p className="text-muted">{DOSAFE_ORGANIZATION_VERDICT_NOTE_VI}</p>}
                    {verdict.summary && <p className="text-fg">{verdict.summary}</p>}
                    {verdict.categories.length > 0 && (
                      <p className="text-muted">Phân loại: {verdict.categories.join(", ")}</p>
                    )}
                    {verdict.signals.length > 0 && (
                      <p className="text-muted">Tín hiệu: {verdict.signals.join(" · ")}</p>
                    )}
                  </div>
                  <span className="shrink-0 font-semibold text-fg tabular-nums">{verdict.riskScore}/100</span>
                </li>
              )
            })}
          </ul>
        </details>
      )}

      {/* AI structured audit, Decree 93 gaps, and human review checklist inside named <details> disclosure */}
      {hasAiAudit && (
        <details className="group/ai-audit rounded-md bg-surface px-4 py-2" data-screening-section="ai-audit">
          <summary className="flex min-h-11 w-full min-w-0 cursor-pointer list-none flex-wrap items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon
              width={20}
              height={20}
              className="shrink-0 -rotate-90 transition-transform duration-150 group-open/ai-audit:rotate-0 motion-reduce:transition-none"
            />
            <span>Nhận định AI &amp; khuyến nghị đối chiếu thủ công</span>
            {scamIndicators.length > 0 && (
              <Badge tone="danger" wrap className="tabular-nums" data-ai-scam-indicators-count>
                {scamIndicators.length} dấu hiệu nghi vấn
              </Badge>
            )}
            {report.ai.decree93Gaps.length > 0 && (
              <Badge tone="warning" wrap className="tabular-nums">
                {report.ai.decree93Gaps.length} điểm NĐ 93
              </Badge>
            )}
          </summary>
          <div className="mt-3 space-y-4 pb-2">
            {report.ai.summaryVi && <p className="max-w-[68ch] text-sm text-fg">{report.ai.summaryVi}</p>}

            {report.ai.accuracyAssessmentVi && (
              <div className="min-w-0 space-y-1 rounded bg-raised p-3" data-ai-accuracy-assessment>
                <p className="text-sm font-semibold text-fg">Đánh giá độ chính xác &amp; tính nhất quán (AI)</p>
                <p className="max-w-[68ch] text-sm break-words text-fg">{report.ai.accuracyAssessmentVi}</p>
              </div>
            )}

            {scamIndicators.length > 0 && (
              <div className="min-w-0 space-y-2 rounded bg-danger-soft p-3" data-ai-scam-indicators>
                <p className="text-sm font-semibold text-danger">Dấu hiệu nghi vấn / lừa đảo do AI phát hiện</p>
                <ul className="list-disc space-y-1 pl-5 text-sm text-fg">
                  {scamIndicators.map((indicator, i) => (
                    <li key={i} className="break-words">
                      {indicator}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {report.ai.decree93Gaps.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-warning">Điểm cần bổ sung theo Nghị định 93/2021/NĐ-CP</p>
                <ul className="list-disc space-y-1 pl-5 text-sm text-fg">
                  {report.ai.decree93Gaps.map((gap, i) => (
                    <li key={i}>{gap}</li>
                  ))}
                </ul>
              </div>
            )}

            {report.ai.recommendedChecksVi.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-fg">Gợi ý kiểm tra thủ công cho nhân sự Give</p>
                <ul className="list-disc space-y-1 pl-5 text-sm text-fg">
                  {report.ai.recommendedChecksVi.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </details>
      )}
    </div>
  )
}

export interface AiScreeningWorkbenchProps {
  canModerate: boolean
  canFinance: boolean
  initialTab: AdminScreeningTab
  initialTarget: AdminScreeningInitialTarget
  pendingCampaigns: readonly QueueCampaignSummary[]
  pendingAccounts: readonly QueueAccountSummary[]
  openReports: readonly QueueReportSummary[]
  queueLoadWarnings: readonly string[]
  screenCampaignAction: (campaignId: string) => Promise<AdminScreeningActionResult>
  screenAccountAction: (accountId: string) => Promise<AdminScreeningActionResult>
  runAdHocAction: (
    prevState: AdminScreeningActionResult | null,
    formData: FormData
  ) => Promise<AdminScreeningActionResult>
  /** Optional `fetch` override forwarded to `AdminAssistantTab` for tests. */
  fetchImpl?: typeof fetch
}

export function AiScreeningWorkbench({
  canModerate,
  canFinance,
  initialTab,
  initialTarget,
  pendingCampaigns,
  pendingAccounts,
  openReports,
  queueLoadWarnings,
  screenCampaignAction,
  screenAccountAction,
  runAdHocAction,
  fetchImpl,
}: AiScreeningWorkbenchProps) {
  const [activeTab, setActiveTab] = useState<AdminScreeningTab>(initialTab)
  const queueTabRef = useRef<HTMLButtonElement>(null)
  const lookupTabRef = useRef<HTMLButtonElement>(null)
  const assistantTabRef = useRef<HTMLButtonElement>(null)

  const [linkedCampaign, setLinkedCampaign] = useState<AdminAssistantCampaignContext | null>(() => {
    if (initialTab === "assistant" && initialTarget?.kind === "campaign") {
      const pendingMatch = pendingCampaigns.find((c) => c.id === initialTarget.id)
      const reportMatch = openReports.find((r) => r.campaignId === initialTarget.id)
      return {
        campaignId: initialTarget.id,
        campaignTitle: initialTarget.label,
        campaignType: pendingMatch?.type ?? null,
        openReportCount: reportMatch?.openCount,
        initialContextPrompt: buildAdminCampaignContextPrompt({
          campaignTitle: initialTarget.label,
          campaignType: pendingMatch?.type ?? null,
          openReportCount: reportMatch?.openCount,
          openReportReasons: reportMatch?.reasonLabels,
        }),
      }
    }
    return null
  })

  const [resultsByKey, setResultsByKey] = useState<Record<string, AdminScreeningActionResult>>({})
  const [loadingKey, setLoadingKey] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const [adHocResult, adHocFormAction, adHocPending] = useActionState(runAdHocAction, null)
  const [selectedBankBin, setSelectedBankBin] = useState("")
  const lookupHeadingId = useId()

  const totalQueueCount = pendingCampaigns.length + pendingAccounts.length + openReports.length

  function openAssistantForCampaign(params: {
    campaignId: string
    campaignTitle: string
    campaignType?: CampaignType | null
    report?: ScreeningReport | null
    openReportCount?: number
    openReportReasons?: readonly string[]
  }) {
    const initialContextPrompt = buildAdminCampaignContextPrompt({
      campaignTitle: params.campaignTitle,
      campaignType: params.campaignType ?? null,
      report: params.report ?? null,
      openReportCount: params.openReportCount,
      openReportReasons: params.openReportReasons,
    })

    setLinkedCampaign({
      campaignId: params.campaignId,
      campaignTitle: params.campaignTitle,
      campaignType: params.campaignType ?? null,
      riskScore: params.report?.overallScore,
      riskLevel: params.report?.riskLevel,
      dosafeStatus: params.report?.dosafe.status,
      completenessScore: params.report?.completeness?.score,
      scamIndicatorCount: params.report?.ai.scamIndicatorsVi?.length,
      openReportCount: params.openReportCount,
      initialContextPrompt,
    })
    setActiveTab("assistant")
    assistantTabRef.current?.focus()
    if (typeof assistantTabRef.current?.scrollIntoView === "function") {
      assistantTabRef.current.scrollIntoView({ block: "nearest", inline: "nearest" })
    }
  }

  function runCampaignScreening(key: string, campaignId: string) {
    setLoadingKey(key)
    startTransition(async () => {
      try {
        const result = await screenCampaignAction(campaignId)
        setResultsByKey((prev) => ({ ...prev, [key]: result }))
      } catch {
        setResultsByKey((prev) => ({
          ...prev,
          [key]: { ok: false, error: "Không thể kết nối máy chủ thẩm định AI. Vui lòng thử lại." },
        }))
      } finally {
        setLoadingKey((current) => (current === key ? null : current))
      }
    })
  }

  function runAccountScreening(key: string, accountId: string) {
    setLoadingKey(key)
    startTransition(async () => {
      try {
        const result = await screenAccountAction(accountId)
        setResultsByKey((prev) => ({ ...prev, [key]: result }))
      } catch {
        setResultsByKey((prev) => ({
          ...prev,
          [key]: { ok: false, error: "Không thể kết nối máy chủ thẩm định AI. Vui lòng thử lại." },
        }))
      } finally {
        setLoadingKey((current) => (current === key ? null : current))
      }
    })
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End") {
      event.preventDefault()
      const currentIndex = TAB_ORDER.indexOf(activeTab)
      const nextTab: AdminScreeningTab =
        event.key === "Home"
          ? TAB_ORDER[0]
          : event.key === "End"
            ? TAB_ORDER[TAB_ORDER.length - 1]
            : event.key === "ArrowRight"
              ? TAB_ORDER[(currentIndex + 1) % TAB_ORDER.length]
              : TAB_ORDER[(currentIndex - 1 + TAB_ORDER.length) % TAB_ORDER.length]
      setActiveTab(nextTab)
      const ref = nextTab === "queue" ? queueTabRef : nextTab === "lookup" ? lookupTabRef : assistantTabRef
      ref.current?.focus()
      if (typeof ref.current?.scrollIntoView === "function") {
        ref.current.scrollIntoView({ block: "nearest", inline: "nearest" })
      }
    }
  }

  const derivedDosafeCode = selectedBankBin ? dosafeBankCodeFromBin(selectedBankBin) : null
  const initialPhone = initialTarget?.kind === "phone" ? initialTarget.phone : ""
  const spotlightKey =
    initialTarget?.kind === "campaign"
      ? `spotlight:campaign:${initialTarget.id}`
      : initialTarget?.kind === "account"
        ? `spotlight:account:${initialTarget.id}`
        : null
  const spotlightResult = spotlightKey ? resultsByKey[spotlightKey] : undefined

  return (
    <div className="space-y-8">
      <div className="flex items-start gap-2 rounded-md bg-surface px-4 py-3 text-sm text-fg">
        <p className="min-w-0 flex-1">
          <strong className="font-semibold">AI &amp; DOSafe chỉ hỗ trợ kiểm duyệt</strong> — không tự động từ chối chiến
          dịch hay khóa tài khoản.
        </p>
        <InfoTip
          id="ai-screening-disclaimer-info"
          label="Lưu ý pháp lý về kết quả thẩm định AI & DOSafe"
          className="mt-0.5 shrink-0"
        >
          {SCREENING_DISCLAIMER_VI}
        </InfoTip>
      </div>

      {queueLoadWarnings.length > 0 && (
        <Callout tone="warning" title="Một phần hàng chờ chưa tải được đầy đủ">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {queueLoadWarnings.map((msg, idx) => (
              <li key={idx}>{msg}</li>
            ))}
          </ul>
        </Callout>
      )}

      {/* Accessible tablist following modern-web-guidance & DESIGN.md 6 */}
      <div className="border-b border-border">
        <div
          role="tablist"
          aria-label="Chế độ thẩm định AI"
          className="flex [scrollbar-width:none] gap-6 overflow-x-auto [-ms-overflow-style:none]"
        >
          <button
            ref={queueTabRef}
            type="button"
            role="tab"
            id="ai-tab-queue"
            aria-selected={activeTab === "queue"}
            tabIndex={activeTab === "queue" ? 0 : -1}
            onClick={() => setActiveTab("queue")}
            onKeyDown={handleTabKeyDown}
            className={clsx(
              "relative inline-flex min-h-11 shrink-0 items-center gap-2 pb-0.5 text-base font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-2",
              "after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:transition-colors after:duration-150",
              activeTab === "queue"
                ? "text-fg after:border-primary"
                : "text-muted after:border-transparent hover:text-fg hover:after:border-border"
            )}
          >
            <span>Hàng chờ cần thẩm định</span>
            <span className="text-sm text-muted tabular-nums">({totalQueueCount})</span>
          </button>

          <button
            ref={lookupTabRef}
            type="button"
            role="tab"
            id="ai-tab-lookup"
            aria-selected={activeTab === "lookup"}
            tabIndex={activeTab === "lookup" ? 0 : -1}
            onClick={() => setActiveTab("lookup")}
            onKeyDown={handleTabKeyDown}
            className={clsx(
              "relative inline-flex min-h-11 shrink-0 items-center gap-2 pb-0.5 text-base font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-2",
              "after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:transition-colors after:duration-150",
              activeTab === "lookup"
                ? "text-fg after:border-primary"
                : "text-muted after:border-transparent hover:text-fg hover:after:border-border"
            )}
          >
            <span>Tra cứu nhanh thực thể (DOSafe + Give DB + AI)</span>
          </button>

          <button
            ref={assistantTabRef}
            type="button"
            role="tab"
            id="ai-tab-assistant"
            aria-selected={activeTab === "assistant"}
            tabIndex={activeTab === "assistant" ? 0 : -1}
            onClick={() => setActiveTab("assistant")}
            onKeyDown={handleTabKeyDown}
            className={clsx(
              "relative inline-flex min-h-11 shrink-0 items-center gap-2 pb-0.5 text-base font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-2",
              "after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:transition-colors after:duration-150",
              activeTab === "assistant"
                ? "text-fg after:border-primary"
                : "text-muted after:border-transparent hover:text-fg hover:after:border-border"
            )}
          >
            <span>Trợ lý DOS Claw</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Pending queues + deep-linked target */}
      <div role="tabpanel" aria-labelledby="ai-tab-queue" hidden={activeTab !== "queue"}>
        <div className="space-y-12">
          {initialTarget && (initialTarget.kind === "campaign" || initialTarget.kind === "account") && spotlightKey && (
            <section aria-labelledby="selected-target" className="space-y-4 card p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge tone="brand" wrap>
                      Mục đang chọn thẩm định
                    </Badge>
                    <Badge tone="neutral" wrap>
                      {initialTarget.kind === "campaign" ? "Chiến dịch" : "Tài khoản nhận tiền"}
                    </Badge>
                  </div>
                  <h2 id="selected-target" className="text-h3 break-words">
                    {initialTarget.label}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    disabled={loadingKey === spotlightKey}
                    onClick={() => {
                      if (initialTarget.kind === "campaign") {
                        runCampaignScreening(spotlightKey, initialTarget.id)
                      } else {
                        runAccountScreening(spotlightKey, initialTarget.id)
                      }
                    }}
                  >
                    {loadingKey === spotlightKey ? "Đang chạy AI + DOSafe..." : "Chạy AI + DOSafe thẩm định 4 lớp"}
                  </Button>
                  {initialTarget.kind === "campaign" && !(spotlightResult && spotlightResult.ok) && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11"
                      data-ask-dosclaw-campaign={initialTarget.id}
                      data-ask-dosclaw-source="spotlight"
                      onClick={() => {
                        const pendingMatch = pendingCampaigns.find((c) => c.id === initialTarget.id)
                        const reportMatch = openReports.find((r) => r.campaignId === initialTarget.id)
                        openAssistantForCampaign({
                          campaignId: initialTarget.id,
                          campaignTitle: initialTarget.label,
                          campaignType: pendingMatch?.type ?? null,
                          openReportCount: reportMatch?.openCount,
                          openReportReasons: reportMatch?.reasonLabels,
                        })
                      }}
                    >
                      Hỏi DOS Claw về chiến dịch này
                      <span className="sr-only">: {initialTarget.label}</span>
                    </Button>
                  )}
                  {initialTarget.kind === "campaign" && initialTarget.slug && (
                    <ButtonLink
                      href={`/chien-dich/${initialTarget.slug}`}
                      variant="secondary"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Xem chiến dịch<span className="sr-only"> (mở thẻ mới)</span>
                    </ButtonLink>
                  )}
                </div>
              </div>

              <div aria-live="polite">
                {spotlightResult && !spotlightResult.ok && <Callout tone="danger">{spotlightResult.error}</Callout>}
                {spotlightResult && spotlightResult.ok && (
                  <ScreeningReportPanel
                    result={spotlightResult}
                    campaignId={initialTarget.kind === "campaign" ? initialTarget.id : undefined}
                    campaignTitle={initialTarget.kind === "campaign" ? initialTarget.label : undefined}
                    onAskAssistant={
                      initialTarget.kind === "campaign"
                        ? () => {
                            const pendingMatch = pendingCampaigns.find((c) => c.id === initialTarget.id)
                            const reportMatch = openReports.find((r) => r.campaignId === initialTarget.id)
                            openAssistantForCampaign({
                              campaignId: initialTarget.id,
                              campaignTitle: initialTarget.label,
                              campaignType: pendingMatch?.type ?? null,
                              report: spotlightResult.report,
                              openReportCount: reportMatch?.openCount,
                              openReportReasons: reportMatch?.reasonLabels,
                            })
                          }
                        : undefined
                    }
                  />
                )}
              </div>
            </section>
          )}

          {canModerate && (
            <AdminSection
              id="pending-campaigns"
              title="Chiến dịch chờ duyệt"
              count={pendingCampaigns.length}
              lead="Đối chiếu 4 lớp trực tiếp trên từng chiến dịch đang chờ duyệt."
            >
              {pendingCampaigns.length === 0 ? (
                <EmptyState title="Không có chiến dịch nào đang chờ duyệt." />
              ) : (
                <ItemList>
                  {pendingCampaigns.map((campaign) => {
                    const key = `campaign:${campaign.id}`
                    const result = resultsByKey[key]
                    const isLoading = loadingKey === key
                    return (
                      <ItemCard key={campaign.id}>
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="min-w-0 flex-1 basis-64 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <TypeBadge type={campaign.type} />
                              <StatusBadge status={campaign.status} />
                            </div>
                            <h3 className="text-h3 break-words">{campaign.title}</h3>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant="secondary"
                              disabled={isLoading}
                              onClick={() => runCampaignScreening(key, campaign.id)}
                            >
                              {isLoading ? "Đang thẩm định..." : "Chạy AI + DOSafe thẩm định 4 lớp"}
                              <span className="sr-only">: {campaign.title}</span>
                            </Button>
                            {!(result && result.ok) && (
                              <Button
                                type="button"
                                variant="secondary"
                                className="min-h-11"
                                data-ask-dosclaw-campaign={campaign.id}
                                data-ask-dosclaw-source="pending-campaign"
                                onClick={() =>
                                  openAssistantForCampaign({
                                    campaignId: campaign.id,
                                    campaignTitle: campaign.title,
                                    campaignType: campaign.type,
                                  })
                                }
                              >
                                Hỏi DOS Claw về chiến dịch này
                                <span className="sr-only">: {campaign.title}</span>
                              </Button>
                            )}
                            <ButtonLink href="/admin" variant="ghost">
                              Mở hàng duyệt<span className="sr-only"> cho {campaign.title}</span>
                            </ButtonLink>
                          </div>
                        </div>

                        <Facts columns={3}>
                          <Fact label="Mục tiêu">
                            <span className="font-semibold tabular-nums">{formatVnd(campaign.goalAmount)}</span>
                          </Fact>
                          <Fact label="Gửi duyệt">{formatDate(campaign.submittedAt)}</Fact>
                          <Fact label="Người tổ chức">
                            {campaign.organizerDisplayName ? (
                              <span className="flex flex-wrap items-center gap-2">
                                {campaign.organizerDisplayName}
                                {campaign.organizerLegalName ? ` (${campaign.organizerLegalName})` : ""}
                                {campaign.phoneMasked ? ` · ${campaign.phoneMasked}` : ""}
                                {campaign.organizerVerificationStatus && (
                                  <VerificationBadge status={campaign.organizerVerificationStatus} />
                                )}
                              </span>
                            ) : (
                              "—"
                            )}
                          </Fact>
                        </Facts>

                        <div aria-live="polite">
                          {result && !result.ok && <Callout tone="danger">{result.error}</Callout>}
                          {result && result.ok && (
                            <ScreeningReportPanel
                              result={result}
                              campaignId={campaign.id}
                              campaignTitle={campaign.title}
                              onAskAssistant={() =>
                                openAssistantForCampaign({
                                  campaignId: campaign.id,
                                  campaignTitle: campaign.title,
                                  campaignType: campaign.type,
                                  report: result.report,
                                })
                              }
                            />
                          )}
                        </div>
                      </ItemCard>
                    )
                  })}
                </ItemList>
              )}
            </AdminSection>
          )}

          {canFinance && (
            <AdminSection
              id="pending-accounts"
              title="Tài khoản nhận tiền chờ xác minh"
              count={pendingAccounts.length}
              lead="Đối chiếu tài khoản ngân hàng qua DOSafe và quy định Nghị định 93."
            >
              {pendingAccounts.length === 0 ? (
                <EmptyState title="Không có tài khoản nhận tiền nào chờ xác minh." />
              ) : (
                <ItemList>
                  {pendingAccounts.map((account) => {
                    const key = `account:${account.id}`
                    const result = resultsByKey[key]
                    const isLoading = loadingKey === key
                    return (
                      <ItemCard key={account.id}>
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="min-w-0 flex-1 basis-64 space-y-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <AccountStatusBadge status={account.verificationStatus} />
                              {!account.nameMatches && (
                                <Badge tone="danger" wrap>
                                  Tên khai không trùng pháp lý
                                </Badge>
                              )}
                            </div>
                            <h3 className="text-h3 break-words">
                              {account.bankLabel}{" "}
                              <span className="font-medium text-fg tabular-nums">{account.accountNumberMasked}</span>
                            </h3>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant="secondary"
                              disabled={isLoading}
                              onClick={() => runAccountScreening(key, account.id)}
                            >
                              {isLoading ? "Đang thẩm định..." : "Chạy AI + DOSafe thẩm định 4 lớp"}
                              <span className="sr-only">
                                : {account.bankLabel} {account.accountNumberMasked}
                              </span>
                            </Button>
                            <ButtonLink href="/admin/accounts" variant="ghost">
                              Mở trang tài khoản
                            </ButtonLink>
                          </div>
                        </div>

                        <Facts columns={3}>
                          <Fact label="Chủ tài khoản khai báo">{account.accountName ?? "—"}</Fact>
                          <Fact label="Loại tài khoản">
                            {account.accountKind ? ACCOUNT_KIND_LABELS[account.accountKind] : "—"}
                          </Fact>
                          <Fact label="Khai báo lúc">{formatDate(account.createdAt)}</Fact>
                          <Fact label="Người tổ chức" wide>
                            {account.organizerDisplayName ? (
                              <span className="flex flex-wrap items-center gap-2">
                                {account.organizerDisplayName}
                                {account.organizerLegalName ? ` (tên pháp lý: ${account.organizerLegalName})` : ""}
                                {account.organizerVerificationStatus && (
                                  <VerificationBadge status={account.organizerVerificationStatus} />
                                )}
                              </span>
                            ) : (
                              "—"
                            )}
                          </Fact>
                        </Facts>

                        <div aria-live="polite">
                          {result && !result.ok && <Callout tone="danger">{result.error}</Callout>}
                          {result && result.ok && <ScreeningReportPanel result={result} />}
                        </div>
                      </ItemCard>
                    )
                  })}
                </ItemList>
              )}
            </AdminSection>
          )}

          {canModerate && (
            <AdminSection
              id="open-reports"
              title="Báo cáo chiến dịch đang mở"
              count={openReports.length}
              lead="Sàng lọc nhanh các chiến dịch đang có báo cáo cộng đồng mở."
            >
              {openReports.length === 0 ? (
                <EmptyState title="Không có báo cáo chiến dịch nào đang mở." />
              ) : (
                <ItemList>
                  {openReports.map((reportItem) => {
                    const key = `report:${reportItem.campaignId}`
                    const result = resultsByKey[key]
                    const isLoading = loadingKey === key
                    const displayTitle = reportItem.campaignTitle ?? reportItem.campaignId
                    return (
                      <ItemCard key={reportItem.campaignId}>
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="min-w-0 flex-1 basis-64 space-y-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <Badge tone="danger" wrap className="tabular-nums">
                                {reportItem.openCount} báo cáo mở
                              </Badge>
                              {reportItem.campaignStatus && <StatusBadge status={reportItem.campaignStatus} />}
                            </div>
                            <h3 className="text-h3 break-words">{displayTitle}</h3>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant="secondary"
                              disabled={isLoading}
                              onClick={() => runCampaignScreening(key, reportItem.campaignId)}
                            >
                              {isLoading ? "Đang thẩm định..." : "Chạy AI + DOSafe thẩm định 4 lớp"}
                              <span className="sr-only">: {displayTitle}</span>
                            </Button>
                            {!(result && result.ok) && (
                              <Button
                                type="button"
                                variant="secondary"
                                className="min-h-11"
                                data-ask-dosclaw-campaign={reportItem.campaignId}
                                data-ask-dosclaw-source="open-report"
                                onClick={() =>
                                  openAssistantForCampaign({
                                    campaignId: reportItem.campaignId,
                                    campaignTitle: displayTitle,
                                    openReportCount: reportItem.openCount,
                                    openReportReasons: reportItem.reasonLabels,
                                  })
                                }
                              >
                                Hỏi DOS Claw về chiến dịch này
                                <span className="sr-only">: {displayTitle}</span>
                              </Button>
                            )}
                            <ButtonLink href="/admin/reports" variant="ghost">
                              Mở hàng báo cáo
                            </ButtonLink>
                          </div>
                        </div>

                        <Facts columns={3}>
                          <Fact label="Lý do báo cáo">{reportItem.reasonLabels.join(", ") || "—"}</Fact>
                          <Fact label="Báo cáo sớm nhất">{formatDateTime(reportItem.earliestReportAt)}</Fact>
                          <Fact label="Người tổ chức">{reportItem.organizerDisplayName ?? "—"}</Fact>
                        </Facts>

                        <div aria-live="polite">
                          {result && !result.ok && <Callout tone="danger">{result.error}</Callout>}
                          {result && result.ok && (
                            <ScreeningReportPanel
                              result={result}
                              campaignId={reportItem.campaignId}
                              campaignTitle={displayTitle}
                              onAskAssistant={() =>
                                openAssistantForCampaign({
                                  campaignId: reportItem.campaignId,
                                  campaignTitle: displayTitle,
                                  report: result.report,
                                  openReportCount: reportItem.openCount,
                                  openReportReasons: reportItem.reasonLabels,
                                })
                              }
                            />
                          )}
                        </div>
                      </ItemCard>
                    )
                  })}
                </ItemList>
              )}
            </AdminSection>
          )}
        </div>
      </div>

      {/* Tab 2: Ad-hoc lookup form */}
      <div role="tabpanel" aria-labelledby="ai-tab-lookup" hidden={activeTab !== "lookup"}>
        <div className="space-y-8">
          <section aria-labelledby={lookupHeadingId} className="space-y-6 card p-4 sm:p-6">
            <div className="space-y-2">
              <div className="flex items-start gap-2">
                <h2 id={lookupHeadingId} className="min-w-0 flex-1 text-h2">
                  Tra cứu nhanh thực thể (DOSafe + Give DB + AI)
                </h2>
                <InfoTip
                  id="ad-hoc-lookup-rules-info"
                  label="Cách hoạt động của tra cứu nhanh thực thể và ẩn thông tin nhạy cảm"
                  className="mt-1 shrink-0"
                >
                  Nhập một hoặc nhiều thông tin để đối chiếu chéo với dữ liệu Give DB theo quyền truy cập của bạn, cơ sở
                  dữ liệu cảnh báo lừa đảo DOSafe và bộ kiểm tra Nghị định 93/2021/NĐ-CP. Số điện thoại và số tài khoản
                  được tự động che bớt khi hiển thị kết quả (****XXXX).
                </InfoTip>
              </div>
              <p className="max-w-[68ch] text-sm text-muted">
                Nhập ít nhất một trường định danh hoặc nội dung kêu gọi để chạy đối chiếu 4 lớp.
              </p>
            </div>

            <form action={adHocFormAction} aria-labelledby={lookupHeadingId} className="max-w-160 space-y-6">
              <div className="grid gap-6 sm:grid-cols-2 [&>*]:min-w-0">
                <Field
                  htmlFor="lookup-phone"
                  label="Số điện thoại"
                  info="Hỗ trợ định dạng 0xxx hoặc +84xxx. Kết quả hiển thị sẽ tự động che bớt còn ****XXXX."
                  infoLabel="Định dạng số điện thoại hỗ trợ"
                >
                  <input
                    id="lookup-phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    defaultValue={initialPhone}
                    maxLength={30}
                    placeholder="Ví dụ: 0900000000"
                    className="field"
                  />
                </Field>

                <Field
                  htmlFor="lookup-bank-bin"
                  label="Ngân hàng (NAPAS BIN)"
                  hint={
                    derivedDosafeCode
                      ? `Mã đối chiếu DOSafe: ${derivedDosafeCode}`
                      : "Chọn ngân hàng để tự ánh xạ mã DOSafe."
                  }
                  hintId="lookup-bank-hint"
                >
                  <select
                    id="lookup-bank-bin"
                    name="bankBin"
                    value={selectedBankBin}
                    onChange={(event) => setSelectedBankBin(event.target.value)}
                    aria-describedby="lookup-bank-hint"
                    className="field"
                  >
                    <option value="">-- Không chọn / nhập mã riêng --</option>
                    {BANKS.map((bank) => {
                      const code = dosafeBankCodeFromBin(bank.bin)
                      return (
                        <option key={bank.bin} value={bank.bin}>
                          {bank.shortName} ({bank.bin}
                          {code ? ` · ${code}` : ""})
                        </option>
                      )
                    })}
                  </select>
                </Field>

                <Field
                  htmlFor="lookup-account-number"
                  label="Số tài khoản ngân hàng"
                  info="Chấp nhận chữ số hoặc chữ cái; hệ thống tự chuẩn hóa khoảng trắng/dấu gạch và che bớt còn ****XXXX khi hiển thị."
                  infoLabel="Quy tắc nhập số tài khoản ngân hàng"
                >
                  <input
                    id="lookup-account-number"
                    name="accountNumber"
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={40}
                    placeholder="Ví dụ: 102000112233"
                    className="field"
                  />
                </Field>

                <Field htmlFor="lookup-account-name" label="Tên chủ tài khoản">
                  <input
                    id="lookup-account-name"
                    name="accountName"
                    type="text"
                    autoComplete="off"
                    maxLength={120}
                    placeholder="Ví dụ: NGUYEN VAN A"
                    className="field"
                  />
                </Field>
              </div>

              <details className="group/lookup-advanced rounded-md bg-surface px-4 py-2" data-lookup-section="advanced">
                <summary className="flex min-h-11 w-full cursor-pointer list-none items-center gap-2 rounded text-base font-semibold text-fg underline-offset-[0.2em] hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                  <ChevronDownIcon
                    width={20}
                    height={20}
                    className="shrink-0 -rotate-90 transition-transform duration-150 group-open/lookup-advanced:rotate-0 motion-reduce:transition-none"
                  />
                  <span>Mở rộng tra cứu tổ chức, mạng xã hội &amp; nội dung kêu gọi (tùy chọn)</span>
                </summary>
                <div className="mt-4 space-y-6 pb-2">
                  <div className="grid gap-6 sm:grid-cols-2 [&>*]:min-w-0">
                    <Field htmlFor="lookup-organizer-name" label="Tên người tổ chức / pháp lý">
                      <input
                        id="lookup-organizer-name"
                        name="organizerName"
                        type="text"
                        autoComplete="off"
                        maxLength={150}
                        placeholder="Ví dụ: Quỹ Hỗ Trợ Cộng Đồng"
                        className="field"
                      />
                    </Field>

                    <Field htmlFor="lookup-organizer-handle" label="Handle trên Give">
                      <input
                        id="lookup-organizer-handle"
                        name="organizerHandle"
                        type="text"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        maxLength={80}
                        placeholder="Ví dụ: quy-anh-sang"
                        className="field"
                      />
                    </Field>
                  </div>

                  <Field
                    htmlFor="lookup-social-url"
                    label="Đường dẫn mạng xã hội / trang sao kê"
                    info="Hỗ trợ liên kết Facebook, Telegram hoặc tên miền trang web cần đối chiếu trên cơ sở dữ liệu cảnh báo DOSafe."
                    infoLabel="Đường dẫn mạng xã hội được hỗ trợ"
                  >
                    <input
                      id="lookup-social-url"
                      name="socialUrl"
                      type="url"
                      inputMode="url"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={500}
                      onInvalid={(event) => {
                        const details = event.currentTarget.closest("details")
                        if (details) details.open = true
                      }}
                      placeholder="https://facebook.com/... hoặc https://..."
                      className="field"
                    />
                  </Field>

                  <Field htmlFor="lookup-campaign-title" label="Tiêu đề chiến dịch (tùy chọn)">
                    <input
                      id="lookup-campaign-title"
                      name="campaignTitle"
                      type="text"
                      autoComplete="off"
                      maxLength={200}
                      placeholder="Tiêu đề lời kêu gọi cần kiểm tra"
                      className="field"
                    />
                  </Field>

                  <Field
                    htmlFor="lookup-campaign-text"
                    label="Nội dung chiến dịch / lời kêu gọi (tùy chọn)"
                    info="Dán nội dung bài đăng, mô tả chiến dịch hoặc kịch bản kêu gọi để AI kiểm tra dấu hiệu ép chuyển gấp, chuyển ngoài nền tảng và tuân thủ Nghị định 93/2021/NĐ-CP."
                    infoLabel="Cách AI phân tích nội dung lời kêu gọi"
                  >
                    <textarea
                      id="lookup-campaign-text"
                      name="campaignText"
                      rows={5}
                      maxLength={15_000}
                      placeholder="Dán nội dung cần thẩm định..."
                      className="field"
                    />
                  </Field>
                </div>
              </details>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" variant="primary" disabled={adHocPending}>
                  {adHocPending ? "Đang chạy AI + DOSafe..." : "Chạy AI + DOSafe thẩm định 4 lớp"}
                </Button>
                <Link href="/admin" className="inline-flex min-h-11 items-center link">
                  Quay lại hàng kiểm duyệt
                </Link>
              </div>
            </form>

            <div aria-live="polite">
              {adHocResult && !adHocResult.ok && <Callout tone="danger">{adHocResult.error}</Callout>}
              {adHocResult && adHocResult.ok && <ScreeningReportPanel result={adHocResult} />}
            </div>
          </section>

          <OrgVerificationCard fetchImpl={fetchImpl} />
        </div>
      </div>

      {/* Tab 3: Admin DOS Claw Investigation Assistant (DOS/Give#576) */}
      <div role="tabpanel" aria-labelledby="ai-tab-assistant" hidden={activeTab !== "assistant"}>
        <AdminAssistantTab
          linkedCampaign={linkedCampaign}
          onClearCampaignContext={() => setLinkedCampaign(null)}
          fetchImpl={fetchImpl}
        />
      </div>
    </div>
  )
}
