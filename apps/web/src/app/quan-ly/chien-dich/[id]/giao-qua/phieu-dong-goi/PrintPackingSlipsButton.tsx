"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"

/**
 * Triggers the browser's native print / Save as PDF dialog for A4 packing slips
 * and shipping manifest (DOS/Give#420). Hidden under `@media print`.
 */
export function PrintPackingSlipsButton({
  disabled = false,
  label = "In / Lưu phiếu đóng gói (A4 PDF)",
}: {
  disabled?: boolean
  label?: string
}) {
  return (
    <Button
      type="button"
      variant="primary"
      size="md"
      disabled={disabled}
      onClick={() => window.print()}
      className="print:hidden"
    >
      <PrinterIcon aria-hidden />
      <span>{label}</span>
    </Button>
  )
}
