"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

import { printWithoutQueryParam } from "../_components/print-without-query"

/**
 * Triggers the browser A4 print/save-PDF dialog for `/admin/reports`
 * using the route-scoped `ADMIN_REPORTS_A4_PRINT_CSS` stylesheet
 * (DOS/Give#1360, surfaced by DOS/Give#1764).
 *
 * Strictly zero PII, analytics, storage, cookies, or network side effects.
 */
export function PrintReportsButton({ className }: { className?: string }) {
  function handlePrint() {
    printWithoutQueryParam()
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-label="In / Lưu PDF bảng báo cáo chiến dịch"
      data-print-reports-button=""
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden="true" />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
