"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Triggers the browser A4 print/save-PDF dialog for the route-scoped
 * `ADMIN_AUDIT_A4_PRINT_CSS` (`/admin/audit`) layout (DOS/Give#1739). Pure
 * client action with zero PII, analytics, storage, or network side effects.
 */
export function PrintAuditButton({ className }: { className?: string }) {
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
      aria-label="In / Lưu PDF nhật ký kiểm toán"
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden="true" />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
