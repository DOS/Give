"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"

/** Triggers the browser print dialog so visitors can print or save an A4 PDF dossier. */
export function PrintReportButton() {
  function handlePrint() {
    recordGaPublicEvent("report_print_click", { doc_type: "decree93_report" })
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
    }
  }

  return (
    <Button variant="primary" size="sm" onClick={handlePrint}>
      <PrinterIcon aria-hidden />
      <span>In / Lưu hồ sơ PDF</span>
    </Button>
  )
}
