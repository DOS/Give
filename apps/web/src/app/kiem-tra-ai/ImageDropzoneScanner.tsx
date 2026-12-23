"use client"

import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { ImageIcon, LockIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  IMAGE_SCAN_ALLOWED_MIME_TYPES,
  IMAGE_SCAN_MAX_BYTES,
  type ImageScanApiResponse,
  type ImageScanMimeType,
  type ImageScanResponse,
} from "@/lib/ai-screening/image-scanner-types"
import { cn } from "@/lib/utils"

import { formatRetryAfterVi } from "./checker-shared"

const MAX_DOWNSCALE_EDGE_PX = 1600
const DOWNSCALE_JPEG_QUALITY = 0.85
const DOWNSCALE_TRIGGER_BYTES = Math.floor(IMAGE_SCAN_MAX_BYTES * 0.8)

export interface UseImageScannerOptions {
  /** Only listens to global clipboard paste (`Ctrl+V` / `Cmd+V`) when true. */
  active: boolean
  onScanStart?: () => void
  onScanComplete: (response: ImageScanResponse) => void
}

export interface ImageDropzoneScannerProps extends UseImageScannerOptions {
  onSwitchToManual: () => void
}

export interface ScanUiError {
  title: string
  message: string
  tone: "warning" | "danger"
  showManualFallback: boolean
}

function isAllowedImageMime(mime: string): mime is ImageScanMimeType {
  return (IMAGE_SCAN_ALLOWED_MIME_TYPES as readonly string[]).includes(mime.toLowerCase())
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === "TEXTAREA" || tag === "SELECT") return true
  if (tag === "INPUT") {
    const input = target as HTMLInputElement
    return input.type !== "file" && input.type !== "button" && input.type !== "submit"
  }
  return false
}

function hasFileTransfer(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false
  if (dataTransfer.files && dataTransfer.files.length > 0) return true
  if (dataTransfer.types && Array.from(dataTransfer.types).includes("Files")) return true
  return false
}

export function extractImageFileFromClipboard(clipboardData: DataTransfer | null): File | null {
  if (!clipboardData) return null

  if (clipboardData.files && clipboardData.files.length > 0) {
    for (const file of Array.from(clipboardData.files)) {
      if (!file.type || file.type.startsWith("image/")) {
        return file
      }
    }
  }

  if (clipboardData.items && clipboardData.items.length > 0) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === "file" && (!item.type || item.type.startsWith("image/"))) {
        const file = item.getAsFile()
        if (file) return file
      }
    }
  }

  return null
}

function formatFileSizeVi(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`
}

/**
 * Best-effort client-side downscale for oversized phone screenshots (> 1600px
 * longest side or near the 4.5 MB limit) purely in RAM. Falls back cleanly to
 * the original File in headless or test environments without bitmap decoding.
 */
async function downscaleImageIfNeeded(file: File): Promise<File> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return file
  }

  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(file)
    const longestSide = Math.max(bitmap.width, bitmap.height)
    const needsResize = longestSide > MAX_DOWNSCALE_EDGE_PX || file.size > DOWNSCALE_TRIGGER_BYTES
    if (!needsResize || bitmap.width <= 0 || bitmap.height <= 0) {
      return file
    }

    const scale = longestSide > MAX_DOWNSCALE_EDGE_PX ? MAX_DOWNSCALE_EDGE_PX / longestSide : 1
    const targetW = Math.max(1, Math.round(bitmap.width * scale))
    const targetH = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = document.createElement("canvas")
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext("2d")
    if (!ctx || typeof canvas.toBlob !== "function") {
      return file
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH)
    const outputMime = file.type === "image/webp" ? "image/webp" : "image/jpeg"
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), outputMime, DOWNSCALE_JPEG_QUALITY)
    })

    if (!blob || blob.size === 0 || (blob.size >= file.size && file.size <= IMAGE_SCAN_MAX_BYTES)) {
      return file
    }

    const ext = outputMime === "image/webp" ? "webp" : "jpg"
    const baseName = (file.name || "screenshot").replace(/\.[^.]+$/, "")
    return new File([blob], `${baseName}.${ext}`, { type: outputMime })
  } catch {
    return file
  } finally {
    bitmap?.close?.()
  }
}

function mapHttpErrorToUi(status: number, body: ImageScanApiResponse | null): ScanUiError {
  if (body && !body.ok) {
    if (body.code === "RATE_LIMITED" || status === 429) {
      const cooldown = body.retryAfterSeconds ? ` Thử lại sau ${formatRetryAfterVi(body.retryAfterSeconds)}.` : ""
      return {
        title: "Tạm đạt giới hạn quét ảnh AI",
        message: body.error || `Bạn đã dùng hết 5 lượt quét ảnh trong 15 phút.${cooldown}`,
        tone: "warning",
        showManualFallback: true,
      }
    }
    if (body.code === "PAYLOAD_TOO_LARGE" || status === 413) {
      return {
        title: "Ảnh vượt quá giới hạn 4,5 MB",
        message: body.error || "Vui lòng cắt gọn hoặc chọn ảnh chụp màn hình dung lượng dưới 4,5 MB rồi thử lại.",
        tone: "warning",
        showManualFallback: false,
      }
    }
    if (body.code === "UNSUPPORTED_MEDIA_TYPE" || status === 415) {
      return {
        title: "Định dạng tệp chưa được hỗ trợ",
        message: body.error || "Chỉ hỗ trợ ảnh chụp định dạng JPEG, PNG hoặc WebP.",
        tone: "danger",
        showManualFallback: false,
      }
    }
    if (body.code === "SCAN_TIMEOUT" || status === 504) {
      return {
        title: "Hệ thống kiểm tra ảnh phản hồi chậm",
        message:
          body.error ||
          "Quá thời gian chờ phân tích ảnh chứng từ. Bạn có thể thử lại hoặc dán trực tiếp link, SĐT hoặc số tài khoản vào ô kiểm tra.",
        tone: "warning",
        showManualFallback: true,
      }
    }
    if (body.code === "AI_UNAVAILABLE" || status === 503) {
      return {
        title: "Dịch vụ quét ảnh AI tạm thời chưa sẵn sàng",
        message:
          body.error || "Bạn vẫn có thể dán trực tiếp link, SĐT hoặc số tài khoản vào ô kiểm tra để đối chiếu ngay.",
        tone: "warning",
        showManualFallback: true,
      }
    }
    return {
      title: "Chưa thể quét ảnh lúc này",
      message: body.error || "Không thể trích xuất thông tin từ ảnh. Vui lòng thử ảnh rõ nét hơn hoặc nhập thủ công.",
      tone: "danger",
      showManualFallback: true,
    }
  }

  if (status === 413) {
    return {
      title: "Ảnh vượt quá giới hạn 4,5 MB",
      message: "Ảnh tải lên quá lớn. Vui lòng nén hoặc cắt gọn ảnh dưới 4,5 MB rồi thử lại.",
      tone: "warning",
      showManualFallback: false,
    }
  }
  if (status === 415) {
    return {
      title: "Định dạng tệp chưa được hỗ trợ",
      message: "Chỉ hỗ trợ tệp ảnh JPEG, PNG hoặc WebP hợp lệ.",
      tone: "danger",
      showManualFallback: false,
    }
  }
  if (status === 429) {
    return {
      title: "Tạm đạt giới hạn quét ảnh AI",
      message: "Bạn đã dùng hết lượt quét ảnh trong 15 phút. Bạn có thể nhập SĐT hoặc số tài khoản để kiểm tra ngay.",
      tone: "warning",
      showManualFallback: true,
    }
  }
  if (status === 504) {
    return {
      title: "Hệ thống kiểm tra ảnh phản hồi chậm",
      message:
        "Quá thời gian chờ phân tích ảnh chứng từ. Bạn có thể thử lại hoặc nhập SĐT, số tài khoản để kiểm tra ngay.",
      tone: "warning",
      showManualFallback: true,
    }
  }
  if (status === 503) {
    return {
      title: "Dịch vụ quét ảnh AI tạm thời chưa sẵn sàng",
      message: "Hệ thống quét ảnh đang bảo trì tạm thời. Bạn có thể nhập SĐT hoặc số tài khoản để kiểm tra ngay.",
      tone: "warning",
      showManualFallback: true,
    }
  }
  return {
    title: "Kết nối quét ảnh tạm gián đoạn",
    message: "Không thể kết nối tới máy chủ quét ảnh. Vui lòng thử lại hoặc nhập SĐT, số tài khoản trực tiếp.",
    tone: "danger",
    showManualFallback: true,
  }
}

export interface ImageScannerController {
  isDragging: boolean
  scanning: boolean
  previewUrl: string | null
  selectedFileMeta: { name: string; sizeLabel: string } | null
  error: ScanUiError | null
  infoNotice: string | null
  resetScanner: () => void
  processFile: (rawFile: File) => Promise<void>
  handleFileInputChange: (event: ChangeEvent<HTMLInputElement>) => void
  dropzoneProps: {
    onDragEnter: (event: DragEvent<HTMLDivElement>) => void
    onDragOver: (event: DragEvent<HTMLDivElement>) => void
    onDragLeave: (event: DragEvent<HTMLDivElement>) => void
    onDrop: (event: DragEvent<HTMLDivElement>) => void
  }
}

/**
 * Reusable ephemeral image-scan controller for `/kiem-tra-ai`.
 *
 * Handles `Ctrl+V`/`⌘V` paste, drag-and-drop, best-effort client-side downscale,
 * revocable `URL.createObjectURL` preview, and `POST /api/ai-checker/scan-image`
 * without ever persisting images.
 */
export function useImageScanner({
  active,
  onScanStart,
  onScanComplete,
}: UseImageScannerOptions): ImageScannerController {
  const abortRef = useRef<AbortController | null>(null)
  const previewUrlRef = useRef<string | null>(null)
  const onScanStartRef = useRef(onScanStart)
  const onScanCompleteRef = useRef(onScanComplete)

  useEffect(() => {
    onScanStartRef.current = onScanStart
    onScanCompleteRef.current = onScanComplete
  }, [onScanStart, onScanComplete])

  const [isDragging, setIsDragging] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [selectedFileMeta, setSelectedFileMeta] = useState<{ name: string; sizeLabel: string } | null>(null)
  const [error, setError] = useState<ScanUiError | null>(null)
  const [infoNotice, setInfoNotice] = useState<string | null>(null)

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previewUrlRef.current)
    }
    previewUrlRef.current = null
    setPreviewUrl(null)
  }, [])

  // Always revoke Object URL and abort in-flight request on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (previewUrlRef.current && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(previewUrlRef.current)
      }
    }
  }, [])

  const resetScanner = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    revokePreview()
    setSelectedFileMeta(null)
    setScanning(false)
    setError(null)
    setInfoNotice(null)
  }, [revokePreview])

  const processFile = useCallback(
    async (rawFile: File) => {
      setError(null)
      setInfoNotice(null)

      if (rawFile.size === 0) {
        setError({
          title: "Tệp ảnh trống",
          message: "Tệp ảnh không có dữ liệu (0 byte). Vui lòng chụp lại màn hình hoặc chọn ảnh khác.",
          tone: "danger",
          showManualFallback: false,
        })
        return
      }

      if (rawFile.type && !isAllowedImageMime(rawFile.type)) {
        setError({
          title: "Định dạng tệp chưa được hỗ trợ",
          message: "Chỉ hỗ trợ ảnh chụp màn hình định dạng JPEG, PNG hoặc WebP (không hỗ trợ SVG, PDF hoặc video).",
          tone: "danger",
          showManualFallback: false,
        })
        return
      }

      // Cancel any previous in-flight scan
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller

      // Prepare ephemeral preview & revoke previous object URL immediately
      revokePreview()
      if (typeof URL.createObjectURL === "function") {
        try {
          const objectUrl = URL.createObjectURL(rawFile)
          previewUrlRef.current = objectUrl
          setPreviewUrl(objectUrl)
        } catch {
          // Ignore preview failure in environments without createObjectURL support
        }
      }
      setSelectedFileMeta({
        name: rawFile.name || "anh-chup-man-hinh.png",
        sizeLabel: formatFileSizeVi(rawFile.size),
      })

      setScanning(true)
      onScanStartRef.current?.()

      try {
        const prepared = await downscaleImageIfNeeded(rawFile)
        if (controller.signal.aborted) return

        if (prepared.size > IMAGE_SCAN_MAX_BYTES) {
          setError({
            title: "Ảnh vượt quá giới hạn 4,5 MB",
            message:
              "Ảnh chụp có dung lượng lớn hơn 4,5 MB sau khi tối ưu. Vui lòng cắt gọn phần nội dung bài kêu gọi hoặc biên nhận rồi thử lại.",
            tone: "warning",
            showManualFallback: false,
          })
          return
        }

        const formData = new FormData()
        formData.append("image", prepared, prepared.name || "screenshot.png")

        const response = await fetch("/api/ai-checker/scan-image", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        })

        let payload: ImageScanApiResponse | null = null
        try {
          payload = (await response.json()) as ImageScanApiResponse
        } catch {
          payload = null
        }

        if (controller.signal.aborted) return

        if (!response.ok || !payload || !payload.ok) {
          setError(mapHttpErrorToUi(response.status, payload))
          return
        }

        if (!payload.report) {
          setInfoNotice(
            payload.message ||
              "Không tìm thấy SĐT, số tài khoản hay nội dung kêu gọi thiện nguyện trong ảnh này. Bạn có thể chọn ảnh rõ hơn hoặc nhập thủ công."
          )
        }

        onScanCompleteRef.current(payload)
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return
        }
        if (controller.signal.aborted) return
        setError(mapHttpErrorToUi(0, null))
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
          setScanning(false)
        }
      }
    },
    [revokePreview]
  )

  // Listen for Ctrl+V / Cmd+V clipboard image paste anywhere on the page
  useEffect(() => {
    if (!active) return

    const handleWindowPaste = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target)) return
      const imageFile = extractImageFileFromClipboard(event.clipboardData)
      if (!imageFile) return
      event.preventDefault()
      void processFile(imageFile)
    }

    window.addEventListener("paste", handleWindowPaste)
    return () => window.removeEventListener("paste", handleWindowPaste)
  }, [active, processFile])

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    void processFile(file)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!hasFileTransfer(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    if (!isDragging) setIsDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!isDragging && !hasFileTransfer(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!hasFileTransfer(event.dataTransfer)) {
      setIsDragging(false)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    setIsDragging(false)
    const file = event.dataTransfer?.files?.[0]
    if (!file) return
    void processFile(file)
  }

  return {
    isDragging,
    scanning,
    previewUrl,
    selectedFileMeta,
    error,
    infoNotice,
    resetScanner,
    processFile,
    handleFileInputChange,
    dropzoneProps: {
      onDragEnter: handleDragOver,
      onDragOver: handleDragOver,
      onDragLeave: handleDragLeave,
      onDrop: handleDrop,
    },
  }
}

/**
 * Compact inline feedback strip for ephemeral image scanning inside the
 * 1-box Smart Checker (`AiCheckerClient`). Renders nothing until the user
 * picks, pastes, or drops an image.
 */
export function ImageScanFeedbackStrip({
  scanner,
  onSwitchToManual,
}: {
  scanner: ImageScannerController
  onSwitchToManual: () => void
}) {
  const { previewUrl, selectedFileMeta, scanning, error, infoNotice, resetScanner } = scanner
  if (!previewUrl && !selectedFileMeta && !error && !infoNotice) {
    return null
  }

  return (
    <div className="space-y-3" data-image-scan-feedback>
      {(previewUrl || selectedFileMeta) && (
        <div className="flex flex-col gap-3 rounded-md bg-surface p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="flex min-w-0 items-center gap-3">
            {previewUrl && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={previewUrl}
                alt="Xem trước ảnh chụp đang chọn trên trình duyệt"
                className="size-16 shrink-0 rounded border border-border bg-raised object-cover"
                data-image-scan-preview
              />
            )}
            <div className="min-w-0 space-y-1">
              <p className="truncate text-sm font-semibold text-fg">{selectedFileMeta?.name ?? "Ảnh chụp màn hình"}</p>
              <p className="text-sm text-muted tabular-nums">
                {selectedFileMeta?.sizeLabel ? `${selectedFileMeta.sizeLabel} · ` : ""}
                Ảnh xem trước tạm thời ngay trên trình duyệt (không lưu trữ)
              </p>
              {scanning && (
                <p
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2 text-sm font-semibold text-primary"
                  data-image-scan-loading
                >
                  <ShieldIcon width={16} height={16} className="shrink-0" />
                  <span>Đang kiểm tra dấu hiệu chỉnh sửa ảnh...</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 gap-2">
            {scanning ? (
              <Button
                type="button"
                variant="secondary"
                onClick={resetScanner}
                className="min-h-11 max-sm:w-full"
                data-image-scan-cancel
              >
                Hủy quét
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                onClick={resetScanner}
                className="min-h-11 max-sm:w-full"
                data-image-scan-clear
              >
                Xóa ảnh xem trước
              </Button>
            )}
          </div>
        </div>
      )}

      {error && (
        <Callout tone={error.tone} role="alert" title={error.title} data-image-scan-error>
          <p className="max-w-[68ch] text-sm text-fg">{error.message}</p>
          {error.showManualFallback && (
            <div className="pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={onSwitchToManual}
                className="min-h-11 max-sm:w-full"
                data-image-scan-manual-fallback
              >
                Mở nhập thông tin chi tiết
              </Button>
            </div>
          )}
        </Callout>
      )}

      {!error && infoNotice && (
        <Callout tone="info" role="status" title="Ảnh chưa có dữ liệu quyên góp rõ ràng" data-image-scan-empty>
          <p className="max-w-[68ch] text-sm text-fg">{infoNotice}</p>
          <div className="pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={onSwitchToManual}
              className="min-h-11 max-sm:w-full"
              data-image-scan-manual-fallback
            >
              Mở nhập thông tin chi tiết
            </Button>
          </div>
        </Callout>
      )}
    </div>
  )
}

/**
 * Standalone Screenshot Dropzone / Clipboard Paste Scanner (preserved for
 * direct reuse if needed; `/kiem-tra-ai` uses `useImageScanner` +
 * `ImageScanFeedbackStrip` directly inside the Zalo-style 1-box bar).
 */
export function ImageDropzoneScanner({
  active,
  onScanStart,
  onScanComplete,
  onSwitchToManual,
}: ImageDropzoneScannerProps) {
  const fileInputId = useId()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const scanner = useImageScanner({ active, onScanStart, onScanComplete })

  return (
    <div className="space-y-4">
      <div
        data-image-scan-dropzone
        data-dragging={scanner.isDragging ? "true" : "false"}
        {...scanner.dropzoneProps}
        className={cn(
          "min-w-0 rounded-md border border-dashed p-6 transition-colors duration-150",
          scanner.isDragging ? "border-primary bg-primary-soft" : "border-border bg-surface"
        )}
      >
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

        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="inline-flex size-12 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
              <ImageIcon width={24} height={24} />
            </span>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-semibold text-fg">
                  Dán ảnh (<kbd className="rounded border border-border bg-raised px-1.5 py-0.5 text-sm">Ctrl+V</kbd> /{" "}
                  <kbd className="rounded border border-border bg-raised px-1.5 py-0.5 text-sm">⌘V</kbd>) hoặc kéo thả
                  vào đây
                </p>
                <Badge tone="brand">Tự động quét ngay</Badge>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted" data-decree-13-banner>
                <LockIcon width={16} height={16} className="shrink-0 text-primary" />
                <span>JPEG, PNG, WebP (≤ 4,5 MB) · Xử lý tạm thời để phân tích, không lưu trữ</span>
                <InfoTip label="Chi tiết định dạng ảnh và cơ chế xử lý tạm thời">
                  Hỗ trợ ảnh chụp bài kêu gọi Facebook/Zalo, biên nhận chuyển khoản hoặc ảnh sao kê. Ảnh chỉ được gửi xử
                  lý tạm thời để trích xuất thông tin và đối chiếu cảnh báo, hoàn toàn không lưu lại trên máy chủ hay cơ
                  sở dữ liệu.
                </InfoTip>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              variant="primary"
              size="lg"
              disabled={scanner.scanning}
              aria-busy={scanner.scanning}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-11 max-sm:w-full"
              data-image-scan-pick
            >
              <SparkIcon width={20} height={20} />
              {scanner.scanning ? "Đang quét ảnh..." : scanner.selectedFileMeta ? "Chọn ảnh khác" : "Chọn ảnh để quét"}
            </Button>
          </div>
        </div>
      </div>

      <ImageScanFeedbackStrip scanner={scanner} onSwitchToManual={onSwitchToManual} />
    </div>
  )
}
