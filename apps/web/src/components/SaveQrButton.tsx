"use client"

import { useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon, ShareIcon } from "@/components/ui/icons"
import {
  canShareImageFiles,
  createShareableFile,
  getCanShareImageFilesSnapshot,
  getServerCanShareSnapshot,
  isShareAbortError,
  sanitizePngFilename,
  shareOrDownloadFile,
  subscribeCanShareNoop,
  triggerBlobDownload,
  type ShareCapableNavigator,
} from "@/lib/client-download"

const QR_EXPORT_SIZE = 720

export { isShareAbortError, sanitizePngFilename }

/** Wraps a PNG `Blob` into a shareable `File` with `image/png` MIME type. */
export function createQrPngFile(blob: Blob, filename: string): File {
  return createShareableFile(blob, sanitizePngFilename(filename), "image/png")
}

/**
 * Checks whether the current browser supports Web Share Level 2 PNG file sharing
 * (`navigator.canShare({ files: [pngFile] })` + `navigator.share`), enabling
 * 1-tap "Lưu hình ảnh" / banking app import on iOS Safari, Android Chrome, and Zalo.
 */
export function canSharePngFiles(nav: ShareCapableNavigator | undefined, filename = "give-vietqr.png"): boolean {
  return canShareImageFiles(nav, filename, "image/png")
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

/**
 * Saves or shares the VietQR code as a 720×720 white-background PNG, which a
 * phone can keep in its photo gallery and a banking app can import (DOS/Give#796, #808).
 *
 * - When Web Share Level 2 file sharing (`navigator.canShare({ files })`) is
 *   supported, exposes 1-tap `"Chia sẻ / Lưu vào Ảnh"` alongside direct PNG
 *   download (`"Lưu ảnh QR"`), silently ignoring `AbortError` on cancel and
 *   falling back to Firefox-safe PNG download on non-abort share failures.
 * - On desktop and browsers without file sharing (plus SSR), renders direct
 *   Firefox-safe PNG download (`"Lưu ảnh QR"`).
 */
export function SaveQrButton({ svg, filename }: { svg: string; filename: string }) {
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  const supportsFileShare = useSyncExternalStore(
    subscribeCanShareNoop,
    getCanShareImageFilesSnapshot,
    getServerCanShareSnapshot
  )

  const handleDownload = async () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      const blob = await renderSvgToPngBlob(svg)
      triggerBlobDownload(blob, sanitizePngFilename(filename))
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
      await shareOrDownloadFile(blob, { filename: sanitizePngFilename(filename), preferShare: true })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={
        supportsFileShare
          ? "mt-3 flex flex-col items-center gap-1 print:hidden"
          : "mt-2 flex flex-col items-center print:hidden"
      }
    >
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
