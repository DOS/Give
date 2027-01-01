"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

import { printWithoutQueryParam } from "../_components/print-without-query"

/**
 * Triggers the browser A4 print/save-PDF dialog for `/admin/refunds`
 * using the route-scoped `ADMIN_REFUNDS_A4_PRINT_CSS` stylesheet
 * (DOS/Give#1338, surfaced by DOS/Give#1752).
 *
 * Strictly zero PII, analytics, storage, cookies, or network side effects.
 */
export function PrintRefundsAdminButton({ className }: { className?: string }) {
  function handlePrint() {
    printWithoutQueryParam()
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-label="In / Lưu PDF danh sách hoàn tiền"
      data-print-refunds-admin-button=""
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden="true" />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
