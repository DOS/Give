import { EMBED_THEME_LABELS, EMBED_THEMES, escapeHtmlAttr, type EmbedTheme } from "./embed"
import { organizerProfileHref } from "./organizer-handle"

/**
 * Pure helpers for the clickjacking-safe `/embed/u/[handle]` Verified Organizer
 * Transparency Widget and its copy-paste `<iframe>` snippet builder
 * (DOS/Give#418).
 *
 * Client-safe: never imports server-only modules or Supabase clients.
 */

export { EMBED_THEME_LABELS, EMBED_THEMES, escapeHtmlAttr, type EmbedTheme }

export const ORGANIZER_EMBED_HEIGHT_DEFAULT = 280
export const ORGANIZER_EMBED_HEIGHT_COMPACT = 180

export interface OrganizerEmbedOptions {
  theme: EmbedTheme
  compact: boolean
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ""
}

/**
 * Parses strictly allowlisted `/embed/u/[handle]` query parameters
 * (`theme=light|dark|auto`, `compact=1`). Unknown or malformed inputs fall
 * back to defaults so untrusted query strings can never reach styles, classes,
 * or outbound URLs.
 */
export function parseOrganizerEmbedOptions(
  params: Record<string, string | string[] | undefined> = {}
): OrganizerEmbedOptions {
  const rawTheme = firstParam(params.theme)
  const theme: EmbedTheme = rawTheme === "dark" || rawTheme === "auto" ? rawTheme : "light"
  const compact = firstParam(params.compact) === "1"
  return { theme, compact }
}

function safeHttpOrigin(origin: string | undefined): string {
  if (!origin) return ""
  try {
    const parsed = new URL(origin)
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : ""
  } catch {
    return ""
  }
}

export function buildOrganizerEmbedPath(
  handle: string,
  options: { theme?: EmbedTheme; compact?: boolean } = {}
): string {
  const params = new URLSearchParams()
  if (options.theme === "dark" || options.theme === "auto") params.set("theme", options.theme)
  if (options.compact) params.set("compact", "1")
  const query = params.toString()
  return `/embed/u/${encodeURIComponent(handle)}${query ? `?${query}` : ""}`
}

export function buildOrganizerEmbedUrl(
  handle: string,
  options: { origin?: string; theme?: EmbedTheme; compact?: boolean } = {}
): string {
  return `${safeHttpOrigin(options.origin)}${buildOrganizerEmbedPath(handle, options)}`
}

export function buildOrganizerOutboundUrl(handle: string, options: { origin?: string } = {}): string {
  return `${safeHttpOrigin(options.origin)}${organizerProfileHref(handle)}`
}

export function buildOrganizerEmbedIframeCode({
  handle,
  displayName,
  origin,
  theme = "light",
  compact = false,
}: {
  handle: string
  displayName: string
  origin?: string
  theme?: EmbedTheme
  compact?: boolean
}): string {
  const src = buildOrganizerEmbedUrl(handle, { origin, theme, compact })
  const height = compact ? ORGANIZER_EMBED_HEIGHT_COMPACT : ORGANIZER_EMBED_HEIGHT_DEFAULT
  const cleanName = displayName.replace(/\s+/g, " ").trim()
  const iframeTitle = cleanName ? `Hồ sơ minh bạch ${cleanName} · Give` : "Hồ sơ minh bạch Give"

  return `<iframe src="${escapeHtmlAttr(src)}" title="${escapeHtmlAttr(iframeTitle)}" width="100%" height="${height}" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`
}
