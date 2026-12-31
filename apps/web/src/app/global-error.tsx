"use client"

import { useEffect } from "react"

import { applyThemePreference, readStoredThemePreference, THEME_INIT_SCRIPT } from "@/lib/theme"

const FALLBACK_STYLES = `
  :root {
    color-scheme: light;
    --give-bg: #ffffff;
    --give-surface: #f7f8fa;
    --give-border: #e6e8ec;
    --give-text: #111318;
    --give-text-muted: #5b6270;
    --give-primary: #047857;
    --give-primary-hover: #065f46;
    --give-primary-fg: #ffffff;
  }

  :root[data-theme="dark"] {
    color-scheme: dark;
    --give-bg: #0f1115;
    --give-surface: #171a20;
    --give-border: #2a2f38;
    --give-text: #f2f4f7;
    --give-text-muted: #a3aab8;
    --give-primary: #34d399;
    --give-primary-hover: #6ee7b7;
    --give-primary-fg: #052e22;
  }

  @media (prefers-color-scheme: dark) {
    :root[data-theme="system"] {
      color-scheme: dark;
      --give-bg: #0f1115;
      --give-surface: #171a20;
      --give-border: #2a2f38;
      --give-text: #f2f4f7;
      --give-text-muted: #a3aab8;
      --give-primary: #34d399;
      --give-primary-hover: #6ee7b7;
      --give-primary-fg: #052e22;
    }
  }

  * {
    box-sizing: border-box;
  }

  html,
  body {
    margin: 0;
    padding: 0;
    min-height: 100%;
    background-color: var(--bg, var(--give-bg));
    color: var(--text, var(--give-text));
    font-family:
      var(--font-be-vietnam-pro, system-ui),
      -apple-system,
      BlinkMacSystemFont,
      "Segoe UI",
      Roboto,
      sans-serif;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }

  .give-global-error-main {
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px 16px;
  }

  .give-global-error-card {
    width: 100%;
    max-width: 480px;
    text-align: center;
    padding: 32px 24px;
    border-radius: 16px;
    background-color: var(--surface, var(--give-surface));
    border: 1px solid var(--border, var(--give-border));
  }

  .give-global-error-brand {
    margin: 0 0 16px;
    font-size: 0.875rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--primary, var(--give-primary));
  }

  .give-global-error-icon {
    display: block;
    margin: 0 auto 16px;
    color: var(--text-muted, var(--give-text-muted));
  }

  .give-global-error-title {
    margin: 0 0 8px;
    font-size: 1.5rem;
    font-weight: 700;
    line-height: 1.3;
    color: var(--text, var(--give-text));
  }

  .give-global-error-copy {
    margin: 0;
    font-size: 0.9375rem;
    color: var(--text-muted, var(--give-text-muted));
  }

  .give-global-error-digest {
    margin: 12px 0 0;
    font-size: 0.8125rem;
    color: var(--text-muted, var(--give-text-muted));
    font-variant-numeric: tabular-nums;
  }

  .give-global-error-actions {
    margin-top: 24px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 12px;
  }

  .give-global-error-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 10px 20px;
    border-radius: 9999px;
    font-family: inherit;
    font-size: 0.9375rem;
    font-weight: 600;
    line-height: 1.2;
    text-decoration: none;
    cursor: pointer;
    border: 1px solid transparent;
    transition: background-color 150ms ease, border-color 150ms ease;
  }

  .give-global-error-btn:focus-visible {
    outline: 3px solid var(--primary, var(--give-primary));
    outline-offset: 2px;
  }

  .give-global-error-btn-secondary {
    background-color: var(--bg, var(--give-bg));
    color: var(--text, var(--give-text));
    border-color: var(--border, var(--give-border));
  }

  .give-global-error-btn-secondary:hover {
    background-color: var(--surface, var(--give-surface));
  }

  .give-global-error-btn-primary {
    background-color: var(--primary, var(--give-primary));
    color: var(--primary-fg, var(--give-primary-fg));
  }

  .give-global-error-btn-primary:hover {
    background-color: var(--primary-hover, var(--give-primary-hover));
  }
`

export type GlobalErrorProps = {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}

/**
 * Root App Router global error boundary (DOS/Give#1163).
 * Renders a self-contained Vietnamese HTML document with embedded fallback
 * styles so recovery stays readable even if RootLayout or globals.css fails.
 */
export default function GlobalError({ error, reset, retry }: GlobalErrorProps) {
  useEffect(() => {
    applyThemePreference(readStoredThemePreference())
  }, [])

  const digest = typeof error?.digest === "string" && error.digest.trim() ? error.digest.trim() : null

  const handleRetry = () => {
    if (typeof retry === "function") {
      retry()
      return
    }
    if (typeof reset === "function") {
      reset()
      return
    }
    if (typeof window !== "undefined") {
      window.location.reload()
    }
  }

  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Có lỗi xảy ra · Give</title>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <style>{FALLBACK_STYLES}</style>
      </head>
      <body>
        <main className="give-global-error-main">
          <div className="give-global-error-card">
            <p className="give-global-error-brand">Give</p>
            <svg
              className="give-global-error-icon"
              width={40}
              height={40}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            <h1 className="give-global-error-title">Có lỗi xảy ra</h1>
            <p className="give-global-error-copy">
              Give đang gặp sự cố ngoài ý muốn nên chưa tải được trang này. Bạn hãy thử tải lại hoặc quay về trang chủ.
            </p>
            {digest ? <p className="give-global-error-digest">Mã tham chiếu: {digest}</p> : null}
            <div className="give-global-error-actions">
              {/* Intentional full-document navigation: root layout/router may be unmounted in global-error. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/" className="give-global-error-btn give-global-error-btn-secondary">
                Về trang chủ
              </a>
              <button
                type="button"
                onClick={handleRetry}
                className="give-global-error-btn give-global-error-btn-primary"
              >
                Thử lại
              </button>
            </div>
          </div>
        </main>
      </body>
    </html>
  )
}
