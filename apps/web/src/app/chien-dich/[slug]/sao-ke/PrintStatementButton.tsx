"use client"

import type { MouseEvent } from "react"

import { Button } from "@/components/ui/Button"
import { PrinterIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

/** Triggers the browser A4 print/save-PDF dialog for `/chien-dich/[slug]/sao-ke` (DOS/Give#336, #768, #1052). */
export function PrintStatementButton({ className, menuItem = false }: { className?: string; menuItem?: boolean }) {
  function handlePrint(event: MouseEvent<HTMLButtonElement>) {
    const dropdown = event.currentTarget.closest("details[data-dropdown]")
    if (dropdown instanceof HTMLDetailsElement) {
      dropdown.open = false
      if (event.detail === 0) dropdown.querySelector("summary")?.focus()
    }
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
    }
  }

  if (menuItem) {
    return (
      <button
        type="button"
        aria-label="In / Lưu PDF A4 — sao kê công khai"
        className={cn(
          "flex min-h-11 w-full cursor-pointer items-center justify-start gap-2 rounded px-2 text-sm font-medium text-fg transition-colors duration-150 hover:bg-surface focus-visible:-outline-offset-4 motion-reduce:transition-none print:hidden",
          className
        )}
        onClick={handlePrint}
      >
        <PrinterIcon width={16} height={16} aria-hidden className="shrink-0 text-muted" />
        <span>In / Lưu PDF A4</span>
      </button>
    )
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
