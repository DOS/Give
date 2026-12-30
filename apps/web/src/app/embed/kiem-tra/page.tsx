import clsx from "clsx"
import type { Metadata } from "next"

import { buttonClass } from "@/components/ui/Button"
import { SearchIcon, ShieldIcon } from "@/components/ui/icons"
import { KIEM_TRA_CANONICAL_ORIGIN, parseKiemTraEmbedOptions } from "@/lib/ai-screening/embed-snippet"
import { siteOrigin } from "@/lib/auth/origin"

const PAGE_TITLE = "Kiểm tra độ tin cậy bài kêu gọi · Thẻ nhúng"
const PAGE_DESCRIPTION =
  "Thẻ nhúng nhỏ gọn giúp cộng đồng kiểm tra nhanh đường dẫn bài kêu gọi thiện nguyện trước khi chuyển tiền trên Give.vn."

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: { canonical: "/kiem-tra" },
  robots: { index: false, follow: false },
}

export interface EmbedKiemTraPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Clickjacking-safe, chrome-free, read-only mini widget for third-party
 * `<iframe>` embeds (`/embed/kiem-tra`, DOS/Give#1415, Give v103E).
 *
 * Security & privacy invariants:
 * - Zero database queries, zero cookies, zero session lookups, zero AI calls.
 * - Submits via native GET `<form target="_blank" rel="noopener noreferrer">`
 *   to `<origin>/kiem-tra?url=<encoded>`, strictly respecting DOS/Give#1382
 *   (`/kiem-tra` pre-fills the input and NEVER auto-submits on GET).
 * - Supports allowlisted `?theme=light|dark` and `?compact=1` using Give's
 *   semantic tokens (`data-embed-theme` in `globals.css`).
 */
export default async function EmbedKiemTraPage({ searchParams }: EmbedKiemTraPageProps = {}) {
  const options = parseKiemTraEmbedOptions(searchParams ? await searchParams : {})
  const targetOrigin = siteOrigin() ?? KIEM_TRA_CANONICAL_ORIGIN
  const checkerUrl = `${targetOrigin}/kiem-tra`

  return (
    <article
      data-embed-theme={options.theme}
      data-embed-kiem-tra
      className={clsx(
        "@container/card",
        "flex min-h-dvh w-full flex-col overflow-hidden rounded-md border border-border bg-raised text-fg"
      )}
    >
      <div
        className={clsx(
          "flex min-w-0 flex-1 flex-col justify-between",
          options.compact ? "gap-2 p-2.5 @sm/card:p-3" : "gap-2.5 p-3 @sm/card:gap-3 @sm/card:p-4"
        )}
      >
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex size-7 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
                <ShieldIcon width={16} height={16} />
              </span>
              <h1
                className={clsx(
                  "min-w-0 truncate font-semibold text-fg",
                  options.compact ? "text-sm @xs/card:text-base" : "text-base @xs/card:text-h3"
                )}
              >
                Kiểm tra độ tin cậy
              </h1>
            </div>
            <span className="shrink-0 text-sm font-bold text-primary">Give.vn</span>
          </div>

          {!options.compact && (
            <p className="mt-1 line-clamp-2 text-sm text-muted">
              Dán link Facebook, Threads, X, TikTok hoặc trang web để kiểm tra miễn phí trước khi chuyển tiền.
            </p>
          )}
        </div>

        <form
          action={checkerUrl}
          method="get"
          target="_blank"
          rel="noopener noreferrer"
          data-embed-kiem-tra-form
          className="flex min-w-0 flex-col gap-2 @sm/card:flex-row @sm/card:items-stretch"
        >
          <label htmlFor="embed-kiem-tra-url" className="sr-only">
            Đường dẫn bài kêu gọi cần kiểm tra
          </label>
          <input
            id="embed-kiem-tra-url"
            name="url"
            type="text"
            inputMode="url"
            required
            maxLength={2048}
            autoComplete="off"
            spellCheck={false}
            placeholder="Dán link bài kêu gọi từ thiện cần kiểm tra..."
            className="field min-h-11 min-w-0 flex-1 text-base @sm/card:text-sm"
          />
          <button
            type="submit"
            className={buttonClass({
              variant: "primary",
              size: options.compact ? "sm" : "md",
              className: "min-h-11 w-full shrink-0 whitespace-nowrap @sm/card:w-auto",
            })}
          >
            <SearchIcon width={18} height={18} />
            Kiểm tra ngay
            <span className="sr-only"> (mở thẻ mới trên Give.vn)</span>
          </button>
        </form>

        <footer className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-xs text-muted">
          <a
            href={checkerUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-embed-kiem-tra-footer-link
            className="inline-flex min-h-7 items-center font-medium text-muted underline decoration-border transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Give.vn · Kiểm tra minh bạch 0% phí
            <span className="sr-only"> (mở thẻ mới)</span>
          </a>
          {!options.compact && (
            <span className="hidden truncate @sm/card:inline">Không lưu thông tin · Mở trực tiếp trên Give.vn</span>
          )}
        </footer>
      </div>
    </article>
  )
}
