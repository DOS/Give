"use client"

import { type MouseEvent, useMemo, useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon, DownloadIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Input } from "@/components/ui/Input"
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
  formatGroupedInteger,
  MAX_SAFE_CALC_VND,
  parsePercentInput,
  parseWholeNumberInput,
  type CrowdfundingCalculationResult,
  type CrowdfundingCalculatorInput,
  type CrowdfundingProjectPresetId,
} from "@/lib/crowdfunding-calculator"
import type { CrowdfundingVerticalId } from "@/lib/crowdfunding-readiness"
import {
  buildTierPlannerCsv,
  buildTierPlannerCsvFilename,
  buildTierPlannerLaunchStory,
  buildTierPlannerLaunchSummary,
  calculateTierPlanner,
  createAdditionalRewardTier,
  createAdditionalStretchGoal,
  createInitialTierPlannerInput,
  DEFAULT_SAFETY_BUFFER_PERCENT,
  defaultTierPlannerVerticalForPreset,
  formatSignedVnd,
  formatViPercent1,
  MAX_REWARD_TIERS,
  MAX_SAFETY_BUFFER_PERCENT,
  MAX_STRETCH_GOAL_TITLE_LENGTH,
  MAX_STRETCH_GOALS,
  MAX_STRETCH_TARGET_PERCENT,
  MAX_STRETCH_UPGRADE_COST_VND,
  MAX_TIER_COGS_VND,
  MAX_TIER_ESTIMATED_BACKERS,
  MAX_TIER_NAME_LENGTH,
  MAX_TIER_PRICE_VND,
  MAX_TIER_QUANTITY_CAP,
  MAX_TIER_SHIPPING_VND,
  MAX_TIER_UNITS_PER_PACK,
  MIN_REWARD_TIERS,
  MIN_SAFETY_BUFFER_PERCENT,
  MIN_STRETCH_GOALS,
  MIN_STRETCH_TARGET_PERCENT,
  stageTierPlannerLaunchDraft,
  THIN_TIER_MARGIN_PERCENT,
  TIER_PLANNER_VERTICAL_PRESETS,
  type RewardTierDraftInput,
  type StretchGoalDraftInput,
} from "@/lib/crowdfunding-tier-planner"
import { formatVnd } from "@/lib/format"
import { cn } from "@/lib/utils"

interface TierDraftStrings {
  priceVnd: string
  unitCogsVnd: string
  domesticShippingVnd: string
  unitsPerPack: string
  quantityCap: string
  estimatedBackers: string
}

interface StretchDraftStrings {
  targetPercentOfBaseGoal: string
  addedCostPerUnitVnd: string
}

type TierNumericKey = keyof TierDraftStrings
type StretchNumericKey = keyof StretchDraftStrings

function tierToDraftStrings(tier: RewardTierDraftInput): TierDraftStrings {
  return {
    priceVnd: formatGroupedInteger(tier.priceVnd),
    unitCogsVnd: formatGroupedInteger(tier.unitCogsVnd),
    domesticShippingVnd: formatGroupedInteger(tier.domesticShippingVnd),
    unitsPerPack: String(tier.unitsPerPack),
    quantityCap: tier.quantityCap !== null ? formatGroupedInteger(tier.quantityCap) : "",
    estimatedBackers: formatGroupedInteger(tier.estimatedBackers),
  }
}

function stretchToDraftStrings(goal: StretchGoalDraftInput): StretchDraftStrings {
  return {
    targetPercentOfBaseGoal: String(goal.targetPercentOfBaseGoal),
    addedCostPerUnitVnd: formatGroupedInteger(goal.addedCostPerUnitVnd),
  }
}

function buildTierDraftMap(tiers: readonly RewardTierDraftInput[]): Record<string, TierDraftStrings> {
  const map: Record<string, TierDraftStrings> = {}
  for (const tier of tiers) {
    map[tier.id] = tierToDraftStrings(tier)
  }
  return map
}

function buildStretchDraftMap(goals: readonly StretchGoalDraftInput[]): Record<string, StretchDraftStrings> {
  const map: Record<string, StretchDraftStrings> = {}
  for (const goal of goals) {
    map[goal.id] = stretchToDraftStrings(goal)
  }
  return map
}

export interface CrowdfundingTierPlannerPanelProps {
  readonly calcInput: CrowdfundingCalculatorInput
  readonly calcResult: CrowdfundingCalculationResult
  readonly lastPresetId: CrowdfundingProjectPresetId
  readonly onValidateBeforeExport?: () => boolean
}

/**
 * Interactive Reward Tier Ladder (3-5 tiers) & Stretch Goal Margin Designer
 * (2-3 milestones) on `/du-toan-goi-von` (Give v142C, DOS/Give#1850).
 *
 * Strict invariants:
 * - 100% browser-local integer-VND / BigInt-safe math; zero network calls, zero cookies.
 * - Zero nested `.card .card`, semantic tokens only, `<= 1 .btn-primary` per parent section
 *   (this panel uses `variant="secondary"` / `"ghost"` buttons only).
 * - Progressive disclosure (`<InfoTip>`, `<details>`), `whitespace-nowrap tabular-nums` VND,
 *   zero U+2014 em-dashes, and CWE-598-safe `sessionStorage` handoff into `/tao-chien-dich?kind=creative`.
 */
export function CrowdfundingTierPlannerPanel({
  calcInput,
  calcResult,
  lastPresetId,
  onValidateBeforeExport,
}: CrowdfundingTierPlannerPanelProps) {
  const initialVertical = defaultTierPlannerVerticalForPreset(lastPresetId)
  const initialPresetState = useMemo(() => createInitialTierPlannerInput(initialVertical), [initialVertical])

  const [verticalId, setVerticalId] = useState<CrowdfundingVerticalId>(initialVertical)
  const [tiers, setTiers] = useState<RewardTierDraftInput[]>(() => [...initialPresetState.tiers])
  const [tierDrafts, setTierDrafts] = useState<Record<string, TierDraftStrings>>(() =>
    buildTierDraftMap(initialPresetState.tiers)
  )
  const [tierErrors, setTierErrors] = useState<Record<string, string>>({})

  const [stretchGoals, setStretchGoals] = useState<StretchGoalDraftInput[]>(() => [...initialPresetState.stretchGoals])
  const [stretchDrafts, setStretchDrafts] = useState<Record<string, StretchDraftStrings>>(() =>
    buildStretchDraftMap(initialPresetState.stretchGoals)
  )
  const [stretchErrors, setStretchErrors] = useState<Record<string, string>>({})

  const [baseGoalOverrideVnd, setBaseGoalOverrideVnd] = useState<number | null>(null)
  const [baseGoalDraft, setBaseGoalDraft] = useState<string | null>(null)
  const [baseGoalError, setBaseGoalError] = useState<string>("")

  const [safetyBufferPercent, setSafetyBufferPercent] = useState<number>(DEFAULT_SAFETY_BUFFER_PERCENT)
  const [safetyBufferDraft, setSafetyBufferDraft] = useState<string>(String(DEFAULT_SAFETY_BUFFER_PERCENT))
  const [safetyBufferError, setSafetyBufferError] = useState<string>("")

  const [statusMessage, setStatusMessage] = useState<string>("")
  const [statusIsError, setStatusIsError] = useState<boolean>(false)

  const effectiveBaseGoalVnd = baseGoalOverrideVnd ?? calcResult.minimumGoalVnd

  const result = useMemo(
    () =>
      calculateTierPlanner({
        verticalId,
        baseGoalVnd: effectiveBaseGoalVnd,
        fixedSetupCostVnd: calcResult.fixedSetupVnd,
        safetyBufferPercent,
        tiers,
        stretchGoals,
      }),
    [verticalId, effectiveBaseGoalVnd, calcResult.fixedSetupVnd, safetyBufferPercent, tiers, stretchGoals]
  )

  const handoffSummaryPreview = useMemo(() => buildTierPlannerLaunchSummary(result), [result])
  const handoffStoryPreview = useMemo(() => buildTierPlannerLaunchStory(result), [result])

  const tierResultById = useMemo(() => new Map(result.tiers.map((t) => [t.id, t])), [result.tiers])
  const stretchResultById = useMemo(() => new Map(result.stretchGoals.map((g) => [g.id, g])), [result.stretchGoals])

  const firstLocalErrorDomId = useMemo(() => {
    if (baseGoalError) return "cf-tp-base-goal"
    if (safetyBufferError) return "cf-tp-safety-buffer"
    const tierErrKey = Object.keys(tierErrors).find((k) => Boolean(tierErrors[k]))
    if (tierErrKey) return tierErrKey
    const stretchErrKey = Object.keys(stretchErrors).find((k) => Boolean(stretchErrors[k]))
    if (stretchErrKey) return stretchErrKey
    return null
  }, [baseGoalError, safetyBufferError, tierErrors, stretchErrors])

  const applyVerticalPreset = (nextVerticalId: CrowdfundingVerticalId, announceReset = false) => {
    const nextState = createInitialTierPlannerInput(nextVerticalId)
    setVerticalId(nextVerticalId)
    setTiers([...nextState.tiers])
    setTierDrafts(buildTierDraftMap(nextState.tiers))
    setTierErrors({})
    setStretchGoals([...nextState.stretchGoals])
    setStretchDrafts(buildStretchDraftMap(nextState.stretchGoals))
    setStretchErrors({})
    setBaseGoalOverrideVnd(null)
    setBaseGoalDraft(null)
    setBaseGoalError("")
    setSafetyBufferPercent(nextState.safetyBufferPercent)
    setSafetyBufferDraft(String(nextState.safetyBufferPercent))
    setSafetyBufferError("")
    const presetMeta = TIER_PLANNER_VERTICAL_PRESETS.find((item) => item.id === nextVerticalId)
    setStatusIsError(false)
    setStatusMessage(
      announceReset
        ? `Đã khôi phục mẫu bậc quà "${presetMeta?.label ?? nextVerticalId}".`
        : `Đã nạp mẫu bậc quà & mốc mở rộng cho nhóm "${presetMeta?.label ?? nextVerticalId}".`
    )
  }

  const handleBaseGoalChange = (raw: string) => {
    setBaseGoalDraft(raw)
    const parsed = parseWholeNumberInput(raw, MAX_SAFE_CALC_VND)
    if (parsed !== null) {
      setBaseGoalOverrideVnd(parsed)
      setBaseGoalError("")
    }
  }

  const handleBaseGoalBlur = () => {
    if (baseGoalDraft === null) return
    const parsed = parseWholeNumberInput(baseGoalDraft, MAX_SAFE_CALC_VND)
    if (parsed === null) {
      setBaseGoalError(
        `Vui lòng nhập số nguyên không âm cho mục tiêu gốc (tối đa ${formatGroupedInteger(MAX_SAFE_CALC_VND)}).`
      )
      return
    }
    setBaseGoalOverrideVnd(parsed)
    setBaseGoalDraft(formatGroupedInteger(parsed))
    setBaseGoalError("")
  }

  const handleSyncBaseGoal = () => {
    setBaseGoalOverrideVnd(null)
    setBaseGoalDraft(null)
    setBaseGoalError("")
  }

  const handleSafetyBufferChange = (raw: string) => {
    setSafetyBufferDraft(raw)
    const parsed = parsePercentInput(raw, MIN_SAFETY_BUFFER_PERCENT, MAX_SAFETY_BUFFER_PERCENT)
    if (parsed !== null) {
      setSafetyBufferPercent(parsed)
      setSafetyBufferError("")
    }
  }

  const handleSafetyBufferBlur = () => {
    const parsed = parsePercentInput(safetyBufferDraft, MIN_SAFETY_BUFFER_PERCENT, MAX_SAFETY_BUFFER_PERCENT)
    if (parsed === null) {
      setSafetyBufferError(
        `Vui lòng nhập ngưỡng biên đệm an toàn từ ${MIN_SAFETY_BUFFER_PERCENT}% đến ${MAX_SAFETY_BUFFER_PERCENT}%.`
      )
      return
    }
    setSafetyBufferPercent(parsed)
    setSafetyBufferDraft(String(parsed))
    setSafetyBufferError("")
  }

  const clearTierError = (domId: string) => {
    setTierErrors((prev) => {
      if (!prev[domId]) return prev
      const next = { ...prev }
      delete next[domId]
      return next
    })
  }

  const clearStretchError = (domId: string) => {
    setStretchErrors((prev) => {
      if (!prev[domId]) return prev
      const next = { ...prev }
      delete next[domId]
      return next
    })
  }

  const handleTierNameChange = (tierId: string, raw: string) => {
    const trimmed = raw.slice(0, MAX_TIER_NAME_LENGTH)
    setTiers((prev) => prev.map((t) => (t.id === tierId ? { ...t, name: trimmed } : t)))
  }

  const handleTierNumericChange = (tierId: string, field: TierNumericKey, raw: string, max: number) => {
    const domId = `cf-tp-tier-${tierId}-${field}`
    setTierDrafts((prev) => ({
      ...prev,
      [tierId]: { ...(prev[tierId] ?? tierToDraftStrings(tiers.find((t) => t.id === tierId)!)), [field]: raw },
    }))

    if (field === "quantityCap" && raw.trim() === "") {
      setTiers((prev) => prev.map((t) => (t.id === tierId ? { ...t, quantityCap: null } : t)))
      clearTierError(domId)
      return
    }

    const parsed = parseWholeNumberInput(raw, max)
    if (parsed !== null) {
      if (field === "unitsPerPack" && parsed < 1) {
        return
      }
      setTiers((prev) =>
        prev.map((t) => {
          if (t.id !== tierId) return t
          if (field === "quantityCap") {
            return { ...t, quantityCap: parsed > 0 ? parsed : null }
          }
          return { ...t, [field]: parsed }
        })
      )
      clearTierError(domId)
    }
  }

  const handleTierNumericBlur = (tierId: string, field: TierNumericKey, label: string, min: number, max: number) => {
    const domId = `cf-tp-tier-${tierId}-${field}`
    const raw = tierDrafts[tierId]?.[field] ?? ""

    if (field === "quantityCap" && raw.trim() === "") {
      setTiers((prev) => prev.map((t) => (t.id === tierId ? { ...t, quantityCap: null } : t)))
      setTierDrafts((prev) => ({
        ...prev,
        [tierId]: { ...prev[tierId], quantityCap: "" },
      }))
      clearTierError(domId)
      return
    }

    const parsed = parseWholeNumberInput(raw, max)
    if (parsed === null || parsed < min) {
      setTierErrors((prev) => ({
        ...prev,
        [domId]: `Vui lòng nhập số nguyên từ ${formatGroupedInteger(min)} đến ${formatGroupedInteger(max)} cho ${label}.`,
      }))
      return
    }

    setTiers((prev) =>
      prev.map((t) => {
        if (t.id !== tierId) return t
        if (field === "quantityCap") {
          return { ...t, quantityCap: parsed > 0 ? parsed : null }
        }
        return { ...t, [field]: parsed }
      })
    )
    setTierDrafts((prev) => ({
      ...prev,
      [tierId]: {
        ...prev[tierId],
        [field]:
          field === "quantityCap" && parsed === 0
            ? ""
            : field === "unitsPerPack"
              ? String(parsed)
              : formatGroupedInteger(parsed),
      },
    }))
    clearTierError(domId)
  }

  const handleAddTier = () => {
    if (tiers.length >= MAX_REWARD_TIERS) return
    const nextTier = createAdditionalRewardTier(tiers, verticalId)
    setTiers((prev) => [...prev, nextTier])
    setTierDrafts((prev) => ({ ...prev, [nextTier.id]: tierToDraftStrings(nextTier) }))
    setStatusIsError(false)
    setStatusMessage(`Đã thêm bậc quà "${nextTier.name}".`)
  }

  const handleRemoveTier = (tierId: string) => {
    if (tiers.length <= MIN_REWARD_TIERS) return
    setTiers((prev) => prev.filter((t) => t.id !== tierId))
    setTierDrafts((prev) => {
      const next = { ...prev }
      delete next[tierId]
      return next
    })
    setTierErrors((prev) => {
      const next: Record<string, string> = {}
      const prefix = `cf-tp-tier-${tierId}-`
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith(prefix)) next[k] = v
      }
      return next
    })
  }

  const handleStretchTitleChange = (goalId: string, raw: string) => {
    const trimmed = raw.slice(0, MAX_STRETCH_GOAL_TITLE_LENGTH)
    setStretchGoals((prev) => prev.map((g) => (g.id === goalId ? { ...g, title: trimmed } : g)))
  }

  const handleStretchNumericChange = (
    goalId: string,
    field: StretchNumericKey,
    raw: string,
    min: number,
    max: number
  ) => {
    const domId = `cf-tp-sg-${goalId}-${field}`
    setStretchDrafts((prev) => ({
      ...prev,
      [goalId]: {
        ...(prev[goalId] ?? stretchToDraftStrings(stretchGoals.find((g) => g.id === goalId)!)),
        [field]: raw,
      },
    }))
    const parsed = parseWholeNumberInput(raw, max)
    if (parsed !== null && parsed >= min) {
      setStretchGoals((prev) => prev.map((g) => (g.id === goalId ? { ...g, [field]: parsed } : g)))
      clearStretchError(domId)
    }
  }

  const handleStretchNumericBlur = (
    goalId: string,
    field: StretchNumericKey,
    label: string,
    min: number,
    max: number
  ) => {
    const domId = `cf-tp-sg-${goalId}-${field}`
    const raw = stretchDrafts[goalId]?.[field] ?? ""
    const parsed = parseWholeNumberInput(raw, max)
    if (parsed === null || parsed < min) {
      setStretchErrors((prev) => ({
        ...prev,
        [domId]: `Vui lòng nhập số nguyên từ ${formatGroupedInteger(min)} đến ${formatGroupedInteger(max)} cho ${label}.`,
      }))
      return
    }
    setStretchGoals((prev) => prev.map((g) => (g.id === goalId ? { ...g, [field]: parsed } : g)))
    setStretchDrafts((prev) => ({
      ...prev,
      [goalId]: {
        ...prev[goalId],
        [field]: field === "targetPercentOfBaseGoal" ? String(parsed) : formatGroupedInteger(parsed),
      },
    }))
    clearStretchError(domId)
  }

  const handleAddStretchGoal = () => {
    if (stretchGoals.length >= MAX_STRETCH_GOALS) return
    const nextGoal = createAdditionalStretchGoal(stretchGoals)
    setStretchGoals((prev) => [...prev, nextGoal])
    setStretchDrafts((prev) => ({ ...prev, [nextGoal.id]: stretchToDraftStrings(nextGoal) }))
    setStatusIsError(false)
    setStatusMessage(`Đã thêm mốc mở rộng ${nextGoal.targetPercentOfBaseGoal}%.`)
  }

  const handleRemoveStretchGoal = (goalId: string) => {
    if (stretchGoals.length <= MIN_STRETCH_GOALS) return
    setStretchGoals((prev) => prev.filter((g) => g.id !== goalId))
    setStretchDrafts((prev) => {
      const next = { ...prev }
      delete next[goalId]
      return next
    })
    setStretchErrors((prev) => {
      const next: Record<string, string> = {}
      const prefix = `cf-tp-sg-${goalId}-`
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith(prefix)) next[k] = v
      }
      return next
    })
  }

  const validateAllBeforeAction = (): boolean => {
    if (onValidateBeforeExport && !onValidateBeforeExport()) {
      return false
    }
    if (firstLocalErrorDomId) {
      setStatusIsError(true)
      setStatusMessage("Vui lòng sửa các ô đang báo lỗi trong bảng thiết kế bậc quà trước khi tiếp tục.")
      if (typeof document !== "undefined") {
        document.getElementById(firstLocalErrorDomId)?.focus()
      }
      return false
    }
    return true
  }

  const handleExportCsv = () => {
    if (!validateAllBeforeAction()) return
    const csv = buildTierPlannerCsv(result, calcInput.projectLabel)
    const filename = buildTierPlannerCsvFilename(calcInput.projectLabel, verticalId)
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    triggerBlobDownload(blob, filename)
    setStatusIsError(false)
    setStatusMessage(`Đã tải file CSV bậc quà & mốc mở rộng "${filename}" (UTF-8 cho Excel).`)
  }

  const handleHandoffToLaunch = (e?: MouseEvent<HTMLAnchorElement>) => {
    if (!validateAllBeforeAction()) {
      e?.preventDefault()
      return
    }
    const outcome = stageTierPlannerLaunchDraft(result)
    if (outcome === "invalid") {
      e?.preventDefault()
      setStatusIsError(true)
      setStatusMessage("Chưa thể chuyển sang bản nháp vì mục tiêu gọi vốn và doanh thu bậc quà đang bằng 0 ₫.")
      return
    }
    if (outcome === "unavailable") {
      e?.preventDefault()
      setStatusIsError(true)
      setStatusMessage(
        "Chưa thể lưu phác thảo vào sessionStorage của trình duyệt. Hãy kiểm tra quyền lưu trữ rồi thử lại."
      )
      return
    }
    setStatusIsError(false)
    if (outcome === "preserved") {
      setStatusMessage("Đã giữ nguyên bản nháp chiến dịch đang có trong tab này khi mở /tao-chien-dich.")
    } else {
      setStatusMessage("Đã lưu mục tiêu, bậc quà & mốc mở rộng vào sessionStorage để mang sang /tao-chien-dich.")
    }
  }

  const safeTierCount = result.tiers.filter((t) => t.marginHealth === "healthy").length
  const safeStretchCount = result.sortedStretchGoals.filter((g) => g.status === "safe").length
  const hasTierMarginAlert = result.negativeTierCount > 0 || result.thinTierCount > 0
  const hasStretchAlert = result.dangerStretchGoalCount > 0 || result.warningStretchGoalCount > 0

  return (
    <section aria-labelledby="cf-tp-heading" data-cf-tier-planner className="min-w-0 space-y-6 card p-4 sm:p-6">
      {/* Header & Preset Selector */}
      <div className="space-y-4 border-b border-border pb-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h3 id="cf-tp-heading" className="text-h3 text-fg">
              Thiết kế bậc quà &amp; biên lợi nhuận mốc mở rộng (Stretch Goals)
            </h3>
            <InfoTip
              id="cf-tp-main-info"
              label="Giải thích công cụ thiết kế bậc quà và mốc mở rộng"
              variant="help"
              className="shrink-0"
            >
              Mô phỏng 3-5 bậc quà (Early Bird, Tiêu chuẩn, Sưu tầm, Combo nhóm) và 2-3 mốc mở rộng ngay trên trình
              duyệt bằng số nguyên VND. Tự động cảnh báo khi giá bậc quá mỏng hoặc chi phí nâng cấp Stretch Goal ăn mòn
              biên lợi nhuận ròng dưới ngưỡng an toàn.
            </InfoTip>
          </div>
          <Badge tone="accent">0% phí nền tảng · 0 đồng AI</Badge>
        </div>

        {/* 3 priority verticals */}
        <div className="space-y-2 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-muted">Chọn mẫu khởi tạo theo nhóm dự án:</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => applyVerticalPreset(verticalId, true)}
              className="min-h-11"
              data-cf-tp-reset
            >
              Khôi phục mẫu hiện tại
            </Button>
          </div>
          <div
            className="grid gap-2 sm:grid-cols-3"
            role="group"
            aria-label="Chọn nhóm dự án sáng tạo cho bảng thiết kế bậc quà"
          >
            {TIER_PLANNER_VERTICAL_PRESETS.map((preset) => {
              const selected = verticalId === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-cf-tp-vertical={preset.id}
                  aria-pressed={selected}
                  onClick={() => applyVerticalPreset(preset.id)}
                  className={cn(
                    "flex min-h-11 min-w-0 flex-col items-start rounded-md border px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                    selected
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
      </div>

      {/* KPI Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-cf-tp-summary>
        <div className="min-w-0 rounded-md bg-surface p-4">
          <p className="text-sm text-muted">Ủng hộ bình quân trọng số</p>
          <p data-cf-tp-avg-pledge className="mt-1 text-h3 font-bold whitespace-nowrap text-fg tabular-nums">
            {formatVnd(result.weightedAveragePledgeVnd)}
          </p>
          <p className="mt-0.5 text-sm text-muted tabular-nums">
            {formatGroupedInteger(result.totalBackers)} người · {formatGroupedInteger(result.totalUnits)} SP
          </p>
        </div>

        <div className="min-w-0 rounded-md bg-surface p-4">
          <p className="text-sm text-muted">Tổng doanh thu theo bậc quà</p>
          <p data-cf-tp-revenue className="mt-1 text-h3 font-bold whitespace-nowrap text-fg tabular-nums">
            {formatVnd(result.totalRevenueVnd)}
          </p>
          <p className="mt-0.5 text-sm text-muted tabular-nums">
            {result.baseGoalVnd > 0
              ? `Đạt ${formatViPercent1(result.goalCoveragePercent)} mục tiêu gốc`
              : "Chưa đặt mục tiêu gốc"}
          </p>
        </div>

        <div
          className={cn(
            "min-w-0 rounded-md p-4",
            result.totalNetProfitVnd < 0
              ? "bg-danger-soft"
              : result.portfolioNetMarginPercent < result.safetyBufferPercent
                ? "bg-warning-soft"
                : "bg-primary-soft"
          )}
        >
          <p className="text-sm text-muted">Lợi nhuận ròng dự kiến</p>
          <p
            data-cf-tp-net-profit
            className={cn(
              "mt-1 text-h3 font-bold whitespace-nowrap tabular-nums",
              result.totalNetProfitVnd < 0
                ? "text-danger"
                : result.portfolioNetMarginPercent < result.safetyBufferPercent
                  ? "text-warning"
                  : "text-primary"
            )}
          >
            {formatSignedVnd(result.totalNetProfitVnd)}
          </p>
          <p className="mt-0.5 text-sm text-fg tabular-nums">
            Biên ròng {formatViPercent1(result.portfolioNetMarginPercent)} (sau chi phí cố định)
          </p>
        </div>

        <div className="min-w-0 rounded-md bg-surface p-4">
          <p className="text-sm text-muted">Kiểm tra biên &amp; mốc mở rộng</p>
          <p data-cf-tp-health className="mt-1 text-h3 font-bold text-fg tabular-nums">
            {safeTierCount}/{result.tiers.length} bậc · {safeStretchCount}/{result.sortedStretchGoals.length} mốc
          </p>
          <p className="mt-0.5 text-sm text-muted">
            {!hasTierMarginAlert && !hasStretchAlert
              ? "Toàn bộ bậc và mốc nằm trong vùng an toàn"
              : `${result.negativeTierCount + result.thinTierCount} bậc cần xem · ${result.dangerStretchGoalCount + result.warningStretchGoalCount} mốc cảnh báo`}
          </p>
        </div>
      </div>

      {/* Live Warnings (zero noise when everything is healthy) */}
      {result.hasAnyPii && (
        <Callout tone="danger" role="alert" title="Cảnh báo bảo vệ dữ liệu cá nhân (Nghị định 13)">
          <span data-cf-tp-pii-warning>
            Phát hiện thông tin cá nhân (SĐT, CCCD, STK, email hoặc mã đối chiếu GV) trong tên bậc quà hoặc mốc mở rộng.
            Give sẽ tự động thay bằng nhãn an toàn khi xuất CSV và khi chuyển bản nháp sang /tao-chien-dich.
          </span>
        </Callout>
      )}

      {result.negativeTierCount > 0 && (
        <Callout tone="danger" role="status" title="Cảnh báo: Có bậc quà bị lỗ trên mỗi suất">
          <span data-cf-tp-negative-alert>
            Hiện có {result.negativeTierCount} bậc quà có giá bán thấp hơn tổng giá vốn và phí vận chuyển nội địa. Hãy
            tăng giá bậc quà hoặc tối ưu đóng gói/ship trước khi mở quỹ.
          </span>
        </Callout>
      )}

      {result.negativeTierCount === 0 && result.thinTierCount > 0 && (
        <Callout tone="warning" role="status" title={`Lưu ý: Có ${result.thinTierCount} bậc quà biên lợi nhuận mỏng`}>
          <span data-cf-tp-thin-alert>
            Biên ròng mỗi suất dưới {THIN_TIER_MARGIN_PERCENT}% dễ bị hụt tiền khi phát sinh chi phí in bù hoặc vận
            chuyển liên tỉnh.
          </span>
        </Callout>
      )}

      {result.dangerStretchGoalCount > 0 && (
        <Callout tone="danger" role="status" title="Cảnh báo: Mốc mở rộng (Stretch Goal) làm âm biên lợi nhuận">
          <span data-cf-tp-stretch-danger-alert>
            Có {result.dangerStretchGoalCount} mốc mở rộng có chi phí nâng cấp cộng dồn vượt quá khả năng chịu tải của
            bậc quà hoặc làm dự án bị lỗ. Hãy kiểm tra mức nâng cấp tối đa an toàn bên dưới.
          </span>
        </Callout>
      )}

      {result.dangerStretchGoalCount === 0 && result.warningStretchGoalCount > 0 && (
        <Callout
          tone="warning"
          role="status"
          title={`Lưu ý: Mốc mở rộng đẩy biên ròng xuống dưới ngưỡng đệm ${formatViPercent1(result.safetyBufferPercent)}`}
        >
          <span data-cf-tp-stretch-warning-alert>
            Có {result.warningStretchGoalCount} mốc mở rộng làm giảm biên dự phòng an toàn. Hãy cân nhắc giảm chi phí
            nâng cấp mỗi sản phẩm hoặc dời mốc mở khóa lên cao hơn.
          </span>
        </Callout>
      )}

      {result.overflowCapped && (
        <Callout tone="warning" role="status" title="Giá trị vượt ngưỡng tối đa">
          Một số tổng tiền đã được giới hạn an toàn ở {formatVnd(MAX_SAFE_CALC_VND)}.
        </Callout>
      )}

      {/* Goal Sync & Safety Buffer Controls */}
      <div className="grid gap-4 rounded-md bg-surface p-4 sm:grid-cols-3">
        <Field
          htmlFor="cf-tp-base-goal"
          label="Mục tiêu gọi vốn gốc (VND)"
          hintId="cf-tp-base-goal-hint"
          hint={
            baseGoalOverrideVnd === null && baseGoalDraft === null
              ? "Đang đồng bộ tự động từ bảng tính dự toán."
              : "Đang dùng mức mục tiêu tự chỉnh cho thang bậc quà."
          }
          error={baseGoalError || undefined}
        >
          <Input
            id="cf-tp-base-goal"
            name="tierPlannerBaseGoalVnd"
            type="text"
            inputMode="numeric"
            enterKeyHint="next"
            aria-describedby="cf-tp-base-goal-hint"
            aria-invalid={Boolean(baseGoalError) || undefined}
            value={baseGoalDraft ?? formatGroupedInteger(effectiveBaseGoalVnd)}
            onChange={(e) => handleBaseGoalChange(e.target.value)}
            onBlur={handleBaseGoalBlur}
            className="bg-raised tabular-nums"
          />
        </Field>

        <Field
          htmlFor="cf-tp-safety-buffer"
          label="Ngưỡng đệm biên an toàn (%)"
          hintId="cf-tp-safety-buffer-hint"
          hint={`Khung ${MIN_SAFETY_BUFFER_PERCENT}%-${MAX_SAFETY_BUFFER_PERCENT}% (cảnh báo khi Stretch Goal giảm dưới mức này).`}
          error={safetyBufferError || undefined}
        >
          <Input
            id="cf-tp-safety-buffer"
            name="tierPlannerSafetyBufferPercent"
            type="text"
            inputMode="decimal"
            enterKeyHint="next"
            aria-describedby="cf-tp-safety-buffer-hint"
            aria-invalid={Boolean(safetyBufferError) || undefined}
            value={safetyBufferDraft}
            onChange={(e) => handleSafetyBufferChange(e.target.value)}
            onBlur={handleSafetyBufferBlur}
            className="bg-raised tabular-nums"
          />
        </Field>

        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-medium text-fg">Chi phí cố định áp dụng</span>
            <InfoTip
              id="cf-tp-fixed-cost-info"
              label="Giải thích chi phí cố định đồng bộ từ bảng tính"
              variant="info"
              className="shrink-0"
            >
              Đồng bộ trực tiếp từ ô Chi phí cố định (thiết kế, khuôn mẫu, bản in thử) ở bảng tính phía trên để tính lợi
              nhuận ròng thực tế.
            </InfoTip>
          </div>
          <p className="text-h3 font-bold whitespace-nowrap text-fg tabular-nums">
            {formatVnd(result.fixedSetupCostVnd)}
          </p>
          {(baseGoalOverrideVnd !== null || baseGoalDraft !== null) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleSyncBaseGoal}
              className="min-h-11 px-2 text-primary print:hidden"
              data-cf-tp-sync-goal
            >
              Đồng bộ mục tiêu ({formatVnd(calcResult.minimumGoalVnd)})
            </Button>
          )}
        </div>
      </div>

      {/* Sub-section 1: Editable 3-5 Reward Tiers */}
      <div className="space-y-4" data-cf-tp-tiers-section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h4 className="text-base font-semibold text-fg">
              1. Thang bậc quà ủng hộ ({MIN_REWARD_TIERS}-{MAX_REWARD_TIERS} bậc)
            </h4>
            <Badge tone="neutral" data-cf-tp-tier-count>
              {tiers.length}/{MAX_REWARD_TIERS} bậc
            </Badge>
            <InfoTip
              id="cf-tp-tiers-info"
              label="Giải thích cách nhập giá vốn và giới hạn suất từng bậc quà"
              variant="help"
              className="shrink-0"
            >
              Giá vốn/suất là tổng chi phí sản xuất + đóng gói cho 1 suất của bậc đó (ví dụ Combo 3 bộ gồm giá vốn của 3
              sản phẩm). Cột SL SP/suất giúp nhân chính xác chi phí nâng cấp Stretch Goal cho các gói Combo nhóm.
            </InfoTip>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleAddTier}
            disabled={tiers.length >= MAX_REWARD_TIERS}
            className="min-h-11 print:hidden"
            data-cf-tp-add-tier
          >
            + Thêm bậc quà
          </Button>
        </div>

        <div className="space-y-3">
          {tiers.map((tier, idx) => {
            const calc = tierResultById.get(tier.id)
            const draft = tierDrafts[tier.id] ?? tierToDraftStrings(tier)
            const priceErr = tierErrors[`cf-tp-tier-${tier.id}-priceVnd`]
            const cogsErr = tierErrors[`cf-tp-tier-${tier.id}-unitCogsVnd`]
            const shipErr = tierErrors[`cf-tp-tier-${tier.id}-domesticShippingVnd`]
            const unitsErr = tierErrors[`cf-tp-tier-${tier.id}-unitsPerPack`]
            const capErr = tierErrors[`cf-tp-tier-${tier.id}-quantityCap`]
            const backersErr = tierErrors[`cf-tp-tier-${tier.id}-estimatedBackers`]

            return (
              <div
                key={tier.id}
                data-cf-tp-tier-row={tier.id}
                data-cf-tp-tier-health={calc?.marginHealth ?? "healthy"}
                className="min-w-0 space-y-3 rounded-md bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-fg">Bậc #{idx + 1}</span>
                    {calc && (
                      <Badge tone={calc.marginHealthTone} data-cf-tp-tier-badge={tier.id}>
                        {calc.marginHealthLabel}
                      </Badge>
                    )}
                    {calc && (
                      <span
                        data-cf-tp-tier-margin={tier.id}
                        className={cn(
                          "text-sm font-semibold whitespace-nowrap tabular-nums",
                          calc.marginHealth === "negative"
                            ? "text-danger"
                            : calc.marginHealth === "thin"
                              ? "text-warning"
                              : "text-primary"
                        )}
                      >
                        Biên/suất: {formatSignedVnd(calc.netMarginPerBackerVnd)} (
                        {formatViPercent1(calc.netMarginPercent)})
                      </span>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRemoveTier(tier.id)}
                    disabled={tiers.length <= MIN_REWARD_TIERS}
                    aria-label={`Xóa bậc quà ${idx + 1}`}
                    className="min-h-11 text-muted hover:text-danger print:hidden"
                    data-cf-tp-remove-tier={tier.id}
                  >
                    Xóa bậc
                  </Button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  <div className="min-w-0 sm:col-span-2 lg:col-span-2">
                    <Field
                      htmlFor={`cf-tp-tier-${tier.id}-name`}
                      label="Tên bậc quà"
                      error={calc?.namePii.hasPii ? "Không đưa SĐT, CCCD, STK hoặc mã GV vào tên bậc quà." : undefined}
                    >
                      <Input
                        id={`cf-tp-tier-${tier.id}-name`}
                        name={`tierName_${tier.id}`}
                        type="text"
                        maxLength={MAX_TIER_NAME_LENGTH}
                        aria-invalid={calc?.namePii.hasPii || undefined}
                        value={tier.name}
                        onChange={(e) => handleTierNameChange(tier.id, e.target.value)}
                        className="bg-raised"
                      />
                    </Field>
                  </div>

                  <Field htmlFor={`cf-tp-tier-${tier.id}-priceVnd`} label="Giá bậc (VND)" error={priceErr}>
                    <Input
                      id={`cf-tp-tier-${tier.id}-priceVnd`}
                      name={`tierPrice_${tier.id}`}
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="next"
                      aria-invalid={Boolean(priceErr) || undefined}
                      value={draft.priceVnd}
                      onChange={(e) => handleTierNumericChange(tier.id, "priceVnd", e.target.value, MAX_TIER_PRICE_VND)}
                      onBlur={() => handleTierNumericBlur(tier.id, "priceVnd", "giá bậc quà", 0, MAX_TIER_PRICE_VND)}
                      className="bg-raised tabular-nums"
                    />
                  </Field>

                  <Field htmlFor={`cf-tp-tier-${tier.id}-unitCogsVnd`} label="Giá vốn / suất (VND)" error={cogsErr}>
                    <Input
                      id={`cf-tp-tier-${tier.id}-unitCogsVnd`}
                      name={`tierCogs_${tier.id}`}
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="next"
                      aria-invalid={Boolean(cogsErr) || undefined}
                      value={draft.unitCogsVnd}
                      onChange={(e) =>
                        handleTierNumericChange(tier.id, "unitCogsVnd", e.target.value, MAX_TIER_COGS_VND)
                      }
                      onBlur={() =>
                        handleTierNumericBlur(tier.id, "unitCogsVnd", "giá vốn mỗi suất", 0, MAX_TIER_COGS_VND)
                      }
                      className="bg-raised tabular-nums"
                    />
                  </Field>

                  <Field
                    htmlFor={`cf-tp-tier-${tier.id}-domesticShippingVnd`}
                    label="Ship nội địa (VND)"
                    error={shipErr}
                  >
                    <Input
                      id={`cf-tp-tier-${tier.id}-domesticShippingVnd`}
                      name={`tierShip_${tier.id}`}
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="next"
                      aria-invalid={Boolean(shipErr) || undefined}
                      value={draft.domesticShippingVnd}
                      onChange={(e) =>
                        handleTierNumericChange(tier.id, "domesticShippingVnd", e.target.value, MAX_TIER_SHIPPING_VND)
                      }
                      onBlur={() =>
                        handleTierNumericBlur(
                          tier.id,
                          "domesticShippingVnd",
                          "phí ship nội địa",
                          0,
                          MAX_TIER_SHIPPING_VND
                        )
                      }
                      className="bg-raised tabular-nums"
                    />
                  </Field>

                  <Field htmlFor={`cf-tp-tier-${tier.id}-unitsPerPack`} label="SL SP / suất" error={unitsErr}>
                    <Input
                      id={`cf-tp-tier-${tier.id}-unitsPerPack`}
                      name={`tierUnits_${tier.id}`}
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="next"
                      aria-invalid={Boolean(unitsErr) || undefined}
                      value={draft.unitsPerPack}
                      onChange={(e) =>
                        handleTierNumericChange(tier.id, "unitsPerPack", e.target.value, MAX_TIER_UNITS_PER_PACK)
                      }
                      onBlur={() =>
                        handleTierNumericBlur(
                          tier.id,
                          "unitsPerPack",
                          "số sản phẩm mỗi suất",
                          1,
                          MAX_TIER_UNITS_PER_PACK
                        )
                      }
                      className="bg-raised tabular-nums"
                    />
                  </Field>
                </div>

                <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
                  <Field
                    htmlFor={`cf-tp-tier-${tier.id}-quantityCap`}
                    label="Giới hạn suất (để trống = không giới hạn)"
                    error={capErr}
                  >
                    <Input
                      id={`cf-tp-tier-${tier.id}-quantityCap`}
                      name={`tierCap_${tier.id}`}
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="next"
                      placeholder="Không giới hạn"
                      aria-invalid={Boolean(capErr) || undefined}
                      value={draft.quantityCap}
                      onChange={(e) =>
                        handleTierNumericChange(tier.id, "quantityCap", e.target.value, MAX_TIER_QUANTITY_CAP)
                      }
                      onBlur={() =>
                        handleTierNumericBlur(tier.id, "quantityCap", "giới hạn suất", 0, MAX_TIER_QUANTITY_CAP)
                      }
                      className="bg-raised tabular-nums"
                    />
                  </Field>

                  <Field
                    htmlFor={`cf-tp-tier-${tier.id}-estimatedBackers`}
                    label="Người ủng hộ dự kiến"
                    hintId={`cf-tp-tier-${tier.id}-backers-hint`}
                    hint={
                      calc?.cappedByLimit && calc.quantityCap !== null
                        ? `Đang áp trần theo giới hạn ${formatGroupedInteger(calc.quantityCap)} suất.`
                        : undefined
                    }
                    error={backersErr}
                  >
                    <Input
                      id={`cf-tp-tier-${tier.id}-estimatedBackers`}
                      name={`tierBackers_${tier.id}`}
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="done"
                      aria-describedby={calc?.cappedByLimit ? `cf-tp-tier-${tier.id}-backers-hint` : undefined}
                      aria-invalid={Boolean(backersErr) || undefined}
                      value={draft.estimatedBackers}
                      onChange={(e) =>
                        handleTierNumericChange(tier.id, "estimatedBackers", e.target.value, MAX_TIER_ESTIMATED_BACKERS)
                      }
                      onBlur={() =>
                        handleTierNumericBlur(
                          tier.id,
                          "estimatedBackers",
                          "số người ủng hộ dự kiến",
                          0,
                          MAX_TIER_ESTIMATED_BACKERS
                        )
                      }
                      className="bg-raised tabular-nums"
                    />
                  </Field>

                  {calc && (
                    <div className="min-w-0 space-y-0.5 rounded bg-raised px-3 py-2 text-sm tabular-nums">
                      <p className="text-muted">
                        Doanh thu:{" "}
                        <span className="font-semibold whitespace-nowrap text-fg">{formatVnd(calc.revenueVnd)}</span> (
                        {formatViPercent1(calc.revenueMixSharePercent)})
                      </p>
                      <p className="text-muted">
                        Lãi gộp bậc:{" "}
                        <span
                          className={cn(
                            "font-semibold whitespace-nowrap",
                            calc.totalNetProfitVnd < 0 ? "text-danger" : "text-primary"
                          )}
                        >
                          {formatSignedVnd(calc.totalNetProfitVnd)}
                        </span>
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Collapsible compact comparison table (responsive-table + progressive disclosure) */}
        <details className="group border-t border-border pt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
            <span>Xem bảng tổng hợp so sánh các bậc quà</span>
            <ChevronDownIcon
              width={16}
              height={16}
              className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="mt-3">
            <Table regionLabel="Bảng tổng hợp biên lợi nhuận và tỷ trọng doanh thu theo bậc quà" scrollHint>
              <TableCaption className="sr-only">
                Đối chiếu giá bán, chi phí trực tiếp, biên ròng mỗi suất, tỷ trọng doanh thu và tổng lãi từng bậc quà.
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Bậc quà</TableHead>
                  <TableHead numeric>Giá bậc</TableHead>
                  <TableHead numeric>Vốn + Ship</TableHead>
                  <TableHead numeric>Biên/suất</TableHead>
                  <TableHead numeric>Người ủng hộ</TableHead>
                  <TableHead numeric>Tỷ trọng DT</TableHead>
                  <TableHead numeric>Doanh thu</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.tiers.map((tier) => (
                  <TableRow key={tier.id}>
                    <TableHead scope="row" className="font-semibold text-fg">
                      {tier.name}
                    </TableHead>
                    <TableCell numeric className="whitespace-nowrap">
                      {formatVnd(tier.priceVnd)}
                    </TableCell>
                    <TableCell numeric className="whitespace-nowrap">
                      {formatVnd(tier.totalCostPerBackerVnd)}
                    </TableCell>
                    <TableCell
                      numeric
                      className={cn(
                        "font-semibold whitespace-nowrap",
                        tier.marginHealth === "negative"
                          ? "text-danger"
                          : tier.marginHealth === "thin"
                            ? "text-warning"
                            : "text-primary"
                      )}
                    >
                      {formatSignedVnd(tier.netMarginPerBackerVnd)} ({formatViPercent1(tier.netMarginPercent)})
                    </TableCell>
                    <TableCell numeric className="whitespace-nowrap">
                      {formatGroupedInteger(tier.effectiveBackers)}
                    </TableCell>
                    <TableCell numeric className="whitespace-nowrap">
                      {formatViPercent1(tier.revenueMixSharePercent)}
                    </TableCell>
                    <TableCell numeric className="font-semibold whitespace-nowrap">
                      {formatVnd(tier.revenueVnd)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableHead scope="row" className="font-semibold text-fg">
                    Tổng cộng ({result.tiers.length} bậc)
                  </TableHead>
                  <TableCell numeric className="whitespace-nowrap">
                    BQ {formatVnd(result.weightedAveragePledgeVnd)}
                  </TableCell>
                  <TableCell numeric className="whitespace-nowrap">
                    {formatVnd(result.totalDirectCostVnd)}
                  </TableCell>
                  <TableCell numeric className="font-semibold whitespace-nowrap">
                    {formatViPercent1(result.portfolioContributionMarginPercent)}
                  </TableCell>
                  <TableCell numeric className="whitespace-nowrap">
                    {formatGroupedInteger(result.totalBackers)}
                  </TableCell>
                  <TableCell numeric className="whitespace-nowrap">
                    100,0%
                  </TableCell>
                  <TableCell numeric className="font-bold whitespace-nowrap text-primary">
                    {formatVnd(result.totalRevenueVnd)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </details>
      </div>

      {/* Sub-section 2: Editable 2-3 Stretch Goals */}
      <div className="space-y-4 border-t border-border pt-6" data-cf-tp-stretch-section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h4 className="text-base font-semibold text-fg">
              2. Mốc mở rộng Stretch Goals ({MIN_STRETCH_GOALS}-{MAX_STRETCH_GOALS} mốc)
            </h4>
            <Badge tone="neutral" data-cf-tp-sg-count>
              {stretchGoals.length}/{MAX_STRETCH_GOALS} mốc
            </Badge>
            <InfoTip
              id="cf-tp-sg-info"
              label="Giải thích cách tính chi phí cộng dồn mốc mở rộng Stretch Goals"
              variant="help"
              className="shrink-0"
            >
              Khi đạt mốc 150%, bạn phải giao quà nâng cấp của cả mốc 120% lẫn 150% cho toàn bộ sản phẩm đã gọi vốn.
              Công cụ tự cộng dồn chi phí nâng cấp theo thứ tự % mục tiêu và cảnh báo ngay nếu biên lợi nhuận ròng rơi
              xuống dưới ngưỡng an toàn {formatViPercent1(result.safetyBufferPercent)}.
            </InfoTip>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleAddStretchGoal}
            disabled={stretchGoals.length >= MAX_STRETCH_GOALS}
            className="min-h-11 print:hidden"
            data-cf-tp-add-sg
          >
            + Thêm mốc mở rộng
          </Button>
        </div>

        <div className="space-y-3">
          {stretchGoals.map((goal, idx) => {
            const calc = stretchResultById.get(goal.id)
            const draft = stretchDrafts[goal.id] ?? stretchToDraftStrings(goal)
            const pctErr = stretchErrors[`cf-tp-sg-${goal.id}-targetPercentOfBaseGoal`]
            const costErr = stretchErrors[`cf-tp-sg-${goal.id}-addedCostPerUnitVnd`]

            return (
              <div
                key={goal.id}
                data-cf-tp-sg-row={goal.id}
                data-cf-tp-sg-status={calc?.status ?? "safe"}
                className="min-w-0 space-y-3 rounded-md bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold whitespace-nowrap text-fg tabular-nums">
                      Mốc #{calc?.unlockOrder ?? idx + 1} ·{" "}
                      {calc?.targetPercentOfBaseGoal ?? goal.targetPercentOfBaseGoal}% (
                      {formatVnd(calc?.targetRevenueVnd ?? 0)})
                    </span>
                    {calc && (
                      <Badge tone={calc.statusTone} data-cf-tp-sg-badge={goal.id}>
                        {calc.statusLabel}
                      </Badge>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRemoveStretchGoal(goal.id)}
                    disabled={stretchGoals.length <= MIN_STRETCH_GOALS}
                    aria-label={`Xóa mốc mở rộng ${idx + 1}`}
                    className="min-h-11 text-muted hover:text-danger print:hidden"
                    data-cf-tp-remove-sg={goal.id}
                  >
                    Xóa mốc
                  </Button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="min-w-0 sm:col-span-2">
                    <Field
                      htmlFor={`cf-tp-sg-${goal.id}-title`}
                      label="Quà nâng cấp khi mở khóa"
                      error={
                        calc?.titlePii.hasPii ? "Không đưa SĐT, CCCD, STK hoặc mã GV vào tên mốc mở rộng." : undefined
                      }
                    >
                      <Input
                        id={`cf-tp-sg-${goal.id}-title`}
                        name={`sgTitle_${goal.id}`}
                        type="text"
                        maxLength={MAX_STRETCH_GOAL_TITLE_LENGTH}
                        aria-invalid={calc?.titlePii.hasPii || undefined}
                        value={goal.title}
                        onChange={(e) => handleStretchTitleChange(goal.id, e.target.value)}
                        className="bg-raised"
                      />
                    </Field>
                  </div>

                  <Field
                    htmlFor={`cf-tp-sg-${goal.id}-targetPercentOfBaseGoal`}
                    label="Mốc mở khóa (% mục tiêu)"
                    error={pctErr}
                  >
                    <Input
                      id={`cf-tp-sg-${goal.id}-targetPercentOfBaseGoal`}
                      name={`sgPercent_${goal.id}`}
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="next"
                      aria-invalid={Boolean(pctErr) || undefined}
                      value={draft.targetPercentOfBaseGoal}
                      onChange={(e) =>
                        handleStretchNumericChange(
                          goal.id,
                          "targetPercentOfBaseGoal",
                          e.target.value,
                          MIN_STRETCH_TARGET_PERCENT,
                          MAX_STRETCH_TARGET_PERCENT
                        )
                      }
                      onBlur={() =>
                        handleStretchNumericBlur(
                          goal.id,
                          "targetPercentOfBaseGoal",
                          "tỷ lệ % mốc mở rộng",
                          MIN_STRETCH_TARGET_PERCENT,
                          MAX_STRETCH_TARGET_PERCENT
                        )
                      }
                      className="bg-raised tabular-nums"
                    />
                  </Field>

                  <Field
                    htmlFor={`cf-tp-sg-${goal.id}-addedCostPerUnitVnd`}
                    label="Chi phí nâng cấp / SP (VND)"
                    error={costErr}
                  >
                    <Input
                      id={`cf-tp-sg-${goal.id}-addedCostPerUnitVnd`}
                      name={`sgCost_${goal.id}`}
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="done"
                      aria-invalid={Boolean(costErr) || undefined}
                      value={draft.addedCostPerUnitVnd}
                      onChange={(e) =>
                        handleStretchNumericChange(
                          goal.id,
                          "addedCostPerUnitVnd",
                          e.target.value,
                          0,
                          MAX_STRETCH_UPGRADE_COST_VND
                        )
                      }
                      onBlur={() =>
                        handleStretchNumericBlur(
                          goal.id,
                          "addedCostPerUnitVnd",
                          "chi phí nâng cấp mỗi sản phẩm",
                          0,
                          MAX_STRETCH_UPGRADE_COST_VND
                        )
                      }
                      className="bg-raised tabular-nums"
                    />
                  </Field>
                </div>

                {calc && (
                  <div className="space-y-1.5 rounded bg-raised px-3 py-2.5 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 tabular-nums">
                      <span className="text-muted">
                        Cộng dồn nâng cấp:{" "}
                        <span className="font-semibold whitespace-nowrap text-fg">
                          {formatVnd(calc.cumulativeAddedCostPerUnitVnd)}/SP
                        </span>{" "}
                        · Tổng chi mở rộng ({formatGroupedInteger(calc.projectedUnitsAtMilestone)} SP):{" "}
                        <span className="font-semibold whitespace-nowrap text-fg">
                          {formatVnd(calc.cumulativeUpgradeCostVnd)}
                        </span>
                      </span>
                      <span
                        data-cf-tp-sg-margin={goal.id}
                        className={cn(
                          "font-semibold whitespace-nowrap",
                          calc.status === "danger"
                            ? "text-danger"
                            : calc.status === "warning"
                              ? "text-warning"
                              : "text-primary"
                        )}
                      >
                        Lãi ròng còn lại: {formatSignedVnd(calc.netProfitAfterStretchVnd)} (
                        {formatViPercent1(calc.netMarginAfterStretchPercent)})
                      </span>
                    </div>

                    {calc.warningMessage && (
                      <p
                        data-cf-tp-sg-warning={goal.id}
                        className={cn(
                          "flex items-start gap-1.5 text-sm font-medium",
                          calc.status === "danger" ? "text-danger" : "text-warning"
                        )}
                      >
                        <AlertCircleIcon width={16} height={16} className="mt-0.5 shrink-0" />
                        <span>{calc.warningMessage}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Actions: CWE-598-safe sessionStorage handoff + CSV export */}
      <div className="space-y-3 border-t border-border pt-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center print:hidden">
          <div className="flex items-center gap-2 max-sm:w-full">
            <ButtonLink
              href="/tao-chien-dich?kind=creative"
              prefetch={false}
              variant="secondary"
              size="lg"
              onClick={handleHandoffToLaunch}
              className="h-auto min-h-13 py-2 text-center max-sm:flex-1"
              data-cf-tp-handoff-cta
            >
              <SparkIcon width={20} height={20} className="shrink-0" />
              <span>Đem bậc quà &amp; mốc mở rộng sang tạo dự án</span>
            </ButtonLink>
            <InfoTip
              id="cf-tp-handoff-info"
              label="Giải thích cách chuyển bậc quà và mốc mở rộng qua sessionStorage"
              className="shrink-0"
            >
              Chỉ lưu mục tiêu VND, tóm tắt và danh sách bậc quà/mốc mở rộng công khai vào sessionStorage của tab hiện
              tại (không đưa dữ liệu tài chính hay tên bậc quà lên URL, không kèm giá vốn nội bộ, và tự lọc thông tin cá
              nhân theo Nghị định 13).
            </InfoTip>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="lg"
            onClick={handleExportCsv}
            className="max-sm:w-full"
            data-cf-tp-export-csv
          >
            <DownloadIcon width={20} height={20} />
            Tải CSV bậc quà &amp; mốc mở rộng
          </Button>
        </div>

        <p
          role={statusIsError ? "alert" : "status"}
          aria-live="polite"
          data-cf-tp-status
          className={cn(
            "flex items-center gap-2 text-sm",
            statusMessage ? (statusIsError ? "text-danger" : "text-primary") : "sr-only"
          )}
        >
          {statusMessage && !statusIsError && <CheckIcon width={16} height={16} className="shrink-0" />}
          <span>{statusMessage}</span>
        </p>

        {/* Progressive disclosure preview of the handoff outline */}
        <details className="group border-t border-border pt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
            <span>Xem trước tóm tắt &amp; khung mô tả sẽ mang sang /tao-chien-dich</span>
            <ChevronDownIcon
              width={16}
              height={16}
              className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="mt-2 space-y-2 rounded-md bg-surface p-3 text-sm">
            <p className="font-semibold text-fg" data-cf-tp-handoff-summary-preview>
              {handoffSummaryPreview}
            </p>
            <pre
              data-cf-tp-handoff-story-preview
              className="overflow-x-auto font-sans text-sm break-words whitespace-pre-wrap text-muted"
            >
              {handoffStoryPreview}
            </pre>
          </div>
        </details>
      </div>
    </section>
  )
}
