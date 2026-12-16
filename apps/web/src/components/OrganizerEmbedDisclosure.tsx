"use client"

import clsx from "clsx"
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, CodeIcon } from "@/components/ui/icons"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildOrganizerEmbedIframeCode,
  EMBED_THEME_LABELS,
  EMBED_THEMES,
  ORGANIZER_EMBED_HEIGHT_COMPACT,
  ORGANIZER_EMBED_HEIGHT_DEFAULT,
  type EmbedTheme,
} from "@/lib/organizer-embed"

const noSubscribe = () => () => {}

/**
 * Collapsible `"Nhúng huy hiệu minh bạch"` panel displayed below the
 * Organizer Transparency Scorecard on `/u/[handle]` (DOS/Give#418).
 *
 * Builds a copyable, HTML-escaped `<iframe>` snippet pointing to
 * `/embed/u/[handle]` with light/dark/auto theme and compact/default height
 * options. Never embeds PII or session state.
 */
export function OrganizerEmbedDisclosure({
  handle,
  displayName,
  origin: configuredOrigin,
  className,
}: {
  handle: string
  displayName: string
  origin?: string
  className?: string
}) {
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

  const snippet = buildOrganizerEmbedIframeCode({
    handle,
    displayName,
    origin,
    theme,
    compact,
  })

  const handleCopy = async () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    try {
      await navigator.clipboard.writeText(snippet)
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
    <details data-organizer-embed-disclosure className={clsx("group min-w-0", className)}>
      <summary
        className={buttonClass({
          variant: "secondary",
          size: "sm",
          className: "min-h-11 cursor-pointer list-none sm:min-h-9 [&::-webkit-details-marker]:hidden",
        })}
      >
        <CodeIcon />
        Nhúng huy hiệu minh bạch
      </summary>
      <div className="mt-4 max-w-[640px] space-y-4 card p-4 sm:p-6">
        <p className="max-w-[68ch] text-sm text-muted">
          Dán mã HTML dưới đây vào website, bài viết hoặc bio link. Huy hiệu chỉ đọc số liệu sao kê công khai và dẫn
          trực tiếp về hồ sơ chính thức trên Give.
        </p>

        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">Kích thước</p>
          <div role="group" aria-label="Kích thước huy hiệu" className="grid grid-cols-2 gap-1 rounded bg-surface p-1">
            {[
              { value: false, label: `Tiêu chuẩn (${ORGANIZER_EMBED_HEIGHT_DEFAULT}px)` },
              { value: true, label: `Thu gọn (${ORGANIZER_EMBED_HEIGHT_COMPACT}px)` },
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
                    "min-h-11 rounded px-2 py-1 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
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
          <div role="group" aria-label="Giao diện huy hiệu" className="grid grid-cols-3 gap-1 rounded bg-surface p-1">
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
                    "min-h-11 rounded px-2 py-1 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                    active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                  )}
                >
                  {EMBED_THEME_LABELS[option]}
                </button>
              )
            })}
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

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={handleCopy} className={buttonClass({ variant: "secondary" })}>
            {status?.startsWith("Đã") ? <CheckIcon /> : <CodeIcon />}
            Sao chép mã nhúng
          </button>
          <p className="min-h-5 text-sm text-muted" aria-live="polite">
            {status}
          </p>
        </div>
      </div>
    </details>
  )
}
