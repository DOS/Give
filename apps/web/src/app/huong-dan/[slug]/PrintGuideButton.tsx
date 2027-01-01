"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Triggers the browser A4 print/save-PDF dialog for `/huong-dan/[slug]`
 * using the route-scoped `GUIDE_DETAIL_A4_PRINT_CSS` stylesheet (DOS/Give#1484,
 * DOS/Give#1699).
 *
 * Strictly zero PII, analytics, storage, or network side effects.
 */
export function PrintGuideButton({ className }: { className?: string }) {
  function handlePrint() {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
    }
  }

  return (
    <Button
      type="button"
      variant="secondary"
      aria-label="In / Lưu PDF hướng dẫn này"
      data-print-guide-button=""
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
