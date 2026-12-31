"use client"

import clsx from "clsx"
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ChevronDownIcon, CodeIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { recordGaPublicEvent } from "@/lib/analytics/ga4"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildOrganizerDirectoryEmbedIframeCode,
  buildOrganizerDirectoryEmbedPath,
  EMBED_THEME_LABELS,
  EMBED_THEMES,
  ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT,
  ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD,
  ORGANIZER_DIRECTORY_EMBED_KIND_OPTIONS,
  type EmbedTheme,
  type OrganizerDirectoryEmbedKind,
} from "@/lib/organizer-directory-embed"

const noSubscribe = () => () => {}

export interface OrganizerDirectoryEmbedDisclosureProps {
  origin?: string
  className?: string
}

/**
 * Collapsible 1-click Organizers Directory Embed Kit mounted on `/to-chuc`
 * (Give v116C, DOS/Give#1557).
 *
 * Security, accessibility & progressive-disclosure invariants:
 * - Client-safe imports only (zero `@/server/*`, `@/lib/supabase`, or AI SDKs).
 * - Native `<details>` with `<summary>` carrying `min-h-11` and
 *   `focus-visible:outline-primary`, containing zero nested headings or
 *   interactive controls.
 * - Lazy live preview `<iframe>` mounts only while expanded (zero initial
 *   requests when collapsed).
 * - Generates strictly HTML-escaped `<iframe>` snippets via
 *   `organizer-directory-embed.ts` and tracks 1-click copies with allowlisted
 *   zero-PII GA4 `share_click`.
 */
export function OrganizerDirectoryEmbedDisclosure({
  origin: configuredOrigin,
  className,
}: OrganizerDirectoryEmbedDisclosureProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [compact, setCompact] = useState(false)
  const [theme, setTheme] = useState<EmbedTheme>("light")
  const [kind, setKind] = useState<OrganizerDirectoryEmbedKind>(null)
  const [verified, setVerified] = useState(false)
  const codeId = useId()
  const detailsRef = useRef<HTMLDetailsElement | null>(null)

  useEffect(() => {
    if (detailsRef.current?.open) {
      setIsOpen(true)
    }
  }, [])

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )
  const resolvedOrigin = resolveDisplayOrigin(configuredOrigin, browserOrigin)

  const previewHeight = compact ? ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT : ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD
  const previewPath = buildOrganizerDirectoryEmbedPath({ theme, compact, verified, kind })
  const snippet = buildOrganizerDirectoryEmbedIframeCode({
    origin: resolvedOrigin,
    theme,
    compact,
    verified,
    kind,
  })

  return (
    <details
      ref={detailsRef}
      data-organizer-directory-embed-disclosure=""
      className={clsx("group/organizer-embed min-w-0 print:hidden", className)}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded text-sm font-medium text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span className="inline-flex min-w-0 items-center gap-2">
          <CodeIcon width={16} height={16} className="shrink-0 text-primary" aria-hidden />
          <span>Nhúng danh bạ người tổ chức minh bạch lên website / blog</span>
        </span>
        <ChevronDownIcon
          width={16}
          height={16}
          className="shrink-0 text-muted transition-transform duration-150 group-open/organizer-embed:rotate-180 motion-reduce:transition-none"
        />
      </summary>

      <div className="mt-3 max-w-[640px] space-y-4 rounded-md border border-border bg-raised p-4 sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <p className="max-w-[68ch] min-w-0 text-sm text-muted">
            Dán mã HTML bên dưới vào cổng thông tin NGO, câu lạc bộ sinh viên hoặc bài báo để hiển thị danh sách người
            tổ chức có tỷ lệ chi tiêu giải trình cao nhất trên Give.vn.
          </p>
          <InfoTip
            id="organizer-directory-embed-kit-info"
            label="Giải thích cách hoạt động và quyền riêng tư của thẻ nhúng danh bạ người tổ chức"
            className="mt-0.5 shrink-0"
          >
            Thẻ nhúng chỉ đọc dữ liệu hồ sơ công khai và tỷ lệ giải trình tổng hợp trên Give.vn, không đặt cookie theo
            dõi và không hiển thị thông tin cá nhân, số tài khoản hay mã ủng hộ. Giao diện hỗ trợ Sáng, Tối hoặc Tự động
            theo thiết bị người đọc.
          </InfoTip>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm font-medium text-fg">Kích thước</p>
            <div
              role="group"
              aria-label="Kích thước thẻ danh bạ"
              className="grid grid-cols-2 gap-1 rounded bg-surface p-1"
            >
              {[
                { value: false, label: `Top 5 (${ORGANIZER_DIRECTORY_EMBED_HEIGHT_STANDARD}px)` },
                { value: true, label: `Top 3 (${ORGANIZER_DIRECTORY_EMBED_HEIGHT_COMPACT}px)` },
              ].map((option) => {
                const active = compact === option.value
                return (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={active}
                    data-organizer-embed-size={option.value ? "compact" : "standard"}
                    onClick={() => setCompact(option.value)}
                    className={clsx(
                      "min-h-11 cursor-pointer rounded px-2 py-1 text-sm font-semibold tabular-nums transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none sm:min-h-9",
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
              aria-label="Giao diện thẻ danh bạ"
              className="grid grid-cols-3 gap-1 rounded bg-surface p-1"
            >
              {EMBED_THEMES.map((option) => {
                const active = theme === option
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={active}
                    data-organizer-embed-theme={option}
                    onClick={() => setTheme(option)}
                    className={clsx(
                      "min-h-11 cursor-pointer rounded px-2 py-1 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none sm:min-h-9",
                      active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                    )}
                  >
                    {EMBED_THEME_LABELS[option]}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-fg">Loại người tổ chức</p>
            <div
              role="group"
              aria-label="Loại người tổ chức trong thẻ nhúng"
              className="grid grid-cols-3 gap-1 rounded bg-surface p-1"
            >
              {ORGANIZER_DIRECTORY_EMBED_KIND_OPTIONS.map((option) => {
                const active = kind === option.value
                return (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={active}
                    data-organizer-embed-kind={option.value ?? "all"}
                    onClick={() => setKind(option.value)}
                    className={clsx(
                      "min-h-11 cursor-pointer rounded px-2 py-1 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none sm:min-h-9",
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
            <p className="text-sm font-medium text-fg">Bộ lọc xác minh</p>
            <button
              type="button"
              aria-pressed={verified}
              data-organizer-embed-verified={verified ? "true" : "false"}
              onClick={() => setVerified((current) => !current)}
              className={clsx(
                "flex min-h-11 w-full cursor-pointer items-center justify-center rounded border px-3 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none sm:min-h-9",
                verified
                  ? "border-primary bg-primary-soft text-primary"
                  : "border-border bg-surface text-muted hover:text-fg"
              )}
            >
              {verified ? "Đang bật: Chỉ đã xác minh" : "Chỉ hiện đơn vị đã xác minh"}
            </button>
          </div>
        </div>

        {isOpen && (
          <div className="space-y-2" data-organizer-embed-preview="">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-fg">Xem trước trực tiếp</p>
              <span className="text-sm text-muted tabular-nums">
                {EMBED_THEME_LABELS[theme]} · {previewHeight}px
              </span>
            </div>
            <div className="rounded-md bg-surface p-2">
              <iframe
                src={previewPath}
                title="Xem trước danh bạ người tổ chức minh bạch · Give.vn"
                width="100%"
                height={previewHeight}
                loading="lazy"
                referrerPolicy="strict-origin-when-cross-origin"
                data-organizer-embed-preview-frame=""
                className="block w-full rounded-md border-0 bg-bg"
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor={codeId} className="label">
            Mã nhúng iframe HTML
          </label>
          <textarea
            id={codeId}
            readOnly
            rows={4}
            value={snippet}
            onFocus={(event) => event.currentTarget.select()}
            data-organizer-embed-code=""
            className="field font-mono text-base"
          />
        </div>

        <div>
          <CopyButton
            value={snippet}
            label="Sao chép mã nhúng"
            name="mã nhúng danh bạ người tổ chức"
            toastLabel="mã nhúng danh bạ người tổ chức"
            data-share-action="organizer-directory-embed-snippet"
            className="min-h-11 max-sm:w-full print:hidden"
            onCopy={() => {
              recordGaPublicEvent("share_click", { channel: "copy", surface: "other" })
            }}
          />
        </div>
      </div>
    </details>
  )
}
