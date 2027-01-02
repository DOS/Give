"use client"

import { type MouseEvent, useMemo, useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { CheckIcon, DownloadIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Input } from "@/components/ui/Input"
import { Progress } from "@/components/ui/Progress"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/Table"
import { triggerBlobDownload } from "@/lib/client-download"
import {
  buildCrowdfundingCsv,
  buildCrowdfundingCsvFilename,
  calculateCrowdfundingBudget,
  calculateLaunchReadiness,
  CROWDFUNDING_PROJECT_PRESETS,
  type CrowdfundingCalculatorInput,
  type CrowdfundingProjectPresetId,
  DEFAULT_LAUNCH_READINESS_AVG_PLEDGE_VND,
  DEFAULT_LAUNCH_READINESS_CONVERSION_PERCENT,
  DEFAULT_LAUNCH_READINESS_WAITLIST_SIZE,
  formatGroupedInteger,
  getShippingPreset,
  INTL_PLATFORM_FEE_PERCENT,
  type LaunchReadinessTone,
  MAX_CONTINGENCY_PERCENT,
  MAX_FIXED_COST_VND,
  MAX_INTL_CARD_FX_PERCENT,
  MAX_LAUNCH_READINESS_AVG_PLEDGE_VND,
  MAX_LAUNCH_READINESS_CONVERSION_PERCENT,
  MAX_LAUNCH_READINESS_WAITLIST_SIZE,
  MAX_MARKETING_PERCENT,
  MAX_MOQ,
  MAX_PACKAGING_COST_VND,
  MAX_PROJECT_LABEL_LENGTH,
  MAX_SAFE_CALC_VND,
  MAX_SHIPPING_RATE_VND,
  MAX_TAX_PROVISION_PERCENT,
  MAX_UNIT_COST_VND,
  MIN_INTL_CARD_FX_PERCENT,
  MIN_LAUNCH_READINESS_CONVERSION_PERCENT,
  parsePercentInput,
  parseWholeNumberInput,
  sanitizeProjectLabel,
  SHIPPING_PRESETS,
  type ShippingPresetId,
  stageCrowdfundingLaunchDraft,
  STEP_LAUNCH_READINESS_CONVERSION_PERCENT,
} from "@/lib/crowdfunding-calculator"
import { formatVnd } from "@/lib/format"
import {
  getFoundingCreatorVertical,
  parseOptionalFoundingCreatorVertical,
  type FoundingCreatorVerticalSlug,
} from "@/lib/founding-creator-verticals"
import { cn } from "@/lib/utils"

import { CrowdfundingReadinessPanel } from "./CrowdfundingReadinessPanel"
import { CrowdfundingTierPlannerPanel } from "./CrowdfundingTierPlannerPanel"

type NumericFieldKey =
  | "moq"
  | "unitProductionCostVnd"
  | "packagingCostVnd"
  | "fixedSetupCostVnd"
  | "innerCityShippingVnd"
  | "interProvinceShippingVnd"
  | "innerCitySharePercent"
  | "contingencyPercent"
  | "marketingSamplePercent"
  | "taxProvisionPercent"

interface FieldDraftStrings {
  moq: string
  unitProductionCostVnd: string
  packagingCostVnd: string
  fixedSetupCostVnd: string
  innerCityShippingVnd: string
  interProvinceShippingVnd: string
  innerCitySharePercent: string
  contingencyPercent: string
  marketingSamplePercent: string
  taxProvisionPercent: string
}

type FieldErrors = Partial<Record<NumericFieldKey, string>>
type ReadinessFieldKey = "goalVnd" | "avgPledgeVnd" | "waitlistSize"
type ReadinessFieldErrors = Partial<Record<ReadinessFieldKey, string>>

const FIELD_DOM_IDS: Record<NumericFieldKey, string> = {
  moq: "cf-moq",
  unitProductionCostVnd: "cf-unit-cost",
  packagingCostVnd: "cf-packaging-cost",
  fixedSetupCostVnd: "cf-fixed-cost",
  innerCityShippingVnd: "cf-ship-inner",
  interProvinceShippingVnd: "cf-ship-inter",
  innerCitySharePercent: "cf-inner-share",
  contingencyPercent: "cf-contingency-pct",
  marketingSamplePercent: "cf-marketing-pct",
  taxProvisionPercent: "cf-tax-pct",
}

const READINESS_FIELD_DOM_IDS: Record<ReadinessFieldKey, string> = {
  goalVnd: "cf-readiness-goal",
  avgPledgeVnd: "cf-readiness-avg-pledge",
  waitlistSize: "cf-readiness-waitlist",
}

const READINESS_PROGRESS_TONE: Record<LaunchReadinessTone, "danger" | "warning" | "primary"> = {
  danger: "danger",
  warning: "warning",
  brand: "primary",
}

function formatViDecimal1(value: number): string {
  return value.toFixed(1).replace(".", ",")
}

const INTL_CARD_FX_OPTIONS: readonly number[] = [3, 4, 5]

function inputToDraftStrings(input: CrowdfundingCalculatorInput): FieldDraftStrings {
  return {
    moq: formatGroupedInteger(input.moq),
    unitProductionCostVnd: formatGroupedInteger(input.unitProductionCostVnd),
    packagingCostVnd: formatGroupedInteger(input.packagingCostVnd),
    fixedSetupCostVnd: formatGroupedInteger(input.fixedSetupCostVnd),
    innerCityShippingVnd: formatGroupedInteger(input.innerCityShippingVnd),
    interProvinceShippingVnd: formatGroupedInteger(input.interProvinceShippingVnd),
    innerCitySharePercent: String(input.innerCitySharePercent),
    contingencyPercent: String(input.contingencyPercent),
    marketingSamplePercent: String(input.marketingSamplePercent),
    taxProvisionPercent: String(input.taxProvisionPercent),
  }
}

export interface CrowdfundingCalculatorClientProps {
  readonly initialVertical?: FoundingCreatorVerticalSlug | null
}

export function CrowdfundingCalculatorClient({ initialVertical = null }: CrowdfundingCalculatorClientProps) {
  const validatedVertical = parseOptionalFoundingCreatorVertical(initialVertical)
  const initialVerticalConfig = validatedVertical ? getFoundingCreatorVertical(validatedVertical) : null
  const initialPreset =
    (initialVerticalConfig
      ? CROWDFUNDING_PROJECT_PRESETS.find((item) => item.id === initialVerticalConfig.calculatorPresetId)
      : undefined) ?? CROWDFUNDING_PROJECT_PRESETS[0]
  const initialCalcInput = initialPreset.input
  const initialAvgPledgeVnd =
    initialVerticalConfig?.calculatorDefaults.avgPledgeVnd ?? DEFAULT_LAUNCH_READINESS_AVG_PLEDGE_VND

  const [activePresetId, setActivePresetId] = useState<CrowdfundingProjectPresetId | null>(initialPreset.id)
  const [lastPresetId, setLastPresetId] = useState<CrowdfundingProjectPresetId>(initialPreset.id)
  const [showVerticalBanner, setShowVerticalBanner] = useState<boolean>(initialVerticalConfig !== null)
  const [calcInput, setCalcInput] = useState<CrowdfundingCalculatorInput>(initialCalcInput)
  const [drafts, setDrafts] = useState<FieldDraftStrings>(() => inputToDraftStrings(initialCalcInput))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [readinessGoalOverrideVnd, setReadinessGoalOverrideVnd] = useState<number | null>(null)
  const [readinessGoalDraft, setReadinessGoalDraft] = useState<string | null>(null)
  const [readinessAvgPledgeVnd, setReadinessAvgPledgeVnd] = useState<number>(initialAvgPledgeVnd)
  const [readinessAvgPledgeDraft, setReadinessAvgPledgeDraft] = useState<string>(() =>
    formatGroupedInteger(initialAvgPledgeVnd)
  )
  const [readinessWaitlistSize, setReadinessWaitlistSize] = useState<number>(DEFAULT_LAUNCH_READINESS_WAITLIST_SIZE)
  const [readinessWaitlistDraft, setReadinessWaitlistDraft] = useState<string>(() =>
    formatGroupedInteger(DEFAULT_LAUNCH_READINESS_WAITLIST_SIZE)
  )
  const [readinessConversionPercent, setReadinessConversionPercent] = useState<number>(
    DEFAULT_LAUNCH_READINESS_CONVERSION_PERCENT
  )
  const [readinessErrors, setReadinessErrors] = useState<ReadinessFieldErrors>({})
  const [statusMessage, setStatusMessage] = useState<string>("")
  const [statusIsError, setStatusIsError] = useState<boolean>(false)

  const result = useMemo(() => calculateCrowdfundingBudget(calcInput), [calcInput])
  const effectiveReadinessGoalVnd = readinessGoalOverrideVnd ?? result.minimumGoalVnd
  const readinessResult = useMemo(
    () =>
      calculateLaunchReadiness({
        goalVnd: effectiveReadinessGoalVnd,
        avgPledgeVnd: readinessAvgPledgeVnd,
        waitlistSize: readinessWaitlistSize,
        conversionRatePercent: readinessConversionPercent,
      }),
    [effectiveReadinessGoalVnd, readinessAvgPledgeVnd, readinessWaitlistSize, readinessConversionPercent]
  )
  const selectedShippingPreset = getShippingPreset(calcInput.shippingPresetId)
  const firstErrorKey = (Object.keys(FIELD_DOM_IDS) as NumericFieldKey[]).find((key) => Boolean(errors[key]))
  const firstReadinessErrorKey = (Object.keys(READINESS_FIELD_DOM_IDS) as ReadinessFieldKey[]).find((key) =>
    Boolean(readinessErrors[key])
  )

  const focusFirstInvalidDomId = (domId: string) => {
    setStatusIsError(true)
    setStatusMessage("Vui lòng sửa các ô đang báo lỗi trước khi xuất file hoặc mở bản nháp.")
    if (typeof document !== "undefined") {
      document.getElementById(domId)?.focus()
    }
  }

  const focusFirstInvalidField = (key: NumericFieldKey) => focusFirstInvalidDomId(FIELD_DOM_IDS[key])

  const applyPreset = (presetId: CrowdfundingProjectPresetId) => {
    const preset = CROWDFUNDING_PROJECT_PRESETS.find((item) => item.id === presetId)
    if (!preset) return
    setShowVerticalBanner(false)
    setActivePresetId(preset.id)
    setLastPresetId(preset.id)
    setCalcInput(preset.input)
    setDrafts(inputToDraftStrings(preset.input))
    setErrors({})
    setReadinessGoalOverrideVnd(null)
    setReadinessGoalDraft(null)
    const shouldResetVerticalAvgPledge =
      initialVerticalConfig !== null &&
      initialAvgPledgeVnd !== DEFAULT_LAUNCH_READINESS_AVG_PLEDGE_VND &&
      readinessAvgPledgeVnd === initialAvgPledgeVnd
    if (shouldResetVerticalAvgPledge) {
      setReadinessAvgPledgeVnd(DEFAULT_LAUNCH_READINESS_AVG_PLEDGE_VND)
      setReadinessAvgPledgeDraft(formatGroupedInteger(DEFAULT_LAUNCH_READINESS_AVG_PLEDGE_VND))
    }
    setReadinessErrors((prev) => {
      if (!prev.goalVnd && !(shouldResetVerticalAvgPledge && prev.avgPledgeVnd)) return prev
      const next = { ...prev }
      delete next.goalVnd
      if (shouldResetVerticalAvgPledge) {
        delete next.avgPledgeVnd
      }
      return next
    })
    setStatusIsError(false)
    setStatusMessage(`Đã nạp mẫu "${preset.label}".`)
  }

  const resetDefaults = () => {
    const preset = CROWDFUNDING_PROJECT_PRESETS[0]
    setShowVerticalBanner(false)
    setActivePresetId(preset.id)
    setLastPresetId(preset.id)
    setCalcInput(preset.input)
    setDrafts(inputToDraftStrings(preset.input))
    setErrors({})
    setReadinessGoalOverrideVnd(null)
    setReadinessGoalDraft(null)
    setReadinessAvgPledgeVnd(DEFAULT_LAUNCH_READINESS_AVG_PLEDGE_VND)
    setReadinessAvgPledgeDraft(formatGroupedInteger(DEFAULT_LAUNCH_READINESS_AVG_PLEDGE_VND))
    setReadinessWaitlistSize(DEFAULT_LAUNCH_READINESS_WAITLIST_SIZE)
    setReadinessWaitlistDraft(formatGroupedInteger(DEFAULT_LAUNCH_READINESS_WAITLIST_SIZE))
    setReadinessConversionPercent(DEFAULT_LAUNCH_READINESS_CONVERSION_PERCENT)
    setReadinessErrors({})
    setStatusIsError(false)
    setStatusMessage("Đã khôi phục thông số mẫu mặc định.")
  }

  const clearReadinessError = (key: ReadinessFieldKey) => {
    setReadinessErrors((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const handleReadinessGoalChange = (raw: string) => {
    setReadinessGoalDraft(raw)
    const parsed = parseWholeNumberInput(raw, MAX_SAFE_CALC_VND)
    if (parsed !== null) {
      setReadinessGoalOverrideVnd(parsed)
      clearReadinessError("goalVnd")
    }
  }

  const handleReadinessGoalBlur = () => {
    if (readinessGoalDraft === null) {
      return
    }
    const parsed = parseWholeNumberInput(readinessGoalDraft, MAX_SAFE_CALC_VND)
    if (parsed === null) {
      setReadinessErrors((prev) => ({
        ...prev,
        goalVnd: `Vui lòng nhập số nguyên không âm cho mục tiêu mô phỏng (tối đa ${formatGroupedInteger(MAX_SAFE_CALC_VND)}).`,
      }))
      return
    }
    setReadinessGoalOverrideVnd(parsed)
    setReadinessGoalDraft(formatGroupedInteger(parsed))
    clearReadinessError("goalVnd")
  }

  const handleSyncReadinessGoal = () => {
    setReadinessGoalOverrideVnd(null)
    setReadinessGoalDraft(null)
    clearReadinessError("goalVnd")
  }

  const handleReadinessNumberChange = (
    key: "avgPledgeVnd" | "waitlistSize",
    max: number,
    setDraft: (value: string) => void,
    setValue: (value: number) => void,
    raw: string
  ) => {
    setDraft(raw)
    const parsed = parseWholeNumberInput(raw, max)
    if (parsed !== null) {
      setValue(parsed)
      clearReadinessError(key)
    }
  }

  const handleReadinessNumberBlur = (
    key: "avgPledgeVnd" | "waitlistSize",
    max: number,
    label: string,
    draft: string,
    setDraft: (value: string) => void,
    setValue: (value: number) => void
  ) => {
    const parsed = parseWholeNumberInput(draft, max)
    if (parsed === null) {
      setReadinessErrors((prev) => ({
        ...prev,
        [key]: `Vui lòng nhập số nguyên không âm cho ${label} (tối đa ${formatGroupedInteger(max)}).`,
      }))
      return
    }
    setValue(parsed)
    setDraft(formatGroupedInteger(parsed))
    clearReadinessError(key)
  }

  const handleWholeNumberChange = (key: NumericFieldKey, max: number, raw: string) => {
    setDrafts((prev) => ({ ...prev, [key]: raw }))
    const parsed = parseWholeNumberInput(raw, max)
    if (parsed !== null) {
      setCalcInput((prev) => ({ ...prev, [key]: parsed }))
      setErrors((prev) => {
        if (!prev[key]) return prev
        const next = { ...prev }
        delete next[key]
        return next
      })
      setActivePresetId(null)
    }
  }

  const handleWholeNumberBlur = (key: NumericFieldKey, max: number, label: string) => {
    const raw = drafts[key]
    const parsed = parseWholeNumberInput(raw, max)
    if (parsed === null) {
      setErrors((prev) => ({
        ...prev,
        [key]: `Vui lòng nhập số nguyên không âm cho ${label} (tối đa ${formatGroupedInteger(max)}).`,
      }))
      return
    }
    setCalcInput((prev) => ({ ...prev, [key]: parsed }))
    setDrafts((prev) => ({ ...prev, [key]: formatGroupedInteger(parsed) }))
    setErrors((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const handlePercentChange = (key: NumericFieldKey, min: number, max: number, raw: string) => {
    setDrafts((prev) => ({ ...prev, [key]: raw }))
    const parsed = parsePercentInput(raw, min, max)
    if (parsed !== null) {
      setCalcInput((prev) => ({ ...prev, [key]: parsed }))
      setErrors((prev) => {
        if (!prev[key]) return prev
        const next = { ...prev }
        delete next[key]
        return next
      })
      setActivePresetId(null)
    }
  }

  const handlePercentBlur = (key: NumericFieldKey, min: number, max: number, label: string) => {
    const raw = drafts[key]
    const parsed = parsePercentInput(raw, min, max)
    if (parsed === null) {
      setErrors((prev) => ({
        ...prev,
        [key]: `Vui lòng nhập tỷ lệ từ ${min}% đến ${max}% cho ${label}.`,
      }))
      return
    }
    setCalcInput((prev) => ({ ...prev, [key]: parsed }))
    setDrafts((prev) => ({ ...prev, [key]: String(parsed) }))
    setErrors((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const handleShippingPresetChange = (presetId: ShippingPresetId) => {
    const preset = getShippingPreset(presetId)
    setCalcInput((prev) => ({
      ...prev,
      shippingPresetId: presetId,
      ...(presetId === "custom"
        ? {}
        : {
            innerCityShippingVnd: preset.innerCityVnd,
            interProvinceShippingVnd: preset.interProvinceVnd,
          }),
    }))
    if (presetId !== "custom") {
      setDrafts((prev) => ({
        ...prev,
        innerCityShippingVnd: formatGroupedInteger(preset.innerCityVnd),
        interProvinceShippingVnd: formatGroupedInteger(preset.interProvinceVnd),
      }))
      setErrors((prev) => {
        const next = { ...prev }
        delete next.innerCityShippingVnd
        delete next.interProvinceShippingVnd
        return next
      })
    }
    setActivePresetId(null)
  }

  const validateCalculatorInputs = (): boolean => {
    if (firstErrorKey) {
      focusFirstInvalidField(firstErrorKey)
      return false
    }
    if (firstReadinessErrorKey) {
      focusFirstInvalidDomId(READINESS_FIELD_DOM_IDS[firstReadinessErrorKey])
      return false
    }
    return true
  }

  const handleExportCsv = () => {
    if (!validateCalculatorInputs()) {
      return
    }
    const csv = buildCrowdfundingCsv(result, readinessResult)
    const filename = buildCrowdfundingCsvFilename(calcInput.projectLabel)
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    triggerBlobDownload(blob, filename)
    setStatusIsError(false)
    setStatusMessage(`Đã tải file dự toán "${filename}" (UTF-8 cho Excel).`)
  }

  const handleLaunchHandoff = (e?: MouseEvent<HTMLAnchorElement>) => {
    if (firstErrorKey) {
      e?.preventDefault()
      focusFirstInvalidField(firstErrorKey)
      return
    }
    const outcome = stageCrowdfundingLaunchDraft(result.minimumGoalVnd)
    if (outcome === "invalid") {
      e?.preventDefault()
      setStatusIsError(true)
      setStatusMessage("Chưa thể chuyển sang bản nháp vì mục tiêu dự toán chưa hợp lệ (cần lớn hơn 0 đ).")
      return
    }
    if (outcome === "unavailable") {
      e?.preventDefault()
      setStatusIsError(true)
      setStatusMessage(
        "Chưa thể lưu bản nháp vào bộ nhớ tạm của trình duyệt (sessionStorage). Hãy kiểm tra quyền lưu trữ của trình duyệt rồi thử lại."
      )
      return
    }
    setStatusIsError(false)
    if (outcome === "preserved") {
      setStatusMessage("Đã giữ nguyên bản nháp đang có trong tab này khi mở /tao-chien-dich.")
    } else {
      setStatusMessage("Đã chuyển mục tiêu dự toán vào bản nháp gọi vốn trong tab này.")
    }
  }

  const intlNetPercent =
    result.minimumGoalVnd > 0 ? Math.max(0, Math.round(100 - result.comparison.intlTotalFeePercent)) : 0

  return (
    <div data-crowdfunding-calculator data-cf-initial-vertical={initialVerticalConfig?.slug} className="space-y-6">
      {/* Starter presets */}
      <div className="space-y-2 print:hidden">
        {initialVerticalConfig &&
          showVerticalBanner &&
          activePresetId === initialPreset.id &&
          readinessAvgPledgeVnd === initialAvgPledgeVnd && (
            <p data-cf-vertical-banner className="text-sm text-primary tabular-nums">
              Đang nạp sẵn thông số tham khảo cho nhóm {initialVerticalConfig.label} (MOQ{" "}
              {formatGroupedInteger(initialVerticalConfig.calculatorDefaults.moq)} · ủng hộ bình quân{" "}
              {formatVnd(initialVerticalConfig.calculatorDefaults.avgPledgeVnd)}).
            </p>
          )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-muted">Chọn nhanh mẫu dự án sáng tạo:</p>
          <Button type="button" variant="ghost" size="sm" onClick={resetDefaults} className="min-h-11">
            Khôi phục mặc định
          </Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" role="group" aria-label="Mẫu dự án gọi vốn nhanh">
          {CROWDFUNDING_PROJECT_PRESETS.map((preset) => {
            const isActive = activePresetId === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                data-crowdfunding-preset={preset.id}
                aria-pressed={isActive}
                onClick={() => applyPreset(preset.id)}
                className={cn(
                  "flex min-h-11 flex-col items-start rounded-md border px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                  isActive
                    ? "border-primary bg-primary-soft text-fg"
                    : "border-border bg-surface text-fg hover:bg-raised"
                )}
              >
                <span className="text-sm font-semibold">{preset.label}</span>
                <span className="mt-0.5 text-sm text-muted">{preset.summary}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Main 12-column workspace */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Input panel */}
        <form
          aria-labelledby="crowdfunding-inputs-heading"
          onSubmit={(e) => e.preventDefault()}
          className="min-w-0 space-y-6 card p-4 sm:p-6 lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <h3 id="crowdfunding-inputs-heading" className="text-h3 text-fg">
              Thông số đầu vào
            </h3>
            <Badge tone="neutral">Số nguyên VND</Badge>
          </div>

          <Field
            htmlFor="cf-project-label"
            label="Tên dự án (tùy chọn)"
            info="Chỉ dùng làm tên file và tiêu đề khi xuất CSV/Excel trong trình duyệt. Không nhập thông tin cá nhân."
            infoLabel="Giải thích trường tên dự án cục bộ"
          >
            <Input
              id="cf-project-label"
              name="projectLabel"
              type="text"
              maxLength={MAX_PROJECT_LABEL_LENGTH}
              value={calcInput.projectLabel}
              onChange={(e) => {
                setCalcInput((prev) => ({ ...prev, projectLabel: e.target.value.slice(0, MAX_PROJECT_LABEL_LENGTH) }))
                setActivePresetId(null)
              }}
              onBlur={() =>
                setCalcInput((prev) => ({ ...prev, projectLabel: sanitizeProjectLabel(prev.projectLabel) }))
              }
              placeholder="Ví dụ: Board game sáng tạo"
            />
          </Field>

          <fieldset className="space-y-4">
            <legend className="text-sm font-semibold text-fg">1. Số lượng &amp; chi phí sản xuất</legend>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                htmlFor="cf-moq"
                label="Số lượng tối thiểu (MOQ)"
                error={errors.moq}
                info="Số lượng sản phẩm tối thiểu xưởng nhận sản xuất cho đợt gọi vốn này (tối đa 100.000 suất)."
                infoLabel="Giải thích số lượng tối thiểu MOQ"
              >
                <Input
                  id="cf-moq"
                  name="moq"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  value={drafts.moq}
                  onChange={(e) => handleWholeNumberChange("moq", MAX_MOQ, e.target.value)}
                  onBlur={() => handleWholeNumberBlur("moq", MAX_MOQ, "số lượng MOQ")}
                  className="tabular-nums"
                />
              </Field>

              <Field
                htmlFor="cf-fixed-cost"
                label="Chi phí cố định (VND)"
                error={errors.fixedSetupCostVnd}
                info="Thiết kế, khuôn mẫu, bản in thử, chụp ảnh sản phẩm hoặc chi phí chuẩn bị không phụ thuộc MOQ."
                infoLabel="Giải thích chi phí cố định ban đầu"
              >
                <Input
                  id="cf-fixed-cost"
                  name="fixedSetupCostVnd"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  value={drafts.fixedSetupCostVnd}
                  onChange={(e) => handleWholeNumberChange("fixedSetupCostVnd", MAX_FIXED_COST_VND, e.target.value)}
                  onBlur={() => handleWholeNumberBlur("fixedSetupCostVnd", MAX_FIXED_COST_VND, "chi phí cố định")}
                  className="tabular-nums"
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field htmlFor="cf-unit-cost" label="Sản xuất / suất (VND)" error={errors.unitProductionCostVnd}>
                <Input
                  id="cf-unit-cost"
                  name="unitProductionCostVnd"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  value={drafts.unitProductionCostVnd}
                  onChange={(e) => handleWholeNumberChange("unitProductionCostVnd", MAX_UNIT_COST_VND, e.target.value)}
                  onBlur={() =>
                    handleWholeNumberBlur("unitProductionCostVnd", MAX_UNIT_COST_VND, "chi phí sản xuất mỗi suất")
                  }
                  className="tabular-nums"
                />
              </Field>

              <Field htmlFor="cf-packaging-cost" label="Đóng gói / suất (VND)" error={errors.packagingCostVnd}>
                <Input
                  id="cf-packaging-cost"
                  name="packagingCostVnd"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  value={drafts.packagingCostVnd}
                  onChange={(e) => handleWholeNumberChange("packagingCostVnd", MAX_PACKAGING_COST_VND, e.target.value)}
                  onBlur={() =>
                    handleWholeNumberBlur("packagingCostVnd", MAX_PACKAGING_COST_VND, "chi phí đóng gói mỗi suất")
                  }
                  className="tabular-nums"
                />
              </Field>
            </div>
          </fieldset>

          <fieldset className="space-y-4 border-t border-border pt-4">
            <legend className="text-sm font-semibold text-fg">2. Vận chuyển nội địa (tham khảo)</legend>

            <div className="grid grid-cols-2 gap-2">
              {SHIPPING_PRESETS.map((preset) => {
                const checked = calcInput.shippingPresetId === preset.id
                return (
                  <label
                    key={preset.id}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-2 rounded border px-3 py-2 text-sm font-medium transition-colors duration-150 focus-within:ring-2 focus-within:ring-primary motion-reduce:transition-none",
                      checked ? "border-primary bg-primary-soft text-fg" : "border-border bg-surface text-fg"
                    )}
                  >
                    <input
                      type="radio"
                      name="shippingPresetId"
                      value={preset.id}
                      checked={checked}
                      onChange={() => handleShippingPresetChange(preset.id)}
                      className="size-4 accent-primary"
                    />
                    <span className="min-w-0 truncate">{preset.shortLabel}</span>
                  </label>
                )
              })}
            </div>
            <p className="text-sm text-muted">{selectedShippingPreset.note}</p>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field htmlFor="cf-ship-inner" label="Nội thành HN/HCM (VND)" error={errors.innerCityShippingVnd}>
                <Input
                  id="cf-ship-inner"
                  name="innerCityShippingVnd"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  value={drafts.innerCityShippingVnd}
                  onChange={(e) => {
                    handleWholeNumberChange("innerCityShippingVnd", MAX_SHIPPING_RATE_VND, e.target.value)
                    if (parseWholeNumberInput(e.target.value, MAX_SHIPPING_RATE_VND) !== null) {
                      setCalcInput((prev) => ({ ...prev, shippingPresetId: "custom" }))
                    }
                  }}
                  onBlur={() =>
                    handleWholeNumberBlur("innerCityShippingVnd", MAX_SHIPPING_RATE_VND, "phí ship nội thành")
                  }
                  className="tabular-nums"
                />
              </Field>

              <Field htmlFor="cf-ship-inter" label="Liên tỉnh (VND)" error={errors.interProvinceShippingVnd}>
                <Input
                  id="cf-ship-inter"
                  name="interProvinceShippingVnd"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  value={drafts.interProvinceShippingVnd}
                  onChange={(e) => {
                    handleWholeNumberChange("interProvinceShippingVnd", MAX_SHIPPING_RATE_VND, e.target.value)
                    if (parseWholeNumberInput(e.target.value, MAX_SHIPPING_RATE_VND) !== null) {
                      setCalcInput((prev) => ({ ...prev, shippingPresetId: "custom" }))
                    }
                  }}
                  onBlur={() =>
                    handleWholeNumberBlur("interProvinceShippingVnd", MAX_SHIPPING_RATE_VND, "phí ship liên tỉnh")
                  }
                  className="tabular-nums"
                />
              </Field>
            </div>

            <Field
              htmlFor="cf-inner-share"
              label="Tỷ lệ đơn nội thành HN/HCM (%)"
              hintId="cf-inner-share-hint"
              hint={`Phần còn lại (${Math.max(0, Math.round((100 - calcInput.innerCitySharePercent) * 10) / 10)}%) tính theo giá liên tỉnh.`}
              error={errors.innerCitySharePercent}
            >
              <Input
                id="cf-inner-share"
                name="innerCitySharePercent"
                type="text"
                inputMode="decimal"
                enterKeyHint="next"
                aria-describedby="cf-inner-share-hint"
                value={drafts.innerCitySharePercent}
                onChange={(e) => handlePercentChange("innerCitySharePercent", 0, 100, e.target.value)}
                onBlur={() => handlePercentBlur("innerCitySharePercent", 0, 100, "tỷ lệ đơn nội thành")}
                className="tabular-nums"
              />
            </Field>
          </fieldset>

          <fieldset className="space-y-4 border-t border-border pt-4">
            <legend className="text-sm font-semibold text-fg">3. Dự phòng, tiếp thị &amp; phí so sánh</legend>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                htmlFor="cf-marketing-pct"
                label="Tiếp thị & mẫu thử (%)"
                error={errors.marketingSamplePercent}
                info="Chi phí gửi bản mẫu đánh giá, chụp/quay nội dung giới thiệu và quảng bá cộng đồng."
                infoLabel="Giải thích tỷ lệ tiếp thị và mẫu thử"
              >
                <Input
                  id="cf-marketing-pct"
                  name="marketingSamplePercent"
                  type="text"
                  inputMode="decimal"
                  enterKeyHint="next"
                  value={drafts.marketingSamplePercent}
                  onChange={(e) =>
                    handlePercentChange("marketingSamplePercent", 0, MAX_MARKETING_PERCENT, e.target.value)
                  }
                  onBlur={() =>
                    handlePercentBlur("marketingSamplePercent", 0, MAX_MARKETING_PERCENT, "tiếp thị và mẫu thử")
                  }
                  className="tabular-nums"
                />
              </Field>

              <Field
                htmlFor="cf-contingency-pct"
                label="Dự phòng phát sinh (%)"
                error={errors.contingencyPercent}
                info="Khoản đệm cho biến động giá nguyên liệu, in bù lỗi hoặc giao hàng lại."
                infoLabel="Giải thích tỷ lệ dự phòng phát sinh"
              >
                <Input
                  id="cf-contingency-pct"
                  name="contingencyPercent"
                  type="text"
                  inputMode="decimal"
                  enterKeyHint="next"
                  value={drafts.contingencyPercent}
                  onChange={(e) =>
                    handlePercentChange("contingencyPercent", 0, MAX_CONTINGENCY_PERCENT, e.target.value)
                  }
                  onBlur={() =>
                    handlePercentBlur("contingencyPercent", 0, MAX_CONTINGENCY_PERCENT, "dự phòng phát sinh")
                  }
                  className="tabular-nums"
                />
              </Field>
            </div>

            <Field
              htmlFor="cf-tax-pct"
              label="Dự phòng thuế tạm tính (%)"
              hintId="cf-tax-pct-hint"
              hint="Chỉ mang tính tham khảo nội bộ, không phải tư vấn thuế."
              error={errors.taxProvisionPercent}
              info="Nghĩa vụ thuế thực tế phụ thuộc loại hình pháp lý, doanh thu và quy định hiện hành. Hãy trao đổi với kế toán hoặc cơ quan thuế để xác định chính xác."
              infoLabel="Lưu ý trung lập về dự phòng thuế tạm tính"
            >
              <Input
                id="cf-tax-pct"
                name="taxProvisionPercent"
                type="text"
                inputMode="decimal"
                enterKeyHint="done"
                aria-describedby="cf-tax-pct-hint"
                value={drafts.taxProvisionPercent}
                onChange={(e) =>
                  handlePercentChange("taxProvisionPercent", 0, MAX_TAX_PROVISION_PERCENT, e.target.value)
                }
                onBlur={() =>
                  handlePercentBlur("taxProvisionPercent", 0, MAX_TAX_PROVISION_PERCENT, "dự phòng thuế tạm tính")
                }
                className="tabular-nums"
              />
            </Field>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-fg">
                Phí thẻ / ngoại tệ quốc tế để so sánh ({MIN_INTL_CARD_FX_PERCENT}%-{MAX_INTL_CARD_FX_PERCENT}%)
              </legend>
              <div className="flex items-center gap-1.5 text-sm text-muted">
                <span>Cộng thêm vào {INTL_PLATFORM_FEE_PERCENT}% phí nền tảng.</span>
                <InfoTip id="cf-intl-fx-info" label="Giải thích mức phí thẻ và quy đổi ngoại tệ nền tảng quốc tế">
                  Các nền tảng gọi vốn quốc tế thường thu {INTL_PLATFORM_FEE_PERCENT}% phí nền tảng cộng thêm 3% đến 5%
                  phí xử lý thẻ và quy đổi ngoại tệ.
                </InfoTip>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {INTL_CARD_FX_OPTIONS.map((fxPct) => {
                  const checked = calcInput.intlCardFxPercent === fxPct
                  return (
                    <label
                      key={fxPct}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded border px-3 py-2 text-sm font-medium tabular-nums transition-colors duration-150 focus-within:ring-2 focus-within:ring-primary motion-reduce:transition-none",
                        checked ? "border-primary bg-primary-soft text-fg" : "border-border bg-surface text-fg"
                      )}
                    >
                      <input
                        type="radio"
                        name="intlCardFxPercent"
                        value={fxPct}
                        checked={checked}
                        onChange={() => {
                          setCalcInput((prev) => ({ ...prev, intlCardFxPercent: fxPct }))
                          setActivePresetId(null)
                        }}
                        className="size-4 accent-primary"
                      />
                      <span>+{fxPct}%</span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          </fieldset>
        </form>

        {/* Live output panel */}
        <div className="min-w-0 space-y-6 lg:col-span-7">
          {result.isZeroMoq && (
            <Callout tone="warning" role="status" title="MOQ đang bằng 0">
              Hãy nhập số lượng tối thiểu (MOQ) lớn hơn 0 để tính giá vốn phân bổ trên mỗi sản phẩm và số suất hòa vốn.
            </Callout>
          )}
          {result.overflowCapped && (
            <Callout tone="warning" role="status" title="Giá trị vượt ngưỡng tối đa">
              Một số tổng tiền được giới hạn an toàn ở {formatVnd(MAX_SAFE_CALC_VND)} để khớp giới hạn mục tiêu chiến
              dịch.
            </Callout>
          )}

          {/* KPI Summary Strip (surface panels, no nested borders) */}
          <div className="grid gap-4 sm:grid-cols-2" data-crowdfunding-summary>
            <div className="min-w-0 rounded-md bg-surface p-4 sm:col-span-2 sm:p-5">
              <p className="text-sm font-medium text-muted">Mục tiêu gọi vốn tối thiểu</p>
              <p
                data-cf-min-goal
                className="mt-1 text-h2 font-bold whitespace-nowrap text-fg tabular-nums sm:text-figure"
              >
                {formatVnd(result.minimumGoalVnd)}
              </p>
              <p className="mt-1 text-sm text-muted tabular-nums">
                Giá vốn đầy đủ:{" "}
                <span className="whitespace-nowrap">{formatVnd(result.unitFullyLoadedCostVnd)}/suất</span>
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-surface p-4 sm:p-5">
              <p className="text-sm font-medium text-muted">Số suất hòa vốn</p>
              <p
                data-cf-breakeven
                className="mt-1 text-h2 font-bold whitespace-nowrap text-fg tabular-nums lg:text-h3 xl:text-h2"
              >
                {result.breakEvenUnits > 0 ? `${formatGroupedInteger(result.breakEvenUnits)} suất` : "0 suất"}
              </p>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {result.isZeroMoq ? "Theo giá Tiêu chuẩn" : `Đạt ${result.breakEvenPercentOfMoq}% MOQ (giá Tiêu chuẩn)`}
              </p>
            </div>

            <div className="min-w-0 rounded-md bg-primary-soft p-4 sm:p-5">
              <p className="text-sm font-medium text-primary">Tiết kiệm với Give.vn</p>
              <p
                data-cf-savings
                className="mt-1 text-h2 font-bold whitespace-nowrap text-primary tabular-nums lg:text-h3 xl:text-h2"
              >
                {formatVnd(result.comparison.savedVnd)}
              </p>
              <p className="mt-1 text-sm text-fg tabular-nums">
                So với mức phí quốc tế {result.comparison.intlTotalFeePercent}%
              </p>
            </div>
          </div>

          {/* Primary Handoff + CSV Export */}
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center print:hidden">
            <div className="flex items-center gap-2 max-sm:w-full">
              <ButtonLink
                href="/tao-chien-dich"
                prefetch={false}
                size="lg"
                onClick={handleLaunchHandoff}
                className="h-auto min-h-13 py-2 text-center max-sm:flex-1"
                data-cf-launch-cta
              >
                <SparkIcon width={20} height={20} className="shrink-0" />
                <span>Mở bản nháp gọi vốn với mục tiêu này</span>
              </ButtonLink>
              <InfoTip
                id="cf-launch-handoff-info"
                label="Giải thích cách chuyển mục tiêu sang bản nháp gọi vốn"
                className="shrink-0"
              >
                Give chỉ lưu loại dự án sáng tạo và mục tiêu VND vào sessionStorage của tab hiện tại (không gắn lên URL
                và không thu thập thông tin cá nhân). Nếu tab này đang có bản nháp dở dang, Give sẽ giữ nguyên bản nháp
                đó.
              </InfoTip>
            </div>

            <Button
              type="button"
              variant="secondary"
              size="lg"
              onClick={handleExportCsv}
              className="max-sm:w-full"
              data-cf-export-csv
            >
              <DownloadIcon width={20} height={20} />
              Tải CSV/Excel
            </Button>
          </div>

          {statusMessage && (
            <p
              role={statusIsError ? "alert" : "status"}
              aria-live="polite"
              className={cn("flex items-center gap-2 text-sm", statusIsError ? "text-danger" : "text-primary")}
            >
              {!statusIsError && <CheckIcon width={16} height={16} className="shrink-0" />}
              <span>{statusMessage}</span>
            </p>
          )}

          {/* Platform comparison */}
          <section aria-labelledby="cf-comparison-heading" className="min-w-0 space-y-4 card p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="cf-comparison-heading" className="text-h3 text-fg">
                So sánh phí nền tảng trên cùng mục tiêu
              </h3>
              <Badge tone="brand">0% phí Give.vn</Badge>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-semibold text-fg">Give.vn (VietQR trực tiếp · 0% phí nền tảng)</span>
                  <span className="font-semibold text-primary tabular-nums">
                    Thực nhận {formatVnd(result.comparison.giveNetReceivedVnd)} (100%)
                  </span>
                </div>
                <Progress value={result.minimumGoalVnd > 0 ? 100 : 0} />
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-semibold text-fg">
                    Nền tảng quốc tế ({result.comparison.intlPlatformFeePercent}% +{" "}
                    {result.comparison.intlCardFxPercent}% = {result.comparison.intlTotalFeePercent}%)
                  </span>
                  <span className="font-semibold text-fg tabular-nums">
                    Thực nhận {formatVnd(result.comparison.intlNetReceivedVnd)} ({intlNetPercent}%)
                  </span>
                </div>
                <Progress value={intlNetPercent} />
              </div>
            </div>

            <p className="text-sm text-muted tabular-nums">
              Khoảng phí quốc tế điển hình (8% đến 10%): mất từ{" "}
              <span className="font-medium text-fg">{formatVnd(result.comparison.intlFeeLowVnd)}</span> đến{" "}
              <span className="font-medium text-fg">{formatVnd(result.comparison.intlFeeHighVnd)}</span>. Để thực nhận
              đủ <span className="font-medium text-fg">{formatVnd(result.minimumGoalVnd)}</span> ở mức{" "}
              {result.comparison.intlTotalFeePercent}%, bạn cần nâng mục tiêu lên{" "}
              <span className="font-semibold text-fg">{formatVnd(result.comparison.intlGrossTargetNeededVnd)}</span> (+
              {formatVnd(result.comparison.intlExtraTargetVnd)}).
            </p>
          </section>

          {/* Launch Readiness Simulator & 30-40 day duration guidance (Give v140C, #1826) */}
          <section
            aria-labelledby="cf-readiness-heading"
            data-cf-readiness-simulator
            className="min-w-0 space-y-5 card p-4 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex min-w-0 items-center gap-2">
                <h3 id="cf-readiness-heading" className="text-h3 text-fg">
                  Mô phỏng độ sẵn sàng ra mắt
                </h3>
                <InfoTip
                  id="cf-readiness-info"
                  label="Giải thích cách ước tính độ sẵn sàng ra mắt từ danh sách chờ"
                  variant="help"
                  className="shrink-0"
                >
                  Các báo cáo ngành gọi vốn cộng đồng thường ghi nhận tỷ lệ chuyển đổi danh sách email chờ trong khoảng
                  0,5% đến 5% (nhóm cộng đồng gắn kết hơn có thể cao hơn, nhưng không có mức bảo đảm). Mức bao phủ dưới
                  30% là Chưa đủ đà, 30% đến dưới 100% là Cần mở rộng danh sách chờ, từ 100% trở lên là Đủ đà ngày đầu.
                </InfoTip>
              </div>
              <Badge tone={readinessResult.readinessTone} wrap data-cf-readiness-label>
                {readinessResult.readinessLabel}
              </Badge>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                htmlFor="cf-readiness-goal"
                label="Mục tiêu áp dụng (VND)"
                hintId="cf-readiness-goal-hint"
                hint={
                  readinessGoalOverrideVnd === null && readinessGoalDraft === null
                    ? "Đang tự đồng bộ từ mục tiêu tối thiểu ở bảng tính."
                    : "Đang dùng mức mục tiêu tự nhập riêng cho mô phỏng."
                }
                error={readinessErrors.goalVnd}
              >
                <Input
                  id="cf-readiness-goal"
                  name="readinessGoalVnd"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  aria-describedby="cf-readiness-goal-hint"
                  value={readinessGoalDraft ?? formatGroupedInteger(effectiveReadinessGoalVnd)}
                  onChange={(e) => handleReadinessGoalChange(e.target.value)}
                  onBlur={handleReadinessGoalBlur}
                  className="tabular-nums"
                />
              </Field>

              <Field
                htmlFor="cf-readiness-avg-pledge"
                label="Ủng hộ bình quân / người (VND)"
                error={readinessErrors.avgPledgeVnd}
              >
                <Input
                  id="cf-readiness-avg-pledge"
                  name="readinessAvgPledgeVnd"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  value={readinessAvgPledgeDraft}
                  onChange={(e) =>
                    handleReadinessNumberChange(
                      "avgPledgeVnd",
                      MAX_LAUNCH_READINESS_AVG_PLEDGE_VND,
                      setReadinessAvgPledgeDraft,
                      setReadinessAvgPledgeVnd,
                      e.target.value
                    )
                  }
                  onBlur={() =>
                    handleReadinessNumberBlur(
                      "avgPledgeVnd",
                      MAX_LAUNCH_READINESS_AVG_PLEDGE_VND,
                      "mức ủng hộ bình quân",
                      readinessAvgPledgeDraft,
                      setReadinessAvgPledgeDraft,
                      setReadinessAvgPledgeVnd
                    )
                  }
                  className="tabular-nums"
                />
              </Field>
            </div>

            {(readinessGoalOverrideVnd !== null || readinessGoalDraft !== null) && (
              <div className="print:hidden">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleSyncReadinessGoal}
                  className="min-h-11 px-2 text-primary"
                  data-cf-readiness-sync
                >
                  Đồng bộ lại từ bảng tính ({formatVnd(result.minimumGoalVnd)})
                </Button>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                htmlFor="cf-readiness-waitlist"
                label="Danh sách chờ / cộng đồng (người)"
                error={readinessErrors.waitlistSize}
                info="Số người theo dõi ấm, đã đăng ký nhận tin hoặc quan tâm dự án trước ngày mở gọi vốn. Dữ liệu chỉ xử lý ngay trên trình duyệt."
                infoLabel="Giải thích quy mô danh sách chờ trước ngày ra mắt"
              >
                <Input
                  id="cf-readiness-waitlist"
                  name="readinessWaitlistSize"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="done"
                  value={readinessWaitlistDraft}
                  onChange={(e) =>
                    handleReadinessNumberChange(
                      "waitlistSize",
                      MAX_LAUNCH_READINESS_WAITLIST_SIZE,
                      setReadinessWaitlistDraft,
                      setReadinessWaitlistSize,
                      e.target.value
                    )
                  }
                  onBlur={() =>
                    handleReadinessNumberBlur(
                      "waitlistSize",
                      MAX_LAUNCH_READINESS_WAITLIST_SIZE,
                      "quy mô danh sách chờ",
                      readinessWaitlistDraft,
                      setReadinessWaitlistDraft,
                      setReadinessWaitlistSize
                    )
                  }
                  className="tabular-nums"
                />
              </Field>

              <div data-slot="field" className="min-w-0">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label htmlFor="cf-readiness-conversion" className="text-sm font-medium text-fg">
                    Tỷ lệ chuyển đổi giả định
                  </label>
                  <span data-cf-readiness-rate-display className="text-sm font-semibold text-primary tabular-nums">
                    {formatViDecimal1(readinessResult.normalizedInput.conversionRatePercent)}%
                  </span>
                </div>
                <input
                  id="cf-readiness-conversion"
                  name="readinessConversionRatePercent"
                  type="range"
                  min={MIN_LAUNCH_READINESS_CONVERSION_PERCENT}
                  max={MAX_LAUNCH_READINESS_CONVERSION_PERCENT}
                  step={STEP_LAUNCH_READINESS_CONVERSION_PERCENT}
                  value={readinessConversionPercent}
                  aria-valuetext={`${formatViDecimal1(readinessResult.normalizedInput.conversionRatePercent)}%`}
                  aria-describedby="cf-readiness-conversion-hint"
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    if (Number.isFinite(next)) {
                      setReadinessConversionPercent(next)
                    }
                  }}
                  className="min-h-11 w-full cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                />
                <div
                  id="cf-readiness-conversion-hint"
                  className="flex items-center justify-between text-sm text-muted tabular-nums"
                >
                  <span>{formatViDecimal1(MIN_LAUNCH_READINESS_CONVERSION_PERCENT)}%</span>
                  <span>Bước 0,5%</span>
                  <span>{formatViDecimal1(MAX_LAUNCH_READINESS_CONVERSION_PERCENT)}%</span>
                </div>
              </div>
            </div>

            {(readinessResult.isZeroGoal || readinessResult.isZeroAvgPledge) && (
              <Callout tone="warning" role="status" title="Cần nhập mục tiêu và mức ủng hộ lớn hơn 0">
                Hãy nhập mục tiêu gọi vốn và mức ủng hộ bình quân mỗi người lớn hơn 0 ₫ để ước tính số người ủng hộ cần
                thiết và tỷ lệ bao phủ.
              </Callout>
            )}

            {readinessResult.overflowCapped && (
              <Callout tone="warning" role="status" title="Giá trị cam kết vượt ngưỡng hiển thị">
                Tổng giá trị cam kết ước tính đã được giới hạn an toàn ở {formatVnd(MAX_SAFE_CALC_VND)}.
              </Callout>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold text-fg">Tỷ lệ bao phủ mục tiêu ước tính</span>
                <span data-cf-readiness-coverage className="font-semibold text-fg tabular-nums">
                  {formatGroupedInteger(readinessResult.coveragePercent)}%
                  {readinessResult.coveragePercent > 100 ? " (thanh hiển thị tối đa 100%)" : ""}
                </span>
              </div>
              <Progress
                value={readinessResult.coverageBarPercent}
                tone={READINESS_PROGRESS_TONE[readinessResult.readinessTone]}
                getValueLabel={() => `${formatGroupedInteger(readinessResult.coveragePercent)}%`}
                aria-label="Tỷ lệ bao phủ mục tiêu gọi vốn từ danh sách chờ"
              />
              <p className="text-sm text-muted tabular-nums">
                Cam kết ước tính:{" "}
                <span className="font-medium text-fg">{formatVnd(readinessResult.estimatedCommittedPledgeVnd)}</span> /{" "}
                {formatVnd(readinessResult.normalizedInput.goalVnd)}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="min-w-0 rounded-md bg-surface p-3.5">
                <p className="text-sm text-muted">Người ủng hộ cần có</p>
                <p data-cf-readiness-needed className="mt-1 text-h3 font-bold text-fg tabular-nums">
                  {formatGroupedInteger(readinessResult.neededBackers)} người
                </p>
              </div>
              <div className="min-w-0 rounded-md bg-surface p-3.5">
                <p className="text-sm text-muted">Ước tính từ danh sách chờ</p>
                <p data-cf-readiness-estimated className="mt-1 text-h3 font-bold text-fg tabular-nums">
                  {formatGroupedInteger(readinessResult.estimatedBackersFromWaitlist)} người
                </p>
              </div>
              <div className="min-w-0 rounded-md bg-surface p-3.5">
                <p className="text-sm text-muted">Còn thiếu từ kênh khác</p>
                <p data-cf-readiness-gap className="mt-1 text-h3 font-bold text-fg tabular-nums">
                  {formatGroupedInteger(readinessResult.remainingBackersNeeded)} người
                </p>
                {readinessResult.remainingGoalVnd > 0 && (
                  <p className="mt-0.5 text-sm text-muted tabular-nums">
                    Còn {formatVnd(readinessResult.remainingGoalVnd)}
                  </p>
                )}
              </div>
            </div>

            <Callout
              tone="info"
              title={`Gợi ý thời lượng chiến dịch: ${readinessResult.durationGuidance.recommendedRangeLabel}`}
            >
              <p className="text-sm text-fg">{readinessResult.durationGuidance.summary}</p>
              <p className="text-sm text-muted">{readinessResult.durationGuidance.caveat}</p>
            </Callout>

            <p data-cf-readiness-disclaimer className="text-sm text-muted">
              {readinessResult.disclaimer}
            </p>
          </section>

          {/* Suggested 5-tier pricing ladder */}
          <section aria-labelledby="cf-pricing-heading" className="min-w-0 space-y-3 card p-4 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h3 id="cf-pricing-heading" className="text-h3 text-fg">
                Thang giá gợi ý (5 bậc)
              </h3>
              <InfoTip id="cf-pricing-info" label="Giải thích cách đề xuất thang giá 5 bậc">
                Giá được tính trên giá vốn đầy đủ mỗi suất (đã gồm cố định, sản xuất, đóng gói, vận chuyển bình quân và
                các khoản dự phòng), làm tròn chẵn để dễ truyền thông trên trang dự án.
              </InfoTip>
            </div>

            <Table regionLabel="Bảng thang giá gợi ý 5 bậc" scrollHint>
              <TableCaption className="sr-only">
                So sánh mức giá đề xuất, đơn giá mỗi sản phẩm, chênh lệch trên giá vốn và số suất hòa vốn theo 5 bậc.
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Gói ủng hộ</TableHead>
                  <TableHead numeric>SL</TableHead>
                  <TableHead numeric>Giá đề xuất</TableHead>
                  <TableHead numeric>Đơn giá/SP</TableHead>
                  <TableHead numeric>Số suất hòa vốn</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.pricingTiers.map((tier) => (
                  <TableRow key={tier.id} data-cf-tier={tier.id}>
                    <TableHead scope="row" className="font-semibold text-fg">
                      <span className="block">{tier.label}</span>
                      <span className="block text-sm font-normal text-muted">{tier.discountNote}</span>
                    </TableHead>
                    <TableCell numeric>{tier.unitsPerPack}</TableCell>
                    <TableCell numeric className="font-semibold">
                      {formatVnd(tier.priceVnd)}
                    </TableCell>
                    <TableCell numeric>{formatVnd(tier.pricePerUnitVnd)}</TableCell>
                    <TableCell numeric>
                      {tier.breakEvenPacks > 0 ? formatGroupedInteger(tier.breakEvenPacks) : "0"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>

          {/* Cost breakdown table */}
          <section aria-labelledby="cf-breakdown-heading" className="min-w-0 space-y-3 card p-4 sm:p-6">
            <h3 id="cf-breakdown-heading" className="text-h3 text-fg">
              Chi tiết cơ cấu chi phí
            </h3>

            <Table regionLabel="Bảng chi tiết cơ cấu chi phí dự toán" scrollHint>
              <TableCaption className="sr-only">
                Tổng hợp chi phí cố định, sản xuất, đóng gói, vận chuyển bình quân và các khoản dự phòng.
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Hạng mục</TableHead>
                  <TableHead numeric>Số tiền (VND)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableHead scope="row" className="font-normal text-fg">
                    Chi phí cố định (thiết kế, khuôn, bản mẫu)
                  </TableHead>
                  <TableCell numeric>{formatVnd(result.fixedSetupVnd)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableHead scope="row" className="font-normal text-fg">
                    Sản xuất trực tiếp ({formatGroupedInteger(result.normalizedInput.moq)} x{" "}
                    {formatVnd(result.normalizedInput.unitProductionCostVnd)})
                  </TableHead>
                  <TableCell numeric>{formatVnd(result.directProductionVnd)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableHead scope="row" className="font-normal text-fg">
                    Đóng gói &amp; bao bì ({formatGroupedInteger(result.normalizedInput.moq)} x{" "}
                    {formatVnd(result.normalizedInput.packagingCostVnd)})
                  </TableHead>
                  <TableCell numeric>{formatVnd(result.totalPackagingVnd)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableHead scope="row" className="font-normal text-fg">
                    Vận chuyển dự kiến (bình quân {formatVnd(result.blendedShippingPerUnitVnd)}/suất)
                  </TableHead>
                  <TableCell numeric>{formatVnd(result.totalShippingVnd)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableHead scope="row" className="font-normal text-fg">
                    Tiếp thị &amp; mẫu thử ({result.normalizedInput.marketingSamplePercent}%)
                  </TableHead>
                  <TableCell numeric>{formatVnd(result.marketingSampleVnd)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableHead scope="row" className="font-normal text-fg">
                    Dự phòng phát sinh ({result.normalizedInput.contingencyPercent}%)
                  </TableHead>
                  <TableCell numeric>{formatVnd(result.contingencyVnd)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableHead scope="row" className="font-normal text-fg">
                    Dự phòng thuế tạm tính ({result.normalizedInput.taxProvisionPercent}% · tham khảo nội bộ)
                  </TableHead>
                  <TableCell numeric>{formatVnd(result.taxProvisionVnd)}</TableCell>
                </TableRow>
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableHead scope="row" className="font-semibold text-fg">
                    Tổng mục tiêu gọi vốn tối thiểu
                  </TableHead>
                  <TableCell numeric className="font-bold text-primary">
                    {formatVnd(result.minimumGoalVnd)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>

            <p className="text-sm text-muted">
              Lưu ý: Mức phí vận chuyển, so sánh nền tảng quốc tế và dự phòng thuế chỉ là ước tính tham khảo nội bộ,
              không phải tư vấn thuế, kế toán hay pháp lý.
            </p>
          </section>
        </div>
      </div>

      {/* Interactive Reward Tier Ladder & Stretch Goal Margin Designer (Give v142C, DOS/Give#1850) */}
      <CrowdfundingTierPlannerPanel
        calcInput={calcInput}
        calcResult={result}
        lastPresetId={lastPresetId}
        onValidateBeforeExport={validateCalculatorInputs}
      />

      {/* 8-point Creator Launch Readiness Checklist & Pre-Launch Teaser Share Card (Give v142B, DOS/Give#1849) */}
      <CrowdfundingReadinessPanel
        calcInput={calcInput}
        calcResult={result}
        readinessResult={readinessResult}
        lastPresetId={lastPresetId}
        onValidateBeforeExport={validateCalculatorInputs}
      />
    </div>
  )
}
