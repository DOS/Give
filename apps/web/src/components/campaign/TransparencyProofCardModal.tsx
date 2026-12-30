"use client"

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/Dialog"
import { DownloadIcon, LockIcon, ShareIcon, ShieldIcon } from "@/components/ui/icons"
import { trackShareClick } from "@/lib/analytics-client"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  getCanShareImageFilesSnapshot,
  getServerCanShareSnapshot,
  shareOrDownloadFile,
  subscribeCanShareNoop,
  triggerBlobDownload,
} from "@/lib/client-download"
import {
  buildTransparencyProofCardFilename,
  buildTransparencyProofCardModel,
  renderTransparencyProofCardPngBlob,
  renderTransparencyProofCardSvg,
  TRANSPARENCY_PROOF_CARD_FORMAT_LIST,
  type TransparencyProofCardFormat,
  type TransparencyProofCardInput,
} from "@/lib/transparency-proof-card"
import { cn } from "@/lib/utils"

const noSubscribe = () => () => {}

export interface TransparencyProofCardModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  data: TransparencyProofCardInput
  campaignId?: string
}

/**
 * 100% browser-local Live Transparency Proof Card Modal (Give v103D — DOS/Give#1414).
 *
 * Loaded lazily via `next/dynamic({ ssr: false })` inside `LazyTransparencyProofCardButton`
 * so `uqr`, Canvas 2D export, and SVG rendering never bloat initial page JS bundles.
 * Renders an XSS-safe isolated `<img>` preview (never `dangerouslySetInnerHTML`),
 * toggles `1:1 (Zalo / Facebook)` vs `9:16 (Story / Reels)`, and exports PNG/SVG locally.
 */
export function TransparencyProofCardModal({ open, onOpenChange, data, campaignId }: TransparencyProofCardModalProps) {
  const [format, setFormat] = useState<TransparencyProofCardFormat>("square")
  const [exporting, setExporting] = useState(false)
  const [statusMessage, setStatusMessage] = useState("")
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastStatusRef = useRef("")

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

  const resolvedInput = useMemo<TransparencyProofCardInput>(
    () => ({
      ...data,
      origin: resolveDisplayOrigin(data.origin, browserOrigin),
    }),
    [data, browserOrigin]
  )

  const model = useMemo(() => buildTransparencyProofCardModel(resolvedInput), [resolvedInput])
  const svgMarkup = useMemo(() => (open ? renderTransparencyProofCardSvg(model, format) : null), [open, model, format])
  const svgPreviewSrc = useMemo(
    () => (svgMarkup ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}` : null),
    [svgMarkup]
  )

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  function announce(message: string) {
    if (timerRef.current) clearTimeout(timerRef.current)
    const next = message === lastStatusRef.current ? `${message}\u00A0` : message
    lastStatusRef.current = next
    setStatusMessage(next)
    timerRef.current = setTimeout(() => {
      setStatusMessage("")
    }, 3500)
  }

  async function handleExportPng(preferShare: boolean) {
    if (exporting || !svgMarkup) return
    setExporting(true)
    const filename = buildTransparencyProofCardFilename(model.slug, format, "png")
    const ratioLabel = format === "story" ? "9:16" : "1:1"
    try {
      const pngBlob = await renderTransparencyProofCardPngBlob(model, format)
      const outcome = await shareOrDownloadFile(pngBlob, {
        filename,
        title: `Thẻ minh bạch · ${model.title}`,
        preferShare,
      })
      if (outcome === "shared") {
        if (campaignId) trackShareClick(campaignId)
        announce(`Đã mở bảng chia sẻ ảnh PNG (${ratioLabel}).`)
      } else if (outcome === "downloaded") {
        if (campaignId) trackShareClick(campaignId)
        announce(`Đã tải xuống ảnh PNG thẻ minh bạch (${ratioLabel}).`)
      }
    } catch {
      const svgFilename = buildTransparencyProofCardFilename(model.slug, format, "svg")
      const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" })
      triggerBlobDownload(svgBlob, svgFilename)
      announce("Trình duyệt không xuất được PNG; đã tải xuống bản vector SVG sắc nét.")
    } finally {
      setExporting(false)
    }
  }

  function handleDownloadSvg() {
    if (!svgMarkup) return
    const filename = buildTransparencyProofCardFilename(model.slug, format, "svg")
    const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" })
    triggerBlobDownload(svgBlob, filename)
    if (campaignId) trackShareClick(campaignId)
    announce(`Đã tải xuống tệp SVG thẻ minh bạch (${format === "story" ? "9:16" : "1:1"}).`)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent
          className="max-w-3xl"
          closeLabel="Đóng hộp thoại thẻ minh bạch"
          data-transparency-proof-card-modal
        >
          <DialogHeader className="min-w-0 pr-10">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge tone="brand" wrap icon={<LockIcon width={14} height={14} />}>
                Tạo ảnh trên trình duyệt · Không lưu máy chủ
              </Badge>
              {model.isSample && (
                <Badge tone="warning" wrap data-proof-card-sample-badge>
                  Dự án mẫu
                </Badge>
              )}
            </div>
            <DialogTitle>Tạo thẻ minh bạch chia sẻ Zalo / Facebook</DialogTitle>
            <DialogDescription>
              Hiển thị số liệu công khai, mã QR dẫn tới trang sao kê (không phải mã chuyển tiền) và đường dẫn kiểm tra
              tại give.vn/kiem-tra.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-5">
            {/* Format segmented toggle */}
            <div
              role="group"
              aria-label="Chọn tỷ lệ khung hình thẻ minh bạch"
              className="grid grid-cols-2 gap-2 rounded-md bg-surface p-1.5"
            >
              {TRANSPARENCY_PROOF_CARD_FORMAT_LIST.map((spec) => {
                const selected = format === spec.id
                return (
                  <button
                    key={spec.id}
                    type="button"
                    aria-pressed={selected}
                    data-proof-card-format={spec.id}
                    onClick={() => {
                      setFormat(spec.id)
                      setStatusMessage("")
                    }}
                    className={cn(
                      "min-h-11 rounded px-3 py-2 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none",
                      selected
                        ? "border border-primary bg-primary-soft text-primary"
                        : "text-muted hover:bg-raised hover:text-fg"
                    )}
                  >
                    {spec.label}
                  </button>
                )
              })}
            </div>

            {/* Live isolated SVG preview + Export actions */}
            <div className="grid gap-5 md:grid-cols-12 md:items-start">
              <div className="min-w-0 md:col-span-7">
                <div className="flex items-center justify-center rounded-md border border-border bg-surface p-3">
                  {svgPreviewSrc && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={svgPreviewSrc}
                      alt={`Xem trước thẻ minh bạch khổ ${format === "story" ? "9:16" : "1:1"} cho ${model.title}`}
                      data-proof-card-preview
                      data-proof-card-preview-format={format}
                      className={cn(
                        "h-auto w-full rounded border border-border object-contain",
                        format === "story" ? "max-h-[420px] max-w-[236px]" : "max-h-[360px] max-w-[360px]"
                      )}
                    />
                  )}
                </div>
              </div>

              <div className="min-w-0 space-y-4 md:col-span-5">
                <div className="flex flex-col gap-2.5">
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    disabled={exporting}
                    aria-busy={exporting}
                    data-proof-card-download-png
                    onClick={() => void handleExportPng(false)}
                    className="min-h-11 w-full"
                  >
                    <DownloadIcon width={20} height={20} />
                    {exporting ? "Đang tạo ảnh PNG…" : "Tải ảnh PNG"}
                  </Button>

                  {supportsFileShare && (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={exporting}
                      aria-busy={exporting}
                      data-proof-card-share-png
                      onClick={() => void handleExportPng(true)}
                      className="min-h-11 w-full"
                    >
                      <ShareIcon width={20} height={20} />
                      Chia sẻ ảnh PNG
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="secondary"
                    disabled={exporting}
                    data-proof-card-download-svg
                    onClick={handleDownloadSvg}
                    className="min-h-11 w-full"
                  >
                    <DownloadIcon width={20} height={20} />
                    Tải SVG
                  </Button>
                </div>

                <p
                  role="status"
                  aria-live="polite"
                  data-proof-card-status
                  className={cn(
                    "min-h-5 text-sm font-medium text-primary transition-opacity duration-150",
                    statusMessage ? "opacity-100" : "opacity-0"
                  )}
                >
                  {statusMessage}
                </p>

                <div className="space-y-2 rounded-md bg-surface p-3 text-sm text-muted">
                  <p className="flex items-start gap-2 font-semibold text-fg">
                    <ShieldIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
                    <span>{model.qrCaption}</span>
                  </p>
                  <p className="break-words">{model.privacyNote}.</p>
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
