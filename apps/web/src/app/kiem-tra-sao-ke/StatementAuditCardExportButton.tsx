"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import type { StatementCheckResult } from "@/lib/statement-checker/types"
import { cn } from "@/lib/utils"

type StatementAuditCardModules = readonly [
  typeof import("@/lib/canvas-cards"),
  typeof import("@/lib/statement-checker/audit-card-canvas"),
]

let cachedStatementAuditCardModulesPromise: Promise<StatementAuditCardModules> | null = null

function loadStatementAuditCardModules(): Promise<StatementAuditCardModules> {
  if (!cachedStatementAuditCardModulesPromise) {
    cachedStatementAuditCardModulesPromise = Promise.all([
      import("@/lib/canvas-cards"),
      import("@/lib/statement-checker/audit-card-canvas"),
    ]).catch((error: unknown) => {
      cachedStatementAuditCardModulesPromise = null
      throw error
    })
  }
  return cachedStatementAuditCardModulesPromise
}

function preloadStatementAuditCardChunks(): void {
  if (typeof window !== "undefined") {
    void loadStatementAuditCardModules().catch(() => {})
  }
}

export const STATEMENT_AUDIT_CARD_EXPORT_BUTTON_LABEL = "Tải thẻ ảnh PNG (Zalo / FB)"

export interface StatementAuditCardExportButtonProps {
  readonly result: StatementCheckResult
  readonly sha256Hex?: string | null
  readonly disabled?: boolean
  readonly className?: string
}

/**
 * 1-click 1080x1080 PNG Public Statement Audit Proof Card export button for
 * `/kiem-tra-sao-ke` (Give v115C, DOS/Give#1548).
 *
 * - 100% browser-local HTML5 Canvas rendering with zero network requests.
 * - Supports mobile native OS share sheet (Web Share Level 2) and automatic
 *   Firefox-safe desktop PNG download via `shareOrDownloadCanvasPng`.
 * - Self-contained `aria-live="polite"` status region, `min-h-11` tap target,
 *   `print:hidden`, and allowlisted zero-PII GA4 `share_click` tracking.
 */
export function StatementAuditCardExportButton({
  result,
  sha256Hex = null,
  disabled = false,
  className,
}: StatementAuditCardExportButtonProps) {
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

  const isUnavailable =
    disabled || result.rows.length === 0 || !Number.isFinite(result.summary.totalRows) || result.summary.totalRows <= 0

  async function handleExportCard() {
    if (busyRef.current || isUnavailable) return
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
        { buildStatementAuditCardFilename, buildStatementAuditCardModel, renderStatementAuditCardCanvas },
      ] = await loadStatementAuditCardModules()
      if (!mountedRef.current) return

      await waitForCanvasFonts()
      if (!mountedRef.current) return

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const model = buildStatementAuditCardModel(result, { sha256Hex })
      const canvas = document.createElement("canvas")
      const rendered = renderStatementAuditCardCanvas(canvas, model)
      if (!rendered) {
        const msg =
          "Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể dùng nút Tải CSV hoặc In biên bản A4 / PDF."
        setStatusMessage(msg)
        toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
        return
      }

      const filename = buildStatementAuditCardFilename(result)
      const outcome = await shareOrDownloadCanvasPng(canvas, {
        filename,
        title: model.title,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "statement_checker" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh báo cáo sao kê PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh báo cáo sao kê PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "statement_checker" })
        setStatusMessage(`Đã tải thẻ ảnh báo cáo sao kê PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã tải thẻ ảnh báo cáo sao kê PNG sắc nét", tone: "success" })
      } else if (outcome === null) {
        const msg =
          "Trình duyệt không thể xuất tệp ảnh PNG lúc này. Bạn có thể dùng nút Tải CSV hoặc In biên bản A4 / PDF."
        setStatusMessage(msg)
        toast({ title: "Không xuất được tệp ảnh PNG lúc này", tone: "danger" })
      }
    } catch {
      if (!mountedRef.current) return
      const msg = "Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc dùng nút Tải CSV / In biên bản A4."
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
        type="button"
        variant="secondary"
        size="md"
        onPointerEnter={preloadStatementAuditCardChunks}
        onFocus={preloadStatementAuditCardChunks}
        onTouchStart={preloadStatementAuditCardChunks}
        onClick={() => void handleExportCard()}
        disabled={isExporting || isUnavailable}
        aria-busy={isExporting}
        data-export-statement-audit-card=""
        className="min-h-11 max-sm:w-full print:hidden"
      >
        <ImageIcon width={18} height={18} />
        <span>{isExporting ? "Đang tạo thẻ ảnh…" : STATEMENT_AUDIT_CARD_EXPORT_BUTTON_LABEL}</span>
      </Button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-statement-audit-card-status="">
        {statusMessage}
      </span>
    </span>
  )
}
