"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import type { CsrBriefCardInput } from "@/lib/csr-card-canvas"

type CsrCardModules = readonly [typeof import("@/lib/canvas-cards"), typeof import("@/lib/csr-card-canvas")]

let cachedCsrCardModulesPromise: Promise<CsrCardModules> | null = null

function loadCsrCardModules(): Promise<CsrCardModules> {
  if (!cachedCsrCardModulesPromise) {
    cachedCsrCardModulesPromise = Promise.all([import("@/lib/canvas-cards"), import("@/lib/csr-card-canvas")]).catch(
      (error: unknown) => {
        cachedCsrCardModulesPromise = null
        throw error
      }
    )
  }
  return cachedCsrCardModulesPromise
}

function preloadCsrCardChunks(): void {
  if (typeof window !== "undefined") {
    void loadCsrCardModules().catch(() => {})
  }
}

export const CSR_CARD_EXPORT_BUTTON_LABEL = "Tải thẻ ảnh CSR PNG"

export interface CsrCardExportButtonProps {
  readonly input: CsrBriefCardInput
}

/**
 * 1-click 1080×1080 PNG Corporate CSR 1:1 Impact Brief Card export button for
 * `/de-xuat-csr` (Give v114C, DOS/Give#1537).
 *
 * - 100% browser-local HTML5 Canvas rendering with zero network requests and
 *   zero `localStorage` writes.
 * - Strict Decree 13 zero-PII isolation: accepts only `CsrBriefCardInput`
 *   (never `contactName`, `contactEmail`, or `contactPhone`).
 * - Supports mobile native OS share sheet (Web Share Level 2) and automatic
 *   Firefox-safe desktop PNG download via `shareOrDownloadCanvasPng`.
 * - Self-contained `aria-live="polite"` status region, `min-h-11` tap target,
 *   `print:hidden`, and allowlisted zero-PII GA4 `share_click` tracking.
 */
export function CsrCardExportButton({ input }: CsrCardExportButtonProps) {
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
        { buildCsrBriefCardFilename, buildCsrBriefCardModel, renderCsrBriefCardCanvas },
      ] = await loadCsrCardModules()
      if (!mountedRef.current) return

      await waitForCanvasFonts()
      if (!mountedRef.current) return

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const model = buildCsrBriefCardModel(input)
      const canvas = document.createElement("canvas")
      const rendered = renderCsrBriefCardCanvas(canvas, model)
      if (!rendered) {
        if (!mountedRef.current) return
        const msg =
          "Trình duyệt không hỗ trợ tạo thẻ ảnh PNG lúc này. Bạn có thể dùng nút Sao chép hoặc In / Lưu PDF A4."
        setStatusMessage(msg)
        toast({ title: "Không tạo được thẻ ảnh CSR PNG lúc này", tone: "danger" })
        return
      }

      const filename = buildCsrBriefCardFilename(input)
      const outcome = await shareOrDownloadCanvasPng(canvas, {
        filename,
        title: model.campaignTitle,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "other" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ ảnh đề xuất CSR PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh CSR PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh đề xuất CSR PNG 1080×1080 (${filename}).`)
        toast({ title: "Đã tải thẻ ảnh CSR PNG sắc nét", tone: "success" })
      } else if (outcome === null) {
        const msg = "Trình duyệt không thể xuất tệp ảnh PNG lúc này. Bạn có thể dùng nút Sao chép hoặc In / Lưu PDF A4."
        setStatusMessage(msg)
        toast({ title: "Không xuất được tệp ảnh PNG lúc này", tone: "danger" })
      }
    } catch {
      if (!mountedRef.current) return
      const msg = "Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc dùng nút Sao chép văn bản."
      setStatusMessage(msg)
      toast({ title: "Không tạo được thẻ ảnh CSR PNG lúc này", tone: "danger" })
    } finally {
      busyRef.current = false
      if (mountedRef.current) {
        setIsExporting(false)
      }
    }
  }

  return (
    <span className="inline-flex items-center print:hidden">
      <Button
        variant="secondary"
        onPointerEnter={preloadCsrCardChunks}
        onFocus={preloadCsrCardChunks}
        onTouchStart={preloadCsrCardChunks}
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-csr-card
        className="min-h-11 print:hidden"
      >
        <ImageIcon width={20} height={20} />
        {isExporting ? "Đang tạo thẻ ảnh…" : CSR_CARD_EXPORT_BUTTON_LABEL}
      </Button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-csr-card-status>
        {statusMessage}
      </span>
    </span>
  )
}
