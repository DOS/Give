"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Triggers the browser A4 print/save-PDF dialog for `/admin/unmatched` using
 * the route-scoped `ADMIN_UNMATCHED_A4_PRINT_CSS` stylesheet (DOS/Give#1349,
 * surfaced by DOS/Give#1751).
 *
 * Strictly zero PII, analytics, storage, cookies, or network side effects.
 */
export function PrintUnmatchedAdminButton({ className }: { className?: string }) {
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
      aria-label="In / Lưu PDF hàng chờ giao dịch chưa khớp"
      data-print-unmatched-admin-button=""
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden="true" />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
