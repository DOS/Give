"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import type { Decree93DateRangeEvaluation, Decree93Evaluation, Decree93OrganizerType } from "@/lib/decree-93-checklist"
import { cn } from "@/lib/utils"

type Decree93CardModules = readonly [typeof import("@/lib/canvas-cards"), typeof import("@/lib/decree-93-card-canvas")]

let cachedDecree93CardModulesPromise: Promise<Decree93CardModules> | null = null

function loadDecree93CardModules(): Promise<Decree93CardModules> {
  if (!cachedDecree93CardModulesPromise) {
    cachedDecree93CardModulesPromise = Promise.all([
      import("@/lib/canvas-cards"),
      import("@/lib/decree-93-card-canvas"),
    ]).catch((error: unknown) => {
      cachedDecree93CardModulesPromise = null
      throw error
    })
  }
  return cachedDecree93CardModulesPromise
}

function preloadDecree93CardChunks(): void {
  if (typeof window !== "undefined") {
    void loadDecree93CardModules().catch(() => {})
  }
}

export const DECREE_93_CARD_EXPORT_BUTTON_LABEL = "Tải thẻ ảnh PNG (Zalo / FB)"

export interface Decree93CardExportButtonProps {
  /** Live checklist evaluation snapshot (zero Mẫu 1/2 PII fields). */
  readonly evaluation: Pick<Decree93Evaluation, "score" | "total" | "percentage" | "tier" | "phaseScores">
  /** Optional organizer classification (`Cá nhân` / `Tổ chức` / unspecified). */
  readonly organizerType?: Decree93OrganizerType | null
  /** Optional evaluated 90-day receiving-window status (never raw date input text). */
  readonly dateRange?: Decree93DateRangeEvaluation | null
  /** Optional draft campaign title ONLY (scrubbed fail-closed before drawing/filename). */
  readonly campaignTitle?: string | null
  /** Optional extra button layout classes (e.g. `max-md:w-full`). */
  readonly className?: string
}

/**
 * 1-click 1080×1080 PNG Decree 93 Readiness Proof Card export button for
 * `/nghi-dinh-93` (Give v114B, DOS/Give#1536).
 *
 * - 100% browser-local HTML5 Canvas rendering with zero network requests.
 * - Strict Decree 13 zero-PII boundary: never accepts `organizerName`,
 *   `targetLocality`, or `bankAccountInfo` from Mẫu 1/2.
 * - Supports mobile native OS share sheet (Web Share Level 2) and automatic
 *   Firefox-safe desktop PNG download via `shareOrDownloadCanvasPng`.
 * - Self-contained `aria-live="polite"` status region, `min-h-11` tap target,
 *   `print:hidden`, and allowlisted zero-PII GA4 `share_click` tracking.
 */
export function Decree93CardExportButton({
  evaluation,
  organizerType,
  dateRange,
  campaignTitle,
  className,
}: Decree93CardExportButtonProps) {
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
        { buildDecree93ProofCardFilename, buildDecree93ProofCardModel, renderDecree93ProofCardCanvas },
      ] = await loadDecree93CardModules()
      if (!mountedRef.current) return

      await waitForCanvasFonts()
      if (!mountedRef.current) return

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const model = buildDecree93ProofCardModel({
        evaluation,
        organizerType,
        dateRange,
        campaignTitle,
      })
      const canvas = document.createElement("canvas")
      const rendered = renderDecree93ProofCardCanvas(canvas, model)
      if (!rendered) {
        const msg =
          "Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể dùng nút Chép cam kết hoặc In bảng rà soát."
        setStatusMessage(msg)
        toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
        return
      }

      const filename = buildDecree93ProofCardFilename({ campaignTitle })
      const outcome = await shareOrDownloadCanvasPng(canvas, {
        filename,
        title: model.campaignTitle,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "other" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh tự rà soát Nghị định 93 PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh Nghị định 93 PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh tự rà soát Nghị định 93 PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã tải thẻ ảnh tự rà soát Nghị định 93 PNG", tone: "success" })
      } else if (outcome === null) {
        const msg =
          "Trình duyệt không thể xuất tệp ảnh PNG lúc này. Bạn có thể dùng nút Chép cam kết hoặc In bảng rà soát."
        setStatusMessage(msg)
        toast({ title: "Không xuất được tệp ảnh PNG lúc này", tone: "danger" })
      }
    } catch {
      if (!mountedRef.current) return
      const msg = "Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc dùng nút Chép cam kết văn bản."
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
    <span className={cn("inline-flex items-center print:hidden", className)}>
      <Button
        variant="secondary"
        onPointerEnter={preloadDecree93CardChunks}
        onFocus={preloadDecree93CardChunks}
        onTouchStart={preloadDecree93CardChunks}
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-decree93-card
        className="min-h-11 w-full print:hidden"
      >
        <ImageIcon width={20} height={20} />
        {isExporting ? "Đang tạo thẻ ảnh…" : DECREE_93_CARD_EXPORT_BUTTON_LABEL}
      </Button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-decree93-card-status>
        {statusMessage}
      </span>
    </span>
  )
}
