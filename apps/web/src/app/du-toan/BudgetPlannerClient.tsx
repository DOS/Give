"use client"

import { useMemo, useRef, useState, useSyncExternalStore } from "react"

import {
  buildLaunchReturnPath,
  MAX_LAUNCH_DRAFT_GOAL_VND,
  MAX_LAUNCH_DRAFT_TITLE_LENGTH,
  writeLaunchDraftSession,
} from "@/app/tao-chien-dich/launch-draft"
import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import { CheckIcon, CloseIcon, DownloadIcon, LedgerIcon, PrinterIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { FIELD_CONTROL_CLASS, Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import { Progress } from "@/components/ui/Progress"
import {
  balanceLastMilestone,
  BUDGET_CATEGORIES,
  BUDGET_DECREE93_REMINDERS,
  BUDGET_PLANNER_PRESETS,
  BUDGET_PLANNER_STORAGE_KEY,
  type BudgetCampaignType,
  type BudgetCategoryId,
  type BudgetLineItem,
  type BudgetPlanDraft,
  type BudgetPresetId,
  buildBudgetCsv,
  buildBudgetCsvFilename,
  buildMarkdownBudgetSummary,
  buildPlainTextBudgetSummary,
  clampPercent,
  clampQuantity,
  computeShareBps,
  createDraftFromPreset,
  type DisbursementMilestone,
  evaluateBudgetPlan,
  formatBpsPercent,
  formatBudgetItemShare,
  formatContingencyShare,
  formatVndBigInt,
  formatVndEditableDigits,
  getBudgetPreset,
  getProofTypeMeta,
  MAX_LINE_ITEMS,
  MAX_MILESTONES,
  type MilestoneAllocationMode,
  normalizeVndDigitString,
  parseStoredBudgetDraft,
  PROOF_TYPES,
  type ProofTypeId,
  sanitizeBudgetText,
  serializeBudgetDraft,
} from "@/lib/budget-planner"
import { triggerBlobDownload } from "@/lib/client-download"
import { detectTextPiiKinds, formatPiiKindLabels, type PiiKind } from "@/lib/pii-guard"
import { cn } from "@/lib/utils"

import { BudgetCardExportButton } from "./BudgetCardExportButton"

const storageListeners = new Set<() => void>()

function emitStorageChange(): void {
  for (const listener of storageListeners) {
    listener()
  }
}

function subscribeBudgetStorage(onStoreChange: () => void): () => void {
  storageListeners.add(onStoreChange)
  if (typeof window === "undefined") {
    return () => {
      storageListeners.delete(onStoreChange)
    }
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === BUDGET_PLANNER_STORAGE_KEY) {
      onStoreChange()
    }
  }
  window.addEventListener("storage", handleStorage)
  return () => {
    storageListeners.delete(onStoreChange)
    window.removeEventListener("storage", handleStorage)
  }
}

function readRawLocalBudget(): string {
  try {
    if (typeof window === "undefined" || !window.localStorage) return ""
    return window.localStorage.getItem(BUDGET_PLANNER_STORAGE_KEY) ?? ""
  } catch {
    return ""
  }
}

function getServerBudgetSnapshot(): string {
  return ""
}

function writeLocalBudget(draft: BudgetPlanDraft): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false
    window.localStorage.setItem(BUDGET_PLANNER_STORAGE_KEY, serializeBudgetDraft(draft))
    emitStorageChange()
    return true
  } catch {
    // Ignore storage quota or private-browsing exceptions gracefully.
    return false
  }
}

function removeLocalBudget(): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false
    window.localStorage.removeItem(BUDGET_PLANNER_STORAGE_KEY)
    emitStorageChange()
    return true
  } catch {
    // Ignore storage access errors gracefully.
    return false
  }
}

/**
 * Scrubs control/HTML characters and accidental PII tokens (email addresses,
 * Vietnamese phone numbers, and 9+ digit bank-account / CCCD sequences) before
 * placing a draft campaign title into `/tao-chien-dich` query parameters.
 */
export function sanitizeBudgetLaunchTitle(rawTitle: string): string {
  const base = sanitizeBudgetText(rawTitle, MAX_LAUNCH_DRAFT_TITLE_LENGTH * 2)
  if (!base) return ""
  const scrubbed = base
    .replace(/\S+@\S+\.\S+/g, " ")
    .replace(/(?<!\d)\d{9,}(?!\d)/g, " ")
    .replace(/(?<![\d+])(?:\+?84|0)(?:[\s.-]*\d){8,11}(?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  return scrubbed.slice(0, MAX_LAUNCH_DRAFT_TITLE_LENGTH).trim()
}

/**
 * Builds the validated `/tao-chien-dich` href carrying only structured non-PII
 * parameters (`kind` and whole-VND `goal`); free-form `title` is handed off via
 * same-tab `sessionStorage` (`DOS/Give#798` & `DOS/Give#819`).
 */
export function buildBudgetLaunchHref(
  draft: Pick<BudgetPlanDraft, "campaignType" | "campaignTitle">,
  grandTotalVnd: bigint,
  options?: { preSanitized?: boolean }
): string {
  const title = options?.preSanitized ? draft.campaignTitle : sanitizeBudgetLaunchTitle(draft.campaignTitle)
  const goal = grandTotalVnd > 0n && grandTotalVnd <= BigInt(MAX_LAUNCH_DRAFT_GOAL_VND) ? Number(grandTotalVnd) : null
  return buildLaunchReturnPath({
    kind: draft.campaignType,
    title,
    goal,
    explicitKind: true,
  })
}

/**
 * 100% browser-local transparent campaign budget & milestone planner
 * (`/du-toan`, DOS/Give#551).
 *
 * Strict invariants:
 * - Zero `fetch()`, zero server actions, zero uploads, zero PII persisted.
 * - Exact `BigInt` VND arithmetic via `evaluateBudgetPlan`.
 * - Resilient `try/catch` `localStorage` draft persistence with one-tap reset
 *   and automatic in-memory fallback if storage writes throw.
 * - Semantic Give design tokens only, zero nested `.card .card`, `min-w-0` on
 *   every grid child, `min-h-11` interactive targets, `tabular-nums`, polite
 *   `aria-live` announcer, and clean A4 print support.
 */
export function BudgetPlannerClient() {
  const rawStoredState = useSyncExternalStore(subscribeBudgetStorage, readRawLocalBudget, getServerBudgetSnapshot)
  // In-memory fallback only when localStorage writes throw (e.g. private browsing).
  const [fallbackDraft, setFallbackDraft] = useState<BudgetPlanDraft | null>(null)
  const [liveMessage, setLiveMessage] = useState<string>("")
  const nextIdCounterRef = useRef<number>(1)

  const draft = useMemo<BudgetPlanDraft>(() => {
    if (fallbackDraft !== null) return fallbackDraft
    const parsed = parseStoredBudgetDraft(rawStoredState)
    return parsed ?? createDraftFromPreset("scholarship")
  }, [fallbackDraft, rawStoredState])

  const evaluation = useMemo(() => evaluateBudgetPlan(draft), [draft])
  const detectedPiiKinds = useMemo<PiiKind[]>(() => {
    const kinds = new Set<PiiKind>()
    const collect = (text: string) => {
      for (const kind of detectTextPiiKinds(text)) {
        kinds.add(kind)
      }
    }
    collect(draft.campaignTitle)
    for (const item of draft.items) {
      collect(item.label)
      collect(item.notes)
    }
    for (const milestone of draft.milestones) {
      collect(milestone.title)
      collect(milestone.plannedPhase)
    }
    return Array.from(kinds)
  }, [draft.campaignTitle, draft.items, draft.milestones])
  const plainSummary = useMemo(() => buildPlainTextBudgetSummary(draft, evaluation), [draft, evaluation])
  const markdownSummary = useMemo(() => buildMarkdownBudgetSummary(draft, evaluation), [draft, evaluation])
  const scrubbedLaunchTitle = useMemo(() => sanitizeBudgetLaunchTitle(draft.campaignTitle), [draft.campaignTitle])
  const launchGoalVnd = useMemo(
    () =>
      evaluation.grandTotalVnd > 0n && evaluation.grandTotalVnd <= BigInt(MAX_LAUNCH_DRAFT_GOAL_VND)
        ? Number(evaluation.grandTotalVnd)
        : null,
    [evaluation.grandTotalVnd]
  )
  const launchHref = useMemo(
    () =>
      buildBudgetLaunchHref(
        { campaignType: draft.campaignType, campaignTitle: scrubbedLaunchTitle },
        evaluation.grandTotalVnd,
        { preSanitized: true }
      ),
    [draft.campaignType, scrubbedLaunchTitle, evaluation.grandTotalVnd]
  )

  function handleLaunchCtaClick() {
    writeLaunchDraftSession({
      kind: draft.campaignType,
      title: scrubbedLaunchTitle,
      goalVnd: launchGoalVnd,
    })
  }

  function commitDraft(nextDraft: BudgetPlanDraft, announcement?: string) {
    const persisted = writeLocalBudget(nextDraft)
    setFallbackDraft(persisted ? null : nextDraft)
    if (announcement) {
      setLiveMessage(announcement)
    }
  }

  function handleSelectPreset(presetId: BudgetPresetId) {
    const preset = getBudgetPreset(presetId)
    const fresh = createDraftFromPreset(presetId)
    const nextEval = evaluateBudgetPlan(fresh)
    commitDraft(fresh, `Đã chuyển sang mẫu ${preset.name}. Tổng dự toán: ${formatVndBigInt(nextEval.grandTotalVnd)}.`)
  }

  function handleResetDraft() {
    const preset = getBudgetPreset(draft.presetId)
    const fresh = createDraftFromPreset(draft.presetId)
    const removed = removeLocalBudget()
    setFallbackDraft(removed ? null : fresh)
    if (draft.presetId !== "scholarship" && removed) {
      // Preserve active preset cleanly on reset when resetting from another template
      writeLocalBudget(fresh)
    }
    const nextEval = evaluateBudgetPlan(fresh)
    setLiveMessage(`Đã đặt lại dự toán về mẫu gốc ${preset.shortName} (${formatVndBigInt(nextEval.grandTotalVnd)}).`)
  }

  function handleCampaignTitleChange(value: string) {
    commitDraft({ ...draft, campaignTitle: value })
  }

  function handleCampaignTypeChange(value: BudgetCampaignType) {
    commitDraft(
      { ...draft, campaignType: value },
      `Đã đổi phân loại sang ${value === "creative" ? "Dự án sáng tạo (Back)" : "Chiến dịch thiện nguyện"}.`
    )
  }

  function handleUpdateItem<K extends keyof BudgetLineItem>(id: string, field: K, value: BudgetLineItem[K]) {
    const nextItems = draft.items.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    commitDraft({ ...draft, items: nextItems })
  }

  function handleAddItem() {
    if (draft.items.length >= MAX_LINE_ITEMS) return
    const seq = nextIdCounterRef.current
    nextIdCounterRef.current += 1
    const newItem: BudgetLineItem = {
      id: `item-custom-${draft.items.length + 1}-${seq}`,
      category: "direct_aid",
      label: "",
      quantity: 1,
      unitCostVnd: "1000000",
      notes: "",
    }
    commitDraft(
      { ...draft, items: [...draft.items, newItem] },
      `Đã thêm hạng mục chi mới (tổng ${draft.items.length + 1} hạng mục).`
    )
  }

  function handleRemoveItem(id: string, label: string) {
    const nextItems = draft.items.filter((item) => item.id !== id)
    const nextDraft = { ...draft, items: nextItems }
    const nextEval = evaluateBudgetPlan(nextDraft)
    commitDraft(
      nextDraft,
      `Đã xóa hạng mục "${label || "chưa đặt tên"}". Tổng dự toán còn ${formatVndBigInt(nextEval.grandTotalVnd)}.`
    )
  }

  function handleUpdateMilestone<K extends keyof DisbursementMilestone>(
    id: string,
    field: K,
    value: DisbursementMilestone[K]
  ) {
    const nextMilestones = draft.milestones.map((m) => (m.id === id ? { ...m, [field]: value } : m))
    commitDraft({ ...draft, milestones: nextMilestones })
  }

  function handleMilestoneModeChange(id: string, nextMode: MilestoneAllocationMode, currentResolvedVnd: bigint) {
    const nextMilestones = draft.milestones.map((m) => {
      if (m.id !== id) return m
      if (nextMode === "amount") {
        return { ...m, allocationMode: nextMode, amountVnd: currentResolvedVnd.toString() }
      }
      const nextPercent = Math.min(100, Math.round(computeShareBps(currentResolvedVnd, evaluation.grandTotalVnd) / 100))
      return { ...m, allocationMode: nextMode, percent: nextPercent }
    })
    commitDraft({ ...draft, milestones: nextMilestones })
  }

  function handleAddMilestone() {
    if (draft.milestones.length >= MAX_MILESTONES) return
    const seq = nextIdCounterRef.current
    nextIdCounterRef.current += 1
    const remainingVnd = evaluation.unallocatedVnd > 0n ? evaluation.unallocatedVnd : 0n
    const remainingPercent =
      evaluation.grandTotalVnd > 0n && remainingVnd > 0n
        ? Math.min(100, Math.round(computeShareBps(remainingVnd, evaluation.grandTotalVnd) / 100))
        : 0
    const newMilestone: DisbursementMilestone = {
      id: `ms-custom-${draft.milestones.length + 1}-${seq}`,
      title: `Đợt ${draft.milestones.length + 1}: Giải ngân tiếp theo`,
      allocationMode: "percent",
      percent: remainingPercent,
      amountVnd: remainingVnd.toString(),
      plannedPhase: "",
      proofType: "red_invoice",
    }
    commitDraft(
      { ...draft, milestones: [...draft.milestones, newMilestone] },
      `Đã thêm đợt giải ngân thứ ${draft.milestones.length + 1}.`
    )
  }

  function handleRemoveMilestone(id: string, title: string) {
    const nextMilestones = draft.milestones.filter((m) => m.id !== id)
    const nextDraft = { ...draft, milestones: nextMilestones }
    const nextEval = evaluateBudgetPlan(nextDraft)
    commitDraft(
      nextDraft,
      `Đã xóa "${title || "đợt giải ngân"}". Chênh lệch chưa phân bổ hiện là ${formatVndBigInt(nextEval.unallocatedVnd)}.`
    )
  }

  function handleBalanceLastMilestone() {
    const balanced = balanceLastMilestone(draft)
    const nextEval = evaluateBudgetPlan(balanced)
    if (nextEval.unallocatedVnd === 0n) {
      commitDraft(balanced, "Đã tự động cân bằng đợt giải ngân cuối khớp đúng 100% tổng dự toán.")
    } else {
      setLiveMessage(
        "Các đợt giải ngân trước đã vượt tổng dự toán — vui lòng giảm bớt số tiền hoặc tỷ lệ ở các đợt trước."
      )
    }
  }

  function handleDownloadCsv() {
    if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      setLiveMessage("Trình duyệt hiện tại không hỗ trợ tải tệp trực tiếp.")
      return
    }
    const csvContent = buildBudgetCsv(draft, evaluation)
    const filename = buildBudgetCsvFilename(draft)
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" })
    triggerBlobDownload(blob, filename)
    setLiveMessage(
      `Đã tải bảng tính ${filename} (${evaluation.items.length} hạng mục, tổng ${formatVndBigInt(evaluation.grandTotalVnd)}).`
    )
  }

  function handlePrint() {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
    }
  }

  const directShareBps = computeShareBps(evaluation.directProgramTotalVnd, evaluation.grandTotalVnd)
  const progressValue = Math.min(100, Math.round(evaluation.allocatedBps / 100))

  return (
    <div data-budget-planner className="space-y-12">
      {/* Centralized polite live region for screen-reader status announcements */}
      <p className="sr-only" aria-live="polite" aria-atomic="true" data-budget-live>
        {liveMessage}
      </p>

      {/* Preset Picker (hidden in print so paper printout stays clean) */}
      <div className="min-w-0 space-y-3 print:hidden" data-preset-picker>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-h3 text-fg">Chọn nhanh 1 trong 4 mẫu dự toán</h3>
          <InfoTip label="Giải thích 4 mẫu dự toán phổ biến" variant="help">
            Mỗi mẫu đi kèm cơ cấu hạng mục chuẩn, dự phòng trong ngưỡng ≤ 15% và lộ trình giải ngân 3 đợt. Bạn có thể
            chỉnh sửa tự do mọi con số.
          </InfoTip>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {BUDGET_PLANNER_PRESETS.map((preset) => {
            const isSelected = draft.presetId === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                data-preset-button={preset.id}
                onClick={() => handleSelectPreset(preset.id)}
                className={cn(
                  "flex min-h-11 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-left transition-colors duration-150 motion-reduce:transition-none",
                  isSelected
                    ? "border-primary bg-primary-soft text-fg"
                    : "border-border bg-raised text-fg hover:bg-surface"
                )}
              >
                <div className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-fg">{preset.shortName}</span>
                  <span className="mt-0.5 block text-sm text-muted">{preset.badgeLabel}</span>
                </div>
                {isSelected && <CheckIcon width={16} height={16} className="shrink-0 text-primary" />}
              </button>
            )
          })}
        </div>
      </div>

      {/* Live Summary Dashboard Card */}
      <div className="card p-4 sm:p-6" data-budget-summary>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 className="text-h3 text-fg">Tổng hợp dự toán &amp; độ cân đối giải ngân</h3>
              <Badge tone={evaluation.badgeTone} wrap data-budget-status={evaluation.status}>
                {evaluation.statusLabel}
              </Badge>
            </div>
            <p className="max-w-[68ch] text-sm text-muted">{evaluation.statusDescription}</p>
          </div>

          <div className="flex shrink-0 flex-col sm:items-end">
            <span className="text-sm text-muted">Tổng dự toán chiến dịch</span>
            <span className="text-figure figure" data-grand-total>
              {formatVndBigInt(evaluation.grandTotalVnd)}
            </span>
          </div>
        </div>

        {/* 4 borderless metric tiles on surface fill (zero nested bordered cards) */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0 rounded-md bg-surface p-4" data-direct-total>
            <p className="text-sm text-muted">Chi trực tiếp &amp; triển khai</p>
            <p className="mt-1 text-lg font-semibold text-fg tabular-nums">
              {formatVndBigInt(evaluation.directProgramTotalVnd)}
            </p>
            <p className="mt-1 text-sm text-muted tabular-nums">{formatBpsPercent(directShareBps)} tổng dự toán</p>
          </div>

          <div
            className={cn("min-w-0 rounded-md p-4", evaluation.isContingencyHigh ? "bg-warning-soft" : "bg-surface")}
            data-contingency-total
          >
            <div className="flex items-center gap-1.5">
              <p className="text-sm text-muted">Dự phòng phát sinh</p>
              <InfoTip label="Giải thích ngưỡng dự phòng khuyến nghị 15%">
                Khuyến nghị giữ khoản dự phòng phát sinh ≤ 15% tổng dự toán để phần lớn đóng góp đi trực tiếp tới người
                thụ hưởng.
              </InfoTip>
            </div>
            <p
              className={cn(
                "mt-1 text-lg font-semibold tabular-nums",
                evaluation.isContingencyHigh ? "text-warning" : "text-fg"
              )}
            >
              {formatVndBigInt(evaluation.contingencyTotalVnd)}
            </p>
            <p
              className={cn(
                "mt-1 text-sm tabular-nums",
                evaluation.isContingencyHigh ? "font-semibold text-warning" : "text-muted"
              )}
            >
              {formatContingencyShare(evaluation)} tổng dự toán
            </p>
          </div>

          <div className="min-w-0 rounded-md bg-surface p-4" data-allocated-total>
            <p className="text-sm text-muted">Đã phân bổ qua {evaluation.milestones.length} đợt chi</p>
            <p className="mt-1 text-lg font-semibold text-fg tabular-nums">
              {formatVndBigInt(evaluation.allocatedTotalVnd)}
            </p>
            <p className="mt-1 text-sm text-muted tabular-nums">{formatBpsPercent(evaluation.allocatedBps)} dự toán</p>
          </div>

          <div
            className={cn(
              "min-w-0 rounded-md p-4",
              evaluation.unallocatedVnd < 0n
                ? "bg-danger-soft"
                : evaluation.unallocatedVnd > 0n
                  ? "bg-warning-soft"
                  : "bg-primary-soft"
            )}
            data-unallocated-total
          >
            <p className="text-sm text-muted">
              {evaluation.unallocatedVnd < 0n
                ? "Phân bổ vượt dự toán"
                : evaluation.unallocatedVnd > 0n
                  ? "Còn lại chưa phân bổ"
                  : "Trạng thái cân đối"}
            </p>
            <p
              className={cn(
                "mt-1 text-lg font-semibold tabular-nums",
                evaluation.unallocatedVnd < 0n
                  ? "text-danger"
                  : evaluation.unallocatedVnd > 0n
                    ? "text-warning"
                    : "text-primary"
              )}
            >
              {evaluation.unallocatedVnd < 0n
                ? formatVndBigInt(-evaluation.unallocatedVnd)
                : formatVndBigInt(evaluation.unallocatedVnd)}
            </p>
            <p className="mt-1 text-sm text-muted">
              {evaluation.isBalanced
                ? "Khớp chính xác 100%"
                : evaluation.unallocatedVnd < 0n
                  ? "Cần giảm bớt đợt chi"
                  : "Phân bổ đủ về 0 ₫"}
            </p>
          </div>
        </div>

        <div className="mt-6 space-y-2">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-medium text-fg">Tiến độ phân bổ lộ trình giải ngân</span>
            <span className="font-semibold text-fg tabular-nums">{formatBpsPercent(evaluation.allocatedBps)}</span>
          </div>
          <Progress
            value={progressValue}
            max={100}
            size="lg"
            tone={evaluation.progressTone}
            aria-label="Tỷ lệ phân bổ lộ trình giải ngân so với tổng dự toán"
          />
        </div>

        {/* Live Diagnostics / Warnings */}
        {evaluation.diagnostics.length > 0 && (
          <div className="mt-6 space-y-3" data-budget-diagnostics>
            {evaluation.diagnostics.map((diag) => (
              <Callout
                key={diag.code}
                tone={diag.severity === "danger" ? "danger" : diag.severity === "warning" ? "warning" : "info"}
                title={diag.title}
                data-diagnostic={diag.code}
              >
                <p className="max-w-[68ch] text-sm text-fg">{diag.message}</p>
              </Callout>
            ))}
          </div>
        )}

        {/* Always-mounted polite Decree 13 PII warning before export/copy actions */}
        <div role="status" aria-live="polite" data-budget-pii-status className="print:hidden">
          {detectedPiiKinds.length > 0 && (
            <Callout
              id="budget-pii-warning"
              tone="warning"
              title={`Lưu ý bảo vệ dữ liệu cá nhân: ${formatPiiKindLabels(detectedPiiKinds)}`}
              data-public-pii-warning="true"
              className="mt-6 text-sm"
            >
              <p className="max-w-[68ch]">
                Bản dự toán này dùng để sao chép, xuất bảng tính CSV hoặc công khai trên chiến dịch. Để bảo vệ quyền
                riêng tư theo Nghị định 13/2023/NĐ-CP, hãy xóa SĐT, số tài khoản, CCCD/CMND hoặc email cá nhân khỏi các
                ô văn bản trước khi chia sẻ. Bạn vẫn có thể sao chép, tải CSV hoặc in nếu chắc chắn muốn giữ nguyên.
              </p>
            </Callout>
          )}
        </div>

        {/* Quick Export, Print & Reset Toolbar */}
        <div className="mt-6 flex flex-wrap items-center gap-3 print:hidden">
          <CopyButton
            value={plainSummary}
            label="Sao chép cho Zalo / Facebook"
            name="bản dự toán văn bản thuần (thanh công cụ)"
            toastLabel="bản dự toán văn bản thuần"
          />
          <CopyButton
            value={markdownSummary}
            label="Sao chép Markdown"
            name="bản dự toán Markdown (thanh công cụ)"
            toastLabel="bản dự toán Markdown"
          />
          <BudgetCardExportButton draft={draft} evaluation={evaluation} />
          <Button variant="secondary" onClick={handleDownloadCsv} data-download-csv className="min-h-11">
            <DownloadIcon width={20} height={20} />
            Tải bảng tính (Excel/CSV)
          </Button>
          <Button variant="secondary" onClick={handlePrint} data-print-budget className="min-h-11">
            <PrinterIcon width={20} height={20} />
            In / Lưu PDF A4
          </Button>
          <Button variant="ghost" onClick={handleResetDraft} data-reset-budget className="min-h-11">
            Đặt lại dự toán
          </Button>
        </div>
      </div>

      {/* Campaign Basic Context (Non-PII) */}
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-h3 text-fg">1. Thông tin chiến dịch &amp; Bảng hạng mục chi tiết</h3>
          <InfoTip label="Quy tắc tính số nguyên VND và không nhập dữ liệu cá nhân" variant="help">
            Mọi phép tính dùng số nguyên VND chính xác tuyệt đối (không làm tròn sai số). Không nhập số tài khoản cá
            nhân, số điện thoại hay CCCD vào bản nháp này.
          </InfoTip>
        </div>

        <div className="card p-4 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="min-w-0 sm:col-span-2">
              <Label htmlFor="budget-campaign-title">Tên chiến dịch / dự án (không chứa dữ liệu cá nhân)</Label>
              <Input
                id="budget-campaign-title"
                type="text"
                value={draft.campaignTitle}
                onChange={(event) => handleCampaignTitleChange(event.target.value)}
                placeholder="VD: Học bổng Tiếp sức đến trường vùng cao 2026"
              />
            </div>

            <div className="min-w-0">
              <Label htmlFor="budget-campaign-type">Phân loại chiến dịch</Label>
              <select
                id="budget-campaign-type"
                value={draft.campaignType}
                onChange={(event) =>
                  handleCampaignTypeChange(event.target.value === "creative" ? "creative" : "charity")
                }
                className={FIELD_CONTROL_CLASS}
              >
                <option value="charity">Chiến dịch thiện nguyện</option>
                <option value="creative">Dự án sáng tạo cộng đồng (Back)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Editable Line Items */}
        <div className="divide-y divide-border card" data-budget-items>
          {evaluation.items.length === 0 ? (
            <div className="p-6 text-center">
              <p className="text-base font-semibold text-fg">Chưa có hạng mục chi nào</p>
              <p className="mt-1 text-sm text-muted">
                Nhấn &ldquo;Thêm hạng mục chi&rdquo; bên dưới hoặc chọn một trong 4 mẫu dự toán ở trên.
              </p>
            </div>
          ) : (
            evaluation.items.map((entry, index) => {
              const { item, lineTotalVnd } = entry
              const catId = `budget-item-cat-${item.id}`
              const labelId = `budget-item-label-${item.id}`
              const qtyId = `budget-item-qty-${item.id}`
              const costId = `budget-item-cost-${item.id}`
              const notesId = `budget-item-notes-${item.id}`

              return (
                <div key={item.id} data-budget-item-row={item.id} className="min-w-0 space-y-4 p-4 sm:p-6">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-muted tabular-nums">Hạng mục #{index + 1}</span>
                      <Badge
                        tone={item.category === "contingency" ? "warning" : "neutral"}
                        wrap
                        className="tabular-nums"
                      >
                        {formatBudgetItemShare(entry, evaluation.grandTotalVnd)} tổng dự toán
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-base font-bold text-fg tabular-nums" data-item-total={item.id}>
                        {formatVndBigInt(lineTotalVnd)}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveItem(item.id, item.label)}
                        aria-label={`Xóa hạng mục ${item.label || `#${index + 1}`}`}
                        data-remove-item={item.id}
                        className="min-h-11 min-w-11 text-danger hover:bg-danger-soft print:hidden"
                      >
                        <CloseIcon width={16} height={16} />
                        <span className="sr-only sm:not-sr-only">Xóa</span>
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-12">
                    <div className="min-w-0 sm:col-span-4">
                      <Label htmlFor={catId}>Nhóm chi</Label>
                      <select
                        id={catId}
                        value={item.category}
                        onChange={(event) =>
                          handleUpdateItem(item.id, "category", event.target.value as BudgetCategoryId)
                        }
                        className={FIELD_CONTROL_CLASS}
                      >
                        {BUDGET_CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="min-w-0 sm:col-span-8">
                      <Label htmlFor={labelId}>Tên hạng mục chi</Label>
                      <Input
                        id={labelId}
                        type="text"
                        value={item.label}
                        onChange={(event) => handleUpdateItem(item.id, "label", event.target.value)}
                        placeholder="VD: Suất học bổng tiền mặt cho học sinh"
                      />
                    </div>

                    <div className="min-w-0 sm:col-span-3">
                      <Label htmlFor={qtyId}>Số lượng</Label>
                      <Input
                        id={qtyId}
                        type="text"
                        inputMode="numeric"
                        value={String(item.quantity)}
                        onChange={(event) => handleUpdateItem(item.id, "quantity", clampQuantity(event.target.value))}
                        className="tabular-nums"
                      />
                    </div>

                    <div className="min-w-0 sm:col-span-4">
                      <Label htmlFor={costId}>Đơn giá (VND)</Label>
                      <Input
                        id={costId}
                        type="text"
                        inputMode="numeric"
                        value={formatVndEditableDigits(item.unitCostVnd)}
                        onChange={(event) =>
                          handleUpdateItem(item.id, "unitCostVnd", normalizeVndDigitString(event.target.value))
                        }
                        placeholder="0"
                        className="tabular-nums"
                      />
                    </div>

                    <div className="min-w-0 sm:col-span-5">
                      <Label htmlFor={notesId}>Ghi chú / căn cứ báo giá</Label>
                      <Input
                        id={notesId}
                        type="text"
                        value={item.notes}
                        onChange={(event) => handleUpdateItem(item.id, "notes", event.target.value)}
                        placeholder="VD: Mua tập trung có hóa đơn GTGT"
                      />
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Button
            variant="secondary"
            onClick={handleAddItem}
            disabled={draft.items.length >= MAX_LINE_ITEMS}
            data-add-item
            className="min-h-11"
          >
            + Thêm hạng mục chi
          </Button>
          <span className="text-sm text-muted tabular-nums">
            Đang có {draft.items.length}/{MAX_LINE_ITEMS} hạng mục
          </span>
        </div>

        {/* Category breakdown strip */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-category-breakdown>
          {evaluation.categoryTotals.map((cat) => (
            <div key={cat.category.id} className="min-w-0 rounded-md bg-surface p-4">
              <p className="text-sm font-medium text-fg">{cat.category.shortLabel}</p>
              <p className="mt-1 text-base font-semibold text-fg tabular-nums">{formatVndBigInt(cat.totalVnd)}</p>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {cat.category.id === "contingency"
                  ? formatContingencyShare(evaluation)
                  : formatBpsPercent(cat.shareBps)}{" "}
                · {cat.itemCount} mục
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Disbursement Milestones Section */}
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-h3 text-fg">2. Lộ trình giải ngân theo đợt &amp; Chứng từ đối chiếu</h3>
          <InfoTip label="Cách phân bổ lộ trình giải ngân và gắn chứng từ đối chiếu" variant="help">
            Chia tổng dự toán thành các đợt giải ngân cụ thể (theo % hoặc số tiền VND cố định) gắn sẵn loại chứng từ sẽ
            công khai sau mỗi đợt.
          </InfoTip>
        </div>

        <div className="divide-y divide-border card" data-budget-milestones>
          {evaluation.milestones.length === 0 ? (
            <div className="p-6 text-center">
              <p className="text-base font-semibold text-fg">Chưa có đợt giải ngân nào</p>
              <p className="mt-1 text-sm text-muted">
                Thêm ít nhất 1 đợt giải ngân để cộng đồng thấy rõ thời điểm và chứng từ đối chiếu.
              </p>
            </div>
          ) : (
            evaluation.milestones.map((entry, index) => {
              const { milestone, resolvedAmountVnd, shareBps } = entry
              const titleId = `budget-ms-title-${milestone.id}`
              const modeId = `budget-ms-mode-${milestone.id}`
              const valId = `budget-ms-val-${milestone.id}`
              const phaseId = `budget-ms-phase-${milestone.id}`
              const proofId = `budget-ms-proof-${milestone.id}`

              return (
                <div key={milestone.id} data-milestone-row={milestone.id} className="min-w-0 space-y-4 p-4 sm:p-6">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-muted tabular-nums">Đợt giải ngân #{index + 1}</span>
                      <Badge tone="brand" wrap>
                        {getProofTypeMeta(milestone.proofType).shortLabel}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-base font-bold text-fg tabular-nums" data-milestone-amount={milestone.id}>
                        {formatVndBigInt(resolvedAmountVnd)}{" "}
                        <span className="text-sm font-normal text-muted">({formatBpsPercent(shareBps)})</span>
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveMilestone(milestone.id, milestone.title)}
                        aria-label={`Xóa đợt giải ngân ${milestone.title || `#${index + 1}`}`}
                        data-remove-milestone={milestone.id}
                        className="min-h-11 min-w-11 text-danger hover:bg-danger-soft print:hidden"
                      >
                        <CloseIcon width={16} height={16} />
                        <span className="sr-only sm:not-sr-only">Xóa</span>
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-12">
                    <div className="min-w-0 sm:col-span-6">
                      <Label htmlFor={titleId}>Mục tiêu đợt giải ngân</Label>
                      <Input
                        id={titleId}
                        type="text"
                        value={milestone.title}
                        onChange={(event) => handleUpdateMilestone(milestone.id, "title", event.target.value)}
                        placeholder="VD: Đợt 1: Mua sắm vật tư và tạm ứng thi công"
                      />
                    </div>

                    <div className="min-w-0 sm:col-span-3">
                      <Label htmlFor={modeId}>Cách phân bổ</Label>
                      <select
                        id={modeId}
                        value={milestone.allocationMode}
                        onChange={(event) =>
                          handleMilestoneModeChange(
                            milestone.id,
                            event.target.value === "amount" ? "amount" : "percent",
                            resolvedAmountVnd
                          )
                        }
                        className={FIELD_CONTROL_CLASS}
                      >
                        <option value="percent">Theo tỷ lệ (%)</option>
                        <option value="amount">Số tiền cố định (VND)</option>
                      </select>
                    </div>

                    <div className="min-w-0 sm:col-span-3">
                      <Label htmlFor={valId}>
                        {milestone.allocationMode === "percent" ? "Tỷ lệ (%)" : "Số tiền (VND)"}
                      </Label>
                      {milestone.allocationMode === "percent" ? (
                        <Input
                          id={valId}
                          type="text"
                          inputMode="numeric"
                          value={String(milestone.percent)}
                          onChange={(event) =>
                            handleUpdateMilestone(milestone.id, "percent", clampPercent(event.target.value))
                          }
                          placeholder="0"
                          className="tabular-nums"
                        />
                      ) : (
                        <Input
                          id={valId}
                          type="text"
                          inputMode="numeric"
                          value={formatVndEditableDigits(milestone.amountVnd)}
                          onChange={(event) =>
                            handleUpdateMilestone(
                              milestone.id,
                              "amountVnd",
                              normalizeVndDigitString(event.target.value)
                            )
                          }
                          placeholder="0"
                          className="tabular-nums"
                        />
                      )}
                    </div>

                    <div className="min-w-0 sm:col-span-6">
                      <Label htmlFor={phaseId}>Thời điểm / giai đoạn dự kiến</Label>
                      <Input
                        id={phaseId}
                        type="text"
                        value={milestone.plannedPhase}
                        onChange={(event) => handleUpdateMilestone(milestone.id, "plannedPhase", event.target.value)}
                        placeholder="VD: Tuần 2 sau khi mở vận động"
                      />
                    </div>

                    <div className="min-w-0 sm:col-span-6">
                      <Label htmlFor={proofId}>Chứng từ công khai đối chiếu</Label>
                      <select
                        id={proofId}
                        value={milestone.proofType}
                        onChange={(event) =>
                          handleUpdateMilestone(milestone.id, "proofType", event.target.value as ProofTypeId)
                        }
                        className={FIELD_CONTROL_CLASS}
                      >
                        {PROOF_TYPES.map((proof) => (
                          <option key={proof.id} value={proof.id}>
                            {proof.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 print:hidden">
          <Button
            variant="secondary"
            onClick={handleAddMilestone}
            disabled={draft.milestones.length >= MAX_MILESTONES}
            data-add-milestone
            className="min-h-11"
          >
            + Thêm đợt giải ngân
          </Button>
          {evaluation.grandTotalVnd > 0n && draft.milestones.length > 0 && evaluation.unallocatedVnd !== 0n && (
            <Button variant="secondary" onClick={handleBalanceLastMilestone} data-balance-last className="min-h-11">
              Tự động cân bằng đợt cuối về 0 ₫
            </Button>
          )}
        </div>
      </div>

      {/* Export Previews (Plain Text for Zalo/Facebook & Markdown for Give) */}
      <div id="xuat-ban-tom-tat" className="min-w-0 scroll-mt-24 space-y-4" data-export-section>
        <div className="flex flex-wrap items-center gap-2 text-primary">
          <LedgerIcon width={20} height={20} />
          <h3 className="text-h3 text-fg">3. Bản tóm tắt sẵn sàng công khai (Zalo, Facebook &amp; Give.vn)</h3>
          <InfoTip label="Chi tiết định dạng xuất bản bản tóm tắt dự toán">
            Văn bản được làm sạch tự động (không chứa mã HTML), giữ đúng định dạng số tiền VND để dán trực tiếp lên mạng
            xã hội, mô tả chiến dịch hoặc in ra giấy A4.
          </InfoTip>
        </div>

        <ClientTabs defaultValue="plain">
          <ClientTabsList aria-label="Chọn định dạng xuất dự toán" className="print:hidden">
            <ClientTabsTrigger value="plain" data-export-tab="plain">
              Văn bản thuần (Zalo / Facebook)
            </ClientTabsTrigger>
            <ClientTabsTrigger value="markdown" data-export-tab="markdown">
              Markdown (Mô tả chiến dịch Give)
            </ClientTabsTrigger>
          </ClientTabsList>

          <ClientTabsContent
            value="plain"
            forceMount
            className="data-[state=inactive]:hidden print:block"
            data-export-panel="plain"
          >
            <div className="card p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-fg">Bản văn bản thuần dán Zalo / Facebook</p>
                  <p className="mt-1 text-sm text-muted">
                    Tối ưu dễ đọc trên điện thoại, hiển thị đầy đủ tổng dự toán, từng hạng mục và chứng từ từng đợt.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <CopyButton
                    value={plainSummary}
                    label="Sao chép văn bản"
                    name="bản dự toán văn bản thuần (bản xem trước)"
                    toastLabel="bản dự toán văn bản thuần"
                  />
                  <Button variant="secondary" onClick={handlePrint} className="min-h-11">
                    <PrinterIcon width={20} height={20} />
                    In A4 / PDF
                  </Button>
                </div>
              </div>

              <pre
                data-export-preview="plain"
                className="mt-4 overflow-x-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg tabular-nums sm:p-6"
              >
                {plainSummary}
              </pre>
            </div>
          </ClientTabsContent>

          <ClientTabsContent
            value="markdown"
            forceMount
            className="data-[state=inactive]:hidden print:hidden"
            data-export-panel="markdown"
          >
            <div className="card p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-fg">Bản Markdown chuẩn cho trang chiến dịch Give.vn</p>
                  <p className="mt-1 text-sm text-muted">
                    Gồm bảng hạng mục và bảng lộ trình giải ngân chuẩn GFM, dán trực tiếp vào mục Câu chuyện chiến dịch.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <CopyButton
                    value={markdownSummary}
                    label="Sao chép Markdown"
                    name="bản dự toán Markdown (bản xem trước)"
                    toastLabel="bản dự toán Markdown"
                  />
                </div>
              </div>

              <pre
                data-export-preview="markdown"
                className="mt-4 overflow-x-auto rounded-md bg-surface p-4 font-mono text-base leading-relaxed break-words whitespace-pre-wrap text-fg sm:p-6"
              >
                {markdownSummary}
              </pre>
            </div>
          </ClientTabsContent>
        </ClientTabs>
      </div>

      {/* Direct Launch Bridge to /tao-chien-dich (DOS/Give#798) */}
      <div className="min-w-0 rounded-md bg-primary-soft p-4 sm:p-6 print:hidden" data-budget-launch-bridge>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-h3 text-fg">Chuyển thẳng sang khởi tạo chiến dịch trên Give.vn</h3>
          <InfoTip label="Cách chuyển bảng dự toán sang trình tạo chiến dịch Give.vn" variant="help">
            Nút khởi tạo điền sẵn phân loại, tên chiến dịch và tổng mục tiêu VND vừa lập vào Bước 1 của trình tạo chiến
            dịch. Bấm sao chép bảng Markdown bên cạnh để dán trực tiếp vào mục Câu chuyện ở bước tiếp theo.
          </InfoTip>
        </div>
        <p className="mt-1 max-w-[68ch] text-sm text-muted">
          Điền sẵn tên chiến dịch và mục tiêu{" "}
          <span className="font-semibold text-fg tabular-nums">{formatVndBigInt(evaluation.grandTotalVnd)}</span> vào
          Bước 1, kèm bảng dự toán Markdown cho mục Câu chuyện.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <ButtonLink
            href={launchHref}
            onClick={handleLaunchCtaClick}
            data-budget-launch-cta
            className="min-h-11 max-sm:w-full"
          >
            Khởi tạo chiến dịch với dự toán này →
          </ButtonLink>
          <span data-budget-copy-markdown className="inline-flex max-sm:w-full">
            <CopyButton
              value={markdownSummary}
              label="Sao chép bảng dự toán Markdown"
              name="bảng dự toán Markdown cho Câu chuyện"
              className="min-h-11 max-sm:w-full"
            />
          </span>
        </div>
      </div>

      {/* Decree 93/2021 Transparency Reminders */}
      <div className="min-w-0 space-y-4" data-decree93-reminders>
        <h3 className="text-h3 text-fg">4. Nhắc nhở minh bạch theo Nghị định 93/2021/NĐ-CP</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {BUDGET_DECREE93_REMINDERS.map((reminder) => (
            <div key={reminder.id} className="min-w-0 rounded-md bg-surface p-4">
              <Badge tone="neutral" wrap>
                {reminder.articleRef}
              </Badge>
              <p className="mt-2 text-base font-semibold text-fg">{reminder.title}</p>
              <p className="mt-1 max-w-[68ch] text-sm text-muted">{reminder.description}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Calm browser-local privacy notice */}
      <div data-privacy-notice className="flex items-center gap-2.5 rounded-md bg-surface px-4 py-3 text-sm text-fg">
        <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
        <span className="min-w-0">
          <strong className="font-semibold text-fg">100% xử lý cục bộ trên trình duyệt</strong> · Không lưu dữ liệu cá
          nhân.
        </span>
        <InfoTip label="Chi tiết quyền riêng tư và lưu bản nháp dự toán trên trình duyệt" className="shrink-0">
          Mọi phép tính dự toán và định dạng xuất bản đều chạy trực tiếp trên thiết bị của bạn, không gửi yêu cầu mạng
          và không tải lên máy chủ. Bản nháp chỉ lưu tạm trên trình duyệt này (xóa bất cứ lúc nào bằng nút &ldquo;Đặt
          lại dự toán&rdquo;). Khuyến nghị không nhập số tài khoản ngân hàng cá nhân, SĐT hay số CCCD vào bản nháp công
          khai.
        </InfoTip>
      </div>
    </div>
  )
}
