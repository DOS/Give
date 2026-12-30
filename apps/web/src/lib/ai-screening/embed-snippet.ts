/**
 * Pure, zero-dependency client-safe helpers for the Community Mod Toolkit:
 * - `/embed/kiem-tra` read-only mini widget URL & `<iframe>` snippet builder
 * - Zero-install 1-click Bookmarklet code generator
 *
 * Security & privacy invariants (DOS/Give#1415, Give v103E):
 * - Zero server-only, Node, Supabase, or AI Gateway imports.
 * - Strict query parameter allowlisting (`theme`: `"light" | "dark"`, `compact`: boolean).
 * - Strict HTML attribute escaping on every interpolated `<iframe>` attribute.
 * - Bookmarklet only accepts `http(s):` pages, loads zero external scripts,
 *   never mutates the host page, opens with `noopener,noreferrer`, and targets
 *   `/kiem-tra?url=` (which pre-fills the input and NEVER auto-submits on GET
 *   per DOS/Give#1382).
 */

export const KIEM_TRA_CANONICAL_ORIGIN = "https://give.vn"

export const KIEM_TRA_EMBED_THEMES = ["light", "dark"] as const
export type KiemTraEmbedTheme = (typeof KIEM_TRA_EMBED_THEMES)[number]

export const KIEM_TRA_EMBED_THEME_LABELS: Record<KiemTraEmbedTheme, string> = {
  light: "Sáng",
  dark: "Tối",
}

export const KIEM_TRA_EMBED_HEIGHT_DEFAULT = 300
export const KIEM_TRA_EMBED_HEIGHT_COMPACT = 216

export const KIEM_TRA_EMBED_DEFAULT_TITLE = "Kiểm tra độ tin cậy bài kêu gọi thiện nguyện · Give.vn"

export interface KiemTraEmbedOptions {
  theme?: KiemTraEmbedTheme
  compact?: boolean
  origin?: string
}

export interface ParsedKiemTraEmbedOptions {
  theme: KiemTraEmbedTheme
  compact: boolean
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

/** Escapes special HTML characters for safe interpolation inside HTML attributes. */
export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

/**
 * Resolves a validated `http:` or `https:` origin, falling back to the
 * canonical `https://give.vn` origin for unset, malformed, or unsafe values.
 */
function resolveSafeOrigin(origin: string | undefined): string {
  const candidate = origin?.trim()
  if (!candidate) return KIEM_TRA_CANONICAL_ORIGIN
  try {
    const parsed = new URL(candidate)
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.origin !== "null") {
      return parsed.origin
    }
  } catch {
    // Fall back to canonical origin below.
  }
  return KIEM_TRA_CANONICAL_ORIGIN
}

/**
 * Parses allowlisted `/embed/kiem-tra` query parameters (`theme`, `compact`).
 * Unknown or malformed values safely fall back to defaults so untrusted query
 * strings never reach styles, classes, or outbound URLs.
 */
export function parseKiemTraEmbedOptions(
  params: Record<string, string | string[] | undefined> = {}
): ParsedKiemTraEmbedOptions {
  const rawTheme = firstParam(params.theme).trim().toLowerCase()
  const theme: KiemTraEmbedTheme = rawTheme === "dark" ? "dark" : "light"
  const compact = firstParam(params.compact).trim() === "1"
  return { theme, compact }
}

/** Builds the relative `/embed/kiem-tra` path with strictly allowlisted query parameters. */
export function buildKiemTraEmbedPath(options: { theme?: KiemTraEmbedTheme; compact?: boolean } = {}): string {
  const params = new URLSearchParams()
  if (options.theme === "dark") params.set("theme", "dark")
  if (options.compact === true) params.set("compact", "1")
  const query = params.toString()
  return `/embed/kiem-tra${query ? `?${query}` : ""}`
}

/** Builds the canonical absolute embed URL (`https://give.vn/embed/kiem-tra?...`). */
export function buildKiemTraEmbedUrl(options: KiemTraEmbedOptions = {}): string {
  const origin = resolveSafeOrigin(options.origin)
  return `${origin}${buildKiemTraEmbedPath(options)}`
}

/**
 * Builds a clean, HTML-escaped, lazy-loaded `<iframe>` snippet pointing to
 * `/embed/kiem-tra` with `referrerpolicy="no-referrer"`.
 */
export function buildKiemTraIframeSnippet(options: KiemTraEmbedOptions & { title?: string } = {}): string {
  const src = buildKiemTraEmbedUrl(options)
  const height = options.compact === true ? KIEM_TRA_EMBED_HEIGHT_COMPACT : KIEM_TRA_EMBED_HEIGHT_DEFAULT
  const cleanedTitle = options.title?.replace(/\s+/g, " ").trim()
  const iframeTitle = cleanedTitle || KIEM_TRA_EMBED_DEFAULT_TITLE

  return `<iframe src="${escapeHtmlAttr(src)}" title="${escapeHtmlAttr(iframeTitle)}" width="100%" height="${height}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="no-referrer"></iframe>`
}

/**
 * Generates a concise, non-destructive browser bookmarklet that opens the
 * currently viewed `http(s):` page inside `https://give.vn/kiem-tra?url=<encoded>`
 * in a new tab with `noopener,noreferrer`.
 *
 * Privacy & security invariants:
 * - Strips URL credentials (`username`, `password`), `#hash` fragment,
 *   sensitive auth/PII query parameter names, and query values carrying raw
 *   emails or Vietnamese phone numbers inside the browser BEFORE encoding into
 *   `?url=` so secrets or fragments never leave the host page.
 * - Preserves opaque/numeric Facebook post-ID query parameters (`story_fbid`,
 *   `fbid`, `id`, `fbclid`, `multi_permalinks`, `comment_id`,
 *   `reply_comment_id`, `post_id`, `video_id`) on `facebook.com` / `fb.com`
 *   when their values are plain ID tokens (`^[a-z0-9._-]+$`) and not domestic
 *   10-digit VN mobile numbers (`^0[35789]\d{8}$`), so Facebook post links are
 *   not broken while still stripping emails, `+84`/free-text phone payloads,
 *   and `?id=<phone>` on non-Facebook hosts (DOS/Give#1435).
 * - Strictly zero external script loading, zero DOM writes, zero cookie/storage
 *   access, and respects DOS/Give#1382 (pre-fills `/kiem-tra` without auto-submitting).
 */
export function buildKiemTraBookmarkletCode(options: { origin?: string } = {}): string {
  const targetPrefix = `${resolveSafeOrigin(options.origin)}/kiem-tra?url=`
  return `javascript:(()=>{try{var p=new URL(location.href);if(p.protocol!=="http:"&&p.protocol!=="https:")return;p.username="";p.password="";p.hash="";var fb=/(?:^|\\.)(?:facebook\\.com|fb\\.com)$/i.test(p.hostname);[...p.searchParams.entries()].forEach(([k,v])=>{var n=k.replace(/[^a-z0-9]/gi,""),s=fb&&/^(?:storyfbid|fbid|id|fbclid|multipermalinks|commentid|replycommentid|postid|videoid)$/i.test(n)&&/^[a-z0-9._-]+$/i.test(v)&&!/^0[35789]\\d{8}$/.test(v);if(/^(?:accesstoken|refreshtoken|idtoken|authtoken|apikey|auth|token|jwt|secret|clientsecret|password|passwd|session|sessionid|csrftoken|email|mail|phone|phonenumber|sodienthoai|sdt|tel|mobile|stk|acc|accno|account|accountno|accountnumber|accountname|bankaccount|banknumber|sotaikhoan|taikhoan|cccd|cmnd|idcard|identity)$/i.test(n)||/[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}/i.test(v)||(!s&&/(?:^|[^\\d])(?:0|\\+?84)[35789]\\d{8}(?!\\d)/.test(v)))p.searchParams.delete(k)});var u=p.toString();window.open(${JSON.stringify(targetPrefix)}+encodeURIComponent(u),"_blank","noopener,noreferrer");}catch{}})();`
}
