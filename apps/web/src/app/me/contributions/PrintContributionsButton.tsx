"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"

/** Triggers the browser print dialog so donors can print or save a PDF contribution summary. */
export function PrintContributionsButton() {
  return (
    <Button variant="secondary" size="sm" onClick={() => window.print()}>
      <PrinterIcon aria-hidden />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
