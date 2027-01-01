"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/**
 * Opens the browser print/save-PDF dialog for `/quan-ly/tai-khoan`, laid out by
 * the route-scoped `RECEIVING_ACCOUNTS_A4_PRINT_CSS` in `page.tsx`
 * (DOS/Give#1690). No PII, analytics, storage, or network side effects.
 */
export function PrintAccountsButton({ className }: { className?: string }) {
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
      aria-label="In / Lưu PDF danh sách tài khoản nhận tiền"
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
