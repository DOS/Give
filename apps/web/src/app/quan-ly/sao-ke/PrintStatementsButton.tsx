"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Triggers the browser A4 print/save-PDF dialog for the route-scoped
 * `STATEMENT_HUB_A4_PRINT_CSS` (`/quan-ly/sao-ke`) and
 * `STATEMENT_BATCH_A4_PRINT_CSS` (`/quan-ly/sao-ke/[batchId]`) layouts
 * (DOS/Give#1680). Pure client action with zero PII, analytics, storage,
 * or network side effects.
 */
export function PrintStatementsButton({ className }: { className?: string }) {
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
      className={cn("min-h-11 print:hidden", className)}
      onClick={handlePrint}
    >
      <PrinterIcon aria-hidden />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
