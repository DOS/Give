"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

import { printWithoutQueryParam } from "../_components/print-without-query"

/**
 * Triggers the browser A4 print/save-PDF dialog for `/admin/accounts`
 * using the route-scoped `ADMIN_ACCOUNTS_A4_PRINT_CSS` stylesheet
 * (DOS/Give#1349, surfaced by DOS/Give#1763).
 *
 * Strictly zero PII, analytics, storage, cookies, or network side effects.
 */
export function PrintAccountsButton({ className }: { className?: string }) {
  function handlePrint() {
    printWithoutQueryParam()
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-label="In / Lưu PDF bảng xác minh tài khoản nhận"
      data-print-accounts-button=""
      className={cn("min-h-11 print:hidden [&_svg]:shrink-0", className)}
      onClick={handlePrint}
    >
      <PrinterIcon width={16} height={16} aria-hidden="true" />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
