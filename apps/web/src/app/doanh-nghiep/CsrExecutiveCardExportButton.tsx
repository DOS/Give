"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import type { CsrExecutiveBriefStats } from "@/lib/csr-executive-brief"
import { cn } from "@/lib/utils"

export const CSR_EXECUTIVE_CARD_EXPORT_BUTTON_LABEL = "Tải thẻ ảnh PNG (Zalo / Teams)"

export interface CsrExecutiveCardLazyModules {
  readonly buildCsrExecutiveCardModel: typeof import("@/lib/csr-executive-card-canvas").buildCsrExecutiveCardModel
  readonly renderCsrExecutiveCardCanvas: typeof import("@/lib/csr-executive-card-canvas").renderCsrExecutiveCardCanvas
  readonly CSR_EXECUTIVE_CARD_FILENAME: string
  readonly waitForCanvasFonts: typeof import("@/lib/canvas-cards").waitForCanvasFonts
  readonly shareOrDownloadCanvasPng: typeof import("@/lib/canvas-cards").shareOrDownloadCanvasPng
}

async function defaultLoadCsrExecutiveCardModules(): Promise<CsrExecutiveCardLazyModules> {
  const [cardMod, canvasMod] = await Promise.all([
    import("@/lib/csr-executive-card-canvas"),
    import("@/lib/canvas-cards"),
  ])
  return {
    buildCsrExecutiveCardModel: cardMod.buildCsrExecutiveCardModel,
    renderCsrExecutiveCardCanvas: cardMod.renderCsrExecutiveCardCanvas,
    CSR_EXECUTIVE_CARD_FILENAME: cardMod.CSR_EXECUTIVE_CARD_FILENAME,
    waitForCanvasFonts: canvasMod.waitForCanvasFonts,
    shareOrDownloadCanvasPng: canvasMod.shareOrDownloadCanvasPng,
  }
}

export interface CsrExecutiveCardExportButtonProps {
  readonly origin?: string | null
  readonly stats?: CsrExecutiveBriefStats | null
  readonly className?: string
  /** Optional lazy module loader for deterministic unit testing. */
  readonly loadModules?: () => Promise<CsrExecutiveCardLazyModules>
}

/**
 * Secondary 1-click 1080x1080 PNG Corporate CSR Executive Pitch Card export
 * button for `/doanh-nghiep` (Give v117B, DOS/Give#1568).
 *
 * - Lazily imports the HTML5 Canvas renderer only on click so the initial
 *   `/doanh-nghiep` bundle stays lean.
 * - 100% browser-local rendering with zero network requests and 0 VND AI spend.
 * - Explicit `typeof document === "undefined"` guard before canvas creation.
 * - Mobile Web Share Level 2 native share sheet with Firefox-safe PNG download
 *   fallback via `shareOrDownloadCanvasPng`.
 * - Secondary button (`min-h-11`, `print:hidden`), `aria-live="polite"`,
 *   `busyRef` rapid-click guard, `mountedRef` unmount guard, and GA4
 *   `share_click` tracking.
 */
export function CsrExecutiveCardExportButton({
  origin,
  stats = null,
  className,
  loadModules = defaultLoadCsrExecutiveCardModules,
}: CsrExecutiveCardExportButtonProps) {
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

  function reportFailure(message: string) {
    setStatusMessage(message)
    toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
  }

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

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const model = modules.buildCsrExecutiveCardModel({ origin, stats })
      const canvas = document.createElement("canvas")
      const rendered = modules.renderCsrExecutiveCardCanvas(canvas, model)
      if (!rendered) {
        if (!mountedRef.current) return
        reportFailure("Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể dùng nút Chép tóm tắt.")
        return
      }

      const filename = modules.CSR_EXECUTIVE_CARD_FILENAME
      const outcome = await modules.shareOrDownloadCanvasPng(canvas, {
        filename,
        title: model.title,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "other" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh CSR 1080×1080 (${filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh CSR PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh CSR 1080×1080 (${filename}).`)
        toast({ title: "Đã tải thẻ ảnh CSR PNG", tone: "success" })
      } else if (outcome === null) {
        reportFailure("Trình duyệt không thể xuất tệp ảnh PNG lúc này. Bạn có thể dùng nút Chép tóm tắt.")
      }
    } catch {
      if (!mountedRef.current) return
      reportFailure("Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc dùng nút Chép tóm tắt.")
    } finally {
      busyRef.current = false
      if (mountedRef.current) {
        setIsExporting(false)
      }
    }
  }

  return (
    <span className={cn("inline-flex min-w-0 items-center max-sm:w-full print:hidden", className)}>
      <Button
        type="button"
        variant="secondary"
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-csr-executive-card=""
        className="min-h-11 py-2 text-center max-sm:w-full print:hidden [&_svg]:shrink-0"
      >
        <ImageIcon width={18} height={18} />
        <span>{isExporting ? "Đang tạo thẻ ảnh…" : CSR_EXECUTIVE_CARD_EXPORT_BUTTON_LABEL}</span>
      </Button>
      <span role="status" aria-live="polite" aria-atomic="true" data-csr-executive-card-status="" className="sr-only">
        {statusMessage}
      </span>
    </span>
  )
}
