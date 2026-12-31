"use client"

import { useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import {
  buildBudgetProofCardFilename,
  buildBudgetProofCardModel,
  renderBudgetProofCardCanvas,
} from "@/lib/budget-card-canvas"
import type { BudgetPlanDraft, BudgetPlanEvaluation } from "@/lib/budget-planner"
import { shareOrDownloadCanvasPng, waitForCanvasFonts } from "@/lib/canvas-cards"

export const BUDGET_CARD_EXPORT_BUTTON_LABEL = "Tải thẻ ảnh PNG (Zalo / FB)"

export interface BudgetCardExportButtonProps {
  readonly draft: BudgetPlanDraft
  readonly evaluation: BudgetPlanEvaluation
}

/**
 * 1-click 1080×1080 PNG Budget Proof Card export button for `/du-toan`
 * (Give v113D, DOS/Give#1527).
 *
 * - 100% browser-local HTML5 Canvas rendering with zero network requests.
 * - Supports mobile native OS share sheet (Web Share Level 2) and automatic
 *   Firefox-safe desktop PNG download via `shareOrDownloadCanvasPng`.
 * - Self-contained `aria-live="polite"` status region, `min-h-11` tap target,
 *   `print:hidden`, and allowlisted zero-PII GA4 `share_click` tracking.
 */
export function BudgetCardExportButton({ draft, evaluation }: BudgetCardExportButtonProps) {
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
      const model = buildBudgetProofCardModel(draft, evaluation)
      const canvas = document.createElement("canvas")
      const rendered = renderBudgetProofCardCanvas(canvas, model)
      if (!rendered) {
        const msg =
          "Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể dùng nút Sao chép hoặc In / Lưu PDF A4."
        setStatusMessage(msg)
        toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
        return
      }

      const filename = buildBudgetProofCardFilename(draft)
      const outcome = await shareOrDownloadCanvasPng(canvas, {
        filename,
        title: model.campaignTitle,
        preferShare: true,
      })

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "other" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh dự toán PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh dự toán PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh dự toán PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã tải thẻ ảnh dự toán PNG sắc nét", tone: "success" })
      } else if (outcome === null) {
        const msg = "Trình duyệt không thể xuất tệp ảnh PNG lúc này. Bạn có thể dùng nút Sao chép hoặc In / Lưu PDF A4."
        setStatusMessage(msg)
        toast({ title: "Không xuất được tệp ảnh PNG lúc này", tone: "danger" })
      }
    } catch {
      const msg = "Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc dùng nút Sao chép văn bản."
      setStatusMessage(msg)
      toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
    } finally {
      busyRef.current = false
      setIsExporting(false)
    }
  }

  return (
    <span className="inline-flex items-center print:hidden">
      <Button
        variant="secondary"
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-budget-card
        className="min-h-11 print:hidden"
      >
        <ImageIcon width={20} height={20} />
        {isExporting ? "Đang tạo thẻ ảnh…" : BUDGET_CARD_EXPORT_BUTTON_LABEL}
      </Button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-budget-card-status>
        {statusMessage}
      </span>
    </span>
  )
}
