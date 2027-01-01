"use client"

import clsx from "clsx"
import { useId, useState, useSyncExternalStore } from "react"

import { CopyButton } from "@/components/CopyButton"
import { resolveDisplayOrigin, siteOrigin } from "@/lib/auth/origin"
import {
  buildLiveOverlayPath,
  buildLiveOverlayUrl,
  LIVE_OVERLAY_CANVAS_DIMENSIONS,
  LIVE_OVERLAY_DEFAULT_LAYOUT,
  LIVE_OVERLAY_DEFAULT_POLL,
  LIVE_OVERLAY_DEFAULT_SHOW_GOAL,
  LIVE_OVERLAY_DEFAULT_THEME,
  LIVE_OVERLAY_LAYOUT_LABELS,
  LIVE_OVERLAY_LAYOUTS,
  LIVE_OVERLAY_OBS_DIMENSIONS,
  LIVE_OVERLAY_POLL_OPTIONS,
  LIVE_OVERLAY_THEME_LABELS,
  LIVE_OVERLAY_THEMES,
  type LiveOverlayLayout,
  type LiveOverlayPollSeconds,
  type LiveOverlayTheme,
} from "@/lib/live-overlay"

const noSubscribe = () => () => {}

export interface ObsLiveOverlayPanelProps {
  slug: string
  title: string
  origin?: string
  className?: string
}

/**
 * Compact organizer setup panel for the OBS / livestream Donation Ticker
 * Overlay (`/embed/[slug]/live`, DOS/Give#1777).
 *
 * Mounted lazily inside `#lan-toa` (`CampaignLaunchKitPanel`).
 */
export function ObsLiveOverlayPanel({ slug, title, origin: configuredOrigin, className }: ObsLiveOverlayPanelProps) {
  const [theme, setTheme] = useState<LiveOverlayTheme>(LIVE_OVERLAY_DEFAULT_THEME)
  const [layout, setLayout] = useState<LiveOverlayLayout>(LIVE_OVERLAY_DEFAULT_LAYOUT)
  const [poll, setPoll] = useState<LiveOverlayPollSeconds>(LIVE_OVERLAY_DEFAULT_POLL)
  const [showGoal, setShowGoal] = useState<boolean>(LIVE_OVERLAY_DEFAULT_SHOW_GOAL)
  const urlInputId = useId()
  const showGoalId = useId()

  const browserOrigin = useSyncExternalStore(
    noSubscribe,
    () => siteOrigin(window.location.origin) ?? "",
    () => ""
  )
  const origin = resolveDisplayOrigin(configuredOrigin, browserOrigin) ?? ""

  const previewPath = buildLiveOverlayPath(slug, { theme, layout, poll, showGoal })
  const overlayUrl = buildLiveOverlayUrl(slug, { origin, theme, layout, poll, showGoal })
  const dims = LIVE_OVERLAY_OBS_DIMENSIONS[layout]
  const cleanTitle = title.replace(/\s+/g, " ").trim()
  const previewTitle = cleanTitle
    ? `Xem trước overlay OBS: ${cleanTitle} · Give`
    : "Xem trước overlay OBS chiến dịch Give"

  return (
    <div className={clsx("min-w-0", className ?? "mt-3 space-y-4 rounded bg-raised p-3 sm:p-4")} data-obs-overlay-panel>
      <p className="text-sm text-muted">
        Thêm liên kết dưới đây vào nguồn Trình duyệt (Browser Source) trên OBS, StreamYard hoặc TikTok Live Studio. Nền
        trong suốt hiển thị sạch trên video livestream và chỉ dùng dữ liệu sao kê công khai.
      </p>

      <div className="space-y-2">
        <p className="text-sm font-medium text-fg">Bố cục hiển thị</p>
        <div
          role="group"
          aria-label="Bố cục overlay OBS"
          className="grid grid-cols-1 gap-1 rounded bg-surface p-1 sm:grid-cols-3"
        >
          {LIVE_OVERLAY_LAYOUTS.map((option) => {
            const active = layout === option
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => setLayout(option)}
                className={clsx(
                  "min-h-11 rounded px-2 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                  active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                )}
              >
                {LIVE_OVERLAY_LAYOUT_LABELS[option]}
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">Giao diện nền</p>
          <div
            role="group"
            aria-label="Giao diện overlay OBS"
            className="grid grid-cols-3 gap-1 rounded bg-surface p-1"
          >
            {LIVE_OVERLAY_THEMES.map((option) => {
              const active = theme === option
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTheme(option)}
                  className={clsx(
                    "min-h-11 rounded px-2 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                    active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                  )}
                >
                  {LIVE_OVERLAY_THEME_LABELS[option]}
                </button>
              )
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">Tần suất cập nhật</p>
          <div
            role="group"
            aria-label="Tần suất cập nhật overlay OBS"
            className="grid grid-cols-3 gap-1 rounded bg-surface p-1"
          >
            {LIVE_OVERLAY_POLL_OPTIONS.map((seconds) => {
              const active = poll === seconds
              return (
                <button
                  key={seconds}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPoll(seconds)}
                  className={clsx(
                    "min-h-11 rounded px-2 text-sm font-semibold tabular-nums transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                    active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                  )}
                >
                  {seconds} giây
                </button>
              )
            })}
          </div>
        </div>
      </div>

      <label htmlFor={showGoalId} className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg">
        <input
          id={showGoalId}
          type="checkbox"
          checked={showGoal}
          onChange={(event) => setShowGoal(event.target.checked)}
          className="size-4 accent-primary"
        />
        Hiện thanh tiến độ và số tiền mục tiêu
      </label>

      <div className="space-y-2" data-obs-overlay-preview>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-fg">Xem trước trực tiếp</p>
          <span className="text-sm text-muted tabular-nums">
            Khuyến nghị OBS: {dims.width}×{dims.height} (khung {LIVE_OVERLAY_CANVAS_DIMENSIONS.width}×
            {LIVE_OVERLAY_CANVAS_DIMENSIONS.height})
          </span>
        </div>
        <div className="rounded-md border border-border bg-surface p-2">
          <iframe
            src={previewPath}
            title={previewTitle}
            width="100%"
            height={dims.height}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            data-obs-overlay-preview-frame
            style={theme === "transparent" ? { colorScheme: "dark" } : undefined}
            className="block w-full rounded border-0"
          />
        </div>
        {theme === "transparent" && (
          <p className="text-xs text-muted">
            Chế độ trong suốt hiển thị nền xám nhạt ở đây để dễ quan sát; khi đưa vào OBS sẽ hoàn toàn trong suốt.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <label htmlFor={urlInputId} className="label">
          Đường dẫn Browser Source cho OBS
        </label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            id={urlInputId}
            type="text"
            readOnly
            value={overlayUrl}
            onFocus={(event) => event.currentTarget.select()}
            className="field min-w-0 flex-1 font-mono text-sm"
          />
          <CopyButton
            value={overlayUrl}
            label="Sao chép link OBS"
            name="đường dẫn overlay OBS livestream"
            className="min-h-11 max-sm:w-full"
          />
        </div>
      </div>
    </div>
  )
}
