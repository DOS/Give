"use client"

import clsx from "clsx"
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { buttonClass } from "@/components/ui/Button"
import { CheckIcon, CodeIcon } from "@/components/ui/icons"
import { trackShareClick } from "@/lib/analytics-client"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildEmbedBadgeAltText,
  buildEmbedBadgeHtml,
  buildEmbedBadgeMarkdown,
  buildEmbedBadgePath,
  buildEmbedIframeCode,
  buildEmbedPath,
  EMBED_BADGE_HEIGHT,
  EMBED_BADGE_STYLE_LABELS,
  EMBED_BADGE_STYLES,
  EMBED_HEIGHT_COMPACT,
  EMBED_HEIGHT_DEFAULT,
  EMBED_THEME_LABELS,
  EMBED_THEMES,
  type EmbedBadgeStyle,
  type EmbedTheme,
} from "@/lib/embed"

const noSubscribe = () => () => {}

export interface EmbedWidgetPanelProps {
  slug: string
  title: string
  origin?: string
  campaignId?: string
  ambassadorRef?: string | null
  /** Show the dynamic SVG transparency badge section only for public-status VND campaigns (DOS/Give#1807). */
  showBadge?: boolean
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
  showBadge = false,
  className,
}: EmbedWidgetPanelProps) {
  const [compact, setCompact] = useState(false)
  const [theme, setTheme] = useState<EmbedTheme>("light")
  const [badgeStyle, setBadgeStyle] = useState<EmbedBadgeStyle>("flat")
  const [status, setStatus] = useState<string | null>(null)
  const codeId = useId()
  const badgeMdId = useId()
  const badgeHtmlId = useId()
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

  const badgePreviewPath = showBadge ? buildEmbedBadgePath(slug, { style: badgeStyle }) : ""
  const badgeAlt = showBadge ? buildEmbedBadgeAltText(title) : ""
  const badgeMarkdown = showBadge
    ? buildEmbedBadgeMarkdown({
        slug,
        title,
        origin,
        style: badgeStyle,
        ref: ambassadorRef,
      })
    : ""
  const badgeHtml = showBadge
    ? buildEmbedBadgeHtml({
        slug,
        title,
        origin,
        style: badgeStyle,
        ref: ambassadorRef,
      })
    : ""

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

      {showBadge && (
        <section className="space-y-4 border-t border-border pt-4" data-embed-badge-section>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-fg">Huy hiệu minh bạch (SVG)</h3>
            <p className="text-sm text-muted">
              Nhẹ hơn thẻ iframe. Dán vào GitHub README, Notion, Substack hoặc blog cá nhân để dẫn về trang chiến dịch
              công khai.
            </p>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-fg">Kiểu huy hiệu</legend>
            <div
              role="radiogroup"
              aria-label="Kiểu huy hiệu SVG"
              className="grid grid-cols-2 gap-1 rounded bg-surface p-1"
            >
              {EMBED_BADGE_STYLES.map((option) => {
                const active = badgeStyle === option
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setBadgeStyle(option)}
                    className={clsx(
                      "min-h-11 rounded px-2 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                      active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                    )}
                  >
                    {EMBED_BADGE_STYLE_LABELS[option]}
                  </button>
                )
              })}
            </div>
          </fieldset>

          <div className="flex min-h-11 items-center justify-center rounded-md bg-surface p-3">
            {/* Native <img> loads dynamic /embed/[slug]/badge.svg without Next optimizer caching (DOS/Give#1807). */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={badgePreviewPath}
              alt={badgeAlt}
              height={EMBED_BADGE_HEIGHT}
              loading="lazy"
              data-embed-badge-preview
              className="block h-5 max-w-full"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor={badgeMdId} className="label">
              Mã Markdown
            </label>
            <textarea
              id={badgeMdId}
              readOnly
              rows={2}
              value={badgeMarkdown}
              data-embed-badge-markdown
              onFocus={(event) => event.currentTarget.select()}
              className="field font-mono text-base"
            />
            <CopyButton
              value={badgeMarkdown}
              label="Sao chép Markdown"
              name="mã Markdown huy hiệu"
              className="min-h-11 w-full"
              onCopy={() => {
                if (campaignId) trackShareClick(campaignId)
              }}
              data-share-action="copy_badge_markdown"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor={badgeHtmlId} className="label">
              Mã HTML huy hiệu
            </label>
            <textarea
              id={badgeHtmlId}
              readOnly
              rows={2}
              value={badgeHtml}
              data-embed-badge-html
              onFocus={(event) => event.currentTarget.select()}
              className="field font-mono text-base"
            />
            <CopyButton
              value={badgeHtml}
              label="Sao chép HTML"
              name="mã HTML huy hiệu"
              className="min-h-11 w-full"
              onCopy={() => {
                if (campaignId) trackShareClick(campaignId)
              }}
              data-share-action="copy_badge_html"
            />
          </div>
        </section>
      )}
    </div>
  )
}
