"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"

/** Triggers the browser print dialog so donors can print or save an A4 PDF annual giving dossier. */
export function PrintAnnualReportButton() {
  return (
    <Button variant="primary" size="sm" onClick={() => window.print()}>
      <PrinterIcon aria-hidden />
      <span>In / Lưu PDF (A4)</span>
    </Button>
  )
}
