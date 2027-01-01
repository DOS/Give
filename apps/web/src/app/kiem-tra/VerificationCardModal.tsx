"use client"

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/Dialog"
import { CheckIcon, DownloadIcon, LockIcon, MessageIcon, ShareIcon } from "@/components/ui/icons"
import {
  getCanShareImageFilesSnapshot,
  getServerCanShareSnapshot,
  shareOrDownloadFile,
  subscribeCanShareNoop,
  triggerBlobDownload,
} from "@/lib/client-download"
import { cn } from "@/lib/utils"
import {
  buildVerificationCardModel,
  buildVerificationShareCaptions,
  renderVerificationCardSvg,
  VERIFICATION_CARD_FORMAT_LIST,
  type VerificationCardFormatId,
  type VerificationCardInput,
} from "@/lib/verification-card"

type VerificationCardCanvasModule = typeof import("@/lib/verification-card-canvas")

let cachedCanvasModulePromise: Promise<VerificationCardCanvasModule> | null = null

function loadVerificationCardCanvasModule(): Promise<VerificationCardCanvasModule> {
  if (!cachedCanvasModulePromise) {
    cachedCanvasModulePromise = import("@/lib/verification-card-canvas").catch((error: unknown) => {
      cachedCanvasModulePromise = null
      throw error
    })
  }
  return cachedCanvasModulePromise
}

/** Warms the Canvas export chunk on intent so `navigator.share()` still runs within the tap's user activation. */
function preloadVerificationCardCanvasChunk(): void {
  void loadVerificationCardCanvasModule().catch(() => {})
}

export interface VerificationCardModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  cardInput: VerificationCardInput | null
}

type CopyChannel = "zalo" | "facebook"

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const textarea = document.createElement("textarea")
  textarea.value = text
  textarea.setAttribute("readonly", "")
  textarea.className = "sr-only"
  document.body.append(textarea)
  textarea.select()
  try {
    return typeof document.execCommand === "function" ? document.execCommand("copy") : false
  } catch {
    return false
  } finally {
    textarea.remove()
    previousFocus?.focus({ preventScroll: true })
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return legacyCopyText(text)
    }
  }
  return legacyCopyText(text)
}

/**
 * 100% browser-local Shareable Verification Card Modal
 * (Give v28 Phase 2 — DOS/Give#616, upgraded for Give v102E — DOS/Give#1386).
 *
 * Renders an XSS-safe isolated `<img>` preview from an encoded SVG data URL
 * (never `dangerouslySetInnerHTML`), displays v101 platform/masked-domain and
 * completeness % badges, lets users toggle Square 1:1 vs Story 9:16, download
 * a crisp 1080px Canvas PNG (with SVG fallback), and copy Decree 13 masked
 * plain-Vietnamese Zalo / Facebook captions (`give.vn/kiem-tra`) with
 * accessible `aria-live="polite"` feedback.
 */
export function VerificationCardModal({ open, onOpenChange, cardInput }: VerificationCardModalProps) {
  const [format, setFormat] = useState<VerificationCardFormatId>("square_1x1")
  const [downloading, setDownloading] = useState(false)
  const [copiedChannel, setCopiedChannel] = useState<CopyChannel | null>(null)
  const [previewChannel, setPreviewChannel] = useState<CopyChannel>("zalo")
  const [statusAnnouncement, setStatusAnnouncement] = useState("")

  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastAnnouncementRef = useRef("")

  const supportsFileShare = useSyncExternalStore(
    subscribeCanShareNoop,
    getCanShareImageFilesSnapshot,
    getServerCanShareSnapshot
  )

  const model = useMemo(() => (cardInput ? buildVerificationCardModel(cardInput) : null), [cardInput])
  const svgMarkup = useMemo(() => (model ? renderVerificationCardSvg(model, format) : null), [model, format])
  const captions = useMemo(() => (model ? buildVerificationShareCaptions(model) : null), [model])
  const svgPreviewSrc = useMemo(
    () => (open && svgMarkup ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}` : null),
    [open, svgMarkup]
  )

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current)
    }
  }, [])

  function announceStatus(rawMessage: string, channel?: CopyChannel) {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current)
    // Differentiate repeated identical messages so VoiceOver announces repeat copies
    const nextMessage = rawMessage === lastAnnouncementRef.current ? `${rawMessage}\u00A0` : rawMessage
    lastAnnouncementRef.current = nextMessage
    setStatusAnnouncement(nextMessage)
    if (channel) {
      setCopiedChannel(channel)
    }
    feedbackTimerRef.current = setTimeout(() => {
      setCopiedChannel(null)
      setStatusAnnouncement("")
    }, 3000)
  }

  async function handleCopyCaption(channel: CopyChannel) {
    if (!captions) return
    setPreviewChannel(channel)
    const text = channel === "zalo" ? captions.zalo : captions.facebook
    const ok = await copyTextToClipboard(text)
    if (ok) {
      announceStatus(
        channel === "zalo"
          ? "Đã sao chép bài đăng Zalo (đã che SĐT & STK theo Nghị định 13)."
          : "Đã sao chép bài đăng Facebook (đã che SĐT & STK theo Nghị định 13).",
        channel
      )
    } else {
      announceStatus("Không thể sao chép tự động. Vui lòng chọn đoạn nội dung bên dưới để sao chép thủ công.")
    }
  }

  async function handleExportPng(preferShare: boolean) {
    if (!model || !svgMarkup || downloading) return
    setDownloading(true)
    const suffix = format === "story_9x16" ? "9x16" : "1x1"
    try {
      const { renderVerificationCardPngBlob } = await loadVerificationCardCanvasModule()
      const pngBlob = await renderVerificationCardPngBlob(model, format)
      const outcome = await shareOrDownloadFile(pngBlob, {
        filename: `give-kiem-tra-an-toan-${suffix}.png`,
        title: "Thẻ kết quả kiểm tra an toàn - Give.vn",
        preferShare,
      })
      if (outcome === "shared") {
        announceStatus(`Đã mở bảng chia sẻ ảnh PNG thẻ kết quả (${suffix === "9x16" ? "Dọc 9:16" : "Vuông 1:1"}).`)
      } else if (outcome === "downloaded") {
        announceStatus(`Đã tải xuống ảnh PNG thẻ kết quả (${suffix === "9x16" ? "Dọc 9:16" : "Vuông 1:1"}).`)
      }
    } catch {
      const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" })
      triggerBlobDownload(svgBlob, `give-kiem-tra-an-toan-${suffix}.svg`)
      announceStatus("Chưa xuất được ảnh PNG; đã tải xuống bản vector SVG sắc nét. Bạn có thể thử lại.")
    } finally {
      setDownloading(false)
    }
  }

  const completenessBadgeTone =
    model && model.completenessScore !== null
      ? model.verdictTone === "neutral"
        ? "neutral"
        : model.completenessScore < 50
          ? "warning"
          : model.verdictTone === "safe" && model.completenessScore >= 70
            ? "brand"
            : "neutral"
      : "neutral"

  const platformBadgeTone =
    model?.linkContext?.fetchStatus === "blocked"
      ? "danger"
      : model?.linkContext && (model.linkContext.isShortener || !model.linkContext.isHttps)
        ? "warning"
        : model?.linkContext?.platform === "give" && model.verdictTone === "safe"
          ? "brand"
          : "neutral"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && model && captions && (
        <DialogContent
          className="max-w-3xl"
          closeLabel="Đóng hộp thoại thẻ kết quả chia sẻ"
          data-verification-card-modal
          data-card-verdict-tone={model.verdictTone}
        >
          <DialogHeader className="min-w-0 pr-10">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge tone="brand" wrap icon={<LockIcon width={14} height={14} />}>
                Nghị định 13 · Xử lý 100% trên trình duyệt
              </Badge>
              {model.linkContext && (
                <Badge tone={platformBadgeTone} wrap data-card-platform-badge>
                  {model.linkContext.maskedDomain
                    ? `${model.linkContext.platformLabelVi} · ${model.linkContext.maskedDomain}`
                    : model.linkContext.platformLabelVi}
                </Badge>
              )}
              {model.completenessScore !== null && (
                <Badge tone={completenessBadgeTone} wrap data-card-completeness-badge>
                  Đủ thông tin: {model.completenessScore}%
                </Badge>
              )}
            </div>
            <DialogTitle>Tạo thẻ kết quả chia sẻ Zalo / Facebook</DialogTitle>
            <DialogDescription>
              Ảnh PNG và nội dung chia sẻ được tạo trực tiếp trên thiết bị của bạn, không tải lên máy chủ.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-6">
            {/* Explicit Decree 13 Privacy Notice */}
            <div
              className="flex items-start gap-2.5 rounded-md bg-primary-soft p-3 text-sm text-fg"
              data-modal-decree-13-badge
            >
              <LockIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
              <span>SĐT &amp; số tài khoản trên thẻ và bài đăng đã được tự động che theo Nghị định 13</span>
            </div>

            {/* Format Switcher */}
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Chọn tỷ lệ khung hình thẻ kết quả"
            >
              {VERIFICATION_CARD_FORMAT_LIST.map((spec) => {
                const selected = format === spec.id
                return (
                  <Button
                    key={spec.id}
                    type="button"
                    variant={selected ? "secondary" : "ghost"}
                    aria-pressed={selected}
                    onClick={() => setFormat(spec.id)}
                    data-card-format={spec.id}
                    className={cn("min-h-11", selected && "border-primary bg-primary-soft text-primary")}
                  >
                    {spec.label}
                  </Button>
                )
              })}
            </div>

            {/* Live Isolated SVG Preview + Actions */}
            <div className="grid gap-6 md:grid-cols-12 md:items-start">
              <div className="min-w-0 md:col-span-6">
                <div className="flex items-center justify-center rounded-md border border-border bg-surface p-3">
                  {svgPreviewSrc && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={svgPreviewSrc}
                      alt={`Xem trước thẻ kết quả kiểm tra an toàn Give.vn (${model.riskBadgeLabel}, ${model.score}/100)`}
                      className={cn(
                        "h-auto w-full rounded border border-border object-contain",
                        format === "story_9x16" ? "max-h-[420px] max-w-[240px]" : "max-h-[360px] max-w-[360px]"
                      )}
                      data-verification-card-preview
                      data-card-verdict-tone={model.verdictTone}
                    />
                  )}
                </div>
              </div>

              <div className="min-w-0 space-y-4 md:col-span-6">
                <div className="flex flex-col gap-3">
                  {supportsFileShare && (
                    <Button
                      type="button"
                      variant="primary"
                      size="lg"
                      disabled={downloading}
                      aria-busy={downloading}
                      onPointerEnter={preloadVerificationCardCanvasChunk}
                      onFocus={preloadVerificationCardCanvasChunk}
                      onTouchStart={preloadVerificationCardCanvasChunk}
                      onClick={() => void handleExportPng(true)}
                      className="min-h-11 w-full"
                      data-share-card-png
                    >
                      <ShareIcon width={20} height={20} />
                      {downloading ? "Đang xuất ảnh PNG..." : "Chia sẻ / Lưu ảnh"}
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant={supportsFileShare ? "secondary" : "primary"}
                    size={supportsFileShare ? "md" : "lg"}
                    disabled={downloading}
                    aria-busy={downloading}
                    onPointerEnter={preloadVerificationCardCanvasChunk}
                    onFocus={preloadVerificationCardCanvasChunk}
                    onTouchStart={preloadVerificationCardCanvasChunk}
                    onClick={() => void handleExportPng(false)}
                    className="min-h-11 w-full"
                    data-download-card-png
                  >
                    <DownloadIcon width={20} height={20} />
                    {!supportsFileShare && downloading ? "Đang xuất ảnh PNG..." : "Tải ảnh PNG"}
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void handleCopyCaption("zalo")}
                    className="min-h-11 w-full"
                    data-copy-zalo-caption
                    data-copied={copiedChannel === "zalo" ? "" : undefined}
                  >
                    {copiedChannel === "zalo" ? (
                      <CheckIcon width={20} height={20} className="text-primary" />
                    ) : (
                      <MessageIcon width={20} height={20} />
                    )}
                    {copiedChannel === "zalo" ? "Đã sao chép bài đăng Zalo" : "Sao chép bài đăng Zalo"}
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void handleCopyCaption("facebook")}
                    className="min-h-11 w-full"
                    data-copy-facebook-caption
                    data-copied={copiedChannel === "facebook" ? "" : undefined}
                  >
                    {copiedChannel === "facebook" ? (
                      <CheckIcon width={20} height={20} className="text-primary" />
                    ) : (
                      <ShareIcon width={20} height={20} />
                    )}
                    {copiedChannel === "facebook" ? "Đã sao chép bài đăng Facebook" : "Sao chép bài đăng Facebook"}
                  </Button>
                </div>

                {/* Polite live region OUTSIDE buttons so screen readers always announce copy/download status */}
                <p
                  role="status"
                  aria-live="polite"
                  data-card-copy-status
                  className={cn(
                    "min-h-5 text-sm font-medium text-primary transition-opacity duration-150",
                    statusAnnouncement ? "opacity-100" : "opacity-0"
                  )}
                >
                  {statusAnnouncement}
                </p>

                {/* Masked Caption Preview */}
                <div className="min-w-0 space-y-1.5 rounded-md bg-surface p-3">
                  <p className="text-sm font-semibold text-fg">
                    Xem trước nội dung {previewChannel === "facebook" ? "Facebook" : "Zalo"} (đã ẩn danh):
                  </p>
                  <pre
                    className="max-h-44 overflow-y-auto font-sans text-sm break-words whitespace-pre-wrap text-muted"
                    data-card-caption-preview
                  >
                    {previewChannel === "facebook" ? captions.facebook : captions.zalo}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
