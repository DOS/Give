"use client"

import dynamic from "next/dynamic"
import Link from "next/link"
import {
  Component,
  useActionState,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react"

import { CopyButton } from "@/components/CopyButton"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import {
  AlertCircleIcon,
  BankIcon,
  CheckBadgeIcon,
  CheckIcon,
  ChevronDownIcon,
  FlagIcon,
  HelpCircleIcon,
  ImageIcon,
  InfoIcon,
  LedgerIcon,
  LinkIcon,
  LockIcon,
  SearchIcon,
  ShareIcon,
  ShieldIcon,
  UsersIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { FIELD_CONTROL_CLASS, Input } from "@/components/ui/Input"
import { Progress, type ProgressTone } from "@/components/ui/Progress"
import { Textarea } from "@/components/ui/Textarea"
import {
  CANONICAL_KIEM_TRA_URL,
  KIEM_TRA_QUICK_TEST_PRESETS,
  KIEM_TRA_SHARE_PAYLOAD,
  type KiemTraQuickTestPreset,
} from "@/lib/ai-screening/checker-presets"
import {
  buildCheckerCommunityReply,
  COMMUNITY_REPLY_COPY_LABEL,
  COMMUNITY_REPLY_TOAST_LABEL,
} from "@/lib/ai-screening/community-reply"
import {
  IMAGE_SCAN_ALLOWED_MIME_TYPES,
  type ImageForgeryAnalysis,
  type ImageScanExtraction,
  type ImageScanResponse,
} from "@/lib/ai-screening/image-scanner-types"
import { MAX_LINK_URL_CHARS } from "@/lib/ai-screening/link-target"
import {
  buildDonorRiskBreakdown,
  type DonorRiskBreakdown,
  type DonorRiskBreakdownContext,
  type ItemRiskKey,
  type ItemRiskLevel,
  type ReliabilityTier,
  type ScamRedFlagOriginLabelVi,
} from "@/lib/ai-screening/report-breakdown"
import {
  DOSAFE_ORGANIZATION_VERDICT_NOTE_VI,
  dosafeVerdictBadgeTone,
  formatDosafeEntityTypeVi,
  formatDosafeVerdictLabelVi,
  SCREENING_DEMO_PRESETS,
  SCREENING_PILLARS,
  type DosafeEntityVerdict,
  type RiskLevel,
  type RiskSignal,
  type ScreeningPillar,
  type ScreeningReport,
  type SignalSeverity,
} from "@/lib/ai-screening/types"
import { isImeEvent } from "@/lib/keyboard-shortcuts"
import { cn } from "@/lib/utils"
import {
  maskBankAccountForCard,
  maskPhoneForCard,
  scrubPiiInText,
  type VerificationCardInput,
} from "@/lib/verification-card"

import {
  buildCheckerShareLink,
  buildSmartLinkPillMeta,
  buildTaoChienDichHandoffHref,
  CHECKER_PILLAR_TITLES_VI,
  CHECKER_RISK_BADGE_LABELS_VI,
  classifyTrafficLightVerdict,
  detectSmartCheckerInput,
  formatPlainDisclaimerVi,
  formatPlainDisplayCopyVi,
  getLinkFallbackNotice,
  hasShareableCheckerTarget,
  IMAGE_SCAN_CONFIDENCE_LABELS_VI,
  IMAGE_SCAN_SOURCE_KIND_LABELS_VI,
  sanitizeDeepLinkUrl,
  stageTaoChienDichHandoffDraft,
  SUPPORTED_CHECKER_BANKS,
  type PublicAiCheckAction,
  type PublicAiCheckCampaignSummary,
  type PublicAiCheckResult,
  type SmartInputKind,
  type TrafficLightTone,
} from "./checker-shared"
import { extractImageFileFromClipboard, ImageScanFeedbackStrip, useImageScanner } from "./ImageDropzoneScanner"
import type { VerificationCardModalProps } from "./VerificationCardModal"

const LazyVerificationCardModal = dynamic<VerificationCardModalProps>(
  () => import("./VerificationCardModal").then((mod) => mod.VerificationCardModal),
  { ssr: false }
)

const preloadVerificationCardModal = () => {
  if (typeof window !== "undefined") {
    void import("./VerificationCardModal").catch(() => {})
  }
}

export class VerificationCardErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-verification-card-error
          className="rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          Công cụ tạm thời chưa tải được — hãy tải lại trang.
        </div>
      )
    }
    return this.props.children
  }
}

export interface AiCheckerClientProps {
  action: PublicAiCheckAction
  /** Optional sanitized `?url=` or `?q=` prefill query from `/kiem-tra` (never auto-submits). */
  initialQuery?: string
}

const MAX_PREFILL_LINK_CHARS = 500
const MAX_SESSION_COMPARISON_ITEMS = 5
const PUBLIC_VERIFIABLE_CAMPAIGN_STATUSES = new Set(["approved", "live", "settling", "succeeded", "failed", "closed"])

/**
 * Fail-closed gate for marking a Give.vn campaign record as `dbVerified` in
 * Block 3's `Link / Nền tảng` row:
 * - Requires a verified organizer and an approved public campaign status.
 * - Rejects any campaign with `paymentsStopped === true`.
 * - For `back` campaigns in `succeeded` status (the only status where Give's
 *   `set_payment_requests_stopped` can halt payments without changing `status`,
 *   exposed on `public_campaigns.payments_stopped_at`), requires explicit
 *   `paymentsStopped === false` so stopped projects never earn a green badge.
 */
function isDbVerifiedCampaignSummary(campaign: PublicAiCheckCampaignSummary | undefined): boolean {
  if (!campaign || !campaign.organizerVerified) return false
  if (!PUBLIC_VERIFIABLE_CAMPAIGN_STATUSES.has(campaign.status)) return false
  if (campaign.paymentsStopped === true) return false
  if (campaign.type === "back" && campaign.status === "succeeded" && campaign.paymentsStopped !== false) {
    return false
  }
  return true
}

interface SessionComparisonItem {
  id: string
  labelVi: string
  kind: "text" | "image" | "campaign" | "demo"
  verdictTone: TrafficLightTone
  badgeTone: BadgeTone
  badgeLabelVi: string
  score: number
  forgeryVerdict?: ImageForgeryAnalysis["verdict"]
  checkedAtLabel: string
}

function sanitizeClientInitialQuery(raw: string | undefined): string {
  if (!raw) return ""
  const trimmedRaw = raw.trim()
  if (/^(?:javascript|data|vbscript|file):/i.test(trimmedRaw)) return ""
  if (/^https?:\/\//i.test(trimmedRaw)) {
    return sanitizeDeepLinkUrl(trimmedRaw)
  }
  if (!/\s/.test(trimmedRaw) && detectSmartCheckerInput(trimmedRaw).kind === "url") {
    return sanitizeDeepLinkUrl(trimmedRaw)
  }
  let cleaned = ""
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    if (code === 0x0d) continue
    if (code === 0x0a || code === 0x09) {
      cleaned += " "
      continue
    }
    if (code <= 0x1f || code === 0x7f) continue
    cleaned += raw[i]
  }
  const sliced = cleaned.replace(/\s+/g, " ").trim().slice(0, MAX_PREFILL_LINK_CHARS)
  const lastCode = sliced.length > 0 ? sliced.charCodeAt(sliced.length - 1) : 0
  const safeSliced = lastCode >= 0xd800 && lastCode <= 0xdbff ? sliced.slice(0, -1) : sliced
  return safeSliced.trim()
}

function formatViTimeShort(timestampMs: number): string {
  try {
    return new Date(timestampMs).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    })
  } catch {
    return ""
  }
}

function formatForgeryPct(score: number): string {
  return `${Math.round(score * 100)}%`
}

function formatForgeryDateVi(ymd: string | null): string | null {
  if (!ymd) return null
  const parts = ymd.split("-")
  if (parts.length !== 3) return ymd
  return `${parts[2]}/${parts[1]}/${parts[0]}`
}

function formatPlainForgeryCopyVi(raw: string, maxChars: number): string {
  const withoutPrefix = raw.replace(/^\[VLM\]\s*verdict=[A-Z_]+(?:\s*\([^)]*\))?:\s*/i, "").trim()
  return scrubPiiInText(formatPlainDisclaimerVi(withoutPrefix), maxChars)
}

function forgeryVerdictBadgeMeta(verdict: ImageForgeryAnalysis["verdict"]): {
  tone: BadgeTone
  labelVi: string
} {
  switch (verdict) {
    case "PASS":
      return { tone: "neutral", labelVi: "Chưa thấy dấu hiệu chỉnh sửa ảnh" }
    case "REVIEW":
      return { tone: "warning", labelVi: "Cần đối chiếu thêm với chứng từ gốc" }
    case "REJECT":
      return { tone: "danger", labelVi: "Phát hiện dấu hiệu nghi chỉnh sửa ảnh" }
  }
}

function ImageForgeryAnalysisPanel({ forgery }: { forgery: ImageForgeryAnalysis }) {
  const verdictMeta = forgeryVerdictBadgeMeta(forgery.verdict)
  const formattedAmount = formatMentionedAmountVi(forgery.extractedHints.amountVnd)
  const formattedDate = formatForgeryDateVi(forgery.extractedHints.dateVn)
  const hasHints = Boolean(
    formattedAmount ||
    formattedDate ||
    forgery.extractedHints.bankHint ||
    forgery.extractedHints.accountLast4 ||
    forgery.extractedHints.referenceCodes.length > 0
  )
  const hasLayerScores =
    forgery.layerScores.classical !== undefined ||
    forgery.layerScores.vlmSemantic !== undefined ||
    forgery.layerScores.ruleBased !== undefined ||
    forgery.layerScores.ttd !== undefined

  return (
    <div
      className="min-w-0 space-y-4 rounded-md bg-surface p-4"
      data-image-forgery-panel
      data-forgery-verdict={forgery.verdict}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <ShieldIcon width={18} height={18} className="shrink-0 text-primary" />
          <h3 className="min-w-0 text-base font-semibold break-words text-fg">
            Phân tích dấu hiệu chỉnh sửa ảnh chứng từ
          </h3>
        </div>
        <Badge tone={verdictMeta.tone} wrap data-forgery-verdict-badge={forgery.verdict}>
          {verdictMeta.labelVi}
        </Badge>
      </div>

      {forgery.reasoningVi && (
        <p className="max-w-[68ch] text-sm text-fg" data-forgery-reasoning>
          {formatPlainForgeryCopyVi(forgery.reasoningVi, 600)}
        </p>
      )}

      {forgery.tamperRegions.length > 0 && (
        <div className="space-y-2 rounded bg-warning-soft p-3" data-forgery-tamper-regions>
          <p className="flex items-center gap-2 text-sm font-semibold text-warning tabular-nums">
            <AlertCircleIcon width={16} height={16} className="shrink-0" />
            <span>Phát hiện {forgery.tamperRegions.length} vùng nghi vấn chỉnh sửa trên ảnh</span>
          </p>
          <ul className="space-y-1 text-sm text-fg tabular-nums">
            {forgery.tamperRegions.slice(0, 6).map((region, idx) => (
              <li key={idx}>
                Vùng {idx + 1}: vị trí ({Math.round(region.x)}, {Math.round(region.y)}) · kích thước{" "}
                {Math.round(region.w)}×{Math.round(region.h)}
                {region.score !== undefined ? ` · mức nghi vấn ${formatForgeryPct(region.score)}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasHints && (
        <dl className="grid gap-3 text-sm sm:grid-cols-2" data-forgery-extracted-hints>
          {formattedAmount && (
            <div className="min-w-0 rounded bg-raised p-3">
              <dt className="text-muted">Số tiền đọc được trên chứng từ</dt>
              <dd className="mt-1 font-semibold text-fg tabular-nums">{formattedAmount}</dd>
            </div>
          )}
          {formattedDate && (
            <div className="min-w-0 rounded bg-raised p-3">
              <dt className="text-muted">Ngày giao dịch ghi trên ảnh</dt>
              <dd className="mt-1 font-semibold text-fg tabular-nums">{formattedDate}</dd>
            </div>
          )}
          {(forgery.extractedHints.bankHint || forgery.extractedHints.accountLast4) && (
            <div className="min-w-0 rounded bg-raised p-3">
              <dt className="text-muted">Ngân hàng / tài khoản (đã che theo Nghị định 13)</dt>
              <dd className="mt-1 font-semibold text-fg tabular-nums">
                {[
                  forgery.extractedHints.bankHint ? scrubPiiInText(forgery.extractedHints.bankHint, 80) : null,
                  forgery.extractedHints.accountLast4 ? `****${forgery.extractedHints.accountLast4}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </dd>
            </div>
          )}
          {forgery.extractedHints.referenceCodes.length > 0 && (
            <div className="min-w-0 rounded bg-raised p-3">
              <dt className="text-muted">Mã tham chiếu nhận diện</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5 font-mono text-sm font-semibold text-fg">
                {forgery.extractedHints.referenceCodes.map((code) => (
                  <span key={code} className="rounded bg-surface px-1.5 py-0.5">
                    {code}
                  </span>
                ))}
              </dd>
            </div>
          )}
        </dl>
      )}

      {(hasLayerScores || forgery.reasons.length > 0) && (
        <details className="group/forgery-layers rounded bg-raised p-3" data-forgery-layer-details>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-fg [&::-webkit-details-marker]:hidden">
            <span>Xem chỉ số chi tiết phân tích ảnh</span>
            <span className="inline-flex items-center gap-2 text-sm text-muted tabular-nums">
              <span>{formatForgeryPct(forgery.finalScore)}</span>
              <ChevronDownIcon
                width={16}
                height={16}
                className="shrink-0 text-muted transition-transform duration-150 group-open/forgery-layers:rotate-180 motion-reduce:transition-none"
              />
            </span>
          </summary>
          <div className="mt-3 space-y-3 border-t border-border pt-3 text-sm">
            {hasLayerScores && (
              <dl className="grid gap-2 tabular-nums sm:grid-cols-2">
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted">Điểm nghi vấn tổng hợp</dt>
                  <dd className="font-semibold text-fg">{formatForgeryPct(forgery.finalScore)}</dd>
                </div>
                {forgery.layerScores.classical !== undefined && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Phân tích cấu trúc ảnh</dt>
                    <dd className="font-semibold text-fg">{formatForgeryPct(forgery.layerScores.classical)}</dd>
                  </div>
                )}
                {forgery.layerScores.vlmSemantic !== undefined && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Đối chiếu ngữ nghĩa chứng từ</dt>
                    <dd className="font-semibold text-fg">{formatForgeryPct(forgery.layerScores.vlmSemantic)}</dd>
                  </div>
                )}
                {forgery.layerScores.ruleBased !== undefined && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Quy tắc định dạng chứng từ</dt>
                    <dd className="font-semibold text-fg">{formatForgeryPct(forgery.layerScores.ruleBased)}</dd>
                  </div>
                )}
                {forgery.layerScores.ttd !== undefined && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Phát hiện chỉnh sửa chữ số</dt>
                    <dd className="font-semibold text-fg">{formatForgeryPct(forgery.layerScores.ttd)}</dd>
                  </div>
                )}
              </dl>
            )}
            {forgery.reasons.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-muted">
                {forgery.reasons.map((reason, idx) => (
                  <li key={idx} className="max-w-[68ch] break-words">
                    {formatPlainForgeryCopyVi(reason, 300)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      )}

      <p className="max-w-[68ch] text-sm text-muted" data-forgery-disclaimer>
        {formatPlainDisclaimerVi(forgery.disclaimerVi)}
      </p>
    </div>
  )
}

interface ManualFormValues {
  phone: string
  bankBin: string
  accountNumber: string
  accountName: string
  organizerName: string
  socialUrl: string
  campaignTitle: string
  goalAmountVnd: string
  campaignStory: string
}

const EMPTY_MANUAL_VALUES: ManualFormValues = {
  phone: "",
  bankBin: "",
  accountNumber: "",
  accountName: "",
  organizerName: "",
  socialUrl: "",
  campaignTitle: "",
  goalAmountVnd: "",
  campaignStory: "",
}

function readFormValue(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === "string" ? value : ""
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

function riskProgressTone(level: RiskLevel): ProgressTone {
  switch (level) {
    case "low":
      return "primary"
    case "medium":
      return "warning"
    case "high":
    case "critical":
      return "danger"
  }
}

function trafficLightSurfaceClass(tone: TrafficLightTone): string {
  switch (tone) {
    case "safe":
      return "bg-primary-soft"
    case "warning":
      return "bg-warning-soft"
    case "danger":
      return "bg-danger-soft"
    case "neutral":
      return "bg-surface"
  }
}

function trafficLightIcon(tone: TrafficLightTone) {
  switch (tone) {
    case "safe":
      return <CheckBadgeIcon width={24} height={24} className="shrink-0 text-primary" />
    case "warning":
      return <AlertCircleIcon width={24} height={24} className="shrink-0 text-warning" />
    case "danger":
      return <FlagIcon width={24} height={24} className="shrink-0 text-danger" />
    case "neutral":
      return <HelpCircleIcon width={24} height={24} className="shrink-0 text-muted" />
  }
}

function trafficLightBulletIcon(tone: TrafficLightTone) {
  switch (tone) {
    case "safe":
      return <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
    case "warning":
      return <AlertCircleIcon width={16} height={16} className="mt-0.5 shrink-0 text-warning" />
    case "danger":
      return <FlagIcon width={16} height={16} className="mt-0.5 shrink-0 text-danger" />
    case "neutral":
      return <InfoIcon width={16} height={16} className="mt-0.5 shrink-0 text-muted" />
  }
}

function smartKindIcon(kind: SmartInputKind) {
  switch (kind) {
    case "give_campaign":
    case "url":
      return <LinkIcon width={16} height={16} className="shrink-0 text-primary" />
    case "phone":
      return <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
    case "bank_account":
      return <BankIcon width={16} height={16} className="shrink-0 text-primary" />
    case "text":
    case "empty":
      return <LedgerIcon width={16} height={16} className="shrink-0 text-primary" />
  }
}

function signalSourceLabelVi(source: RiskSignal["source"]): string {
  switch (source) {
    case "rules":
      return "Quy tắc Give"
    case "give_db":
      return "Dữ liệu Give"
    case "dosafe":
      return "Kiểm tra an toàn tự động"
    case "ai":
      return "Phân tích AI"
  }
}

function pillarIcon(pillar: ScreeningPillar) {
  switch (pillar) {
    case "phone":
      return <ShieldIcon width={20} height={20} className="shrink-0 text-primary" />
    case "bank_account":
      return <BankIcon width={20} height={20} className="shrink-0 text-primary" />
    case "organizer":
      return <UsersIcon width={20} height={20} className="shrink-0 text-primary" />
    case "campaign_content":
      return <LedgerIcon width={20} height={20} className="shrink-0 text-primary" />
  }
}

function signalSeverityIcon(severity: SignalSeverity) {
  switch (severity) {
    case "pass":
      return <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
    case "info":
      return <InfoIcon width={16} height={16} className="mt-0.5 shrink-0 text-muted" />
    case "warn":
      return <AlertCircleIcon width={16} height={16} className="mt-0.5 shrink-0 text-warning" />
    case "flag":
      return <FlagIcon width={16} height={16} className="mt-0.5 shrink-0 text-danger" />
  }
}

function reliabilityBadgeTone(tier: ReliabilityTier): BadgeTone {
  switch (tier) {
    case "sufficient":
      return "brand"
    case "partial":
      return "warning"
    case "insufficient":
      return "neutral"
  }
}

function reliabilityProgressTone(tier: ReliabilityTier): ProgressTone {
  switch (tier) {
    case "sufficient":
      return "primary"
    case "partial":
      return "warning"
    case "insufficient":
      return "neutral"
  }
}

function formatRedFlagOriginBadge(origin: ScamRedFlagOriginLabelVi): { labelVi: string; tone: BadgeTone } {
  switch (origin) {
    case "Code kiểm tra tự động":
      return { labelVi: "Code tự động", tone: "info" }
    case "Cảnh báo lừa đảo cộng đồng":
      return { labelVi: "Cảnh báo cộng đồng", tone: "danger" }
    case "Nhận định AI":
      return { labelVi: "Nhận định AI", tone: "warning" }
  }
}

function itemRiskBadgeTone(level: ItemRiskLevel, provided: boolean): BadgeTone {
  if (!provided || level === "unverified") return "neutral"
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

function itemRiskIcon(key: ItemRiskKey) {
  switch (key) {
    case "link":
      return <LinkIcon width={16} height={16} className="shrink-0 text-primary" />
    case "bank_account":
      return <BankIcon width={16} height={16} className="shrink-0 text-primary" />
    case "phone":
      return <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
    case "organizer":
      return <UsersIcon width={16} height={16} className="shrink-0 text-primary" />
    case "content":
      return <LedgerIcon width={16} height={16} className="shrink-0 text-primary" />
  }
}

function DonorRiskBreakdownSection({
  breakdown,
  verdictTone,
  hasSubmittedStory,
  communityReplyText,
  onPreloadVerificationCard,
  onOpenVerificationCard,
}: {
  breakdown: DonorRiskBreakdown
  verdictTone: TrafficLightTone
  hasSubmittedStory: boolean
  communityReplyText?: string | null
  onPreloadVerificationCard: () => void
  onOpenVerificationCard: () => void
}) {
  const { accuracyOverview, scamRedFlags, itemRisks, suggestions } = breakdown
  const hasCriticalFlag = scamRedFlags.some((item) => item.severity === "flag")
  const providedItemCount = itemRisks.filter((row) => row.provided).length
  const isVerifiedClear = scamRedFlags.length === 0 && verdictTone === "safe"
  const displayedSuggestions = hasSubmittedStory
    ? suggestions.filter((step) => !/^Dán thêm nội dung bài đăng/i.test(step.trim()))
    : suggestions

  return (
    <div className="space-y-4" data-donor-risk-breakdown>
      {/* Block 1: Completeness & Consistency Overview */}
      <section
        aria-label="Độ đầy đủ và tính nhất quán thông tin"
        className="min-w-0 space-y-4 rounded-md bg-surface p-4"
        data-breakdown-block="accuracy"
      >
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <h3 className="min-w-0 text-base font-semibold break-words text-fg">
              1. Độ đầy đủ &amp; tính nhất quán thông tin
            </h3>
            <span className="mt-0.5 shrink-0">
              <InfoTip label="Giải thích độ đầy đủ dữ liệu đối chiếu">
                Tỷ lệ phần trăm phản ánh lượng thông tin có thể kiểm chứng (đường dẫn, tài khoản, số điện thoại, hồ sơ
                người kêu gọi và nội dung bài đăng). Thiếu thông tin không đồng nghĩa an toàn.
              </InfoTip>
            </span>
          </div>
          <Badge
            tone={reliabilityBadgeTone(accuracyOverview.reliabilityTier)}
            wrap
            data-completeness-tier={accuracyOverview.reliabilityTier}
          >
            {accuracyOverview.reliabilityLabelVi}
          </Badge>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted">Mức độ đầy đủ dữ liệu đối chiếu</span>
            <span className="font-semibold text-fg tabular-nums" data-completeness-score>
              {accuracyOverview.completenessScore}%
            </span>
          </div>
          <Progress
            value={accuracyOverview.completenessScore}
            max={100}
            size="md"
            tone={reliabilityProgressTone(accuracyOverview.reliabilityTier)}
            aria-label={`Độ đầy đủ dữ liệu đối chiếu ${accuracyOverview.completenessScore}%`}
          />
        </div>

        {accuracyOverview.aiAccuracyAssessmentVi && (
          <div className="min-w-0 space-y-1 rounded bg-raised p-3" data-ai-accuracy-assessment>
            <p className="text-sm font-semibold text-fg">Nhận định tính nhất quán từ AI</p>
            <p className="max-w-[68ch] text-sm break-words text-fg">
              {formatPlainDisplayCopyVi(accuracyOverview.aiAccuracyAssessmentVi)}
            </p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-2 rounded bg-raised p-3" data-accuracy-verified-points>
            <p className="text-sm font-semibold text-fg">Điểm đã đối chiếu được</p>
            {accuracyOverview.verifiedPointsVi.length > 0 ? (
              <ul className="space-y-1.5 text-sm text-fg">
                {accuracyOverview.verifiedPointsVi.map((point, idx) => (
                  <li key={idx} className="flex min-w-0 items-start gap-2">
                    <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
                    <span className="max-w-[68ch] min-w-0 break-words">{formatPlainDisplayCopyVi(point)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Chưa có điểm xác minh định danh chính thức nào từ dữ liệu hiện có.</p>
            )}
          </div>

          <div className="min-w-0 space-y-2 rounded bg-raised p-3" data-accuracy-missing-points>
            <p className="text-sm font-semibold text-fg">Thông tin còn thiếu hoặc chưa khớp</p>
            {accuracyOverview.missingOrInconsistentVi.length > 0 ? (
              <ul className="space-y-1.5 text-sm text-fg">
                {accuracyOverview.missingOrInconsistentVi.map((item, idx) => (
                  <li key={idx} className="flex min-w-0 items-start gap-2">
                    <AlertCircleIcon width={16} height={16} className="mt-0.5 shrink-0 text-warning" />
                    <span className="max-w-[68ch] min-w-0 break-words">{formatPlainDisplayCopyVi(item)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Chưa ghi nhận điểm thiếu hụt hoặc mâu thuẫn nổi bật.</p>
            )}
          </div>
        </div>
      </section>

      {/* Block 2: Scam Red Flags with Source Attribution */}
      <section
        aria-label="Dấu hiệu nghi vấn hoặc lừa đảo"
        className="min-w-0 space-y-3 rounded-md bg-surface p-4"
        data-breakdown-block="red-flags"
      >
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 text-base font-semibold break-words text-fg">2. Dấu hiệu nghi vấn / lừa đảo</h3>
          <Badge
            tone={
              scamRedFlags.length === 0
                ? isVerifiedClear
                  ? "brand"
                  : "neutral"
                : hasCriticalFlag
                  ? "danger"
                  : "warning"
            }
            wrap
            className={scamRedFlags.length === 0 && !isVerifiedClear ? "bg-raised" : undefined}
            data-red-flags-count
          >
            {scamRedFlags.length === 0
              ? isVerifiedClear
                ? "Chưa thấy dấu hiệu lừa đảo"
                : "Chưa ghi nhận cảnh báo — chưa đủ dữ liệu"
              : `${scamRedFlags.length} dấu hiệu cần chú ý`}
          </Badge>
        </div>

        {scamRedFlags.length === 0 ? (
          isVerifiedClear ? (
            <div
              className="flex min-w-0 items-start gap-2.5 rounded bg-primary-soft p-3 text-sm text-fg"
              data-red-flags-clear
            >
              <CheckBadgeIcon width={18} height={18} className="mt-0.5 shrink-0 text-primary" />
              <p className="max-w-[68ch] min-w-0 break-words">
                Chưa phát hiện dấu hiệu lừa đảo rõ rệt từ các dữ liệu đã đối chiếu và xác minh.
              </p>
            </div>
          ) : (
            <div
              className="flex min-w-0 items-start gap-2.5 rounded bg-raised p-3 text-sm text-fg"
              data-red-flags-neutral
            >
              <InfoIcon width={18} height={18} className="mt-0.5 shrink-0 text-muted" />
              <p className="max-w-[68ch] min-w-0 break-words">
                Chưa ghi nhận cảnh báo lừa đảo từ dữ liệu hiện có, nhưng hệ thống chưa đủ thông tin xác minh để khẳng
                định an toàn. Hãy bổ sung thêm nội dung hoặc đối chiếu trực tiếp trước khi chuyển tiền.
              </p>
            </div>
          )
        ) : (
          <ul className="space-y-2.5" data-red-flags-list>
            {scamRedFlags.map((flag) => {
              const originBadge = formatRedFlagOriginBadge(flag.originLabelVi)
              const cleanTitle = formatPlainDisplayCopyVi(flag.titleVi)
              const cleanDetail = formatPlainDisplayCopyVi(flag.detailVi)
              return (
                <li
                  key={flag.id}
                  data-scam-red-flag={flag.severity}
                  className="flex min-w-0 items-start gap-2.5 rounded bg-raised p-3 text-sm"
                >
                  {flag.severity === "flag" ? (
                    <FlagIcon width={16} height={16} className="mt-0.5 shrink-0 text-danger" />
                  ) : (
                    <AlertCircleIcon width={16} height={16} className="mt-0.5 shrink-0 text-warning" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="min-w-0 font-semibold break-words text-fg">{cleanTitle}</span>
                      <Badge tone={originBadge.tone} wrap data-red-flag-origin={originBadge.labelVi}>
                        {originBadge.labelVi}
                      </Badge>
                    </div>
                    {cleanDetail && cleanDetail !== cleanTitle && (
                      <p className="max-w-[68ch] break-words text-muted">{cleanDetail}</p>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Block 3: Per-Item Risk Cards (Zero Raw PII) */}
      <section
        aria-label="Mức độ rủi ro theo từng thông tin cung cấp"
        className="min-w-0 space-y-3 rounded-md bg-surface p-4"
        data-breakdown-block="item-risks"
      >
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 text-base font-semibold break-words text-fg">
            3. Mức độ rủi ro theo từng thông tin cung cấp
          </h3>
          <Badge tone="neutral" wrap className="bg-raised" data-item-risks-provided-count>
            {providedItemCount}/{itemRisks.length} mục có dữ liệu
          </Badge>
        </div>

        <ul className="grid gap-3 sm:grid-cols-2" data-item-risks-grid>
          {itemRisks.map((row) => (
            <li
              key={row.key}
              data-item-risk-row={row.key}
              data-item-risk-level={row.riskLevel}
              className={cn("min-w-0 space-y-1.5 rounded bg-raised p-3", row.key === "content" && "sm:col-span-2")}
            >
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-fg">
                  {itemRiskIcon(row.key)}
                  <span className="min-w-0 break-words">{row.labelVi}</span>
                </span>
                <Badge tone={itemRiskBadgeTone(row.riskLevel, row.provided)} wrap data-item-risk-badge={row.riskLevel}>
                  {row.badgeLabelVi}
                </Badge>
              </div>
              <p className="text-sm font-medium break-words text-fg tabular-nums" data-item-risk-value>
                {formatPlainDisplayCopyVi(row.maskedValueVi)}
              </p>
              <p className="max-w-[68ch] text-sm break-words text-muted">{formatPlainDisplayCopyVi(row.reasonVi)}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Block 4: Prioritized Action Checklist + Anonymized Shareable Verification Card */}
      <section
        aria-label="Gợi ý hành động trước khi chuyển tiền"
        className="min-w-0 space-y-3 rounded-md bg-surface p-4"
        data-breakdown-block="suggestions"
      >
        <div className="flex min-w-0 items-start justify-between gap-2">
          <h3 className="min-w-0 text-base font-semibold break-words text-fg">
            4. Gợi ý hành động trước khi chuyển tiền
          </h3>
          <span className="mt-0.5 shrink-0">
            <InfoTip label="Giải thích danh sách gợi ý hành động">
              Các bước ưu tiên giúp bạn tự đối chiếu nhanh trước khi chuyển khoản, đặc biệt khi phát hiện cảnh báo hoặc
              còn thiếu thông tin minh bạch.
            </InfoTip>
          </span>
        </div>

        <ol className="space-y-2" data-action-suggestions>
          {displayedSuggestions.map((step, idx) => (
            <li key={idx} className="flex min-w-0 items-start gap-2.5 rounded bg-raised p-3 text-sm text-fg">
              <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded bg-primary-soft text-xs font-semibold text-primary tabular-nums">
                {idx + 1}
              </span>
              <span className="max-w-[68ch] min-w-0 break-words">{formatPlainDisplayCopyVi(step)}</span>
            </li>
          ))}
        </ol>

        <div
          className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center print:hidden"
          data-result-share-actions
        >
          <Button
            type="button"
            variant="secondary"
            onMouseEnter={onPreloadVerificationCard}
            onFocus={onPreloadVerificationCard}
            onClick={onOpenVerificationCard}
            className="min-h-11 max-sm:w-full"
            data-open-verification-card
          >
            <ShareIcon width={18} height={18} />
            Tạo thẻ kết quả chia sẻ Zalo / Facebook
          </Button>

          {communityReplyText && (
            <div className="flex min-w-0 items-center gap-2 max-sm:w-full print:hidden" data-community-reply-action>
              <CopyButton
                value={communityReplyText}
                label={COMMUNITY_REPLY_COPY_LABEL}
                toastLabel={COMMUNITY_REPLY_TOAST_LABEL}
                className="min-h-11 min-w-0 shrink max-sm:flex-1 print:hidden"
              />
              <InfoTip label="Giải thích nội dung nhận xét đăng bình luận">
                Lời nhận xét dùng giọng điệu trung lập, chỉ mang tính tham khảo và không nêu tên cá nhân, số điện thoại
                hay số tài khoản (liên kết đính kèm giữ địa chỉ bài đăng gốc nếu có), sẵn sàng dán bình luận Facebook,
                Threads hoặc Zalo.
              </InfoTip>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

function dosafeStatusCopy(report: ScreeningReport): { tone: BadgeTone; label: string; description: string } {
  const flaggedCount = report.dosafe.verdicts.filter((v) => v.flagged || v.riskScore >= 75).length
  switch (report.dosafe.status) {
    case "ok":
      return flaggedCount > 0
        ? {
            tone: "danger",
            label: `Phát hiện ${flaggedCount} cảnh báo an toàn`,
            description:
              "Hệ thống kiểm tra an toàn tự động ghi nhận tín hiệu cảnh báo khớp với thông tin được tra cứu. Hãy dừng lại xác minh kỹ trước khi chuyển tiền.",
          }
        : {
            tone: "neutral",
            label: "Đã đối chiếu an toàn · Chưa có cảnh báo",
            description:
              "Các thông tin hợp lệ đã được đối chiếu qua dữ liệu cảnh báo an toàn và hiện chưa ghi nhận báo cáo lừa đảo trùng khớp.",
          }
    case "partial":
      return {
        tone: flaggedCount > 0 ? "danger" : "warning",
        label: "Đối chiếu cảnh báo an toàn một phần",
        description:
          "Một phần thông tin đã đối chiếu thành công qua dữ liệu cảnh báo an toàn; một số mục còn lại tạm chưa phản hồi kịp thời.",
      }
    case "rate_limited":
      return {
        tone: "warning",
        label: "Kênh đối chiếu cảnh báo tạm giới hạn lưu lượng",
        description:
          "Kênh tra cứu cảnh báo an toàn tạm quá tải lưu lượng; kết quả bên dưới vẫn tổng hợp từ bộ quy tắc Give và phân tích nội dung.",
      }
    case "unavailable":
      return {
        tone: "warning",
        label: "Kênh đối chiếu cảnh báo tạm thời gián đoạn",
        description:
          "Chưa thể kết nối tới kênh đối chiếu cảnh báo an toàn ở thời điểm này. Các quy tắc minh bạch Give và phân tích nội dung vẫn hoạt động bình thường.",
      }
    case "skipped":
      return {
        tone: "neutral",
        label: "Chưa cần đối chiếu cảnh báo trực tiếp",
        description:
          "Lượt kiểm tra này chạy ở chế độ hồ sơ giả lập minh họa hoặc chưa có thông tin định danh (SĐT, số tài khoản kèm ngân hàng, liên kết) để đối chiếu cảnh báo an toàn.",
      }
  }
}

function aiStatusCopy(report: ScreeningReport): { tone: BadgeTone; label: string; note: string } {
  switch (report.ai.status) {
    case "ok":
      return {
        tone: "brand",
        label: "AI đã hoàn tất phân tích ngữ cảnh",
        note: "Dữ liệu cá nhân đã được ẩn danh trước khi tổng hợp nhận định theo Nghị định 93/2021.",
      }
    case "skipped":
      return {
        tone: "neutral",
        label: "Chế độ quy tắc thuần (không gọi AI bên ngoài)",
        note: "Hồ sơ mẫu giả lập hoặc đầu vào ngắn chạy trực tiếp bằng bộ quy tắc minh bạch Give để trả kết quả tức thì.",
      }
    case "skipped_no_key":
      return {
        tone: "neutral",
        label: "Phân tích AI chưa bật trên môi trường này",
        note: "Hệ thống vẫn hoàn tất đánh giá bằng bộ quy tắc minh bạch Give và dữ liệu đối chiếu sẵn có.",
      }
    case "timeout":
    case "error":
      return {
        tone: "warning",
        label: "Phân tích AI tạm thời không khả dụng",
        note: "Kênh AI phản hồi chậm hoặc gián đoạn; điểm rủi ro vẫn được tính đầy đủ từ quy tắc Give và đối chiếu cảnh báo an toàn.",
      }
  }
}

const RELATIVE_URL_SENTINEL_ORIGIN = "https://give.invalid"

function hasControlCharOrBackslash(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return true
  }
  return false
}

export function isSafeEvidenceUrl(url: string | undefined): url is string {
  if (!url || hasControlCharOrBackslash(url)) return false
  if (url.startsWith("/")) {
    if (url.startsWith("//")) return false
    try {
      return new URL(url, RELATIVE_URL_SENTINEL_ORIGIN).origin === RELATIVE_URL_SENTINEL_ORIGIN
    } catch {
      return false
    }
  }
  try {
    const parsed = new URL(url)
    return parsed.protocol === "https:"
  } catch {
    return false
  }
}

function formatViDate(iso: string | undefined): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
}

function DosafeVerdictRow({ verdict }: { verdict: DosafeEntityVerdict }) {
  const isOrganization = verdict.entityType.trim().toLowerCase() === "organization"
  const badgeTone = dosafeVerdictBadgeTone(verdict)
  const badgeLabel = formatDosafeVerdictLabelVi(verdict)
  return (
    <li className="min-w-0 rounded bg-raised p-3" data-dosafe-verdict>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-muted">{formatDosafeEntityTypeVi(verdict.entityType)}</span>
          <span className="text-sm font-semibold text-fg tabular-nums">{verdict.entityIdMasked}</span>
          <Badge tone={badgeTone} wrap>
            {badgeLabel}
          </Badge>
          {verdict.clusterLinked && (
            <Badge tone="danger" wrap>
              Liên kết cụm cảnh báo
            </Badge>
          )}
        </div>
        <span className="text-sm font-semibold text-muted tabular-nums">Mức rủi ro: {verdict.riskScore}/100</span>
      </div>

      {isOrganization && (
        <p className="mt-1.5 max-w-[68ch] text-sm text-muted">{DOSAFE_ORGANIZATION_VERDICT_NOTE_VI}</p>
      )}

      {verdict.summary && <p className="mt-1.5 max-w-[68ch] text-sm text-fg">{verdict.summary}</p>}

      {(verdict.sources.length > 0 || verdict.categories.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {verdict.sources.length > 0 && (
            <span>
              <strong className="font-medium text-fg">Nguồn:</strong> {verdict.sources.join(", ")}
            </span>
          )}
          {verdict.categories.length > 0 && (
            <span>
              <strong className="font-medium text-fg">Nhóm tín hiệu:</strong> {verdict.categories.join(", ")}
            </span>
          )}
        </div>
      )}
    </li>
  )
}

function formatMentionedAmountVi(raw: string | null): string | null {
  if (!raw) return null
  if (/^\d+$/.test(raw)) {
    const grouped = raw.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
    return `${grouped} ₫`
  }
  return raw
}

function ExtractedImageSummaryPanel({
  extraction,
  onEditManual,
}: {
  extraction: ImageScanExtraction
  onEditManual: () => void
}) {
  const formattedAmount = formatMentionedAmountVi(extraction.amountMentionedVnd)

  return (
    <div className="min-w-0 space-y-4 rounded-md bg-surface p-4" data-image-extraction-card>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <ImageIcon width={18} height={18} className="shrink-0 text-primary" />
            <h3 className="text-base font-semibold text-fg">Thông tin đọc được từ ảnh (đã che theo Nghị định 13)</h3>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge tone="brand" wrap>
              {IMAGE_SCAN_SOURCE_KIND_LABELS_VI[extraction.sourceKind]}
            </Badge>
            <Badge tone={extraction.confidence === "low" ? "warning" : "neutral"} wrap>
              {IMAGE_SCAN_CONFIDENCE_LABELS_VI[extraction.confidence]}
            </Badge>
          </div>
        </div>

        <Button
          type="button"
          variant="secondary"
          onClick={onEditManual}
          className="min-h-11 shrink-0 max-sm:w-full"
          data-edit-extracted-manual
        >
          Chỉnh sửa &amp; kiểm tra lại thủ công
        </Button>
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {extraction.phones.length > 0 && (
          <div className="min-w-0 rounded bg-raised p-3">
            <dt className="text-muted">Số điện thoại phát hiện (đã che)</dt>
            <dd className="mt-1 flex flex-wrap gap-2 font-semibold text-fg tabular-nums">
              {extraction.phones.map((item, idx) => (
                <span key={`${item.phoneMasked}-${idx}`} data-extracted-phone>
                  {maskPhoneForCard(item.phone) ?? item.phoneMasked}
                </span>
              ))}
            </dd>
          </div>
        )}

        {extraction.bankAccounts.length > 0 && (
          <div className="min-w-0 rounded bg-raised p-3">
            <dt className="text-muted">Tài khoản ngân hàng phát hiện (đã che)</dt>
            <dd className="mt-1 space-y-1">
              {extraction.bankAccounts.map((acc, idx) => (
                <div key={`${acc.accountMasked}-${idx}`} className="font-semibold text-fg" data-extracted-bank>
                  <span className="tabular-nums">{maskBankAccountForCard(acc.accountNumber) ?? acc.accountMasked}</span>
                  {acc.bankName && (
                    <span className="font-normal text-muted">
                      {" "}
                      · {acc.bankName}
                      {acc.bankBin ? ` (mã ${acc.bankBin})` : ""}
                    </span>
                  )}
                  {acc.accountHolderName && (
                    <span className="block text-sm font-normal text-muted">
                      Chủ TK: {scrubPiiInText(acc.accountHolderName, 120)}
                    </span>
                  )}
                </div>
              ))}
            </dd>
          </div>
        )}

        {(extraction.organizerName || extraction.campaignTitle) && (
          <div className="min-w-0 rounded bg-raised p-3 sm:col-span-2">
            <dt className="text-muted">Người / nội dung kêu gọi đọc được từ ảnh</dt>
            <dd className="mt-1 space-y-1 text-fg">
              {extraction.campaignTitle && (
                <p className="font-semibold">{scrubPiiInText(extraction.campaignTitle, 200)}</p>
              )}
              {extraction.organizerName && (
                <p className="text-sm text-muted">
                  Người / nhóm kêu gọi: {scrubPiiInText(extraction.organizerName, 140)}
                </p>
              )}
              {formattedAmount && (
                <p className="text-sm text-muted tabular-nums">Số tiền nêu trong ảnh: {formattedAmount}</p>
              )}
            </dd>
          </div>
        )}
      </dl>

      {extraction.visualRedFlags.length > 0 && (
        <div className="space-y-2 rounded bg-warning-soft p-3" data-visual-red-flags>
          <p className="flex items-center gap-2 text-sm font-semibold text-warning">
            <AlertCircleIcon width={16} height={16} className="shrink-0" />
            <span>Dấu hiệu bất thường quan sát được trên ảnh</span>
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-fg">
            {extraction.visualRedFlags.map((flag, idx) => (
              <li key={idx} className="max-w-[68ch]">
                {scrubPiiInText(flag, 200)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * Interactive Zalo-Style 1-Box Smart Checker & Accessible Traffic-Light Verdict
 * (`/kiem-tra`, DOS/Give#1034 — UX Wave 2C).
 *
 * Strict invariants:
 * - Client-safe imports ONLY (`@/lib/ai-screening/*`, `@/lib/verification-card`, `@/components/ui/*`, `./checker-shared`).
 * - Give semantic tokens only, zero nested `.card .card`, strictly 1 `.btn-primary` in workspace,
 *   `min-h-11` interactive targets, `tabular-nums`, polite `aria-live` announcements.
 * - Critical safety rule: insufficient / unverified / degraded data ALWAYS renders neutral grey (`neutral`),
 *   NEVER green (`safe`).
 */
export function AiCheckerClient({ action, initialQuery }: AiCheckerClientProps) {
  const idPrefix = useId()
  const [smartInput, setSmartInput] = useState(() => sanitizeClientInitialQuery(initialQuery))
  const [smartBankBin, setSmartBankBin] = useState("")
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [manualValues, setManualValues] = useState<ManualFormValues>(EMPTY_MANUAL_VALUES)
  const [scanResult, setScanResult] = useState<{ response: ImageScanResponse; scannedAt: number } | null>(null)
  const [submittedEcho, setSubmittedEcho] = useState<string | null>(null)
  const [submittedCardMeta, setSubmittedCardMeta] = useState<{
    subjectLabel?: string
    campaignTitle?: string
    phoneRawOrMasked?: string
    accountRawOrMasked?: string
    bankName?: string
  } | null>(null)
  const [submittedBreakdownContext, setSubmittedBreakdownContext] = useState<DonorRiskBreakdownContext | null>(null)
  const [hasOpenedCardModal, setHasOpenedCardModal] = useState(false)
  const [cardModalOpen, setCardModalOpen] = useState(false)
  const [sessionHistory, setSessionHistory] = useState<SessionComparisonItem[]>([])
  const [copyLinkStatus, setCopyLinkStatus] = useState<"idle" | "copied" | "failed">("idle")
  const [copyLinkAnnouncement, setCopyLinkAnnouncement] = useState("")
  const [quickTestHint, setQuickTestHint] = useState<string | null>(null)
  const [activeQuickTestId, setActiveQuickTestId] = useState<KiemTraQuickTestPreset["id"] | null>(null)
  const [shareToolStatus, setShareToolStatus] = useState<"idle" | "shared" | "copied" | "failed">("idle")
  const [shareToolAnnouncement, setShareToolAnnouncement] = useState("")

  const formRef = useRef<HTMLFormElement | null>(null)
  const smartInputRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const phoneInputRef = useRef<HTMLInputElement | null>(null)
  const campaignStoryRef = useRef<HTMLTextAreaElement | null>(null)
  const resultsRef = useRef<HTMLDivElement | null>(null)
  const lastAnnouncedAtRef = useRef<number | undefined>(undefined)
  const copyLinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastCopyAnnouncementRef = useRef("")
  const shareToolTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastShareToolAnnouncementRef = useRef("")
  const isSharingToolRef = useRef(false)
  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (copyLinkTimerRef.current) {
        clearTimeout(copyLinkTimerRef.current)
      }
      if (shareToolTimerRef.current) {
        clearTimeout(shareToolTimerRef.current)
      }
    }
  }, [])

  function pushSessionComparison(entry: SessionComparisonItem) {
    setSessionHistory((prev) => {
      const filtered = prev.filter((item) => item.id !== entry.id)
      return [entry, ...filtered].slice(0, MAX_SESSION_COMPARISON_ITEMS)
    })
  }

  const [state, formAction, pending] = useActionState<PublicAiCheckResult | null, FormData>(
    async (prevState, rawFormData) => {
      // 1. Subtle demo chip submission passes straight through
      const presetId = rawFormData.get("presetId")
      if (typeof presetId === "string" && presetId.trim().length > 0) {
        const result = await action(prevState, rawFormData)
        setScanResult(null)
        setSubmittedCardMeta(null)
        const preset =
          presetId === "transparent_sample"
            ? SCREENING_DEMO_PRESETS.transparent_sample
            : presetId === "suspicious_sample"
              ? SCREENING_DEMO_PRESETS.suspicious_sample
              : null
        setSubmittedBreakdownContext(
          preset
            ? {
                phone: preset.input.phone,
                accountNumber: preset.input.accountNumber,
                bankLabelVi: formatPlainDisplayCopyVi(preset.bankLabelVi),
                accountName: preset.input.accountName,
                organizerName: preset.input.organizerName,
                hasContent: true,
              }
            : null
        )
        const demoLabel =
          presetId === "transparent_sample" ? "Mẫu minh bạch (giả lập)" : "Mẫu có dấu hiệu rủi ro (giả lập)"
        setSubmittedEcho(
          presetId === "transparent_sample"
            ? "Đã kiểm tra: mẫu minh bạch (dữ liệu giả lập)"
            : "Đã kiểm tra: mẫu có dấu hiệu rủi ro (dữ liệu giả lập)"
        )
        if (result.ok && result.report) {
          const demoVerdict = classifyTrafficLightVerdict(result.report)
          pushSessionComparison({
            id: `demo-${result.submittedAt}`,
            labelVi: demoLabel,
            kind: "demo",
            verdictTone: demoVerdict.tone,
            badgeTone: demoVerdict.badgeTone,
            badgeLabelVi: demoVerdict.badgeLabelVi,
            score: result.report.overallScore,
            checkedAtLabel: formatViTimeShort(result.submittedAt),
          })
        }
        return result
      }

      // 2. Normalize Smart Input + optional advanced details into existing Server Action contract
      setQuickTestHint(null)
      setActiveQuickTestId(null)
      const normalized = new FormData()
      const honeypot = rawFormData.get("website")
      if (typeof honeypot === "string" && honeypot.length > 0) {
        normalized.set("website", honeypot)
      }

      const rawSmart = readFormValue(rawFormData, "smartInput")
      const rawSmartBank = readFormValue(rawFormData, "smartBankBin")
      const detectedSubmission = detectSmartCheckerInput(rawSmart, rawSmartBank)

      const advPhone = readFormValue(rawFormData, "phone").trim()
      const advBankBin = readFormValue(rawFormData, "bankBin").trim()
      const advAccountNumber = readFormValue(rawFormData, "accountNumber").trim()
      const advAccountName = readFormValue(rawFormData, "accountName").trim()
      const advOrganizerName = readFormValue(rawFormData, "organizerName").trim()
      const advSocialUrl = readFormValue(rawFormData, "socialUrl").trim()
      const advCampaignTitle = readFormValue(rawFormData, "campaignTitle").trim()
      const advGoalAmountVnd = readFormValue(rawFormData, "goalAmountVnd").trim()
      const advCampaignStory = readFormValue(rawFormData, "campaignStory").trim()
      const hasAdvancedFields = Boolean(
        advPhone ||
        advBankBin ||
        advAccountNumber ||
        advAccountName ||
        advOrganizerName ||
        advSocialUrl ||
        advCampaignTitle ||
        advGoalAmountVnd ||
        advCampaignStory
      )

      // Route the official Give.vn sample showcase quick-test URL (`/trai-nghiem/nuoc-sach-ban-may`)
      // to the zero-quota synthetic `transparent_sample` preview when no manual overrides exist.
      const giveVerifiedSampleUrl = KIEM_TRA_QUICK_TEST_PRESETS.find(
        (preset) => preset.id === "give_verified_sample"
      )?.sampleValue
      if (
        !hasAdvancedFields &&
        giveVerifiedSampleUrl &&
        detectedSubmission.kind === "url" &&
        detectedSubmission.normalizedUrl?.replace(/\/+$/, "") === giveVerifiedSampleUrl.replace(/\/+$/, "")
      ) {
        normalized.set("presetId", "transparent_sample")
        const result = await action(prevState, normalized)
        setScanResult(null)
        setSubmittedCardMeta(null)
        const preset = SCREENING_DEMO_PRESETS.transparent_sample
        setSubmittedBreakdownContext({
          sourceUrl: giveVerifiedSampleUrl,
          phone: preset.input.phone,
          accountNumber: preset.input.accountNumber,
          bankLabelVi: formatPlainDisplayCopyVi(preset.bankLabelVi),
          accountName: preset.input.accountName,
          organizerName: preset.input.organizerName,
          hasContent: true,
        })
        setSubmittedEcho("Đã kiểm tra: đường dẫn chiến dịch mẫu Give.vn (dữ liệu giả lập)")
        if (result.ok && result.report) {
          const demoVerdict = classifyTrafficLightVerdict(result.report)
          pushSessionComparison({
            id: `demo-${result.submittedAt}`,
            labelVi: "Chiến dịch mẫu Give.vn (giả lập)",
            kind: "demo",
            verdictTone: demoVerdict.tone,
            badgeTone: demoVerdict.badgeTone,
            badgeLabelVi: demoVerdict.badgeLabelVi,
            score: result.report.overallScore,
            checkedAtLabel: formatViTimeShort(result.submittedAt),
          })
        }
        return result
      }

      // Give.vn campaign URL in the primary Smart Input always runs campaign lookup cleanly
      if (detectedSubmission.kind === "give_campaign") {
        normalized.set("mode", "campaign")
        normalized.set("campaignQuery", detectedSubmission.raw)
        const result = await action(prevState, normalized)
        setScanResult(null)
        setSubmittedCardMeta(null)
        setSubmittedBreakdownContext({
          sourceUrl: result.campaign
            ? `https://give.vn/chien-dich/${result.campaign.slug}`
            : detectedSubmission.linkTarget?.url,
          dbVerified: Boolean(result.ok && isDbVerifiedCampaignSummary(result.campaign)),
          organizerName: result.campaign?.organizerName,
          hasContent: Boolean(result.campaign),
        })
        setSubmittedEcho(detectedSubmission.checkedEchoVi)
        if (result.ok && result.report) {
          const campVerdict = classifyTrafficLightVerdict(result.report)
          pushSessionComparison({
            id: `campaign-${result.submittedAt}`,
            labelVi: result.campaign?.title || detectedSubmission.campaignSlug || "Chiến dịch Give.vn",
            kind: "campaign",
            verdictTone: campVerdict.tone,
            badgeTone: campVerdict.badgeTone,
            badgeLabelVi: campVerdict.badgeLabelVi,
            score: result.report.overallScore,
            checkedAtLabel: formatViTimeShort(result.submittedAt),
          })
        }
        return result
      }

      normalized.set("mode", "manual")

      // Primary Smart Input takes precedence when present so stale hidden details never silently drop active input
      const smartPhone = detectedSubmission.kind === "phone" ? (detectedSubmission.normalizedPhone ?? "") : ""
      const smartAccountNumber =
        detectedSubmission.kind === "bank_account" ? (detectedSubmission.accountNumber ?? "") : ""
      const smartAccountBankBin = detectedSubmission.kind === "bank_account" ? (detectedSubmission.bankBin ?? "") : ""
      const smartSocialUrl = detectedSubmission.kind === "url" ? (detectedSubmission.normalizedUrl ?? "") : ""
      const smartStory = detectedSubmission.kind === "text" ? detectedSubmission.raw : ""

      const mergedPhone = smartPhone || advPhone
      const mergedAccountNumber = smartAccountNumber || advAccountNumber
      const mergedBankBin = smartAccountNumber ? smartAccountBankBin || advBankBin : advBankBin
      const mergedSocialUrl = smartSocialUrl || advSocialUrl
      const mergedStory =
        smartStory && advCampaignStory && smartStory !== advCampaignStory
          ? `${smartStory}\n\n${advCampaignStory}`
          : smartStory || advCampaignStory

      if (mergedPhone) normalized.set("phone", mergedPhone)
      if (mergedBankBin) normalized.set("bankBin", mergedBankBin)
      if (mergedAccountNumber) normalized.set("accountNumber", mergedAccountNumber)
      if (advAccountName) normalized.set("accountName", advAccountName)
      if (advOrganizerName) normalized.set("organizerName", advOrganizerName)
      if (mergedSocialUrl) normalized.set("socialUrl", mergedSocialUrl)
      if (advCampaignTitle) normalized.set("campaignTitle", advCampaignTitle)
      if (mergedStory) normalized.set("campaignStory", mergedStory)
      if (advGoalAmountVnd) normalized.set("goalAmountVnd", advGoalAmountVnd)

      const submittedBank = mergedBankBin
        ? SUPPORTED_CHECKER_BANKS.find((bank) => bank.bin === mergedBankBin)
        : undefined
      const resolvedCheckedEcho =
        detectedSubmission.kind === "bank_account" && submittedBank && detectedSubmission.maskedAccountEcho
          ? `Đã kiểm tra: số tài khoản ${submittedBank.shortName} ${detectedSubmission.maskedAccountEcho}`
          : detectedSubmission.checkedEchoVi || "Đã kiểm tra: thông tin chi tiết đã nhập"

      const result = await action(prevState, normalized)
      setScanResult(null)
      if (result.ok) {
        setSubmittedCardMeta({
          subjectLabel: advCampaignTitle || advOrganizerName || undefined,
          campaignTitle: advCampaignTitle || undefined,
          phoneRawOrMasked: mergedPhone || undefined,
          accountRawOrMasked: mergedAccountNumber || undefined,
          bankName: submittedBank?.shortName,
        })
        setSubmittedBreakdownContext({
          sourceUrl: mergedSocialUrl || undefined,
          phone: mergedPhone || undefined,
          accountNumber: mergedAccountNumber || undefined,
          bankLabelVi: submittedBank?.shortName,
          accountName: advAccountName || undefined,
          organizerName: advOrganizerName || undefined,
          hasContent: Boolean(mergedStory),
        })
        setSubmittedEcho(resolvedCheckedEcho)
        if (result.report) {
          const manualVerdict = classifyTrafficLightVerdict(result.report)
          const cleanLabel = resolvedCheckedEcho.replace(/^Đã kiểm tra(?:\s+định dạng)?:\s*/i, "").trim()
          pushSessionComparison({
            id: `text-${result.submittedAt}`,
            labelVi: scrubPiiInText(cleanLabel || "Thông tin kiểm tra", 80),
            kind: "text",
            verdictTone: manualVerdict.tone,
            badgeTone: manualVerdict.badgeTone,
            badgeLabelVi: manualVerdict.badgeLabelVi,
            score: result.report.overallScore,
            checkedAtLabel: formatViTimeShort(result.submittedAt),
          })
        }
      } else if (result.fieldErrors) {
        const errorKeys = Object.keys(result.fieldErrors)
        const hasAdvancedFieldError = errorKeys.some(
          (key) => key !== "campaignQuery" && !(key === "bankBin" && detectedSubmission.needsBankSelector)
        )
        if (hasAdvancedFieldError) {
          setAdvancedOpen(true)
        }
      }
      return result
    },
    null
  )

  const detected = useMemo(() => detectSmartCheckerInput(smartInput, smartBankBin), [smartInput, smartBankBin])

  const actionSubmittedAt = state?.submittedAt ?? 0
  const scannedAt = scanResult?.scannedAt ?? 0
  const isShowingScanResult = Boolean(scanResult && scannedAt > actionSubmittedAt)
  const activeTimestamp = isShowingScanResult ? scannedAt : actionSubmittedAt

  const scanner = useImageScanner({
    active: true,
    onScanComplete: (response) => {
      const now = Math.max(Date.now(), actionSubmittedAt + 1)
      setScanResult({ response, scannedAt: now })
      if (response.report) {
        const imgVerdict = classifyTrafficLightVerdict(response.report)
        const bankHintLabel = response.forgery?.extractedHints.accountLast4
          ? `Ảnh chứng từ (****${response.forgery.extractedHints.accountLast4})`
          : IMAGE_SCAN_SOURCE_KIND_LABELS_VI[response.extraction.sourceKind]
        pushSessionComparison({
          id: `image-${now}`,
          labelVi: bankHintLabel,
          kind: "image",
          verdictTone: imgVerdict.tone,
          badgeTone: imgVerdict.badgeTone,
          badgeLabelVi: imgVerdict.badgeLabelVi,
          score: response.report.overallScore,
          forgeryVerdict: response.forgery?.verdict,
          checkedAtLabel: formatViTimeShort(now),
        })
      }
    },
  })

  useEffect(() => {
    if (!activeTimestamp || activeTimestamp === lastAnnouncedAtRef.current) return
    const activeRep = isShowingScanResult ? scanResult?.response.report : state?.report
    lastAnnouncedAtRef.current = activeTimestamp
    if (activeRep && resultsRef.current && typeof resultsRef.current.focus === "function") {
      resultsRef.current.focus({ preventScroll: true })
    }
  }, [activeTimestamp, isShowingScanResult, scanResult, state])

  function handleSmartInputChange(nextValue: string) {
    const prevDetected = detectSmartCheckerInput(smartInput)
    const nextDetected = detectSmartCheckerInput(nextValue)
    setSmartInput(nextValue)
    setQuickTestHint(null)
    setActiveQuickTestId(null)
    if (
      !nextDetected.needsBankSelector ||
      (prevDetected.accountNumber &&
        nextDetected.accountNumber &&
        prevDetected.accountNumber !== nextDetected.accountNumber)
    ) {
      setSmartBankBin("")
    }
  }

  function handleSelectQuickTestPreset(preset: KiemTraQuickTestPreset) {
    setSmartInput(preset.sampleValue)
    setSmartBankBin("")
    setManualValues(EMPTY_MANUAL_VALUES)
    setActiveQuickTestId(preset.id)
    setQuickTestHint(preset.hintVi)
    schedulePostCommitFocus(() => {
      smartInputRef.current?.focus({ preventScroll: true })
    })
  }

  function updateManualField<K extends keyof ManualFormValues>(key: K, value: ManualFormValues[K]) {
    setManualValues((prev) => ({ ...prev, [key]: value }))
  }

  function handleClearAll() {
    setSmartInput("")
    setSmartBankBin("")
    setManualValues(EMPTY_MANUAL_VALUES)
    setCopyLinkStatus("idle")
    setCopyLinkAnnouncement("")
    setQuickTestHint(null)
    setActiveQuickTestId(null)
  }

  async function handleShareCheckerTool() {
    if (typeof window === "undefined" || isSharingToolRef.current) return
    isSharingToolRef.current = true

    if (shareToolTimerRef.current) {
      clearTimeout(shareToolTimerRef.current)
      shareToolTimerRef.current = null
    }

    try {
      let nextStatus: "shared" | "copied" | "failed" = "failed"

      if (typeof navigator.share === "function") {
        try {
          await navigator.share({
            title: KIEM_TRA_SHARE_PAYLOAD.title,
            text: KIEM_TRA_SHARE_PAYLOAD.text,
            url: KIEM_TRA_SHARE_PAYLOAD.url,
          })
          nextStatus = "shared"
        } catch (error) {
          const errName =
            error instanceof DOMException
              ? error.name
              : error && typeof error === "object" && "name" in error
                ? String((error as { name?: unknown }).name)
                : ""
          if (errName === "AbortError" || errName === "InvalidStateError") {
            if (isMountedRef.current && errName === "AbortError") {
              setShareToolStatus("idle")
              setShareToolAnnouncement("")
            }
            return
          }
        }
      }

      if (nextStatus !== "shared") {
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            await navigator.clipboard.writeText(CANONICAL_KIEM_TRA_URL)
            nextStatus = "copied"
          }
        } catch {
          nextStatus = "failed"
        }
      }

      if (!isMountedRef.current) return

      setShareToolStatus(nextStatus)
      let announcement =
        nextStatus === "shared"
          ? "Đã mở chia sẻ công cụ kiểm tra Give.vn."
          : nextStatus === "copied"
            ? "Đã sao chép đường dẫn give.vn/kiem-tra để gửi Zalo hoặc Facebook."
            : "Không thể sao chép đường dẫn lúc này."
      if (announcement === lastShareToolAnnouncementRef.current) {
        announcement += "\u00A0"
      }
      lastShareToolAnnouncementRef.current = announcement
      setShareToolAnnouncement(announcement)

      shareToolTimerRef.current = setTimeout(() => {
        if (!isMountedRef.current) return
        setShareToolStatus("idle")
        setShareToolAnnouncement("")
      }, 2500)
    } finally {
      isSharingToolRef.current = false
    }
  }

  async function handleCopyPrefillLink() {
    if (!hasShareableCheckerTarget(smartInput) || typeof window === "undefined") return

    if (copyLinkTimerRef.current) {
      clearTimeout(copyLinkTimerRef.current)
    }

    let ok = false
    try {
      const shareUrl = buildCheckerShareLink(smartInput)
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(shareUrl)
        ok = true
      }
    } catch {
      ok = false
    }

    setCopyLinkStatus(ok ? "copied" : "failed")
    let announcement = ok ? "Đã sao chép đường dẫn kiểm tra nhanh." : "Không thể sao chép đường dẫn lúc này."
    if (announcement === lastCopyAnnouncementRef.current) {
      announcement += "\u00A0"
    }
    lastCopyAnnouncementRef.current = announcement
    setCopyLinkAnnouncement(announcement)

    copyLinkTimerRef.current = setTimeout(() => {
      setCopyLinkStatus("idle")
      setCopyLinkAnnouncement("")
    }, 2500)
  }

  const focusRafRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (focusRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(focusRafRef.current)
        focusRafRef.current = null
      }
    }
  }, [])

  function schedulePostCommitFocus(callback: () => void) {
    if (focusRafRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(focusRafRef.current)
      focusRafRef.current = null
    }
    if (typeof requestAnimationFrame === "function") {
      focusRafRef.current = requestAnimationFrame(() => {
        focusRafRef.current = null
        callback()
      })
      return
    }
    queueMicrotask(callback)
  }

  function handleOpenAdvancedFallback() {
    setAdvancedOpen(true)
    schedulePostCommitFocus(() => {
      phoneInputRef.current?.focus()
    })
  }

  function handleFocusPasteContentFallback() {
    setAdvancedOpen(true)
    schedulePostCommitFocus(() => {
      const target = campaignStoryRef.current
      if (!target) return
      if (typeof target.scrollIntoView === "function") {
        const reducedMotion =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches
        target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" })
      }
      target.focus({ preventScroll: true })
    })
  }

  function handleUploadScreenshotFallback() {
    fileInputRef.current?.click()
  }

  function handlePrefillManualFromExtraction(extraction: ImageScanExtraction) {
    const primaryPhone = extraction.phones[0]?.phone ?? ""
    const primaryBank = extraction.bankAccounts[0]
    setManualValues({
      phone: primaryPhone,
      bankBin: primaryBank?.bankBin ?? "",
      accountNumber: primaryBank?.accountNumber ?? "",
      accountName: primaryBank?.accountHolderName ?? "",
      organizerName: extraction.organizerName ?? "",
      socialUrl: "",
      campaignTitle:
        extraction.sourceKind === "transfer_receipt" || extraction.sourceKind === "statement_screenshot"
          ? ""
          : (extraction.campaignTitle ?? ""),
      goalAmountVnd:
        extraction.sourceKind === "transfer_receipt" || Boolean(activeForgery)
          ? ""
          : (extraction.amountMentionedVnd ?? ""),
      campaignStory: extraction.storyExcerpt ?? "",
    })
    setAdvancedOpen(true)
    schedulePostCommitFocus(() => {
      phoneInputRef.current?.focus()
    })
  }

  function handleSmartTextareaPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const imageFile = extractImageFileFromClipboard(event.clipboardData)
    if (!imageFile) return
    event.preventDefault()
    void scanner.processFile(imageFile)
  }

  function handleSmartTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (isImeEvent(event.nativeEvent)) return
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault()
      formRef.current?.requestSubmit()
    }
  }

  const smartInputId = `${idPrefix}-smart-input`
  const fileInputId = `${idPrefix}-image-scan`
  const smartBankBinId = `${idPrefix}-smart-bank-bin`
  const smartEchoId = `${idPrefix}-smart-echo`
  const phoneId = `${idPrefix}-phone`
  const bankBinId = `${idPrefix}-bank-bin`
  const accountNumberId = `${idPrefix}-account-number`
  const accountNameId = `${idPrefix}-account-name`
  const organizerNameId = `${idPrefix}-organizer-name`
  const socialUrlId = `${idPrefix}-social-url`
  const campaignTitleId = `${idPrefix}-campaign-title`
  const goalAmountId = `${idPrefix}-goal-amount`
  const campaignStoryId = `${idPrefix}-campaign-story`
  const websiteHoneypotId = `${idPrefix}-website`

  const transparentPreset = SCREENING_DEMO_PRESETS.transparent_sample
  const suspiciousPreset = SCREENING_DEMO_PRESETS.suspicious_sample

  const hasAnyInput = Boolean(
    smartInput.trim() ||
    smartBankBin.trim() ||
    manualValues.phone.trim() ||
    manualValues.bankBin.trim() ||
    manualValues.accountNumber.trim() ||
    manualValues.accountName.trim() ||
    manualValues.organizerName.trim() ||
    manualValues.socialUrl.trim() ||
    manualValues.campaignTitle.trim() ||
    manualValues.goalAmountVnd.trim() ||
    manualValues.campaignStory.trim()
  )

  const fieldErrors = !isShowingScanResult && state && !state.ok ? state.fieldErrors : undefined
  const activeExtraction = isShowingScanResult ? (scanResult?.response.extraction ?? null) : null
  const activeForgery = isShowingScanResult ? (scanResult?.response.forgery ?? null) : null
  const report = isShowingScanResult ? (scanResult?.response.report ?? undefined) : state?.report
  // Never place raw personal phone, bank account, email, or CCCD values in shareable URLs (Decree 13 privacy).
  const canCopyPrefillLink = hasShareableCheckerTarget(smartInput)
  const smartLinkPill = detected.linkTarget ? buildSmartLinkPillMeta(detected.linkTarget) : null
  const verdict = report ? classifyTrafficLightVerdict(report) : null
  const activeBreakdownContext: DonorRiskBreakdownContext | undefined = useMemo(() => {
    if (isShowingScanResult && activeExtraction) {
      const primaryPhone = activeExtraction.phones[0]
      const primaryBank = activeExtraction.bankAccounts[0]
      return {
        phone: primaryPhone?.phone || primaryPhone?.phoneMasked || undefined,
        accountNumber: primaryBank?.accountNumber || primaryBank?.accountMasked || undefined,
        bankLabelVi: primaryBank?.bankName || undefined,
        accountName: primaryBank?.accountHolderName || undefined,
        organizerName: activeExtraction.organizerName || undefined,
        hasContent: Boolean(activeExtraction.storyExcerpt),
      }
    }
    return submittedBreakdownContext ?? undefined
  }, [isShowingScanResult, activeExtraction, submittedBreakdownContext])
  const linkAlertLookupCompleted = Boolean(
    report &&
    report.linkInspection &&
    report.linkInspection.fetchStatus !== "blocked" &&
    report.dosafe.status === "ok" &&
    (report.linkInspection.dosafeVerifiedExact ||
      report.dosafe.verdicts.some((v) => {
        const entityType = v.entityType.trim().toLowerCase()
        return entityType === "url" || entityType === "domain" || entityType === "facebook" || entityType === "telegram"
      }))
  )
  const linkFallbackNotice =
    report && !activeBreakdownContext?.hasContent
      ? getLinkFallbackNotice(report.linkInspection, { linkAlertLookupCompleted })
      : null
  const donorBreakdown = useMemo(
    () => (report ? buildDonorRiskBreakdown(report, activeBreakdownContext) : null),
    [report, activeBreakdownContext]
  )
  const communityReplyText = useMemo(() => {
    if (!report) return null
    if (!isShowingScanResult && state?.status === "demo") return null
    const matchedCampaign = !isShowingScanResult ? state?.campaign : undefined
    return buildCheckerCommunityReply({
      report,
      breakdown: donorBreakdown,
      checkedUrl: !isShowingScanResult ? activeBreakdownContext?.sourceUrl : undefined,
      verifiedGiveCampaignSlug: matchedCampaign?.slug,
      isVerifiedGiveCampaign: Boolean(matchedCampaign && isDbVerifiedCampaignSummary(matchedCampaign)),
      hasPublicStatement: Boolean(matchedCampaign?.statementFreshness),
    })
  }, [report, donorBreakdown, isShowingScanResult, state, activeBreakdownContext])
  const dosafeCopy = report ? dosafeStatusCopy(report) : null
  const aiCopy = report
    ? activeForgery
      ? {
          tone: "neutral" as const,
          label: "Phân tích ảnh chứng từ tự động",
          note: "Ảnh chỉ được xử lý tạm thời trong phiên yêu cầu để nhận diện dấu hiệu chỉnh sửa và không lưu trữ.",
        }
      : aiStatusCopy(report)
    : null

  const activeCheckedEcho = (() => {
    if (isShowingScanResult && activeExtraction) {
      return `Đã kiểm tra: ${IMAGE_SCAN_SOURCE_KIND_LABELS_VI[activeExtraction.sourceKind].toLowerCase()}`
    }
    if (state?.campaign) {
      return `Đã kiểm tra: chiến dịch ${state.campaign.title}`
    }
    return submittedEcho
  })()

  // Never pre-fill organizer names, demo labels, receipts, or other live Give campaigns' titles into `/tao-chien-dich`.
  const handoffTitleCandidate = (() => {
    if (isShowingScanResult && activeExtraction) {
      if (
        activeExtraction.sourceKind === "transfer_receipt" ||
        activeExtraction.sourceKind === "statement_screenshot"
      ) {
        return undefined
      }
      return activeExtraction.campaignTitle ?? undefined
    }
    if (state?.status === "demo" || state?.campaign) {
      return undefined
    }
    return submittedCardMeta?.campaignTitle
  })()

  const taoChienDichHandoffHref =
    report && verdict
      ? buildTaoChienDichHandoffHref({
          verdictTone: verdict.tone,
          riskLevel: report.riskLevel,
          title: handoffTitleCandidate,
          isFlaggedOrRejected: activeForgery?.verdict === "REJECT",
        })
      : null

  const verificationCardInput: VerificationCardInput | null = (() => {
    if (!report) return null
    if (isShowingScanResult && activeExtraction) {
      const primaryPhone = activeExtraction.phones[0]
      const primaryBank = activeExtraction.bankAccounts[0]
      return {
        report,
        subjectLabel: activeExtraction.campaignTitle ?? activeExtraction.organizerName ?? undefined,
        phoneRawOrMasked: primaryPhone?.phone || primaryPhone?.phoneMasked || undefined,
        accountRawOrMasked: primaryBank?.accountNumber || primaryBank?.accountMasked || undefined,
        bankName: primaryBank?.bankName ?? undefined,
        sourceLabel: IMAGE_SCAN_SOURCE_KIND_LABELS_VI[activeExtraction.sourceKind],
        checkedAtIso: report.checkedAt,
        isDemo: false,
      }
    }
    if (state?.status === "demo" && state.presetId) {
      const preset = SCREENING_DEMO_PRESETS[state.presetId]
      return {
        report,
        subjectLabel: preset.labelVi,
        phoneRawOrMasked: preset.input.phone,
        accountRawOrMasked: preset.input.accountNumber,
        bankName: preset.bankLabelVi,
        sourceLabel: "Hồ sơ mẫu giả lập",
        checkedAtIso: report.checkedAt,
        isDemo: true,
      }
    }
    if (state?.campaign) {
      return {
        report,
        subjectLabel: state.campaign.title,
        sourceLabel: "Chiến dịch công khai Give.vn",
        checkedAtIso: report.checkedAt,
        isDemo: false,
      }
    }
    return {
      report,
      subjectLabel: submittedCardMeta?.subjectLabel,
      phoneRawOrMasked: submittedCardMeta?.phoneRawOrMasked,
      accountRawOrMasked: submittedCardMeta?.accountRawOrMasked,
      bankName: submittedCardMeta?.bankName,
      sourceLabel: "Kiểm tra nhanh trên Give.vn",
      checkedAtIso: report.checkedAt,
      isDemo: false,
    }
  })()

  return (
    <div data-ai-checker-tool className="space-y-6">
      {/* Unified Zalo-Style 1-Box Smart Input Card (zero nested bordered cards, strictly 1 .btn-primary) */}
      <div
        data-smart-checker-box
        data-dragging={scanner.isDragging ? "true" : "false"}
        {...scanner.dropzoneProps}
        className={cn(
          "card p-4 transition-colors duration-150 sm:p-6",
          scanner.isDragging && "border-primary bg-primary-soft"
        )}
      >
        {/* Hidden file picker outside <form> so text submissions never upload raw file payloads */}
        <input
          ref={fileInputRef}
          id={fileInputId}
          type="file"
          accept={IMAGE_SCAN_ALLOWED_MIME_TYPES.join(",")}
          onChange={scanner.handleFileInputChange}
          className="sr-only"
          aria-label="Chọn ảnh chụp bài kêu gọi hoặc biên nhận chuyển khoản"
          data-image-scan-input
        />

        <form
          ref={formRef}
          action={formAction}
          aria-label="Kiểm tra nhanh bài kêu gọi, số tài khoản hoặc số điện thoại"
          className="space-y-4"
          data-checker-form
        >
          {/* Accessible honeypot: visually hidden and excluded from keyboard & AT */}
          <div className="sr-only" aria-hidden="true">
            <label htmlFor={websiteHoneypotId}>Trang web</label>
            <input id={websiteHoneypotId} name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
          </div>

          <div className="space-y-2">
            <label htmlFor={smartInputId} className="block text-sm font-medium text-fg">
              Dán link bài kêu gọi, SĐT, số tài khoản hoặc nội dung cần kiểm tra
            </label>

            <Textarea
              ref={smartInputRef}
              id={smartInputId}
              name="smartInput"
              rows={2}
              maxLength={8000}
              enterKeyHint="search"
              placeholder="Dán link Facebook, Threads, X, TikTok, trang web — hoặc SĐT, số tài khoản, nội dung kêu gọi..."
              value={smartInput}
              onChange={(event) => handleSmartInputChange(event.target.value)}
              onPaste={handleSmartTextareaPaste}
              onKeyDown={handleSmartTextareaKeyDown}
              aria-describedby={detected.kind !== "empty" ? smartEchoId : undefined}
              className="min-h-20"
              data-smart-input
            />
          </div>

          {/* Live Smart Auto-Detection Echo + Platform Pill */}
          {detected.kind !== "empty" && (
            <div
              id={smartEchoId}
              role="status"
              aria-live="polite"
              data-smart-detection-echo={detected.kind}
              className="min-w-0 space-y-1.5 rounded bg-surface px-3 py-2 text-sm text-fg"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2 font-medium">
                {smartKindIcon(detected.kind)}
                {smartLinkPill && (
                  <Badge
                    tone={smartLinkPill.tone}
                    wrap
                    className={smartLinkPill.tone === "info" ? "bg-raised" : undefined}
                    data-smart-platform-pill={smartLinkPill.platform}
                  >
                    {smartLinkPill.labelVi}
                  </Badge>
                )}
                <span className="min-w-0 break-words tabular-nums">{detected.echoVi}</span>
              </div>
              {smartLinkPill?.hintVi && (
                <p className="max-w-[68ch] text-sm break-words text-muted" data-smart-link-hint>
                  {smartLinkPill.hintVi}
                </p>
              )}
            </div>
          )}

          {/* Conditional Bank Selector — revealed ONLY when a bare bank account number is detected */}
          {detected.needsBankSelector && (
            <div className="max-w-[420px]" data-smart-bank-picker>
              <Field
                htmlFor={smartBankBinId}
                label="Ngân hàng của số tài khoản này"
                hint="Chọn ngân hàng để đối chiếu chính xác số tài khoản."
                error={fieldErrors?.bankBin}
              >
                <select
                  id={smartBankBinId}
                  name="smartBankBin"
                  value={smartBankBin}
                  onChange={(event) => setSmartBankBin(event.target.value)}
                  aria-invalid={Boolean(fieldErrors?.bankBin)}
                  className={cn("field", FIELD_CONTROL_CLASS)}
                >
                  <option value="">Chọn ngân hàng (47 ngân hàng Việt Nam)</option>
                  {SUPPORTED_CHECKER_BANKS.map((bank) => (
                    <option key={bank.bin} value={bank.bin}>
                      {bank.shortName} ({bank.code})
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}

          {/* Primary Smart Bar Controls: Mobile-friendly Chọn ảnh + 1 Primary Submit */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={scanner.scanning}
                aria-busy={scanner.scanning}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-11 max-sm:flex-1"
                data-image-scan-pick
              >
                <ImageIcon width={20} height={20} />
                {scanner.scanning ? "Đang quét ảnh..." : "Chọn ảnh"}
              </Button>

              {canCopyPrefillLink && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void handleCopyPrefillLink()}
                  className="min-h-11"
                  data-copy-prefill-link
                  data-copied={copyLinkStatus === "copied" ? "true" : undefined}
                  data-failed={copyLinkStatus === "failed" ? "true" : undefined}
                >
                  {copyLinkStatus === "copied" ? (
                    <CheckIcon width={18} height={18} />
                  ) : (
                    <LinkIcon width={18} height={18} />
                  )}
                  {copyLinkStatus === "copied"
                    ? "Đã chép link"
                    : copyLinkStatus === "failed"
                      ? "Chép link thất bại"
                      : "Sao chép link"}
                </Button>
              )}

              {hasAnyInput && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={handleClearAll}
                  disabled={pending}
                  className="min-h-11"
                  data-clear-smart-input
                >
                  Xóa
                </Button>
              )}
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={pending || scanner.scanning}
              aria-busy={pending}
              className="min-h-11 max-sm:w-full"
              data-submit-check
            >
              <SearchIcon width={20} height={20} />
              {pending ? "Đang kiểm tra..." : "Kiểm tra ngay"}
            </Button>
          </div>

          {/* Dedicated live region outside the copy button for screen readers */}
          <span role="status" aria-live="polite" className="sr-only" data-copy-prefill-status>
            {copyLinkAnnouncement}
          </span>

          {/* 1-Click Safe Quick-Test Prefill Presets (fills input ONLY; never auto-submits) */}
          <div className="space-y-2 border-t border-border pt-3" data-quick-test-presets>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-muted">Thử mẫu nhanh:</span>
              {KIEM_TRA_QUICK_TEST_PRESETS.map((preset) => {
                const isSelected = activeQuickTestId === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectQuickTestPreset(preset)}
                    aria-pressed={isSelected}
                    data-quick-test-preset={preset.id}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                      isSelected ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                    )}
                  >
                    {preset.tone === "safe" ? (
                      <LinkIcon width={16} height={16} className="shrink-0 text-primary" />
                    ) : preset.tone === "danger" ? (
                      <FlagIcon width={16} height={16} className="shrink-0 text-danger" />
                    ) : (
                      <AlertCircleIcon width={16} height={16} className="shrink-0 text-warning" />
                    )}
                    <span>{preset.labelVi}</span>
                  </button>
                )
              })}
            </div>
            <div role="status" aria-live="polite" className={quickTestHint ? undefined : "sr-only"}>
              {quickTestHint && (
                <p data-quick-test-hint className="max-w-[68ch] text-sm font-medium text-primary">
                  {quickTestHint}
                </p>
              )}
            </div>
          </div>

          {/* Inline Image Scan Preview / Error / Empty Feedback Strip */}
          <ImageScanFeedbackStrip scanner={scanner} onSwitchToManual={handleOpenAdvancedFallback} />

          {/* Calm 1-line privacy note */}
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted" data-decree-13-banner>
            <LockIcon width={16} height={16} className="shrink-0 text-primary" />
            <span>Xử lý tạm thời để phân tích, không lưu trữ ảnh hay thông tin cá nhân.</span>
            <InfoTip label="Giải thích cơ chế xử lý tạm thời và quyền riêng tư">
              Bạn có thể chọn ảnh chụp màn hình hoặc dán trực tiếp bằng Ctrl+V / ⌘V. Ảnh và thông tin nhập vào chỉ xử lý
              tạm thời trong phiên yêu cầu rồi hủy ngay, hoàn toàn không lưu lại trên máy chủ hay cơ sở dữ liệu.
            </InfoTip>
          </div>

          {/* Quiet Optional Multi-Field Details for Power Users */}
          <details
            open={advancedOpen}
            onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
            className="group border-t border-border pt-3"
            data-advanced-details
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-muted hover:text-fg">
              <span>Nhập thêm thông tin chi tiết</span>
              <ChevronDownIcon
                width={18}
                height={18}
                className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180"
              />
            </summary>

            <div className="mt-4 space-y-6 pb-1">
              <fieldset className="min-w-0 space-y-4">
                <legend className="text-sm font-semibold text-fg">Số điện thoại &amp; tài khoản nhận tiền</legend>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field htmlFor={phoneId} label="Số điện thoại liên hệ" error={fieldErrors?.phone} className="min-w-0">
                    <Input
                      ref={phoneInputRef}
                      id={phoneId}
                      name="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="off"
                      enterKeyHint="next"
                      maxLength={32}
                      placeholder="Ví dụ: 0912 345 678"
                      value={manualValues.phone}
                      onChange={(event) => updateManualField("phone", event.target.value)}
                      aria-invalid={Boolean(fieldErrors?.phone)}
                    />
                  </Field>

                  <Field
                    htmlFor={bankBinId}
                    label="Ngân hàng nhận tiền"
                    error={fieldErrors?.bankBin}
                    className="min-w-0"
                  >
                    <select
                      id={bankBinId}
                      name="bankBin"
                      value={manualValues.bankBin}
                      onChange={(event) => updateManualField("bankBin", event.target.value)}
                      aria-invalid={Boolean(fieldErrors?.bankBin)}
                      className={cn("field", FIELD_CONTROL_CLASS)}
                    >
                      <option value="">Chọn ngân hàng (nếu có số tài khoản)</option>
                      {SUPPORTED_CHECKER_BANKS.map((bank) => (
                        <option key={bank.bin} value={bank.bin}>
                          {bank.shortName} ({bank.code})
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field
                    htmlFor={accountNumberId}
                    label="Số tài khoản ngân hàng"
                    error={fieldErrors?.accountNumber}
                    className="min-w-0"
                  >
                    <Input
                      id={accountNumberId}
                      name="accountNumber"
                      type="text"
                      inputMode="numeric"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="off"
                      enterKeyHint="next"
                      maxLength={40}
                      placeholder="Ví dụ: 0123456789"
                      value={manualValues.accountNumber}
                      onChange={(event) => updateManualField("accountNumber", event.target.value)}
                      aria-invalid={Boolean(fieldErrors?.accountNumber)}
                      className="tabular-nums"
                    />
                  </Field>

                  <Field
                    htmlFor={accountNameId}
                    label="Tên chủ tài khoản hiển thị"
                    error={fieldErrors?.accountName}
                    className="min-w-0"
                  >
                    <Input
                      id={accountNameId}
                      name="accountName"
                      type="text"
                      autoComplete="off"
                      enterKeyHint="next"
                      maxLength={120}
                      placeholder="Ví dụ: NGUYEN VAN A"
                      value={manualValues.accountName}
                      onChange={(event) => updateManualField("accountName", event.target.value)}
                      aria-invalid={Boolean(fieldErrors?.accountName)}
                    />
                  </Field>
                </div>
              </fieldset>

              <fieldset className="min-w-0 space-y-4">
                <legend className="text-sm font-semibold text-fg">Người kêu gọi &amp; nội dung bổ sung</legend>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    htmlFor={organizerNameId}
                    label="Tên người / nhóm kêu gọi"
                    error={fieldErrors?.organizerName}
                    className="min-w-0"
                  >
                    <Input
                      id={organizerNameId}
                      name="organizerName"
                      type="text"
                      autoComplete="off"
                      enterKeyHint="next"
                      maxLength={140}
                      placeholder="Ví dụ: CLB Thiện Nguyện Ánh Dương"
                      value={manualValues.organizerName}
                      onChange={(event) => updateManualField("organizerName", event.target.value)}
                      aria-invalid={Boolean(fieldErrors?.organizerName)}
                    />
                  </Field>

                  <Field
                    htmlFor={socialUrlId}
                    label="Liên kết Facebook / Threads / X / TikTok / Website"
                    error={fieldErrors?.socialUrl}
                    className="min-w-0"
                  >
                    <Input
                      id={socialUrlId}
                      name="socialUrl"
                      type="text"
                      inputMode="url"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="off"
                      enterKeyHint="next"
                      maxLength={MAX_LINK_URL_CHARS}
                      placeholder="https://facebook.com/... hoặc threads.net/..."
                      value={manualValues.socialUrl}
                      onChange={(event) => updateManualField("socialUrl", event.target.value)}
                      aria-invalid={Boolean(fieldErrors?.socialUrl)}
                    />
                  </Field>

                  <Field
                    htmlFor={campaignTitleId}
                    label="Tiêu đề bài kêu gọi"
                    error={fieldErrors?.campaignTitle}
                    className="min-w-0"
                  >
                    <Input
                      id={campaignTitleId}
                      name="campaignTitle"
                      type="text"
                      autoComplete="off"
                      enterKeyHint="next"
                      maxLength={200}
                      placeholder="Ví dụ: Kêu gọi hỗ trợ học bổng vùng cao"
                      value={manualValues.campaignTitle}
                      onChange={(event) => updateManualField("campaignTitle", event.target.value)}
                      aria-invalid={Boolean(fieldErrors?.campaignTitle)}
                    />
                  </Field>

                  <Field
                    htmlFor={goalAmountId}
                    label="Mục tiêu kêu gọi dự kiến (VNĐ)"
                    error={fieldErrors?.goalAmountVnd}
                    className="min-w-0"
                  >
                    <Input
                      id={goalAmountId}
                      name="goalAmountVnd"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      enterKeyHint="next"
                      maxLength={30}
                      placeholder="Ví dụ: 50000000"
                      value={manualValues.goalAmountVnd}
                      onChange={(event) => updateManualField("goalAmountVnd", event.target.value)}
                      aria-invalid={Boolean(fieldErrors?.goalAmountVnd)}
                      className="tabular-nums"
                    />
                  </Field>
                </div>

                <Field
                  htmlFor={campaignStoryId}
                  label="Nội dung bài đăng kêu gọi ủng hộ"
                  error={fieldErrors?.campaignStory}
                >
                  <Textarea
                    ref={campaignStoryRef}
                    id={campaignStoryId}
                    name="campaignStory"
                    rows={4}
                    maxLength={8000}
                    placeholder="Dán thêm nguyên văn bài đăng nếu muốn phân tích sâu nội dung..."
                    value={manualValues.campaignStory}
                    onChange={(event) => updateManualField("campaignStory", event.target.value)}
                    aria-invalid={Boolean(fieldErrors?.campaignStory)}
                  />
                </Field>
              </fieldset>
            </div>
          </details>
        </form>
      </div>

      {/* Subtle Quick Demo Example Chips + 1-Click Share Tool Action BELOW the Smart Box (never nested inside main <form>) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" data-demo-presets>
          <span className="text-sm text-muted">Thử nhanh với ví dụ:</span>

          <form action={formAction}>
            <input type="hidden" name="presetId" value={transparentPreset.id} />
            <button
              type="submit"
              disabled={pending}
              aria-busy={pending}
              data-demo-preset={transparentPreset.id}
              className="inline-flex min-h-11 items-center gap-1.5 rounded bg-surface px-3 py-2 text-sm font-medium text-fg transition-colors duration-150 hover:bg-border disabled:opacity-50"
            >
              <CheckBadgeIcon width={16} height={16} className="shrink-0 text-primary" />
              <span>Mẫu minh bạch</span>
            </button>
          </form>

          <form action={formAction}>
            <input type="hidden" name="presetId" value={suspiciousPreset.id} />
            <button
              type="submit"
              disabled={pending}
              aria-busy={pending}
              data-demo-preset={suspiciousPreset.id}
              className="inline-flex min-h-11 items-center gap-1.5 rounded bg-surface px-3 py-2 text-sm font-medium text-fg transition-colors duration-150 hover:bg-border disabled:opacity-50"
            >
              <FlagIcon width={16} height={16} className="shrink-0 text-danger" />
              <span>Mẫu có dấu hiệu rủi ro</span>
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => void handleShareCheckerTool()}
            className="min-h-11"
            data-share-checker-tool
            data-shared={shareToolStatus === "shared" ? "true" : undefined}
            data-copied={shareToolStatus === "copied" ? "true" : undefined}
            data-failed={shareToolStatus === "failed" ? "true" : undefined}
          >
            {shareToolStatus === "shared" || shareToolStatus === "copied" ? (
              <CheckIcon width={18} height={18} />
            ) : (
              <ShareIcon width={18} height={18} />
            )}
            {shareToolStatus === "shared"
              ? "Đã chia sẻ /kiem-tra"
              : shareToolStatus === "copied"
                ? "Đã chép link /kiem-tra"
                : shareToolStatus === "failed"
                  ? "Chép link thất bại"
                  : "Chia sẻ công cụ kiểm tra"}
          </Button>
          <span role="status" aria-live="polite" className="sr-only" data-share-checker-status>
            {shareToolAnnouncement}
          </span>
        </div>
      </div>

      {/* In-Session Local Comparison Strip (client memory only, max 5 recent checks, clearable) */}
      {sessionHistory.length > 0 && (
        <section
          aria-label="So sánh nhanh các lượt kiểm tra trong phiên"
          className="space-y-3 rounded-md bg-surface p-4"
          data-session-comparison-strip
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-fg">So sánh trong phiên này</h2>
              <Badge tone="neutral" wrap data-session-comparison-count>
                {sessionHistory.length}/{MAX_SESSION_COMPARISON_ITEMS} lượt gần nhất
              </Badge>
              <span className="text-sm text-muted">Chỉ giữ tạm trên trình duyệt, tự xóa khi tải lại trang.</span>
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSessionHistory([])}
              className="min-h-11"
              data-clear-session-history
            >
              Xóa lịch sử phiên
            </Button>
          </div>

          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {sessionHistory.map((item) => (
              <li
                key={item.id}
                className="flex min-w-0 flex-col justify-between gap-2 rounded bg-raised p-3"
                data-comparison-item={item.verdictTone}
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-semibold text-fg">{item.labelVi}</span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">{item.checkedAtLabel}</span>
                </div>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <Badge tone={item.badgeTone} wrap>
                    {item.badgeLabelVi}
                  </Badge>
                  <span className="text-sm font-semibold text-muted tabular-nums">{item.score}/100</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Live Result / Feedback Region (`aria-live="polite"`) */}
      <div
        ref={resultsRef}
        tabIndex={-1}
        aria-live="polite"
        aria-atomic="false"
        data-checker-results
        className="space-y-6 outline-none"
      >
        {pending && (
          <Callout tone="info" role="status" title="Đang kiểm tra thông tin...">
            <p className="text-sm text-muted">
              Hệ thống đang đối chiếu tín hiệu cảnh báo và phân tích nội dung. Vui lòng đợi trong giây lát.
            </p>
          </Callout>
        )}

        {!pending && !isShowingScanResult && state && !state.ok && state.message && (
          <Callout
            tone={state.status === "rate_limited" ? "warning" : "danger"}
            role="alert"
            title={
              state.status === "rate_limited"
                ? "Tạm đạt giới hạn lượt kiểm tra trực tiếp"
                : state.status === "not_found"
                  ? "Không tìm thấy chiến dịch công khai trên Give.vn"
                  : "Chưa thể thực hiện kiểm tra"
            }
            data-checker-error
          >
            <p className="max-w-[68ch] text-sm text-fg">{state.message}</p>
            {state.fieldErrors?.campaignQuery && (
              <p className="max-w-[68ch] text-sm font-medium text-danger">{state.fieldErrors.campaignQuery}</p>
            )}
          </Callout>
        )}

        {!pending && report && verdict && (
          <div className="space-y-6 card p-4 sm:p-6" data-screening-report>
            {/* 1. Accessible Traffic-Light Verdict Card (icon + semantic tone + plain-Vietnamese label) */}
            <div
              data-traffic-light-verdict={verdict.tone}
              className={cn("min-w-0 space-y-4 rounded-md p-4 sm:p-6", trafficLightSurfaceClass(verdict.tone))}
            >
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded bg-raised">
                  {trafficLightIcon(verdict.tone)}
                </span>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge
                      tone={verdict.badgeTone}
                      size="md"
                      wrap
                      data-overall-risk-badge={verdict.tone === "neutral" ? "insufficient_data" : report.riskLevel}
                    >
                      {verdict.badgeLabelVi}
                    </Badge>
                    {activeCheckedEcho && (
                      <span className="min-w-0 text-sm break-words text-muted tabular-nums" data-verdict-echo>
                        {activeCheckedEcho}
                      </span>
                    )}
                  </div>

                  <h2 className="text-h3 text-fg" data-verdict-headline>
                    {verdict.headlineVi}
                  </h2>
                  <p className="max-w-[68ch] text-sm text-fg">{verdict.guidanceVi}</p>
                </div>
              </div>

              {/* Top 3 Plain-Vietnamese Bullet Reasons */}
              {verdict.reasonsVi.length > 0 && (
                <ul className="space-y-2 border-t border-border pt-4" data-verdict-reasons>
                  {verdict.reasonsVi.map((reason, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-sm text-fg">
                      {trafficLightBulletIcon(verdict.tone)}
                      <span className="max-w-[68ch]">{reason}</span>
                    </li>
                  ))}
                </ul>
              )}

              {!isShowingScanResult && typeof state?.remaining === "number" && typeof state?.limit === "number" && (
                <p className="pt-1 text-sm text-muted tabular-nums">
                  Còn {state.remaining}/{state.limit} lượt trực tiếp
                </p>
              )}
            </div>

            {/* Honest Unreadable / Login-Wall / SSRF-Blocked Fallback Card with 1-Tap Assist */}
            {linkFallbackNotice && (
              <Callout
                tone={linkFallbackNotice.fetchStatus === "blocked" ? "danger" : "warning"}
                title={linkFallbackNotice.titleVi}
                data-link-fallback-card
                data-link-fetch-status={linkFallbackNotice.fetchStatus}
              >
                <p className="max-w-[68ch] text-sm text-fg">{linkFallbackNotice.summaryVi}</p>
                <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleFocusPasteContentFallback}
                    className="min-h-11 max-sm:w-full"
                    data-fallback-paste-content
                  >
                    <LedgerIcon width={18} height={18} />
                    Dán nội dung bài đăng
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={scanner.scanning}
                    onClick={handleUploadScreenshotFallback}
                    className="min-h-11 max-sm:w-full"
                    data-fallback-upload-screenshot
                  >
                    <ImageIcon width={18} height={18} />
                    Kiểm tra ảnh biên nhận / chứng từ
                  </Button>
                </div>
              </Callout>
            )}

            {/* Synthetic demo notice */}
            {!isShowingScanResult && state?.status === "demo" && (
              <Callout tone="info" title="Đang xem kết quả ví dụ giả lập" data-demo-banner>
                <p className="max-w-[68ch] text-sm text-fg">
                  Đây là bộ dữ liệu giả lập (SĐT <span className="tabular-nums">0900000000</span>, STK{" "}
                  <span className="tabular-nums">DEMO-93-GIVE-2026</span>) để bạn thử trải nghiệm mà không trừ lượt kiểm
                  tra trực tiếp.
                </p>
              </Callout>
            )}

            {/* Matched Give campaign strip */}
            {!isShowingScanResult && state?.campaign && (
              <div className="flex flex-col gap-3 rounded-md bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge tone="brand" wrap>
                      Chiến dịch trên Give.vn
                    </Badge>
                    {state.campaign.organizerVerified && (
                      <Badge tone="brand" wrap>
                        Tổ chức đã xác minh
                      </Badge>
                    )}
                  </div>
                  <p className="text-base font-semibold text-fg">{state.campaign.title}</p>
                  <p className="text-sm text-muted">
                    {state.campaign.organizerName
                      ? `Người tổ chức: ${state.campaign.organizerName}`
                      : "Hồ sơ công khai"}
                    {state.campaign.statementFreshness
                      ? ` · Sao kê cập nhật: ${formatViDate(state.campaign.statementFreshness)}`
                      : ""}
                  </p>
                </div>

                <Link
                  href={`/chien-dich/${encodeURIComponent(state.campaign.slug)}`}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm link font-semibold"
                >
                  <LinkIcon width={16} height={16} />
                  Xem trang chiến dịch
                </Link>
              </div>
            )}

            {/* Proof Image Forgery Analysis Panel (when report came from DOSafe doc-forgery) */}
            {activeForgery && <ImageForgeryAnalysisPanel forgery={activeForgery} />}

            {/* Extracted Image Summary Panel (when report came from Screenshot Scanner) */}
            {activeExtraction &&
              (activeExtraction.phones.length > 0 ||
                activeExtraction.bankAccounts.length > 0 ||
                activeExtraction.organizerName ||
                activeExtraction.campaignTitle ||
                activeExtraction.visualRedFlags.length > 0) && (
                <ExtractedImageSummaryPanel
                  extraction={activeExtraction}
                  onEditManual={() => handlePrefillManualFromExtraction(activeExtraction)}
                />
              )}

            {/* 4-Block Executive Donor Risk Breakdown */}
            {donorBreakdown && (
              <DonorRiskBreakdownSection
                breakdown={donorBreakdown}
                verdictTone={verdict.tone}
                hasSubmittedStory={Boolean(activeBreakdownContext?.hasContent)}
                communityReplyText={communityReplyText}
                onPreloadVerificationCard={preloadVerificationCardModal}
                onOpenVerificationCard={() => {
                  setHasOpenedCardModal(true)
                  setCardModalOpen(true)
                }}
              />
            )}

            {/* 1-Tap PII-Safe Organizer Handoff CTA (hidden on high-risk/scam/rejected verdicts) */}
            {taoChienDichHandoffHref && (
              <section
                aria-label="Tạo chiến dịch minh bạch trên Give"
                data-tao-chien-dich-handoff
                className="flex min-w-0 flex-col gap-3 rounded-md bg-surface p-4 sm:flex-row sm:items-center sm:justify-between print:hidden"
              >
                <div className="min-w-0 space-y-1">
                  <h3 className="text-base font-semibold text-fg">Bạn đang tự kêu gọi cho hoạt động này?</h3>
                  <p className="max-w-[68ch] text-sm text-muted">
                    Khởi tạo trang chiến dịch có sao kê công khai miễn phí trên Give.vn để người ủng hộ dễ tự kiểm
                    chứng. Give không giữ tiền.
                  </p>
                </div>
                <ButtonLink
                  href={taoChienDichHandoffHref}
                  variant="secondary"
                  prefetch={false}
                  onClick={() => {
                    stageTaoChienDichHandoffDraft(handoffTitleCandidate)
                  }}
                  className="min-h-11 shrink-0 max-sm:w-full"
                  data-tao-chien-dich-handoff-link
                >
                  <CheckBadgeIcon width={18} height={18} className="shrink-0" />
                  Tạo chiến dịch minh bạch trên Give
                </ButtonLink>
              </section>
            )}

            {/* Collapsed 4-Pillar Technical Breakdown & Raw Entity Verification Rows */}
            <details className="group/technical-breakdown rounded-md bg-surface p-4" data-technical-breakdown>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-fg">
                <span>Xem chi tiết các hạng mục kiểm tra</span>
                <span className="inline-flex items-center gap-2 text-sm text-muted tabular-nums">
                  <span data-overall-score>{report.overallScore}/100</span>
                  <ChevronDownIcon
                    width={18}
                    height={18}
                    className="shrink-0 text-muted transition-transform duration-150 group-open/technical-breakdown:rotate-180 motion-reduce:transition-none"
                  />
                </span>
              </summary>

              <div className="mt-4 space-y-6 border-t border-border pt-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-muted">Chỉ số rủi ro tham khảo</span>
                    <span className="font-semibold text-fg tabular-nums">{report.overallScore}/100</span>
                  </div>
                  <Progress
                    value={report.overallScore}
                    max={100}
                    size="lg"
                    tone={verdict.tone === "neutral" ? "neutral" : riskProgressTone(report.riskLevel)}
                    aria-label={`Chỉ số rủi ro tổng hợp ${report.overallScore} trên 100`}
                  />
                </div>

                {/* DOSafe Ecosystem Status Strip */}
                {dosafeCopy && (
                  <div className="min-w-0 space-y-3 rounded-md bg-raised p-4" data-dosafe-status={report.dosafe.status}>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <h3 className="min-w-0 text-base font-semibold text-fg">Trạng thái đối chiếu cảnh báo an toàn</h3>
                      <Badge tone={dosafeCopy.tone} wrap>
                        {dosafeCopy.label}
                      </Badge>
                    </div>
                    <p className="max-w-[68ch] text-sm text-muted">{dosafeCopy.description}</p>

                    {report.dosafe.verdicts.length > 0 && (
                      <ul className="space-y-2 pt-1">
                        {report.dosafe.verdicts.map((entityVerdict, index) => (
                          <DosafeVerdictRow
                            key={`${entityVerdict.entityType}-${entityVerdict.entityIdMasked}-${index}`}
                            verdict={entityVerdict}
                          />
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* AI Synthesis Panel */}
                {aiCopy && (
                  <div className="min-w-0 space-y-4 rounded-md bg-raised p-4" data-ai-synthesis={report.ai.status}>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <h3 className="min-w-0 text-base font-semibold text-fg">
                        Tổng hợp phân tích AI &amp; Nghị định 93/2021
                      </h3>
                      <Badge tone={aiCopy.tone} wrap>
                        {aiCopy.label}
                      </Badge>
                    </div>

                    <p className="max-w-[68ch] text-sm text-fg">{report.ai.summaryVi ?? aiCopy.note}</p>

                    {report.ai.decree93Gaps.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-sm font-semibold text-fg">Thông tin minh bạch cần làm rõ (Nghị định 93):</p>
                        <ul className="list-disc space-y-1.5 pl-5 text-sm text-fg">
                          {report.ai.decree93Gaps.map((gap, index) => (
                            <li key={index} className="max-w-[68ch]">
                              {gap}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {report.ai.recommendedChecksVi.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-sm font-semibold text-fg">
                          Bước tự kiểm chứng khuyến nghị trước khi ủng hộ:
                        </p>
                        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-fg">
                          {report.ai.recommendedChecksVi.map((step, index) => (
                            <li key={index} className="max-w-[68ch]">
                              {step}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                )}

                {/* 4 Pillar Breakdown Rows */}
                <div className="min-w-0 space-y-3" data-pillars-breakdown>
                  <h3 className="text-base font-semibold text-fg">Chi tiết các hạng mục kiểm tra</h3>

                  <ul className="space-y-3">
                    {SCREENING_PILLARS.map((pillarKey) => {
                      const pillar = report.pillars[pillarKey]
                      return (
                        <li
                          key={pillarKey}
                          data-pillar-row={pillarKey}
                          className="min-w-0 space-y-3 rounded-md bg-raised p-4"
                        >
                          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              {pillarIcon(pillarKey)}
                              <span className="min-w-0 text-base font-semibold break-words text-fg">
                                {CHECKER_PILLAR_TITLES_VI[pillarKey]}
                              </span>
                              {pillar.checked ? (
                                activeForgery &&
                                pillarKey === "campaign_content" &&
                                activeForgery.verdict === "PASS" ? (
                                  <Badge tone="neutral" wrap>
                                    Chưa thấy dấu hiệu chỉnh sửa
                                  </Badge>
                                ) : (
                                  <Badge tone={riskBadgeTone(pillar.level)} wrap>
                                    {CHECKER_RISK_BADGE_LABELS_VI[pillar.level]}
                                  </Badge>
                                )
                              ) : (
                                <Badge tone="neutral" wrap>
                                  Chưa có dữ liệu
                                </Badge>
                              )}
                            </div>
                            <span className="text-sm font-semibold text-muted tabular-nums">
                              {pillar.checked ? `${pillar.score}/100` : "—"}
                            </span>
                          </div>

                          {pillar.signals.length === 0 ? (
                            <p className="text-sm text-muted">
                              {pillar.checked
                                ? "Không phát hiện tín hiệu bất thường ở hạng mục kiểm tra này."
                                : "Chưa có dữ liệu thuộc nhóm này trong lượt kiểm tra."}
                            </p>
                          ) : (
                            <ul className="space-y-2.5">
                              {pillar.signals.map((signal) => (
                                <li key={signal.id} className="flex min-w-0 items-start gap-2.5 text-sm">
                                  {signalSeverityIcon(signal.severity)}
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                      <span className="min-w-0 font-semibold break-words text-fg">
                                        {signal.titleVi}
                                      </span>
                                      <Badge tone="neutral" wrap>
                                        {signalSourceLabelVi(signal.source)}
                                      </Badge>
                                    </div>
                                    <p className="max-w-[68ch] text-muted">{signal.detailVi}</p>
                                    {signal.evidenceQuote && (
                                      <p className="max-w-[68ch] border-l-2 border-border pl-3 text-sm text-fg">
                                        “{signal.evidenceQuote}”
                                      </p>
                                    )}
                                    {isSafeEvidenceUrl(signal.evidenceUrl) &&
                                      (signal.evidenceUrl.startsWith("/") ? (
                                        <Link
                                          href={signal.evidenceUrl}
                                          className="inline-flex min-h-11 items-center link"
                                        >
                                          Xem bằng chứng tham chiếu
                                        </Link>
                                      ) : (
                                        <a
                                          href={signal.evidenceUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex min-h-11 items-center link break-all"
                                        >
                                          Xem nguồn đối chiếu ngoài
                                        </a>
                                      ))}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              </div>
            </details>
          </div>
        )}
      </div>

      {/* Calm Legal & Privacy Callout */}
      <Callout tone="neutral" data-legal-disclaimer>
        <div className="flex flex-wrap items-center gap-1.5 text-sm text-fg">
          <span className="font-semibold">
            Kết quả chỉ mang tính tham khảo — không lưu thông tin cá nhân hay ảnh bạn tải lên.
          </span>
          <InfoTip label="Xem đầy đủ lưu ý pháp lý và bảo vệ dữ liệu cá nhân">
            <span className="block">{formatPlainDisclaimerVi(report?.disclaimerVi)}</span>
            <span className="mt-2 block text-muted">
              Bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP: Give không lưu trữ số điện thoại, số tài khoản hay
              nội dung bài viết bạn gửi vào cơ sở dữ liệu hoặc nhật ký máy chủ; các thực thể định danh luôn được che ẩn
              dạng <span className="tabular-nums">****XXXX</span> khi hiển thị.
            </span>
          </InfoTip>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <Link
            href="/lien-he#bao-cao-vi-pham"
            className="inline-flex min-h-11 items-center text-sm link font-semibold"
          >
            Báo cáo dấu hiệu lừa đảo / vi phạm
          </Link>
          <Link href="/nghi-dinh-93" className="inline-flex min-h-11 items-center text-sm link font-semibold">
            Tự kiểm tra Nghị định 93/2021
          </Link>
          <Link href="/bao-mat" className="inline-flex min-h-11 items-center text-sm link font-semibold">
            Chính sách bảo mật dữ liệu
          </Link>
        </div>
      </Callout>

      {/* Browser-Local Shareable Verification Card Modal (Decree 13 Masked, lazy-loaded on open) */}
      {hasOpenedCardModal && (
        <VerificationCardErrorBoundary>
          <LazyVerificationCardModal
            open={cardModalOpen}
            onOpenChange={setCardModalOpen}
            cardInput={verificationCardInput}
          />
        </VerificationCardErrorBoundary>
      )}
    </div>
  )
}
