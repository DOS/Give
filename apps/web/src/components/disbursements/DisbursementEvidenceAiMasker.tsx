"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { PiiRedactionModal, type PiiRedactionSaveResult } from "@/components/disbursements/PiiRedactionModal"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button, buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { CheckIcon, CloseIcon, DownloadIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Progress, type ProgressTone } from "@/components/ui/Progress"
import {
  DISBURSEMENT_AI_ALLOWED_MIMES,
  DISBURSEMENT_AI_DISCLAIMER_VI,
  DISBURSEMENT_AI_MAX_BYTES,
  DisbursementAiCheckResponseSchema,
  type AmountReconciliationResult,
  type DateReconciliationResult,
  type DisbursementAiCheckResponse,
  type DisbursementAiConfidence,
  type DisbursementAiEvidenceKind,
  type DisbursementAiSuggestedCategory,
} from "@/lib/disbursement-receipt"
import type { ReceiptValidityReport, ReceiptValidityTone } from "@/lib/dosafe-doc-forgery"
import type { renderRedactedImageBlob } from "@/lib/pii-redaction-canvas"
import { DISBURSEMENT_CATEGORIES, EVIDENCE_KINDS, MAX_EVIDENCE_BYTES, MAX_EVIDENCE_FILES } from "@/lib/statement"

export interface DisbursementMilestoneOption {
  id: string
  title: string
}

export interface DisbursementEvidenceAiMaskerProps {
  /** Prefix matching native form control IDs: `tx-${tx.id}` or `add-${tx.id}`. */
  idPrefix: string
  campaignId: string
  transactionId: string
  /** Bank transaction currency/asset (defaults to `"VND"`). */
  txAsset?: string | null
  /** Lightweight same-campaign milestones (used in `"explain"` mode). */
  milestones?: readonly DisbursementMilestoneOption[]
  /** `"explain"` on pending ExplainForm; `"evidence_only"` on explained addEvidence form. */
  mode: "explain" | "evidence_only"
  /** True when the explained transaction is a refund (evidence stays private). */
  refund?: boolean
  /** Optional fetch implementation override for unit tests. */
  fetchImpl?: typeof fetch
  /** Optional Canvas blob renderer override passed through to PiiRedactionModal for unit tests. */
  renderBlobImpl?: typeof renderRedactedImageBlob
  /** Optional DataTransfer factory override for testing fallback behavior in unit tests. */
  dataTransferFactory?: (() => DataTransfer) | null
}

type SuggestionFieldKey = "purpose" | "category" | "recipient" | "milestone" | "kind"

interface FieldUndoEntry {
  previousValue: string
  appliedValue: string
}

interface QueuedEvidenceItem {
  id: string
  file: File
  previewUrl: string
  redacted: boolean
  appliedBoxes: number
  fallbackDownloadUrl?: string
}

interface AiResultState {
  fileId: string
  fileName: string
  data: DisbursementAiCheckResponse
  /** True when the organizer redacted and synced this file locally after the AI scan ran. */
  redactedAfterCheck?: boolean
}

interface DomFieldValues {
  purpose: string
  category: string
  recipient: string
  milestone: string
  kind: string
  refund: string
}

const EMPTY_DOM_VALUES: DomFieldValues = {
  purpose: "",
  category: "",
  recipient: "",
  milestone: "",
  kind: "",
  refund: "",
}

const INTEGER_RE = /^-?\d+$/
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const ALLOWED_MIME_SET = new Set<string>(DISBURSEMENT_AI_ALLOWED_MIMES)

function formatVndBigIntString(raw: unknown, options?: { signed?: boolean }): string {
  if (typeof raw !== "string") return "—"
  const trimmed = raw.trim()
  if (!INTEGER_RE.test(trimmed)) return "—"
  try {
    const value = BigInt(trimmed)
    const negative = value < 0n
    const absDigits = (negative ? -value : value).toString()
    const grouped = absDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
    if (negative) return `−${grouped} ₫`
    if (options?.signed && value > 0n) return `+${grouped} ₫`
    return `${grouped} ₫`
  } catch {
    return "—"
  }
}

function formatYmdVi(ymd: unknown): string {
  if (typeof ymd !== "string") return "—"
  const match = YMD_RE.exec(ymd.trim())
  return match ? `${match[3]}/${match[2]}/${match[1]}` : ymd
}

function formatBytesVi(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 KB"
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function parseRetryAfterSeconds(headerValue: string | null, bodySeconds?: unknown): number | null {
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

function parseValidAiCheckResponse(data: unknown): DisbursementAiCheckResponse | null {
  const parsed = DisbursementAiCheckResponseSchema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function setDomFieldValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  if (setter) {
    setter.call(el, value)
  } else {
    el.value = value
  }
  el.dispatchEvent(new Event("input", { bubbles: true }))
  el.dispatchEvent(new Event("change", { bubbles: true }))
}

function syncFilesToNativeInput(
  input: HTMLInputElement | null,
  files: readonly File[],
  dataTransferFactory?: (() => DataTransfer) | null
): boolean {
  if (!input) return false
  try {
    const dt =
      dataTransferFactory !== undefined
        ? dataTransferFactory
          ? dataTransferFactory()
          : null
        : typeof DataTransfer !== "undefined"
          ? new DataTransfer()
          : null
    if (!dt) {
      if (files.length === 0) {
        input.value = ""
        return (input.files?.length ?? 0) === 0
      }
      return false
    }
    for (const file of files) {
      dt.items.add(file)
    }
    input.files = dt.files
    return input.files !== null && input.files.length === files.length
  } catch {
    if (files.length === 0) {
      try {
        input.value = ""
        return (input.files?.length ?? 0) === 0
      } catch {
        return false
      }
    }
    return false
  }
}

function amountStatusBadge(status: AmountReconciliationResult["status"]): { tone: BadgeTone; label: string } {
  switch (status) {
    case "exact_match":
      return { tone: "brand", label: "Khớp chính xác" }
    case "minor_diff":
      return { tone: "warning", label: "Chênh lệch nhỏ" }
    case "mismatch":
      return { tone: "danger", label: "Lệch số tiền" }
    case "missing_amount":
      return { tone: "neutral", label: "Chưa đối chiếu được số tiền" }
  }
}

function dateStatusBadge(status: DateReconciliationResult["status"]): { tone: BadgeTone; label: string } {
  switch (status) {
    case "same_day":
      return { tone: "brand", label: "Cùng ngày" }
    case "within_window":
      return { tone: "info", label: "Trong 7 ngày" }
    case "date_mismatch":
      return { tone: "danger", label: "Lệch ngày" }
    case "missing_date":
      return { tone: "neutral", label: "Chưa rõ ngày" }
  }
}

function confidenceLabelVi(confidence: DisbursementAiConfidence): string {
  switch (confidence) {
    case "high":
      return "Độ tin cậy cao"
    case "medium":
      return "Độ tin cậy trung bình"
    case "low":
      return "Độ tin cậy thấp"
  }
}

function categoryLabelVi(category: DisbursementAiSuggestedCategory): string {
  return DISBURSEMENT_CATEGORIES[category] ?? category
}

function evidenceKindLabelVi(kind: DisbursementAiEvidenceKind): string {
  return EVIDENCE_KINDS[kind] ?? kind
}

function forgeryCalloutTone(tone: ReceiptValidityTone): "success" | "warning" | "danger" | "neutral" {
  if (tone === "brand") return "success"
  return tone
}

function formatDosafeScorePct(score: number): string {
  return `${Math.round(score * 100)}%`
}

function hasDosafeTechnicalDetails(forgery: ReceiptValidityReport): boolean {
  if (!forgery.dosafe) return false
  return (
    forgery.dosafe.reasons.length > 0 ||
    forgery.dosafe.layerScores.classical !== undefined ||
    forgery.dosafe.layerScores.vlmSemantic !== undefined ||
    forgery.dosafe.layerScores.ruleBased !== undefined ||
    forgery.dosafe.layerScores.ttd !== undefined
  )
}

function isSupportedAiImageFile(file: File): boolean {
  if (file.size <= 0 || file.size > DISBURSEMENT_AI_MAX_BYTES) return false
  if (file.type && !ALLOWED_MIME_SET.has(file.type.toLowerCase())) return false
  return true
}

/**
 * Progressive-enhancement companion rendered inside `EvidenceFields` on
 * `/quan-ly/chien-dich/[id]/giai-ngan` (Give v31A Phase 2, DOS/Give#640).
 *
 * Invariants:
 * - Preserves the native `<input id="${idPrefix}-evidence" name="evidence" type="file">`
 *   so zero-JS form submission and `ActionForm` (`new FormData(form)`) work verbatim.
 * - Zero network requests on file selection; `POST /api/campaigns/disbursement-ai-check`
 *   runs ONLY when the organizer explicitly clicks `"Đọc hóa đơn & đối chiếu AI"`.
 * - Browser-local Decree 13 PII redaction (`PiiRedactionModal`) works 100% offline,
 *   even without AI or when AI is rate-limited (`429`), and syncs redacted files back
 *   via `DataTransfer` (with 1-tap download fallback when unavailable).
 * - Explicit manual-edit-safe `"Áp dụng"` / `"Hoàn tác"` honors `explainSchema`
 *   invariants (never overwrites `category="refund"` and never attaches a milestone
 *   when refund is selected).
 * - Strictly client-safe, semantic tokens only, flat `border-t border-border` (zero
 *   nested `.card .card`), and never renders `.btn-primary`.
 */
export function DisbursementEvidenceAiMasker({
  idPrefix,
  campaignId,
  transactionId,
  txAsset = "VND",
  milestones = [],
  mode,
  refund = false,
  fetchImpl,
  renderBlobImpl,
  dataTransferFactory,
}: DisbursementEvidenceAiMaskerProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const fileSeqRef = useRef(0)
  const requestSeqRef = useRef(0)
  const abortControllerRef = useRef<AbortController | null>(null)
  const isSyncingInputRef = useRef(false)
  const createdUrlsRef = useRef<Set<string>>(new Set())
  const modalReturnFocusRef = useRef<HTMLElement | null>(null)
  const undoMapRef = useRef<Partial<Record<SuggestionFieldKey, FieldUndoEntry>>>({})

  const [queuedFiles, setQueuedFiles] = useState<QueuedEvidenceItem[]>([])
  const [editingFileId, setEditingFileId] = useState<string | null>(null)
  const [isChecking, setIsChecking] = useState(false)
  const [checkingFileId, setCheckingFileId] = useState<string | null>(null)
  const [aiResult, setAiResult] = useState<AiResultState | null>(null)
  const [aiError, setAiError] = useState<{ tone: "warning" | "danger"; messageVi: string } | null>(null)
  const [domValues, setDomValues] = useState<DomFieldValues>(EMPTY_DOM_VALUES)
  const [undoMap, setUndoMap] = useState<Partial<Record<SuggestionFieldKey, FieldUndoEntry>>>({})
  const [statusAnnouncement, setStatusAnnouncement] = useState("")

  const setUndoMapSynced = useCallback((next: Partial<Record<SuggestionFieldKey, FieldUndoEntry>>) => {
    undoMapRef.current = next
    setUndoMap(next)
  }, [])

  const createTrackedObjectUrl = useCallback((blob: Blob): string => {
    const url = URL.createObjectURL(blob)
    createdUrlsRef.current.add(url)
    return url
  }, [])

  const revokeTrackedObjectUrl = useCallback((url: string | null | undefined) => {
    if (!url) return
    createdUrlsRef.current.delete(url)
    try {
      URL.revokeObjectURL(url)
    } catch {
      // Ignore already-revoked object URLs.
    }
  }, [])

  const revokeAllObjectUrls = useCallback(() => {
    for (const url of createdUrlsRef.current) {
      try {
        URL.revokeObjectURL(url)
      } catch {
        // Ignore already-revoked object URLs.
      }
    }
    createdUrlsRef.current.clear()
  }, [])

  const abortInFlightAiCheck = useCallback(() => {
    requestSeqRef.current += 1
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
  }, [])

  const getFieldElement = useCallback(
    (field: SuggestionFieldKey | "refund"): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null => {
      const doc = rootRef.current?.ownerDocument
      if (!doc) return null
      const el = doc.getElementById(`${idPrefix}-${field}`)
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        return el
      }
      return null
    },
    [idPrefix]
  )

  const readLiveDomValues = useCallback((): DomFieldValues => {
    return {
      purpose: getFieldElement("purpose")?.value ?? "",
      category: getFieldElement("category")?.value ?? "",
      recipient: getFieldElement("recipient")?.value ?? "",
      milestone: getFieldElement("milestone")?.value ?? "",
      kind: getFieldElement("kind")?.value ?? "",
      refund: getFieldElement("refund")?.value ?? "",
    }
  }, [getFieldElement])

  // Bind to native <input type="file">, parent <form> reset, and target form controls.
  useEffect(() => {
    const doc = rootRef.current?.ownerDocument
    if (!doc) return

    let active = true
    const fileInputEl = doc.getElementById(`${idPrefix}-evidence`)
    const fileInput = fileInputEl instanceof HTMLInputElement ? fileInputEl : null
    const parentForm = fileInput?.closest("form") ?? rootRef.current?.closest("form") ?? null

    const syncDomSnapshot = () => {
      if (!active) return
      let live = readLiveDomValues()

      // Strict `explainSchema` refund invariant: if the organizer applied a milestone via AI and then
      // switched into refund mode, auto-clear the AI-applied milestone while leaving manual choices intact.
      if (mode === "explain" && (live.category === "refund" || live.refund.trim().length > 0)) {
        const milestoneEntry = undoMapRef.current.milestone
        const milestoneEl = getFieldElement("milestone")
        if (
          milestoneEntry &&
          milestoneEl &&
          milestoneEl.value === milestoneEntry.appliedValue &&
          milestoneEl.value !== ""
        ) {
          const clearedUndo: Partial<Record<SuggestionFieldKey, FieldUndoEntry>> = { ...undoMapRef.current }
          delete clearedUndo.milestone
          undoMapRef.current = clearedUndo
          setDomFieldValue(milestoneEl, "")
          live = readLiveDomValues()
          setStatusAnnouncement("Đã bỏ mốc mục tiêu đã áp dụng từ AI vì khoản hoàn tiền không thể gắn mốc.")
        }
      }

      setDomValues(live)
      const currentUndo = undoMapRef.current
      let changed = false
      const next: Partial<Record<SuggestionFieldKey, FieldUndoEntry>> = { ...currentUndo }
      const keys: SuggestionFieldKey[] = ["purpose", "category", "recipient", "milestone", "kind"]
      for (const key of keys) {
        const entry = next[key]
        if (entry && live[key] !== entry.appliedValue) {
          delete next[key]
          changed = true
        }
      }
      if (changed) {
        setUndoMapSynced(next)
      } else {
        setUndoMap(currentUndo)
      }
    }

    const hydrateFilesFromNativeInput = (announce: boolean) => {
      if (!active || isSyncingInputRef.current) return
      abortInFlightAiCheck()
      revokeAllObjectUrls()

      const selected = Array.from(fileInput?.files ?? [])
      const nextQueue: QueuedEvidenceItem[] = selected.map((file) => ({
        id: `ev-${++fileSeqRef.current}`,
        file,
        previewUrl: createTrackedObjectUrl(file),
        redacted: false,
        appliedBoxes: 0,
      }))

      setQueuedFiles(nextQueue)
      setEditingFileId(null)
      setIsChecking(false)
      setCheckingFileId(null)
      setAiResult(null)
      setAiError(null)
      setUndoMapSynced({})
      if (announce) {
        if (nextQueue.length > 0) {
          setStatusAnnouncement(
            `Đã chọn ${nextQueue.length} ảnh chứng từ. Bạn có thể che thông tin cá nhân trên trình duyệt hoặc bấm Đọc hóa đơn & đối chiếu AI.`
          )
        } else {
          setStatusAnnouncement("Đã xóa danh sách ảnh chứng từ đã chọn.")
        }
      }
    }

    const handleNativeFileChange = () => {
      hydrateFilesFromNativeInput(true)
    }

    const handleFormReset = () => {
      abortInFlightAiCheck()
      revokeAllObjectUrls()
      setQueuedFiles([])
      setEditingFileId(null)
      setIsChecking(false)
      setCheckingFileId(null)
      setAiResult(null)
      setAiError(null)
      setUndoMapSynced({})
      setStatusAnnouncement("")
      queueMicrotask(() => {
        if (!active) return
        setDomValues(readLiveDomValues())
      })
    }

    fileInput?.addEventListener("change", handleNativeFileChange)
    parentForm?.addEventListener("reset", handleFormReset)

    const trackedFields: (SuggestionFieldKey | "refund")[] =
      mode === "explain" ? ["purpose", "category", "recipient", "milestone", "kind", "refund"] : ["kind"]
    const trackedElements: HTMLElement[] = []
    for (const field of trackedFields) {
      const el = getFieldElement(field)
      if (el) {
        trackedElements.push(el)
        el.addEventListener("input", syncDomSnapshot)
        el.addEventListener("change", syncDomSnapshot)
      }
    }

    queueMicrotask(() => {
      if (!active) return
      setDomValues(readLiveDomValues())
      if (fileInput?.files && fileInput.files.length > 0) {
        hydrateFilesFromNativeInput(false)
      }
    })

    return () => {
      active = false
      fileInput?.removeEventListener("change", handleNativeFileChange)
      parentForm?.removeEventListener("reset", handleFormReset)
      for (const el of trackedElements) {
        el.removeEventListener("input", syncDomSnapshot)
        el.removeEventListener("change", syncDomSnapshot)
      }
    }
  }, [
    abortInFlightAiCheck,
    createTrackedObjectUrl,
    getFieldElement,
    idPrefix,
    mode,
    readLiveDomValues,
    revokeAllObjectUrls,
    setUndoMapSynced,
  ])

  // Abort any in-flight request & revoke every created object URL on unmount.
  useEffect(() => {
    return () => {
      abortInFlightAiCheck()
      revokeAllObjectUrls()
    }
  }, [abortInFlightAiCheck, revokeAllObjectUrls])

  const totalBytes = useMemo(() => queuedFiles.reduce((sum, item) => sum + item.file.size, 0), [queuedFiles])
  const exceedsCountBudget = queuedFiles.length > MAX_EVIDENCE_FILES
  const exceedsSizeBudget = totalBytes > MAX_EVIDENCE_BYTES
  const budgetPct = Math.min(100, Math.round((totalBytes / MAX_EVIDENCE_BYTES) * 100))
  const budgetTone: ProgressTone =
    exceedsSizeBudget || exceedsCountBudget ? "danger" : budgetPct >= 85 ? "warning" : "primary"

  const editingItem = useMemo(
    () => (editingFileId ? (queuedFiles.find((item) => item.id === editingFileId) ?? null) : null),
    [editingFileId, queuedFiles]
  )

  const syncQueueToNativeFileInput = useCallback(
    (nextItems: readonly QueuedEvidenceItem[]): boolean => {
      const doc = rootRef.current?.ownerDocument
      if (!doc) return false
      const inputEl = doc.getElementById(`${idPrefix}-evidence`)
      if (!(inputEl instanceof HTMLInputElement)) return false
      isSyncingInputRef.current = true
      try {
        return syncFilesToNativeInput(
          inputEl,
          nextItems.map((item) => item.file),
          dataTransferFactory
        )
      } finally {
        isSyncingInputRef.current = false
      }
    },
    [dataTransferFactory, idPrefix]
  )

  const handleOpenRedaction = useCallback((fileId: string, triggerButton: HTMLElement | null) => {
    modalReturnFocusRef.current = triggerButton
    setEditingFileId(fileId)
  }, [])

  const handleRedactionSaved = useCallback(
    (result: PiiRedactionSaveResult) => {
      if (!editingFileId) return
      const targetIndex = queuedFiles.findIndex((item) => item.id === editingFileId)
      if (targetIndex < 0) {
        setEditingFileId(null)
        return
      }

      if (checkingFileId === editingFileId) {
        abortInFlightAiCheck()
        setIsChecking(false)
        setCheckingFileId(null)
      }

      const previousItem = queuedFiles[targetIndex]
      const nextPreviewUrl = createTrackedObjectUrl(result.file)
      const nextItems = queuedFiles.map((item, idx) =>
        idx === targetIndex
          ? {
              ...item,
              file: result.file,
              previewUrl: nextPreviewUrl,
              redacted: true,
              appliedBoxes: result.appliedBoxes,
              fallbackDownloadUrl: undefined,
            }
          : item
      )

      const synced = syncQueueToNativeFileInput(nextItems)
      revokeTrackedObjectUrl(previousItem.previewUrl)
      revokeTrackedObjectUrl(previousItem.fallbackDownloadUrl)

      if (!synced) {
        const downloadUrl = createTrackedObjectUrl(result.file)
        nextItems[targetIndex] = {
          ...nextItems[targetIndex],
          redacted: false,
          fallbackDownloadUrl: downloadUrl,
        }
        setStatusAnnouncement(
          "Đã tạo ảnh đã che trên trình duyệt nhưng trình duyệt không hỗ trợ tự động thay tệp tải lên. Hãy bấm Tải ảnh đã che xuống thiết bị rồi chọn lại."
        )
      } else {
        if (aiResult?.fileId === editingFileId) {
          setAiResult((prev) =>
            prev && prev.fileId === editingFileId
              ? { ...prev, fileName: result.file.name, redactedAfterCheck: true }
              : prev
          )
        }
        setStatusAnnouncement(
          `Đã lưu bản đã che thông tin cá nhân (${result.file.name}) vào danh sách chứng từ tải lên.`
        )
      }

      setQueuedFiles(nextItems)
      setEditingFileId(null)
    },
    [
      abortInFlightAiCheck,
      aiResult?.fileId,
      checkingFileId,
      createTrackedObjectUrl,
      editingFileId,
      queuedFiles,
      revokeTrackedObjectUrl,
      syncQueueToNativeFileInput,
    ]
  )

  const handleRemoveFile = useCallback(
    (fileId: string) => {
      const target = queuedFiles.find((item) => item.id === fileId)
      if (!target) return

      const nextItems = queuedFiles.filter((item) => item.id !== fileId)
      const synced = syncQueueToNativeFileInput(nextItems)
      if (!synced) {
        const msg =
          "Trình duyệt không hỗ trợ tự động bỏ từng ảnh khỏi danh sách tải lên. Hãy chọn lại các ảnh muốn giữ trực tiếp ở ô chọn ảnh phía trên."
        setAiError({ tone: "warning", messageVi: msg })
        setStatusAnnouncement(msg)
        return
      }

      revokeTrackedObjectUrl(target.previewUrl)
      revokeTrackedObjectUrl(target.fallbackDownloadUrl)

      if (checkingFileId === fileId) {
        abortInFlightAiCheck()
        setIsChecking(false)
        setCheckingFileId(null)
      }
      if (aiResult?.fileId === fileId) {
        setAiResult(null)
        setAiError(null)
        setUndoMapSynced({})
      }
      if (editingFileId === fileId) {
        setEditingFileId(null)
      }

      setQueuedFiles(nextItems)
      setStatusAnnouncement(`Đã bỏ ảnh ${target.file.name} khỏi danh sách chứng từ.`)
    },
    [
      abortInFlightAiCheck,
      aiResult?.fileId,
      checkingFileId,
      editingFileId,
      queuedFiles,
      revokeTrackedObjectUrl,
      setUndoMapSynced,
      syncQueueToNativeFileInput,
    ]
  )

  const handleCancelAiCheck = useCallback(() => {
    abortInFlightAiCheck()
    setIsChecking(false)
    setCheckingFileId(null)
    setAiError(null)
    setStatusAnnouncement("Đã hủy kiểm tra chứng từ bằng AI.")
  }, [abortInFlightAiCheck])

  const handleRunAiCheck = useCallback(
    async (item: QueuedEvidenceItem) => {
      if (!isSupportedAiImageFile(item.file)) {
        const msg =
          item.file.size > DISBURSEMENT_AI_MAX_BYTES
            ? "Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
            : "Chỉ hỗ trợ ảnh chứng từ định dạng JPEG, PNG hoặc WebP hợp lệ."
        setAiError({ tone: "warning", messageVi: msg })
        setStatusAnnouncement(msg)
        return
      }

      abortControllerRef.current?.abort()
      const requestId = ++requestSeqRef.current
      const controller = new AbortController()
      abortControllerRef.current = controller

      setIsChecking(true)
      setCheckingFileId(item.id)
      setAiError(null)
      setStatusAnnouncement(`Đang đọc hóa đơn và đối chiếu AI cho ảnh ${item.file.name}…`)

      const formData = new FormData()
      formData.append("campaignId", campaignId)
      formData.append("transactionId", transactionId)
      formData.append("image", item.file, item.file.name)

      const activeFetch = fetchImpl ?? fetch

      try {
        const res = await activeFetch("/api/campaigns/disbursement-ai-check", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        })

        let parsedBody: unknown = null
        try {
          parsedBody = await res.json()
        } catch {
          parsedBody = null
        }

        if (requestId !== requestSeqRef.current || controller.signal.aborted) {
          return
        }

        const errorBody = parsedBody as { error?: string; retryAfterSeconds?: number } | null
        const serverError = typeof errorBody?.error === "string" && errorBody.error.trim() ? errorBody.error.trim() : ""

        if (!res.ok) {
          if (res.status === 401) {
            const msg =
              serverError ||
              "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để sử dụng trợ lý AI (nội dung bạn đã nhập vẫn được giữ nguyên)."
            setAiError({ tone: "danger", messageVi: msg })
            setStatusAnnouncement(msg)
            return
          }
          if (res.status === 403) {
            const msg =
              serverError ||
              "Bạn không có quyền kiểm tra chứng từ AI cho chiến dịch này (chỉ người tổ chức chính được sử dụng)."
            setAiError({ tone: "danger", messageVi: msg })
            setStatusAnnouncement(msg)
            return
          }
          if (res.status === 413) {
            const msg =
              serverError || "Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
            setAiError({ tone: "warning", messageVi: msg })
            setStatusAnnouncement(msg)
            return
          }
          if (res.status === 415) {
            const msg = serverError || "Chỉ hỗ trợ ảnh chứng từ định dạng JPEG, PNG hoặc WebP hợp lệ."
            setAiError({ tone: "warning", messageVi: msg })
            setStatusAnnouncement(msg)
            return
          }
          if (res.status === 429) {
            const retryAfter = parseRetryAfterSeconds(res.headers.get("Retry-After"), errorBody?.retryAfterSeconds)
            const serverMsg = serverError && serverError !== "rate_limited" ? serverError : ""
            const msg =
              serverMsg ||
              (retryAfter
                ? `Bạn đã đạt giới hạn lượt kiểm tra chứng từ bằng AI tạm thời. Vui lòng thử lại sau ${retryAfter} giây; công cụ che thông tin cá nhân trên trình duyệt vẫn luôn sẵn sàng.`
                : "Bạn đã đạt giới hạn lượt kiểm tra chứng từ bằng AI. Vui lòng thử lại sau ít phút; công cụ che thông tin cá nhân trên trình duyệt vẫn luôn sẵn sàng.")
            setAiError({ tone: "warning", messageVi: msg })
            setStatusAnnouncement(msg)
            return
          }
          if (res.status === 502 || res.status === 503) {
            const msg =
              serverError ||
              "Dịch vụ AI tạm thời gián đoạn. Công cụ che thông tin cá nhân trên trình duyệt vẫn luôn sẵn sàng và nội dung bạn đã nhập vẫn được giữ nguyên."
            setAiError({ tone: "warning", messageVi: msg })
            setStatusAnnouncement(msg)
            return
          }

          const msg =
            serverError ||
            "Không thể kiểm tra chứng từ bằng AI lúc này. Công cụ che thông tin cá nhân trên trình duyệt vẫn luôn sẵn sàng và nội dung bạn đã nhập vẫn được giữ nguyên."
          setAiError({ tone: "danger", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }

        const validatedData = parseValidAiCheckResponse(parsedBody)
        if (!validatedData) {
          const msg =
            "Phản hồi từ máy chủ kiểm tra chứng từ AI không đúng định dạng. Công cụ che thông tin cá nhân trên trình duyệt vẫn luôn sẵn sàng."
          setAiError({ tone: "danger", messageVi: msg })
          setStatusAnnouncement(msg)
          return
        }

        setAiResult({
          fileId: item.id,
          fileName: item.file.name,
          data: validatedData,
          redactedAfterCheck: false,
        })
        setUndoMapSynced({})
        setStatusAnnouncement(
          `Đã hoàn tất kiểm tra AI cho ảnh ${item.file.name}: ${amountStatusBadge(validatedData.reconciliation.status).label}, phát hiện ${validatedData.piiRisks.length} cảnh báo thông tin cá nhân.`
        )
      } catch (error: unknown) {
        if (requestId !== requestSeqRef.current || controller.signal.aborted) {
          return
        }
        if (error instanceof DOMException && error.name === "AbortError") {
          return
        }
        if (typeof error === "object" && error !== null && (error as { name?: string }).name === "AbortError") {
          return
        }
        const msg =
          "Không thể kết nối máy chủ kiểm tra chứng từ AI. Công cụ che thông tin cá nhân trên trình duyệt vẫn luôn sẵn sàng và nội dung bạn đã nhập vẫn được giữ nguyên."
        setAiError({ tone: "danger", messageVi: msg })
        setStatusAnnouncement(msg)
      } finally {
        if (requestId === requestSeqRef.current) {
          setIsChecking(false)
          setCheckingFileId(null)
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null
          }
        }
      }
    },
    [campaignId, fetchImpl, setUndoMapSynced, transactionId]
  )

  // Strict `explainSchema` refund invariant: never overwrite category="refund" or attach milestone on refunds.
  const isRefundSelected = mode === "explain" && (domValues.category === "refund" || domValues.refund.trim().length > 0)

  const activeUndo = useMemo<Partial<Record<SuggestionFieldKey, FieldUndoEntry>>>(() => {
    const active: Partial<Record<SuggestionFieldKey, FieldUndoEntry>> = {}
    const keys: SuggestionFieldKey[] = ["purpose", "category", "recipient", "milestone", "kind"]
    for (const key of keys) {
      const entry = undoMap[key]
      if (entry && domValues[key] === entry.appliedValue) {
        active[key] = entry
      }
    }
    return active
  }, [domValues, undoMap])

  const applyFieldSuggestion = useCallback(
    (field: SuggestionFieldKey, suggestedValue: string, labelVi: string) => {
      if (mode === "evidence_only" && field !== "kind") return

      // Re-verify live DOM refund state right before applying category or milestone.
      if (mode === "explain" && (field === "category" || field === "milestone")) {
        const liveCat = getFieldElement("category")?.value ?? ""
        const liveRef = getFieldElement("refund")?.value ?? ""
        if (liveCat === "refund" || liveRef.trim().length > 0) {
          setStatusAnnouncement(
            field === "milestone"
              ? "Khoản hoàn tiền không thể gắn vào mốc mục tiêu."
              : "Đang chọn hoàn tiền cho người ủng hộ nên không thay đổi sang danh mục chi khác."
          )
          return
        }
      }

      const targetEl = getFieldElement(field)
      if (!targetEl) return

      // Ensure <select> contains the suggested option value before assigning.
      if (targetEl instanceof HTMLSelectElement) {
        const hasOption = Array.from(targetEl.options).some((opt) => opt.value === suggestedValue)
        if (!hasOption) return
      }

      const existingUndo = undoMapRef.current[field]
      const previousValue =
        existingUndo && targetEl.value === existingUndo.appliedValue ? existingUndo.previousValue : targetEl.value

      const nextUndo: Partial<Record<SuggestionFieldKey, FieldUndoEntry>> = {
        ...undoMapRef.current,
        [field]: { previousValue, appliedValue: suggestedValue },
      }
      setUndoMapSynced(nextUndo)
      setDomFieldValue(targetEl, suggestedValue)
      setDomValues(readLiveDomValues())
      setStatusAnnouncement(`Đã áp dụng gợi ý ${labelVi}. Bạn có thể bấm Hoàn tác hoặc tự chỉnh sửa bất kỳ lúc nào.`)
    },
    [getFieldElement, mode, readLiveDomValues, setUndoMapSynced]
  )

  const undoFieldSuggestion = useCallback(
    (field: SuggestionFieldKey, labelVi: string) => {
      const entry = activeUndo[field]
      if (!entry) return
      const targetEl = getFieldElement(field)
      if (!targetEl) return

      if (mode === "explain" && field === "milestone") {
        const liveCat = getFieldElement("category")?.value ?? ""
        const liveRef = getFieldElement("refund")?.value ?? ""
        if ((liveCat === "refund" || liveRef.trim().length > 0) && entry.previousValue.trim().length > 0) {
          setStatusAnnouncement("Khoản hoàn tiền không thể gắn lại mốc mục tiêu.")
          return
        }
      }

      // Manual-edit protection: never overwrite if the organizer modified the field after Apply.
      if (targetEl.value !== entry.appliedValue) {
        const nextUndo = { ...undoMapRef.current }
        delete nextUndo[field]
        setUndoMapSynced(nextUndo)
        return
      }

      const nextUndo = { ...undoMapRef.current }
      delete nextUndo[field]
      setUndoMapSynced(nextUndo)
      setDomFieldValue(targetEl, entry.previousValue)
      setDomValues(readLiveDomValues())
      setStatusAnnouncement(`Đã hoàn tác ${labelVi} về giá trị trước đó.`)
    },
    [activeUndo, getFieldElement, mode, readLiveDomValues, setUndoMapSynced]
  )

  const suggestedMilestoneId = mode === "explain" ? (aiResult?.data.suggestedMilestoneId ?? null) : null
  const matchedMilestone = suggestedMilestoneId
    ? (milestones.find((item) => item.id.toLowerCase() === suggestedMilestoneId.toLowerCase()) ?? null)
    : null

  const editingAiHints =
    editingItem && aiResult && aiResult.fileId === editingItem.id && !aiResult.redactedAfterCheck
      ? aiResult.data.piiRisks
      : undefined

  const amountBadge = aiResult ? amountStatusBadge(aiResult.data.reconciliation.status) : null
  const dateBadge = aiResult ? dateStatusBadge(aiResult.data.dateReconciliation.status) : null
  const hasHighPiiRisk = Boolean(aiResult?.data.piiRisks.some((item) => item.severity === "high"))
  const normalizedAsset = (txAsset ?? "VND").trim().toUpperCase() || "VND"
  const hasSuggestionRows =
    (mode === "explain" &&
      Boolean(
        aiResult?.data.suggestedPurposeVi ||
        aiResult?.data.suggestedCategory ||
        aiResult?.data.suggestedRecipientVi ||
        matchedMilestone
      )) ||
    Boolean(aiResult?.data.suggestedEvidenceKind)

  const checkedQueueItem = aiResult ? (queuedFiles.find((item) => item.id === aiResult.fileId) ?? null) : null

  return (
    <div
      ref={rootRef}
      data-disbursement-ai-masker
      data-mode={mode}
      data-id-prefix={idPrefix}
      className="min-w-0 space-y-4 border-t border-border pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-fg">
          <ShieldIcon width={16} height={16} className="shrink-0 text-primary" aria-hidden />
          <span>Công cụ che thông tin cá nhân (NĐ 13) &amp; đọc chứng từ AI</span>
        </p>
        <span className="text-sm text-muted">Tùy chọn · Che ảnh 100% trên trình duyệt</span>
      </div>

      {queuedFiles.length === 0 ? (
        <p className="text-sm text-muted" data-masker-empty-hint>
          {normalizedAsset === "VND" ? (
            <>
              Sau khi chọn ảnh chứng từ phía trên, bạn có thể che kín số CCCD, số điện thoại, số tài khoản ngay trên
              trình duyệt (không cần gửi lên máy chủ) hoặc bấm nút đọc hóa đơn bằng AI để đối chiếu số tiền VNĐ.
            </>
          ) : (
            <>
              Sau khi chọn ảnh chứng từ phía trên, bạn có thể che kín số CCCD, số điện thoại, số tài khoản ngay trên
              trình duyệt (không cần gửi lên máy chủ) hoặc bấm nút đọc hóa đơn bằng AI để đối chiếu ngày và phát hiện
              thông tin cá nhân (giao dịch {normalizedAsset} không tự động đối chiếu số tiền VNĐ).
            </>
          )}
        </p>
      ) : (
        <div className="space-y-4" data-evidence-queue>
          {/* Budget indicator: file count (5) and combined byte size (4 MB) */}
          <div className="space-y-2" data-evidence-budget>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium text-fg">
                Ảnh chuẩn bị tải lên ({queuedFiles.length} / {MAX_EVIDENCE_FILES} ảnh)
              </span>
              <span
                className={
                  exceedsSizeBudget || exceedsCountBudget
                    ? "font-semibold text-danger tabular-nums"
                    : "text-muted tabular-nums"
                }
              >
                {formatBytesVi(totalBytes)} / 4,00 MB
              </span>
            </div>
            <Progress
              value={budgetPct}
              max={100}
              size="sm"
              tone={budgetTone}
              aria-label={`Dung lượng ảnh chứng từ ${formatBytesVi(totalBytes)} trên 4 MB`}
            />
            {(exceedsCountBudget || exceedsSizeBudget) && (
              <p className="text-sm font-medium text-danger" role="alert">
                {exceedsCountBudget
                  ? `Mỗi lần tải tối đa ${MAX_EVIDENCE_FILES} ảnh. Hãy bỏ bớt ảnh trước khi gửi.`
                  : "Tổng dung lượng vượt quá 4 MB mỗi lần tải. Hãy bỏ bớt hoặc nén ảnh trước khi gửi."}
              </p>
            )}
          </div>

          {/* Per-file preview & action strip */}
          <ul role="list" className="divide-y divide-border border-t border-border">
            {queuedFiles.map((item) => {
              const canRunAi = isSupportedAiImageFile(item.file)
              const isCheckingThis = isChecking && checkingFileId === item.id
              return (
                <li key={item.id} data-queue-item={item.id} className="flex flex-col gap-3 py-3">
                  <div className="flex min-w-0 items-start gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.previewUrl}
                      alt={`Xem trước chứng từ ${item.file.name}`}
                      className="size-16 shrink-0 rounded border border-border bg-surface object-cover"
                    />
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium break-all text-fg">{item.file.name}</p>
                      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted">
                        <span className="tabular-nums">{formatBytesVi(item.file.size)}</span>
                        {item.fallbackDownloadUrl ? (
                          <Badge tone="warning" wrap data-redacted-sync-warning>
                            Chưa thay tệp tải lên
                          </Badge>
                        ) : (
                          item.redacted && (
                            <Badge tone="brand" wrap data-redacted-badge>
                              Đã che cục bộ
                              {item.appliedBoxes > 0 ? ` (${item.appliedBoxes} vùng)` : ""}
                            </Badge>
                          )
                        )}
                      </div>
                      {!canRunAi && (
                        <p className="text-sm text-warning">
                          {item.file.size > DISBURSEMENT_AI_MAX_BYTES
                            ? "Ảnh vượt quá 4 MB nên không gửi kiểm tra AI."
                            : "Định dạng ảnh chưa hỗ trợ kiểm tra AI (cần JPEG, PNG hoặc WebP)."}
                        </p>
                      )}
                      {item.fallbackDownloadUrl && (
                        <div className="pt-1" data-datatransfer-fallback>
                          <Callout tone="warning" title="Trình duyệt không tự cập nhật tệp tải lên">
                            <p className="text-sm">
                              Hãy tải ảnh đã che xuống thiết bị rồi chọn lại tệp đó ở ô chọn ảnh phía trên.
                            </p>
                            <a
                              href={item.fallbackDownloadUrl}
                              download={item.file.name}
                              data-download-redacted
                              className={buttonClass({ variant: "secondary", size: "sm", className: "mt-1 min-h-11" })}
                            >
                              <DownloadIcon width={16} height={16} aria-hidden />
                              <span>Tải ảnh đã che xuống thiết bị</span>
                            </a>
                          </Callout>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      data-open-redaction={item.id}
                      onClick={(event) => handleOpenRedaction(item.id, event.currentTarget)}
                    >
                      <ShieldIcon width={16} height={16} aria-hidden />
                      <span>Che thông tin cá nhân (NĐ 13)</span>
                    </Button>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      data-ai-check={item.id}
                      disabled={isChecking || !canRunAi}
                      onClick={() => void handleRunAiCheck(item)}
                    >
                      <SparkIcon width={16} height={16} aria-hidden />
                      <span>{isCheckingThis ? "Đang đọc hóa đơn…" : "Đọc hóa đơn & đối chiếu AI"}</span>
                    </Button>

                    {isCheckingThis && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-11"
                        data-ai-cancel
                        onClick={handleCancelAiCheck}
                      >
                        Hủy kiểm tra
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-11"
                      data-remove-file={item.id}
                      onClick={() => handleRemoveFile(item.id)}
                    >
                      <CloseIcon width={16} height={16} aria-hidden />
                      <span>Bỏ ảnh</span>
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {/* Calm Vietnamese error callout preserving user inputs */}
      {aiError && (
        <Callout tone={aiError.tone} role="alert" data-ai-error>
          <p className="text-sm">{aiError.messageVi}</p>
        </Callout>
      )}

      {/* Flat AI Receipt Reconciliation & PII Result Panel (zero nested .card .card) */}
      {aiResult && amountBadge && dateBadge && (
        <div className="min-w-0 space-y-4 border-t border-border pt-4" data-ai-result-panel>
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-sm font-semibold text-fg">
              Kết quả đối chiếu AI · <span className="font-normal break-all text-muted">{aiResult.fileName}</span>
              {aiResult.redactedAfterCheck && (
                <span className="ml-1 font-normal text-muted">(từ bản trước khi che)</span>
              )}
            </p>
            <Badge tone="info" wrap>
              {confidenceLabelVi(aiResult.data.confidence)}
            </Badge>
          </div>

          {aiResult.data.summaryVi && <p className="text-sm text-fg">{aiResult.data.summaryVi}</p>}

          {/* DOSafe Document Forgery Authenticity Check (DOS/Give#985) */}
          {aiResult.data.forgeryCheck && (
            <div className="min-w-0 space-y-3 border-t border-border pt-4" data-ai-forgery-check>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-fg">Xác thực tính nguyên vẹn chứng từ</span>
                <Badge
                  tone={aiResult.data.forgeryCheck.tone}
                  wrap
                  data-forgery-status={aiResult.data.forgeryCheck.overallStatus}
                  data-forgery-verdict={aiResult.data.forgeryCheck.dosafe?.verdict ?? "UNAVAILABLE"}
                >
                  {aiResult.data.forgeryCheck.badgeLabelVi}
                </Badge>
                <InfoTip label="Lưu ý về kết quả xác thực tính nguyên vẹn chứng từ theo Nghị định 93" variant="info">
                  {aiResult.data.forgeryCheck.disclaimerVi}
                </InfoTip>
              </div>

              <Callout
                tone={forgeryCalloutTone(aiResult.data.forgeryCheck.tone)}
                title={aiResult.data.forgeryCheck.headlineVi}
              >
                <p className="text-sm">
                  {aiResult.data.forgeryCheck.dosafe?.reasoningVi || aiResult.data.forgeryCheck.summaryVi}
                </p>
                {aiResult.data.forgeryCheck.dosafe && aiResult.data.forgeryCheck.dosafe.tamperRegions.length > 0 && (
                  <p className="text-sm font-medium tabular-nums" data-forgery-tamper-count>
                    Phát hiện {aiResult.data.forgeryCheck.dosafe.tamperRegions.length} vùng nghi vấn chỉnh sửa trên ảnh.
                  </p>
                )}
                {hasDosafeTechnicalDetails(aiResult.data.forgeryCheck) && aiResult.data.forgeryCheck.dosafe && (
                  <details className="mt-2 border-t border-border pt-2" data-forgery-details>
                    <summary className="cursor-pointer text-sm font-medium text-fg select-none">
                      Xem chi tiết phân tích kỹ thuật
                    </summary>
                    <div className="mt-2 space-y-2 text-sm">
                      <dl className="grid gap-1 tabular-nums sm:grid-cols-2 [&>*]:min-w-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-muted">Điểm nghi vấn tổng hợp</dt>
                          <dd className="font-semibold text-fg">
                            {formatDosafeScorePct(aiResult.data.forgeryCheck.dosafe.finalScore)}
                          </dd>
                        </div>
                        {aiResult.data.forgeryCheck.dosafe.layerScores.classical !== undefined && (
                          <div className="flex items-baseline justify-between gap-2">
                            <dt className="text-muted">Phân tích ảnh (Classical)</dt>
                            <dd className="font-semibold text-fg">
                              {formatDosafeScorePct(aiResult.data.forgeryCheck.dosafe.layerScores.classical)}
                            </dd>
                          </div>
                        )}
                        {aiResult.data.forgeryCheck.dosafe.layerScores.vlmSemantic !== undefined && (
                          <div className="flex items-baseline justify-between gap-2">
                            <dt className="text-muted">Ngữ nghĩa chứng từ (VLM)</dt>
                            <dd className="font-semibold text-fg">
                              {formatDosafeScorePct(aiResult.data.forgeryCheck.dosafe.layerScores.vlmSemantic)}
                            </dd>
                          </div>
                        )}
                        {aiResult.data.forgeryCheck.dosafe.layerScores.ruleBased !== undefined && (
                          <div className="flex items-baseline justify-between gap-2">
                            <dt className="text-muted">Quy tắc định dạng</dt>
                            <dd className="font-semibold text-fg">
                              {formatDosafeScorePct(aiResult.data.forgeryCheck.dosafe.layerScores.ruleBased)}
                            </dd>
                          </div>
                        )}
                        {aiResult.data.forgeryCheck.dosafe.layerScores.ttd !== undefined && (
                          <div className="flex items-baseline justify-between gap-2">
                            <dt className="text-muted">Phát hiện sửa chữ số (TTD)</dt>
                            <dd className="font-semibold text-fg">
                              {formatDosafeScorePct(aiResult.data.forgeryCheck.dosafe.layerScores.ttd)}
                            </dd>
                          </div>
                        )}
                      </dl>
                      {aiResult.data.forgeryCheck.dosafe.reasons.length > 0 && (
                        <ul className="list-disc space-y-1 pl-5 text-muted">
                          {aiResult.data.forgeryCheck.dosafe.reasons.map((reason, idx) => (
                            <li key={idx} className="break-words">
                              {reason}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </details>
                )}
              </Callout>
            </div>
          )}

          {/* Amount & Date Reconciliation */}
          <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2 [&>*]:min-w-0">
            <div className="space-y-2" data-ai-amount-reconciliation>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-fg">Đối chiếu số tiền</span>
                <Badge tone={amountBadge.tone} wrap data-amount-status={aiResult.data.reconciliation.status}>
                  {amountBadge.label}
                </Badge>
              </div>
              <dl className="space-y-1 text-sm tabular-nums">
                {aiResult.data.reconciliation.txAmountVnd && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Giao dịch ngân hàng</dt>
                    <dd className="font-semibold text-fg">
                      {formatVndBigIntString(aiResult.data.reconciliation.txAmountVnd)}
                    </dd>
                  </div>
                )}
                {aiResult.data.reconciliation.receiptAmountVnd && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Số tiền trên chứng từ</dt>
                    <dd className="font-semibold text-fg">
                      {formatVndBigIntString(aiResult.data.reconciliation.receiptAmountVnd)}
                    </dd>
                  </div>
                )}
                {aiResult.data.reconciliation.diffVnd && aiResult.data.reconciliation.diffVnd !== "0" && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Chênh lệch</dt>
                    <dd className="font-semibold text-fg">
                      {formatVndBigIntString(aiResult.data.reconciliation.diffVnd, { signed: true })}
                    </dd>
                  </div>
                )}
              </dl>
              <p className="text-sm text-muted">{aiResult.data.reconciliation.summaryVi}</p>
            </div>

            <div className="space-y-2" data-ai-date-reconciliation>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-fg">Đối chiếu ngày (giờ Việt Nam)</span>
                <Badge tone={dateBadge.tone} wrap data-date-status={aiResult.data.dateReconciliation.status}>
                  {dateBadge.label}
                </Badge>
              </div>
              <dl className="space-y-1 text-sm tabular-nums">
                {aiResult.data.dateReconciliation.txDateVn && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Ngày giao dịch</dt>
                    <dd className="font-semibold text-fg">{formatYmdVi(aiResult.data.dateReconciliation.txDateVn)}</dd>
                  </div>
                )}
                {aiResult.data.dateReconciliation.receiptDateVn && (
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Ngày trên chứng từ</dt>
                    <dd className="font-semibold text-fg">
                      {formatYmdVi(aiResult.data.dateReconciliation.receiptDateVn)}
                    </dd>
                  </div>
                )}
              </dl>
              <p className="text-sm text-muted">{aiResult.data.dateReconciliation.summaryVi}</p>
            </div>
          </div>

          {/* Decree 13 PII Risk Warnings */}
          <div data-ai-pii-risks>
            {aiResult.redactedAfterCheck ? (
              <Callout
                tone="success"
                title="Đã che thông tin cá nhân trên trình duyệt sau lần quét AI này"
                data-ai-pii-redacted-notice
              >
                <p className="text-sm">
                  Bản ảnh đã che cục bộ đang được gắn sẵn vào danh sách chứng từ tải lên. Bạn có thể mở lại công cụ che
                  để chỉnh thêm hoặc bấm Đọc hóa đơn &amp; đối chiếu AI để kiểm tra lại bản đã che.
                </p>
                {checkedQueueItem && (
                  <div className="pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      data-open-redaction-from-ai
                      onClick={(event) => handleOpenRedaction(checkedQueueItem.id, event.currentTarget)}
                    >
                      <ShieldIcon width={16} height={16} aria-hidden />
                      <span>Mở công cụ che để chỉnh thêm</span>
                    </Button>
                  </div>
                )}
              </Callout>
            ) : aiResult.data.piiRisks.length > 0 ? (
              <Callout
                tone={hasHighPiiRisk ? "danger" : "warning"}
                title={
                  refund || isRefundSelected
                    ? `Phát hiện ${aiResult.data.piiRisks.length} vùng có thông tin cá nhân trên ảnh hoàn tiền`
                    : `Phát hiện ${aiResult.data.piiRisks.length} thông tin cá nhân cần che (Nghị định 13/2023)`
                }
              >
                <ul className="space-y-2 text-sm">
                  {aiResult.data.piiRisks.map((risk) => (
                    <li key={risk.id} className="space-y-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="min-w-0 font-semibold break-words text-fg">{risk.labelVi}</span>
                        <Badge tone={risk.severity === "high" ? "danger" : "warning"}>
                          {risk.severity === "high" ? "Mức cao" : "Trung bình"}
                        </Badge>
                      </div>
                      <p className="text-muted">{risk.adviceVi}</p>
                    </li>
                  ))}
                </ul>
                {checkedQueueItem && (
                  <div className="pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      data-open-redaction-from-ai
                      onClick={(event) => handleOpenRedaction(checkedQueueItem.id, event.currentTarget)}
                    >
                      <ShieldIcon width={16} height={16} aria-hidden />
                      <span>Mở công cụ che ngay</span>
                    </Button>
                  </div>
                )}
              </Callout>
            ) : (
              <p className="text-sm text-muted">
                AI chưa phát hiện thông tin cá nhân nhạy cảm rõ ràng trên ảnh. Bạn vẫn nên tự kiểm tra kỹ trước khi đăng
                tải công khai.
              </p>
            )}
          </div>

          {/* Explicit Manual-Edit-Safe Suggestions */}
          {(hasSuggestionRows || (mode === "explain" && isRefundSelected)) && (
            <div className="space-y-3 border-t border-border pt-4" data-ai-suggestions>
              <p className="text-sm font-semibold text-fg">
                {mode === "explain" ? "Gợi ý điền nhanh (chỉ áp dụng khi bạn bấm)" : "Gợi ý loại chứng từ"}
              </p>

              {mode === "explain" && isRefundSelected && (
                <p className="text-sm text-warning" data-refund-guard-note>
                  Đang chọn khoản hoàn tiền cho người ủng hộ — trợ lý sẽ không thay đổi loại khoản chi hoặc gắn mốc mục
                  tiêu.
                  {domValues.milestone !== "" &&
                    " Bạn đang chọn một mốc mục tiêu thủ công; hãy chuyển “Gắn vào mốc mục tiêu” về “Không gắn mốc” trước khi gửi giải trình."}
                </p>
              )}

              {hasSuggestionRows && (
                <div className="divide-y divide-border">
                  {mode === "explain" && aiResult.data.suggestedPurposeVi && (
                    <div
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
                      data-suggestion-row="purpose"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-fg">Mục đích chi</p>
                        <p className="text-sm break-words text-muted">{aiResult.data.suggestedPurposeVi}</p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {activeUndo.purpose ? (
                          <>
                            <Badge tone="brand" icon={<CheckIcon width={14} height={14} aria-hidden />}>
                              Đã áp dụng
                            </Badge>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="min-h-11"
                              data-undo-field="purpose"
                              onClick={() => undoFieldSuggestion("purpose", "Mục đích")}
                            >
                              Hoàn tác
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-11"
                            data-apply-field="purpose"
                            onClick={() =>
                              applyFieldSuggestion("purpose", aiResult.data.suggestedPurposeVi!, "Mục đích")
                            }
                          >
                            Áp dụng
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {mode === "explain" && aiResult.data.suggestedCategory && (
                    <div
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
                      data-suggestion-row="category"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-fg">Loại khoản chi</p>
                        <p className="text-sm text-muted">{categoryLabelVi(aiResult.data.suggestedCategory)}</p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {activeUndo.category ? (
                          <>
                            <Badge tone="brand" icon={<CheckIcon width={14} height={14} aria-hidden />}>
                              Đã áp dụng
                            </Badge>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="min-h-11"
                              data-undo-field="category"
                              onClick={() => undoFieldSuggestion("category", "Loại khoản chi")}
                            >
                              Hoàn tác
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-11"
                            data-apply-field="category"
                            disabled={isRefundSelected}
                            onClick={() =>
                              applyFieldSuggestion("category", aiResult.data.suggestedCategory!, "Loại khoản chi")
                            }
                          >
                            Áp dụng
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {mode === "explain" && aiResult.data.suggestedRecipientVi && (
                    <div
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
                      data-suggestion-row="recipient"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-fg">Người nhận (công khai)</p>
                        <p className="text-sm break-words text-muted">{aiResult.data.suggestedRecipientVi}</p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {activeUndo.recipient ? (
                          <>
                            <Badge tone="brand" icon={<CheckIcon width={14} height={14} aria-hidden />}>
                              Đã áp dụng
                            </Badge>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="min-h-11"
                              data-undo-field="recipient"
                              onClick={() => undoFieldSuggestion("recipient", "Người nhận")}
                            >
                              Hoàn tác
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-11"
                            data-apply-field="recipient"
                            onClick={() =>
                              applyFieldSuggestion("recipient", aiResult.data.suggestedRecipientVi!, "Người nhận")
                            }
                          >
                            Áp dụng
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {mode === "explain" && matchedMilestone && (
                    <div
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
                      data-suggestion-row="milestone"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-fg">Mốc mục tiêu</p>
                        <p className="text-sm break-words text-muted">{matchedMilestone.title}</p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {activeUndo.milestone && !isRefundSelected ? (
                          <>
                            <Badge tone="brand" icon={<CheckIcon width={14} height={14} aria-hidden />}>
                              Đã áp dụng
                            </Badge>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="min-h-11"
                              data-undo-field="milestone"
                              onClick={() => undoFieldSuggestion("milestone", "Mốc mục tiêu")}
                            >
                              Hoàn tác
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-11"
                            data-apply-field="milestone"
                            disabled={isRefundSelected}
                            onClick={() => applyFieldSuggestion("milestone", matchedMilestone.id, "Mốc mục tiêu")}
                          >
                            Áp dụng
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {aiResult.data.suggestedEvidenceKind && (
                    <div
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
                      data-suggestion-row="kind"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-fg">Loại chứng từ</p>
                        <p className="text-sm text-muted">{evidenceKindLabelVi(aiResult.data.suggestedEvidenceKind)}</p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {activeUndo.kind ? (
                          <>
                            <Badge tone="brand" icon={<CheckIcon width={14} height={14} aria-hidden />}>
                              Đã áp dụng
                            </Badge>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="min-h-11"
                              data-undo-field="kind"
                              onClick={() => undoFieldSuggestion("kind", "Loại chứng từ")}
                            >
                              Hoàn tác
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-11"
                            data-apply-field="kind"
                            onClick={() =>
                              applyFieldSuggestion("kind", aiResult.data.suggestedEvidenceKind!, "Loại chứng từ")
                            }
                          >
                            {mode === "evidence_only" ? "Áp dụng loại chứng từ" : "Áp dụng"}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <p className="text-sm text-muted" data-ai-disclaimer>
            {aiResult.data.disclaimerVi || DISBURSEMENT_AI_DISCLAIMER_VI}
          </p>
        </div>
      )}

      <PiiRedactionModal
        open={editingItem !== null}
        file={editingItem?.file ?? null}
        aiHints={editingAiHints}
        returnFocusRef={modalReturnFocusRef}
        renderBlobImpl={renderBlobImpl}
        onClose={() => setEditingFileId(null)}
        onSave={handleRedactionSaved}
      />

      <p className="sr-only" role="status" aria-live="polite" data-masker-status>
        {statusAnnouncement}
      </p>
    </div>
  )
}
