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
import type { PledgeReceiptModel } from "@/lib/pledge-receipt"
import type { PledgeReceiptCardInput, PledgeReceiptCardModel } from "@/lib/pledge-receipt-card-canvas"
import { cn } from "@/lib/utils"

export const PLEDGE_RECEIPT_CARD_BUTTON_LABEL = "Tải ảnh biên nhận đồng hành"
export const PLEDGE_RECEIPT_CARD_MODAL_TITLE = "Ảnh biên nhận đồng hành (1080×1080)"
export const PLEDGE_RECEIPT_CARD_HIDE_AMOUNT_LABEL = "Ẩn số tiền trên ảnh (tùy chọn)"

type LoadedPledgeReceiptModules = {
  buildPledgeReceiptCardModel: typeof import("@/lib/pledge-receipt-card-canvas").buildPledgeReceiptCardModel
  renderPledgeReceiptCardCanvas: typeof import("@/lib/pledge-receipt-card-canvas").renderPledgeReceiptCardCanvas
  canvasToPngBlob: typeof import("@/lib/canvas-cards").canvasToPngBlob
  waitForCanvasFonts: typeof import("@/lib/canvas-cards").waitForCanvasFonts
}

export class PledgeReceiptCardErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <span
          role="alert"
          data-pledge-receipt-card-error=""
          className="ml-2 inline-block rounded-md border border-border bg-surface px-3 py-2 text-sm text-muted"
        >
          Công cụ tạo ảnh tạm thời chưa tải được. Bạn vẫn có thể in hoặc lưu PDF trên trang.
        </span>
      )
    }
    return this.props.children
  }
}

export interface PledgeReceiptCardExportButtonProps {
  readonly receipt: PledgeReceiptModel
  /** Public `/chien-dich/<slug>/sao-ke` QR URL only (reusing `safeStatement?.qrUrl`). */
  readonly qrUrl?: string | null
  readonly className?: string
}

/**
 * 1-tap "Tải ảnh biên nhận đồng hành" 1080x1080 PNG card button and modal for
 * `/quan-ly/ung-ho/[code]` (`VerifiedPledgeReceiptCard`, Give v125B, DOS/Give#1658).
 *
 * - Strictly lazy-loads Canvas 2D and QR modules via dynamic `import()` ONLY
 *   when the backer clicks the button (zero preloads, zero bytes in initial JS).
 * - Wraps the modal in a local `PledgeReceiptCardErrorBoundary`.
 * - Enforces Decree 13 zero-PII: never passes backer name, shipping address,
 *   phone, email, raw bank account, transfer memo, or `GV...` reference code to
 *   the canvas model or preview modal.
 * - Optional in-memory `hideAmount` toggle resets to `false` on open/close and
 *   is never persisted to storage, cookies, or URLs.
 * - Exports via a detached offscreen canvas with `sessionRef` cancellation on
 *   modal close.
 * - Secondary `min-h-11` button with `print:hidden` so "In / Lưu biên nhận PDF"
 *   remains the sole primary CTA on the receipt card.
 */
export function PledgeReceiptCardExportButton({
  receipt,
  qrUrl = null,
  className,
}: PledgeReceiptCardExportButtonProps) {
  const [open, setOpen] = useState(false)
  const [hasOpened, setHasOpened] = useState(false)
  const [hideAmount, setHideAmount] = useState(false)
  const [modules, setModules] = useState<LoadedPledgeReceiptModules | null>(null)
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

  // Strictly whitelisted Decree 13-safe input (never spreads `receipt`, never passes backer PII or `GV...` code).
  const cardInput = useMemo<PledgeReceiptCardInput>(
    () => ({
      receivedAmount: receipt.receivedAmount,
      intendedAmount: receipt.intendedAmount,
      refundedAmount: receipt.refundedAmount,
      refundOwedAmount: receipt.refundOwedAmount,
      netContributionAmount: receipt.netContributionAmount,
      hasRefundDisclosure: receipt.hasRefundDisclosure,
      overpaymentBalanceUnavailable: receipt.overpaymentBalanceUnavailable,
      campaignTitle: receipt.campaignTitle,
      campaignTypeLabel: receipt.campaignTypeLabel,
      rewardTierLabel: receipt.rewardTierLabel,
      estimatedDeliveryLabel: receipt.estimatedDeliveryLabel,
      organizerName: receipt.organizerName,
      organizerVerified: receipt.organizerVerified,
      createdAtText: receipt.createdAtText,
      issuedAtText: receipt.issuedAtText,
      statementQrUrl: qrUrl,
      disclaimer: receipt.disclaimer,
      footerNote: receipt.footerNote,
    }),
    [
      receipt.receivedAmount,
      receipt.intendedAmount,
      receipt.refundedAmount,
      receipt.refundOwedAmount,
      receipt.netContributionAmount,
      receipt.hasRefundDisclosure,
      receipt.overpaymentBalanceUnavailable,
      receipt.campaignTitle,
      receipt.campaignTypeLabel,
      receipt.rewardTierLabel,
      receipt.estimatedDeliveryLabel,
      receipt.organizerName,
      receipt.organizerVerified,
      receipt.createdAtText,
      receipt.issuedAtText,
      receipt.disclaimer,
      receipt.footerNote,
      qrUrl,
    ]
  )

  const { model, buildError } = useMemo<{ model: PledgeReceiptCardModel | null; buildError: boolean }>(() => {
    if (!modules) return { model: null, buildError: false }
    try {
      return { model: modules.buildPledgeReceiptCardModel(cardInput, { hideAmount }), buildError: false }
    } catch {
      return { model: null, buildError: true }
    }
  }, [modules, cardInput, hideAmount])

  const effectiveLoadError = loadError || buildError || (modules !== null && model === null)

  async function ensureModulesLoaded(expectedSession = sessionRef.current): Promise<LoadedPledgeReceiptModules | null> {
    if (modules) return modules
    try {
      const [canvasMod, pledgeCanvasMod] = await Promise.all([
        import("@/lib/canvas-cards"),
        import("@/lib/pledge-receipt-card-canvas"),
      ])
      const loaded: LoadedPledgeReceiptModules = {
        buildPledgeReceiptCardModel: pledgeCanvasMod.buildPledgeReceiptCardModel,
        renderPledgeReceiptCardCanvas: pledgeCanvasMod.renderPledgeReceiptCardCanvas,
        canvasToPngBlob: canvasMod.canvasToPngBlob,
        waitForCanvasFonts: canvasMod.waitForCanvasFonts,
      }
      if (mountedRef.current && sessionRef.current === expectedSession) {
        setModules(loaded)
        setLoadError(false)
      }
      return loaded
    } catch {
      if (mountedRef.current && sessionRef.current === expectedSession) {
        setLoadError(true)
        setStatusMessage("Không tải được công cụ tạo ảnh biên nhận lúc này.")
      }
      return null
    }
  }

  function handleOpen() {
    const nextSession = sessionRef.current + 1
    sessionRef.current = nextSession
    setHasOpened(true)
    setOpen(true)
    setHideAmount(false)
    setStatusMessage("")
    setLoadError(false)
    void ensureModulesLoaded(nextSession).catch(() => {})
  }

  function handleClose() {
    sessionRef.current += 1
    busyRef.current = false
    setExportMode(null)
    setOpen(false)
    setHideAmount(false)
    setStatusMessage("")
  }

  useEffect(() => {
    if (!open || !modules || !model || !canvasRef.current) return
    let cancelled = false
    const draw = () => {
      if (cancelled || !canvasRef.current) return
      try {
        modules.renderPledgeReceiptCardCanvas(canvasRef.current, model)
      } catch {
        if (!cancelled && mountedRef.current) setLoadError(true)
      }
    }
    draw()
    void modules
      .waitForCanvasFonts()
      .then(() => {
        if (!cancelled && canvasRef.current && typeof document !== "undefined") {
          draw()
        }
      })
      .catch(() => {})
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
      const loaded = await ensureModulesLoaded(session)
      if (isStale()) return
      if (!loaded) {
        reportExportFailure()
        return
      }

      await loaded.waitForCanvasFonts().catch(() => {})
      if (isStale()) return

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo ảnh biên nhận PNG.")
        return
      }

      const freshModel = loaded.buildPledgeReceiptCardModel(cardInput, { hideAmount })
      if (!freshModel) {
        reportExportFailure()
        return
      }

      const exportCanvas = document.createElement("canvas")
      const rendered = loaded.renderPledgeReceiptCardCanvas(exportCanvas, freshModel)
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
        toast({ title: "Đã mở bảng chia sẻ ảnh biên nhận đồng hành", tone: "success" })
      } else if (outcome === "downloaded") {
        setStatusMessage(`Đã tải ảnh biên nhận PNG 1080×1080 (${freshModel.filename}).`)
        toast({ title: "Đã tải ảnh biên nhận đồng hành PNG", tone: "success" })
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
        data-export-pledge-receipt-card=""
        className="min-h-11 print:hidden [&_svg]:shrink-0"
      >
        <ImageIcon width={20} height={20} />
        <span>{PLEDGE_RECEIPT_CARD_BUTTON_LABEL}</span>
      </Button>

      {hasOpened && (
        <PledgeReceiptCardErrorBoundary>
          <ModalDialog
            open={open}
            onClose={handleClose}
            titleId={titleId}
            title={PLEDGE_RECEIPT_CARD_MODAL_TITLE}
            returnFocusRef={triggerRef}
          >
            <p className="mt-2 text-sm text-muted">
              Ảnh PNG 1080×1080 được tạo trực tiếp trên trình duyệt, không gửi dữ liệu ra máy chủ. Không hiển thị mã cam
              kết, địa chỉ giao quà, số điện thoại, email, số tài khoản hay nội dung chuyển khoản.
            </p>

            <label
              htmlFor={toggleId}
              className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-fg"
            >
              <Checkbox
                id={toggleId}
                checked={hideAmount}
                disabled={isExporting}
                onCheckedChange={(checked) => {
                  setHideAmount(checked === true)
                  setStatusMessage("")
                }}
              />
              <span>{PLEDGE_RECEIPT_CARD_HIDE_AMOUNT_LABEL}</span>
            </label>

            {hideAmount && (
              <p className="mt-2 text-sm text-muted" data-pledge-receipt-hide-amount-note="">
                Số tiền cam kết, đã đối soát và hoàn tiền (nếu có) đã được ẩn khỏi ảnh.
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
                  aria-label={`Xem trước ảnh biên nhận đồng hành cho dự án ${model.campaignTitle}`}
                  data-pledge-receipt-card-canvas=""
                  className="max-h-[320px] w-auto max-w-full rounded border border-border bg-bg"
                />
              ) : (
                <p className="text-sm text-muted">Đang tải khung tạo ảnh…</p>
              )}
            </div>

            {model && (
              <dl className="mt-4 space-y-2 border-t border-border pt-3 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted">Phần quà trên ảnh</dt>
                  <dd className="text-right font-medium break-words text-fg">{model.rewardTierLabel}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted">Số tiền trên ảnh</dt>
                  <dd className="font-semibold text-fg tabular-nums" data-pledge-receipt-card-amount-preview="">
                    {model.amountDisplayText}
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
                  data-pledge-receipt-card-share=""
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
                data-pledge-receipt-card-download=""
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
                data-pledge-receipt-card-status=""
              >
                {statusMessage}
              </p>
            </div>
          </ModalDialog>
        </PledgeReceiptCardErrorBoundary>
      )}
    </span>
  )
}
