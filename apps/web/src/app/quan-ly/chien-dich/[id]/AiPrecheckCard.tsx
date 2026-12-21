"use client"

import { useState, useTransition } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button, buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { AlertCircleIcon, CheckIcon, InfoIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  PILLAR_LABELS_VI,
  RISK_LEVEL_LABELS_VI,
  SCREENING_DISCLAIMER_VI,
  type RiskLevel,
  type RiskSignal,
  type ScreeningReport,
} from "@/lib/ai-screening/types"

import type { OrganizerAiPrecheckResult, OrganizerPrecheckScope } from "./ai-precheck-action"

const SOURCE_LABELS_VI: Record<RiskSignal["source"], string> = {
  rules: "Quy tắc Give",
  give_db: "Dữ liệu Give",
  dosafe: "Kiểm tra an toàn tự động",
  ai: "Phân tích AI",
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

function formatPlainDisclaimerVi(raw: string | undefined): string {
  const text = raw?.trim() || SCREENING_DISCLAIMER_VI
  return text
    .replace(/dữ liệu đối chiếu DOSafe/gi, "dữ liệu cảnh báo an toàn")
    .replace(/\bDOSafe\b/gi, "hệ thống cảnh báo an toàn")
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

function jumpTargetForSignal(
  signal: RiskSignal,
  scope: OrganizerPrecheckScope
): { href: string; label: string } | null {
  if (signal.severity === "pass" || signal.severity === "info") return null
  if (signal.id.startsWith("content-goal-milestone") || signal.id === "content-high-goal-no-milestones") {
    return { href: "#milestones", label: "Xem các mốc" }
  }
  if (signal.pillar === "campaign_content" || signal.id === "phone-offplatform-in-text") {
    return { href: "#content", label: "Sửa nội dung" }
  }
  if (signal.pillar === "bank_account" && scope === "full_owner") {
    return { href: "#receiving-account", label: "Xem tài khoản" }
  }
  return null
}

function dedupeSuggestions(report: ScreeningReport): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of [...report.ai.decree93Gaps, ...report.ai.recommendedChecksVi]) {
    const trimmed = raw.trim()
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed)
      out.push(trimmed)
    }
  }
  return out
}

function hasCoachableContentGaps(
  report: ScreeningReport,
  actionableSignals: readonly RiskSignal[],
  aiSuggestions: readonly string[]
): boolean {
  if (report.ai.decree93Gaps.length > 0 || aiSuggestions.length > 0) {
    return true
  }
  return actionableSignals.some(
    (signal) =>
      signal.pillar === "campaign_content" ||
      signal.id.startsWith("content-") ||
      signal.id === "phone-offplatform-in-text"
  )
}

/**
 * Organizer Pre-Submission AI Self-Check card mounted alongside
 * `CampaignReadinessCard` on editable campaigns (`draft` / `changes_requested`,
 * DOS/Give#557).
 *
 * Design & boundary invariants:
 * - Client-safe: imports only pure types/constants from `@/lib/ai-screening/types`
 *   and invokes the bound Server Action passed from `page.tsx`.
 * - Flat `.card` with semantic tokens and dividers only (zero nested bordered
 *   cards, DESIGN.md 1 & 5).
 * - Uses `variant="secondary"` (`min-h-11`) so the main "Gửi duyệt" submit CTA
 *   remains the sole `.btn-primary` in the submission flow.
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
  const showCoachBridge = report ? hasCoachableContentGaps(report, actionableSignals, aiSuggestions) : false

  return (
    <section id="ai-precheck" aria-labelledby="ai-precheck-title" className="scroll-mt-24 card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="ai-precheck-title" className="flex items-center gap-2 text-h3">
          <ShieldIcon width={20} height={20} className="shrink-0 text-primary" />
          <span>AI tự kiểm tra trước khi gửi duyệt</span>
        </h2>
        {report && <Badge tone={riskBadgeTone(report.riskLevel)}>{RISK_LEVEL_LABELS_VI[report.riskLevel]}</Badge>}
      </div>

      <p className="mt-2 max-w-[68ch] text-sm text-muted">
        {isOwner
          ? "Rà soát nhanh nội dung theo Nghị định 93, ngôn từ kêu gọi, mốc giải ngân, đối chiếu tài khoản nhận tiền, số điện thoại và tín hiệu cảnh báo an toàn trước khi gửi kiểm duyệt viên."
          : "Rà soát nhanh nội dung chiến dịch theo Nghị định 93, ngôn từ kêu gọi và mốc giải ngân. Kiểm tra tài khoản nhận tiền và số điện thoại chỉ hiển thị với người tổ chức chính."}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          variant="secondary"
          className="min-h-11 gap-2"
          disabled={isPending}
          aria-busy={isPending}
          onClick={handleRun}
        >
          <SparkIcon width={20} height={20} />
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
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-semibold text-fg">{report.trustLabelVi}</span>
                <span className="text-muted tabular-nums">
                  Điểm rủi ro: <strong className="font-semibold text-fg">{report.overallScore}/100</strong>
                </span>
                {dosafeNote && <span className="text-muted">{dosafeNote}</span>}
              </div>
              <p className="max-w-[68ch] text-base text-fg">{report.summaryVi}</p>
            </div>

            {scope === "content_only" && (
              <Callout tone="info" title="Phạm vi kiểm tra của đồng tổ chức">
                Báo cáo này chỉ kiểm tra nội dung chiến dịch. Kiểm tra tài khoản nhận tiền, số điện thoại và đối chiếu
                tài chính chỉ hiển thị với người tổ chức chính.
              </Callout>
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
            ) : aiSuggestions.length === 0 ? (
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
                    <li key={`${idx}-${item}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {showCoachBridge && (
              <div
                className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"
                data-ai-precheck-coach-bridge
              >
                <div className="flex items-center gap-1.5 text-sm text-fg">
                  <span>Bạn có thể điền sẵn cột mốc, FAQ và cam kết minh bạch chỉ với 1 chạm ở mục Nội dung.</span>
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
                  <SparkIcon width={18} height={18} />
                  <span>Mở Trợ lý AI gợi ý cột mốc, FAQ &amp; cam kết NĐ 93 (1 chạm)</span>
                </a>
              </div>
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

  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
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
            {signal.titleVi}
          </p>
          <p className="max-w-[68ch] text-sm break-words text-muted">{signal.detailVi}</p>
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
        <a href={jump.href} className="inline-flex min-h-11 shrink-0 items-center px-1 text-sm link">
          {jump.label}
          <span className="sr-only">: {signal.titleVi}</span>
        </a>
      ) : null}
    </li>
  )
}
