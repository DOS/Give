"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import type { PlatformCardInput } from "@/lib/platform-card-canvas"
import { cn } from "@/lib/utils"

export const PLATFORM_CARD_EXPORT_BUTTON_LABEL = "Tải thẻ ảnh minh bạch PNG (Zalo / FB)"
export const PLATFORM_CARD_IDLE_NOTE = "Tạo cục bộ trên trình duyệt · 0 tải lên máy chủ"

export interface PlatformCardLazyModules {
  readonly buildPlatformCardModel: typeof import("@/lib/platform-card-canvas").buildPlatformCardModel
  readonly renderPlatformCardCanvas: typeof import("@/lib/platform-card-canvas").renderPlatformCardCanvas
  readonly PLATFORM_CARD_FILENAME: string
  readonly waitForCanvasFonts: typeof import("@/lib/canvas-cards").waitForCanvasFonts
  readonly shareOrDownloadCanvasPng: typeof import("@/lib/canvas-cards").shareOrDownloadCanvasPng
}

async function defaultLoadPlatformCardModules(): Promise<PlatformCardLazyModules> {
  const [cardMod, canvasMod] = await Promise.all([import("@/lib/platform-card-canvas"), import("@/lib/canvas-cards")])
  return {
    buildPlatformCardModel: cardMod.buildPlatformCardModel,
    renderPlatformCardCanvas: cardMod.renderPlatformCardCanvas,
    PLATFORM_CARD_FILENAME: cardMod.PLATFORM_CARD_FILENAME,
    waitForCanvasFonts: canvasMod.waitForCanvasFonts,
    shareOrDownloadCanvasPng: canvasMod.shareOrDownloadCanvasPng,
  }
}

export interface PlatformCardExportButtonProps {
  /** Public aggregate snapshot serialized from `/minh-bach` (no personal data, zero DB queries added). */
  readonly data: PlatformCardInput
  /** Optional extra layout classes for the button wrapper. */
  readonly className?: string
  /** Optional lazy module loader for deterministic unit testing of chunk-failure recovery. */
  readonly loadModules?: () => Promise<PlatformCardLazyModules>
}

/**
 * Secondary 1-click 1080x1080 PNG Platform Transparency Proof Card export button
 * for `/minh-bach` (Give v116B, DOS/Give#1556).
 *
 * - Lazily imports the HTML5 Canvas renderer only on click so the initial
 *   `/minh-bach` route bundle stays lean.
 * - 100% browser-local rendering with zero network requests and 0 VND AI spend.
 * - Mobile Web Share Level 2 native share sheet with automatic Firefox-safe
 *   desktop PNG download via `shareOrDownloadCanvasPng`.
 * - Reserved `min-h-5` disclaimer/status line (`role="status"`, `aria-live="polite"`),
 *   `min-h-11` tap target, `print:hidden`, no nested `.card`, rapid double-click
 *   and unmount guards, and allowlisted GA4 `share_click` tracking.
 */
export function PlatformCardExportButton({
  data,
  className,
  loadModules = defaultLoadPlatformCardModules,
}: PlatformCardExportButtonProps) {
  const [isExporting, setIsExporting] = useState(false)
  const [statusMessage, setStatusMessage] = useState("")
  const busyRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  async function handleExportCard() {
    if (busyRef.current) return
    if (typeof document === "undefined") {
      setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
      return
    }

    busyRef.current = true
    setIsExporting(true)
    setStatusMessage("")

    try {
      const modules = await loadModules()
      if (!mountedRef.current) return

      await modules.waitForCanvasFonts()
      if (!mountedRef.current) return

      const model = modules.buildPlatformCardModel(data)
      const canvas = document.createElement("canvas")
      const rendered = modules.renderPlatformCardCanvas(canvas, model)
      if (!rendered) {
        if (!mountedRef.current) return
        const msg = "Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể chia sẻ đường dẫn trang minh bạch."
        setStatusMessage(msg)
        toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
        return
      }

      const filename = modules.PLATFORM_CARD_FILENAME
      const outcome = await modules.shareOrDownloadCanvasPng(canvas, {
        filename,
        title: model.title,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "other" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh minh bạch PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh minh bạch PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh minh bạch PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã tải thẻ ảnh minh bạch PNG", tone: "success" })
      } else if (outcome === null) {
        const msg = "Trình duyệt không thể xuất tệp ảnh PNG lúc này. Bạn có thể chia sẻ đường dẫn trang minh bạch."
        setStatusMessage(msg)
        toast({ title: "Không xuất được tệp ảnh PNG lúc này", tone: "danger" })
      }
    } catch {
      if (!mountedRef.current) return
      const msg = "Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc chia sẻ đường dẫn trang minh bạch."
      setStatusMessage(msg)
      toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
    } finally {
      busyRef.current = false
      if (mountedRef.current) {
        setIsExporting(false)
      }
    }
  }

  return (
    <div className={cn("min-w-0 print:hidden", className)}>
      <Button
        type="button"
        variant="secondary"
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-platform-card=""
        className="min-h-11 w-full print:hidden"
      >
        <ImageIcon width={18} height={18} className="shrink-0" />
        <span>{isExporting ? "Đang tạo thẻ ảnh…" : PLATFORM_CARD_EXPORT_BUTTON_LABEL}</span>
      </Button>
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-platform-card-status=""
        className="mt-1.5 min-h-5 text-sm leading-5 break-words text-muted"
      >
        {statusMessage || PLATFORM_CARD_IDLE_NOTE}
      </p>
    </div>
  )
}
