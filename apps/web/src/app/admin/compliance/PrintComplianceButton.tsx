"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Triggers the browser A4 print/save-PDF dialog for `/admin/compliance`
 * using the route-scoped `ADMIN_COMPLIANCE_A4_PRINT_CSS` stylesheet
 * (DOS/Give#1327, surfaced by DOS/Give#1740).
 *
 * Strictly zero PII, analytics, storage, cookies, or network side effects.
 */
export function PrintComplianceButton({ className }: { className?: string }) {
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
      aria-label="In / Lưu PDF bảng giám sát tuân thủ Nghị định 93"
      data-print-compliance-button=""
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden="true" />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
