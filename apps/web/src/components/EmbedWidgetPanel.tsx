"use client"

import clsx from "clsx"
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, CodeIcon } from "@/components/ui/icons"
import { trackShareClick } from "@/lib/analytics-client"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildEmbedIframeCode,
  buildEmbedPath,
  EMBED_HEIGHT_COMPACT,
  EMBED_HEIGHT_DEFAULT,
  EMBED_THEME_LABELS,
  EMBED_THEMES,
  type EmbedTheme,
} from "@/lib/embed"

const noSubscribe = () => () => {}

export interface EmbedWidgetPanelProps {
  slug: string
  title: string
  origin?: string
  campaignId?: string
  ambassadorRef?: string | null
  className?: string
}

/**
 * Heavy interactive iframe snippet builder & live preview inside
 * `EmbedWidgetDisclosure` and `#lan-toa` (DOS/Give#335, code-split in
 * DOS/Give#786, live preview added in DOS/Give#903).
 */
export function EmbedWidgetPanel({
  slug,
  title,
  origin: configuredOrigin,
  campaignId,
  ambassadorRef,
  className,
}: EmbedWidgetPanelProps) {
  const [compact, setCompact] = useState(false)
  const [theme, setTheme] = useState<EmbedTheme>("light")
  const [status, setStatus] = useState<string | null>(null)
  const codeId = useId()
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [])

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )
  const origin = resolveDisplayOrigin(configuredOrigin, browserOrigin) ?? ""

  const previewHeight = compact ? EMBED_HEIGHT_COMPACT : EMBED_HEIGHT_DEFAULT
  const previewPath = buildEmbedPath(slug, {
    theme,
    compact,
    ref: ambassadorRef,
  })
  const cleanTitle = title.replace(/\s+/g, " ").trim()
  const previewTitle = cleanTitle ? `Xem trước thẻ nhúng: ${cleanTitle} · Give` : "Xem trước thẻ nhúng chiến dịch Give"

  const snippet = buildEmbedIframeCode({
    slug,
    title,
    origin,
    theme,
    compact,
    ref: ambassadorRef,
  })

  const handleCopy = async () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    try {
      await navigator.clipboard.writeText(snippet)
      if (campaignId) trackShareClick(campaignId)
      if (!mountedRef.current) return
      setStatus("Đã sao chép mã nhúng")
    } catch {
      if (!mountedRef.current) return
      setStatus("Không chép được tự động. Hãy chọn và sao chép đoạn mã ở trên.")
    }
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setStatus(null)
    }, 3000)
  }

  return (
    <div className={clsx("min-w-0", className ?? "mt-4 space-y-4 border-t border-border pt-4")}>
      <p className="text-sm text-muted">
        Dán mã HTML dưới đây vào bài viết hoặc website. Thẻ nhúng chỉ đọc dữ liệu công khai và mở trang ủng hộ chính
        thức trên Give.
      </p>

      <div className="space-y-2">
        <p className="text-sm font-medium text-fg">Kích thước</p>
        <div role="group" aria-label="Kích thước widget" className="grid grid-cols-2 gap-1 rounded bg-surface p-1">
          {[
            { value: false, label: `Tiêu chuẩn (${EMBED_HEIGHT_DEFAULT}px)` },
            { value: true, label: `Thu gọn (${EMBED_HEIGHT_COMPACT}px)` },
          ].map((option) => {
            const active = compact === option.value
            return (
              <button
                key={option.label}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setCompact(option.value)
                  setStatus(null)
                }}
                className={clsx(
                  "min-h-11 rounded px-2 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                  active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                )}
              >
                {option.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium text-fg">Giao diện</p>
        <div role="group" aria-label="Giao diện widget" className="grid grid-cols-3 gap-1 rounded bg-surface p-1">
          {EMBED_THEMES.map((option) => {
            const active = theme === option
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setTheme(option)
                  setStatus(null)
                }}
                className={clsx(
                  "min-h-11 rounded px-2 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                  active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                )}
              >
                {EMBED_THEME_LABELS[option]}
              </button>
            )
          })}
        </div>
      </div>

      <div className="space-y-2" data-embed-preview>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-fg">Xem trước trực tiếp</p>
          <span className="text-sm text-muted tabular-nums">
            {EMBED_THEME_LABELS[theme]} · {previewHeight}px
          </span>
        </div>
        <div className="rounded-md bg-surface p-2">
          <iframe
            src={previewPath}
            title={previewTitle}
            width="100%"
            height={previewHeight}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            data-embed-preview-frame
            className="block w-full rounded-md border-0 bg-bg"
          />
        </div>
      </div>

      <div>
        <label htmlFor={codeId} className="label">
          Mã nhúng iframe
        </label>
        <textarea
          id={codeId}
          readOnly
          rows={4}
          value={snippet}
          onFocus={(event) => event.currentTarget.select()}
          className="field font-mono text-base"
        />
      </div>

      <div className="space-y-2">
        <button type="button" onClick={handleCopy} className={buttonClass({ variant: "secondary", full: true })}>
          {status?.startsWith("Đã") ? <CheckIcon /> : <CodeIcon />}
          Sao chép mã nhúng
        </button>
        <p className="min-h-5 text-center text-sm text-muted" aria-live="polite">
          {status}
        </p>
      </div>
    </div>
  )
}
