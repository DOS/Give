"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import type { CsrCertificateCardInput } from "@/lib/csr-certificate-card-canvas"
import { cn } from "@/lib/utils"

export const CSR_CERTIFICATE_CARD_BUTTON_LABEL = "Tải thẻ chứng nhận PNG (1080×1080)"

export interface CsrCertificateCardExportButtonProps {
  readonly input: CsrCertificateCardInput
  readonly className?: string
}

function preloadCsrCertificateCardChunks(): void {
  if (typeof window !== "undefined") {
    void import("@/lib/csr-certificate-card-canvas").catch(() => {})
    void import("@/lib/canvas-cards").catch(() => {})
  }
}

/**
 * 1-click 1080x1080 PNG CSR Impact Certificate Proof Card export button for
 * `/chien-dich/[slug]/doi-ung` (Give v117C, DOS/Give#1569).
 *
 * - 100% browser-local Canvas 2D with lazy dynamic `import()`, zero network
 *   requests on export, and 0 VND Vercel AI Gateway spend.
 * - Explicit `typeof document === "undefined"` guard before
 *   `document.createElement("canvas")`.
 * - Strictly separates bank-reconciled settled inflows from pending
 *   commitments via `buildCsrCertificateCardModel` (fail-closed on
 *   contradictory props, PII, or `GV…` codes).
 * - Secondary `min-h-11` button with `print:hidden`, self-contained
 *   `aria-live="polite"` status region, `busyRef` double-click guard,
 *   `mountedRef` unmount guard, and zero-PII GA4 `share_click` tracking.
 */
export function CsrCertificateCardExportButton({ input, className }: CsrCertificateCardExportButtonProps) {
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
    setStatusMessage("Không tạo được thẻ chứng nhận PNG lúc này. Bạn có thể thử lại hoặc sao chép bản công bố.")
    toast({ title: "Không tạo được thẻ chứng nhận PNG lúc này", tone: "danger" })
  }

  async function handleExportCard() {
    if (busyRef.current) return
    if (typeof document === "undefined") {
      setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ chứng nhận PNG.")
      return
    }

    busyRef.current = true
    setIsExporting(true)
    setStatusMessage("")

    try {
      const [
        { shareOrDownloadCanvasPng, waitForCanvasFonts },
        { buildCsrCertificateCardModel, renderCsrCertificateCardCanvas },
      ] = await Promise.all([import("@/lib/canvas-cards"), import("@/lib/csr-certificate-card-canvas")])
      if (!mountedRef.current) return

      await waitForCanvasFonts()
      if (!mountedRef.current) return

      const model = buildCsrCertificateCardModel(input)
      if (!model) {
        reportExportFailure()
        return
      }

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ chứng nhận PNG.")
        return
      }

      const canvas = document.createElement("canvas")
      const rendered = renderCsrCertificateCardCanvas(canvas, model)
      if (!rendered) {
        reportExportFailure()
        return
      }

      const outcome = await shareOrDownloadCanvasPng(canvas, {
        filename: model.filename,
        title: model.campaignTitle,
        preferShare: true,
      })
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "report" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ chứng nhận CSR PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ chứng nhận PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "report" })
        setStatusMessage(`Đã tải thẻ chứng nhận CSR PNG 1080×1080 (${model.filename}).`)
        toast({ title: "Đã tải thẻ chứng nhận PNG sắc nét", tone: "success" })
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
    <span className={cn("inline-flex items-center max-sm:w-full print:hidden", className)}>
      <Button
        variant="secondary"
        onMouseEnter={preloadCsrCertificateCardChunks}
        onFocus={preloadCsrCertificateCardChunks}
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-csr-certificate-card=""
        className="min-h-11 w-full py-2 text-center print:hidden [&_svg]:shrink-0"
      >
        <ImageIcon width={20} height={20} />
        {isExporting ? "Đang tạo thẻ ảnh…" : CSR_CERTIFICATE_CARD_BUTTON_LABEL}
      </Button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-csr-certificate-card-status="">
        {statusMessage}
      </span>
    </span>
  )
}
