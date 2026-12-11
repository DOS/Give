"use client"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import type { PrintablePosterSize } from "@/lib/campaign-poster"

/** Triggers the browser print dialog so organizers and ambassadors can print or save an A4/A5 PDF poster. */
export function PrintPosterButton({ size }: { size: PrintablePosterSize }) {
  return (
    <Button variant="primary" size="sm" onClick={() => window.print()}>
      <PrinterIcon aria-hidden />
      <span>{size === "a5" ? "In / Lưu PDF (A5)" : "In / Lưu PDF (A4)"}</span>
    </Button>
  )
}
