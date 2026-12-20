"use client"

import Link from "next/link"
import { useActionState, useEffect, useId, useRef, useState } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { Field } from "@/components/ui/Field"
import {
  AlertCircleIcon,
  BankIcon,
  CheckBadgeIcon,
  CheckIcon,
  FlagIcon,
  ImageIcon,
  InfoIcon,
  LedgerIcon,
  LinkIcon,
  LockIcon,
  SearchIcon,
  ShareIcon,
  ShieldIcon,
  SparkIcon,
  UsersIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { FIELD_CONTROL_CLASS, Input } from "@/components/ui/Input"
import { Progress, type ProgressTone } from "@/components/ui/Progress"
import { Textarea } from "@/components/ui/Textarea"
import type { ImageScanExtraction, ImageScanResponse } from "@/lib/ai-screening/image-scanner-types"
import {
  DOSAFE_FLAGGED_LABEL_VI,
  DOSAFE_ORGANIZATION_VERDICT_NOTE_VI,
  dosafeVerdictBadgeTone,
  formatDosafeEntityTypeVi,
  formatDosafeVerdictLabelVi,
  SCREENING_DEMO_PRESETS,
  SCREENING_DISCLAIMER_VI,
  SCREENING_PILLARS,
  type DosafeEntityVerdict,
  type RiskLevel,
  type RiskSignal,
  type ScreeningPillar,
  type ScreeningReport,
  type SignalSeverity,
} from "@/lib/ai-screening/types"
import { cn } from "@/lib/utils"
import {
  maskBankAccountForCard,
  maskPhoneForCard,
  scrubPiiInText,
  type VerificationCardInput,
} from "@/lib/verification-card"

import {
  CHECKER_PILLAR_TITLES_VI,
  CHECKER_RISK_BADGE_LABELS_VI,
  IMAGE_SCAN_CONFIDENCE_LABELS_VI,
  IMAGE_SCAN_SOURCE_KIND_LABELS_VI,
  SUPPORTED_CHECKER_BANKS,
  type PublicAiCheckAction,
  type PublicAiCheckMode,
  type PublicAiCheckResult,
} from "./checker-shared"
import { ImageDropzoneScanner } from "./ImageDropzoneScanner"
import { VerificationCardModal } from "./VerificationCardModal"

export interface AiCheckerClientProps {
  action: PublicAiCheckAction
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

function signalSourceLabelVi(source: RiskSignal["source"]): string {
  switch (source) {
    case "rules":
      return "Quy tắc Give"
    case "give_db":
      return "Dữ liệu Give"
    case "dosafe":
      return "DOSafe"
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

function dosafeStatusCopy(report: ScreeningReport): { tone: BadgeTone; label: string; description: string } {
  const flaggedCount = report.dosafe.verdicts.filter((v) => v.flagged || v.riskScore >= 75).length
  switch (report.dosafe.status) {
    case "ok":
      return flaggedCount > 0
        ? {
            tone: "danger",
            label: `Phát hiện ${flaggedCount} cảnh báo từ DOSafe`,
            description:
              "Hệ sinh thái chống lừa đảo DOSafe ghi nhận tín hiệu cảnh báo khớp với thực thể được kiểm tra. Hãy dừng lại xác minh kỹ trước khi chuyển tiền.",
          }
        : {
            tone: "brand",
            label: "Đã đối chiếu DOSafe · Không có cảnh báo",
            description:
              "Các thực thể hợp lệ đã được đối chiếu qua DOSafe và hiện chưa ghi nhận báo cáo lừa đảo trùng khớp.",
          }
    case "partial":
      return {
        tone: flaggedCount > 0 ? "danger" : "warning",
        label: "Đối chiếu DOSafe một phần",
        description:
          "Một phần thực thể đã đối chiếu thành công qua DOSafe; một số thực thể còn lại tạm chưa phản hồi kịp thời.",
      }
    case "rate_limited":
      return {
        tone: "warning",
        label: "DOSafe tạm giới hạn lưu lượng",
        description:
          "Kênh tra cứu DOSafe tạm quá tải lưu lượng; kết quả bên dưới vẫn tổng hợp đầy đủ từ bộ quy tắc Give và phân tích nội dung.",
      }
    case "unavailable":
      return {
        tone: "warning",
        label: "DOSafe tạm thời gián đoạn",
        description:
          "Chưa thể kết nối tới DOSafe ở thời điểm này. Các quy tắc minh bạch Give và phân tích nội dung vẫn hoạt động bình thường.",
      }
    case "skipped":
      return {
        tone: "neutral",
        label: "Không gọi DOSafe trực tiếp",
        description:
          "Lượt kiểm tra này chạy ở chế độ hồ sơ giả lập minh họa hoặc chưa có thực thể định danh (SĐT, số tài khoản, liên kết) để đối chiếu DOSafe.",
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
        note: "Hệ thống vẫn hoàn tất đánh giá 4 lớp bằng bộ quy tắc minh bạch Give và dữ liệu đối chiếu sẵn có.",
      }
    case "timeout":
    case "error":
      return {
        tone: "warning",
        label: "Phân tích AI tạm thời không khả dụng",
        note: "Kênh AI phản hồi chậm hoặc gián đoạn; điểm rủi ro vẫn được tính đầy đủ từ quy tắc Give và đối chiếu DOSafe.",
      }
  }
}

function isSafeEvidenceUrl(url: string | undefined): url is string {
  if (!url) return false
  if (url.startsWith("/")) return true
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
  const isHighRiskFlagged = verdict.flagged || verdict.riskScore >= 75
  const badgeTone = isHighRiskFlagged ? "danger" : dosafeVerdictBadgeTone(verdict)
  const badgeLabel = isHighRiskFlagged ? DOSAFE_FLAGGED_LABEL_VI : formatDosafeVerdictLabelVi(verdict)
  return (
    <li className="min-w-0 rounded bg-raised p-3" data-dosafe-verdict>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-muted">{formatDosafeEntityTypeVi(verdict.entityType)}</span>
          <span className="text-sm font-semibold text-fg tabular-nums">{verdict.entityIdMasked}</span>
          <Badge tone={badgeTone}>{badgeLabel}</Badge>
          {verdict.clusterLinked && <Badge tone="danger">Liên kết cụm cảnh báo</Badge>}
        </div>
        <span className="text-sm font-semibold text-muted tabular-nums">DOSafe: {verdict.riskScore}/100</span>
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
            <h4 className="text-base font-semibold text-fg">
              Thông tin AI trích xuất từ ảnh (đã che theo Nghị định 13)
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand">{IMAGE_SCAN_SOURCE_KIND_LABELS_VI[extraction.sourceKind]}</Badge>
            <Badge tone={extraction.confidence === "low" ? "warning" : "neutral"}>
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
            <dt className="text-muted">Tài khoản ngân hàng phát hiện (đã che · 47 NH NAPAS)</dt>
            <dd className="mt-1 space-y-1">
              {extraction.bankAccounts.map((acc, idx) => (
                <div key={`${acc.accountMasked}-${idx}`} className="font-semibold text-fg" data-extracted-bank>
                  <span className="tabular-nums">{maskBankAccountForCard(acc.accountNumber) ?? acc.accountMasked}</span>
                  {acc.bankName && (
                    <span className="font-normal text-muted">
                      {" "}
                      · {acc.bankName}
                      {acc.bankBin ? ` (BIN ${acc.bankBin})` : ""}
                    </span>
                  )}
                  {acc.accountHolderName && (
                    <span className="block text-sm font-normal text-muted">Chủ TK: {acc.accountHolderName}</span>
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
 * Interactive Public Community AI & DOSafe Trust Checker (`/kiem-tra-ai`, DOS/Give#555, DOS/Give#616).
 *
 * Strict invariants:
 * - Client-safe imports ONLY (`@/lib/ai-screening/*`, `@/lib/verification-card`, `@/components/ui/*`, `./checker-shared`).
 *   Server Action is injected via the `action` prop from `page.tsx` (`client-boundary.test.ts`).
 * - Give semantic tokens only, zero nested `.card .card`, strictly 1 `.btn-primary` in workspace,
 *   `min-h-11` interactive targets, `tabular-nums`, polite `aria-live` announcements.
 */
export function AiCheckerClient({ action }: AiCheckerClientProps) {
  const idPrefix = useId()
  const [state, formAction, pending] = useActionState<PublicAiCheckResult | null, FormData>(action, null)
  const [activeTab, setActiveTab] = useState<PublicAiCheckMode>("scan")
  const [campaignQuery, setCampaignQuery] = useState("")
  const [manualValues, setManualValues] = useState<ManualFormValues>(EMPTY_MANUAL_VALUES)
  const [scanResult, setScanResult] = useState<{ response: ImageScanResponse; scannedAt: number } | null>(null)
  const [cardModalOpen, setCardModalOpen] = useState(false)

  const resultsRef = useRef<HTMLDivElement | null>(null)
  const lastAnnouncedAtRef = useRef<number | undefined>(undefined)

  const actionSubmittedAt = state?.submittedAt ?? 0
  const scannedAt = scanResult?.scannedAt ?? 0
  const isShowingScanResult = Boolean(scanResult && scannedAt > actionSubmittedAt)
  const activeTimestamp = isShowingScanResult ? scannedAt : actionSubmittedAt

  useEffect(() => {
    if (!activeTimestamp || activeTimestamp === lastAnnouncedAtRef.current) return
    const activeRep = isShowingScanResult ? scanResult?.response.report : state?.report
    lastAnnouncedAtRef.current = activeTimestamp
    if (activeRep && resultsRef.current && typeof resultsRef.current.focus === "function") {
      resultsRef.current.focus({ preventScroll: true })
    }
  }, [activeTimestamp, isShowingScanResult, scanResult, state])

  function updateManualField<K extends keyof ManualFormValues>(key: K, value: ManualFormValues[K]) {
    setManualValues((prev) => ({ ...prev, [key]: value }))
  }

  function handleClearManual() {
    setManualValues(EMPTY_MANUAL_VALUES)
  }

  function handleScanComplete(response: ImageScanResponse) {
    const now = Math.max(Date.now(), actionSubmittedAt + 1)
    setScanResult({ response, scannedAt: now })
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
      campaignTitle: extraction.campaignTitle ?? "",
      goalAmountVnd: extraction.amountMentionedVnd ?? "",
      campaignStory: extraction.storyExcerpt ?? "",
    })
    setActiveTab("manual")
  }

  const campaignInputId = `${idPrefix}-campaign-query`
  const campaignHintId = `${idPrefix}-campaign-hint`
  const phoneId = `${idPrefix}-phone`
  const bankBinId = `${idPrefix}-bank-bin`
  const accountNumberId = `${idPrefix}-account-number`
  const accountNameId = `${idPrefix}-account-name`
  const organizerNameId = `${idPrefix}-organizer-name`
  const socialUrlId = `${idPrefix}-social-url`
  const campaignTitleId = `${idPrefix}-campaign-title`
  const goalAmountId = `${idPrefix}-goal-amount`
  const campaignStoryId = `${idPrefix}-campaign-story`
  const campaignStoryHintId = `${idPrefix}-campaign-story-hint`
  const websiteHoneypotId = `${idPrefix}-website`
  const formHeadingId = `${idPrefix}-form-heading`

  const transparentPreset = SCREENING_DEMO_PRESETS.transparent_sample
  const suspiciousPreset = SCREENING_DEMO_PRESETS.suspicious_sample

  const fieldErrors = !isShowingScanResult && state && !state.ok ? state.fieldErrors : undefined
  const activeExtraction = isShowingScanResult ? (scanResult?.response.extraction ?? null) : null
  const report = isShowingScanResult ? (scanResult?.response.report ?? undefined) : state?.report
  const dosafeCopy = report ? dosafeStatusCopy(report) : null
  const aiCopy = report ? aiStatusCopy(report) : null

  const verificationCardInput: VerificationCardInput | null = (() => {
    if (!report) return null
    if (isShowingScanResult && activeExtraction) {
      const primaryPhone = activeExtraction.phones[0]
      const primaryBank = activeExtraction.bankAccounts[0]
      return {
        report,
        subjectLabel: activeExtraction.campaignTitle ?? activeExtraction.organizerName ?? undefined,
        phoneRawOrMasked: primaryPhone?.phone ?? primaryPhone?.phoneMasked ?? undefined,
        accountRawOrMasked: primaryBank?.accountNumber ?? primaryBank?.accountMasked ?? undefined,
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
    const manualBank = manualValues.bankBin
      ? SUPPORTED_CHECKER_BANKS.find((bank) => bank.bin === manualValues.bankBin)
      : undefined
    return {
      report,
      subjectLabel: manualValues.campaignTitle || manualValues.organizerName || undefined,
      phoneRawOrMasked: manualValues.phone || undefined,
      accountRawOrMasked: manualValues.accountNumber || undefined,
      bankName: manualBank?.shortName,
      sourceLabel: "Kiểm tra SĐT / STK thủ công",
      checkedAtIso: report.checkedAt,
      isDemo: false,
    }
  })()

  return (
    <div data-ai-checker-tool className="space-y-8">
      {/* One-Tap Safe Synthetic Demo Strip (borderless surface panel, zero nested cards) */}
      <div className="min-w-0 rounded-md bg-surface p-4 sm:p-6" data-demo-presets>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <SparkIcon width={20} height={20} className="shrink-0 text-primary" />
              <h3 className="text-h3 text-fg">Trải nghiệm nhanh với 2 hồ sơ mẫu giả lập</h3>
              <Badge tone="brand">Không trừ lượt kiểm tra</Badge>
              <InfoTip label="Giải thích về 2 hồ sơ mẫu giả lập">
                Bấm 1 chạm để xem báo cáo sàng lọc 4 lớp đầy đủ trên dữ liệu giả lập hoàn toàn (không liên quan người
                hay tài khoản thật).
              </InfoTip>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <form action={formAction}>
              <input type="hidden" name="presetId" value={transparentPreset.id} />
              <Button
                type="submit"
                variant="secondary"
                disabled={pending}
                aria-busy={pending}
                className="min-h-11 max-sm:w-full"
                data-demo-preset={transparentPreset.id}
              >
                <CheckBadgeIcon width={20} height={20} />
                Thử mẫu minh bạch
              </Button>
            </form>

            <form action={formAction}>
              <input type="hidden" name="presetId" value={suspiciousPreset.id} />
              <Button
                type="submit"
                variant="secondary"
                disabled={pending}
                aria-busy={pending}
                className="min-h-11 max-sm:w-full"
                data-demo-preset={suspiciousPreset.id}
              >
                <FlagIcon width={20} height={20} />
                Thử mẫu nhiều dấu hiệu rủi ro
              </Button>
            </form>
          </div>
        </div>
      </div>

      {/* Main Interactive Checker Form inside a single outer card (zero nested bordered cards) */}
      <div className="card p-4 sm:p-6">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <h3 id={formHeadingId} className="text-h3 text-fg">
            Quét ảnh hoặc nhập thông tin cần kiểm tra
          </h3>
          <InfoTip label="Hướng dẫn chọn chế độ kiểm tra độ tin cậy">
            Dán nhanh ảnh chụp màn hình Facebook/Zalo, biên nhận chuyển khoản, kiểm tra chiến dịch trên Give.vn hoặc
            nhập số điện thoại, số tài khoản ngân hàng.
          </InfoTip>
        </div>

        <form action={formAction} aria-labelledby={formHeadingId} className="mt-6 space-y-6" data-checker-form>
          <input type="hidden" name="mode" value={activeTab === "scan" ? "manual" : activeTab} />

          {/* Accessible honeypot: visually hidden and excluded from keyboard & AT */}
          <div className="sr-only" aria-hidden="true">
            <label htmlFor={websiteHoneypotId}>Trang web</label>
            <input id={websiteHoneypotId} name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
          </div>

          <ClientTabs
            value={activeTab}
            onValueChange={(next) => {
              if (next === "scan" || next === "campaign" || next === "manual") setActiveTab(next)
            }}
          >
            <ClientTabsList aria-label="Chế độ kiểm tra độ tin cậy">
              <ClientTabsTrigger value="scan" data-checker-tab="scan">
                Quét ảnh bài đăng / chứng từ
              </ClientTabsTrigger>
              <ClientTabsTrigger value="campaign" data-checker-tab="campaign">
                Kiểm tra chiến dịch Give
              </ClientTabsTrigger>
              <ClientTabsTrigger value="manual" data-checker-tab="manual">
                Nhập SĐT / STK / nội dung
              </ClientTabsTrigger>
            </ClientTabsList>

            {/* Tab 1: Ephemeral in-RAM Screenshot Dropzone & Ctrl+V Paste Scanner */}
            <ClientTabsContent value="scan" data-checker-panel="scan">
              <ImageDropzoneScanner
                active={activeTab === "scan"}
                onScanComplete={handleScanComplete}
                onSwitchToManual={() => setActiveTab("manual")}
              />
            </ClientTabsContent>

            {/* Tab 2: Give Campaign URL or Slug */}
            <ClientTabsContent value="campaign" data-checker-panel="campaign">
              <div className="max-w-[640px] space-y-4">
                <Field
                  htmlFor={campaignInputId}
                  label="Đường dẫn hoặc mã chiến dịch trên Give.vn"
                  hint="Ví dụ: https://give.vn/chien-dich/hoc-bong-vung-cao hoặc hoc-bong-vung-cao"
                  hintId={campaignHintId}
                  info="Give sẽ đọc dữ liệu công khai của chiến dịch (tình trạng xác minh người tổ chức, lịch sử cập nhật sao kê, mục tiêu và các mốc giải ngân) rồi chạy đủ 4 lớp sàng lọc tự động."
                  infoLabel="Giải thích dữ liệu đối chiếu cho chiến dịch trên Give.vn"
                  error={fieldErrors?.campaignQuery}
                >
                  <Input
                    id={campaignInputId}
                    name="campaignQuery"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="search"
                    maxLength={300}
                    placeholder="https://give.vn/chien-dich/ten-chien-dich"
                    value={campaignQuery}
                    onChange={(event) => setCampaignQuery(event.target.value)}
                    aria-invalid={Boolean(fieldErrors?.campaignQuery)}
                  />
                </Field>
              </div>
            </ClientTabsContent>

            {/* Tab 3: Ad-hoc Phone, Bank Account, Organizer & Fundraising Post */}
            <ClientTabsContent value="manual" data-checker-panel="manual">
              <div className="space-y-8">
                <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                  <span>Mọi trường đều tùy chọn — chỉ cần điền ít nhất 1 thông tin bạn muốn kiểm tra.</span>
                  <InfoTip variant="help" label="Hướng dẫn điền thông tin kiểm tra thủ công">
                    Càng cung cấp nhiều dữ liệu (SĐT, ngân hàng, số tài khoản, người kêu gọi hoặc bài đăng), báo cáo 4
                    lớp từ Give và DOSafe càng chi tiết. Dữ liệu không được lưu trữ.
                  </InfoTip>
                </div>

                <fieldset className="min-w-0 space-y-4">
                  <legend className="text-base font-semibold text-fg">
                    1. Số điện thoại &amp; tài khoản nhận tiền
                  </legend>

                  <div className="grid gap-6 sm:grid-cols-2">
                    <Field
                      htmlFor={phoneId}
                      label="Số điện thoại liên hệ"
                      error={fieldErrors?.phone}
                      className="min-w-0"
                    >
                      <Input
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
                  <legend className="text-base font-semibold text-fg">
                    2. Người gây quỹ &amp; nội dung bài đăng kêu gọi
                  </legend>

                  <div className="grid gap-6 sm:grid-cols-2">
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
                      label="Liên kết Facebook / TikTok / trang cá nhân"
                      error={fieldErrors?.socialUrl}
                      className="min-w-0"
                    >
                      <Input
                        id={socialUrlId}
                        name="socialUrl"
                        type="url"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        autoComplete="off"
                        enterKeyHint="next"
                        maxLength={400}
                        placeholder="https://facebook.com/..."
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
                        placeholder="Ví dụ: Kêu gọi hỗ trợ học bổng học sinh vùng cao"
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
                    info="Dán nguyên văn bài viết để AI và bộ quy tắc kiểm tra dấu hiệu ép chuyển gấp, dụ gửi ví cá nhân hoặc thiếu thông tin công khai theo Nghị định 93."
                    infoId={campaignStoryHintId}
                    infoLabel="Giải thích cách AI phân tích nội dung bài đăng"
                    infoVariant="help"
                    error={fieldErrors?.campaignStory}
                  >
                    <Textarea
                      id={campaignStoryId}
                      name="campaignStory"
                      rows={5}
                      maxLength={8000}
                      placeholder="Dán nội dung bài đăng kêu gọi từ thiện bạn muốn kiểm tra..."
                      value={manualValues.campaignStory}
                      onChange={(event) => updateManualField("campaignStory", event.target.value)}
                      aria-invalid={Boolean(fieldErrors?.campaignStory)}
                    />
                  </Field>
                </fieldset>
              </div>
            </ClientTabsContent>
          </ClientTabs>

          {activeTab !== "scan" && (
            <div className="flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={pending}
                  aria-busy={pending}
                  className="min-h-11 max-sm:w-full"
                  data-submit-check
                >
                  <SearchIcon width={20} height={20} />
                  {pending ? "Đang sàng lọc 4 lớp..." : "Kiểm tra độ tin cậy ngay"}
                </Button>

                {activeTab === "manual" && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={handleClearManual}
                    disabled={pending}
                    className="min-h-11 max-sm:w-full"
                  >
                    Xóa nội dung đã nhập
                  </Button>
                )}
              </div>

              <p className="flex items-center gap-2 text-sm text-muted">
                <LockIcon width={16} height={16} className="shrink-0 text-primary" />
                <span>Không lưu dữ liệu cá nhân · Giới hạn 6 lượt trực tiếp / 15 phút</span>
              </p>
            </div>
          )}
        </form>
      </div>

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
          <Callout tone="info" role="status" title="Đang đối chiếu 4 lớp tín hiệu...">
            <p className="text-sm text-muted">
              Hệ thống đang kiểm tra quy tắc minh bạch Give, tra cứu tín hiệu cảnh báo DOSafe và tổng hợp đánh giá ngữ
              cảnh. Vui lòng đợi trong giây lát.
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
          </Callout>
        )}

        {!pending && report && (
          <div className="space-y-6 card p-4 sm:p-6" data-screening-report>
            {/* Extracted Image Summary Panel (when report came from Screenshot Scanner) */}
            {activeExtraction && (
              <ExtractedImageSummaryPanel
                extraction={activeExtraction}
                onEditManual={() => handlePrefillManualFromExtraction(activeExtraction)}
              />
            )}

            {/* Synthetic demo notice */}
            {!isShowingScanResult && state?.status === "demo" && (
              <Callout tone="info" title="Đang xem kết quả hồ sơ giả lập minh họa" data-demo-banner>
                <p className="max-w-[68ch] text-sm text-fg">
                  Đây là bộ dữ liệu giả lập (SĐT <span className="tabular-nums">0900000000</span>, STK{" "}
                  <span className="tabular-nums">DEMO-93-GIVE-2026</span>) giúp bạn hiểu cách Give phân tích 4 lớp rủi
                  ro mà không tiêu tốn lượt kiểm tra trực tiếp.
                </p>
              </Callout>
            )}

            {/* Matched Give campaign strip */}
            {!isShowingScanResult && state?.campaign && (
              <div className="flex flex-col gap-3 rounded-md bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="brand">Chiến dịch trên Give.vn</Badge>
                    {state.campaign.organizerVerified && <Badge tone="brand">Tổ chức đã xác minh</Badge>}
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

            {/* Overall Risk Verdict Header */}
            <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-h3 text-fg">Kết quả sàng lọc 4 lớp</h3>
                  <Badge tone={riskBadgeTone(report.riskLevel)} size="md" data-overall-risk-badge={report.riskLevel}>
                    {CHECKER_RISK_BADGE_LABELS_VI[report.riskLevel]}
                  </Badge>
                </div>
                <p className="text-base font-medium text-fg">{report.trustLabelVi}</p>
                <p className="max-w-[68ch] text-sm text-muted">{report.summaryVi}</p>

                <div className="pt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setCardModalOpen(true)}
                    className="min-h-11 max-sm:w-full"
                    data-open-verification-card
                  >
                    <ShareIcon width={18} height={18} />
                    Tạo thẻ kết quả chia sẻ Zalo / Facebook
                  </Button>
                </div>
              </div>

              <div className="shrink-0 sm:text-right">
                <p className="text-sm text-muted">Chỉ số rủi ro</p>
                <p className="text-figure figure tabular-nums" data-overall-score>
                  {report.overallScore}/100
                </p>
                {!isShowingScanResult && typeof state?.remaining === "number" && typeof state?.limit === "number" && (
                  <p className="mt-1 text-sm text-muted tabular-nums">
                    Còn {state.remaining}/{state.limit} lượt trực tiếp
                  </p>
                )}
              </div>
            </div>

            <Progress
              value={report.overallScore}
              max={100}
              size="lg"
              tone={riskProgressTone(report.riskLevel)}
              aria-label={`Chỉ số rủi ro tổng hợp ${report.overallScore} trên 100`}
            />

            {/* DOSafe Ecosystem Status Strip (borderless surface panel) */}
            {dosafeCopy && (
              <div className="min-w-0 space-y-3 rounded-md bg-surface p-4" data-dosafe-status={report.dosafe.status}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-base font-semibold text-fg">Trạng thái đối chiếu hệ sinh thái DOSafe</h4>
                  <Badge tone={dosafeCopy.tone}>{dosafeCopy.label}</Badge>
                </div>
                <p className="max-w-[68ch] text-sm text-muted">{dosafeCopy.description}</p>

                {report.dosafe.verdicts.length > 0 && (
                  <ul className="space-y-2 pt-1">
                    {report.dosafe.verdicts.map((verdict, index) => (
                      <DosafeVerdictRow
                        key={`${verdict.entityType}-${verdict.entityIdMasked}-${index}`}
                        verdict={verdict}
                      />
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* AI Synthesis Panel (borderless surface panel) */}
            {aiCopy && (
              <div className="min-w-0 space-y-4 rounded-md bg-surface p-4" data-ai-synthesis={report.ai.status}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-base font-semibold text-fg">Tổng hợp phân tích AI &amp; Nghị định 93/2021</h4>
                  <Badge tone={aiCopy.tone}>{aiCopy.label}</Badge>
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
                    <p className="text-sm font-semibold text-fg">Bước tự kiểm chứng khuyến nghị trước khi ủng hộ:</p>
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
              <h4 className="text-base font-semibold text-fg">Chi tiết 4 lớp kiểm tra</h4>

              <ul className="space-y-3">
                {SCREENING_PILLARS.map((pillarKey) => {
                  const pillar = report.pillars[pillarKey]
                  return (
                    <li
                      key={pillarKey}
                      data-pillar-row={pillarKey}
                      className="min-w-0 space-y-3 rounded-md bg-surface p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {pillarIcon(pillarKey)}
                          <span className="text-base font-semibold text-fg">{CHECKER_PILLAR_TITLES_VI[pillarKey]}</span>
                          {pillar.checked ? (
                            <Badge tone={riskBadgeTone(pillar.level)}>
                              {CHECKER_RISK_BADGE_LABELS_VI[pillar.level]}
                            </Badge>
                          ) : (
                            <Badge tone="neutral">Chưa có dữ liệu</Badge>
                          )}
                        </div>
                        <span className="text-sm font-semibold text-muted tabular-nums">
                          {pillar.checked ? `${pillar.score}/100` : "—"}
                        </span>
                      </div>

                      {pillar.signals.length === 0 ? (
                        <p className="text-sm text-muted">
                          {pillar.checked
                            ? "Không phát hiện tín hiệu bất thường ở lớp kiểm tra này."
                            : "Bạn chưa cung cấp thông tin thuộc nhóm này trong lượt kiểm tra."}
                        </p>
                      ) : (
                        <ul className="space-y-2.5">
                          {pillar.signals.map((signal) => (
                            <li key={signal.id} className="flex min-w-0 items-start gap-2.5 text-sm">
                              {signalSeverityIcon(signal.severity)}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-fg">{signal.titleVi}</span>
                                  <Badge tone="neutral">{signalSourceLabelVi(signal.source)}</Badge>
                                </div>
                                <p className="max-w-[68ch] text-muted">{signal.detailVi}</p>
                                {signal.evidenceQuote && (
                                  <p className="max-w-[68ch] border-l-2 border-border pl-3 text-sm text-fg">
                                    “{signal.evidenceQuote}”
                                  </p>
                                )}
                                {isSafeEvidenceUrl(signal.evidenceUrl) &&
                                  (signal.evidenceUrl.startsWith("/") ? (
                                    <Link href={signal.evidenceUrl} className="inline-flex min-h-11 items-center link">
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
        )}
      </div>

      {/* Calm Legal & Decree 13/2023 Privacy Callout */}
      <Callout tone="neutral" data-legal-disclaimer>
        <div className="flex flex-wrap items-center gap-1.5 text-sm text-fg">
          <span className="font-semibold">
            Kết quả chỉ mang tính tham khảo, không lưu dữ liệu cá nhân theo Nghị định 13/2023.
          </span>
          <InfoTip label="Xem đầy đủ lưu ý pháp lý và bảo vệ dữ liệu cá nhân Nghị định 13/2023">
            <span className="block">{report?.disclaimerVi ?? SCREENING_DISCLAIMER_VI}</span>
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
      {/* Browser-Local Shareable Verification Card Modal (Decree 13 Masked) */}
      <VerificationCardModal open={cardModalOpen} onOpenChange={setCardModalOpen} cardInput={verificationCardInput} />
    </div>
  )
}
