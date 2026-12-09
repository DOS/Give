"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"

/** Triggers the browser print dialog so ambassadors can print or save their A4 Impact Certificate as PDF. */
export function PrintCertificateButton() {
  return (
    <Button variant="primary" size="sm" onClick={() => window.print()}>
      <PrinterIcon aria-hidden />
      <span>In / Lưu PDF (A4)</span>
    </Button>
  )
}
