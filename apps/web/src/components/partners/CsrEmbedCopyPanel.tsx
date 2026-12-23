"use client"

import clsx from "clsx"
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, CodeIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import { EMBED_THEME_LABELS, EMBED_THEMES, escapeHtmlAttr, type EmbedTheme } from "@/lib/embed"

const noSubscribe = () => () => {}

export const CSR_EMBED_HEIGHT_DEFAULT = 376
export const CSR_EMBED_HEIGHT_COMPACT = 200

function safeHttpOrigin(origin: string | undefined): string {
  if (!origin) return ""
  try {
    const parsed = new URL(origin)
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : ""
  } catch {
    return ""
  }
}

/** Builds the relative `/embed/doi-ung/[slug]` path with allowlisted query options. */
export function buildCsrEmbedPath(slug: string, options: { theme?: EmbedTheme; compact?: boolean } = {}): string {
  const params = new URLSearchParams()
  if (options.theme === "dark" || options.theme === "auto") params.set("theme", options.theme)
  if (options.compact) params.set("compact", "1")
  const query = params.toString()
  return `/embed/doi-ung/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`
}

/** Builds the full embed URL for `/embed/doi-ung/[slug]`. */
export function buildCsrEmbedUrl(
  slug: string,
  options: { origin?: string; theme?: EmbedTheme; compact?: boolean } = {}
): string {
  return `${safeHttpOrigin(options.origin)}${buildCsrEmbedPath(slug, options)}`
}

/** Builds an HTML-escaped, lazy-loaded `<iframe>` embed snippet for `/embed/doi-ung/[slug]`. */
export function buildCsrEmbedIframeCode({
  slug,
  title,
  origin,
  theme = "light",
  compact = false,
}: {
  slug: string
  title: string
  origin?: string
  theme?: EmbedTheme
  compact?: boolean
}): string {
  const src = buildCsrEmbedUrl(slug, { origin, theme, compact })
  const height = compact ? CSR_EMBED_HEIGHT_COMPACT : CSR_EMBED_HEIGHT_DEFAULT
  const cleanTitle = title.replace(/\s+/g, " ").trim()
  const iframeTitle = cleanTitle
    ? `Tác động tài trợ đối ứng: ${cleanTitle} · Give.vn`
    : "Thẻ tác động tài trợ đối ứng · Give.vn"

  return `<iframe src="${escapeHtmlAttr(src)}" title="${escapeHtmlAttr(iframeTitle)}" width="100%" height="${height}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
}

export interface CsrEmbedCopyPanelProps {
  slug: string
  campaignTitle: string
  serverOrigin?: string
  fallbackOrigin: string
  className?: string
}

/**
 * Screen-only (`print:hidden`) live CSR 1:1 Impact Badge embed preview &
 * 1-tap copy panel displayed on `/chien-dich/[slug]/doi-ung` (DOS/Give#1176).
 *
 * Security & privacy invariants:
 * - Client-safe imports only (zero `@/server/*` or `@/lib/supabase`).
 * - Generates strictly HTML-escaped `<iframe>` snippets pointing to
 *   `/embed/doi-ung/[slug]` (zero cookies, zero PII, read-only).
 * - Hidden in `@media print` (`print:hidden`) so the A4 CSR certificate layout
 *   stays 100% clean.
 */
export function CsrEmbedCopyPanel({
  slug,
  campaignTitle,
  serverOrigin,
  fallbackOrigin,
  className,
}: CsrEmbedCopyPanelProps) {
  const [compact, setCompact] = useState(false)
  const [theme, setTheme] = useState<EmbedTheme>("light")
  const [status, setStatus] = useState<string | null>(null)
  const headingId = useId()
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
  const origin = resolveDisplayOrigin(serverOrigin, browserOrigin) ?? fallbackOrigin

  const previewHeight = compact ? CSR_EMBED_HEIGHT_COMPACT : CSR_EMBED_HEIGHT_DEFAULT
  const previewPath = buildCsrEmbedPath(slug, { theme, compact })
  const cleanTitle = campaignTitle.replace(/\s+/g, " ").trim()
  const previewTitle = cleanTitle
    ? `Xem trước thẻ tác động tài trợ đối ứng: ${cleanTitle} · Give.vn`
    : "Xem trước thẻ tác động tài trợ đối ứng · Give.vn"

  const snippet = buildCsrEmbedIframeCode({
    slug,
    title: campaignTitle,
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
      setStatus("Đã sao chép mã nhúng thẻ tác động CSR")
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
    <section
      aria-labelledby={headingId}
      data-csr-embed-copy-panel
      className={clsx("rounded-md border border-border bg-raised p-4 sm:p-6 print:hidden", className)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={headingId} className="text-h2 text-fg">
          Nhúng thẻ tác động CSR trực tiếp lên website
        </h2>
        <InfoTip label="Giải thích về thẻ nhúng tác động CSR công khai trên website doanh nghiệp">
          Thẻ nhúng chỉ đọc dữ liệu tài trợ đối ứng công khai trên Give.vn, không đặt cookie theo dõi và không hiển thị
          dữ liệu cá nhân người ủng hộ. Số liệu cập nhật tự động theo tiến độ đối soát sao kê ngân hàng.
        </InfoTip>
      </div>
      <p className="mt-1 max-w-[68ch] text-sm text-muted">
        Dán đoạn mã HTML bên dưới vào trang ESG, báo cáo bền vững hoặc bài viết truyền thông của doanh nghiệp.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">Kích thước thẻ</p>
          <div
            role="group"
            aria-label="Kích thước thẻ tác động CSR"
            className="grid grid-cols-2 gap-1 rounded bg-surface p-1"
          >
            {[
              { value: false, label: `Tiêu chuẩn (${CSR_EMBED_HEIGHT_DEFAULT}px)` },
              { value: true, label: `Thu gọn (${CSR_EMBED_HEIGHT_COMPACT}px)` },
            ].map((option) => {
              const active = compact === option.value
              return (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={active}
                  data-csr-embed-size={option.value ? "compact" : "default"}
                  onClick={() => {
                    setCompact(option.value)
                    setStatus(null)
                  }}
                  className={clsx(
                    "min-h-11 cursor-pointer rounded px-2 py-1 text-sm font-semibold tabular-nums transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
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
          <div
            role="group"
            aria-label="Giao diện thẻ tác động CSR"
            className="grid grid-cols-3 gap-1 rounded bg-surface p-1"
          >
            {EMBED_THEMES.map((option) => {
              const active = theme === option
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={active}
                  data-csr-embed-theme={option}
                  onClick={() => {
                    setTheme(option)
                    setStatus(null)
                  }}
                  className={clsx(
                    "min-h-11 cursor-pointer rounded px-2 py-1 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                    active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                  )}
                >
                  {EMBED_THEME_LABELS[option]}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-2" data-csr-embed-preview>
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
            data-csr-embed-preview-frame
            className="block w-full rounded-md border-0 bg-bg"
          />
        </div>
      </div>

      <div className="mt-4">
        <label htmlFor={codeId} className="label">
          Mã nhúng iframe HTML
        </label>
        <textarea
          id={codeId}
          readOnly
          rows={3}
          value={snippet}
          onFocus={(event) => event.currentTarget.select()}
          data-csr-embed-code
          className="field font-mono text-sm"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleCopy()}
          data-csr-embed-copy-btn
          className={buttonClass({ variant: "secondary", className: "min-h-11 max-sm:w-full" })}
        >
          {status?.startsWith("Đã") ? <CheckIcon /> : <CodeIcon />}
          Sao chép mã nhúng
        </button>
        <p className="min-h-5 text-sm text-muted" role="status" aria-live="polite" data-csr-embed-copy-status>
          {status}
        </p>
      </div>
    </section>
  )
}
