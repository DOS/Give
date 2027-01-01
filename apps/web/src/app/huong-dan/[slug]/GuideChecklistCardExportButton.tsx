"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import type { GuideChecklistCardInput } from "@/lib/guide-card-canvas"
import { cn } from "@/lib/utils"

type GuideChecklistCardModules = readonly [
  typeof import("@/lib/canvas-cards"),
  typeof import("@/lib/guide-card-canvas"),
]

let cachedGuideChecklistCardModulesPromise: Promise<GuideChecklistCardModules> | null = null

function loadGuideChecklistCardModules(): Promise<GuideChecklistCardModules> {
  if (!cachedGuideChecklistCardModulesPromise) {
    cachedGuideChecklistCardModulesPromise = Promise.all([
      import("@/lib/canvas-cards"),
      import("@/lib/guide-card-canvas"),
    ]).catch((error: unknown) => {
      cachedGuideChecklistCardModulesPromise = null
      throw error
    })
  }
  return cachedGuideChecklistCardModulesPromise
}

function preloadGuideChecklistCardChunks(): void {
  if (typeof window !== "undefined") {
    void loadGuideChecklistCardModules().catch(() => {})
  }
}

export const GUIDE_CHECKLIST_CARD_BUTTON_LABEL = "Tải thẻ ảnh tóm tắt PNG (Zalo / FB)"

export interface GuideChecklistCardExportButtonProps {
  /** Lean single-guide checklist slice serialized from the server page (zero full-catalog client bundle import). */
  readonly guide: GuideChecklistCardInput
  /** Optional extra layout classes for the button wrapper. */
  readonly className?: string
}

/**
 * Secondary 1-click 1080x1080 PNG Guide Visual Checklist Card export button for
 * `/huong-dan/[slug]` (Give v115E, DOS/Give#1550).
 *
 * - 100% browser-local HTML5 Canvas rendering derived strictly from static
 *   `PUBLIC_GUIDES` data; zero network requests, 0 VND AI Gateway spend.
 * - Mobile Web Share Level 2 native share sheet with automatic Firefox-safe
 *   desktop PNG download via `shareOrDownloadCanvasPng`.
 * - Self-contained `aria-live="polite"` status region, `min-h-11` tap target,
 *   `print:hidden`, rapid double-click + unmount guards, and allowlisted GA4
 *   `share_click` tracking.
 */
export function GuideChecklistCardExportButton({ guide, className }: GuideChecklistCardExportButtonProps) {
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
      const [
        { shareOrDownloadCanvasPng, waitForCanvasFonts },
        { buildGuideChecklistCardFilename, buildGuideChecklistCardModel, renderGuideChecklistCardCanvas },
      ] = await loadGuideChecklistCardModules()
      if (!mountedRef.current) return

      await waitForCanvasFonts()
      if (!mountedRef.current) return

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const model = buildGuideChecklistCardModel(guide)
      if (!model) {
        if (!mountedRef.current) return
        const msg = "Không tìm thấy nội dung hướng dẫn hợp lệ để tạo thẻ ảnh PNG lúc này."
        setStatusMessage(msg)
        toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
        return
      }

      const canvas = document.createElement("canvas")
      const rendered = renderGuideChecklistCardCanvas(canvas, model)
      if (!rendered) {
        if (!mountedRef.current) return
        const msg = "Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể chia sẻ đường dẫn hướng dẫn."
        setStatusMessage(msg)
        toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
        return
      }

      const filename = buildGuideChecklistCardFilename(model.slug)
      const outcome = await shareOrDownloadCanvasPng(canvas, {
        filename,
        title: model.title,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "other" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh tóm tắt hướng dẫn PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh hướng dẫn PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh tóm tắt hướng dẫn PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã tải thẻ ảnh tóm tắt hướng dẫn PNG", tone: "success" })
      } else if (outcome === null) {
        const msg = "Trình duyệt không thể xuất tệp ảnh PNG lúc này. Bạn có thể chia sẻ đường dẫn hướng dẫn."
        setStatusMessage(msg)
        toast({ title: "Không xuất được tệp ảnh PNG lúc này", tone: "danger" })
      }
    } catch {
      if (!mountedRef.current) return
      const msg = "Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc chia sẻ đường dẫn hướng dẫn."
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
    <span className={cn("inline-flex w-full items-center print:hidden", className)}>
      <Button
        variant="secondary"
        onPointerEnter={preloadGuideChecklistCardChunks}
        onFocus={preloadGuideChecklistCardChunks}
        onTouchStart={preloadGuideChecklistCardChunks}
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-guide-card={guide.id}
        className="min-h-11 w-full print:hidden"
      >
        <ImageIcon width={20} height={20} className="shrink-0" />
        {isExporting ? "Đang tạo thẻ ảnh…" : GUIDE_CHECKLIST_CARD_BUTTON_LABEL}
      </Button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-guide-card-status>
        {statusMessage}
      </span>
    </span>
  )
}
