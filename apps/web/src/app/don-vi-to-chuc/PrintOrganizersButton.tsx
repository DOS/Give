"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Triggers the browser A4 print/save-PDF dialog for `/don-vi-to-chuc`
 * using the route-scoped `ORGANIZERS_A4_PRINT_CSS` stylesheet
 * (DOS/Give#1337, surfaced by DOS/Give#1728).
 *
 * Strictly zero PII, analytics, storage, or network side effects.
 */
export function PrintOrganizersButton({ className }: { className?: string }) {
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
      aria-label="In / Lưu PDF trang dành cho tổ chức"
      data-print-organizers-button=""
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden="true" />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
