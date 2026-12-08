"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"

/** Triggers the browser print dialog so visitors can print or save an A4 PDF dossier. */
export function PrintReportButton() {
  return (
    <Button variant="primary" size="sm" onClick={() => window.print()}>
      <PrinterIcon aria-hidden />
      <span>In / Lưu hồ sơ PDF</span>
    </Button>
  )
}
