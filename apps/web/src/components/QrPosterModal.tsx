"use client"

import clsx from "clsx"
import Link from "next/link"
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react"

import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon, PrinterIcon, ShareIcon } from "@/components/ui/icons"
import { ModalDialog } from "@/components/ui/ModalDialog"
import { trackShareClick } from "@/lib/analytics-client"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { campaignPosterHref } from "@/lib/campaign-poster"
import { renderPosterCanvas, shareOrDownloadCanvasPng, waitForCanvasFonts } from "@/lib/canvas-cards"
import { getCanShareImageFilesSnapshot, getServerCanShareSnapshot, subscribeCanShareNoop } from "@/lib/client-download"
import { POSTER_DIMENSIONS, type CampaignPosterData, type PosterFormat } from "@/lib/viral-sharing"

const noSubscribe = () => () => {}

export interface QrPosterModalProps {
  data: CampaignPosterData
  open: boolean
  onClose: () => void
  returnFocusRef: RefObject<HTMLElement | null>
}

/**
 * Heavy QR poster preview + 2D Canvas PNG generator modal (DOS/Give#313, code-split
 * in DOS/Give#786 so visitors who only read or donate do not download `canvas-cards`,
 * `viral-sharing`/`uqr`, or Radix `ModalDialog` upfront).
 */
export function QrPosterModal({ data, open, onClose, returnFocusRef }: QrPosterModalProps) {
  const [format, setFormat] = useState<PosterFormat>("story")
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const titleId = useId()
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )
  const supportsFileShare = useSyncExternalStore(
    subscribeCanShareNoop,
    getCanShareImageFilesSnapshot,
    getServerCanShareSnapshot
  )
  const displayOrigin = resolveDisplayOrigin(data.origin, browserOrigin)
  const resolvedData = useMemo(() => ({ ...data, origin: displayOrigin }), [data, displayOrigin])
  const campaignUrl = `${displayOrigin ?? ""}${data.path}`

  useEffect(() => {
    if (!open || !canvasRef.current) return
    let cancelled = false
    renderPosterCanvas(canvasRef.current, resolvedData, format, campaignUrl)
    void waitForCanvasFonts().then(() => {
      if (!cancelled && canvasRef.current) {
        renderPosterCanvas(canvasRef.current, resolvedData, format, campaignUrl)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, resolvedData, format, campaignUrl])

  const handleClose = () => {
    setStatus(null)
    onClose()
  }

  const handleExport = async (preferShare: boolean) => {
    if (!canvasRef.current || busy) return
    setBusy(true)
    setStatus(null)
    try {
      await waitForCanvasFonts()
      if (!canvasRef.current) return
      renderPosterCanvas(canvasRef.current, resolvedData, format, campaignUrl)
      const filename = `give-poster-${data.slug}-${format}.png`
      const outcome = await shareOrDownloadCanvasPng(canvasRef.current, { filename, title: data.title, preferShare })
      if (outcome === null) {
        setStatus("Không tạo được ảnh PNG. Hãy thử lại trên trình duyệt khác.")
      } else if (outcome === "shared") {
        trackShareClick(data.campaignId)
        setStatus("Đã chia sẻ poster PNG.")
      } else if (outcome === "downloaded") {
        trackShareClick(data.campaignId)
        setStatus("Đã tải poster PNG.")
      }
    } catch {
      setStatus("Không tạo được ảnh PNG. Hãy thử lại trên trình duyệt khác.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
      titleId={titleId}
      title="Tải poster QR"
      returnFocusRef={returnFocusRef}
    >
      <p className="mt-2 text-sm text-muted">
        {data.vietQr
          ? `Poster gồm mã QR trang chiến dịch và mã VietQR (${data.vietQr.bankName} · ${data.vietQr.maskedAccount}).`
          : "Poster chỉ gắn mã QR dẫn tới trang chiến dịch (không gắn mã chuyển khoản)."}
      </p>

      {/* Format segmented control (DESIGN.md 6) */}
      <div role="group" aria-label="Khổ ảnh poster" className="mt-4 grid grid-cols-2 gap-1 rounded bg-surface p-1">
        {(["story", "square"] as const).map((option) => {
          const active = format === option
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setFormat(option)
                setStatus(null)
              }}
              className={clsx(
                "min-h-11 rounded px-3 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                active ? "border border-border bg-raised text-fg" : "text-muted hover:text-fg"
              )}
            >
              {POSTER_DIMENSIONS[option].label}
            </button>
          )
        })}
      </div>

      <div className="mt-4 flex justify-center rounded-md bg-surface p-4">
        <canvas
          ref={canvasRef}
          aria-label={`Xem trước poster QR khổ ${POSTER_DIMENSIONS[format].label} cho chiến dịch ${data.title}`}
          className={clsx(
            "max-w-full rounded border border-border bg-bg",
            format === "story" ? "max-h-[420px] w-auto" : "max-h-[360px] w-auto"
          )}
        />
      </div>

      <div className="mt-4 space-y-2">
        <Link
          href={campaignPosterHref(data.slug)}
          className={buttonClass({ variant: "secondary", full: true, className: "min-h-11" })}
        >
          <PrinterIcon />
          Mở bản in A4 sự kiện
        </Link>
        {supportsFileShare && (
          <button
            type="button"
            data-poster-share
            disabled={busy}
            onClick={() => void handleExport(true)}
            className={buttonClass({ variant: "primary", full: true, className: "min-h-11" })}
          >
            <ShareIcon />
            {busy ? "Đang tạo ảnh…" : format === "story" ? "Chia sẻ / Lưu ảnh (9:16)" : "Chia sẻ / Lưu ảnh (1:1)"}
          </button>
        )}
        <button
          type="button"
          data-poster-download
          disabled={busy}
          onClick={() => void handleExport(false)}
          className={buttonClass({
            variant: supportsFileShare ? "secondary" : "primary",
            full: true,
            className: "min-h-11",
          })}
        >
          <DownloadIcon />
          {!supportsFileShare && busy
            ? "Đang tạo ảnh…"
            : format === "story"
              ? "Tải ảnh PNG (9:16)"
              : "Tải ảnh PNG (1:1)"}
        </button>
        <p className="min-h-5 text-center text-sm text-muted" aria-live="polite">
          {status}
        </p>
      </div>
    </ModalDialog>
  )
}
