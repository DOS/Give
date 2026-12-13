/**
 * Pure client-safe normalized [0, 1] PII redaction geometry helpers and
 * browser-local Canvas 2D Decree 13 redaction renderer (Give v31A Phase 1,
 * DOS/Give#639).
 *
 * STRICT INVARIANT:
 * - Zero `server-only`, `src/server/*`, `@/lib/supabase`, or `ai` imports.
 * - Safe to import from any `"use client"` component (verified by
 *   `apps/web/src/test/client-boundary.test.ts`).
 * - `renderRedactedImageBlob` runs 100% locally in the browser Canvas 2D API
 *   (zero network calls, implicitly strips EXIF metadata on WebP/PNG export).
 */

import { clampNormalizedBox, type DetectedPiiRiskItem, type NormalizedBBox } from "@/lib/disbursement-receipt"

export const MAX_REDACTION_BOXES = 40
export const REDACTION_MIN_BOX_SIZE = 0.01
export const REDACTION_MAX_EDGE_PX = 2400
export const REDACTION_SOLID_FILL_COLOR = "#111318"
export const REDACTION_PIXEL_BLOCK_PX = 12
export const REDACTION_WEBP_QUALITY = 0.88
export const REDACTION_AI_OVERLAP_IOU_THRESHOLD = 0.85

export type RedactionStyle = "solid" | "pixelate"
export type RedactionSource = "manual" | "ai_hint"
export type RedactedOutputMimeType = "image/webp" | "image/png"

export interface NormalizedPoint {
  x: number
  y: number
}

export interface RedactionBox extends NormalizedBBox {
  id: string
  style: RedactionStyle
  source: RedactionSource
}

export interface PixelRect {
  x: number
  y: number
  width: number
  height: number
}

export interface RenderRedactedImageOptions {
  maxEdgePx?: number
  quality?: number
  solidColor?: string
  pixelBlockPx?: number
}

export interface RenderRedactedImageResult {
  blob: Blob
  mimeType: RedactedOutputMimeType
  width: number
  height: number
  appliedBoxes: number
}

export type RedactionImageSource = HTMLImageElement | ImageBitmap | HTMLCanvasElement | Blob

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

/**
 * Converts pointer drag start/end coordinates into a clamped normalized [0, 1]
 * bounding box, returning `null` if coordinates are non-finite or the dragged
 * region is smaller than `minSize` (default `0.01` to ignore accidental taps).
 */
export function normalizeDragRect(
  start: NormalizedPoint,
  end: NormalizedPoint,
  minSize = REDACTION_MIN_BOX_SIZE
): NormalizedBBox | null {
  if (!Number.isFinite(start.x) || !Number.isFinite(start.y) || !Number.isFinite(end.x) || !Number.isFinite(end.y)) {
    return null
  }

  const x1 = clamp01(Math.min(start.x, end.x))
  const y1 = clamp01(Math.min(start.y, end.y))
  const x2 = clamp01(Math.max(start.x, end.x))
  const y2 = clamp01(Math.max(start.y, end.y))

  const effectiveMinSize = Number.isFinite(minSize) && minSize > 0 ? minSize : REDACTION_MIN_BOX_SIZE
  let width = x2 - x1
  let height = y2 - y1

  if (x1 + width > 1) width = Math.max(0, 1 - x1)
  if (y1 + height > 1) height = Math.max(0, 1 - y1)

  if (width < effectiveMinSize || height < effectiveMinSize) {
    return null
  }

  return { x: x1, y: y1, width, height }
}

/**
 * Converts a normalized [0, 1] bounding box into exact integer canvas pixel
 * coordinates clamped strictly inside `[0, canvasW] x [0, canvasH]`.
 * Uses conservative `floor`/`ceil` rounding so no 1px edge sliver leaks PII.
 */
export function normalizedBoxToPixels(box: NormalizedBBox, canvasW: number, canvasH: number): PixelRect {
  if (!Number.isFinite(canvasW) || !Number.isFinite(canvasH)) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
  const cw = Math.floor(canvasW)
  const ch = Math.floor(canvasH)
  if (cw <= 0 || ch <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }

  const clamped = clampNormalizedBox(box, Number.EPSILON)
  if (!clamped) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }

  const EPS = 1e-9
  const x0 = Math.max(0, Math.min(cw - 1, Math.floor(clamped.x * cw + EPS)))
  const y0 = Math.max(0, Math.min(ch - 1, Math.floor(clamped.y * ch + EPS)))
  const x1 = Math.max(x0 + 1, Math.min(cw, Math.ceil((clamped.x + clamped.width) * cw - EPS)))
  const y1 = Math.max(y0 + 1, Math.min(ch, Math.ceil((clamped.y + clamped.height) * ch - EPS)))

  return {
    x: x0,
    y: y0,
    width: x1 - x0,
    height: y1 - y0,
  }
}

/**
 * Returns the topmost hit redaction box ID (iterating in reverse paint order)
 * containing `point`, or `null` when no box matches.
 */
export function hitTestRedactionBox(point: NormalizedPoint, boxes: readonly RedactionBox[]): string | null {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null
  for (let i = boxes.length - 1; i >= 0; i -= 1) {
    const box = boxes[i]
    if (point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height) {
      return box.id
    }
  }
  return null
}

/** Computes Intersection-over-Union (IoU) in `[0, 1]` between two normalized boxes. */
export function computeBoxIoU(a: NormalizedBBox, b: NormalizedBBox): number {
  const ix1 = Math.max(a.x, b.x)
  const iy1 = Math.max(a.y, b.y)
  const ix2 = Math.min(a.x + a.width, b.x + b.width)
  const iy2 = Math.min(a.y + a.height, b.y + b.height)

  const interW = Math.max(0, ix2 - ix1)
  const interH = Math.max(0, iy2 - iy1)
  const intersection = interW * interH
  if (intersection <= 0) return 0

  const areaA = Math.max(0, a.width) * Math.max(0, a.height)
  const areaB = Math.max(0, b.width) * Math.max(0, b.height)
  const union = areaA + areaB - intersection
  return union > 0 ? intersection / union : 0
}

/**
 * Merges AI-suggested PII hint boxes into an existing box list:
 * - Drops hints with missing, invalid, or tiny `< 0.005` boxes.
 * - Deduplicates against existing or previously added boxes with IoU > 85%.
 * - Caps total boxes at `MAX_REDACTION_BOXES` (40).
 */
export function mergeAiHintBoxes(
  existing: readonly RedactionBox[],
  aiHints: readonly Pick<DetectedPiiRiskItem, "id" | "approxBox">[],
  style: RedactionStyle = "solid"
): RedactionBox[] {
  const merged: RedactionBox[] = existing.slice(0, MAX_REDACTION_BOXES)
  const usedIds = new Set<string>(merged.map((box) => box.id))

  for (let index = 0; index < aiHints.length; index += 1) {
    if (merged.length >= MAX_REDACTION_BOXES) break
    const hint = aiHints[index]
    const clamped = clampNormalizedBox(hint.approxBox)
    if (!clamped) continue

    const isDuplicate = merged.some((current) => computeBoxIoU(current, clamped) > REDACTION_AI_OVERLAP_IOU_THRESHOLD)
    if (isDuplicate) continue

    const baseId = `ai-${hint.id.trim() || index + 1}`
    let uniqueId = baseId
    let suffix = 2
    while (usedIds.has(uniqueId)) {
      uniqueId = `${baseId}-${suffix}`
      suffix += 1
    }
    usedIds.add(uniqueId)

    merged.push({
      id: uniqueId,
      ...clamped,
      style,
      source: "ai_hint",
    })
  }

  return merged
}

/**
 * Builds a safe lowercase ASCII filename for a redacted evidence upload
 * (e.g. `"chung-tu-da-che.webp"` or `"hoa-don-vien-phi-da-che.png"`).
 */
export function buildRedactedFilename(
  originalName: string | null | undefined,
  mimeType: RedactedOutputMimeType = "image/webp"
): string {
  const ext = mimeType === "image/png" ? "png" : "webp"
  const raw = (originalName ?? "").trim()
  const baseName = raw.split(/[\\/]/).pop() ?? ""
  const withoutExt = baseName.replace(/\.[^./\\]+$/, "")

  const asciiSlug = withoutExt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "")

  const stem = asciiSlug.length > 0 ? asciiSlug : "chung-tu"
  const finalStem = stem.endsWith("-da-che") ? stem : `${stem}-da-che`
  return `${finalStem}.${ext}`
}

/**
 * Computes scaled integer dimensions capping the longest edge to `maxEdgePx`
 * without upscaling smaller images.
 */
export function computeScaledDimensions(
  naturalWidth: number,
  naturalHeight: number,
  maxEdgePx = REDACTION_MAX_EDGE_PX
): { width: number; height: number } {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) {
    return { width: 0, height: 0 }
  }
  const cap = Number.isFinite(maxEdgePx) && maxEdgePx >= 1 ? Math.floor(maxEdgePx) : REDACTION_MAX_EDGE_PX
  const longest = Math.max(naturalWidth, naturalHeight)
  if (longest <= cap) {
    return { width: Math.round(naturalWidth), height: Math.round(naturalHeight) }
  }
  const scale = cap / longest
  return {
    width: Math.max(1, Math.round(naturalWidth * scale)),
    height: Math.max(1, Math.round(naturalHeight * scale)),
  }
}

/**
 * Deterministic in-place block pixelation over an RGBA buffer (`ImageData.data`).
 * Replaces every `blockSize x blockSize` tile with its exact channel average so
 * original text/digit details cannot be recovered.
 */
export function pixelateRgbaBuffer(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  blockSize = REDACTION_PIXEL_BLOCK_PX
): void {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return
  const safeW = Math.floor(width)
  const safeH = Math.floor(height)
  const step = Math.max(2, Math.floor(Number.isFinite(blockSize) ? blockSize : REDACTION_PIXEL_BLOCK_PX))
  if (safeW <= 0 || safeH <= 0 || data.length < safeW * safeH * 4) return

  for (let by = 0; by < safeH; by += step) {
    const yEnd = Math.min(safeH, by + step)
    for (let bx = 0; bx < safeW; bx += step) {
      const xEnd = Math.min(safeW, bx + step)
      let rSum = 0
      let gSum = 0
      let bSum = 0
      let aSum = 0
      let count = 0

      for (let y = by; y < yEnd; y += 1) {
        const rowOffset = y * safeW * 4
        for (let x = bx; x < xEnd; x += 1) {
          const idx = rowOffset + x * 4
          rSum += data[idx]
          gSum += data[idx + 1]
          bSum += data[idx + 2]
          aSum += data[idx + 3]
          count += 1
        }
      }

      if (count === 0) continue
      const avgR = Math.round(rSum / count)
      const avgG = Math.round(gSum / count)
      const avgB = Math.round(bSum / count)
      const avgA = Math.round(aSum / count)

      for (let y = by; y < yEnd; y += 1) {
        const rowOffset = y * safeW * 4
        for (let x = bx; x < xEnd; x += 1) {
          const idx = rowOffset + x * 4
          data[idx] = avgR
          data[idx + 1] = avgG
          data[idx + 2] = avgB
          data[idx + 3] = avgA
        }
      }
    }
  }
}

interface DecodedSource {
  drawable: HTMLImageElement | ImageBitmap | HTMLCanvasElement
  width: number
  height: number
  cleanup: () => void
}

async function decodeImageSource(source: RedactionImageSource): Promise<DecodedSource> {
  if (typeof Blob !== "undefined" && source instanceof Blob) {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(source)
      return {
        drawable: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          if (typeof bitmap.close === "function") bitmap.close()
        },
      }
    }

    const objectUrl = URL.createObjectURL(source)
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error("Không thể giải mã ảnh trên trình duyệt."))
        img.src = objectUrl
      })
      return {
        drawable: image,
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      }
    } catch (error) {
      URL.revokeObjectURL(objectUrl)
      throw error
    }
  }

  if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) {
    return {
      drawable: source,
      width: source.naturalWidth || source.width,
      height: source.naturalHeight || source.height,
      cleanup: () => {},
    }
  }

  return {
    drawable: source as ImageBitmap | HTMLCanvasElement,
    width: (source as ImageBitmap | HTMLCanvasElement).width,
    height: (source as ImageBitmap | HTMLCanvasElement).height,
    cleanup: () => {},
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: RedactedOutputMimeType,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

/**
 * Renders a redacted evidence image 100% locally in the browser Canvas 2D API:
 * - Caps the longest edge to `2400px` without upscaling.
 * - Paints opaque charcoal (`#111318`) solid fills OR deterministic `12px`
 *   block pixelation for each redaction box (capped at `MAX_REDACTION_BOXES`).
 * - Exports WebP (`0.88`) with automatic PNG fallback, implicitly stripping
 *   all EXIF metadata (GPS, camera, owner) with zero network calls.
 */
export async function renderRedactedImageBlob(
  source: RedactionImageSource,
  boxes: readonly RedactionBox[],
  options: RenderRedactedImageOptions = {}
): Promise<RenderRedactedImageResult> {
  if (typeof document === "undefined") {
    throw new Error("renderRedactedImageBlob requires a browser DOM Canvas environment.")
  }

  const decoded = await decodeImageSource(source)
  try {
    const maxEdgePx = options.maxEdgePx ?? REDACTION_MAX_EDGE_PX
    const { width, height } = computeScaledDimensions(decoded.width, decoded.height, maxEdgePx)
    if (width <= 0 || height <= 0) {
      throw new Error("Kích thước ảnh không hợp lệ để che thông tin.")
    }

    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) {
      throw new Error("Trình duyệt không hỗ trợ ngữ cảnh vẽ Canvas 2D.")
    }

    ctx.drawImage(decoded.drawable, 0, 0, width, height)

    const solidColor = options.solidColor ?? REDACTION_SOLID_FILL_COLOR
    const pixelBlockPx = options.pixelBlockPx ?? REDACTION_PIXEL_BLOCK_PX
    const boundedBoxes = boxes.slice(0, MAX_REDACTION_BOXES)
    let appliedBoxes = 0

    for (const box of boundedBoxes) {
      const rect = normalizedBoxToPixels(box, width, height)
      if (rect.width <= 0 || rect.height <= 0) continue

      if (box.style === "pixelate") {
        const imageData = ctx.getImageData(rect.x, rect.y, rect.width, rect.height)
        pixelateRgbaBuffer(imageData.data, rect.width, rect.height, pixelBlockPx)
        ctx.putImageData(imageData, rect.x, rect.y)
      } else {
        ctx.fillStyle = solidColor
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height)
      }
      appliedBoxes += 1
    }

    const quality = options.quality ?? REDACTION_WEBP_QUALITY
    const webpBlob = await canvasToBlob(canvas, "image/webp", quality)
    if (webpBlob && webpBlob.type === "image/webp" && webpBlob.size > 0) {
      return {
        blob: webpBlob,
        mimeType: "image/webp",
        width,
        height,
        appliedBoxes,
      }
    }

    const pngBlob = await canvasToBlob(canvas, "image/png")
    if (!pngBlob || pngBlob.size === 0) {
      throw new Error("Không thể xuất tệp ảnh sau khi che thông tin.")
    }

    return {
      blob: pngBlob,
      mimeType: "image/png",
      width,
      height,
      appliedBoxes,
    }
  } finally {
    decoded.cleanup()
  }
}
