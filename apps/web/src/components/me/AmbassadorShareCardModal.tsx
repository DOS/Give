"use client"

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, DownloadIcon, MessageIcon, ShareIcon } from "@/components/ui/icons"
import { ModalDialog } from "@/components/ui/ModalDialog"
import {
  buildAmbassadorShareCardModel,
  renderAmbassadorShareCardCanvas,
  type AmbassadorShareCardInput,
} from "@/lib/ambassador-share-card"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { shareOrDownloadCanvasPng, waitForCanvasFonts } from "@/lib/canvas-cards"
import { getCanShareImageFilesSnapshot, getServerCanShareSnapshot, subscribeCanShareNoop } from "@/lib/client-download"

const noSubscribe = () => () => {}

type CaptionChannel = "zalo" | "facebook"

export interface AmbassadorShareCardModalProps {
  /** Personal ambassador link details (zero PII: display_name & net matched totals only). */
  readonly input: AmbassadorShareCardInput
  readonly open: boolean
  readonly onClose: () => void
  readonly returnFocusRef: RefObject<HTMLElement | null>
}

/**
 * Lazy-loaded personal QR + 1080x1080 PNG Story Card & Zalo/Facebook caption
 * modal for ambassadors on `/quan-ly` and `/quan-ly/dai-su` (Give v123C, #1637).
 *
 * Security & privacy invariants:
 * - Zero DB calls, zero network uploads, 0 VND AI Gateway spend (Canvas 2D).
 * - Zero-custody: QR encodes strictly `/chien-dich/[slug]?ref=<code>`.
 * - Decree 13 zero-PII: scrubbed `display_name`, `matched_count`, and
 *   `matched_total_vnd` only (no phone/email/`GV...` codes).
 * - Zero U+2014 em-dashes and semantic design tokens only.
 */
export function AmbassadorShareCardModal({ input, open, onClose, returnFocusRef }: AmbassadorShareCardModalProps) {
  const [status, setStatus] = useState<string | null>(null)
  const [copiedChannel, setCopiedChannel] = useState<CaptionChannel | null>(null)
  const [busy, setBusy] = useState(false)

  const titleId = useId()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const openSessionRef = useRef(0)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!open) {
      openSessionRef.current += 1
    }
  }, [open])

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

  const resolvedOrigin = resolveDisplayOrigin(input.origin ?? undefined, browserOrigin)
  const model = useMemo(
    () =>
      buildAmbassadorShareCardModel({
        ...input,
        origin: resolvedOrigin,
      }),
    [input, resolvedOrigin]
  )

  useEffect(() => {
    if (!open || !model || !canvasRef.current) return
    let cancelled = false
    renderAmbassadorShareCardCanvas(canvasRef.current, model)
    void waitForCanvasFonts().then(() => {
      if (!cancelled && canvasRef.current) {
        renderAmbassadorShareCardCanvas(canvasRef.current, model)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, model])

  const handleClose = () => {
    openSessionRef.current += 1
    setStatus(null)
    setCopiedChannel(null)
    onClose()
  }

  const handleExport = async (preferShare: boolean) => {
    if (!model || !canvasRef.current || busyRef.current) return
    const sessionId = openSessionRef.current
    busyRef.current = true
    setBusy(true)
    setStatus(null)
    try {
      await waitForCanvasFonts()
      if (!mountedRef.current || !canvasRef.current || sessionId !== openSessionRef.current) return
      const rendered = renderAmbassadorShareCardCanvas(canvasRef.current, model)
      if (!rendered) {
        setStatus("Không tạo được ảnh PNG trên trình duyệt này. Bạn vẫn có thể chép caption chia sẻ.")
        return
      }
      const outcome = await shareOrDownloadCanvasPng(canvasRef.current, {
        filename: model.filename,
        title: model.campaignTitle,
        text: model.captions.zalo,
        preferShare,
      })
      if (!mountedRef.current || sessionId !== openSessionRef.current) return
      if (outcome === "shared") {
        setStatus("Đã mở bảng chia sẻ thẻ ảnh PNG 1080×1080.")
      } else if (outcome === "downloaded") {
        setStatus(`Đã tải thẻ ảnh PNG 1080×1080 (${model.filename}).`)
      } else if (outcome === null) {
        setStatus("Không xuất được tệp ảnh PNG. Hãy thử lại trên trình duyệt khác.")
      }
    } catch {
      if (mountedRef.current && sessionId === openSessionRef.current) {
        setStatus("Không tạo được ảnh PNG. Hãy thử lại trên trình duyệt khác.")
      }
    } finally {
      busyRef.current = false
      if (mountedRef.current) {
        setBusy(false)
      }
    }
  }

  const handleCopyCaption = async (channel: CaptionChannel, text: string) => {
    const sessionId = openSessionRef.current
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
    try {
      await navigator.clipboard.writeText(text)
      if (!mountedRef.current || sessionId !== openSessionRef.current) return
      setCopiedChannel(channel)
      setStatus(channel === "zalo" ? "Đã sao chép caption Zalo." : "Đã sao chép caption Facebook.")
    } catch {
      if (!mountedRef.current || sessionId !== openSessionRef.current) return
      setCopiedChannel(null)
      setStatus("Không sao chép được tự động. Hãy chọn và chép nội dung bên dưới.")
    }
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null
      if (mountedRef.current && sessionId === openSessionRef.current) setCopiedChannel(null)
    }, 3000)
  }

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
      titleId={titleId}
      title="QR & Thẻ ảnh chia sẻ đại sứ"
      returnFocusRef={returnFocusRef}
    >
      {!model ? (
        <p className="mt-3 rounded-md bg-surface p-4 text-sm text-muted">
          Thẻ ảnh QR chỉ khả dụng cho chiến dịch công khai có mã liên kết hợp lệ.
        </p>
      ) : (
        <div className="mt-2 space-y-4">
          <p className="text-sm text-muted">
            Mã QR dẫn thẳng tới trang chiến dịch kèm liên kết đại sứ của bạn (không gắn QR chuyển khoản ngân hàng hay số
            tài khoản). Ảnh tạo cục bộ trên trình duyệt.
          </p>

          <div className="flex justify-center rounded-md bg-surface p-3 sm:p-4">
            <canvas
              ref={canvasRef}
              aria-label={`Xem trước thẻ ảnh QR 1080×1080 của đại sứ ${model.displayName} cho chiến dịch ${model.campaignTitle}`}
              className="max-h-[340px] w-auto max-w-full rounded border border-border bg-bg"
            />
          </div>

          <div className="space-y-2">
            {supportsFileShare && (
              <button
                type="button"
                data-ambassador-card-share=""
                disabled={busy}
                aria-busy={busy}
                onClick={() => void handleExport(true)}
                className={buttonClass({ variant: "primary", full: true, className: "min-h-11" })}
              >
                <ShareIcon />
                <span>{busy ? "Đang tạo ảnh…" : "Chia sẻ / Lưu ảnh (1080×1080)"}</span>
              </button>
            )}
            <button
              type="button"
              data-ambassador-card-download=""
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
              <span>{!supportsFileShare && busy ? "Đang tạo ảnh…" : "Tải ảnh PNG (1080×1080)"}</span>
            </button>
          </div>

          <div className="space-y-3 border-t border-border pt-4">
            <p className="text-sm font-medium text-fg">Caption sẵn sàng đăng Zalo / Facebook</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                data-ambassador-copy-caption="zalo"
                onClick={() => void handleCopyCaption("zalo", model.captions.zalo)}
                className={buttonClass({ variant: "secondary", size: "sm", full: true, className: "min-h-11" })}
              >
                {copiedChannel === "zalo" ? <CheckIcon /> : <MessageIcon />}
                <span>{copiedChannel === "zalo" ? "Đã chép caption Zalo" : "Chép caption Zalo"}</span>
              </button>
              <button
                type="button"
                data-ambassador-copy-caption="facebook"
                onClick={() => void handleCopyCaption("facebook", model.captions.facebook)}
                className={buttonClass({ variant: "secondary", size: "sm", full: true, className: "min-h-11" })}
              >
                {copiedChannel === "facebook" ? <CheckIcon /> : <ShareIcon />}
                <span>{copiedChannel === "facebook" ? "Đã chép caption Facebook" : "Chép caption Facebook"}</span>
              </button>
            </div>

            <details className="rounded-md bg-surface px-3 py-1 text-sm">
              <summary className="min-h-11 cursor-pointer rounded py-3 font-medium text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                Xem trước nội dung caption
              </summary>
              <div className="mt-2 space-y-3 pb-2">
                <div className="space-y-1">
                  <p className="font-medium text-fg">Zalo</p>
                  <pre className="overflow-x-auto rounded bg-bg p-3 font-sans text-sm whitespace-pre-wrap text-fg">
                    {model.captions.zalo}
                  </pre>
                </div>
                <div className="space-y-1">
                  <p className="font-medium text-fg">Facebook</p>
                  <pre className="overflow-x-auto rounded bg-bg p-3 font-sans text-sm whitespace-pre-wrap text-fg">
                    {model.captions.facebook}
                  </pre>
                </div>
              </div>
            </details>
          </div>

          <p className="min-h-5 text-center text-sm text-muted" role="status" aria-live="polite" aria-atomic="true">
            {status}
          </p>
        </div>
      )}
    </ModalDialog>
  )
}
