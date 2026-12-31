"use client"

import { Component, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { Button } from "@/components/ui/Button"
import { Checkbox } from "@/components/ui/Checkbox"
import { DownloadIcon, ImageIcon, ShareIcon } from "@/components/ui/icons"
import { ModalDialog } from "@/components/ui/ModalDialog"
import { toast } from "@/components/ui/Toast"
import {
  getCanShareImageFilesSnapshot,
  getServerCanShareSnapshot,
  shareOrDownloadFile,
  subscribeCanShareNoop,
} from "@/lib/client-download"
import type { DonationReceiptModel } from "@/lib/donation-receipt"
import type { ReceiptCardInput, ReceiptCardModel } from "@/lib/receipt-card-canvas"
import { cn } from "@/lib/utils"

export const RECEIPT_CARD_BUTTON_LABEL = "Tải ảnh biên nhận đối soát"
export const RECEIPT_CARD_MODAL_TITLE = "Ảnh biên nhận đối soát (1080×1080)"
export const RECEIPT_CARD_INCLUDE_CODE_LABEL = "Hiển thị mã đối chiếu GV… trên ảnh (tùy chọn)"

type LoadedReceiptModules = {
  buildReceiptCardModel: typeof import("@/lib/receipt-card-canvas").buildReceiptCardModel
  renderReceiptCardCanvas: typeof import("@/lib/receipt-card-canvas").renderReceiptCardCanvas
  canvasToPngBlob: typeof import("@/lib/canvas-cards").canvasToPngBlob
  waitForCanvasFonts: typeof import("@/lib/canvas-cards").waitForCanvasFonts
}

export class ReceiptCardErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-receipt-card-error=""
          className="mt-2 rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          Công cụ tạo ảnh tạm thời chưa tải được. Bạn vẫn có thể in hoặc lưu PDF trên trang.
        </div>
      )
    }
    return this.props.children
  }
}

export interface ReceiptCardExportButtonProps {
  readonly receipt: DonationReceiptModel
  /** Public `/chien-dich/<slug>/sao-ke` QR URL only (reusing `safeStatement?.qrUrl`). */
  readonly qrUrl?: string | null
  readonly className?: string
}

/**
 * 1-tap "Tải ảnh biên nhận đối soát" 1080x1080 PNG card button and modal for
 * `/(public)/donations/[code]` (`VerifiedReceiptCard`, Give v124D, DOS/Give#1650).
 *
 * - Strictly lazy-loads Canvas 2D and QR modules via dynamic `import()` ONLY
 *   when the donor clicks the button (zero preloads, zero bytes in initial JS).
 * - Wraps the modal in a local `ReceiptCardErrorBoundary`.
 * - Enforces Decree 13 zero-PII: never passes donor name/display label, bank
 *   account number, or transfer narrative to the canvas model.
 * - Masks `GV...` reference code by default; optional in-memory toggle resets
 *   to `false` on close and is never persisted to storage, cookies, or URLs.
 * - Secondary `min-h-11` button with `print:hidden` so "In / Lưu biên nhận PDF"
 *   remains the sole primary CTA on the receipt card.
 */
export function ReceiptCardExportButton({ receipt, qrUrl = null, className }: ReceiptCardExportButtonProps) {
  const [open, setOpen] = useState(false)
  const [hasOpened, setHasOpened] = useState(false)
  const [includeReferenceCode, setIncludeReferenceCode] = useState(false)
  const [modules, setModules] = useState<LoadedReceiptModules | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [exportMode, setExportMode] = useState<"share" | "download" | null>(null)
  const [statusMessage, setStatusMessage] = useState("")
  const isExporting = exportMode !== null

  const titleId = useId()
  const toggleId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const sessionRef = useRef(0)

  const supportsFileShare = useSyncExternalStore(
    subscribeCanShareNoop,
    getCanShareImageFilesSnapshot,
    getServerCanShareSnapshot
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Strictly whitelisted Decree 13-safe input (never spreads `receipt`, never passes donor PII).
  const cardInput = useMemo<ReceiptCardInput>(
    () => ({
      receivedAmount: receipt.receivedAmount,
      referenceCode: receipt.referenceCode,
      campaignTitle: receipt.campaignTitle,
      campaignTypeLabel: receipt.campaignTypeLabel,
      organizerName: receipt.organizerName,
      organizerVerified: receipt.organizerVerified,
      planPeriodLabel: receipt.planPeriodLabel,
      createdAtText: receipt.createdAtText,
      issuedAtText: receipt.issuedAtText,
      statementQrUrl: qrUrl,
      disclaimer: receipt.disclaimer,
      footerNote: receipt.footerNote,
    }),
    [
      receipt.receivedAmount,
      receipt.referenceCode,
      receipt.campaignTitle,
      receipt.campaignTypeLabel,
      receipt.organizerName,
      receipt.organizerVerified,
      receipt.planPeriodLabel,
      receipt.createdAtText,
      receipt.issuedAtText,
      receipt.disclaimer,
      receipt.footerNote,
      qrUrl,
    ]
  )

  const { model, buildError } = useMemo<{ model: ReceiptCardModel | null; buildError: boolean }>(() => {
    if (!modules) return { model: null, buildError: false }
    try {
      return { model: modules.buildReceiptCardModel(cardInput, { includeReferenceCode }), buildError: false }
    } catch {
      return { model: null, buildError: true }
    }
  }, [modules, cardInput, includeReferenceCode])

  const effectiveLoadError = loadError || buildError

  async function ensureModulesLoaded(): Promise<LoadedReceiptModules | null> {
    if (modules) return modules
    try {
      const [canvasMod, receiptCanvasMod] = await Promise.all([
        import("@/lib/canvas-cards"),
        import("@/lib/receipt-card-canvas"),
      ])
      const loaded: LoadedReceiptModules = {
        buildReceiptCardModel: receiptCanvasMod.buildReceiptCardModel,
        renderReceiptCardCanvas: receiptCanvasMod.renderReceiptCardCanvas,
        canvasToPngBlob: canvasMod.canvasToPngBlob,
        waitForCanvasFonts: canvasMod.waitForCanvasFonts,
      }
      if (mountedRef.current) {
        setModules(loaded)
        setLoadError(false)
      }
      return loaded
    } catch {
      if (mountedRef.current) {
        setLoadError(true)
        setStatusMessage("Không tải được công cụ tạo ảnh biên nhận lúc này.")
      }
      return null
    }
  }

  function handleOpen() {
    sessionRef.current += 1
    setHasOpened(true)
    setOpen(true)
    setIncludeReferenceCode(false)
    setStatusMessage("")
    setLoadError(false)
    void ensureModulesLoaded()
  }

  function handleClose() {
    sessionRef.current += 1
    busyRef.current = false
    setExportMode(null)
    setOpen(false)
    setIncludeReferenceCode(false)
    setStatusMessage("")
  }

  useEffect(() => {
    if (!open || !modules || !model || !canvasRef.current) return
    let cancelled = false
    const draw = () => {
      if (cancelled || !canvasRef.current) return
      try {
        modules.renderReceiptCardCanvas(canvasRef.current, model)
      } catch {
        if (!cancelled && mountedRef.current) setLoadError(true)
      }
    }
    draw()
    void modules.waitForCanvasFonts().then(() => {
      if (!cancelled && canvasRef.current && typeof document !== "undefined") {
        draw()
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, modules, model])

  function reportExportFailure() {
    setStatusMessage("Không tạo được ảnh biên nhận PNG lúc này. Bạn có thể thử lại hoặc in / lưu PDF.")
    toast({ title: "Không tạo được ảnh biên nhận PNG lúc này", tone: "danger" })
  }

  async function handleExport(preferShare: boolean) {
    if (busyRef.current) return
    if (typeof document === "undefined") {
      setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo ảnh biên nhận PNG.")
      return
    }

    const session = sessionRef.current
    const isStale = () => !mountedRef.current || sessionRef.current !== session

    busyRef.current = true
    setExportMode(preferShare ? "share" : "download")
    setStatusMessage("")

    try {
      const loaded = await ensureModulesLoaded()
      if (isStale()) return
      if (!loaded) {
        reportExportFailure()
        return
      }

      await loaded.waitForCanvasFonts()
      if (isStale()) return

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo ảnh biên nhận PNG.")
        return
      }

      const freshModel = loaded.buildReceiptCardModel(cardInput, { includeReferenceCode })
      if (!freshModel) {
        reportExportFailure()
        return
      }

      const exportCanvas = document.createElement("canvas")
      const rendered = loaded.renderReceiptCardCanvas(exportCanvas, freshModel)
      if (!rendered) {
        reportExportFailure()
        return
      }

      const blob = await loaded.canvasToPngBlob(exportCanvas)
      if (isStale()) return
      if (!blob) {
        reportExportFailure()
        return
      }

      const outcome = await shareOrDownloadFile(blob, {
        filename: freshModel.filename,
        title: freshModel.title,
        preferShare,
      })
      if (isStale()) return

      if (outcome === "shared") {
        setStatusMessage(`Đã mở bảng chia sẻ ảnh biên nhận PNG 1080×1080 (${freshModel.filename}).`)
        toast({ title: "Đã mở bảng chia sẻ ảnh biên nhận PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        setStatusMessage(`Đã tải ảnh biên nhận PNG 1080×1080 (${freshModel.filename}).`)
        toast({ title: "Đã tải ảnh biên nhận đối soát PNG", tone: "success" })
      }
    } catch {
      if (!isStale()) reportExportFailure()
    } finally {
      if (sessionRef.current === session) {
        busyRef.current = false
        if (mountedRef.current) setExportMode(null)
      }
    }
  }

  return (
    <span className={cn("inline-flex items-center print:hidden", className)}>
      <Button
        ref={triggerRef}
        variant="secondary"
        size="md"
        onClick={handleOpen}
        data-export-receipt-card=""
        className="min-h-11 print:hidden [&_svg]:shrink-0"
      >
        <ImageIcon width={20} height={20} />
        <span>{RECEIPT_CARD_BUTTON_LABEL}</span>
      </Button>

      {hasOpened && (
        <ReceiptCardErrorBoundary>
          <ModalDialog
            open={open}
            onClose={handleClose}
            titleId={titleId}
            title={RECEIPT_CARD_MODAL_TITLE}
            returnFocusRef={triggerRef}
          >
            <p className="mt-2 text-sm text-muted">
              Ảnh PNG 1080×1080 được tạo trực tiếp trên trình duyệt, không gửi dữ liệu ra máy chủ. Mặc định ẩn tên người
              ủng hộ, số tài khoản, nội dung chuyển khoản và mã đối chiếu GV….
            </p>

            <label
              htmlFor={toggleId}
              className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-fg"
            >
              <Checkbox
                id={toggleId}
                checked={includeReferenceCode}
                disabled={isExporting}
                onCheckedChange={(checked) => {
                  setIncludeReferenceCode(checked === true)
                  setStatusMessage("")
                }}
              />
              <span>{RECEIPT_CARD_INCLUDE_CODE_LABEL}</span>
            </label>

            {includeReferenceCode && (
              <p className="mt-2 text-sm text-muted" data-receipt-code-warning="">
                Khi hiện mã đối chiếu đầy đủ, người xem ảnh có thể tìm dòng tương ứng trên sao kê công khai.
              </p>
            )}

            <div className="mt-4 flex min-h-[260px] items-center justify-center rounded-md border border-border bg-surface p-3">
              {effectiveLoadError ? (
                <p role="alert" className="text-center text-sm text-danger">
                  Không tải được khung tạo ảnh lúc này. Bạn có thể đóng hộp thoại và thử lại.
                </p>
              ) : model ? (
                <canvas
                  ref={canvasRef}
                  role="img"
                  aria-label={`Xem trước ảnh biên nhận đối soát cho chiến dịch ${model.campaignTitle}`}
                  data-receipt-card-canvas=""
                  className="max-h-[320px] w-auto max-w-full rounded border border-border bg-bg"
                />
              ) : (
                <p className="text-sm text-muted">Đang tải khung tạo ảnh…</p>
              )}
            </div>

            {model && (
              <dl className="mt-4 space-y-2 border-t border-border pt-3 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted">Số tiền trên ảnh</dt>
                  <dd className="font-semibold text-fg tabular-nums">{model.amountText}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted">Mã đối chiếu trên ảnh</dt>
                  <dd className="font-mono text-fg" data-receipt-card-code-preview="">
                    {model.referenceCodeDisplay}
                  </dd>
                </div>
              </dl>
            )}

            <div className="mt-4 space-y-2">
              {supportsFileShare && (
                <Button
                  variant="primary"
                  size="md"
                  disabled={isExporting || !model}
                  aria-busy={exportMode === "share"}
                  data-receipt-card-share=""
                  onClick={() => void handleExport(true)}
                  className="min-h-11 w-full"
                >
                  <ShareIcon width={20} height={20} />
                  <span>{exportMode === "share" ? "Đang tạo ảnh…" : "Chia sẻ / Lưu ảnh"}</span>
                </Button>
              )}
              <Button
                variant={supportsFileShare ? "secondary" : "primary"}
                size="md"
                disabled={isExporting || !model}
                aria-busy={exportMode === "download"}
                data-receipt-card-download=""
                onClick={() => void handleExport(false)}
                className="min-h-11 w-full"
              >
                <DownloadIcon width={20} height={20} />
                <span>{exportMode === "download" ? "Đang tạo ảnh…" : "Tải ảnh PNG (1080×1080)"}</span>
              </Button>
              <p
                className="min-h-5 text-center text-sm text-muted"
                role="status"
                aria-live="polite"
                aria-atomic="true"
                data-receipt-card-status=""
              >
                {statusMessage}
              </p>
            </div>
          </ModalDialog>
        </ReceiptCardErrorBoundary>
      )}
    </span>
  )
}
