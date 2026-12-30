"use client"

import clsx from "clsx"
import { useId, useState } from "react"

import { CopyButton } from "@/components/CopyButton"
import { ChevronDownIcon, CodeIcon, LinkIcon } from "@/components/ui/icons"
import {
  buildKiemTraBookmarkletCode,
  buildKiemTraEmbedPath,
  buildKiemTraIframeSnippet,
  KIEM_TRA_EMBED_HEIGHT_COMPACT,
  KIEM_TRA_EMBED_HEIGHT_DEFAULT,
  KIEM_TRA_EMBED_THEME_LABELS,
  KIEM_TRA_EMBED_THEMES,
  type KiemTraEmbedTheme,
} from "@/lib/ai-screening/embed-snippet"

/**
 * Progressive-disclosure Community Mod Toolkit rendered below the FAQ on
 * `/kiem-tra` (DOS/Give#1415 — Give v103E).
 *
 * Security & React 19 invariants:
 * - Zero `@/server/*`, `node:*`, `@/lib/supabase`, or AI Gateway imports.
 * - Zero `href="javascript:..."` JSX links (avoids React 19 `javascript:` URL
 *   warnings and works across desktop & mobile browsers via 1-click copy).
 * - Defers mounting the live preview `<iframe>` until the `<details>` panel is
 *   expanded so initial `/kiem-tra` visits make zero extra network requests.
 */
export function KiemTraModToolkit() {
  const [hasOpened, setHasOpened] = useState(false)
  const [theme, setTheme] = useState<KiemTraEmbedTheme>("light")
  const [compact, setCompact] = useState(false)

  const iframeCodeId = useId()
  const bookmarkletCodeId = useId()

  const previewHeight = compact ? KIEM_TRA_EMBED_HEIGHT_COMPACT : KIEM_TRA_EMBED_HEIGHT_DEFAULT
  const previewPath = buildKiemTraEmbedPath({ theme, compact })
  const iframeSnippet = buildKiemTraIframeSnippet({ theme, compact })
  const bookmarkletCode = buildKiemTraBookmarkletCode()

  return (
    <details
      data-mod-toolkit-disclosure
      className="group/mod-toolkit card"
      onToggle={(event) => {
        if (event.currentTarget.open) {
          setHasOpened(true)
        }
      }}
    >
      <summary
        onClick={() => setHasOpened(true)}
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-md px-4 py-4 text-left text-base font-semibold text-fg transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none sm:px-6 [&::-webkit-details-marker]:hidden"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
            <CodeIcon width={20} height={20} />
          </span>
          <span className="min-w-0">
            <span className="block break-words">Gắn lên website / Dùng nhanh cho Admin nhóm</span>
            <span className="mt-0.5 block text-sm font-normal text-muted">
              Mã nhúng ô kiểm tra gọn nhẹ và dấu trang 1 chạm cho quản trị viên Facebook, Threads, blog.
            </span>
          </span>
        </span>
        <ChevronDownIcon
          width={20}
          height={20}
          className="shrink-0 text-muted transition-transform duration-150 group-open/mod-toolkit:rotate-180 motion-reduce:transition-none"
        />
      </summary>

      <div className="space-y-8 border-t border-border px-4 py-6 sm:px-6" data-mod-toolkit-body>
        {/* 1. Embeddable mini widget (<iframe>) */}
        <div className="space-y-4">
          <div className="min-w-0">
            <h3 className="text-h3 text-fg">1. Gắn ô kiểm tra lên website hoặc blog</h3>
            <p className="mt-1 max-w-[68ch] text-sm text-muted">
              Ô kiểm tra chỉ đọc, không đặt cookie theo dõi và không lưu dữ liệu người dùng. Khi bấm kiểm tra, liên kết
              được mở sang trang chính thức trên Give.vn để người dùng tự xác nhận.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="text-sm font-medium text-fg">Giao diện</p>
              <div
                role="group"
                aria-label="Giao diện ô kiểm tra nhúng"
                className="grid grid-cols-2 gap-1 rounded bg-surface p-1"
              >
                {KIEM_TRA_EMBED_THEMES.map((option) => {
                  const active = theme === option
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={active}
                      data-mod-toolkit-theme={option}
                      onClick={() => setTheme(option)}
                      className={clsx(
                        "min-h-11 cursor-pointer rounded px-3 text-sm font-semibold transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                        active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                      )}
                    >
                      {KIEM_TRA_EMBED_THEME_LABELS[option]}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-fg">Kích thước</p>
              <div
                role="group"
                aria-label="Kích thước ô kiểm tra nhúng"
                className="grid grid-cols-2 gap-1 rounded bg-surface p-1"
              >
                {[
                  { value: false, key: "default", label: `Tiêu chuẩn (${KIEM_TRA_EMBED_HEIGHT_DEFAULT}px)` },
                  { value: true, key: "compact", label: `Thu gọn (${KIEM_TRA_EMBED_HEIGHT_COMPACT}px)` },
                ].map((option) => {
                  const active = compact === option.value
                  return (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={active}
                      data-mod-toolkit-size={option.key}
                      onClick={() => setCompact(option.value)}
                      className={clsx(
                        "min-h-11 cursor-pointer rounded px-3 text-sm font-semibold tabular-nums transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none sm:min-h-9",
                        active ? "bg-raised text-fg ring-1 ring-border ring-inset" : "text-muted hover:text-fg"
                      )}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2" data-mod-toolkit-preview>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-fg">Xem trước trực tiếp</p>
              <span className="text-sm text-muted tabular-nums">
                {KIEM_TRA_EMBED_THEME_LABELS[theme]} · {previewHeight}px
              </span>
            </div>
            <div className="rounded-md bg-surface p-2 sm:p-3">
              {hasOpened ? (
                <iframe
                  src={previewPath}
                  title="Xem trước ô kiểm tra độ tin cậy bài kêu gọi · Give.vn"
                  width="100%"
                  height={previewHeight}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  data-mod-toolkit-preview-frame
                  className="block w-full rounded-md border-0 bg-bg"
                />
              ) : (
                <p className="py-6 text-center text-sm text-muted">
                  Mở mục này để xem trước trực tiếp ô kiểm tra nhúng.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor={iframeCodeId} className="label">
              Mã nhúng HTML (iframe)
            </label>
            <textarea
              id={iframeCodeId}
              readOnly
              rows={3}
              value={iframeSnippet}
              onFocus={(event) => event.currentTarget.select()}
              data-mod-toolkit-iframe-code
              className="field font-mono text-sm"
            />
            <div>
              <CopyButton
                value={iframeSnippet}
                label="Sao chép mã nhúng"
                name="mã nhúng ô kiểm tra"
                className="min-h-11 max-sm:w-full"
              />
            </div>
          </div>
        </div>

        {/* 2. Zero-install 1-click Bookmarklet */}
        <div className="space-y-4 border-t border-border pt-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
              <LinkIcon width={20} height={20} />
            </span>
            <div className="min-w-0">
              <h3 className="text-h3 text-fg">2. Dùng nhanh 1 chạm cho Admin nhóm (Bookmarklet)</h3>
              <p className="mt-1 max-w-[68ch] text-sm text-muted">
                Kiểm tra bài kêu gọi đang xem trên Facebook, Threads, X, TikTok hoặc trang web chỉ với 1 lần bấm dấu
                trang — không cần cài tiện ích mở rộng, không tải mã từ bên ngoài.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor={bookmarkletCodeId} className="label">
              Mã Bookmarklet (chỉ mở thẻ mới trên Give.vn)
            </label>
            <textarea
              id={bookmarkletCodeId}
              readOnly
              rows={2}
              value={bookmarkletCode}
              onFocus={(event) => event.currentTarget.select()}
              data-mod-toolkit-bookmarklet-code
              className="field font-mono text-sm"
            />
            <div>
              <CopyButton
                value={bookmarkletCode}
                label="Sao chép mã Bookmarklet"
                name="mã Bookmarklet kiểm tra nhanh"
                className="min-h-11 max-sm:w-full"
              />
            </div>
          </div>

          <ol className="list-decimal space-y-1.5 rounded-md bg-surface py-3 pr-4 pl-8 text-sm text-fg">
            <li>
              Mở thanh dấu trang trên trình duyệt (máy tính hoặc điện thoại) và chọn{" "}
              <strong className="font-semibold">Tạo dấu trang mới</strong>.
            </li>
            <li>
              Đặt tên dễ nhớ (ví dụ: <strong className="font-semibold">Kiểm tra Give.vn</strong>) rồi{" "}
              <strong className="font-semibold">dán mã vừa sao chép vào ô Địa chỉ / URL</strong>.
            </li>
            <li>
              Khi đang xem một bài kêu gọi trên Facebook, Threads hoặc website, bấm dấu trang đó để mở sẵn đường dẫn
              trên Give.vn — hệ thống chỉ điền sẵn link và luôn chờ bạn bấm xác nhận.
            </li>
          </ol>
        </div>
      </div>
    </details>
  )
}
