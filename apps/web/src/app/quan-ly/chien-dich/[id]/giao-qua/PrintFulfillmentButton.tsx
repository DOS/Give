"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Triggers the browser A4 print/save-PDF dialog for `/quan-ly/chien-dich/[id]/giao-qua`
 * using the route-scoped `ORGANIZER_FULFILLMENT_A4_PRINT_CSS` stylesheet (DOS/Give#1299,
 * surfaced by DOS/Give#1712).
 *
 * Strictly zero PII, analytics, storage, cookies, or network side effects.
 */
export function PrintFulfillmentButton({ className }: { className?: string }) {
  function handlePrint() {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
    }
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-label="In / Lưu PDF danh sách tiến độ giao quà"
      data-print-fulfillment-button=""
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden="true" />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
