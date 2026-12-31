"use client"

import { Component, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { Button } from "@/components/ui/Button"
import { DownloadIcon, ImageIcon, ShareIcon } from "@/components/ui/icons"
import { ModalDialog } from "@/components/ui/ModalDialog"
import { toast } from "@/components/ui/Toast"
import type {
  AmbassadorCertificateCardInput,
  AmbassadorCertificateCardModel,
} from "@/lib/ambassador-certificate-card-canvas"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  getCanShareImageFilesSnapshot,
  getServerCanShareSnapshot,
  shareOrDownloadFile,
  subscribeCanShareNoop,
} from "@/lib/client-download"
import { cn } from "@/lib/utils"

export const AMBASSADOR_CERT_CARD_BUTTON_LABEL = "Tải ảnh chứng nhận Đại sứ"
export const AMBASSADOR_CERT_CARD_MODAL_TITLE = "Ảnh chứng nhận Đại sứ Lan tỏa (1080×1080)"

const noSubscribe = () => () => {}

type LoadedCertCardModules = {
  buildAmbassadorCertificateCardModel: typeof import("@/lib/ambassador-certificate-card-canvas").buildAmbassadorCertificateCardModel
  renderAmbassadorCertificateCardCanvas: typeof import("@/lib/ambassador-certificate-card-canvas").renderAmbassadorCertificateCardCanvas
  canvasToPngBlob: typeof import("@/lib/canvas-cards").canvasToPngBlob
  waitForCanvasFonts: typeof import("@/lib/canvas-cards").waitForCanvasFonts
}

function preloadCertificateCardChunks(): void {
  if (typeof window !== "undefined") {
    void import("@/lib/ambassador-certificate-card-canvas").catch(() => {})
    void import("@/lib/canvas-cards").catch(() => {})
  }
}

export class AmbassadorCertificateCardErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-ambassador-cert-card-error=""
          className="mt-2 rounded-md border border-border bg-surface p-3 text-sm text-muted"
        >
          Công cụ tạo ảnh chứng nhận tạm thời chưa tải được. Bạn vẫn có thể in / lưu PDF (A4) hoặc tải bảng tính (CSV).
        </div>
      )
    }
    return this.props.children
  }
}

export interface AmbassadorCertificateCardExportButtonProps {
  /** Strictly Decree 13-safe aggregate DTO (zero donor PII, zero `?ref=`, zero `GV...`). */
  readonly input: AmbassadorCertificateCardInput
  readonly className?: string
}

/**
 * 1-tap "Tải ảnh chứng nhận Đại sứ" 1080x1080 PNG card button and modal for
 * `/quan-ly/dai-su/chung-nhan` (Give v125D, DOS/Give#1660).
 *
 * Security, privacy & UX invariants:
 * - Strictly lazy-loads Canvas 2D and QR modules via dynamic `import()` with
 *   `.catch(() => {})` on preloads and font wait.
 * - Exports via a detached offscreen `<canvas>` with modal-close cancellation
 *   (`sessionRef` + `mountedRef` + `busyRef`) and local ErrorBoundary.
 * - Decree 13 zero-PII: zero donor names, zero `?ref=`, zero `/quan-ly/*` URLs;
 *   QR encodes strictly top public campaign `/chien-dich/[slug]/sao-ke` (or
 *   `/minh-bach` fallback).
 * - Secondary `min-h-11` button with `print:hidden` so "In / Lưu PDF (A4)"
 *   remains the sole primary CTA.
 * - Zero raw Tailwind palette classes, zero U+2014 em-dashes, zero storage APIs.
 */
export function AmbassadorCertificateCardExportButton({
  input,
  className,
}: AmbassadorCertificateCardExportButtonProps) {
  const [open, setOpen] = useState(false)
  const [hasOpened, setHasOpened] = useState(false)
  const [modules, setModules] = useState<LoadedCertCardModules | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [exportMode, setExportMode] = useState<"share" | "download" | null>(null)
  const [statusMessage, setStatusMessage] = useState("")
  const isExporting = exportMode !== null

  const titleId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const sessionRef = useRef(0)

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

  const cardInput = useMemo<AmbassadorCertificateCardInput>(
    () => ({
      holderDisplayName: input.holderDisplayName,
      totalMatchedVnd: input.totalMatchedVnd,
      totalMatchedCount: input.totalMatchedCount,
      verifiedCampaignCount: input.verifiedCampaignCount,
      giveMatchedVnd: input.giveMatchedVnd,
      giveMatchedCount: input.giveMatchedCount,
      backMatchedVnd: input.backMatchedVnd,
      backMatchedCount: input.backMatchedCount,
      generatedAtText: input.generatedAtText,
      earliestLinkAtText: input.earliestLinkAtText,
      topCampaignTitle: input.topCampaignTitle,
      topCampaignStatementPath: input.topCampaignStatementPath,
      origin: resolvedOrigin,
    }),
    [
      input.holderDisplayName,
      input.totalMatchedVnd,
      input.totalMatchedCount,
      input.verifiedCampaignCount,
      input.giveMatchedVnd,
      input.giveMatchedCount,
      input.backMatchedVnd,
      input.backMatchedCount,
      input.generatedAtText,
      input.earliestLinkAtText,
      input.topCampaignTitle,
      input.topCampaignStatementPath,
      resolvedOrigin,
    ]
  )

  const { model, buildError } = useMemo<{ model: AmbassadorCertificateCardModel | null; buildError: boolean }>(() => {
    if (!modules) return { model: null, buildError: false }
    try {
      return { model: modules.buildAmbassadorCertificateCardModel(cardInput), buildError: false }
    } catch {
      return { model: null, buildError: true }
    }
  }, [modules, cardInput])

  const effectiveLoadError = loadError || buildError

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  async function ensureModulesLoaded(session: number): Promise<LoadedCertCardModules | null> {
    if (modules) return modules
    try {
      const [canvasMod, certCanvasMod] = await Promise.all([
        import("@/lib/canvas-cards"),
        import("@/lib/ambassador-certificate-card-canvas"),
      ])
      const loaded: LoadedCertCardModules = {
        buildAmbassadorCertificateCardModel: certCanvasMod.buildAmbassadorCertificateCardModel,
        renderAmbassadorCertificateCardCanvas: certCanvasMod.renderAmbassadorCertificateCardCanvas,
        canvasToPngBlob: canvasMod.canvasToPngBlob,
        waitForCanvasFonts: canvasMod.waitForCanvasFonts,
      }
      if (!mountedRef.current || sessionRef.current !== session) return null
      setModules(loaded)
      setLoadError(false)
      return loaded
    } catch {
      if (mountedRef.current && sessionRef.current === session) {
        setLoadError(true)
        setStatusMessage("Không tải được công cụ tạo ảnh chứng nhận lúc này.")
      }
      return null
    }
  }

  function handleOpen() {
    sessionRef.current += 1
    const session = sessionRef.current
    setHasOpened(true)
    setOpen(true)
    setStatusMessage("")
    setLoadError(false)
    void ensureModulesLoaded(session)
  }

  function handleClose() {
    sessionRef.current += 1
    busyRef.current = false
    setExportMode(null)
    setOpen(false)
    setStatusMessage("")
  }

  useEffect(() => {
    if (!open || !modules || !model || !canvasRef.current) return
    let cancelled = false
    const draw = () => {
      if (cancelled || !canvasRef.current) return
      try {
        const ok = modules.renderAmbassadorCertificateCardCanvas(canvasRef.current, model)
        if (!ok && !cancelled && mountedRef.current) setLoadError(true)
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
    setStatusMessage("Không tạo được ảnh chứng nhận PNG lúc này. Bạn có thể thử lại hoặc in / lưu PDF (A4).")
    toast({ title: "Không tạo được ảnh chứng nhận PNG lúc này", tone: "danger" })
  }

  async function handleExport(preferShare: boolean) {
    if (busyRef.current) return
    if (typeof document === "undefined") {
      setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo ảnh chứng nhận PNG.")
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
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo ảnh chứng nhận PNG.")
        return
      }

      const freshModel = loaded.buildAmbassadorCertificateCardModel(cardInput)
      if (!freshModel) {
        reportExportFailure()
        return
      }

      const exportCanvas = document.createElement("canvas")
      const rendered = loaded.renderAmbassadorCertificateCardCanvas(exportCanvas, freshModel)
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
        title: "Chứng nhận Đại sứ Lan tỏa Give",
        preferShare,
      })
      if (isStale()) return

      if (outcome === "shared") {
        setStatusMessage(`Đã mở bảng chia sẻ ảnh chứng nhận PNG 1080×1080 (${freshModel.filename}).`)
        toast({ title: "Đã mở bảng chia sẻ ảnh chứng nhận PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        setStatusMessage(`Đã tải ảnh chứng nhận PNG 1080×1080 (${freshModel.filename}).`)
        toast({ title: "Đã tải ảnh chứng nhận Đại sứ PNG", tone: "success" })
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
        size="sm"
        onMouseEnter={preloadCertificateCardChunks}
        onFocus={preloadCertificateCardChunks}
        onClick={handleOpen}
        aria-label={`Mở công cụ ${AMBASSADOR_CERT_CARD_BUTTON_LABEL} (PNG 1080×1080)`}
        data-export-ambassador-cert-card=""
        className="min-h-11 print:hidden [&_svg]:shrink-0"
      >
        <ImageIcon width={18} height={18} aria-hidden />
        <span>{AMBASSADOR_CERT_CARD_BUTTON_LABEL}</span>
      </Button>

      {hasOpened && (
        <AmbassadorCertificateCardErrorBoundary>
          <ModalDialog
            open={open}
            onClose={handleClose}
            titleId={titleId}
            title={AMBASSADOR_CERT_CARD_MODAL_TITLE}
            returnFocusRef={triggerRef}
          >
            <div className="mt-2 space-y-4">
              <p className="text-sm text-muted">
                Ảnh PNG 1080×1080 được vẽ hoàn toàn trên trình duyệt để bạn chia sẻ lên Facebook hoặc Zalo. Mã QR chỉ mở
                đường dẫn công khai, không kèm liên kết giới thiệu hay thông tin cá nhân người ủng hộ.
              </p>

              <div className="flex min-h-[260px] items-center justify-center rounded-md border border-border bg-surface p-3">
                {effectiveLoadError ? (
                  <p role="alert" className="text-center text-sm text-danger">
                    Không tải được khung tạo ảnh lúc này. Bạn có thể đóng hộp thoại và thử lại.
                  </p>
                ) : model ? (
                  <canvas
                    ref={canvasRef}
                    role="img"
                    aria-label={`Xem trước ảnh chứng nhận Đại sứ Lan tỏa cho ${model.holderDisplayName} (1080×1080 PNG)`}
                    data-ambassador-cert-card-canvas=""
                    className="max-h-[340px] w-auto max-w-full rounded border border-border bg-bg"
                  />
                ) : (
                  <p className="text-sm text-muted">Đang tải khung tạo ảnh…</p>
                )}
              </div>

              {model && (
                <p className="text-center text-sm text-muted" data-ambassador-cert-card-qr-summary="">
                  QR công khai: <span className="font-medium break-all text-fg">{model.qrTarget.shortUrl}</span>
                </p>
              )}

              <div className="space-y-2">
                {supportsFileShare && (
                  <Button
                    variant="primary"
                    size="md"
                    disabled={isExporting || !model}
                    aria-busy={exportMode === "share"}
                    data-ambassador-cert-card-share=""
                    onClick={() => void handleExport(true)}
                    className="min-h-11 w-full"
                  >
                    <ShareIcon width={20} height={20} aria-hidden />
                    <span>{exportMode === "share" ? "Đang tạo ảnh…" : "Chia sẻ / Lưu ảnh (1080×1080)"}</span>
                  </Button>
                )}
                <Button
                  variant={supportsFileShare ? "secondary" : "primary"}
                  size="md"
                  disabled={isExporting || !model}
                  aria-busy={exportMode === "download"}
                  data-ambassador-cert-card-download=""
                  onClick={() => void handleExport(false)}
                  className="min-h-11 w-full"
                >
                  <DownloadIcon width={20} height={20} aria-hidden />
                  <span>{exportMode === "download" ? "Đang tạo ảnh…" : "Tải ảnh PNG (1080×1080)"}</span>
                </Button>
              </div>

              {model && (
                <p className="rounded bg-surface p-3 text-xs text-muted" data-ambassador-cert-card-disclaimer="">
                  {model.disclaimer}
                </p>
              )}

              <p
                className="min-h-5 text-center text-sm text-muted"
                role="status"
                aria-live="polite"
                aria-atomic="true"
                data-ambassador-cert-card-status=""
              >
                {statusMessage}
              </p>
            </div>
          </ModalDialog>
        </AmbassadorCertificateCardErrorBoundary>
      )}
    </span>
  )
}
