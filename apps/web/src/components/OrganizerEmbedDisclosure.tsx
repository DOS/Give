"use client"

import clsx from "clsx"
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, ChevronDownIcon, CodeIcon } from "@/components/ui/icons"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildOrganizerEmbedIframeCode,
  buildOrganizerEmbedPath,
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
  name,
  className,
}: {
  handle: string
  displayName: string
  origin?: string
  name?: string
  className?: string
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [compact, setCompact] = useState(false)
  const [theme, setTheme] = useState<EmbedTheme>("light")
  const [status, setStatus] = useState<string | null>(null)
  const codeId = useId()
  const detailsRef = useRef<HTMLDetailsElement | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    if (detailsRef.current?.open) {
      setIsOpen(true)
    }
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

  const previewHeight = compact ? ORGANIZER_EMBED_HEIGHT_COMPACT : ORGANIZER_EMBED_HEIGHT_DEFAULT
  const previewPath = buildOrganizerEmbedPath(handle, {
    theme,
    compact,
  })
  const cleanName = displayName.replace(/\s+/g, " ").trim()
  const previewTitle = cleanName
    ? `Xem trước huy hiệu minh bạch ${cleanName} · Give`
    : "Xem trước huy hiệu minh bạch Give"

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
    <details
      ref={detailsRef}
      name={name}
      data-organizer-embed-disclosure
      className={clsx("group min-w-0", className)}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary
        className={buttonClass({
          variant: "secondary",
          size: "sm",
          className: "min-h-11 cursor-pointer list-none sm:min-h-9 [&::-webkit-details-marker]:hidden",
        })}
      >
        <CodeIcon aria-hidden />
        <span>Nhúng huy hiệu minh bạch</span>
        <ChevronDownIcon
          width={16}
          height={16}
          className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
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

        {isOpen && (
          <div className="space-y-2" data-organizer-embed-preview>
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
                data-organizer-embed-preview-frame
                className="block w-full rounded-md border-0 bg-bg"
              />
            </div>
          </div>
        )}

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
          <button
            type="button"
            onClick={handleCopy}
            className={buttonClass({ variant: "secondary", className: "max-sm:min-h-11 max-sm:w-full" })}
          >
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
