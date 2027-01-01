"use client"

import { useMemo, useState, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { CitEligibilityNote } from "@/components/partners/CitEligibilityNote"
import { Badge } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { Field } from "@/components/ui/Field"
import {
  DownloadIcon,
  LedgerIcon,
  LockIcon,
  PrinterIcon,
  ShieldIcon,
  SparkIcon,
  UsersIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import { Progress } from "@/components/ui/Progress"
import { Separator } from "@/components/ui/Separator"
import { Textarea } from "@/components/ui/Textarea"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { triggerBlobDownload } from "@/lib/client-download"
import type { CsrBriefCardInput } from "@/lib/csr-card-canvas"
import {
  buildCsrPilotHref,
  buildCsrProposalHref,
  type CsrFunnelScenario,
  hasCsrFunnelScenario,
  parseCsrFunnelSearchParams,
} from "@/lib/csr-funnel"
import {
  AVG_DONOR_GIFT_QUICK_PRESETS,
  buildCsrA4ProposalText,
  buildCsrExecutivePitchMessage,
  buildCsrOutreachPitch,
  buildCsrPublicAnnouncementPost,
  clampDurationDays,
  COMMUNITY_TARGET_QUICK_PRESETS,
  CSR_EXECUTIVE_PITCH_COPY_LABEL,
  CSR_EXECUTIVE_PITCH_TOAST_LABEL,
  CSR_NON_BINDING_DISCLAIMER,
  CSR_PRIVACY_NOTICE,
  CSR_PUBLIC_ANNOUNCEMENT_COPY_LABEL,
  CSR_PUBLIC_ANNOUNCEMENT_TOAST_LABEL,
  CSR_RATIO_OPTIONS,
  CSR_SECTOR_PRESETS,
  CSR_ZERO_CUSTODY_DISCLOSURE,
  CSR_ZERO_CUSTODY_TITLE,
  type CsrProposalInput,
  type CsrRatioPresetId,
  type CsrSectorPresetId,
  DEFAULT_CSR_SECTOR_ID,
  formatBigIntCount,
  formatBigIntVnd,
  formatVndInputValue,
  getCsrSectorPreset,
  MAX_CAMPAIGN_DURATION_DAYS,
  MIN_CAMPAIGN_DURATION_DAYS,
  normalizeCsrProposalFields,
  parseLiveVndDigitsBigInt,
  SPONSOR_CAP_QUICK_PRESETS,
} from "@/lib/csr-proposal"
import { detectTextPiiKinds, formatPiiKindLabels, type PiiKind } from "@/lib/pii-guard"
import { cn } from "@/lib/utils"

import { CsrCardExportButton } from "./CsrCardExportButton"

interface CsrFormState {
  sectorId: CsrSectorPresetId
  campaignTitle: string
  organizerName: string
  targetLocality: string
  impactSummary: string
  communityTargetVnd: bigint
  maxSponsorMatchVnd: bigint
  avgDonorGiftVnd: bigint
  ratioId: CsrRatioPresetId
  durationDays: number
  /** Strictly in-memory PII/contact fields — NEVER persisted to localStorage. */
  sponsorCompanyName: string
  contactName: string
  contactEmail: string
  contactPhone: string
}

function createInitialState(sectorId: CsrSectorPresetId = DEFAULT_CSR_SECTOR_ID): CsrFormState {
  const preset = getCsrSectorPreset(sectorId)
  return {
    sectorId: preset.id,
    campaignTitle: preset.defaultCampaignTitle,
    organizerName: "",
    targetLocality: preset.defaultTargetLocality,
    impactSummary: preset.defaultImpactSummary,
    communityTargetVnd: preset.defaultCommunityTargetVnd,
    maxSponsorMatchVnd: preset.defaultMaxSponsorMatchVnd,
    avgDonorGiftVnd: preset.defaultAvgDonorGiftVnd,
    ratioId: preset.defaultRatioId,
    durationDays: preset.defaultDurationDays,
    sponsorCompanyName: "",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
  }
}

function applyScenarioToState(baseSectorId: CsrSectorPresetId, scenario: CsrFunnelScenario): CsrFormState {
  const base = createInitialState(scenario.sector ?? baseSectorId)
  return {
    ...base,
    ...(scenario.title !== undefined ? { campaignTitle: scenario.title } : {}),
    ...(scenario.goal !== undefined ? { communityTargetVnd: scenario.goal } : {}),
    ...(scenario.cap !== undefined ? { maxSponsorMatchVnd: scenario.cap } : {}),
    ...(scenario.ratio !== undefined ? { ratioId: scenario.ratio } : {}),
    ...(scenario.days !== undefined ? { durationDays: scenario.days } : {}),
  }
}

export interface CsrProposalClientProps {
  initialSearch?: string
  origin?: string
}

const noSubscribe = () => () => {}
const getBrowserSearch = () => window.location.search
const getServerSearch = () => ""
const getBrowserOrigin = () => siteOrigin(window.location.origin) ?? ""
const getServerOrigin = () => ""

/**
 * 100% browser-local Corporate 1:1 Sponsor Matching Proposal Generator
 * (`/de-xuat-csr`, DOS/Give#552).
 *
 * Strict invariants:
 * - Zero `fetch()`, zero server actions, zero uploads.
 * - STRICT PRIVACY: All state — especially sponsor name, contact person,
 *   email, and phone — stays strictly in-memory (`useState`) and is NEVER
 *   written to `localStorage` or `sessionStorage`.
 * - Exact `BigInt` VND arithmetic for community target, ratio, sponsor match
 *   cap, actual matched amount, and total projected impact.
 * - Semantic Give design tokens only, zero nested bordered cards, max 1
 *   `.btn-primary` (`In / Lưu PDF A4`), `min-h-11` targets, `tabular-nums`,
 *   polite `aria-live` math announcements, and clean A4 print layout.
 */
export function CsrProposalClient({ initialSearch, origin: configuredOrigin }: CsrProposalClientProps) {
  const browserSearch = useSyncExternalStore(noSubscribe, getBrowserSearch, getServerSearch)
  const browserOrigin = useSyncExternalStore(noSubscribe, getBrowserOrigin, getServerOrigin)
  const resolvedOrigin = resolveDisplayOrigin(configuredOrigin, browserOrigin) ?? ""
  const effectiveSearch = initialSearch ?? browserSearch
  const initialForm = useMemo(() => {
    const scenario = parseCsrFunnelSearchParams(effectiveSearch)
    return hasCsrFunnelScenario(scenario)
      ? applyScenarioToState(DEFAULT_CSR_SECTOR_ID, scenario)
      : createInitialState(DEFAULT_CSR_SECTOR_ID)
  }, [effectiveSearch])

  const [customForm, setCustomForm] = useState<CsrFormState | null>(null)
  const form = customForm ?? initialForm
  const [liveNote, setLiveNote] = useState<string>("")

  function updateForm(updater: (prev: CsrFormState) => CsrFormState) {
    setCustomForm((prev) => updater(prev ?? initialForm))
  }

  const proposalInput: CsrProposalInput = useMemo(
    () => ({
      sectorId: form.sectorId,
      campaignTitle: form.campaignTitle,
      organizerName: form.organizerName,
      targetLocality: form.targetLocality,
      impactSummary: form.impactSummary,
      communityTargetVnd: form.communityTargetVnd,
      maxSponsorMatchVnd: form.maxSponsorMatchVnd,
      ratioId: form.ratioId,
      avgDonorGiftVnd: form.avgDonorGiftVnd,
      durationDays: form.durationDays,
      sponsorCompanyName: form.sponsorCompanyName,
      contactName: form.contactName,
      contactEmail: form.contactEmail,
      contactPhone: form.contactPhone,
    }),
    [form]
  )

  const normalized = useMemo(() => normalizeCsrProposalFields(proposalInput), [proposalInput])
  const outreachPitch = useMemo(() => buildCsrOutreachPitch(proposalInput), [proposalInput])
  const a4ProposalText = useMemo(() => buildCsrA4ProposalText(proposalInput), [proposalInput])
  const executivePitchInput = useMemo(
    () => ({
      sectorId: form.sectorId,
      campaignTitle: form.campaignTitle,
      communityTargetVnd: form.communityTargetVnd,
      maxSponsorMatchVnd: form.maxSponsorMatchVnd,
      ratioId: form.ratioId,
      avgDonorGiftVnd: form.avgDonorGiftVnd,
      durationDays: form.durationDays,
      sponsorCompanyName: form.sponsorCompanyName,
      origin: resolvedOrigin,
    }),
    [
      form.sectorId,
      form.campaignTitle,
      form.communityTargetVnd,
      form.maxSponsorMatchVnd,
      form.ratioId,
      form.avgDonorGiftVnd,
      form.durationDays,
      form.sponsorCompanyName,
      resolvedOrigin,
    ]
  )
  const executivePitch = useMemo(() => buildCsrExecutivePitchMessage(executivePitchInput), [executivePitchInput])
  const publicAnnouncementPost = useMemo(
    () => buildCsrPublicAnnouncementPost(executivePitchInput),
    [executivePitchInput]
  )
  const csrCardInput: CsrBriefCardInput = useMemo(
    () => ({
      sectorId: form.sectorId,
      campaignTitle: form.campaignTitle,
      organizerName: form.organizerName,
      sponsorCompanyName: form.sponsorCompanyName,
      targetLocality: form.targetLocality,
      impactSummary: form.impactSummary,
      communityTargetVnd: form.communityTargetVnd,
      maxSponsorMatchVnd: form.maxSponsorMatchVnd,
      ratioId: form.ratioId,
      avgDonorGiftVnd: form.avgDonorGiftVnd,
      durationDays: form.durationDays,
    }),
    [
      form.sectorId,
      form.campaignTitle,
      form.organizerName,
      form.sponsorCompanyName,
      form.targetLocality,
      form.impactSummary,
      form.communityTargetVnd,
      form.maxSponsorMatchVnd,
      form.ratioId,
      form.avgDonorGiftVnd,
      form.durationDays,
    ]
  )
  // Browser-local Decree 13 PII scan across free-text proposal inputs only.
  // Explicitly excludes numeric VND/duration fields and the dedicated in-memory
  // corporate contact email/phone inputs in Fieldset C.
  const detectedPiiKinds = useMemo<PiiKind[]>(() => {
    const kinds = new Set<PiiKind>()
    for (const value of [
      form.campaignTitle,
      form.organizerName,
      form.targetLocality,
      form.impactSummary,
      form.sponsorCompanyName,
      form.contactName,
    ]) {
      for (const kind of detectTextPiiKinds(value)) {
        kinds.add(kind)
      }
    }
    return Array.from(kinds)
  }, [
    form.campaignTitle,
    form.organizerName,
    form.targetLocality,
    form.impactSummary,
    form.sponsorCompanyName,
    form.contactName,
  ])
  const scenarioHandoffInput = useMemo(
    () => ({
      sector: form.sectorId,
      cap: form.maxSponsorMatchVnd,
      goal: form.communityTargetVnd,
      ratio: form.ratioId,
      title: form.campaignTitle,
      days: form.durationDays,
    }),
    [
      form.sectorId,
      form.maxSponsorMatchVnd,
      form.communityTargetVnd,
      form.ratioId,
      form.campaignTitle,
      form.durationDays,
    ]
  )
  const pilotHref = useMemo(() => buildCsrPilotHref(scenarioHandoffInput), [scenarioHandoffInput])
  const shareScenarioHref = useMemo(() => buildCsrProposalHref(scenarioHandoffInput), [scenarioHandoffInput])
  const shareScenarioUrl = `${resolvedOrigin}${shareScenarioHref}`

  const { math, preset, ratioOption } = normalized

  function handleSelectSector(sectorId: CsrSectorPresetId) {
    const nextPreset = getCsrSectorPreset(sectorId)
    updateForm((prev) => ({
      ...prev,
      sectorId: nextPreset.id,
      campaignTitle: nextPreset.defaultCampaignTitle,
      targetLocality: nextPreset.defaultTargetLocality,
      impactSummary: nextPreset.defaultImpactSummary,
      communityTargetVnd: nextPreset.defaultCommunityTargetVnd,
      maxSponsorMatchVnd: nextPreset.defaultMaxSponsorMatchVnd,
      avgDonorGiftVnd: nextPreset.defaultAvgDonorGiftVnd,
      ratioId: nextPreset.defaultRatioId,
      durationDays: nextPreset.defaultDurationDays,
    }))
    setLiveNote(
      `Đã áp dụng mẫu lĩnh vực ${nextPreset.label}: mục tiêu cộng đồng ${formatBigIntVnd(nextPreset.defaultCommunityTargetVnd)}, trần đối ứng ${formatBigIntVnd(nextPreset.defaultMaxSponsorMatchVnd)}.`
    )
  }

  function handleRatioChange(ratioId: CsrRatioPresetId) {
    updateForm((prev) => ({ ...prev, ratioId }))
    setLiveNote(`Đã chuyển tỷ lệ đối ứng sang ${ratioId}.`)
  }

  function handleResetAll() {
    setCustomForm(createInitialState(form.sectorId))
    setLiveNote("Đã đặt lại toàn bộ thông tin đề xuất và xóa trắng thông tin liên hệ trong phiên.")
  }

  function announceLive(message: string) {
    setLiveNote((prev) => (prev === message ? `${message}\u00A0` : message))
  }

  function handleDownloadTextFile(content: string, filename: string, mimeType: string, label: string) {
    if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      announceLive("Trình duyệt hiện tại không hỗ trợ tải tệp trực tiếp.")
      return
    }
    const blob = new Blob(["\uFEFF", content], { type: mimeType })
    triggerBlobDownload(blob, filename)
    announceLive(`Đã tải xuống tệp ${label} (${filename}) ngay trên trình duyệt.`)
  }

  function handlePrint() {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
    }
  }

  const liveAnnouncement =
    liveNote ||
    `Cộng đồng mục tiêu ${formatBigIntVnd(math.communityTargetVnd)}, doanh nghiệp đối ứng ${math.ratioLabel} dự kiến ${formatBigIntVnd(math.actualMatchedVnd)} (trần ${formatBigIntVnd(math.maxSponsorMatchVnd)}), tổng tác động ${formatBigIntVnd(math.totalProjectedImpactVnd)}.`

  return (
    <div data-csr-proposal-tool className="space-y-8">
      {/* Centralized polite live region for screen-reader math & preset updates */}
      <p className="sr-only" aria-live="polite" aria-atomic="true" data-csr-live-region>
        {liveAnnouncement}
      </p>

      {/* Step 1: 3 Vietnamese CSR Sector Presets (hidden in print) */}
      <div className="min-w-0 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-h3 text-fg">1. Chọn kịch bản lĩnh vực CSR mẫu</h3>
          <InfoTip label="Giải thích cách dùng các kịch bản lĩnh vực CSR mẫu">
            Tải nhanh thông số chuẩn 1:1 theo từng lĩnh vực CSR Việt Nam — bạn có thể tùy chỉnh tự do mọi con số bên
            dưới.
          </InfoTip>
        </div>

        <div role="group" aria-label="Chọn lĩnh vực CSR mẫu" className="grid gap-3 md:grid-cols-3">
          {CSR_SECTOR_PRESETS.map((sector) => {
            const active = form.sectorId === sector.id
            return (
              <button
                key={sector.id}
                type="button"
                aria-pressed={active}
                data-sector-preset={sector.id}
                onClick={() => handleSelectSector(sector.id)}
                className={cn(
                  "flex min-h-11 min-w-0 cursor-pointer flex-col items-start gap-1 rounded border px-3.5 py-2.5 text-left transition-colors duration-150 motion-reduce:transition-none",
                  active
                    ? "border-primary bg-primary-soft text-fg"
                    : "border-border bg-surface text-fg hover:border-muted"
                )}
              >
                <span className={cn("text-sm font-semibold", active ? "text-primary" : "text-fg")}>{sector.label}</span>
                <span className="text-sm text-muted tabular-nums">
                  {sector.defaultRatioId} · {formatBigIntVnd(sector.defaultCommunityTargetVnd)} +{" "}
                  {formatBigIntVnd(sector.defaultMaxSponsorMatchVnd)}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Main 2-column workspace: Form (left, print:hidden) + Live 1-page A4 Preview (right, full width in print) */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left column: Browser-local Form */}
        <div className="min-w-0 lg:col-span-5 print:hidden">
          <form
            onSubmit={(event) => event.preventDefault()}
            aria-labelledby="csr-form-heading"
            className="space-y-6 card p-4 sm:p-6"
            data-csr-form
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-1.5">
                <h3 id="csr-form-heading" className="text-h3 text-fg">
                  2. Tùy chỉnh đề xuất
                </h3>
                <InfoTip label="Giải thích cơ chế tính toán VNĐ cục bộ">
                  Mọi con số được tính tức thì bằng số nguyên VNĐ chính xác ngay trên trình duyệt, không gửi về máy chủ.
                </InfoTip>
              </div>
              <Button variant="ghost" size="sm" onClick={handleResetAll} data-reset-proposal className="min-h-11">
                Đặt lại
              </Button>
            </div>

            {/* Fieldset A: Financial math & ratio */}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold text-fg">Bài toán đối ứng &amp; trần ngân sách</legend>

              <div className="min-w-0">
                <Label htmlFor="csr-community-target">Mục tiêu cộng đồng quyên góp (VNĐ)</Label>
                <Input
                  id="csr-community-target"
                  name="community_target_vnd"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={formatVndInputValue(form.communityTargetVnd)}
                  onChange={(event) => {
                    const next = parseLiveVndDigitsBigInt(event.target.value)
                    updateForm((prev) => ({ ...prev, communityTargetVnd: next }))
                    setLiveNote("")
                  }}
                  placeholder="VD: 100.000.000"
                  aria-describedby="csr-community-target-hint"
                />
                <p id="csr-community-target-hint" className="mt-1.5 text-sm text-muted tabular-nums">
                  Dự kiến ~{formatBigIntCount(math.estimatedDonors)} lượt ủng hộ (mức TB{" "}
                  {formatBigIntVnd(math.avgDonorGiftVnd)}/lượt).
                </p>
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Chọn nhanh mục tiêu cộng đồng">
                  {COMMUNITY_TARGET_QUICK_PRESETS.map((amount) => {
                    const active = form.communityTargetVnd === amount
                    return (
                      <button
                        key={amount.toString()}
                        type="button"
                        aria-pressed={active}
                        data-community-quick={amount.toString()}
                        onClick={() => {
                          updateForm((prev) => ({ ...prev, communityTargetVnd: amount }))
                          setLiveNote(`Mục tiêu cộng đồng: ${formatBigIntVnd(amount)}.`)
                        }}
                        className={cn(
                          "min-h-11 cursor-pointer rounded border px-3 py-1.5 text-sm font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                          active
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-border bg-surface text-fg hover:border-muted"
                        )}
                      >
                        {formatBigIntVnd(amount)}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Matching ratio radio group (3 exclusive choices -> native radio buttons per modern-web-guidance) */}
              <fieldset className="min-w-0 space-y-2">
                <legend className="text-sm font-medium text-fg">Tỷ lệ đối ứng doanh nghiệp</legend>
                <div className="space-y-2">
                  {CSR_RATIO_OPTIONS.map((option) => {
                    const checked = form.ratioId === option.id
                    const radioId = `csr-ratio-${option.id.replace(":", "-")}`
                    return (
                      <div
                        key={option.id}
                        data-ratio-option={option.id}
                        className={cn(
                          "flex min-h-11 items-center justify-between gap-2 rounded border px-3 py-2 transition-colors duration-150 motion-reduce:transition-none",
                          checked ? "border-primary bg-primary-soft" : "border-border bg-surface hover:border-muted"
                        )}
                      >
                        <label htmlFor={radioId} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                          <input
                            id={radioId}
                            type="radio"
                            name="csr_ratio"
                            value={option.id}
                            checked={checked}
                            onChange={() => handleRatioChange(option.id)}
                            className="size-4 shrink-0 accent-primary"
                          />
                          <span className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-fg">{option.label}</span>
                            <Badge tone={option.recommended ? "brand" : "neutral"} wrap>
                              {option.badge}
                            </Badge>
                          </span>
                        </label>
                        <InfoTip label={`Giải thích tỷ lệ đối ứng ${option.id}`}>{option.rationale}</InfoTip>
                      </div>
                    )
                  })}
                </div>
              </fieldset>

              <div className="min-w-0">
                <Label htmlFor="csr-match-cap">Trần ngân sách đối ứng tối đa của doanh nghiệp (VNĐ)</Label>
                <Input
                  id="csr-match-cap"
                  name="max_sponsor_match_vnd"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={formatVndInputValue(form.maxSponsorMatchVnd)}
                  onChange={(event) => {
                    const next = parseLiveVndDigitsBigInt(event.target.value)
                    updateForm((prev) => ({ ...prev, maxSponsorMatchVnd: next }))
                    setLiveNote("")
                  }}
                  placeholder="VD: 100.000.000"
                  aria-describedby="csr-match-cap-hint"
                />
                <p id="csr-match-cap-hint" className="mt-1.5 text-sm text-muted tabular-nums">
                  {math.cappedByMatchCap
                    ? `Đang áp dụng trần: phần đối ứng theo tỷ lệ ${math.ratioLabel} (${formatBigIntVnd(math.uncappedSponsorMatchVnd)}) được khóa an toàn tại ${formatBigIntVnd(math.actualMatchedVnd)}.`
                    : math.unusedMatchCapVnd > BigInt(0)
                      ? `Còn dư ${formatBigIntVnd(math.unusedMatchCapVnd)} trong trần cam kết (cần ${formatBigIntVnd(math.communityNeededForFullCapVnd)} từ cộng đồng để kích hoạt hết trần).`
                      : `Kích hoạt trọn vẹn 100% trần đối ứng ${formatBigIntVnd(math.maxSponsorMatchVnd)}.`}
                </p>
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Chọn nhanh trần ngân sách đối ứng">
                  {SPONSOR_CAP_QUICK_PRESETS.map((amount) => {
                    const active = form.maxSponsorMatchVnd === amount
                    return (
                      <button
                        key={amount.toString()}
                        type="button"
                        aria-pressed={active}
                        data-cap-quick={amount.toString()}
                        onClick={() => {
                          updateForm((prev) => ({ ...prev, maxSponsorMatchVnd: amount }))
                          setLiveNote(`Trần ngân sách đối ứng: ${formatBigIntVnd(amount)}.`)
                        }}
                        className={cn(
                          "min-h-11 cursor-pointer rounded border px-3 py-1.5 text-sm font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                          active
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-border bg-surface text-fg hover:border-muted"
                        )}
                      >
                        {formatBigIntVnd(amount)}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  htmlFor="csr-duration-days"
                  label="Thời gian vận động (ngày)"
                  info={`Khung đề xuất CSR từ ${MIN_CAMPAIGN_DURATION_DAYS} đến ${MAX_CAMPAIGN_DURATION_DAYS} ngày (tương thích trần 90 ngày tại Khoản 2 Điều 8 NĐ 93/2021 đối với tổ chức vận động khắc phục thiên tai, dịch bệnh, sự cố; các chiến dịch giáo dục, môi trường hoặc hỗ trợ bệnh hiểm nghèo không bị áp trần 90 ngày theo Nghị định 93).`}
                  infoId="csr-duration-hint"
                  infoLabel="Giải thích khung thời gian vận động và phạm vi mốc 90 ngày Nghị định 93"
                  className="min-w-0"
                >
                  <Input
                    id="csr-duration-days"
                    name="duration_days"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={String(form.durationDays)}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/[^0-9]/g, "")
                      if (!digits) return
                      const parsed = Number.parseInt(digits, 10)
                      if (Number.isFinite(parsed)) {
                        updateForm((prev) => ({
                          ...prev,
                          durationDays: clampDurationDays(parsed, prev.durationDays),
                        }))
                      }
                    }}
                  />
                </Field>

                <div className="min-w-0">
                  <p id="csr-avg-gift-label" className="mb-2 text-sm font-medium text-fg">
                    Mức ủng hộ TB ước tính
                  </p>
                  <div role="group" aria-labelledby="csr-avg-gift-label" className="flex flex-wrap gap-2">
                    {AVG_DONOR_GIFT_QUICK_PRESETS.map((gift) => {
                      const active = form.avgDonorGiftVnd === gift
                      return (
                        <button
                          key={gift.toString()}
                          type="button"
                          aria-pressed={active}
                          data-avg-gift={gift.toString()}
                          onClick={() => updateForm((prev) => ({ ...prev, avgDonorGiftVnd: gift }))}
                          className={cn(
                            "min-h-11 cursor-pointer rounded border px-2.5 py-1.5 text-sm font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                            active
                              ? "border-primary bg-primary-soft text-primary"
                              : "border-border bg-surface text-fg hover:border-muted"
                          )}
                        >
                          {formatBigIntVnd(gift)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            </fieldset>

            <Separator />

            {/* Fieldset B: Campaign info */}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold text-fg">Nội dung chiến dịch</legend>

              <div className="min-w-0">
                <Label htmlFor="csr-campaign-title">Tên chiến dịch</Label>
                <Input
                  id="csr-campaign-title"
                  name="campaign_title"
                  type="text"
                  maxLength={180}
                  value={form.campaignTitle}
                  onChange={(event) => updateForm((prev) => ({ ...prev, campaignTitle: event.target.value }))}
                  placeholder={preset.defaultCampaignTitle}
                />
              </div>

              <div className="min-w-0">
                <Label htmlFor="csr-organizer-name">Đơn vị tổ chức / Ban vận động</Label>
                <Input
                  id="csr-organizer-name"
                  name="organizer_name"
                  type="text"
                  maxLength={140}
                  autoComplete="organization"
                  value={form.organizerName}
                  onChange={(event) => updateForm((prev) => ({ ...prev, organizerName: event.target.value }))}
                  placeholder="VD: Quỹ Giáo dục Vùng cao / CLB Thiện nguyện Ánh Dương"
                />
              </div>

              <div className="min-w-0">
                <Label htmlFor="csr-target-locality">Địa bàn &amp; đối tượng thụ hưởng</Label>
                <Input
                  id="csr-target-locality"
                  name="target_locality"
                  type="text"
                  maxLength={180}
                  value={form.targetLocality}
                  onChange={(event) => updateForm((prev) => ({ ...prev, targetLocality: event.target.value }))}
                  placeholder={preset.defaultTargetLocality}
                />
              </div>

              <div className="min-w-0">
                <Label htmlFor="csr-impact-summary">Mục tiêu tác động cụ thể</Label>
                <Textarea
                  id="csr-impact-summary"
                  name="impact_summary"
                  maxLength={420}
                  value={form.impactSummary}
                  onChange={(event) => updateForm((prev) => ({ ...prev, impactSummary: event.target.value }))}
                  placeholder={preset.defaultImpactSummary}
                />
              </div>
            </fieldset>

            <Separator />

            {/* Fieldset C: Sponsor & Contact (Strictly in-memory only) */}
            <fieldset className="space-y-4" data-in-memory-contact-fieldset>
              <legend className="text-sm font-semibold text-fg">
                Doanh nghiệp mục tiêu &amp; Đầu mối liên hệ (chỉ trong phiên)
              </legend>

              <div
                className="flex items-center gap-2 rounded-md bg-surface px-3 py-2 text-sm text-muted"
                role="note"
                data-privacy-notice
              >
                <LockIcon width={16} height={16} className="shrink-0 text-primary" />
                <span className="min-w-0">Chỉ lưu tạm trong phiên (không ghi vào localStorage).</span>
                <InfoTip label="Chi tiết bảo vệ dữ liệu doanh nghiệp và đầu mối liên hệ">{CSR_PRIVACY_NOTICE}</InfoTip>
              </div>

              <div className="min-w-0">
                <Label htmlFor="csr-sponsor-company">Tên doanh nghiệp mục tiêu (tùy chọn)</Label>
                <Input
                  id="csr-sponsor-company"
                  name="sponsor_company_name"
                  type="text"
                  maxLength={140}
                  autoComplete="organization"
                  value={form.sponsorCompanyName}
                  onChange={(event) => updateForm((prev) => ({ ...prev, sponsorCompanyName: event.target.value }))}
                  placeholder="VD: Công ty Cổ phần Xanh Việt"
                />
              </div>

              <div className="min-w-0">
                <Label htmlFor="csr-contact-name">Họ tên đầu mối ban tổ chức</Label>
                <Input
                  id="csr-contact-name"
                  name="contact_name"
                  type="text"
                  maxLength={120}
                  autoComplete="name"
                  value={form.contactName}
                  onChange={(event) => updateForm((prev) => ({ ...prev, contactName: event.target.value }))}
                  placeholder="VD: Nguyễn Minh Anh — Phụ trách Đối ngoại"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <Label htmlFor="csr-contact-email">Email liên hệ</Label>
                  <Input
                    id="csr-contact-email"
                    name="contact_email"
                    type="email"
                    maxLength={140}
                    autoComplete="email"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={form.contactEmail}
                    onChange={(event) => updateForm((prev) => ({ ...prev, contactEmail: event.target.value }))}
                    placeholder="csr@tochuc.vn"
                  />
                </div>

                <div className="min-w-0">
                  <Label htmlFor="csr-contact-phone">Số điện thoại / Zalo</Label>
                  <Input
                    id="csr-contact-phone"
                    name="contact_phone"
                    type="tel"
                    inputMode="tel"
                    maxLength={40}
                    autoComplete="tel"
                    value={form.contactPhone}
                    onChange={(event) => updateForm((prev) => ({ ...prev, contactPhone: event.target.value }))}
                    placeholder="0901 234 567"
                  />
                </div>
              </div>
            </fieldset>
          </form>
        </div>

        {/* Right column: Action toolbar + Live 1-Page A4 Proposal Preview + Plain-text Copy Tabs */}
        <div className="min-w-0 space-y-6 lg:col-span-7 print:col-span-12 print:space-y-0">
          {/* Always-mounted polite Decree 13 PII warning + Action bar (hidden when printing; strictly 1 .btn-primary in this region) */}
          <div className="print:hidden">
            <div role="status" aria-live="polite" data-csr-pii-status>
              {detectedPiiKinds.length > 0 && (
                <Callout
                  id="csr-pii-warning"
                  tone="warning"
                  title={`Lưu ý bảo vệ dữ liệu cá nhân: ${formatPiiKindLabels(detectedPiiKinds)}`}
                  data-public-pii-warning="true"
                  className="mb-4 text-sm"
                >
                  <p className="max-w-[68ch]">
                    Nội dung tên chiến dịch, đơn vị tổ chức, địa bàn và mô tả tác động sẽ xuất hiện trên bản đề xuất A4,
                    tin nhắn Zalo/Email và tệp tải xuống. Để bảo vệ quyền riêng tư theo Nghị định 13/2023/NĐ-CP, hãy xóa
                    SĐT, số tài khoản, CCCD/CMND hoặc email cá nhân không cần thiết khỏi các ô nội dung trước khi sao
                    chép, tải tệp hoặc in (dùng riêng các ô Email/SĐT đầu mối khi cần). Bạn vẫn có thể sao chép, tải tệp
                    hoặc in nếu chắc chắn muốn giữ nguyên.
                  </p>
                </Callout>
              )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <h3 className="text-h3 text-fg">3. Xem trước đề xuất 1 trang A4</h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex max-w-full items-center gap-1 print:hidden" data-csr-executive-pitch>
                  <CopyButton
                    value={executivePitch}
                    label={CSR_EXECUTIVE_PITCH_COPY_LABEL}
                    name="bản tóm tắt 6 dòng gửi Sếp và Ban CSR (thanh công cụ)"
                    toastLabel={CSR_EXECUTIVE_PITCH_TOAST_LABEL}
                    className="min-h-11 min-w-0 shrink print:hidden"
                  />
                  <InfoTip label="Giải thích nội dung tin nhắn tóm tắt gửi Sếp và Ban CSR">
                    Tóm tắt 6 dòng gồm tỷ lệ đối ứng, trần ngân sách VNĐ, sổ cái 0% phí và liên kết kịch bản không chứa
                    dữ liệu cá nhân, sẵn sàng gửi nhanh qua Zalo hoặc Email.
                  </InfoTip>
                </div>
                <div className="inline-flex items-center gap-1" data-csr-share-scenario>
                  <CopyButton
                    value={shareScenarioUrl}
                    label="Sao chép link kịch bản"
                    name="liên kết kịch bản đối ứng CSR"
                    className="min-h-11"
                  />
                  <InfoTip label="Giải thích quyền riêng tư khi sao chép link kịch bản CSR">
                    Liên kết chỉ lưu lĩnh vực, ngân sách dương, tỷ lệ, số ngày và tên chiến dịch đã lọc email/SĐT (tối
                    đa 120 ký tự) — không bao giờ đưa các ô tên doanh nghiệp, đơn vị hay thông tin liên hệ vào URL
                    (tránh ghi tên cá nhân vào tên chiến dịch).
                  </InfoTip>
                </div>
                <CopyButton value={outreachPitch} label="Sao chép Zalo / Email" name="tin nhắn ngỏ lời Zalo và Email" />
                <CopyButton value={a4ProposalText} label="Sao chép đề xuất A4" name="toàn bộ đề xuất CSR 1 trang A4" />
                <CsrCardExportButton input={csrCardInput} />
                <Button variant="primary" onClick={handlePrint} data-print-proposal>
                  <PrinterIcon width={20} height={20} />
                  In / Lưu PDF A4
                </Button>
              </div>
            </div>
          </div>

          {/* Live 1-Page A4 Proposal Sheet (printable A4 target) */}
          <article
            aria-label="Bản xem trước đề xuất hợp tác tài trợ đối ứng CSR 1 trang A4"
            data-a4-proposal-preview
            className="space-y-6 card p-4 sm:p-6 print:border-0 print:p-0"
          >
            {/* A4 Sheet Header */}
            <header className="space-y-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge tone="brand" wrap icon={<SparkIcon width={14} height={14} />}>
                    Đề xuất tài trợ đối ứng CSR {math.ratioLabel}
                  </Badge>
                  <Badge tone="neutral" wrap>
                    {preset.shortLabel}
                  </Badge>
                </div>
                <span className="text-sm text-muted tabular-nums">Dự kiến {normalized.durationDays} ngày</span>
              </div>

              <h4 className="text-h2 text-fg" data-preview-title>
                {normalized.campaignTitle}
              </h4>

              <dl className="grid gap-3 rounded-md bg-surface p-4 text-sm sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="font-medium text-muted">Kính gửi</dt>
                  <dd className="mt-0.5 font-semibold text-fg" data-preview-sponsor>
                    Ban Lãnh đạo &amp; Bộ phận CSR — {normalized.sponsorCompanyName}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="font-medium text-muted">Đơn vị đề xuất</dt>
                  <dd className="mt-0.5 font-semibold text-fg" data-preview-organizer>
                    {normalized.organizerName}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="font-medium text-muted">Địa bàn thụ hưởng</dt>
                  <dd className="mt-0.5 text-fg">{normalized.targetLocality}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="font-medium text-muted">Trọng tâm ESG</dt>
                  <dd className="mt-0.5 text-fg">{preset.esgFocus}</dd>
                </div>
              </dl>

              <p className="max-w-[68ch] text-base text-fg">{normalized.impactSummary}</p>
            </header>

            <Separator />

            {/* Financial Math Breakdown (exact BigInt VND, tabular-nums) */}
            <section aria-labelledby="a4-math-heading" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <h4 id="a4-math-heading" className="text-h3 text-fg">
                    Cấu trúc tài trợ đối ứng ({math.ratioLabel}) &amp; Tác động dự kiến
                  </h4>
                  <InfoTip label="Giải thích cơ sở khoa học của tỷ lệ đối ứng đang chọn">
                    {ratioOption.rationale}
                  </InfoTip>
                </div>
                <span className="text-sm font-semibold text-primary tabular-nums" data-preview-multiplier>
                  Hệ số tác động: {math.effectiveMultiplierLabel}
                </span>
              </div>

              <dl className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0 rounded-md bg-surface p-4">
                  <dt className="text-sm font-medium text-muted">Cộng đồng mục tiêu</dt>
                  <dd data-preview-community className="mt-2 text-h3 font-bold text-fg tabular-nums">
                    {formatBigIntVnd(math.communityTargetVnd)}
                  </dd>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-muted tabular-nums">
                    <UsersIcon width={16} height={16} className="shrink-0 text-primary" />
                    <span>~{formatBigIntCount(math.estimatedDonors)} lượt ủng hộ</span>
                  </p>
                </div>

                <div className="min-w-0 rounded-md bg-surface p-4">
                  <dt className="text-sm font-medium text-muted">Doanh nghiệp đối ứng ({math.ratioLabel})</dt>
                  <dd data-preview-matched className="mt-2 text-h3 font-bold text-fg tabular-nums">
                    {formatBigIntVnd(math.actualMatchedVnd)}
                  </dd>
                  <p className="mt-1 text-sm text-muted tabular-nums" data-preview-cap-status>
                    Trần tối đa: {formatBigIntVnd(math.maxSponsorMatchVnd)}
                    {math.cappedByMatchCap ? " (đã chạm trần)" : ""}
                  </p>
                </div>

                <div className="min-w-0 rounded-md bg-primary-soft p-4 sm:col-span-2">
                  <dt className="text-sm font-medium text-primary">Tổng tác động dự kiến</dt>
                  <dd data-preview-total className="mt-2 text-h2 font-bold text-primary tabular-nums sm:text-figure">
                    {formatBigIntVnd(math.totalProjectedImpactVnd)}
                  </dd>
                  <p className="mt-1 text-sm text-fg tabular-nums">
                    Mỗi {formatBigIntVnd(math.singleDonorExample.donationVnd)} →{" "}
                    {formatBigIntVnd(math.singleDonorExample.totalImpactVnd)}
                  </p>
                </div>
              </dl>

              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium text-fg tabular-nums">
                    {math.communitySharePercent}% Cộng đồng ({formatBigIntVnd(math.communityTargetVnd)})
                  </span>
                  <span className="font-medium text-primary tabular-nums">
                    {math.sponsorSharePercent}% Doanh nghiệp đối ứng ({formatBigIntVnd(math.actualMatchedVnd)})
                  </span>
                </div>
                <Progress
                  value={math.communitySharePercent}
                  max={100}
                  size="lg"
                  track="border"
                  tone="primary"
                  aria-label={`Tỷ trọng nguồn lực: ${math.communitySharePercent}% cộng đồng và ${math.sponsorSharePercent}% doanh nghiệp đối ứng`}
                />
              </div>

              <CitEligibilityNote />
            </section>

            <Separator />

            {/* Zero-Custody & Decree 93/2021 Guarantees */}
            <section aria-labelledby="a4-governance-heading" className="space-y-3" data-preview-zero-custody>
              <div className="flex items-center gap-2 text-primary">
                <ShieldIcon width={20} height={20} />
                <h4 id="a4-governance-heading" className="text-h3 text-fg">
                  {CSR_ZERO_CUSTODY_TITLE}
                </h4>
              </div>
              <p className="max-w-[68ch] text-sm text-fg">{CSR_ZERO_CUSTODY_DISCLOSURE}</p>
            </section>

            <Separator />

            {/* Brand Visibility & Impact Report Deliverables */}
            <section aria-labelledby="a4-deliverables-heading" className="space-y-3">
              <div className="flex items-center gap-2 text-primary">
                <LedgerIcon width={20} height={20} />
                <h4 id="a4-deliverables-heading" className="text-h3 text-fg">
                  Quyền lợi đồng hành &amp; Hồ sơ báo cáo tác động ESG
                </h4>
              </div>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-fg">
                {preset.impactDeliverables.map((item) => (
                  <li key={item} className="max-w-[68ch]">
                    {item}
                  </li>
                ))}
              </ol>
            </section>

            <Separator />

            {/* Organizer Contact Block */}
            <section aria-labelledby="a4-contact-heading" className="space-y-2" data-preview-contact>
              <h4 id="a4-contact-heading" className="text-h3 text-fg">
                Thông tin đầu mối liên hệ
              </h4>
              <div className="grid gap-2 rounded-md bg-surface p-4 text-sm sm:grid-cols-2">
                <p className="min-w-0 text-fg">
                  <span className="font-medium text-muted">Đơn vị tổ chức: </span>
                  {normalized.organizerName}
                </p>
                <p className="min-w-0 text-fg">
                  <span className="font-medium text-muted">Người liên hệ: </span>
                  {normalized.contactName ?? "[Họ tên đầu mối ban tổ chức]"}
                </p>
                <p className="min-w-0 text-fg">
                  <span className="font-medium text-muted">Email: </span>
                  {normalized.contactEmail ?? "[Email đầu mối]"}
                </p>
                <p className="min-w-0 text-fg">
                  <span className="font-medium text-muted">Điện thoại / Zalo: </span>
                  {normalized.contactPhone ?? "[Số điện thoại / Zalo]"}
                </p>
              </div>
            </section>

            {/* Calm Non-Binding Disclaimer inside A4 sheet (also prints cleanly) */}
            <Callout tone="neutral" data-non-binding-disclaimer>
              <div className="flex flex-wrap items-center gap-1.5 text-sm text-fg">
                <span className="font-semibold">Lưu ý pháp lý:</span>
                <span className="text-muted">Tài liệu tham khảo, KHÔNG phải hợp đồng cam kết pháp lý ràng buộc.</span>
                <InfoTip label="Xem đầy đủ lưu ý pháp lý về đề xuất không ràng buộc">
                  {CSR_NON_BINDING_DISCLAIMER}
                </InfoTip>
              </div>
              <p className="hidden max-w-[68ch] text-sm text-fg print:block">{CSR_NON_BINDING_DISCLAIMER}</p>
            </Callout>
          </article>

          {/* Zero-PII scenario handoff back to /doanh-nghiep#dang-ky (hidden in print) */}
          <div
            data-csr-pilot-handoff
            className="flex flex-col gap-3 rounded-md bg-surface p-4 sm:flex-row sm:items-center sm:justify-between print:hidden"
          >
            <p className="max-w-[54ch] text-sm text-fg">
              Đã chốt khung ngân sách? Chuyển thông số kịch bản (không kèm dữ liệu liên hệ cá nhân) sang biểu mẫu đăng
              ký thí điểm để đội ngũ Give.vn hỗ trợ kết nối.
            </p>
            <ButtonLink href={pilotHref} variant="secondary" data-csr-pilot-cta className="shrink-0 max-sm:w-full">
              Gửi kịch bản này để đăng ký thí điểm CSR →
            </ButtonLink>
          </div>

          {/* Plain-text Copyable Outputs (Zalo/Email Pitch & Full A4 Markdown) — hidden in print */}
          <div className="min-w-0 space-y-4 print:hidden" data-export-tabs-section>
            <h3 className="text-h3 text-fg">Bản văn bản thuần sẵn sàng sao chép</h3>
            <ClientTabs defaultValue="pitch">
              <ClientTabsList aria-label="Chọn định dạng văn bản sao chép">
                <ClientTabsTrigger value="pitch" data-export-tab="pitch">
                  Tin nhắn ngỏ lời Zalo / Email
                </ClientTabsTrigger>
                <ClientTabsTrigger value="executive" data-export-tab="executive">
                  Tóm tắt gửi Sếp / Ban CSR (6 dòng)
                </ClientTabsTrigger>
                <ClientTabsTrigger value="announcement" data-export-tab="announcement">
                  Bài đăng LinkedIn / Fanpage
                </ClientTabsTrigger>
                <ClientTabsTrigger value="dossier" data-export-tab="dossier">
                  Văn bản Đề xuất A4 (Markdown)
                </ClientTabsTrigger>
              </ClientTabsList>

              <ClientTabsContent
                value="pitch"
                forceMount
                className="data-[state=inactive]:hidden"
                data-export-panel="pitch"
              >
                <div className="card p-4 sm:p-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-1.5 text-sm text-muted">
                      <span>Mẫu lời ngỏ Zalo / Email</span>
                      <InfoTip label="Giải thích nội dung mẫu lời ngỏ Zalo và Email">
                        Ngắn gọn, đầy đủ số liệu đối ứng và cam kết không giữ tiền — sẵn sàng dán trực tiếp vào Zalo
                        hoặc Email.
                      </InfoTip>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() =>
                          handleDownloadTextFile(
                            outreachPitch,
                            "give-loi-ngo-csr.txt",
                            "text/plain;charset=utf-8",
                            "lời ngỏ Zalo / Email"
                          )
                        }
                        data-download-pitch-txt
                        className="min-h-11"
                      >
                        <DownloadIcon width={20} height={20} />
                        Tải file .txt
                      </Button>
                      <CopyButton
                        value={outreachPitch}
                        label="Sao chép lời ngỏ"
                        name="lời ngỏ Zalo và Email"
                        className="min-h-11"
                      />
                    </div>
                  </div>
                  <pre
                    data-pitch-preview
                    className="mt-4 overflow-x-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg sm:p-6"
                  >
                    {outreachPitch}
                  </pre>
                </div>
              </ClientTabsContent>

              <ClientTabsContent
                value="executive"
                forceMount
                className="data-[state=inactive]:hidden"
                data-export-panel="executive"
              >
                <div className="card p-4 sm:p-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-1.5 text-sm text-muted">
                      <span>Bản tóm tắt 6 dòng gửi Sếp / Ban CSR</span>
                      <InfoTip label="Giải thích bản tóm tắt 6 dòng gửi Sếp và Ban CSR">
                        Dành cho nhân sự hoặc ban tổ chức chuyển tiếp nhanh qua Zalo/Email trong 5 giây, đã lọc tự động
                        dữ liệu cá nhân theo Nghị định 13 và đính kèm liên kết kịch bản số liệu.
                      </InfoTip>
                    </div>
                    <CopyButton
                      value={executivePitch}
                      label="Sao chép bản 6 dòng"
                      name="bản tóm tắt 6 dòng gửi Sếp và Ban CSR (bản xem trước)"
                      toastLabel={CSR_EXECUTIVE_PITCH_TOAST_LABEL}
                      className="min-h-11 print:hidden"
                    />
                  </div>
                  <pre
                    data-executive-pitch-preview
                    className="mt-4 overflow-x-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg sm:p-6"
                  >
                    {executivePitch}
                  </pre>
                </div>
              </ClientTabsContent>

              <ClientTabsContent
                value="announcement"
                forceMount
                className="data-[state=inactive]:hidden"
                data-export-panel="announcement"
              >
                <div className="card p-4 sm:p-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
                      <span>Bài đăng công bố đồng hành CSR</span>
                      <InfoTip label="Giải thích nội dung bài đăng công bố đồng hành CSR trên LinkedIn và Fanpage">
                        Chỉ đăng trên trang LinkedIn hoặc Facebook Fanpage sau khi doanh nghiệp đã xác nhận tài trợ đối
                        ứng bằng văn bản; nội dung đã lọc tự động dữ liệu cá nhân theo Nghị định 13 và đính kèm liên kết
                        kịch bản minh bạch.
                      </InfoTip>
                    </div>
                    <CopyButton
                      value={publicAnnouncementPost}
                      label={CSR_PUBLIC_ANNOUNCEMENT_COPY_LABEL}
                      name="bài đăng công bố đồng hành CSR cho LinkedIn và Fanpage"
                      toastLabel={CSR_PUBLIC_ANNOUNCEMENT_TOAST_LABEL}
                      className="min-h-11 print:hidden"
                    />
                  </div>
                  <pre
                    data-public-announcement-preview
                    className="mt-4 overflow-x-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg sm:p-6"
                  >
                    {publicAnnouncementPost}
                  </pre>
                </div>
              </ClientTabsContent>

              <ClientTabsContent
                value="dossier"
                forceMount
                className="data-[state=inactive]:hidden"
                data-export-panel="dossier"
              >
                <div className="card p-4 sm:p-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-1.5 text-sm text-muted">
                      <span>Văn bản A4 chuẩn Markdown</span>
                      <InfoTip label="Giải thích nội dung văn bản đề xuất A4 Markdown">
                        Đầy đủ cấu trúc 1 trang A4 chuẩn Markdown — dùng để gửi tệp đính kèm hoặc đưa vào hồ sơ mời tài
                        trợ.
                      </InfoTip>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        onClick={() =>
                          handleDownloadTextFile(
                            a4ProposalText,
                            "give-de-xuat-csr-a4.md",
                            "text/markdown;charset=utf-8",
                            "đề xuất CSR A4 Markdown"
                          )
                        }
                        data-download-dossier-md
                        className="min-h-11"
                      >
                        <DownloadIcon width={20} height={20} />
                        Tải file .md
                      </Button>
                      <CopyButton
                        value={a4ProposalText}
                        label="Sao chép toàn bộ A4"
                        name="toàn bộ văn bản đề xuất A4"
                        className="min-h-11"
                      />
                    </div>
                  </div>
                  <pre
                    data-dossier-preview
                    className="mt-4 overflow-x-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg sm:p-6"
                  >
                    {a4ProposalText}
                  </pre>
                </div>
              </ClientTabsContent>
            </ClientTabs>
          </div>
        </div>
      </div>
    </div>
  )
}
