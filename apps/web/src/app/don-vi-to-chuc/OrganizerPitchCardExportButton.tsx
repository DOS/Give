"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/Button"
import { ImageIcon } from "@/components/ui/icons"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { cn } from "@/lib/utils"

type OrganizerPitchCardModules = readonly [
  typeof import("@/lib/canvas-cards"),
  typeof import("@/lib/organizer-pitch-card-canvas"),
]

let cachedOrganizerPitchCardModulesPromise: Promise<OrganizerPitchCardModules> | null = null

function loadOrganizerPitchCardModules(): Promise<OrganizerPitchCardModules> {
  if (!cachedOrganizerPitchCardModulesPromise) {
    cachedOrganizerPitchCardModulesPromise = Promise.all([
      import("@/lib/canvas-cards"),
      import("@/lib/organizer-pitch-card-canvas"),
    ]).catch((error: unknown) => {
      cachedOrganizerPitchCardModulesPromise = null
      throw error
    })
  }
  return cachedOrganizerPitchCardModulesPromise
}

function preloadOrganizerPitchCardChunks(): void {
  if (typeof window !== "undefined") {
    void loadOrganizerPitchCardModules().catch(() => {})
  }
}

export const ORGANIZER_PITCH_CARD_EXPORT_BUTTON_LABEL = "Tải thẻ ảnh PNG (Zalo / Email)"

export interface OrganizerPitchCardExportButtonProps {
  /** Safe Mode flag; the card never claims automatic matching when `false`. */
  readonly realtimeEnabled: boolean
  readonly className?: string
}

/**
 * 1-click 1080×1080 PNG Organizer Pitch Card export for `/don-vi-to-chuc`
 * (Give v115D, DOS/Give#1549). Drawn entirely in the browser: opens the native
 * share sheet where files can be shared, otherwise downloads the PNG.
 */
export function OrganizerPitchCardExportButton({ realtimeEnabled, className }: OrganizerPitchCardExportButtonProps) {
  const [isExporting, setIsExporting] = useState(false)
  const [statusMessage, setStatusMessage] = useState("")
  const busyRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  function reportFailure() {
    setStatusMessage("Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc dùng nút Chép tóm tắt.")
    toast({ title: "Không tạo được thẻ ảnh PNG lúc này", tone: "danger" })
  }

  async function handleExportCard() {
    if (busyRef.current) return
    if (typeof document === "undefined") {
      setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
      return
    }
    busyRef.current = true
    setIsExporting(true)
    setStatusMessage("")

    try {
      const [
        { shareOrDownloadCanvasPng, waitForCanvasFonts },
        { buildOrganizerPitchCardModel, ORGANIZER_PITCH_CARD_FILENAME, renderOrganizerPitchCardCanvas },
      ] = await loadOrganizerPitchCardModules()
      if (!mountedRef.current) return

      await waitForCanvasFonts()
      if (!mountedRef.current) return

      if (typeof document === "undefined") {
        setStatusMessage("Trình duyệt hiện tại không hỗ trợ tạo thẻ ảnh PNG.")
        return
      }

      const model = buildOrganizerPitchCardModel({ realtimeEnabled })
      const canvas = document.createElement("canvas")
      const outcome = renderOrganizerPitchCardCanvas(canvas, model)
        ? await shareOrDownloadCanvasPng(canvas, {
            filename: ORGANIZER_PITCH_CARD_FILENAME,
            title: model.headline,
            preferShare: true,
          })
        : null
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "other" })
        setStatusMessage("Đã mở bảng chia sẻ thẻ ảnh gửi Ban điều hành.")
        toast({ title: "Đã mở bảng chia sẻ thẻ ảnh", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ ảnh gửi Ban điều hành (${ORGANIZER_PITCH_CARD_FILENAME}).`)
        toast({ title: "Đã tải thẻ ảnh gửi Ban điều hành", tone: "success" })
      } else if (outcome === null) {
        reportFailure()
      }
    } catch {
      if (mountedRef.current) reportFailure()
    } finally {
      busyRef.current = false
      if (mountedRef.current) setIsExporting(false)
    }
  }

  return (
    <span className={cn("inline-flex items-center print:hidden", className)}>
      <Button
        variant="secondary"
        onPointerEnter={preloadOrganizerPitchCardChunks}
        onFocus={preloadOrganizerPitchCardChunks}
        onTouchStart={preloadOrganizerPitchCardChunks}
        onClick={() => void handleExportCard()}
        disabled={isExporting}
        aria-busy={isExporting}
        data-export-organizer-pitch-card=""
        className="min-h-11 w-full py-2 text-center print:hidden [&_svg]:shrink-0"
      >
        <ImageIcon width={20} height={20} />
        {isExporting ? "Đang tạo thẻ ảnh…" : ORGANIZER_PITCH_CARD_EXPORT_BUTTON_LABEL}
      </Button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-organizer-pitch-card-status="">
        {statusMessage}
      </span>
    </span>
  )
}
