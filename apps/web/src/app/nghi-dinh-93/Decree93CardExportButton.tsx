"use client"

import { useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { shareOrDownloadCanvasPng, waitForCanvasFonts } from "@/lib/canvas-cards"
import {
  buildDecree93ProofCardFilename,
  buildDecree93ProofCardModel,
  renderDecree93ProofCardCanvas,
} from "@/lib/decree-93-card-canvas"
import type { Decree93DateRangeEvaluation, Decree93Evaluation, Decree93OrganizerType } from "@/lib/decree-93-checklist"
import { cn } from "@/lib/utils"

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
      await waitForCanvasFonts()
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
      const msg = "Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc dùng nút Chép cam kết văn bản."
      setStatusMessage(msg)
      toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
    } finally {
      busyRef.current = false
      setIsExporting(false)
    }
  }

  return (
    <span className={cn("inline-flex items-center print:hidden", className)}>
      <Button
        variant="secondary"
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-decree93-card
        className={cn("min-h-11 print:hidden", className)}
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
