"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/** Triggers the browser A4 print/save-PDF dialog for `/chien-dich/[slug]/sao-ke` (DOS/Give#336, #768). */
export function PrintStatementButton({ className }: { className?: string } = {}) {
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
      aria-label="In / Lưu PDF A4 — sao kê công khai"
      className={cn("max-sm:min-h-11", "print:hidden", className)}
      onClick={handlePrint}
    >
      <PrinterIcon aria-hidden />
      <span>In / Lưu PDF A4</span>
    </Button>
  )
}
