"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Checkbox } from "@/components/ui/Checkbox"
import { Field } from "@/components/ui/Field"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon, ImageIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Input } from "@/components/ui/Input"
import { Progress } from "@/components/ui/Progress"
import { toast } from "@/components/ui/Toast"
import type {
  CrowdfundingCalculationResult,
  CrowdfundingCalculatorInput,
  CrowdfundingProjectPresetId,
  LaunchReadinessResult,
} from "@/lib/crowdfunding-calculator"
import {
  buildPreLaunchTeaserCaption,
  buildPreLaunchTeaserCardModel,
  buildPreLaunchTeaserFilename,
  CROWDFUNDING_VERTICALS,
  DEFAULT_PLANNED_DURATION_DAYS,
  DEFAULT_PRELAUNCH_WINDOW_ID,
  DEFAULT_READINESS_SELF_CHECKS,
  defaultVerticalForPreset,
  evaluateCrowdfundingReadinessChecklist,
  inspectTeaserTextPii,
  MAX_TEASER_TAGLINE_LENGTH,
  MAX_TEASER_TITLE_LENGTH,
  PLANNED_DURATION_OPTIONS,
  PRELAUNCH_WINDOWS,
  type CrowdfundingVerticalId,
  type PreLaunchWindowId,
  type ReadinessSelfCheckKey,
  type ReadinessSelfChecks,
  type ReadinessVerdictTone,
} from "@/lib/crowdfunding-readiness"
import { cn } from "@/lib/utils"

type TeaserCardModules = readonly [
  typeof import("@/lib/canvas-cards"),
  typeof import("@/lib/crowdfunding-readiness-card-canvas"),
]

let cachedTeaserCardModulesPromise: Promise<TeaserCardModules> | null = null

function loadTeaserCardModules(): Promise<TeaserCardModules> {
  if (!cachedTeaserCardModulesPromise) {
    cachedTeaserCardModulesPromise = Promise.all([
      import("@/lib/canvas-cards"),
      import("@/lib/crowdfunding-readiness-card-canvas"),
    ]).catch((error: unknown) => {
      cachedTeaserCardModulesPromise = null
      throw error
    })
  }
  return cachedTeaserCardModulesPromise
}

function preloadTeaserCardChunks(): void {
  if (typeof window !== "undefined") {
    void loadTeaserCardModules().catch(() => {})
  }
}

const VERDICT_PROGRESS_TONE: Record<ReadinessVerdictTone, "primary" | "warning" | "danger"> = {
  brand: "primary",
  warning: "warning",
  danger: "danger",
}

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined" || typeof document.execCommand !== "function") {
    return false
  }
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const textarea = document.createElement("textarea")
  textarea.value = text
  textarea.setAttribute("readonly", "")
  textarea.style.cssText = "position:fixed;inset-block-start:0;opacity:0"
  document.body?.append(textarea)
  textarea.select()
  try {
    return document.execCommand("copy")
  } catch {
    return false
  } finally {
    textarea.remove()
    previousFocus?.focus({ preventScroll: true })
  }
}

export interface CrowdfundingReadinessPanelProps {
  readonly calcInput: CrowdfundingCalculatorInput
  readonly calcResult: CrowdfundingCalculationResult
  readonly readinessResult: LaunchReadinessResult
  readonly lastPresetId: CrowdfundingProjectPresetId
  readonly onValidateBeforeExport?: () => boolean
}

/**
 * Interactive 8-point Creator Launch Readiness Checklist & 1-tap browser-local
 * "Sắp ra mắt" Pre-Launch Teaser Share Card on `/du-toan-goi-von`
 * (Give v142B, DOS/Give#1849).
 */
export function CrowdfundingReadinessPanel({
  calcInput,
  calcResult,
  readinessResult,
  lastPresetId,
  onValidateBeforeExport,
}: CrowdfundingReadinessPanelProps) {
  const [plannedDurationDays, setPlannedDurationDays] = useState<number>(DEFAULT_PLANNED_DURATION_DAYS)
  const [selfChecks, setSelfChecks] = useState<ReadinessSelfChecks>(DEFAULT_READINESS_SELF_CHECKS)

  const [teaserTitle, setTeaserTitle] = useState<string>("")
  const [teaserTagline, setTeaserTagline] = useState<string>("")
  const [manualVerticalId, setManualVerticalId] = useState<CrowdfundingVerticalId | null>(null)
  const [launchWindowId, setLaunchWindowId] = useState<PreLaunchWindowId>(DEFAULT_PRELAUNCH_WINDOW_ID)

  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle")
  const [copyAnnouncement, setCopyAnnouncement] = useState<string>("")
  const lastCopyAnnouncementRef = useRef<string>("")
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [isExportingPng, setIsExportingPng] = useState<boolean>(false)
  const [pngStatus, setPngStatus] = useState<string>("")
  const lastPngStatusRef = useRef<string>("")
  const pngBusyRef = useRef<boolean>(false)
  const mountedRef = useRef<boolean>(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [])

  const verticalId = manualVerticalId ?? defaultVerticalForPreset(lastPresetId)

  const checklist = useMemo(
    () =>
      evaluateCrowdfundingReadinessChecklist({
        calcInput,
        calcResult,
        readinessResult,
        plannedDurationDays,
        selfChecks,
      }),
    [calcInput, calcResult, readinessResult, plannedDurationDays, selfChecks]
  )

  const teaserInput = useMemo(
    () => ({
      title: teaserTitle,
      fallbackTitle: calcInput.projectLabel,
      tagline: teaserTagline,
      verticalId,
      launchWindowId,
      goalVnd: calcResult.minimumGoalVnd,
      plannedDurationDays: checklist.plannedDurationDays,
      readinessScore: checklist.score,
      readinessVerdictLabel: checklist.verdictLabel,
    }),
    [
      teaserTitle,
      calcInput.projectLabel,
      teaserTagline,
      verticalId,
      launchWindowId,
      calcResult.minimumGoalVnd,
      checklist.plannedDurationDays,
      checklist.score,
      checklist.verdictLabel,
    ]
  )

  const teaserModel = useMemo(() => buildPreLaunchTeaserCardModel(teaserInput), [teaserInput])
  const teaserCaption = useMemo(() => buildPreLaunchTeaserCaption(teaserInput), [teaserInput])

  const hasTeaserPii = teaserModel.titlePii.hasPii || teaserModel.taglinePii.hasPii
  const piiWarningText =
    teaserModel.titlePii.hasPii && teaserModel.taglinePii.hasPii
      ? `Tên dự án: ${teaserModel.titlePii.warningMessage} Mô tả ngắn: ${teaserModel.taglinePii.warningMessage}`
      : teaserModel.titlePii.warningMessage || teaserModel.taglinePii.warningMessage
  const safePlaceholderTitle =
    calcInput.projectLabel && !inspectTeaserTextPii(calcInput.projectLabel).hasPii
      ? calcInput.projectLabel
      : "Ví dụ: Board game Thăng Long"

  const toggleSelfCheck = (key: ReadinessSelfCheckKey, checked: boolean) => {
    setSelfChecks((prev) => ({ ...prev, [key]: checked }))
  }

  const announceCopy = (baseMessage: string) => {
    const next = baseMessage === lastCopyAnnouncementRef.current ? `${baseMessage}\u00a0` : baseMessage
    lastCopyAnnouncementRef.current = next
    setCopyAnnouncement(next)
  }

  const announcePngStatus = (baseMessage: string) => {
    const next = baseMessage === lastPngStatusRef.current ? `${baseMessage}\u00a0` : baseMessage
    lastPngStatusRef.current = next
    setPngStatus(next)
  }

  const handleCopyCaption = async () => {
    if (onValidateBeforeExport && !onValidateBeforeExport()) {
      return
    }
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }

    let ok = false
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(teaserCaption)
        ok = true
      } else {
        ok = legacyCopyText(teaserCaption)
      }
    } catch {
      ok = legacyCopyText(teaserCaption)
    }

    if (!mountedRef.current) return

    if (ok) {
      setCopyState("copied")
      announceCopy("Đã sao chép nội dung giới thiệu Sắp ra mắt")
      toast({ title: "Đã sao chép nội dung giới thiệu Sắp ra mắt", tone: "success" })
    } else {
      setCopyState("failed")
      announceCopy("Không sao chép được nội dung lúc này")
      toast({ title: "Không sao chép được nội dung lúc này", tone: "danger" })
    }

    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null
      if (mountedRef.current) {
        setCopyState("idle")
        setCopyAnnouncement("")
      }
    }, 2400)
  }

  const handleExportPng = async () => {
    if (pngBusyRef.current) return
    if (onValidateBeforeExport && !onValidateBeforeExport()) {
      return
    }
    if (typeof document === "undefined") {
      announcePngStatus("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
      return
    }

    pngBusyRef.current = true
    setIsExportingPng(true)
    setPngStatus("")

    try {
      const [{ shareOrDownloadCanvasPng, waitForCanvasFonts }, { renderPreLaunchTeaserCardCanvas }] =
        await loadTeaserCardModules()
      if (!mountedRef.current) return

      await waitForCanvasFonts()
      if (!mountedRef.current) return

      const canvas = document.createElement("canvas")
      const rendered = renderPreLaunchTeaserCardCanvas(canvas, teaserModel)
      if (!rendered) {
        if (!mountedRef.current) return
        const msg = "Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể sao chép nội dung chữ."
        announcePngStatus(msg)
        toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
        return
      }

      const filename = buildPreLaunchTeaserFilename(teaserModel.title, verticalId)
      const outcome = await shareOrDownloadCanvasPng(canvas, {
        filename,
        title: teaserModel.title,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        announcePngStatus(`Đã mở bảng chia sẻ thẻ ảnh Sắp ra mắt 1:1 (${filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh Sắp ra mắt", tone: "success" })
      } else if (outcome === "downloaded") {
        announcePngStatus(`Đã tải thẻ ảnh Sắp ra mắt 1:1 (${filename}).`)
        toast({ title: "Đã tải thẻ ảnh Sắp ra mắt PNG 1080x1080", tone: "success" })
      } else if (outcome === null) {
        const msg = "Không xuất được tệp PNG lúc này. Bạn có thể sao chép nội dung giới thiệu."
        announcePngStatus(msg)
        toast({ title: "Không xuất được tệp PNG lúc này", tone: "danger" })
      }
    } catch {
      if (!mountedRef.current) return
      const msg = "Không tạo được thẻ ảnh PNG lúc này. Vui lòng thử lại."
      announcePngStatus(msg)
      toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
    } finally {
      pngBusyRef.current = false
      if (mountedRef.current) {
        setIsExportingPng(false)
      }
    }
  }

  return (
    <div data-cf-readiness-suite className="grid gap-6 lg:grid-cols-12 lg:items-start">
      {/* Left 7 columns: 8-point Creator Launch Readiness Checklist */}
      <section
        aria-labelledby="cf-checklist-heading"
        data-cf-readiness-checklist
        className="min-w-0 space-y-5 card p-4 sm:p-6 lg:col-span-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <h3 id="cf-checklist-heading" className="text-h3 text-fg">
              Bảng kiểm tra 8 điểm sẵn sàng mở quỹ
            </h3>
            <InfoTip
              id="cf-checklist-info"
              label="Giải thích bảng kiểm tra 8 điểm sẵn sàng mở quỹ"
              variant="help"
              className="shrink-0"
            >
              3 tiêu chí đầu tự động đồng bộ từ bảng tính dự toán và mục mô phỏng danh sách chờ. 5 tiêu chí tiếp theo do
              nhà sáng tạo tự xác nhận ngay trên trình duyệt, không lưu lên máy chủ.
            </InfoTip>
          </div>
          <Badge tone={checklist.verdictTone} wrap data-cf-checklist-verdict>
            {checklist.verdictLabel}
          </Badge>
        </div>

        {/* Live score bar */}
        <div className="space-y-2 rounded-md bg-surface p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm font-semibold text-fg">Điểm sẵn sàng mở quỹ</span>
            <span data-cf-checklist-score className="text-h3 font-bold text-fg tabular-nums">
              {checklist.score}/{checklist.total} điểm
            </span>
          </div>
          <Progress
            value={checklist.scorePercent}
            tone={VERDICT_PROGRESS_TONE[checklist.verdictTone]}
            getValueLabel={() => `${checklist.score} trên ${checklist.total} điểm`}
            aria-label="Tiến độ hoàn thành bảng kiểm tra 8 điểm sẵn sàng mở quỹ"
          />
          <p className="text-sm text-muted">{checklist.verdictSummary}</p>
        </div>

        {/* Planned campaign duration selector (live-synced with Check #2) */}
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-fg">
            Thời lượng gọi vốn dự kiến (khung tập trung 30-40 ngày)
          </legend>
          <div
            className="grid grid-cols-3 gap-2 sm:grid-cols-5"
            role="group"
            aria-label="Chọn thời lượng chiến dịch dự kiến"
          >
            {PLANNED_DURATION_OPTIONS.map((days) => {
              const selected = plannedDurationDays === days
              return (
                <button
                  key={days}
                  type="button"
                  data-cf-duration-option={days}
                  aria-pressed={selected}
                  onClick={() => setPlannedDurationDays(days)}
                  className={cn(
                    "min-h-11 rounded border px-2 py-2 text-sm font-medium tabular-nums transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                    selected
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-border bg-surface text-fg hover:bg-raised"
                  )}
                >
                  {days} ngày
                </button>
              )
            })}
          </div>
        </fieldset>

        {/* 8 checklist items: 3 auto-evaluated + 5 interactive self-check */}
        <ol className="divide-y divide-border" data-cf-checklist-items>
          {checklist.items.map((item) => {
            if (item.source === "auto") {
              return (
                <li
                  key={item.id}
                  data-cf-check-item={item.id}
                  data-cf-check-passed={String(item.passed)}
                  className="flex items-start gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded",
                      item.passed ? "bg-primary-soft text-primary" : "bg-warning-soft text-warning"
                    )}
                  >
                    {item.passed ? <CheckIcon width={14} height={14} /> : <AlertCircleIcon width={14} height={14} />}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-fg">
                        {item.index}. {item.label}
                      </span>
                      <Badge tone={item.passed ? "brand" : "warning"}>
                        {item.passed ? "Tự động · Đạt" : "Tự động · Chưa đạt"}
                      </Badge>
                      <InfoTip
                        id={`cf-check-tip-${item.id}`}
                        label={`Chi tiết tiêu chí ${item.index}`}
                        className="shrink-0"
                      >
                        {item.infoTip}
                      </InfoTip>
                    </div>
                    <p className="text-sm text-muted">{item.detail}</p>
                  </div>
                </li>
              )
            }

            const checkboxId = `cf-check-input-${item.id}`
            const selfKey = item.id as ReadinessSelfCheckKey
            return (
              <li
                key={item.id}
                data-cf-check-item={item.id}
                data-cf-check-passed={String(item.passed)}
                className="flex items-start gap-3 py-3 first:pt-1 last:pb-1"
              >
                <div className="pt-0.5">
                  <Checkbox
                    id={checkboxId}
                    checked={item.passed}
                    onCheckedChange={(next) => toggleSelfCheck(selfKey, next === true)}
                    data-cf-self-check={selfKey}
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={checkboxId} className="cursor-pointer text-sm font-semibold text-fg">
                      {item.index}. {item.label}
                    </label>
                    <InfoTip
                      id={`cf-check-tip-${item.id}`}
                      label={`Chi tiết tiêu chí ${item.index}`}
                      className="shrink-0"
                    >
                      {item.infoTip}
                    </InfoTip>
                  </div>
                  <p className="text-sm text-muted">{item.detail}</p>
                </div>
              </li>
            )
          })}
        </ol>

        {/* Concrete next-step CTA links */}
        <div className="space-y-2 border-t border-border pt-4 print:hidden">
          <p className="text-sm font-semibold text-fg">Bước tiếp theo cho nhà sáng tạo</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5">
            {checklist.nextSteps.map((step) => (
              <Link
                key={step.id}
                href={step.href}
                data-cf-next-step={step.id}
                className="inline-flex min-h-11 items-center gap-1.5 text-sm link font-semibold"
              >
                <span>{step.label}</span>
                <span aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Right 5 columns: 1-tap Browser-Local "Sắp ra mắt" Pre-Launch Teaser Share Card */}
      <section
        aria-labelledby="cf-teaser-heading"
        data-cf-prelaunch-teaser
        className="min-w-0 space-y-5 card p-4 sm:p-6 lg:col-span-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <h3 id="cf-teaser-heading" className="text-h3 text-fg">
              Thẻ giới thiệu &quot;Sắp ra mắt&quot;
            </h3>
            <InfoTip
              id="cf-teaser-info"
              label="Giải thích thẻ giới thiệu Sắp ra mắt cục bộ"
              variant="help"
              className="shrink-0"
            >
              Tạo ảnh vuông 1:1 (1080x1080) và bài đăng tiếng Việt để gom danh sách chờ trên Facebook, Threads, Zalo
              hoặc Discord. Xử lý 100% trên trình duyệt, 0 đồng chi phí AI và tự lọc thông tin cá nhân theo Nghị định
              13.
            </InfoTip>
          </div>
          <Badge tone="accent">1:1 PNG · 0 đồng AI</Badge>
        </div>

        {/* Vertical picker */}
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-fg">Nhóm dự án sáng tạo</legend>
          <div className="grid gap-2">
            {CROWDFUNDING_VERTICALS.map((vertical) => {
              const checked = verticalId === vertical.id
              return (
                <label
                  key={vertical.id}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2.5 rounded border px-3 py-2 text-sm font-medium transition-colors duration-150 focus-within:ring-2 focus-within:ring-primary motion-reduce:transition-none",
                    checked ? "border-primary bg-primary-soft text-fg" : "border-border bg-surface text-fg"
                  )}
                >
                  <input
                    type="radio"
                    name="cfTeaserVertical"
                    value={vertical.id}
                    checked={checked}
                    onChange={() => setManualVerticalId(vertical.id)}
                    className="size-4 accent-primary"
                  />
                  <span className="min-w-0">{vertical.label}</span>
                </label>
              )
            })}
          </div>
        </fieldset>

        {/* Optional Title & Tagline with Decree 13 PII guard */}
        <div className="space-y-4">
          <Field
            htmlFor="cf-teaser-title"
            label="Tên dự án trên thẻ ảnh (tùy chọn)"
            hintId="cf-teaser-title-hint"
            hint="Để trống sẽ dùng tên ở bảng tính. Không nhập SĐT, CCCD hay số tài khoản."
            error={teaserModel.titlePii.hasPii ? "Đã chặn thông tin cá nhân khỏi thẻ ảnh và nội dung chép." : undefined}
          >
            <Input
              id="cf-teaser-title"
              name="teaserTitle"
              type="text"
              maxLength={MAX_TEASER_TITLE_LENGTH}
              aria-describedby="cf-teaser-title-hint"
              aria-invalid={teaserModel.titlePii.hasPii || undefined}
              value={teaserTitle}
              onChange={(e) => setTeaserTitle(e.target.value.slice(0, MAX_TEASER_TITLE_LENGTH))}
              placeholder={safePlaceholderTitle}
            />
          </Field>

          <Field
            htmlFor="cf-teaser-tagline"
            label="Câu mô tả ngắn (tùy chọn)"
            hintId="cf-teaser-tagline-hint"
            hint="1 câu ngắn gọn nêu điểm đặc biệt hoặc quyền lợi Early Bird."
            error={
              teaserModel.taglinePii.hasPii ? "Đã chặn thông tin cá nhân khỏi thẻ ảnh và nội dung chép." : undefined
            }
          >
            <Input
              id="cf-teaser-tagline"
              name="teaserTagline"
              type="text"
              maxLength={MAX_TEASER_TAGLINE_LENGTH}
              aria-describedby="cf-teaser-tagline-hint"
              aria-invalid={teaserModel.taglinePii.hasPii || undefined}
              value={teaserTagline}
              onChange={(e) => setTeaserTagline(e.target.value.slice(0, MAX_TEASER_TAGLINE_LENGTH))}
              placeholder="Ví dụ: Phiên bản hộp cứng giới hạn kèm ưu đãi Early Bird"
            />
          </Field>

          {hasTeaserPii && (
            <Callout tone="danger" role="alert" title="Cảnh báo bảo vệ dữ liệu cá nhân (Nghị định 13)">
              <span data-cf-teaser-pii-warning>{piiWarningText}</span>
            </Callout>
          )}
        </div>

        {/* Expected launch window */}
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-fg">Thời điểm mở quỹ dự kiến</legend>
          <div className="grid grid-cols-2 gap-2">
            {PRELAUNCH_WINDOWS.map((win) => {
              const checked = launchWindowId === win.id
              return (
                <label
                  key={win.id}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2 rounded border px-3 py-2 text-sm font-medium transition-colors duration-150 focus-within:ring-2 focus-within:ring-primary motion-reduce:transition-none",
                    checked ? "border-primary bg-primary-soft text-fg" : "border-border bg-surface text-fg"
                  )}
                >
                  <input
                    type="radio"
                    name="cfTeaserWindow"
                    value={win.id}
                    checked={checked}
                    onChange={() => setLaunchWindowId(win.id)}
                    className="size-4 accent-primary"
                  />
                  <span className="min-w-0 leading-snug">{win.shortLabel}</span>
                </label>
              )
            })}
          </div>
        </fieldset>

        {/* Live visual preview (flat surface panel, zero nested .card) */}
        <div data-cf-teaser-preview className="space-y-3 rounded-md bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge tone="accent" wrap>
              Sắp ra mắt · {teaserModel.verticalLabel}
            </Badge>
            <span className="text-sm font-semibold text-primary">give.vn</span>
          </div>
          <p data-cf-teaser-preview-title className="text-h3 font-bold break-words text-fg">
            {teaserModel.title}
          </p>
          <p className="text-sm break-words text-muted">{teaserModel.tagline}</p>
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-3">
            <span className="text-sm text-muted">Mục tiêu dự kiến</span>
            <span
              data-cf-teaser-preview-goal
              className={cn(
                "text-h3 font-bold text-primary tabular-nums",
                teaserModel.goalVnd > 0 && "whitespace-nowrap"
              )}
            >
              {teaserModel.goalText}
            </span>
          </div>
          <p className="text-sm text-muted">
            {teaserModel.launchWindowLabel} · 0% phí nền tảng · {checklist.score}/{checklist.total} điểm sẵn sàng
          </p>
        </div>

        {/* 1-tap actions: Copy Caption + Download 1:1 PNG */}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap print:hidden">
          <Button
            type="button"
            variant="secondary"
            onClick={() => void handleCopyCaption()}
            data-cf-copy-teaser-caption
            data-copied={copyState === "copied" ? "" : undefined}
            data-failed={copyState === "failed" ? "" : undefined}
            className={cn(
              "min-h-11 flex-1 max-sm:w-full",
              copyState === "copied" && "border-primary text-primary",
              copyState === "failed" && "border-danger text-danger"
            )}
          >
            {copyState === "copied" ? (
              <CheckIcon width={20} height={20} className="shrink-0" />
            ) : (
              <SparkIcon width={20} height={20} className="shrink-0" />
            )}
            <span>
              {copyState === "copied"
                ? "Đã chép bài đăng Sắp ra mắt"
                : copyState === "failed"
                  ? "Thử chép lại"
                  : "Chép bài đăng Sắp ra mắt"}
            </span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            onPointerEnter={preloadTeaserCardChunks}
            onFocus={preloadTeaserCardChunks}
            onTouchStart={preloadTeaserCardChunks}
            onClick={() => void handleExportPng()}
            disabled={isExportingPng}
            aria-busy={isExportingPng}
            data-cf-export-teaser-png
            className="min-h-11 flex-1 max-sm:w-full"
          >
            <ImageIcon width={20} height={20} className="shrink-0" />
            <span>{isExportingPng ? "Đang tạo thẻ ảnh..." : "Tải thẻ ảnh 1:1 (PNG)"}</span>
          </Button>
        </div>

        {/* Dedicated live regions outside the buttons (Modern Web Guidance copy-button) */}
        <div className="space-y-1">
          <p
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-cf-teaser-copy-status
            className={cn(
              "text-sm",
              copyAnnouncement ? (copyState === "failed" ? "text-danger" : "text-primary") : "sr-only"
            )}
          >
            {copyAnnouncement}
          </p>
          <p
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-cf-teaser-png-status
            className={cn("text-sm", pngStatus ? "text-fg" : "sr-only")}
          >
            {pngStatus}
          </p>
        </div>

        {/* Collapsible caption preview (progressive disclosure, zero text walls) */}
        <details className="group border-t border-border pt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
            <span>Xem trước nội dung bài đăng (Facebook / Threads / Zalo / Discord)</span>
            <ChevronDownIcon
              width={16}
              height={16}
              className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <pre
            data-cf-teaser-caption-preview
            className="mt-2 overflow-x-auto rounded-md bg-surface p-3 font-sans text-sm break-words whitespace-pre-wrap text-fg"
          >
            {teaserCaption}
          </pre>
        </details>
      </section>
    </div>
  )
}
