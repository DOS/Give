"use client"

import { useState } from "react"

import { Button } from "@/components/ui/Button"
import { BellIcon, PrinterIcon } from "@/components/ui/icons"
import { downloadMonthlyPlansIcs, type MonthlyPlanIcsInput } from "@/lib/monthly-plan-ics"
import { cn } from "@/lib/utils"

/**
 * Pure client-side RFC 5545 `.ics` reminder download button for active monthly
 * plans on `/quan-ly/dinh-ky` (DOS/Give#1667, Give v126B).
 */
export function MonthlyPlanIcsButton({
  plans,
  className,
  label = "Thêm lịch nhắc (.ics)",
}: {
  plans: readonly MonthlyPlanIcsInput[]
  className?: string
  label?: string
}) {
  const [statusMessage, setStatusMessage] = useState("")
  const [downloadCount, setDownloadCount] = useState(0)

  function handleDownload() {
    const ok = downloadMonthlyPlansIcs(plans, new Date())
    if (ok) {
      const next = downloadCount + 1
      setDownloadCount(next)
      setStatusMessage(
        next === 1
          ? "Đã tải tệp lịch nhắc (.ics). Mở tệp để thêm lời nhắc cá nhân vào ứng dụng lịch."
          : `Đã tải lại tệp lịch nhắc (.ics) (lần ${next}). Mở tệp để cập nhật lời nhắc cá nhân.`
      )
    } else {
      setStatusMessage("Không thể tạo lịch nhắc lúc này vì chưa có kế hoạch đang bật phù hợp.")
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className={cn("min-h-11 print:hidden", className)}
        onClick={handleDownload}
      >
        <BellIcon aria-hidden />
        <span>{label}</span>
      </Button>
      <span role="status" aria-live="polite" className="sr-only print:hidden">
        {statusMessage}
      </span>
    </>
  )
}

/**
 * Triggers the browser A4 print/save-PDF dialog for the existing
 * `MONTHLY_PLANS_A4_PRINT_CSS` layout on `/quan-ly/dinh-ky` (DOS/Give#1667).
 */
export function MonthlyPlansPrintButton({ className }: { className?: string }) {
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
      className={cn("min-h-11 print:hidden", className)}
      onClick={handlePrint}
    >
      <PrinterIcon aria-hidden />
      <span>In / Lưu PDF</span>
    </Button>
  )
}
