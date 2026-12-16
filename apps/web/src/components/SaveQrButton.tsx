"use client"

import { useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon, ShareIcon } from "@/components/ui/icons"

const QR_EXPORT_SIZE = 720
const emptySubscribe = () => () => {}

/** Normalizes a PNG download/share filename (strip path separators, guarantee `.png`). */
export function sanitizePngFilename(filename: string): string {
  const base = filename
    .trim()
    .replace(/[/\\]+/g, "-")
    .replace(/^-+|-+$/g, "")
  if (!base) return "give-vietqr.png"
  return /\.png$/i.test(base) ? base : `${base}.png`
}

/** Wraps a PNG `Blob` into a shareable `File` with `image/png` MIME type. */
export function createQrPngFile(blob: Blob, filename: string): File {
  return new File([blob], sanitizePngFilename(filename), { type: "image/png" })
}

/**
 * Checks whether the current browser supports Web Share Level 2 PNG file sharing
 * (`navigator.canShare({ files: [pngFile] })` + `navigator.share`), enabling
 * 1-tap "Lưu hình ảnh" / banking app import on iOS Safari, Android Chrome, and Zalo.
 */
export function canSharePngFiles(
  nav: Pick<Navigator, "share" | "canShare"> | undefined,
  filename = "give-vietqr.png"
): boolean {
  if (!nav || typeof nav.share !== "function" || typeof nav.canShare !== "function" || typeof File === "undefined") {
    return false
  }
  try {
    const probe = new File([new Uint8Array([137, 80, 78, 71])], sanitizePngFilename(filename), { type: "image/png" })
    return nav.canShare({ files: [probe] }) === true
  } catch {
    return false
  }
}

/** Returns `true` when the user dismissed the native OS share sheet (`AbortError`). */
export function isShareAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  return "name" in error && (error as { name?: unknown }).name === "AbortError"
}

let cachedShareFn: unknown = undefined
let cachedCanShareFn: unknown = undefined
let cachedCanShareResult = false

function getClientCanShareSnapshot(): boolean {
  if (typeof navigator === "undefined") return false
  if (navigator.share === cachedShareFn && navigator.canShare === cachedCanShareFn) {
    return cachedCanShareResult
  }
  cachedShareFn = navigator.share
  cachedCanShareFn = navigator.canShare
  cachedCanShareResult = canSharePngFiles(navigator)
  return cachedCanShareResult
}

function renderSvgToPngBlob(svg: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement("canvas")
      canvas.width = QR_EXPORT_SIZE
      canvas.height = QR_EXPORT_SIZE
      const context = canvas.getContext("2d")
      if (!context) {
        reject(new Error("CANVAS_CONTEXT_UNAVAILABLE"))
        return
      }
      context.fillStyle = "#ffffff"
      context.fillRect(0, 0, QR_EXPORT_SIZE, QR_EXPORT_SIZE)
      context.imageSmoothingEnabled = false
      context.drawImage(image, 0, 0, QR_EXPORT_SIZE, QR_EXPORT_SIZE)
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("CANVAS_BLOB_FAILED"))
          return
        }
        resolve(blob)
      }, "image/png")
    }
    image.onerror = () => reject(new Error("QR_IMAGE_LOAD_FAILED"))
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}

function triggerPngDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = sanitizePngFilename(filename)
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * Saves or shares the VietQR code as a 720×720 white-background PNG, which a
 * phone can keep in its photo gallery and a banking app can import (DOS/Give#796).
 *
 * - When Web Share Level 2 file sharing (`navigator.canShare({ files })`) is
 *   supported, exposes 1-tap `"Chia sẻ / Lưu vào Ảnh"` alongside direct PNG
 *   download (`"Lưu ảnh QR"`), silently ignoring `AbortError` on cancel and
 *   falling back to PNG download on non-abort share failures.
 * - On desktop and browsers without file sharing (plus SSR), renders direct
 *   PNG download (`"Lưu ảnh QR"`).
 */
export function SaveQrButton({ svg, filename }: { svg: string; filename: string }) {
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  const supportsFileShare = useSyncExternalStore(emptySubscribe, getClientCanShareSnapshot, () => false)

  const handleDownload = async () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      const blob = await renderSvgToPngBlob(svg)
      triggerPngDownload(blob, filename)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const handleShare = async () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      const blob = await renderSvgToPngBlob(svg)
      const pngFile = createQrPngFile(blob, filename)
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        navigator.canShare?.({ files: [pngFile] })
      ) {
        try {
          await navigator.share({ files: [pngFile] })
          return
        } catch (error) {
          if (isShareAbortError(error)) return
        }
      }
      triggerPngDownload(blob, filename)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={supportsFileShare ? "mt-3 flex flex-col items-center gap-1" : "mt-2 flex flex-col items-center"}>
      {supportsFileShare && (
        <button
          type="button"
          data-save-qr-share
          disabled={busy}
          onClick={handleShare}
          className={buttonClass({ variant: "secondary", className: "w-full max-w-60" })}
        >
          <ShareIcon width={18} height={18} />
          <span>Chia sẻ / Lưu vào Ảnh</span>
        </button>
      )}
      <button
        type="button"
        data-save-qr-download
        disabled={busy}
        onClick={handleDownload}
        className={
          supportsFileShare
            ? "inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm link"
            : "inline-flex min-h-11 cursor-pointer items-center gap-2 link"
        }
      >
        <DownloadIcon width={supportsFileShare ? 18 : 20} height={supportsFileShare ? 18 : 20} />
        <span>Lưu ảnh QR</span>
      </button>
      {failed && (
        <p role="alert" className="mt-1 text-sm text-danger">
          Không lưu được ảnh. Hãy chụp màn hình mã QR.
        </p>
      )}
    </div>
  )
}
