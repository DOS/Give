"use client"

import Link from "next/link"
import { useState, useTransition } from "react"

import { formatPlainDisclaimerVi, formatPlainDisplayCopyVi } from "@/app/kiem-tra/checker-shared"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button, buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { AlertCircleIcon, CheckIcon, InfoIcon, LinkIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Progress, type ProgressTone } from "@/components/ui/Progress"
import {
  PILLAR_LABELS_VI,
  RISK_LEVEL_LABELS_VI,
  type RiskLevel,
  type RiskSignal,
  type ScreeningLinkInspectionSummary,
  type ScreeningReport,
} from "@/lib/ai-screening/types"

import type { OrganizerAiPrecheckResult, OrganizerPrecheckScope } from "./ai-precheck-action"

const SOURCE_LABELS_VI: Record<RiskSignal["source"], string> = {
  rules: "Quy tắc Give",
  give_db: "Dữ liệu Give",
  dosafe: "Kiểm tra an toàn tự động",
  ai: "Phân tích AI",
}

const OWNER_PRIVATE_MISSING_FACT_RE =
  /(?:số điện thoại|\bsđt\b|tài khoản ngân hàng|tài khoản nhận tiền|chủ tài khoản|\bstk\b)/iu

interface JumpTarget {
  href: string
  label: string
  isRoute?: boolean
}

function formatOrganizerCopyVi(raw: string | undefined): string {
  const preNormalized = raw?.replace(/\bMã\s+BIN\b/gi, "Mã ngân hàng")
  const plain = formatPlainDisplayCopyVi(preNormalized)
  if (!plain) return ""
  return plain
    .replace(/\bDOS\s*Claw\b/gi, "phân tích AI")
    .replace(/\s{2,}/g, " ")
    .trim()
}

function riskBadgeTone(level: RiskLevel): BadgeTone {
  switch (level) {
    case "low":
      return "brand"
    case "medium":
      return "warning"
    case "high":
    case "critical":
      return "danger"
  }
}

function completenessVisualMeta(score: number): {
  badgeTone: BadgeTone
  progressTone: ProgressTone
  labelVi: string
} {
  if (score >= 80) {
    return {
      badgeTone: "brand",
      progressTone: "primary",
      labelVi: "Thông tin khá đầy đủ",
    }
  }
  if (score >= 50) {
    return {
      badgeTone: "warning",
      progressTone: "warning",
      labelVi: "Nên bổ sung thêm",
    }
  }
  return {
    badgeTone: "danger",
    progressTone: "danger",
    labelVi: "Còn thiếu nhiều thông tin",
  }
}

function dosafeStatusLabelVi(status: ScreeningReport["dosafe"]["status"]): string | null {
  switch (status) {
    case "ok":
      return "Đã đối chiếu dữ liệu cảnh báo an toàn"
    case "partial":
      return "Đã đối chiếu một phần dữ liệu cảnh báo an toàn"
    case "unavailable":
      return "Kênh đối chiếu cảnh báo tạm thời chưa phản hồi"
    case "rate_limited":
      return "Kênh đối chiếu cảnh báo đang giới hạn lưu lượng"
    case "skipped":
      return null
  }
}

function jumpTargetForSignal(signal: RiskSignal, scope: OrganizerPrecheckScope): JumpTarget | null {
  if (signal.severity === "pass" || signal.severity === "info") return null
  if (
    signal.id.startsWith("content-goal-milestone") ||
    signal.id === "content-high-goal-no-milestones" ||
    signal.id === "consistency-high-goal-missing-transparency"
  ) {
    return { href: "#milestones", label: "Xem các mốc" }
  }
  if (
    signal.pillar === "campaign_content" ||
    signal.id === "phone-offplatform-in-text" ||
    signal.id === "consistency-give-impersonation-claim"
  ) {
    return { href: "#content", label: "Sửa nội dung" }
  }
  if (signal.pillar === "bank_account") {
    return scope === "full_owner" ? { href: "#receiving-account", label: "Xem tài khoản" } : null
  }
  if (signal.pillar === "phone") {
    return scope === "full_owner" ? { href: "/quan-ly", label: "Xem hồ sơ", isRoute: true } : null
  }
  return null
}

function jumpTargetsForMissingFact(factVi: string, scope: OrganizerPrecheckScope): JumpTarget[] {
  const lower = factVi.toLowerCase()
  if (/(?:tài khoản|ngân hàng|chủ tài khoản|\bstk\b)/iu.test(lower)) {
    return scope === "full_owner" ? [{ href: "#receiving-account", label: "Xem tài khoản" }] : []
  }
  if (/(?:số điện thoại|\bsđt\b)/iu.test(lower)) {
    return scope === "full_owner" ? [{ href: "/quan-ly", label: "Cập nhật hồ sơ", isRoute: true }] : []
  }
  if (/(?:kế hoạch minh bạch|thụ hưởng|thời hạn|sao kê)/iu.test(lower)) {
    return [
      { href: "#milestones", label: "Xem các mốc" },
      { href: "#content", label: "Sửa nội dung" },
    ]
  }
  if (/(?:cột mốc|mốc giải ngân|mốc mục tiêu|\bmốc\b)/iu.test(lower)) {
    return [{ href: "#milestones", label: "Xem các mốc" }]
  }
  if (/(?:danh tính người|tổ chức đứng ra|hồ sơ người tổ chức)/iu.test(lower)) {
    return scope === "full_owner"
      ? [{ href: "/quan-ly", label: "Xem hồ sơ", isRoute: true }]
      : [{ href: "#content", label: "Sửa nội dung" }]
  }
  return [{ href: "#content", label: "Sửa nội dung" }]
}

function jumpTargetForScamIndicator(indicatorVi: string, scope: OrganizerPrecheckScope): JumpTarget {
  const lower = indicatorVi.toLowerCase()
  if (/(?:cột mốc|mốc giải ngân|mốc mục tiêu|chia mốc|\bmốc\b)/iu.test(lower)) {
    return { href: "#milestones", label: "Xem các mốc" }
  }
  if (
    scope === "full_owner" &&
    /(?:tài khoản nhận tiền|tài khoản ngân hàng|chủ tài khoản|trùng tên pháp lý)/iu.test(lower)
  ) {
    return { href: "#receiving-account", label: "Xem tài khoản" }
  }
  return { href: "#content", label: "Sửa nội dung" }
}

function sanitizeMissingFactsForScope(facts: readonly string[] | undefined, scope: OrganizerPrecheckScope): string[] {
  if (!facts || facts.length === 0) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of facts) {
    const cleaned = formatOrganizerCopyVi(raw)
    if (!cleaned) continue
    if (scope === "content_only" && OWNER_PRIVATE_MISSING_FACT_RE.test(cleaned)) continue
    if (!seen.has(cleaned)) {
      seen.add(cleaned)
      out.push(cleaned)
    }
  }
  return out
}

function dedupeCopyList(items: readonly string[] | undefined): string[] {
  if (!items || items.length === 0) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of items) {
    const cleaned = formatOrganizerCopyVi(raw)
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned)
      out.push(cleaned)
    }
  }
  return out
}

function dedupeSuggestions(report: ScreeningReport): string[] {
  return dedupeCopyList([...report.ai.decree93Gaps, ...report.ai.recommendedChecksVi])
}

function hasCoachableContentGaps(
  actionableSignals: readonly RiskSignal[],
  aiSuggestions: readonly string[],
  missingFacts: readonly string[],
  scamIndicators: readonly string[]
): boolean {
  if (aiSuggestions.length > 0 || scamIndicators.length > 0) {
    return true
  }
  if (missingFacts.some((fact) => !OWNER_PRIVATE_MISSING_FACT_RE.test(fact))) {
    return true
  }
  return actionableSignals.some(
    (signal) =>
      signal.pillar === "campaign_content" ||
      signal.id.startsWith("content-") ||
      signal.id === "phone-offplatform-in-text" ||
      signal.id === "consistency-high-goal-missing-transparency" ||
      signal.id === "consistency-give-impersonation-claim" ||
      signal.id === "consistency-urgency-personal-no-statement"
  )
}

function linkInspectionBadgeMeta(linkInspection: ScreeningLinkInspectionSummary): {
  tone: BadgeTone
  labelVi: string
} {
  if (linkInspection.fetchStatus === "blocked") {
    return { tone: "danger", labelVi: "Liên kết bị chặn" }
  }
  if (linkInspection.isShortener || !linkInspection.isHttps) {
    return { tone: "warning", labelVi: linkInspection.isShortener ? "Liên kết rút gọn" : "Chưa dùng HTTPS" }
  }
  if (
    linkInspection.truncated &&
    (linkInspection.fetchStatus === "fetched" || linkInspection.fetchStatus === "oembed")
  ) {
    return { tone: "warning", labelVi: "Chỉ đọc phần đầu" }
  }
  if (linkInspection.fetchStatus === "fetched" || linkInspection.fetchStatus === "oembed") {
    return { tone: "brand", labelVi: "Đã đọc được nguồn" }
  }
  return { tone: "neutral", labelVi: "Chưa đọc được đầy đủ" }
}

/**
 * Organizer Pre-Submission AI Self-Check card mounted alongside
 * `CampaignReadinessCard` on editable campaigns (`draft` / `changes_requested`,
 * DOS/Give#557, upgraded in Give v102D / DOS/Give#1385).
 *
 * Design & boundary invariants:
 * - Client-safe: imports only pure types/constants from `@/lib/ai-screening/types`
 *   and invokes the bound Server Action passed from `page.tsx`.
 * - Flat `.card` with semantic tokens, dividers, and borderless `bg-surface` /
 *   `bg-raised` fills only (zero nested `.card`, zero raw Tailwind palette
 *   classes, DESIGN.md 1, 4 & 5).
 * - Uses `variant="secondary"` (`min-h-11`) so the main "Gửi duyệt" submit CTA
 *   remains the sole `.btn-primary` in the submission flow.
 * - Preserves `#264` co-organizer isolation: `content_only` views never render
 *   `#receiving-account` jump links or owner-private financial/contact details.
 */
export function AiPrecheckCard({
  isOwner,
  action,
}: {
  isOwner: boolean
  action: () => Promise<OrganizerAiPrecheckResult>
}) {
  const [result, setResult] = useState<OrganizerAiPrecheckResult | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleRun() {
    startTransition(async () => {
      try {
        const next = await action()
        setResult(next)
      } catch {
        setResult({
          ok: false,
          errorVi: "Không thể kết nối máy chủ kiểm tra AI. Vui lòng thử lại sau.",
        })
      }
    })
  }

  const report = result?.ok ? result.report : null
  const scope: OrganizerPrecheckScope = result?.ok ? result.scope : isOwner ? "full_owner" : "content_only"

  const actionableSignals = report
    ? [...report.signals]
        .filter((signal) => signal.severity === "flag" || signal.severity === "warn")
        .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "flag" ? -1 : 1))
    : []
  const infoSignals = report ? report.signals.filter((signal) => signal.severity === "info") : []
  const passSignals = report ? report.signals.filter((signal) => signal.severity === "pass") : []
  const aiSuggestions = report ? dedupeSuggestions(report) : []
  const dosafeNote = report ? dosafeStatusLabelVi(report.dosafe.status) : null

  const completenessScore =
    report?.completeness && Number.isFinite(report.completeness.score)
      ? Math.max(0, Math.min(100, Math.round(report.completeness.score)))
      : null
  const completenessMeta = completenessScore !== null ? completenessVisualMeta(completenessScore) : null
  const missingFacts = report?.completeness
    ? sanitizeMissingFactsForScope(report.completeness.missingFactsVi, scope)
    : []
  const accuracyAssessment = report ? formatOrganizerCopyVi(report.ai.accuracyAssessmentVi) : ""
  const scamIndicators = report ? dedupeCopyList(report.ai.scamIndicatorsVi) : []
  const linkInspection = report?.linkInspection ?? null

  const showCoachBridge = report
    ? hasCoachableContentGaps(actionableSignals, aiSuggestions, missingFacts, scamIndicators)
    : false

  return (
    <section id="ai-precheck" aria-labelledby="ai-precheck-title" className="min-w-0 scroll-mt-24 card p-4 sm:p-6">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="ai-precheck-title" className="flex min-w-0 items-center gap-2 text-h3">
          <ShieldIcon width={20} height={20} className="shrink-0 text-primary" />
          <span>AI tự kiểm tra trước khi gửi duyệt</span>
        </h2>
        {report && (
          <Badge tone={riskBadgeTone(report.riskLevel)} wrap>
            {RISK_LEVEL_LABELS_VI[report.riskLevel]}
          </Badge>
        )}
      </div>

      <p className="mt-2 max-w-[68ch] text-sm text-muted">
        {isOwner
          ? "Rà soát nhanh độ đầy đủ thông tin minh bạch, tính nhất quán, ngôn từ kêu gọi, mốc giải ngân, đối chiếu tài khoản nhận tiền, số điện thoại và tín hiệu cảnh báo an toàn trước khi gửi kiểm duyệt viên."
          : "Rà soát nhanh độ đầy đủ nội dung theo Nghị định 93, tính nhất quán, ngôn từ kêu gọi và mốc giải ngân. Kiểm tra tài khoản nhận tiền và số điện thoại chỉ hiển thị với người tổ chức chính."}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          variant="secondary"
          className="min-h-11 gap-2"
          disabled={isPending}
          aria-busy={isPending}
          onClick={handleRun}
        >
          <SparkIcon width={20} height={20} className="shrink-0" />
          <span>
            {isPending ? "Đang phân tích chiến dịch…" : report ? "AI kiểm tra lại" : "AI kiểm tra trước khi gửi duyệt"}
          </span>
        </Button>
        <span className="text-sm text-muted">
          {isPending
            ? "Thường mất vài giây, không làm thay đổi bản nháp của bạn."
            : "Tối đa 10 lượt/giờ · Chỉ mang tính tham khảo."}
        </span>
      </div>

      <div aria-live="polite" aria-atomic="false" className="mt-4 space-y-4">
        {result && !result.ok && (
          <Callout tone="danger" role="alert">
            {result.errorVi}
          </Callout>
        )}

        {report && (
          <>
            <div className="space-y-2 border-t border-border pt-4">
              <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-semibold text-fg">{report.trustLabelVi}</span>
                <span className="text-muted tabular-nums">
                  Điểm rủi ro: <strong className="font-semibold text-fg">{report.overallScore}/100</strong>
                </span>
                {dosafeNote && <span className="text-muted">{dosafeNote}</span>}
              </div>
              <p className="max-w-[68ch] text-base break-words text-fg">{formatOrganizerCopyVi(report.summaryVi)}</p>
            </div>

            {scope === "content_only" && (
              <Callout tone="info" title="Phạm vi kiểm tra của đồng tổ chức">
                Báo cáo này chỉ kiểm tra nội dung chiến dịch. Kiểm tra tài khoản nhận tiền, số điện thoại và đối chiếu
                tài chính chỉ hiển thị với người tổ chức chính.
              </Callout>
            )}

            {completenessScore !== null && completenessMeta && (
              <div className="min-w-0 space-y-3 rounded-md bg-surface p-4" data-ai-precheck-completeness>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <h3 className="min-w-0 text-base font-semibold break-words text-fg">
                      Độ đầy đủ thông tin minh bạch
                    </h3>
                    <InfoTip variant="info" label="Giải thích độ đầy đủ thông tin minh bạch">
                      {scope === "full_owner"
                        ? "Tỷ lệ phần trăm phản ánh mức độ đầy đủ của các nhóm thông tin mà nhà hảo tâm và kiểm duyệt viên thường đối chiếu (nội dung câu chuyện, kế hoạch minh bạch, mốc giải ngân, danh tính và tài khoản nhận tiền)."
                        : "Tỷ lệ phần trăm phản ánh mức độ đầy đủ của các nhóm thông tin nội dung chiến dịch mà nhà hảo tâm và kiểm duyệt viên thường đối chiếu (câu chuyện, kế hoạch minh bạch, mốc giải ngân và thông tin người tổ chức công khai)."}
                    </InfoTip>
                  </div>
                  <Badge tone={completenessMeta.badgeTone} wrap data-ai-precheck-completeness-badge>
                    {completenessMeta.labelVi}
                  </Badge>
                </div>

                <div className="space-y-2">
                  <div className="flex min-w-0 items-center justify-between gap-2 text-sm">
                    <span className="text-muted">Mức độ hoàn thiện hồ sơ trước khi gửi duyệt</span>
                    <span className="font-semibold text-fg tabular-nums" data-ai-precheck-completeness-score>
                      {completenessScore}%
                    </span>
                  </div>
                  <Progress
                    value={completenessScore}
                    max={100}
                    size="md"
                    track="border"
                    tone={completenessMeta.progressTone}
                    aria-label={`Độ đầy đủ thông tin minh bạch ${completenessScore}%`}
                  />
                  {scope === "content_only" && (
                    <p className="max-w-[68ch] text-sm text-muted">
                      Tỷ lệ phản ánh phạm vi nội dung đồng tổ chức quản lý; số điện thoại và tài khoản nhận tiền chỉ
                      hiển thị với người tổ chức chính.
                    </p>
                  )}
                </div>

                {missingFacts.length > 0 ? (
                  <div className="min-w-0 space-y-2 rounded bg-raised p-3" data-ai-precheck-missing-facts>
                    <p className="text-sm font-semibold text-fg">
                      Mục nên bổ sung để tăng độ tin cậy (<span className="tabular-nums">{missingFacts.length}</span>)
                    </p>
                    <ul className="space-y-2">
                      {missingFacts.map((fact, idx) => {
                        const jumps = jumpTargetsForMissingFact(fact, scope)
                        return (
                          <li
                            key={`${idx}-${fact}`}
                            className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 text-sm"
                          >
                            <div className="flex min-w-0 flex-1 basis-52 items-start gap-2">
                              <AlertCircleIcon width={16} height={16} className="mt-0.5 shrink-0 text-warning" />
                              <span className="max-w-[68ch] min-w-0 break-words text-fg">{fact}</span>
                            </div>
                            {jumps.length > 0 && (
                              <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
                                {jumps.map((jump) => (
                                  <JumpAnchor key={jump.href} jump={jump} contextText={fact} />
                                ))}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : (
                  <div
                    className="flex min-w-0 items-start gap-2 rounded bg-raised p-3 text-sm text-fg"
                    data-ai-precheck-missing-facts-clear
                  >
                    <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
                    <p className="max-w-[68ch] min-w-0 break-words">
                      Đã có đủ các nhóm thông tin minh bạch cơ bản trong phạm vi kiểm tra.
                    </p>
                  </div>
                )}
              </div>
            )}

            {accuracyAssessment && (
              <div className="min-w-0 space-y-2 border-t border-border pt-4" data-ai-precheck-consistency>
                <h3 className="text-base font-semibold text-fg">Đánh giá tính nhất quán giữa các mục</h3>
                <p className="max-w-[68ch] text-sm break-words text-fg">{accuracyAssessment}</p>
              </div>
            )}

            {scamIndicators.length > 0 && (
              <div className="min-w-0 space-y-3 border-t border-border pt-4" data-ai-precheck-scam-indicators>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <h3 className="min-w-0 text-base font-semibold break-words text-fg">
                      Câu chữ dễ khiến nhà hảo tâm nghi ngại
                    </h3>
                    <InfoTip variant="help" label="Giải thích gợi ý điều chỉnh câu chữ tránh gây nghi ngại">
                      Một số cách diễn đạt như thúc ép chuyển tiền gấp hoặc thiếu rõ ràng về mốc giải ngân có thể làm
                      công cụ kiểm tra công khai hiển thị cảnh báo thận trọng với nhà hảo tâm.
                    </InfoTip>
                  </div>
                  <Badge tone="warning" wrap>
                    {scamIndicators.length} điểm nên điều chỉnh
                  </Badge>
                </div>
                <p className="max-w-[68ch] text-sm text-muted">
                  Điều chỉnh rõ ràng hơn các điểm dưới đây giúp chiến dịch đáng tin cậy hơn trước khi gửi duyệt:
                </p>
                <ul className="space-y-2 rounded-md bg-surface p-3">
                  {scamIndicators.map((indicator, idx) => {
                    const jump = jumpTargetForScamIndicator(indicator, scope)
                    return (
                      <li
                        key={`${idx}-${indicator}`}
                        className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 text-sm"
                      >
                        <div className="flex min-w-0 flex-1 basis-52 items-start gap-2">
                          <AlertCircleIcon width={16} height={16} className="mt-0.5 shrink-0 text-warning" />
                          <span className="max-w-[68ch] min-w-0 break-words text-fg">{indicator}</span>
                        </div>
                        <JumpAnchor jump={jump} contextText={indicator} />
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {actionableSignals.length > 0 ? (
              <div className="border-t border-border pt-4">
                <h3 className="text-base font-semibold text-fg">
                  Cần xem xét trước khi gửi duyệt (<span className="tabular-nums">{actionableSignals.length}</span>)
                </h3>
                <ul className="mt-2 divide-y divide-border">
                  {actionableSignals.map((signal) => (
                    <SignalRow key={signal.id} signal={signal} scope={scope} />
                  ))}
                </ul>
              </div>
            ) : report.riskLevel === "low" &&
              aiSuggestions.length === 0 &&
              scamIndicators.length === 0 &&
              missingFacts.length === 0 ? (
              <Callout tone="success" title="Chưa phát hiện cảnh báo rủi ro nổi bật">
                Các mục đã kiểm tra cho thấy nội dung rõ ràng và chưa có dấu hiệu bất thường. Bạn có thể tiếp tục hoàn
                thiện các mục bắt buộc rồi gửi duyệt.
              </Callout>
            ) : null}

            {aiSuggestions.length > 0 && (
              <div className="space-y-2 border-t border-border pt-4">
                <h3 className="text-base font-semibold text-fg">Gợi ý bổ sung theo Nghị định 93 &amp; phân tích AI</h3>
                <ul className="max-w-[68ch] list-disc space-y-1.5 pl-5 text-sm text-fg">
                  {aiSuggestions.map((item, idx) => (
                    <li key={`${idx}-${item}`} className="break-words">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {showCoachBridge && (
              <div
                className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-border pt-4"
                data-ai-precheck-coach-bridge
              >
                <div className="flex min-w-0 items-center gap-1.5 text-sm text-fg">
                  <span className="min-w-0 break-words">
                    Bạn có thể điền sẵn cột mốc, FAQ và cam kết minh bạch chỉ với 1 chạm ở mục Nội dung.
                  </span>
                  <InfoTip label="Giải thích Trợ lý AI biên tập 1 chạm">
                    Trợ lý AI bên dưới mục Nội dung giúp điền sẵn 3 cột mốc giải ngân khớp mục tiêu VND, câu hỏi thường
                    gặp (FAQ) và đoạn cam kết minh bạch Nghị định 93/2021 vào biểu mẫu, có nút Hoàn tác tức thì.
                  </InfoTip>
                </div>
                <a
                  href="#campaign-preflight-assistant"
                  data-ai-precheck-coach-link
                  className={buttonClass({ variant: "secondary", className: "min-h-11 gap-2 text-sm" })}
                >
                  <SparkIcon width={18} height={18} className="shrink-0" />
                  <span>Mở Trợ lý AI gợi ý cột mốc, FAQ &amp; cam kết NĐ 93 (1 chạm)</span>
                </a>
              </div>
            )}

            {linkInspection && (
              <details className="min-w-0 border-t border-border pt-3" data-ai-precheck-link-inspection>
                <summary className="inline-flex min-h-11 cursor-pointer flex-wrap items-center gap-2 text-sm font-medium text-fg">
                  <LinkIcon width={16} height={16} className="shrink-0 text-muted" />
                  <span>Kiểm tra liên kết tham chiếu ({formatOrganizerCopyVi(linkInspection.platformLabelVi)})</span>
                  <Badge tone={linkInspectionBadgeMeta(linkInspection).tone} wrap>
                    {linkInspectionBadgeMeta(linkInspection).labelVi}
                  </Badge>
                </summary>
                <div className="mt-2 min-w-0 space-y-1.5 rounded-md bg-surface p-3 text-sm">
                  <p className="min-w-0 break-words text-fg">
                    <span className="text-muted">Liên kết đã rút gọn: </span>
                    <span className="font-medium">{linkInspection.urlMasked}</span>
                  </p>
                  {linkInspection.finalDomain && linkInspection.finalDomain !== linkInspection.domain && (
                    <p className="min-w-0 break-words text-muted">
                      Tên miền đích sau chuyển hướng:{" "}
                      <span className="font-medium text-fg">{linkInspection.finalDomain}</span>
                    </p>
                  )}
                  <p className="max-w-[68ch] min-w-0 break-words text-muted">
                    {formatOrganizerCopyVi(linkInspection.fetchNoteVi)}
                  </p>
                </div>
              </details>
            )}

            {infoSignals.length > 0 && (
              <div className="border-t border-border pt-4" data-ai-precheck-info-signals>
                <h3 className="text-base font-semibold text-fg">
                  Thông tin bổ sung (<span className="tabular-nums">{infoSignals.length}</span>)
                </h3>
                <ul className="mt-2 divide-y divide-border">
                  {infoSignals.map((signal) => (
                    <SignalRow key={signal.id} signal={signal} scope={scope} />
                  ))}
                </ul>
              </div>
            )}

            {passSignals.length > 0 && (
              <details className="border-t border-border pt-3" open={actionableSignals.length === 0}>
                <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-fg">
                  Tín hiệu đã đạt (<span className="tabular-nums">{passSignals.length}</span>)
                </summary>
                <ul className="mt-2 divide-y divide-border">
                  {passSignals.map((signal) => (
                    <SignalRow key={signal.id} signal={signal} scope={scope} />
                  ))}
                </ul>
              </details>
            )}

            <div className="max-w-[68ch] space-y-1 border-t border-border pt-3 text-sm text-muted">
              <p>
                Đây là công cụ tự kiểm tra hỗ trợ trước khi gửi duyệt; quyết định phê duyệt cuối cùng luôn do kiểm duyệt
                viên Give thực hiện.
              </p>
              <p>{formatPlainDisclaimerVi(report.disclaimerVi)}</p>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

function JumpAnchor({ jump, contextText }: { jump: JumpTarget; contextText: string }) {
  const className = "inline-flex min-h-11 shrink-0 items-center px-1 text-sm link"
  if (jump.isRoute) {
    return (
      <Link href={jump.href} className={className}>
        {jump.label}
        <span className="sr-only">: {contextText}</span>
      </Link>
    )
  }
  return (
    <a href={jump.href} className={className}>
      {jump.label}
      <span className="sr-only">: {contextText}</span>
    </a>
  )
}

function SignalRow({ signal, scope }: { signal: RiskSignal; scope: OrganizerPrecheckScope }) {
  const statusLabel =
    signal.severity === "pass"
      ? "Đạt"
      : signal.severity === "info"
        ? "Thông tin"
        : signal.severity === "flag"
          ? "Cảnh báo cần xử lý"
          : "Lưu ý nên bổ sung"
  const jump = jumpTargetForSignal(signal, scope)
  const cleanTitle = formatOrganizerCopyVi(signal.titleVi)
  const cleanDetail = formatOrganizerCopyVi(signal.detailVi)

  return (
    <li className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 basis-56 items-start gap-3">
        <span
          aria-hidden
          className={
            signal.severity === "pass"
              ? "mt-0.5 flex size-5 shrink-0 items-center justify-center text-primary"
              : signal.severity === "info"
                ? "mt-0.5 flex size-5 shrink-0 items-center justify-center text-muted"
                : signal.severity === "flag"
                  ? "mt-0.5 flex size-5 shrink-0 items-center justify-center text-danger"
                  : "mt-0.5 flex size-5 shrink-0 items-center justify-center text-warning"
          }
        >
          {signal.severity === "pass" ? (
            <CheckIcon width={20} height={20} />
          ) : signal.severity === "info" ? (
            <InfoIcon width={20} height={20} />
          ) : (
            <AlertCircleIcon width={20} height={20} />
          )}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-base font-medium break-words text-fg">
            <span className="sr-only">{statusLabel}: </span>
            {cleanTitle}
          </p>
          <p className="max-w-[68ch] text-sm break-words text-muted">{cleanDetail}</p>
          <p className="text-sm text-muted">
            {PILLAR_LABELS_VI[signal.pillar]} · {SOURCE_LABELS_VI[signal.source]}
          </p>
        </div>
      </div>

      {signal.severity === "pass" ? (
        <span aria-hidden className="shrink-0 text-sm font-medium text-primary">
          Đạt
        </span>
      ) : jump ? (
        <JumpAnchor jump={jump} contextText={cleanTitle} />
      ) : null}
    </li>
  )
}
