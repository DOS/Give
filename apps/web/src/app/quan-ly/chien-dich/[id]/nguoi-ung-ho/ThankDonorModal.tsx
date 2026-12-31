"use client"

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react"

import { CopyButton } from "@/components/CopyButton"
import { buttonClass } from "@/components/ui/Button"
import { DownloadIcon, ShareIcon } from "@/components/ui/icons"
import { ModalDialog } from "@/components/ui/ModalDialog"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { shareOrDownloadCanvasPng, waitForCanvasFonts } from "@/lib/canvas-cards"
import { getCanShareImageFilesSnapshot, getServerCanShareSnapshot, subscribeCanShareNoop } from "@/lib/client-download"
import {
  buildOrganizerThankDonorModel,
  ORGANIZER_THANK_DONOR_COPY_LABEL,
  ORGANIZER_THANK_DONOR_TOAST_LABEL,
  renderOrganizerThankDonorCanvas,
  type OrganizerThankDonorInput,
} from "@/lib/organizer-thank-donor"

const noSubscribe = () => () => {}

export interface ThankDonorModalProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly input: OrganizerThankDonorInput
  readonly returnFocusRef: RefObject<HTMLButtonElement | null>
}

/**
 * Lazy-loaded modal body for the organizer 1-tap "Cảm ơn người ủng hộ"
 * 1080x1080 PNG card & Zalo/Facebook caption (Give v123D, DOS/Give#1638).
 *
 * Isolates Canvas 2D rendering out of the initial `/quan-ly/chien-dich/[id]/nguoi-ung-ho`
 * bundle via `next/dynamic({ ssr: false })`.
 * Strictly zero `GV...` reference codes, zero PII, zero U+2014 em-dashes, and
 * 0 VND AI Gateway spend.
 */
export function ThankDonorModal({ open, onClose, input, returnFocusRef }: ThankDonorModalProps) {
  const [hideAmount, setHideAmount] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const titleId = useId()
  const toggleId = useId()
  const captionId = useId()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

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
  const displayOrigin = resolveDisplayOrigin(input.origin ?? undefined, browserOrigin)
  const model = useMemo(
    () => buildOrganizerThankDonorModel({ ...input, origin: displayOrigin }, { hideAmount }),
    [input, displayOrigin, hideAmount]
  )
  const modelRef = useRef(model)
  useEffect(() => {
    modelRef.current = model
  }, [model])

  useEffect(() => {
    if (!open || !canvasRef.current) return
    let cancelled = false
    renderOrganizerThankDonorCanvas(canvasRef.current, model)
    void waitForCanvasFonts().then(() => {
      if (!cancelled && canvasRef.current) {
        renderOrganizerThankDonorCanvas(canvasRef.current, model)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, model])

  const handleClose = () => {
    setStatus(null)
    onClose()
  }

  const handleExport = async (preferShare: boolean) => {
    if (!canvasRef.current || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setStatus(null)
    try {
      await waitForCanvasFonts()
      if (!mountedRef.current || !canvasRef.current) return
      const activeModel = modelRef.current
      const rendered = renderOrganizerThankDonorCanvas(canvasRef.current, activeModel)
      if (!rendered) {
        setStatus("Trình duyệt không hỗ trợ tạo ảnh PNG lúc này. Bạn có thể chép lời cảm ơn.")
        return
      }
      const outcome = await shareOrDownloadCanvasPng(canvasRef.current, {
        filename: activeModel.filename,
        title: `${activeModel.headline} - ${activeModel.campaignTitle}`,
        preferShare,
      })
      if (!mountedRef.current) return
      if (outcome === null) {
        setStatus("Không tạo được ảnh PNG. Hãy thử lại trên trình duyệt khác.")
      } else if (outcome === "shared") {
        setStatus("Đã mở bảng chia sẻ thẻ cảm ơn PNG (1080×1080).")
      } else if (outcome === "downloaded") {
        setStatus(`Đã tải thẻ cảm ơn PNG (${activeModel.filename}).`)
      }
    } catch {
      if (mountedRef.current) {
        setStatus("Không tạo được ảnh PNG. Hãy thử lại trên trình duyệt khác.")
      }
    } finally {
      busyRef.current = false
      if (mountedRef.current) {
        setBusy(false)
      }
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
      titleId={titleId}
      title="Thẻ cảm ơn người ủng hộ"
      returnFocusRef={returnFocusRef}
    >
      <p className="mt-2 text-sm text-muted">
        Tạo ảnh cảm ơn 1080×1080 và lời nhắn gửi Zalo hoặc Facebook. Thẻ không chứa mã giao dịch GV, số tài khoản, số
        điện thoại hay email.
      </p>

      <label
        htmlFor={toggleId}
        className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 rounded bg-surface px-3 py-2 text-sm font-medium text-fg"
      >
        <input
          id={toggleId}
          type="checkbox"
          data-thank-donor-hide-amount=""
          disabled={busy}
          checked={hideAmount}
          onChange={(event) => {
            setHideAmount(event.target.checked)
            setStatus(null)
          }}
          className="size-4 shrink-0 rounded border border-border accent-primary"
        />
        <span>Ẩn số tiền trên thẻ &amp; caption</span>
      </label>

      <div className="mt-4 flex justify-center rounded-md bg-surface p-4">
        <canvas
          ref={canvasRef}
          role="img"
          data-thank-donor-canvas=""
          aria-label={`Xem trước thẻ cảm ơn người ủng hộ cho chiến dịch ${model.campaignTitle}`}
          className="max-h-[300px] w-auto max-w-full rounded border border-border bg-bg"
        />
      </div>

      <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted">Tên hiển thị</dt>
          <dd data-thank-donor-name="" className="min-w-0 truncate font-medium text-fg">
            {model.donorName}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-muted">Số tiền trên thẻ</dt>
          <dd data-thank-donor-amount="" className="font-semibold text-fg tabular-nums">
            {model.amountText ?? model.hiddenAmountNote}
          </dd>
        </div>
        {model.dateText && (
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted">{model.dateLabel}</dt>
            <dd className="font-medium text-fg tabular-nums">{model.dateText}</dd>
          </div>
        )}
      </dl>

      <div className="mt-4 space-y-2">
        <label htmlFor={captionId} className="block text-sm font-medium text-fg">
          Lời cảm ơn mẫu (Zalo / Facebook)
        </label>
        <textarea
          id={captionId}
          readOnly
          rows={4}
          data-thank-donor-caption=""
          value={model.caption}
          className="w-full rounded border border-border bg-surface px-3 py-2 text-sm text-fg"
        />
        <CopyButton
          value={model.caption}
          label={ORGANIZER_THANK_DONOR_COPY_LABEL}
          name="lời cảm ơn người ủng hộ"
          toastLabel={ORGANIZER_THANK_DONOR_TOAST_LABEL}
          data-share-action="organizer-thank-donor-caption"
          className="min-h-11 w-full justify-center"
        />
      </div>

      <div className="mt-4 space-y-2">
        {supportsFileShare && (
          <button
            type="button"
            data-thank-donor-share=""
            disabled={busy}
            aria-busy={busy}
            onClick={() => void handleExport(true)}
            className={buttonClass({ variant: "primary", full: true, className: "min-h-11" })}
          >
            <ShareIcon />
            {busy ? "Đang tạo ảnh…" : "Chia sẻ / Lưu ảnh PNG"}
          </button>
        )}
        <button
          type="button"
          data-thank-donor-download=""
          disabled={busy}
          aria-busy={busy}
          onClick={() => void handleExport(false)}
          className={buttonClass({
            variant: supportsFileShare ? "secondary" : "primary",
            full: true,
            className: "min-h-11",
          })}
        >
          <DownloadIcon />
          {!supportsFileShare && busy ? "Đang tạo ảnh…" : "Tải ảnh PNG (1080×1080)"}
        </button>
        <p role="status" aria-live="polite" aria-atomic="true" className="min-h-5 text-center text-sm text-muted">
          {status}
        </p>
      </div>
    </ModalDialog>
  )
}
