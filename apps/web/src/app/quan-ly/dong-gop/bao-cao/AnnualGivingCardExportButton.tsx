"use client"

import { Component, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { buttonClass } from "@/components/ui/Button"
import { Checkbox } from "@/components/ui/Checkbox"
import { DownloadIcon, ImageIcon, ShareIcon } from "@/components/ui/icons"
import { ModalDialog } from "@/components/ui/ModalDialog"
import { toast } from "@/components/ui/Toast"
import type { AnnualGivingCardInput } from "@/lib/annual-giving-card-canvas"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { getCanShareImageFilesSnapshot, getServerCanShareSnapshot, subscribeCanShareNoop } from "@/lib/client-download"
import { cn } from "@/lib/utils"

export const ANNUAL_GIVING_CARD_SHOW_AMOUNT_LABEL = "Hiện số tiền đã đối soát"
export const ANNUAL_GIVING_CARD_SHOW_NAME_LABEL = "Hiện tên hiển thị"
export const ANNUAL_GIVING_CARD_MODAL_DISCLAIMER =
  "Đây là thẻ tổng hợp cá nhân do Give ghi nhận theo sao kê, không phải hóa đơn tài chính, hóa đơn giá trị gia tăng (VAT) hay chứng từ khấu trừ thuế. Give không giữ tiền và không thay mặt người tổ chức phát hành hóa đơn."

const noSubscribe = () => () => {}

type LoadedCardModules = {
  card: typeof import("@/lib/annual-giving-card-canvas")
  canvas: typeof import("@/lib/canvas-cards")
}

function preloadAnnualGivingCardChunks(): void {
  if (typeof window !== "undefined") {
    void import("@/lib/annual-giving-card-canvas").catch(() => {})
    void import("@/lib/canvas-cards").catch(() => {})
  }
}

async function loadAnnualGivingCardModules(): Promise<LoadedCardModules> {
  const [card, canvas] = await Promise.all([import("@/lib/annual-giving-card-canvas"), import("@/lib/canvas-cards")])
  return { card, canvas }
}

export class AnnualGivingCardErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-annual-giving-card-error=""
          className="mt-2 rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          Công cụ tạo thẻ ảnh tạm thời chưa tải được. Hãy tải lại trang để thử lại.
        </div>
      )
    }
    return this.props.children
  }
}

export interface AnnualGivingCardExportButtonProps {
  /** Strictly aggregated DTO without reference codes, emails, or campaign slugs. */
  readonly input: AnnualGivingCardInput
  readonly className?: string
}

/**
 * 1-tap "Thẻ hành trình sẻ chia năm YYYY" 1080x1080 PNG card button & modal
 * for `/quan-ly/dong-gop/bao-cao` (Give v124C, DOS/Give#1649).
 *
 * Security, privacy & UX invariants:
 * - Lazy-loads Canvas 2D rendering (`annual-giving-card-canvas.ts`) and shared
 *   QR/PNG helpers (`canvas-cards.ts`) via dynamic `import()` ONLY on click (or
 *   hover/focus preload with `.catch(() => {})`).
 * - Decree 13 zero-PII by default: both `showAmount` and `showDonorName`
 *   default to `false` (strictly in-memory React state, reset on close/year
 *   change; zero browser storage, cookies, or URL params).
 * - QR encodes strictly public `${safeOrigin}/minh-bach` (never `/quan-ly/*`
 *   or `GV...` codes).
 * - Wrapped in a local `AnnualGivingCardErrorBoundary`.
 * - Zero U+2014 em-dashes, semantic design tokens only, `print:hidden`.
 */
export function AnnualGivingCardExportButton({ input, className }: AnnualGivingCardExportButtonProps) {
  const [open, setOpen] = useState(false)
  const [hasOpened, setHasOpened] = useState(false)
  // Decree 13 default: strictly OFF (in-memory only, permanently cleared on `input.year` change).
  const [privacyState, setPrivacyState] = useState<{
    year: number
    showAmount: boolean
    showDonorName: boolean
  }>({ year: input.year, showAmount: false, showDonorName: false })
  if (privacyState.year !== input.year) {
    setPrivacyState({ year: input.year, showAmount: false, showDonorName: false })
  }
  const showAmount = privacyState.year === input.year && privacyState.showAmount
  const showDonorName = privacyState.year === input.year && privacyState.showDonorName
  const [isLoading, setIsLoading] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [statusMessage, setStatusMessage] = useState("")
  const [modules, setModules] = useState<LoadedCardModules | null>(null)

  const triggerRef = useRef<HTMLButtonElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const openSessionRef = useRef(0)

  const titleId = useId()
  const showAmountId = useId()
  const showNameId = useId()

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

  const renderedModel = useMemo(() => {
    if (!modules) return null
    return modules.card.buildAnnualGivingCardModel({ ...input, origin: resolvedOrigin }, { showAmount, showDonorName })
  }, [modules, input, resolvedOrigin, showAmount, showDonorName])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Render preview whenever the modal is open, modules are ready, or toggles change.
  useEffect(() => {
    if (!open || !canvasRef.current) return
    if (!modules || !renderedModel) {
      const ctx = canvasRef.current.getContext("2d")
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height)
      return
    }
    let cancelled = false
    modules.card.renderAnnualGivingCardCanvas(canvasRef.current, renderedModel)
    void modules.canvas.waitForCanvasFonts().then(() => {
      if (!cancelled && canvasRef.current) {
        modules.card.renderAnnualGivingCardCanvas(canvasRef.current, renderedModel)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, modules, renderedModel])

  async function ensureModulesLoaded(sessionId: number): Promise<LoadedCardModules | null> {
    if (modules) return modules
    setIsLoading(true)
    setLoadFailed(false)
    try {
      const loaded = await loadAnnualGivingCardModules()
      if (!mountedRef.current || sessionId !== openSessionRef.current) return null
      setModules(loaded)
      return loaded
    } catch {
      if (mountedRef.current && sessionId === openSessionRef.current) {
        setLoadFailed(true)
        setStatusMessage("Không tải được công cụ tạo thẻ ảnh. Hãy thử lại sau.")
      }
      return null
    } finally {
      if (mountedRef.current && sessionId === openSessionRef.current) {
        setIsLoading(false)
      }
    }
  }

  function handleOpen() {
    openSessionRef.current += 1
    const sessionId = openSessionRef.current
    setPrivacyState({ year: input.year, showAmount: false, showDonorName: false })
    setStatusMessage("")
    setLoadFailed(false)
    setHasOpened(true)
    setOpen(true)
    void ensureModulesLoaded(sessionId)
  }

  function handleClose() {
    openSessionRef.current += 1
    busyRef.current = false
    setIsLoading(false)
    setIsExporting(false)
    setPrivacyState({ year: input.year, showAmount: false, showDonorName: false })
    setStatusMessage("")
    setOpen(false)
  }

  async function handleExport(preferShare: boolean) {
    if (busyRef.current) return
    if (typeof document === "undefined") {
      setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
      return
    }
    const sessionId = openSessionRef.current
    busyRef.current = true
    setIsExporting(true)
    setStatusMessage("")

    try {
      const loaded = await ensureModulesLoaded(sessionId)
      if (!loaded || !mountedRef.current || sessionId !== openSessionRef.current) return

      await loaded.canvas.waitForCanvasFonts()
      if (!mountedRef.current || sessionId !== openSessionRef.current) return

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const model = loaded.card.buildAnnualGivingCardModel(
        { ...input, origin: resolvedOrigin },
        { showAmount, showDonorName }
      )
      if (!model) {
        setStatusMessage("Không tạo được thẻ hành trình PNG lúc này.")
        toast({ title: "Không tạo được thẻ hành trình PNG lúc này", tone: "danger" })
        return
      }

      const canvas = canvasRef.current ?? document.createElement("canvas")
      const ok = loaded.card.renderAnnualGivingCardCanvas(canvas, model)
      if (!ok) {
        setStatusMessage("Không tạo được thẻ hành trình PNG lúc này.")
        toast({ title: "Không tạo được thẻ hành trình PNG lúc này", tone: "danger" })
        return
      }

      const outcome = await loaded.canvas.shareOrDownloadCanvasPng(canvas, {
        filename: model.filename,
        title: `Thẻ hành trình sẻ chia năm ${model.year}`,
        preferShare,
      })
      if (!mountedRef.current || sessionId !== openSessionRef.current) return

      if (outcome === "shared") {
        setStatusMessage(`Đã mở bảng chia sẻ thẻ hành trình PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ hành trình PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        setStatusMessage(`Đã tải thẻ hành trình PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã tải thẻ hành trình PNG 1080×1080", tone: "success" })
      } else if (outcome === null) {
        setStatusMessage("Không xuất được tệp ảnh PNG. Hãy thử lại trên trình duyệt khác.")
        toast({ title: "Không xuất được tệp ảnh PNG", tone: "danger" })
      }
    } catch {
      if (mountedRef.current && sessionId === openSessionRef.current) {
        setStatusMessage("Không tạo được thẻ hành trình PNG lúc này.")
        toast({ title: "Không tạo được thẻ hành trình PNG lúc này", tone: "danger" })
      }
    } finally {
      if (sessionId === openSessionRef.current) {
        busyRef.current = false
        if (mountedRef.current) {
          setIsExporting(false)
        }
      }
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={preloadAnnualGivingCardChunks}
        onFocus={preloadAnnualGivingCardChunks}
        onClick={handleOpen}
        aria-label={`Mở công cụ tạo Thẻ hành trình sẻ chia năm ${input.year} (PNG 1080×1080)`}
        data-export-annual-giving-card=""
        className={cn(buttonClass({ variant: "secondary", size: "sm" }), "min-h-11 print:hidden", className)}
      >
        <ImageIcon width={20} height={20} aria-hidden />
        <span>Thẻ hành trình năm {input.year}</span>
      </button>

      {hasOpened && (
        <AnnualGivingCardErrorBoundary>
          <ModalDialog
            open={open}
            onClose={handleClose}
            titleId={titleId}
            title={`Thẻ hành trình sẻ chia năm ${input.year}`}
            returnFocusRef={triggerRef}
          >
            <div className="mt-2 space-y-4">
              <p className="text-sm text-muted">
                Tạo ảnh PNG 1080×1080 để chia sẻ lên Facebook hoặc Zalo. Ảnh được vẽ hoàn toàn trên trình duyệt của bạn;
                mã QR chỉ mở trang minh bạch công khai, không kèm mã đối chiếu hay thông tin cá nhân.
              </p>

              {/* Decree 13 Privacy Controls: strictly OFF by default, in-memory only */}
              <div className="space-y-2 rounded-md border border-border bg-surface p-3">
                <label
                  htmlFor={showAmountId}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 py-1 text-sm font-medium text-fg"
                >
                  <Checkbox
                    id={showAmountId}
                    checked={showAmount}
                    disabled={isLoading || isExporting}
                    data-annual-card-toggle-amount=""
                    onCheckedChange={(next) => {
                      setPrivacyState((prev) => ({
                        year: input.year,
                        showAmount: next === true,
                        showDonorName: prev.year === input.year && prev.showDonorName,
                      }))
                      setStatusMessage("")
                    }}
                  />
                  <span>{ANNUAL_GIVING_CARD_SHOW_AMOUNT_LABEL}</span>
                </label>

                <label
                  htmlFor={showNameId}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 py-1 text-sm font-medium text-fg"
                >
                  <Checkbox
                    id={showNameId}
                    checked={showDonorName}
                    disabled={isLoading || isExporting}
                    data-annual-card-toggle-name=""
                    onCheckedChange={(next) => {
                      setPrivacyState((prev) => ({
                        year: input.year,
                        showAmount: prev.year === input.year && prev.showAmount,
                        showDonorName: next === true,
                      }))
                      setStatusMessage("")
                    }}
                  />
                  <span>{ANNUAL_GIVING_CARD_SHOW_NAME_LABEL}</span>
                </label>
              </div>

              <div className="flex justify-center rounded-md bg-surface p-3 sm:p-4">
                {loadFailed ? (
                  <p className="py-10 text-center text-sm text-muted" role="alert">
                    Không tải được trình tạo ảnh PNG. Bạn hãy đóng hộp thoại và thử lại.
                  </p>
                ) : (
                  <canvas
                    ref={canvasRef}
                    aria-label={`Xem trước Thẻ hành trình sẻ chia năm ${input.year} (1080×1080 PNG)`}
                    className="max-h-[340px] w-auto max-w-full rounded border border-border bg-bg"
                  />
                )}
              </div>

              {renderedModel && (
                <p className="text-center text-sm text-muted" data-annual-card-qr-summary="">
                  QR công khai: <span className="font-medium text-fg">{renderedModel.shortQrUrl}</span>
                </p>
              )}

              <div className="space-y-2">
                {supportsFileShare && (
                  <button
                    type="button"
                    data-annual-card-share=""
                    disabled={isLoading || isExporting || loadFailed || (modules !== null && !renderedModel)}
                    aria-busy={isLoading || isExporting}
                    onClick={() => void handleExport(true)}
                    className={buttonClass({ variant: "primary", full: true, className: "min-h-11" })}
                  >
                    <ShareIcon aria-hidden />
                    <span>
                      {isLoading
                        ? "Đang tải công cụ…"
                        : isExporting
                          ? "Đang tạo ảnh…"
                          : "Chia sẻ / Lưu ảnh (1080×1080)"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  data-annual-card-download=""
                  disabled={isLoading || isExporting || loadFailed || (modules !== null && !renderedModel)}
                  aria-busy={isLoading || isExporting}
                  onClick={() => void handleExport(false)}
                  className={buttonClass({
                    variant: supportsFileShare ? "secondary" : "primary",
                    full: true,
                    className: "min-h-11",
                  })}
                >
                  <DownloadIcon aria-hidden />
                  <span>
                    {isLoading
                      ? "Đang tải công cụ…"
                      : !supportsFileShare && isExporting
                        ? "Đang tạo ảnh…"
                        : "Tải ảnh PNG (1080×1080)"}
                  </span>
                </button>
              </div>

              <p className="rounded bg-surface p-3 text-sm text-muted" data-annual-card-modal-disclaimer="">
                {ANNUAL_GIVING_CARD_MODAL_DISCLAIMER}
              </p>

              <p
                className="min-h-5 text-center text-sm text-muted"
                role="status"
                aria-live="polite"
                aria-atomic="true"
                data-annual-card-status=""
              >
                {statusMessage}
              </p>
            </div>
          </ModalDialog>
        </AnnualGivingCardErrorBoundary>
      )}
    </>
  )
}
