"use client"

import Link from "next/link"
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import {
  AlertCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  LedgerIcon,
  ShareIcon,
  ShieldIcon,
  SparkIcon,
} from "@/components/ui/icons"
import { Progress, type ProgressTone } from "@/components/ui/Progress"
import type { CampaignType } from "@/lib/campaigns"
import {
  CLOSING_IMPACT_AI_DISCLAIMER_VI,
  CLOSING_IMPACT_AI_MAX_SUMMARY_CHARS,
  CLOSING_IMPACT_MAX_SUMMARY_SCAN_CHARS,
  ClosingImpactAiErrorResponseSchema,
  ClosingImpactAiResponseSchema,
  computeClosingImpactReconciliation,
  evaluateClosingImpactLocal,
  formatShareableThankYouSummary,
  redactClosingImpactPii,
  type ClosingImpactAiRequest,
  type ClosingImpactAiResponse,
  type ClosingImpactCheckItem,
  type ClosingImpactCoachProvider,
  type ClosingImpactLedgerSnapshot,
  type ClosingImpactMilestoneRef,
  type ClosingImpactPiiFinding,
  type ClosingImpactReadinessTier,
  type ClosingImpactScope,
  type ClosingImpactTone,
} from "@/lib/closing-impact-assistant"
import { SLUG_PATTERN } from "@/lib/slug"
import {
  IMPACT_HIGHLIGHT_FIELD_MAX,
  IMPACT_HIGHLIGHTS_MAX,
  IMPACT_SUMMARY_MAX,
  type ImpactHighlight,
} from "@/lib/transparency"

export const CLOSING_IMPACT_ASSISTANT_SECTION_ID = "closing-impact-assistant"

export interface ClosingImpactAssistantProps {
  campaignId: string
  campaignTitle: string
  campaignSlug: string
  campaignType: CampaignType
  /** Whether the viewer is the campaign owner (`true`) or an accepted `#264` co-organizer editor (`false`). */
  isOwner: boolean
  /**
   * Whitelisted public aggregate snapshot built from `public_campaigns` ONLY when
   * `isOwner && totals`; ALWAYS ignored/null for `#264` co-organizer editors.
   */
  ledgerSnapshot?: ClosingImpactLedgerSnapshot | null
  /** Non-sensitive milestone metadata for local proof matching & thank-you summary. */
  milestones?: readonly ClosingImpactMilestoneRef[]
  /** Canonical public site origin for shareable thank-you links. */
  origin?: string | null
  /** Controlled draft summary from `ImpactReportSection`. */
  summary: string
  /** Controlled draft highlights from `ImpactReportSection`. */
  highlights: readonly ImpactHighlight[]
  /** True while Vietnamese Telex/VNI IME composition is active on summary or highlight inputs. */
  isComposing?: boolean
  /** Controlled callback to update `summary` in `ImpactReportSection`. */
  onChangeSummary: (nextSummary: string) => void
  /** Controlled callback to replace `highlights` rows in `ImpactReportSection`. */
  onChangeHighlights: (nextHighlights: ImpactHighlight[]) => void
  /** Optional fetch implementation override for unit tests. */
  fetchImpl?: typeof fetch
  className?: string
}

interface FieldUndoState {
  previousValue: string
  appliedValue: string
}

interface HighlightsUndoState {
  previousRows: ImpactHighlight[]
  appliedRows: ImpactHighlight[]
}

interface PiiMaskFieldEntry {
  previous: string
  applied: string
}

interface PiiMaskHighlightUndoEntry {
  index: number
  label: PiiMaskFieldEntry | null
  value: PiiMaskFieldEntry | null
}

interface PiiMaskUndoState {
  summary: PiiMaskFieldEntry | null
  highlights: PiiMaskHighlightUndoEntry[]
  redactedCount: number
}

const PROVIDER_LABELS_VI: Record<ClosingImpactCoachProvider, string> = {
  dosclaw: "Trợ lý AI Give",
  "ai-gateway": "AI Gateway",
  deterministic: "Quy tắc minh bạch Give",
}

const TONE_OPTIONS: ReadonlyArray<{ value: ClosingImpactTone; labelVi: string }> = [
  { value: "grateful", labelVi: "Tri ân người ủng hộ" },
  { value: "formal", labelVi: "Trang trọng, chuẩn NĐ 93" },
  { value: "community", labelVi: "Gần gũi cộng đồng" },
]

function tierBadgeTone(tier: ClosingImpactReadinessTier): BadgeTone {
  switch (tier) {
    case "ready":
      return "brand"
    case "needs_polish":
      return "warning"
    case "incomplete":
      return "danger"
  }
}

function tierLabelVi(tier: ClosingImpactReadinessTier): string {
  switch (tier) {
    case "ready":
      return "Sẵn sàng công bố"
    case "needs_polish":
      return "Cần hoàn thiện thêm"
    case "incomplete":
      return "Chưa đầy đủ"
  }
}

function tierProgressTone(tier: ClosingImpactReadinessTier): ProgressTone {
  switch (tier) {
    case "ready":
      return "primary"
    case "needs_polish":
      return "warning"
    case "incomplete":
      return "danger"
  }
}

function formatPiiFieldLocationVi(finding: ClosingImpactPiiFinding): string {
  if (finding.field === "summary") {
    return "Nội dung báo cáo"
  }
  const indexSuffix = finding.highlightIndex !== undefined ? ` #${finding.highlightIndex + 1}` : ""
  return finding.field === "highlight_label" ? `Tiêu đề chỉ số${indexSuffix}` : `Giá trị chỉ số${indexSuffix}`
}

function cloneHighlights(rows: readonly ImpactHighlight[]): ImpactHighlight[] {
  return rows.map((row) => ({ label: row.label, value: row.value }))
}

function highlightsEqual(a: readonly ImpactHighlight[], b: readonly ImpactHighlight[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]?.label !== b[i]?.label || a[i]?.value !== b[i]?.value) {
      return false
    }
  }
  return true
}

function parseRetryAfterSeconds(headerValue: string | null, bodySeconds?: number): number | null {
  if (headerValue) {
    const trimmed = headerValue.trim()
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10)
      if (Number.isFinite(parsed) && parsed > 0) return parsed
    } else {
      const dateMs = Date.parse(trimmed)
      if (Number.isFinite(dateMs)) {
        const diffSec = Math.ceil((dateMs - Date.now()) / 1000)
        if (diffSec > 0) return diffSec
      }
    }
  }
  if (typeof bodySeconds === "number" && Number.isFinite(bodySeconds) && bodySeconds > 0) {
    return Math.ceil(bodySeconds)
  }
  return null
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === "undefined") return false
  const textarea = document.createElement("textarea")
  textarea.value = text
  textarea.setAttribute("readonly", "")
  textarea.style.position = "fixed"
  textarea.style.opacity = "0"
  textarea.style.pointerEvents = "none"
  document.body.appendChild(textarea)
  try {
    textarea.focus()
    textarea.select()
    return typeof document.execCommand === "function" && document.execCommand("copy")
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}

/**
 * Browser-local Decree 13 PII guard, exact `BigInt` closing ledger
 * reconciliation strip (owner-only; strict `#264` isolation), 0–100 5-check
 * closing readiness checklist, opt-in AI Coach (explicit per-field Apply/Undo),
 * and 1-click Shareable Thank-You Summary studio mounted inside
 * `ImpactReportSection` on `/quan-ly/chien-dich/[id]#impact-report`
 * (Give v32A Phase 2, DOS/Give#664).
 *
 * Invariants:
 * - Strictly client-safe: imports only from `@/lib/closing-impact-assistant`,
 *   `@/lib/campaigns`, `@/lib/slug`, `@/lib/transparency`, and `@/components/ui/*`.
 * - Preserves every `ImpactReportSection` & `/quan-ly/chien-dich/[id]` DOM contract:
 *   zero `type="submit"`, zero `.btn-primary`, zero `<textarea>`, zero `<ol>`,
 *   zero `<details>`, zero `<fieldset>`, zero nested `.card`, zero `rounded-full`.
 * - Layer 1 runs 100% locally in the browser with zero network requests and
 *   defers live scans while Vietnamese Telex/VNI IME composition (`isComposing`)
 *   is active.
 * - 1-click local PII masking explicitly preserves any unscanned tail beyond
 *   `IMPACT_SUMMARY_MAX` / `IMPACT_HIGHLIGHT_FIELD_MAX` / `IMPACT_HIGHLIGHTS_MAX`
 *   and maintains per-field manual-edit-safe Undo across `summary` and every
 *   highlight `label` & `value`.
 * - Layer 2 (`POST /api/campaigns/impact-report-ai-check`) is explicit opt-in
 *   only, guarded by `AbortController`, monotonic `requestSeqRef`, and
 *   `ClosingImpactAiResponseSchema.safeParse`.
 */
export function ClosingImpactAssistant({
  campaignId,
  campaignTitle,
  campaignSlug,
  campaignType,
  isOwner,
  ledgerSnapshot = null,
  milestones,
  origin,
  summary,
  highlights,
  isComposing = false,
  onChangeSummary,
  onChangeHighlights,
  fetchImpl,
  className,
}: ClosingImpactAssistantProps) {
  const baseId = useId()
  const abortControllerRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const scope: ClosingImpactScope = isOwner ? "owner" : "content_only"
  const effectiveLedgerSnapshot = scope === "owner" ? ledgerSnapshot : null

  // Defer live local evaluation while Vietnamese Telex/VNI IME composition is active;
  // freezes the last non-composing snapshot and resumes immediately on compositionend.
  const [lastStableDraft, setLastStableDraft] = useState<{
    summary: string
    highlights: readonly ImpactHighlight[]
  }>(() => ({ summary, highlights }))

  if (!isComposing && (lastStableDraft.summary !== summary || lastStableDraft.highlights !== highlights)) {
    setLastStableDraft({ summary, highlights })
  }

  const evaluatedSummary = isComposing ? lastStableDraft.summary : summary
  const evaluatedHighlights = isComposing ? lastStableDraft.highlights : highlights

  const [checklistOpen, setChecklistOpen] = useState(false)
  const [shareableOpen, setShareableOpen] = useState(false)
  const [copiedState, setCopiedState] = useState<"idle" | "copied" | "failed">("idle")
  const [tone, setTone] = useState<ClosingImpactTone>("grateful")

  // Layer 1 local PII mask Undo state (per-field manual-edit-safe across summary & highlights)
  const [piiMaskUndo, setPiiMaskUndo] = useState<PiiMaskUndoState | null>(null)

  // Layer 2 opt-in AI Coach state
  const [isLoading, setIsLoading] = useState(false)
  const [errorState, setErrorState] = useState<{ tone: "danger" | "warning"; messageVi: string } | null>(null)
  const [response, setResponse] = useState<ClosingImpactAiResponse | null>(null)
  const [statusAnnouncement, setStatusAnnouncement] = useState("")

  // Independent manual-edit-safe Apply / Undo states for AI Coach suggestions
  const [summaryUndo, setSummaryUndo] = useState<FieldUndoState | null>(null)
  const [highlightsUndo, setHighlightsUndo] = useState<HighlightsUndoState | null>(null)

  // Abort any in-flight AI request & clear timers cleanly on unmount.
  useEffect(() => {
    return () => {
      requestSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [])

  const reconciliation = useMemo(
    () => (effectiveLedgerSnapshot ? computeClosingImpactReconciliation(effectiveLedgerSnapshot) : null),
    [effectiveLedgerSnapshot]
  )

  const localEval = useMemo(
    () =>
      evaluateClosingImpactLocal({
        summary: evaluatedSummary,
        highlights: evaluatedHighlights,
        campaignType,
        scope,
        ledgerSnapshot: effectiveLedgerSnapshot,
        milestones,
      }),
    [evaluatedSummary, evaluatedHighlights, campaignType, scope, effectiveLedgerSnapshot, milestones]
  )

  const shareableThankYouText = useMemo(
    () =>
      formatShareableThankYouSummary({
        campaignTitle,
        campaignSlug,
        campaignType,
        origin,
        summary: evaluatedSummary,
        highlights: evaluatedHighlights,
        milestones,
        ledgerSnapshot: effectiveLedgerSnapshot,
      }),
    [
      campaignTitle,
      campaignSlug,
      campaignType,
      origin,
      evaluatedSummary,
      evaluatedHighlights,
      milestones,
      effectiveLedgerSnapshot,
    ]
  )

  const passedCount = localEval.checks.filter((c) => c.status === "pass").length
  const warnCount = localEval.checks.filter((c) => c.status === "warn").length
  const missingCount = localEval.checks.filter((c) => c.status === "missing").length

  // Derive active per-field Undo snapshot defensively against live controlled
  // `summary` and `highlights` so manual user edits can NEVER be clobbered.
  const activePiiUndo = useMemo(() => {
    if (!piiMaskUndo) return null
    const summaryEntry = piiMaskUndo.summary && summary === piiMaskUndo.summary.applied ? piiMaskUndo.summary : null

    const highlightEntries: PiiMaskHighlightUndoEntry[] = []
    for (const entry of piiMaskUndo.highlights) {
      const liveRow = highlights[entry.index]
      if (!liveRow) continue
      const labelEntry = entry.label && liveRow.label === entry.label.applied ? entry.label : null
      const valueEntry = entry.value && liveRow.value === entry.value.applied ? entry.value : null
      if (labelEntry || valueEntry) {
        highlightEntries.push({
          index: entry.index,
          label: labelEntry,
          value: valueEntry,
        })
      }
    }

    const totalFields =
      (summaryEntry ? 1 : 0) +
      highlightEntries.reduce((acc, item) => acc + (item.label ? 1 : 0) + (item.value ? 1 : 0), 0)

    if (totalFields === 0) return null

    return {
      summary: summaryEntry,
      highlights: highlightEntries,
      redactedCount: piiMaskUndo.redactedCount,
      undoableFieldCount: totalFields,
    }
  }, [piiMaskUndo, summary, highlights])

  const activeSummaryUndo = summaryUndo && summary === summaryUndo.appliedValue ? summaryUndo : null
  const activeHighlightsUndo =
    highlightsUndo && highlightsEqual(highlights, highlightsUndo.appliedRows) ? highlightsUndo : null

  // Layer 1: 1-click browser-local PII masking with oversized-tail preservation
  // and per-field manual-edit-safe Undo across `summary` AND every highlight.
  const handleMaskPii = () => {
    if (isComposing) return

    const redacted = redactClosingImpactPii({ summary, highlights })
    const nextSummary = redacted.summary + summary.slice(CLOSING_IMPACT_MAX_SUMMARY_SCAN_CHARS)
    const nextHighlights: ImpactHighlight[] = highlights.map((row, idx) => {
      const redactedRow = redacted.highlights[idx]
      if (!redactedRow) {
        return { label: row.label, value: row.value }
      }
      return {
        label: redactedRow.label + row.label.slice(IMPACT_HIGHLIGHT_FIELD_MAX),
        value: redactedRow.value + row.value.slice(IMPACT_HIGHLIGHT_FIELD_MAX),
      }
    })

    const summaryChanged = nextSummary !== summary
    const highlightsChanged = !highlightsEqual(nextHighlights, highlights)

    if (!redacted.changed || (!summaryChanged && !highlightsChanged)) {
      setStatusAnnouncement("Không có dữ liệu cá nhân nào có thể che tự động trong báo cáo hiện tại.")
      return
    }

    const nextSummaryUndoEntry: PiiMaskFieldEntry | null = summaryChanged
      ? {
          previous: activePiiUndo?.summary ? activePiiUndo.summary.previous : summary,
          applied: nextSummary,
        }
      : (activePiiUndo?.summary ?? null)

    const existingHighlightUndoByIndex = new Map<number, PiiMaskHighlightUndoEntry>()
    if (activePiiUndo) {
      for (const item of activePiiUndo.highlights) {
        existingHighlightUndoByIndex.set(item.index, item)
      }
    }

    const nextHighlightUndoEntries: PiiMaskHighlightUndoEntry[] = []
    for (let i = 0; i < highlights.length; i += 1) {
      const prevRow = highlights[i]!
      const nextRow = nextHighlights[i]!
      const existing = existingHighlightUndoByIndex.get(i)

      const labelChanged = nextRow.label !== prevRow.label
      const valueChanged = nextRow.value !== prevRow.value

      const labelEntry: PiiMaskFieldEntry | null = labelChanged
        ? {
            previous: existing?.label ? existing.label.previous : prevRow.label,
            applied: nextRow.label,
          }
        : (existing?.label ?? null)

      const valueEntry: PiiMaskFieldEntry | null = valueChanged
        ? {
            previous: existing?.value ? existing.value.previous : prevRow.value,
            applied: nextRow.value,
          }
        : (existing?.value ?? null)

      if (labelEntry || valueEntry) {
        nextHighlightUndoEntries.push({
          index: i,
          label: labelEntry,
          value: valueEntry,
        })
      }
    }

    if (summaryChanged) {
      onChangeSummary(nextSummary)
      setSummaryUndo(null)
    }
    if (highlightsChanged) {
      onChangeHighlights(nextHighlights)
      setHighlightsUndo(null)
    }

    setPiiMaskUndo({
      summary: nextSummaryUndoEntry,
      highlights: nextHighlightUndoEntries,
      redactedCount: redacted.redactedCount,
    })
    setStatusAnnouncement(
      `Đã che mờ ${redacted.redactedCount} thông tin cá nhân trực tiếp trên trình duyệt. Bạn có thể bấm Hoàn tác che mờ bất kỳ lúc nào.`
    )
  }

  const handleUndoPiiMask = () => {
    if (!activePiiUndo) {
      setPiiMaskUndo(null)
      return
    }

    let restoredSummary = false
    if (activePiiUndo.summary && summary === activePiiUndo.summary.applied) {
      onChangeSummary(activePiiUndo.summary.previous)
      restoredSummary = true
    }

    let restoredAnyHighlight = false
    if (activePiiUndo.highlights.length > 0) {
      const nextHighlights = cloneHighlights(highlights)
      for (const entry of activePiiUndo.highlights) {
        const liveRow = nextHighlights[entry.index]
        if (!liveRow) continue
        if (entry.label && liveRow.label === entry.label.applied) {
          liveRow.label = entry.label.previous
          restoredAnyHighlight = true
        }
        if (entry.value && liveRow.value === entry.value.applied) {
          liveRow.value = entry.value.previous
          restoredAnyHighlight = true
        }
      }
      if (restoredAnyHighlight) {
        onChangeHighlights(nextHighlights)
      }
    }

    setPiiMaskUndo(null)
    if (restoredSummary || restoredAnyHighlight) {
      setStatusAnnouncement("Đã hoàn tác thao tác che mờ cho các trường chưa chỉnh sửa thủ công.")
    }
  }

  // Layer 1: 1-click Copy Shareable Thank-You Summary
  const handleCopyThankYou = async () => {
    const ok = await copyTextToClipboard(shareableThankYouText)
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current)
    }
    if (ok) {
      setCopiedState("copied")
      setStatusAnnouncement("Đã sao chép mẫu lời cảm ơn tổng kết chiến dịch (đã kiểm tra an toàn dữ liệu cá nhân).")
      copyTimerRef.current = setTimeout(() => {
        setCopiedState("idle")
        copyTimerRef.current = null
      }, 3000)
    } else {
      setCopiedState("failed")
      setShareableOpen(true)
      setStatusAnnouncement(
        "Không thể sao chép tự động. Vui lòng chọn và sao chép trực tiếp từ khung xem trước bên dưới."
      )
    }
  }

  // Layer 2: Explicit opt-in AI Closing Impact Report Coach
  const handleCancelAi = useCallback(() => {
    requestSeqRef.current += 1
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setIsLoading(false)
    setErrorState(null)
    setStatusAnnouncement("Đã hủy yêu cầu gợi ý biên tập báo cáo tổng kết bằng AI.")
  }, [])

  const handleAiCoach = useCallback(async () => {
    abortControllerRef.current?.abort()
    const requestId = ++requestSeqRef.current
    const controller = new AbortController()
    abortControllerRef.current = controller

    setIsLoading(true)
    setErrorState(null)
    setStatusAnnouncement("Đang chạy gợi ý biên tập báo cáo tổng kết bằng AI…")

    const sanitizedHighlights = highlights
      .slice(0, IMPACT_HIGHLIGHTS_MAX)
      .map((item) => ({
        label: item.label.trim().slice(0, IMPACT_HIGHLIGHT_FIELD_MAX),
        value: item.value.trim().slice(0, IMPACT_HIGHLIGHT_FIELD_MAX),
      }))
      .filter((item) => item.label.length > 0 || item.value.length > 0)

    const payload: ClosingImpactAiRequest = {
      campaignId,
      summary: summary.slice(0, CLOSING_IMPACT_AI_MAX_SUMMARY_CHARS),
      highlights: sanitizedHighlights,
      tone,
    }

    const activeFetch = fetchImpl ?? fetch

    try {
      const res = await activeFetch("/api/campaigns/impact-report-ai-check", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })

      let parsedJson: unknown = null
      try {
        parsedJson = await res.json()
      } catch {
        parsedJson = null
      }

      if (requestId !== requestSeqRef.current || controller.signal.aborted) {
        return
      }

      if (!res.ok) {
        const parsedError = ClosingImpactAiErrorResponseSchema.safeParse(parsedJson)
        const serverMsg = parsedError.success ? parsedError.data.error : undefined
        const serverRetrySec = parsedError.success ? parsedError.data.retryAfterSeconds : undefined

        if (res.status === 401) {
          const msg =
            serverMsg || "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để sử dụng trợ lý báo cáo tổng kết AI."
          setErrorState({ tone: "danger", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        if (res.status === 403) {
          const msg = serverMsg || "Bạn không có quyền chạy trợ lý báo cáo tổng kết AI cho chiến dịch này."
          setErrorState({ tone: "danger", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        if (res.status === 413) {
          const msg =
            serverMsg ||
            "Nội dung báo cáo tổng kết gửi kiểm tra vượt quá giới hạn tối đa 16 KB. Vui lòng rút gọn rồi thử lại."
          setErrorState({ tone: "warning", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }
        if (res.status === 429) {
          const retryAfter = parseRetryAfterSeconds(res.headers.get("Retry-After"), serverRetrySec)
          const msg =
            serverMsg ||
            (retryAfter
              ? `Bạn đã đạt giới hạn gợi ý biên tập AI tạm thời. Vui lòng thử lại sau ${retryAfter} giây; bộ đối soát và che PII trên trình duyệt vẫn hoạt động bình thường.`
              : "Bạn đã đạt giới hạn gợi ý biên tập AI (10 lượt / 15 phút). Vui lòng thử lại sau ít phút.")
          setErrorState({ tone: "warning", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }

        const msg =
          serverMsg ||
          "Không thể hoàn tất gợi ý biên tập AI lúc này. Nội dung của bạn vẫn nguyên vẹn và kiểm tra cục bộ vẫn hoạt động."
        setErrorState({ tone: "danger", messageVi: msg })
        setStatusAnnouncement(msg)
        return
      }

      const validated = ClosingImpactAiResponseSchema.safeParse(parsedJson)
      if (!validated.success) {
        const msg = "Phản hồi từ trợ lý báo cáo tổng kết AI không đúng định dạng. Vui lòng thử lại sau."
        setErrorState({ tone: "danger", messageVi: msg })
        setStatusAnnouncement(msg)
        return
      }

      setResponse(validated.data)
      setSummaryUndo(null)
      setHighlightsUndo(null)
      setStatusAnnouncement(
        `Đã hoàn tất gợi ý biên tập báo cáo tổng kết AI. Điểm sẵn sàng: ${validated.data.local.score}/100.`
      )
    } catch (error: unknown) {
      if (requestId !== requestSeqRef.current || controller.signal.aborted) {
        return
      }
      if (
        (error instanceof DOMException && error.name === "AbortError") ||
        (typeof error === "object" && error !== null && (error as { name?: string }).name === "AbortError")
      ) {
        return
      }
      const msg =
        "Không thể kết nối máy chủ trợ lý báo cáo tổng kết AI. Hãy kiểm tra mạng và thử lại sau — nội dung của bạn vẫn nguyên vẹn."
      setErrorState({ tone: "danger", messageVi: msg })
      setStatusAnnouncement(msg)
    } finally {
      if (requestId === requestSeqRef.current) {
        setIsLoading(false)
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
      }
    }
  }, [campaignId, fetchImpl, highlights, summary, tone])

  // Independent manual-edit-safe Apply & Undo handlers for AI suggestions
  const applySuggestedSummary = (suggested: string) => {
    if (isComposing) return
    const bounded = suggested.slice(0, IMPACT_SUMMARY_MAX)
    const previousValue = activeSummaryUndo ? activeSummaryUndo.previousValue : summary
    onChangeSummary(bounded)
    setPiiMaskUndo((prev) => (prev ? { ...prev, summary: null } : null))
    setSummaryUndo({ previousValue, appliedValue: bounded })
    setStatusAnnouncement(
      "Đã áp dụng khung báo cáo gợi ý vào ô Nội dung báo cáo. Bạn có thể bấm Hoàn tác bất kỳ lúc nào."
    )
  }

  const undoSuggestedSummary = () => {
    if (!activeSummaryUndo) return
    if (summary !== activeSummaryUndo.appliedValue) {
      setSummaryUndo(null)
      return
    }
    onChangeSummary(activeSummaryUndo.previousValue)
    setSummaryUndo(null)
    setStatusAnnouncement("Đã hoàn tác ô Nội dung báo cáo về phiên bản trước đó.")
  }

  const applySuggestedHighlights = (suggested: readonly ImpactHighlight[]) => {
    if (isComposing) return
    const boundedRows = suggested.slice(0, IMPACT_HIGHLIGHTS_MAX).map((row) => ({
      label: row.label.trim().slice(0, IMPACT_HIGHLIGHT_FIELD_MAX),
      value: row.value.trim().slice(0, IMPACT_HIGHLIGHT_FIELD_MAX),
    }))
    if (boundedRows.length === 0) return

    const previousRows = activeHighlightsUndo ? activeHighlightsUndo.previousRows : cloneHighlights(highlights)
    onChangeHighlights(boundedRows)
    setPiiMaskUndo((prev) => (prev ? { ...prev, highlights: [] } : null))
    setHighlightsUndo({ previousRows, appliedRows: boundedRows })
    setStatusAnnouncement("Đã áp dụng các chỉ số nổi bật gợi ý. Bạn có thể bấm Hoàn tác bất kỳ lúc nào.")
  }

  const undoSuggestedHighlights = () => {
    if (!activeHighlightsUndo) return
    if (!highlightsEqual(highlights, activeHighlightsUndo.appliedRows)) {
      setHighlightsUndo(null)
      return
    }
    onChangeHighlights(cloneHighlights(activeHighlightsUndo.previousRows))
    setHighlightsUndo(null)
    setStatusAnnouncement("Đã hoàn tác danh sách chỉ số nổi bật về phiên bản trước đó.")
  }

  const headingId = `${baseId}-heading`
  const checklistId = `${baseId}-checklist`
  const shareableId = `${baseId}-shareable`
  const toneSelectId = `${baseId}-tone`
  const safeSlug = SLUG_PATTERN.test(campaignSlug.trim()) ? campaignSlug.trim() : null
  const publicReportHref = safeSlug ? `/chien-dich/${encodeURIComponent(safeSlug)}/bao-cao` : null

  return (
    <section
      id={CLOSING_IMPACT_ASSISTANT_SECTION_ID}
      aria-labelledby={headingId}
      data-closing-impact-assistant
      data-impact-assistant-scope={scope}
      className={`max-w-160 min-w-0 card p-4 sm:p-6 ${className ?? ""}`.trim()}
    >
      {/* Layer 1: Browser-Local Decree 13 PII Guard, BigInt Reconciliation & Readiness Scorer */}
      <div className="space-y-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 id={headingId} className="flex min-w-0 items-center gap-2 text-h3 text-fg">
            <ShieldIcon width={20} height={20} className="shrink-0 text-primary" />
            <span className="min-w-0 break-words">Trợ lý đối soát NĐ 93 &amp; bảo vệ NĐ 13</span>
          </h3>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge tone={tierBadgeTone(localEval.tier)} wrap data-impact-tier={localEval.tier}>
              {tierLabelVi(localEval.tier)}
            </Badge>
            {!isOwner && (
              <Badge tone="info" wrap data-impact-editor-badge>
                Đồng tổ chức
              </Badge>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-base text-fg">
              Điểm sẵn sàng báo cáo tổng kết:{" "}
              <strong className="font-semibold text-fg tabular-nums" data-impact-score>
                {localEval.score}/100
              </strong>
            </p>
            <p className="text-sm text-muted tabular-nums" data-impact-counts>
              {passedCount}/{localEval.checks.length} tiêu chí đạt
              {warnCount > 0 ? ` · ${warnCount} cần lưu ý` : ""}
              {missingCount > 0 ? ` · ${missingCount} còn thiếu` : ""}
            </p>
          </div>
          <Progress
            value={localEval.score}
            max={100}
            tone={tierProgressTone(localEval.tier)}
            aria-label="Điểm sẵn sàng báo cáo tổng kết chiến dịch"
          />
          <p className="max-w-[68ch] text-sm text-muted" data-impact-privacy-note>
            Rà soát lộ dữ liệu cá nhân (NĐ 13/2023) trên cả nội dung lẫn toàn bộ chỉ số nổi bật và chấm điểm chạy 100%
            cục bộ trên trình duyệt — không gửi dữ liệu khi bạn đang gõ.
          </p>
        </div>

        {/* Owner-only exact BigInt ledger reconciliation strip OR #264 content_only notice */}
        {scope === "owner" && reconciliation ? (
          <div
            className="min-w-0 space-y-3 rounded-md border border-border bg-surface p-4"
            data-impact-reconciliation-strip
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h4 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-fg">
                <LedgerIcon width={18} height={18} className="shrink-0 text-primary" />
                <span className="min-w-0 break-words">Đối soát sổ cái công khai (số liệu chính xác BigInt)</span>
              </h4>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {reconciliation.isNonVndCampaign ? (
                  <Badge tone="warning" wrap data-impact-reconciliation-status="non_vnd">
                    Đơn vị {reconciliation.asset}
                  </Badge>
                ) : !reconciliation.isReconciled ? (
                  <Badge tone="danger" wrap data-impact-reconciliation-status="mismatch">
                    Cần kiểm tra đối soát
                  </Badge>
                ) : reconciliation.hasUnexplainedOut ? (
                  <Badge tone="warning" wrap data-impact-reconciliation-status="unexplained">
                    Còn {reconciliation.unexplainedOutCount} khoản chưa giải trình
                  </Badge>
                ) : (
                  <Badge tone="brand" wrap data-impact-reconciliation-status="reconciled">
                    Sổ cái khớp từng đồng
                  </Badge>
                )}
              </div>
            </div>

            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="min-w-0 rounded border border-border bg-bg p-2.5">
                <dt className="text-xs font-medium text-muted">Tổng thu</dt>
                <dd className="mt-0.5 text-sm font-bold break-words text-fg tabular-nums" data-impact-rec-paid>
                  {reconciliation.formatted.paid}
                </dd>
              </div>
              <div className="min-w-0 rounded border border-border bg-bg p-2.5">
                <dt className="text-xs font-medium text-muted">Đã giải ngân</dt>
                <dd className="mt-0.5 text-sm font-bold break-words text-fg tabular-nums" data-impact-rec-disbursed>
                  {reconciliation.formatted.disbursed}
                </dd>
              </div>
              <div className="min-w-0 rounded border border-border bg-bg p-2.5">
                <dt className="text-xs font-medium text-muted">Đã hoàn trả</dt>
                <dd className="mt-0.5 text-sm font-bold break-words text-fg tabular-nums" data-impact-rec-refunded>
                  {reconciliation.formatted.refunded}
                </dd>
              </div>
              <div className="min-w-0 rounded border border-border bg-bg p-2.5">
                <dt className="text-xs font-medium text-muted">Số dư còn lại</dt>
                <dd className="mt-0.5 text-sm font-bold break-words text-fg tabular-nums" data-impact-rec-remaining>
                  {reconciliation.formatted.remaining}
                </dd>
              </div>
              <div className="min-w-0 rounded border border-border bg-bg p-2.5">
                <dt className="text-xs font-medium text-muted">Tỷ lệ giải trình</dt>
                <dd className="mt-0.5 text-sm font-bold break-words text-fg tabular-nums" data-impact-rec-explained>
                  {reconciliation.disbursementsExplainedPercent !== null
                    ? `${reconciliation.disbursementsExplainedPercent}%`
                    : "Chưa phát sinh chi"}
                </dd>
              </div>
            </dl>

            {reconciliation.hasUnexplainedOut && (
              <p className="text-sm text-warning" data-impact-rec-unexplained-note>
                Còn <strong className="font-semibold tabular-nums">{reconciliation.unexplainedOutCount}</strong> khoản
                chi chưa giải trình ({reconciliation.formatted.unexplainedOut}). Hãy bổ sung chứng từ giải trình trước
                khi khẳng định đã quyết toán đầy đủ.
              </p>
            )}

            {reconciliation.isNonVndCampaign && (
              <p className="text-sm text-warning" data-impact-rec-nonvnd-note>
                Chiến dịch sử dụng đơn vị {reconciliation.asset} (không phải VNĐ); hệ thống giữ nguyên đơn vị gốc và
                không tự quy đổi sang VNĐ.
              </p>
            )}

            {publicReportHref && (
              <div className="pt-1">
                <Link href={publicReportHref} className="text-sm link" data-impact-report-public-link>
                  Mở trang báo cáo &amp; sao kê NĐ 93 công khai
                </Link>
              </div>
            )}
          </div>
        ) : !isOwner ? (
          <Callout tone="info" title="Phạm vi đồng tổ chức (chỉ nội dung)" data-impact-editor-notice>
            <p className="text-sm text-fg">
              Số liệu đối soát thu–chi công khai (tổng thu, đã giải ngân, số dư, sao kê) thuộc quyền riêng của người tổ
              chức chính. Bạn vẫn có thể sử dụng đầy đủ bộ che dữ liệu cá nhân NĐ 13 trên trình duyệt, kiểm tra 5 tiêu
              chí nội dung, gợi ý biên tập AI và mẫu lời cảm ơn chia sẻ (không kèm tổng tiền).
            </p>
          </Callout>
        ) : null}

        {/* Non-blocking Decree 13 PII warning banner (masked samples only) */}
        {localEval.pii.findings.length > 0 && (
          <Callout
            tone={localEval.pii.hasHighSeverityPii || localEval.pii.hasOffPlatformSolicitation ? "danger" : "warning"}
            title="Cảnh báo lộ thông tin cá nhân trước khi công bố (NĐ 13/2023/NĐ-CP)"
            data-impact-pii-banner
          >
            <div className="space-y-3">
              <ul className="space-y-2 text-sm text-fg" data-impact-pii-list>
                {localEval.pii.findings.map((finding) => (
                  <li
                    key={`${finding.field}-${finding.highlightIndex ?? "none"}-${finding.kind}`}
                    className="space-y-0.5 break-words"
                  >
                    <p className="font-semibold text-fg">
                      {finding.labelVi} ({formatPiiFieldLocationVi(finding)} ·{" "}
                      <span className="tabular-nums">{finding.count}</span> vị trí)
                    </p>
                    {finding.maskedSamples.length > 0 && (
                      <p className="font-mono text-xs text-muted" data-impact-pii-samples>
                        Mẫu đã che: {finding.maskedSamples.join(", ")}
                      </p>
                    )}
                    <p className="text-fg">{finding.adviceVi}</p>
                  </li>
                ))}
              </ul>

              {localEval.pii.redactableMatches > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11"
                    data-impact-mask-pii
                    onClick={handleMaskPii}
                  >
                    Che PII tự động trên trình duyệt ({localEval.pii.redactableMatches})
                  </Button>
                  <span className="text-sm text-muted">
                    Xử lý cục bộ, giữ nguyên số tiền VNĐ, ngày tháng và liên kết công khai.
                  </span>
                </div>
              )}
            </div>
          </Callout>
        )}

        {/* Persistent per-field manual-edit-safe Undo confirmation after 1-click PII masking */}
        {activePiiUndo && (
          <Callout tone="success" title="Đã che mờ thông tin cá nhân trên trình duyệt" data-impact-pii-masked-banner>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-fg">
                Đã che <span className="font-semibold tabular-nums">{activePiiUndo.redactedCount}</span> mục thông tin
                nhạy cảm. Bấm hoàn tác chỉ khôi phục những trường bạn chưa tự chỉnh sửa lại.
              </p>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 shrink-0"
                data-impact-undo-pii
                onClick={handleUndoPiiMask}
              >
                Hoàn tác che mờ
              </Button>
            </div>
          </Callout>
        )}

        {/* Collapsible 5-check closing readiness breakdown (button[aria-expanded] + ul, zero details/ol) */}
        <div>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 justify-start gap-2 px-2 text-left text-sm"
            aria-expanded={checklistOpen}
            aria-controls={checklistId}
            data-impact-checklist-toggle
            onClick={() => setChecklistOpen((prev) => !prev)}
          >
            <span>
              {checklistOpen
                ? "Thu gọn 5 tiêu chí sẵn sàng báo cáo tổng kết"
                : `Xem chi tiết ${localEval.checks.length} tiêu chí sẵn sàng (${passedCount} đạt)`}
            </span>
            <ChevronDownIcon width={16} height={16} className={checklistOpen ? "shrink-0 rotate-180" : "shrink-0"} />
          </Button>

          <div
            id={checklistId}
            hidden={!checklistOpen}
            className={checklistOpen ? "mt-3 border-t border-border pt-3" : undefined}
          >
            <ul className="divide-y divide-border" data-impact-checklist>
              {localEval.checks.map((item) => (
                <ReadinessCheckRow key={item.id} item={item} />
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* 1-Click Shareable Thank-You Summary (zero network, PII-safe) */}
      <div className="mt-4 space-y-3 border-t border-border pt-4" data-impact-shareable-section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-fg">
              <ShareIcon width={16} height={16} className="shrink-0 text-primary" />
              <span>Mẫu lời cảm ơn chia sẻ nhanh (Facebook / Zalo)</span>
            </h4>
            <p className="text-xs text-muted">
              Tạo ngay trên trình duyệt, tự động lọc PII và gắn đường dẫn trang chiến dịch &amp; báo cáo công khai.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 gap-2 text-sm"
              data-impact-copy-thankyou
              onClick={() => {
                void handleCopyThankYou()
              }}
            >
              {copiedState === "copied" ? (
                <>
                  <CheckIcon width={16} height={16} />
                  <span>Đã sao chép</span>
                </>
              ) : (
                <span>Sao chép lời cảm ơn</span>
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 gap-1.5 text-sm"
              aria-expanded={shareableOpen}
              aria-controls={shareableId}
              data-impact-shareable-toggle
              onClick={() => setShareableOpen((prev) => !prev)}
            >
              <span>{shareableOpen ? "Ẩn mẫu" : "Xem trước"}</span>
              <ChevronDownIcon width={16} height={16} className={shareableOpen ? "shrink-0 rotate-180" : "shrink-0"} />
            </Button>
          </div>
        </div>

        <div id={shareableId} hidden={!shareableOpen}>
          <pre
            className="max-h-60 overflow-auto rounded bg-surface p-3 font-mono text-sm break-words whitespace-pre-wrap text-fg"
            data-impact-shareable-preview
          >
            {shareableThankYouText}
          </pre>
        </div>
      </div>

      {/* Layer 2: Explicit Opt-In AI Closing Impact Report Coach */}
      <div className="mt-4 space-y-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor={toneSelectId} className="label">
              Giọng văn gợi ý
            </label>
            <select
              id={toneSelectId}
              className="field min-h-11 w-auto text-sm"
              value={tone}
              disabled={isLoading}
              data-impact-ai-tone
              onChange={(event) => setTone(event.target.value as ClosingImpactTone)}
            >
              {TONE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.labelVi}
                </option>
              ))}
            </select>
          </div>

          <Button
            type="button"
            variant="secondary"
            className="min-h-11 gap-2"
            disabled={isLoading}
            aria-busy={isLoading}
            data-impact-ai-run
            onClick={() => {
              void handleAiCoach()
            }}
          >
            <SparkIcon width={20} height={20} />
            <span>
              {isLoading
                ? "Đang phân tích gợi ý AI…"
                : response
                  ? "Gợi ý biên tập lại bằng AI"
                  : "Gợi ý biên tập bằng AI"}
            </span>
          </Button>

          {isLoading && (
            <Button type="button" variant="ghost" className="min-h-11" data-impact-ai-cancel onClick={handleCancelAi}>
              Hủy
            </Button>
          )}
        </div>

        <p className="text-sm text-muted">
          {isLoading
            ? "Đang đối chiếu cấu trúc báo cáo và dữ liệu cá nhân, không làm thay đổi nội dung bạn đang soạn."
            : "Tối đa 10 lượt / 15 phút · Chỉ gửi khi bạn bấm nút, không tự ý ghi đè hay gửi biểu mẫu."}
        </p>

        {/* Polite status announcer for local PII mask, Copy, AI Coach, Apply & Undo */}
        <p aria-live="polite" aria-atomic="true" className="sr-only" data-impact-live-status>
          {statusAnnouncement}
        </p>

        {errorState && (
          <Callout tone={errorState.tone} role="alert" data-impact-ai-error>
            {errorState.messageVi}
          </Callout>
        )}

        {response && (
          <div className="space-y-5 border-t border-border pt-4" data-impact-ai-results>
            <div className="space-y-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h4 className="text-base font-semibold text-fg">Nhận xét &amp; gợi ý biên tập báo cáo tổng kết</h4>
                <Badge tone="neutral" wrap data-impact-ai-provider>
                  {PROVIDER_LABELS_VI[response.coach.provider]}
                </Badge>
              </div>

              <p className="max-w-[68ch] text-base text-fg" data-impact-ai-summary>
                {response.coach.coachSummaryVi}
              </p>

              {response.coach.topTipsVi.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-fg">Điểm nên ưu tiên bổ sung:</p>
                  <ul className="max-w-[68ch] list-disc space-y-1.5 pl-5 text-sm text-fg" data-impact-ai-tips>
                    {response.coach.topTipsVi.map((tip, idx) => (
                      <li key={`${idx}-${tip}`} className="break-words">
                        {tip}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {(response.coach.suggestedOutlineVi || response.coach.suggestedHighlights.length > 0) && (
              <div className="space-y-4 border-t border-border pt-4" data-impact-ai-suggestions>
                <div className="space-y-1">
                  <h4 className="text-base font-semibold text-fg">Gợi ý biên tập (chỉ áp dụng khi bạn bấm chọn)</h4>
                  <p className="max-w-[68ch] text-sm text-muted">
                    Áp dụng độc lập cho Nội dung báo cáo hoặc Chỉ số nổi bật, và bấm Hoàn tác nếu muốn quay lại phiên
                    bản trước. Mọi chỉnh sửa thủ công sau đó luôn được ưu tiên giữ nguyên.
                  </p>
                </div>

                {/* Suggested Summary / Outline */}
                {response.coach.suggestedOutlineVi && (
                  <div className="space-y-2 border-t border-border pt-3" data-impact-suggestion="summary">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">Nội dung báo cáo gợi ý (Markdown)</p>
                      {activeSummaryUndo && <Badge tone="brand">Đã áp dụng</Badge>}
                    </div>
                    <pre className="max-h-60 overflow-auto rounded bg-surface p-3 font-mono text-sm break-words whitespace-pre-wrap text-fg">
                      {response.coach.suggestedOutlineVi}
                    </pre>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11"
                        data-apply-impact="summary"
                        onClick={() => applySuggestedSummary(response.coach.suggestedOutlineVi!)}
                      >
                        Áp dụng vào nội dung
                      </Button>
                      {activeSummaryUndo && (
                        <Button
                          type="button"
                          variant="ghost"
                          className="min-h-11"
                          data-undo-impact="summary"
                          onClick={undoSuggestedSummary}
                        >
                          Hoàn tác
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {/* Suggested Highlights */}
                {response.coach.suggestedHighlights.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-3" data-impact-suggestion="highlights">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">
                        Chỉ số tác động nổi bật gợi ý ({response.coach.suggestedHighlights.length} mục)
                      </p>
                      {activeHighlightsUndo && <Badge tone="brand">Đã áp dụng</Badge>}
                    </div>
                    <ul className="space-y-1.5 rounded bg-surface p-3 text-sm text-fg">
                      {response.coach.suggestedHighlights.map((item, idx) => (
                        <li key={`${idx}-${item.label}`} className="flex flex-wrap justify-between gap-2 break-words">
                          <span className="text-muted">{item.label}</span>
                          <span className="font-semibold text-fg tabular-nums">{item.value}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11"
                        data-apply-impact="highlights"
                        onClick={() => applySuggestedHighlights(response.coach.suggestedHighlights)}
                      >
                        Áp dụng chỉ số nổi bật
                      </Button>
                      {activeHighlightsUndo && (
                        <Button
                          type="button"
                          variant="ghost"
                          className="min-h-11"
                          data-undo-impact="highlights"
                          onClick={undoSuggestedHighlights}
                        >
                          Hoàn tác
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <p className="max-w-[68ch] border-t border-border pt-3 text-xs text-muted" data-impact-ai-disclaimer>
              {response.disclaimerVi || CLOSING_IMPACT_AI_DISCLAIMER_VI}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

function ReadinessCheckRow({ item }: { item: ClosingImpactCheckItem }) {
  const isPass = item.status === "pass"
  const isWarn = item.status === "warn"
  return (
    <li className="flex items-start gap-3 py-3 text-sm">
      <span
        className={
          isPass
            ? "mt-0.5 shrink-0 text-primary"
            : isWarn
              ? "mt-0.5 shrink-0 text-warning"
              : "mt-0.5 shrink-0 text-danger"
        }
        aria-hidden="true"
      >
        {isPass ? <CheckIcon width={16} height={16} /> : <AlertCircleIcon width={16} height={16} />}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-medium text-fg">{item.labelVi}</p>
          <span className="text-xs text-muted tabular-nums">
            {item.points}/{item.maxPoints} điểm
          </span>
        </div>
        <p className="max-w-[68ch] break-words text-muted">{item.detailVi}</p>
        {item.articleRef && <p className="text-xs text-muted">Căn cứ: {item.articleRef}</p>}
      </div>
    </li>
  )
}
