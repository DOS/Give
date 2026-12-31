"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import type { StatementCardInput } from "@/lib/statement-card-canvas"
import { cn } from "@/lib/utils"

export const STATEMENT_CARD_BUTTON_LABEL = "Tải thẻ sao kê PNG (1080×1080)"

export interface StatementCardExportButtonProps {
  readonly input: StatementCardInput
  readonly className?: string
}

function preloadStatementCardChunks(): void {
  if (typeof window !== "undefined") {
    void import("@/lib/statement-card-canvas").catch(() => {})
    void import("@/lib/canvas-cards").catch(() => {})
  }
}

/**
 * 1-click 1080x1080 PNG Statement Transparency Card export button for
 * `/chien-dich/[slug]/sao-ke` (Give v119D, DOS/Give#1591).
 *
 * - 100% browser-local Canvas 2D with lazy dynamic `import()`, zero network
 *   requests on export, and 0 VND Vercel AI Gateway spend.
 * - Explicit `typeof document === "undefined"` guard before AND after
 *   `await waitForCanvasFonts()`.
 * - Enforces Decree 13 zero-PII, zero-`GV...`, `#1208` neutrality, exact BigInt
 *   VND separation, and `<= 99%` explained-ratio cap via
 *   `buildStatementCardModel` (fail-closed on invalid slugs or tainted
 *   copy).
 * - Secondary `min-h-11` button with `print:hidden`, self-contained
 *   `aria-live="polite"` status region, `busyRef` double-click guard,
 *   `mountedRef` unmount guard, and zero-PII GA4 `share_click` tracking.
 */
export function StatementCardExportButton({ input, className }: StatementCardExportButtonProps) {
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

  function reportExportFailure() {
    setStatusMessage("Không tạo được thẻ sao kê PNG lúc này. Bạn có thể thử lại hoặc chia sẻ liên kết.")
    toast({ title: "Không tạo được thẻ sao kê PNG lúc này", tone: "danger" })
  }

  async function handleExportCard() {
    if (busyRef.current) return
    if (typeof document === "undefined") {
      setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ sao kê PNG.")
      return
    }

    busyRef.current = true
    setIsExporting(true)
    setStatusMessage("")

    try {
      const [{ shareOrDownloadCanvasPng, waitForCanvasFonts }, { buildStatementCardModel, renderStatementCardCanvas }] =
        await Promise.all([import("@/lib/canvas-cards"), import("@/lib/statement-card-canvas")])
      if (!mountedRef.current) return

      await waitForCanvasFonts()
      if (!mountedRef.current) return

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ sao kê PNG.")
        return
      }

      const model = buildStatementCardModel(input)
      if (!model) {
        reportExportFailure()
        return
      }

      const canvas = document.createElement("canvas")
      const rendered = renderStatementCardCanvas(canvas, model)
      if (!rendered) {
        reportExportFailure()
        return
      }

      const outcome = await shareOrDownloadCanvasPng(canvas, {
        filename: model.filename,
        title: `Sao kê: ${model.campaignTitle}`,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "campaign" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ sao kê PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ sao kê PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "campaign" })
        setStatusMessage(`Đã tải thẻ sao kê PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã tải thẻ sao kê PNG sắc nét", tone: "success" })
      } else if (outcome === null) {
        reportExportFailure()
      }
    } catch {
      if (mountedRef.current) reportExportFailure()
    } finally {
      busyRef.current = false
      if (mountedRef.current) setIsExporting(false)
    }
  }

  return (
    <span className={cn("flex items-center max-sm:w-full sm:inline-flex print:hidden", className)}>
      <Button
        variant="secondary"
        onMouseEnter={preloadStatementCardChunks}
        onFocus={preloadStatementCardChunks}
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-statement-card=""
        className="min-h-11 w-full py-2 text-center print:hidden [&_svg]:shrink-0"
      >
        <ImageIcon width={20} height={20} />
        {isExporting ? "Đang tạo thẻ ảnh…" : STATEMENT_CARD_BUTTON_LABEL}
      </Button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-statement-card-status="">
        {statusMessage}
      </span>
    </span>
  )
}
