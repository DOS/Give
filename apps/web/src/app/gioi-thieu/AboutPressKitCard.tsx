"use client"

import { useEffect, useId, useRef, useState } from "react"

import { CopyButton } from "@/components/CopyButton"
import { Button } from "@/components/ui/Button"
import { ChevronDownIcon, ImageIcon, MessageIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { toast } from "@/components/ui/Toast"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { cn } from "@/lib/utils"

const COPY_BUTTON_LABEL = "Chép giới thiệu 5 dòng"
const COPY_TOAST_LABEL = "giới thiệu 5 dòng về Give.vn"
const EXPORT_BUTTON_LABEL = "Tải thẻ thông tin PNG (1080×1080)"

export interface AboutPressKitCardProps {
  /** Pre-built 5-line plain-Vietnamese fact sheet passed from the `/gioi-thieu` Server Component. */
  readonly pressSheet: string
  /** Safe Mode flag; the exported PNG card never claims `< 60 giây` matching when `false`. */
  readonly realtimeEnabled: boolean
  /** Collapsed by default for progressive disclosure (DESIGN.md Rule 4). */
  readonly defaultOpen?: boolean
  readonly className?: string
}

function preloadFactCardChunks(): void {
  if (typeof window !== "undefined") {
    void import("@/lib/about-fact-card").catch(() => {})
    void import("@/lib/canvas-cards").catch(() => {})
  }
}

/**
 * Compact 1-click Press & Community Fact Sheet Kit mounted on `/gioi-thieu`
 * (Give v116E, DOS/Give#1559).
 *
 * Design, performance, accessibility & privacy invariants:
 * - Zero extra DB queries, zero card-payload uploads, 0 VND AI Gateway spend.
 * - Lazy-loads Canvas 2D renderer and share/download helpers via dynamic `import()`
 *   so `/gioi-thieu`'s initial client bundle stays lean (zero static canvas import).
 * - Semantic design tokens only (zero raw Tailwind palette classes, zero `.card`
 *   nesting, zero `.btn-primary` so the page preserves one primary CTA per section).
 * - Both buttons keep `min-h-11` tap targets; root and export button carry
 *   `print:hidden` so A4 print output stays crisp.
 * - Default-collapsed native `<details>` preview with zero headings/buttons in
 *   `<summary>` and explicit rotating `ChevronDownIcon`.
 */
export function AboutPressKitCard({
  pressSheet,
  realtimeEnabled,
  defaultOpen = false,
  className,
}: AboutPressKitCardProps) {
  const baseId = useId()
  const safeBaseId = baseId.replace(/[^a-zA-Z0-9_-]/g, "")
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

  function reportExportFailure() {
    setStatusMessage("Không tạo được thẻ ảnh PNG lúc này. Bạn có thể thử lại hoặc dùng nút Chép giới thiệu 5 dòng.")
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
        { ABOUT_FACT_CARD_FILENAME, buildAboutFactCardModel, renderAboutFactCardCanvas },
      ] = await Promise.all([import("@/lib/canvas-cards"), import("@/lib/about-fact-card")])
      if (!mountedRef.current) return

      await waitForCanvasFonts()
      if (!mountedRef.current) return

      const model = buildAboutFactCardModel({ realtimeEnabled })
      const canvas = document.createElement("canvas")
      const outcome = renderAboutFactCardCanvas(canvas, model)
        ? await shareOrDownloadCanvasPng(canvas, {
            filename: ABOUT_FACT_CARD_FILENAME,
            title: model.headline,
            preferShare: true,
          })
        : null
      if (!mountedRef.current) return

      if (outcome === "shared") {
        recordGaPublicEvent("share_click", { channel: "native", surface: "other" })
        setStatusMessage(`Đã mở bảng chia sẻ thẻ thông tin PNG 1080×1080 (${ABOUT_FACT_CARD_FILENAME}).`)
        toast({ title: "Đã mở bảng chia sẻ thẻ thông tin PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
        setStatusMessage(`Đã tải thẻ thông tin PNG 1080×1080 (${ABOUT_FACT_CARD_FILENAME}).`)
        toast({ title: "Đã tải thẻ thông tin PNG", tone: "success" })
      } else if (outcome === null) {
        reportExportFailure()
      }
    } catch {
      if (mountedRef.current) reportExportFailure()
    } finally {
      busyRef.current = false
      if (mountedRef.current) setIsExporting(false)
    }
  }

  return (
    <div data-about-press-kit="" className={cn("min-w-0 rounded-md bg-surface p-4 sm:p-6 print:hidden", className)}>
      <div className="flex flex-col gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <MessageIcon width={20} height={20} className="mt-0.5 shrink-0 text-primary" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-fg">Tư liệu nhanh cho báo chí &amp; cộng đồng</p>
              <InfoTip
                id={`about-press-kit-tip-${safeBaseId}`}
                variant="help"
                label="Giải thích nội dung bộ thông tin nhanh dành cho báo chí và cộng đồng"
              >
                Bản giới thiệu 5 dòng và thẻ ảnh PNG 1080×1080 tóm tắt nguyên tắc không giữ tiền, 0% phí nền tảng, hai
                hình thức Give và Back cùng đường dẫn Nghị định 93/2021. Thẻ ảnh được tạo trực tiếp trên trình duyệt,
                không kèm dữ liệu cá nhân và không gửi nội dung thẻ lên máy chủ.
              </InfoTip>
            </div>
            <p className="mt-1 max-w-[60ch] text-sm text-muted">
              Tải thẻ thông tin 1080×1080 hoặc chép bản giới thiệu 5 dòng để đưa tin, đăng bài hoặc chia sẻ cho đối tác.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center max-sm:w-full print:hidden">
            <Button
              variant="secondary"
              onMouseEnter={preloadFactCardChunks}
              onFocus={preloadFactCardChunks}
              onClick={() => void handleExportCard()}
              disabled={isExporting}
              aria-busy={isExporting}
              data-export-about-fact-card=""
              className="min-h-11 w-full py-2 text-center print:hidden [&_svg]:shrink-0"
            >
              <ImageIcon width={20} height={20} />
              {isExporting ? "Đang tạo thẻ ảnh…" : EXPORT_BUTTON_LABEL}
            </Button>
            <span
              className="sr-only"
              role="status"
              aria-live="polite"
              aria-atomic="true"
              data-about-press-kit-status=""
            >
              {statusMessage}
            </span>
          </span>
          <span data-about-press-kit-copy-wrap="" className="inline-flex shrink-0 max-sm:w-full">
            <CopyButton
              value={pressSheet}
              label={COPY_BUTTON_LABEL}
              toastLabel={COPY_TOAST_LABEL}
              className="min-h-11 py-2 text-center max-sm:w-full [&_svg]:shrink-0"
            />
          </span>
        </div>
      </div>

      <details
        open={defaultOpen || undefined}
        data-about-press-kit-details=""
        className="group/about-press mt-3 border-t border-border pt-2"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span>Xem trước giới thiệu 5 dòng</span>
          <ChevronDownIcon
            width={16}
            height={16}
            className="shrink-0 text-muted transition-transform duration-150 group-open/about-press:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <pre
          data-about-press-kit-preview=""
          className="mt-3 rounded-md bg-raised p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg"
        >
          {pressSheet}
        </pre>
      </details>
    </div>
  )
}
