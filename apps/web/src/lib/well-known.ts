import { GIVE_CONTACT_EMAIL } from "@/lib/contact"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"
import { APP_ICON_CONTENT_TYPE, APP_ICON_SIZE } from "@/lib/web-manifest"

/**
 * Pure, client-safe builders for RFC 9116 `/.well-known/security.txt` and
 * OpenSearch 1.1 `/opensearch.xml` (Give v119C, DOS/Give#1590).
 *
 * STRICT INVARIANTS:
 * - Zero database queries, zero network calls, zero `Set-Cookie`, `0 VND` AI spend.
 * - Zero imports from `server-only`, `@/server/*`, `node:*`, `@/lib/supabase`, or `ai`.
 * - Canonical origin sanitized strictly via `sanitizeGiveShareOrigin`.
 * - Reuses `GIVE_CONTACT_EMAIL` from `@/lib/contact`; zero fabricated PGP keys or PII.
 * - RFC 9116 `Expires` strictly in the future and `<= 365` days.
 */

export const SECURITY_TXT_PATH = "/.well-known/security.txt" as const
export const SECURITY_TXT_CONTENT_TYPE = "text/plain; charset=utf-8" as const
export const SECURITY_TXT_CACHE_CONTROL = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400" as const

/** Strictly under RFC 9116's 1-year ceiling so leap years and clock skew stay `<= 365` days. */
export const SECURITY_TXT_EXPIRES_DAYS = 360

export const SECURITY_TXT_RESPONSE_HEADERS = {
  "Content-Type": SECURITY_TXT_CONTENT_TYPE,
  "Cache-Control": SECURITY_TXT_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, follow",
} as const

export const OPENSEARCH_PATH = "/opensearch.xml" as const
export const OPENSEARCH_MIME_TYPE = "application/opensearchdescription+xml" as const
export const OPENSEARCH_CONTENT_TYPE = `${OPENSEARCH_MIME_TYPE}; charset=utf-8` as const
export const OPENSEARCH_CACHE_CONTROL = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400" as const

export const OPENSEARCH_SHORT_NAME = "Give" as const
export const OPENSEARCH_DESCRIPTION = "Tìm chiến dịch từ thiện và dự án sáng tạo minh bạch trên Give.vn" as const
export const OPENSEARCH_EXAMPLE_QUERY = "giáo dục" as const
export const OPENSEARCH_SEARCH_TEMPLATE_PATH = "/chien-dich?q={searchTerms}" as const

export const OPENSEARCH_RESPONSE_HEADERS = {
  "Content-Type": OPENSEARCH_CONTENT_TYPE,
  "Cache-Control": OPENSEARCH_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, follow",
} as const

const ILLEGAL_XML_CHARS_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g

const XML_ENTITY_MAP: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
}

const XML_ESCAPE_RE = /[&<>"']/g

function escapeXml(value: string): string {
  return value.replace(ILLEGAL_XML_CHARS_RE, "").replace(XML_ESCAPE_RE, (ch) => XML_ENTITY_MAP[ch] ?? ch)
}

/**
 * Formats an RFC 3339 UTC timestamp strictly in the future and `<= 365` days
 * after `now` (truncated to UTC midnight `SECURITY_TXT_EXPIRES_DAYS` ahead).
 */
export function resolveSecurityTxtExpires(now: Date = new Date()): string {
  const base = Number.isNaN(now.getTime()) ? new Date() : now
  const expires = new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + SECURITY_TXT_EXPIRES_DAYS, 0, 0, 0)
  )
  return expires.toISOString().replace(".000Z", "Z")
}

/**
 * Builds an RFC 9116-compliant `security.txt` payload using Give's canonical
 * contact address (`GIVE_CONTACT_EMAIL`) and public abuse-reporting section.
 */
export function buildSecurityTxt(origin?: string | null, now?: Date): string {
  const base = sanitizeGiveShareOrigin(origin)
  const expires = resolveSecurityTxtExpires(now)

  const lines: string[] = [
    "# Give.vn responsible vulnerability disclosure (RFC 9116)",
    "# Báo cáo lỗ hổng bảo mật: vui lòng gửi email kèm bước tái hiện tối thiểu.",
    `Contact: mailto:${GIVE_CONTACT_EMAIL}`,
    `Contact: ${base}/lien-he#bao-cao-vi-pham`,
    `Expires: ${expires}`,
    "Preferred-Languages: vi, en",
    `Canonical: ${base}${SECURITY_TXT_PATH}`,
    "",
  ]

  return lines.join("\n")
}

/**
 * Builds an OpenSearch 1.1 XML description document so browsers expose Give
 * campaign search (`/chien-dich?q={searchTerms}`) directly from the address bar.
 */
export function buildOpenSearchXml(origin?: string | null): string {
  const base = sanitizeGiveShareOrigin(origin)
  const iconUrl = `${base}/icon`
  const searchTemplate = `${base}${OPENSEARCH_SEARCH_TEMPLATE_PATH}`
  const selfTemplate = `${base}${OPENSEARCH_PATH}`

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">',
    `  <ShortName>${escapeXml(OPENSEARCH_SHORT_NAME)}</ShortName>`,
    `  <Description>${escapeXml(OPENSEARCH_DESCRIPTION)}</Description>`,
    `  <Contact>${escapeXml(GIVE_CONTACT_EMAIL)}</Contact>`,
    "  <InputEncoding>UTF-8</InputEncoding>",
    "  <OutputEncoding>UTF-8</OutputEncoding>",
    "  <Language>vi-VN</Language>",
    `  <Image width="${APP_ICON_SIZE.width}" height="${APP_ICON_SIZE.height}" type="${escapeXml(APP_ICON_CONTENT_TYPE)}">${escapeXml(iconUrl)}</Image>`,
    `  <Url type="text/html" method="get" template="${escapeXml(searchTemplate)}" />`,
    `  <Url type="${escapeXml(OPENSEARCH_MIME_TYPE)}" rel="self" template="${escapeXml(selfTemplate)}" />`,
    `  <Query role="example" searchTerms="${escapeXml(OPENSEARCH_EXAMPLE_QUERY)}" />`,
    "</OpenSearchDescription>",
    "",
  ]

  return lines.join("\n")
}
