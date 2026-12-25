"use client"

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { CloseIcon, ShieldIcon } from "@/components/ui/icons"
import { ModalDialog } from "@/components/ui/ModalDialog"
import { clampNormalizedBox, type DetectedPiiRiskItem, type NormalizedBBox } from "@/lib/disbursement-receipt"
import {
  buildRedactedFilename,
  computeScaledDimensions,
  hitTestRedactionBox,
  MAX_REDACTION_BOXES,
  mergeAiHintBoxes,
  normalizedBoxToPixels,
  normalizeDragRect,
  pixelateRgbaBuffer,
  REDACTION_PIXEL_BLOCK_PX,
  REDACTION_SOLID_FILL_COLOR,
  renderRedactedImageBlob,
  type NormalizedPoint,
  type RedactionBox,
  type RedactionStyle,
} from "@/lib/pii-redaction-canvas"
import { cn } from "@/lib/utils"

export interface PiiRedactionSaveResult {
  file: File
  appliedBoxes: number
  width: number
  height: number
}

export interface PiiRedactionModalProps {
  open: boolean
  file: File | null
  /** Optional AI-detected Decree 13 PII hints (explicit opt-in only, never auto-applied). */
  aiHints?: readonly DetectedPiiRiskItem[]
  /** Optional initial redaction boxes when reopening or in tests. */
  initialBoxes?: readonly RedactionBox[]
  /** Focus target restored by ModalDialog upon close. */
  returnFocusRef?: RefObject<HTMLElement | null>
  /** Optional local renderer override for deterministic unit tests. */
  renderBlobImpl?: typeof renderRedactedImageBlob
  onClose: () => void
  onSave: (result: PiiRedactionSaveResult) => void
}

interface ActiveDragState {
  pointerId: number
  start: NormalizedPoint
  current: NormalizedPoint
}

const PREVIEW_MAX_EDGE_PX = 1200
const FALLBACK_CANVAS_WIDTH = 800
const FALLBACK_CANVAS_HEIGHT = 600
const SELECTED_STROKE_COLOR = "#047857"
const DEFAULT_STROKE_COLOR = "#ffffff"
const DRAFT_FILL_COLOR = "rgba(4, 120, 87, 0.22)"
const DRAFT_STROKE_COLOR = "#047857"

function pointerToNormalizedPoint(
  event: ReactPointerEvent<HTMLCanvasElement>,
  canvas: HTMLCanvasElement
): NormalizedPoint | null {
  const rect = canvas.getBoundingClientRect()
  if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) {
    return null
  }

  let contentLeft = rect.left
  let contentTop = rect.top
  let contentWidth = rect.width
  let contentHeight = rect.height

  // Defensively compute the aspect-fitted content rect if the CSS box aspect ratio
  // differs from the intrinsic canvas backing dimensions.
  if (canvas.width > 0 && canvas.height > 0) {
    const intrinsicRatio = canvas.width / canvas.height
    const boxRatio = rect.width / rect.height
    if (Math.abs(intrinsicRatio - boxRatio) > 0.001) {
      if (boxRatio > intrinsicRatio) {
        contentWidth = rect.height * intrinsicRatio
        contentLeft = rect.left + (rect.width - contentWidth) / 2
      } else {
        contentHeight = rect.width / intrinsicRatio
        contentTop = rect.top + (rect.height - contentHeight) / 2
      }
    }
  }

  const x = Math.max(0, Math.min(1, (event.clientX - contentLeft) / contentWidth))
  const y = Math.max(0, Math.min(1, (event.clientY - contentTop) / contentHeight))
  return { x, y }
}

function formatStyleLabelVi(style: RedactionStyle): string {
  return style === "pixelate" ? "Làm mờ" : "Bôi đen"
}

function PiiRedactionEditor({
  file,
  aiHints,
  initialBoxes,
  renderBlobImpl,
  onClose,
  onSave,
}: {
  file: File
  aiHints?: readonly DetectedPiiRiskItem[]
  initialBoxes?: readonly RedactionBox[]
  renderBlobImpl?: typeof renderRedactedImageBlob
  onClose: () => void
  onSave: (result: PiiRedactionSaveResult) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const activeDragRef = useRef<ActiveDragState | null>(null)
  const mountedRef = useRef(true)
  const boxSeqRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const [boxes, setBoxes] = useState<RedactionBox[]>(() => (initialBoxes ? [...initialBoxes] : []))
  const [style, setStyle] = useState<RedactionStyle>("solid")
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null)
  const [draftBox, setDraftBox] = useState<NormalizedBBox | null>(null)
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null)
  const [imageDims, setImageDims] = useState<{ width: number; height: number }>({
    width: FALLBACK_CANVAS_WIDTH,
    height: FALLBACK_CANVAS_HEIGHT,
  })
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [statusAnnouncement, setStatusAnnouncement] = useState("")

  const validAiHints = useMemo(
    () => (aiHints ?? []).filter((hint) => clampNormalizedBox(hint.approxBox) !== null),
    [aiHints]
  )

  // Load local preview image via object URL and always revoke on cleanup/unmount.
  useEffect(() => {
    let active = true
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()

    img.onload = () => {
      if (!active) return
      const naturalW = img.naturalWidth || img.width || FALLBACK_CANVAS_WIDTH
      const naturalH = img.naturalHeight || img.height || FALLBACK_CANVAS_HEIGHT
      const scaled = computeScaledDimensions(naturalW, naturalH, PREVIEW_MAX_EDGE_PX)
      setImageDims({
        width: scaled.width > 0 ? scaled.width : FALLBACK_CANVAS_WIDTH,
        height: scaled.height > 0 ? scaled.height : FALLBACK_CANVAS_HEIGHT,
      })
      setLoadedImage(img)
      setLoadError(null)
    }

    img.onerror = () => {
      if (!active) return
      setLoadedImage(null)
      setLoadError("Không thể hiển thị ảnh để chỉnh sửa trên trình duyệt. Hãy thử chọn tệp JPEG, PNG hoặc WebP khác.")
    }

    img.src = objectUrl

    return () => {
      active = false
      img.onload = null
      img.onerror = null
      URL.revokeObjectURL(objectUrl)
    }
  }, [file])

  // Redraw interactive preview canvas whenever image, boxes, selection, or live drag changes.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = imageDims.width
    canvas.height = imageDims.height

    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (loadedImage) {
      try {
        ctx.drawImage(loadedImage, 0, 0, canvas.width, canvas.height)
      } catch {
        // Ignore drawing error in non-standard/mocked test canvases.
      }
    }

    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index]
      const rect = normalizedBoxToPixels(box, canvas.width, canvas.height)
      if (rect.width <= 0 || rect.height <= 0) continue

      if (box.style === "pixelate") {
        let pixelated = false
        try {
          const imageData = ctx.getImageData(rect.x, rect.y, rect.width, rect.height)
          pixelateRgbaBuffer(imageData.data, rect.width, rect.height, REDACTION_PIXEL_BLOCK_PX)
          ctx.putImageData(imageData, rect.x, rect.y)
          pixelated = true
        } catch {
          pixelated = false
        }
        if (!pixelated) {
          ctx.fillStyle = REDACTION_SOLID_FILL_COLOR
          ctx.fillRect(rect.x, rect.y, rect.width, rect.height)
        }
      } else {
        ctx.fillStyle = REDACTION_SOLID_FILL_COLOR
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height)
      }

      const isSelected = box.id === selectedBoxId
      ctx.save()
      ctx.strokeStyle = isSelected ? SELECTED_STROKE_COLOR : DEFAULT_STROKE_COLOR
      ctx.lineWidth = isSelected ? 3 : 1.5
      ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, Math.max(1, rect.width - 1), Math.max(1, rect.height - 1))

      // Visual box index marker on preview only (never rendered into exported blob).
      const label = `#${index + 1}`
      ctx.font = "600 14px sans-serif"
      const badgeW = Math.max(24, ctx.measureText(label).width + 10)
      const badgeH = 20
      const badgeX = Math.min(rect.x, Math.max(0, canvas.width - badgeW))
      const badgeY = Math.max(0, rect.y - badgeH >= 0 ? rect.y - badgeH : rect.y)
      ctx.fillStyle = isSelected ? SELECTED_STROKE_COLOR : REDACTION_SOLID_FILL_COLOR
      ctx.fillRect(badgeX, badgeY, badgeW, badgeH)
      ctx.fillStyle = DEFAULT_STROKE_COLOR
      ctx.textBaseline = "middle"
      ctx.fillText(label, badgeX + 5, badgeY + badgeH / 2)
      ctx.restore()
    }

    if (draftBox) {
      const rect = normalizedBoxToPixels(draftBox, canvas.width, canvas.height)
      if (rect.width > 0 && rect.height > 0) {
        ctx.save()
        ctx.fillStyle = DRAFT_FILL_COLOR
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height)
        ctx.strokeStyle = DRAFT_STROKE_COLOR
        ctx.lineWidth = 2
        ctx.setLineDash([6, 4])
        ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, Math.max(1, rect.width - 1), Math.max(1, rect.height - 1))
        ctx.restore()
      }
    }
  }, [boxes, draftBox, imageDims.height, imageDims.width, loadedImage, selectedBoxId])

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!loadedImage) return
      if (event.pointerType === "mouse" && event.button !== 0) return
      if (activeDragRef.current !== null) return
      const canvas = canvasRef.current
      if (!canvas) return
      const point = pointerToNormalizedPoint(event, canvas)
      if (!point) return

      event.preventDefault()
      try {
        canvas.setPointerCapture?.(event.pointerId)
      } catch {
        // Synthetic pointer events in unit tests may not register an active pointer id.
      }

      activeDragRef.current = {
        pointerId: event.pointerId,
        start: point,
        current: point,
      }
      setDraftBox(null)
      setSaveError(null)
    },
    [loadedImage]
  )

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = activeDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const canvas = canvasRef.current
    if (!canvas) return
    const point = pointerToNormalizedPoint(event, canvas)
    if (!point) return

    drag.current = point
    setDraftBox(normalizeDragRect(drag.start, point))
  }, [])

  const cancelActiveDrag = useCallback((pointerId?: number) => {
    const drag = activeDragRef.current
    if (!drag) return
    if (pointerId !== undefined && drag.pointerId !== pointerId) return
    activeDragRef.current = null
    setDraftBox(null)
  }, [])

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const drag = activeDragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      const canvas = canvasRef.current
      activeDragRef.current = null
      setDraftBox(null)

      if (canvas) {
        try {
          if (canvas.hasPointerCapture?.(event.pointerId)) {
            canvas.releasePointerCapture?.(event.pointerId)
          }
        } catch {
          // Ignore synthetic pointer release errors.
        }
      }

      const endPoint = (canvas && pointerToNormalizedPoint(event, canvas)) || drag.current
      const normalizedRect = normalizeDragRect(drag.start, endPoint)

      if (!normalizedRect) {
        // Short tap without drag: hit-test existing redaction boxes so user can inspect/select one.
        const hitId = hitTestRedactionBox(endPoint, boxes)
        setSelectedBoxId(hitId)
        if (hitId) {
          const hitIndex = boxes.findIndex((b) => b.id === hitId)
          if (hitIndex >= 0) {
            setStatusAnnouncement(`Đã chọn vùng che #${hitIndex + 1}. Bạn có thể bấm nút Xóa vùng che để gỡ bỏ.`)
          }
        }
        return
      }

      if (boxes.length >= MAX_REDACTION_BOXES) {
        setStatusAnnouncement(`Đã đạt giới hạn tối đa ${MAX_REDACTION_BOXES} vùng che trên một ảnh.`)
        return
      }

      const nextBox: RedactionBox = {
        id: `manual-${++boxSeqRef.current}`,
        ...normalizedRect,
        style,
        source: "manual",
      }
      setBoxes((prev) => {
        if (prev.length >= MAX_REDACTION_BOXES) return prev
        return [...prev, nextBox]
      })
      setSelectedBoxId(nextBox.id)
      setStatusAnnouncement(`Đã thêm vùng che #${boxes.length + 1} (${formatStyleLabelVi(style)}).`)
    },
    [boxes, style]
  )

  const handleApplyAiHints = useCallback(() => {
    if (validAiHints.length === 0) return
    setSaveError(null)
    const nextBoxes = mergeAiHintBoxes(boxes, validAiHints, style)
    const addedCount = nextBoxes.length - boxes.length
    setBoxes(nextBoxes)
    if (addedCount > 0) {
      setSelectedBoxId(nextBoxes[nextBoxes.length - 1]?.id ?? null)
      setStatusAnnouncement(
        `Đã áp dụng ${addedCount} khung gợi ý che PII từ AI. Hãy kiểm tra kỹ và vẽ bổ sung nếu cần trước khi lưu.`
      )
    } else {
      setStatusAnnouncement("Các khung gợi ý che PII đã có sẵn trên ảnh.")
    }
  }, [boxes, style, validAiHints])

  const handleUndoLast = useCallback(() => {
    if (boxes.length === 0) return
    setSaveError(null)
    const removed = boxes[boxes.length - 1]
    setBoxes((prev) => prev.slice(0, -1))
    if (removed && selectedBoxId === removed.id) {
      setSelectedBoxId(null)
    }
    setStatusAnnouncement(`Đã hoàn tác vùng che cuối (còn ${boxes.length - 1} vùng che).`)
  }, [boxes, selectedBoxId])

  const handleClearAll = useCallback(() => {
    if (boxes.length === 0) return
    setSaveError(null)
    setBoxes([])
    setSelectedBoxId(null)
    setStatusAnnouncement("Đã xóa toàn bộ vùng che trên ảnh.")
  }, [boxes.length])

  const handleRemoveBox = useCallback(
    (boxId: string, index: number) => {
      setSaveError(null)
      setBoxes((prev) => prev.filter((item) => item.id !== boxId))
      if (selectedBoxId === boxId) {
        setSelectedBoxId(null)
      }
      setStatusAnnouncement(`Đã xóa vùng che #${index + 1}.`)
    },
    [selectedBoxId]
  )

  const handleSave = useCallback(async () => {
    if (isSaving || boxes.length === 0) return
    setIsSaving(true)
    setSaveError(null)
    try {
      const renderer = renderBlobImpl ?? renderRedactedImageBlob
      const rendered = await renderer(file, boxes)
      if (!mountedRef.current) return
      const safeFilename = buildRedactedFilename(file.name, rendered.mimeType)
      const redactedFile = new File([rendered.blob], safeFilename, {
        type: rendered.mimeType,
        lastModified: Date.now(),
      })
      onSave({
        file: redactedFile,
        appliedBoxes: rendered.appliedBoxes,
        width: rendered.width,
        height: rendered.height,
      })
    } catch (error) {
      if (!mountedRef.current) return
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "Không thể xuất ảnh đã che trên trình duyệt. Vui lòng thử lại."
      setSaveError(message)
      setStatusAnnouncement(message)
    } finally {
      if (mountedRef.current) {
        setIsSaving(false)
      }
    }
  }, [boxes, file, isSaving, onSave, renderBlobImpl])

  return (
    <div className="mt-4 space-y-4" data-pii-redaction-modal>
      <p className="text-sm text-muted">
        Mọi thao tác che dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP) chạy 100% cục bộ trên trình duyệt, không tải ảnh gốc
        lên máy chủ và tự động xóa dữ liệu định vị EXIF khi lưu.
      </p>

      {/* Style toggle + undo/clear toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <div role="group" aria-label="Kiểu che thông tin cá nhân" className="inline-flex flex-wrap gap-2">
          <button
            type="button"
            data-redaction-style="solid"
            aria-pressed={style === "solid"}
            onClick={() => {
              setStyle("solid")
              setStatusAnnouncement("Đã chọn kiểu Bôi đen kín.")
            }}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center justify-center rounded border px-3 text-sm font-semibold transition-colors duration-150",
              style === "solid"
                ? "border-primary bg-primary-soft text-primary"
                : "border-border bg-bg text-fg hover:bg-surface"
            )}
          >
            Bôi đen kín
          </button>
          <button
            type="button"
            data-redaction-style="pixelate"
            aria-pressed={style === "pixelate"}
            onClick={() => {
              setStyle("pixelate")
              setStatusAnnouncement("Đã chọn kiểu Làm mờ ô vuông.")
            }}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center justify-center rounded border px-3 text-sm font-semibold transition-colors duration-150",
              style === "pixelate"
                ? "border-primary bg-primary-soft text-primary"
                : "border-border bg-bg text-fg hover:bg-surface"
            )}
          >
            Làm mờ ô vuông
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            data-redaction-undo
            disabled={boxes.length === 0 || isSaving}
            onClick={handleUndoLast}
          >
            Hoàn tác vùng cuối
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11"
            data-redaction-clear
            disabled={boxes.length === 0 || isSaving}
            onClick={handleClearAll}
          >
            Xóa tất cả
          </Button>
        </div>
      </div>

      {/* Explicit 1-tap AI hint boxes (never auto-applied) */}
      {validAiHints.length > 0 && (
        <div
          data-ai-hints-banner
          className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-warning-soft p-3 text-sm text-fg"
        >
          <p className="min-w-0 flex-1">
            AI phát hiện <span className="font-semibold tabular-nums">{validAiHints.length}</span> vùng nghi lộ thông
            tin cá nhân. Khung gợi ý chỉ mang tính ước lượng — hãy kiểm tra lại trước khi lưu.
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11 shrink-0"
            data-apply-ai-hints
            disabled={isSaving}
            onClick={handleApplyAiHints}
          >
            Áp dụng khung gợi ý che PII
          </Button>
        </div>
      )}

      {loadError && (
        <Callout tone="danger" role="alert">
          {loadError}
        </Callout>
      )}

      {/* Interactive Pointer Events HTML5 Canvas */}
      <div className="space-y-2">
        <p className="text-sm text-muted">
          Kéo chuột hoặc chạm tay kéo trực tiếp trên ảnh để vẽ vùng che.{" "}
          <span className="font-medium text-fg tabular-nums">
            {boxes.length} / {MAX_REDACTION_BOXES} vùng che
          </span>
        </p>
        <div className="flex justify-center overflow-hidden rounded border border-border bg-surface">
          <canvas
            ref={canvasRef}
            data-pii-canvas
            aria-label="Khung vẽ vùng che thông tin cá nhân trên ảnh chứng từ"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={(event) => cancelActiveDrag(event.pointerId)}
            onLostPointerCapture={(event) => cancelActiveDrag(event.pointerId)}
            style={{
              touchAction: "none",
              WebkitUserSelect: "none",
              userSelect: "none",
            }}
            className="block h-auto max-h-[50vh] w-auto max-w-full cursor-crosshair touch-none select-none"
          />
        </div>
      </div>

      {/* Keyboard-accessible box removal chips */}
      {boxes.length > 0 ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-sm font-medium text-fg">Danh sách vùng che ({boxes.length})</p>
          <ul role="list" className="flex min-w-0 flex-wrap gap-2" data-redaction-box-list>
            {boxes.map((box, index) => (
              <li key={box.id} className="max-w-full min-w-0">
                <button
                  type="button"
                  data-remove-box={box.id}
                  onClick={() => handleRemoveBox(box.id, index)}
                  className={cn(
                    "inline-flex min-h-11 max-w-full cursor-pointer flex-wrap items-center gap-2 rounded border px-3 py-1.5 text-sm font-medium transition-colors duration-150",
                    selectedBoxId === box.id
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-border bg-surface text-fg hover:bg-danger-soft hover:text-danger"
                  )}
                >
                  <span>Xóa vùng che #{index + 1}</span>
                  <Badge tone={box.source === "ai_hint" ? "warning" : "neutral"}>
                    {box.source === "ai_hint" ? "Gợi ý AI" : formatStyleLabelVi(box.style)}
                  </Badge>
                  <CloseIcon width={16} height={16} className="shrink-0" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted">
          Chưa có vùng che nào. Hãy vẽ ít nhất 1 vùng che lên ảnh
          {validAiHints.length > 0 ? " hoặc bấm “Áp dụng khung gợi ý che PII”" : ""} để lưu bản đã che.
        </p>
      )}

      {saveError && (
        <Callout tone="danger" role="alert" data-redaction-save-error>
          {saveError}
        </Callout>
      )}

      {/* Footer actions */}
      <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" data-redaction-cancel disabled={isSaving} onClick={onClose}>
          Hủy
        </Button>
        <Button
          type="button"
          variant="primary"
          data-redaction-save
          disabled={boxes.length === 0 || isSaving || Boolean(loadError)}
          onClick={() => void handleSave()}
        >
          <ShieldIcon width={20} height={20} aria-hidden />
          <span>{isSaving ? "Đang tạo bản đã che…" : "Lưu bản đã che vào chứng từ"}</span>
        </Button>
      </div>

      <p className="sr-only" role="status" aria-live="polite" data-redaction-status>
        {statusAnnouncement}
      </p>
    </div>
  )
}

/**
 * Browser-local Decree 13 PII redaction modal (Give v31A Phase 2, DOS/Give#640).
 *
 * Built on `@/components/ui/ModalDialog` (Radix Dialog: Escape, focus trap,
 * scroll lock, focus restoration). Uses unified Pointer Events on HTML5 Canvas
 * and exports redacted images 100% locally via `renderRedactedImageBlob`
 * (zero network calls, EXIF stripped).
 */
export function PiiRedactionModal({
  open,
  file,
  aiHints,
  initialBoxes,
  returnFocusRef,
  renderBlobImpl,
  onClose,
  onSave,
}: PiiRedactionModalProps) {
  const titleId = useId()
  const editorKey = file ? `${file.name}:${file.size}:${file.lastModified}` : "empty"

  return (
    <ModalDialog
      open={open && file !== null}
      onClose={onClose}
      titleId={titleId}
      title="Che thông tin cá nhân trên chứng từ (NĐ 13)"
      returnFocusRef={returnFocusRef}
    >
      {open && file && (
        <PiiRedactionEditor
          key={editorKey}
          file={file}
          aiHints={aiHints}
          initialBoxes={initialBoxes}
          renderBlobImpl={renderBlobImpl}
          onClose={onClose}
          onSave={onSave}
        />
      )}
    </ModalDialog>
  )
}
