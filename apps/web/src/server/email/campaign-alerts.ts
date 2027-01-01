import "server-only"

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { after } from "next/server"
import { Agent, fetch as undiciFetch } from "undici"

import { siteOrigin } from "@/lib/auth/origin"
import {
  campaignConfirmPath,
  campaignOneClickUnsubscribePath,
  campaignUnsubscribePath,
  canSubscribeCampaignEmail,
  CONFIRM_TTL_HOURS,
  INVALID_EMAIL_MESSAGE,
  isCampaignAlertToken,
  isSafeCampaignSlug,
  isValidSubscriberEmail,
  NEUTRAL_SUBSCRIBE_MESSAGE,
  normalizeSubscriberEmail,
  NOT_SUBSCRIBABLE_MESSAGE,
  RATE_LIMITED_MESSAGE,
  SUBSCRIBE_TEMP_ERROR_MESSAGE,
} from "@/lib/campaign-email-alerts"
import { isPublicCampaignVisible, type CampaignStatus, type Db } from "@/lib/campaigns"
import { GIVE_CONTACT_EMAIL } from "@/lib/contact"
import { giveErrorCode } from "@/lib/errors"
import { plainTextExcerpt, truncatePlainText } from "@/lib/following-feed"
import { isUuid } from "@/lib/ids"
import { dbService } from "@/lib/supabase"
import { clientAddress } from "@/server/contributions"
import { DEFAULT_EMAIL_FROM, emailSettingsFromEnv, type EmailSettings } from "@/server/email/provider"
import { escapeHtml } from "@/server/email/templates"
import type { EmailTransport, OutgoingEmail } from "@/server/email/transport"

/**
 * Zero-login pre-launch & campaign update email alerts (DOS/Give#1178).
 *
 * Security & Decree 13 invariants:
 * - Never logs raw email addresses, raw confirm/unsubscribe tokens, or raw IPs.
 * - `computeSubscriberEmailHash` matches `pg_catalog.encode(give.email_hash(v_email), 'hex')`
 *   (SHA-256 hex of UTF-8 `lower(btrim(email))`).
 * - Confirm tokens are always fresh 32-byte CSPRNG values stored only as SHA-256 hex.
 * - Unsubscribe tokens are derived via domain-separated HMAC-SHA256 under
 *   `GIVE_RATE_LIMIT_SECRET` (with `GIVE_RATE_LIMIT_SECRET_PREVIOUS` rotation),
 *   stored only as SHA-256 hex, and re-verified against `unsubscribe_token_hash`
 *   before fan-out so later alert emails carry valid 1-click RFC 8058 unsubscribe
 *   links without storing raw tokens in the database.
 * - Large fan-outs resume across `CRON_SECRET`-authenticated continuation hops
 *   (`/api/cron/campaign-alerts`, up to `MAX_ALERT_CONTINUATION_HOPS`) carrying
 *   the exact keyset cursor (`nextCursor`) and any unsent campaign IDs.
 */

type Env = Record<string, string | undefined>

const UNSUBSCRIBE_HMAC_LABEL = "give:campaign-alert-unsubscribe:v1:"
const DEFAULT_ORIGIN = "https://give.vn"
const CONTROL_OR_NEWLINE = /[\u0000-\u001f\u007f]+/g
const PREHEADER_FILLER = "&zwnj;&nbsp;".repeat(24)
const SANS_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif"

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000
const PER_CAMPAIGN_LIMIT = 5
const GLOBAL_CLIENT_LIMIT = 15
const MAX_RATE_BUCKETS = 10_000
const FANOUT_BATCH_SIZE = 500
const FANOUT_MAX_PAGES = 20
/**
 * Default wall-clock budget per invocation (40 s inside 60 s route `maxDuration`,
 * leaving headroom for `SEND_TIMEOUT_MS` and the 8 s continuation dispatch).
 */
export const FANOUT_DEFAULT_BUDGET_MS = 40_000
/** Maximum time a single SMTP send may take before aborting the socket. */
export const ALERT_SEND_TIMEOUT_MS = 15_000
export const MAX_ALERT_CONTINUATION_HOPS = 10
const CONTINUATION_DISPATCH_TIMEOUT_MS = 8_000
// Below the dispatch abort, so a stalled TCP connect surfaces as a retryable
// `UND_ERR_CONNECT_TIMEOUT` rather than an ambiguous client timeout.
const CONTINUATION_CONNECT_TIMEOUT_MS = 3_000
const CONTINUATION_KEEP_ALIVE_TIMEOUT_MS = 1_000
const CONTINUATION_DISPATCH_MAX_ATTEMPTS = 3
const CONTINUATION_DISPATCH_RETRY_BASE_MS = 250
/**
 * Strict pre-delivery TCP/DNS connection failure codes where the HTTP request
 * never reached `/api/cron/campaign-alerts`. Post-send socket drops
 * (`ECONNRESET`, `UND_ERR_SOCKET`, generic `TypeError`, etc.) are intentionally
 * excluded so a continuation hop never re-runs the same subscriber page and
 * double-emails confirmed subscribers (DOS/Give#1435).
 */
const PRE_DELIVERY_CONNECT_ERROR_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"])
const RPC_TIMEOUT_MS = 5_000
const TRANSIENT_SEND_RETRY_MS = 250
const THROTTLE_STOP_BACKOFF_MS = 1_500
const CONTINUATION_THROTTLE_BACKOFF_MS = 2_000
const CONFIRM_SEND_FAILED_MESSAGE = "Hệ thống tạm thời chưa gửi được email xác nhận. Hãy thử lại sau khoảng 15 phút."

const ALERT_EMAIL_HEAD_STYLE =
  "<style>" +
  "@media only screen and (max-width:600px){" +
  ".email-outer{padding:20px 12px!important}" +
  ".email-header-cell{padding:16px 20px!important}" +
  ".email-card-cell{padding:24px 20px!important}" +
  ".email-heading{font-size:20px!important;line-height:28px!important}" +
  "}" +
  "@media only screen and (max-width:520px){" +
  ".email-cta-table{width:100%!important}" +
  ".email-primary-btn{display:block!important;text-align:center!important;box-sizing:border-box!important}" +
  "}" +
  "</style>" +
  "<style>" +
  ":root{color-scheme:light dark;supported-color-schemes:light dark}" +
  "@media (prefers-color-scheme:dark){" +
  ".email-body{background-color:#0f1115!important;color:#f2f4f7!important}" +
  ".email-card{background-color:#1e222a!important;border-color:#2a2f38!important;border-top-color:#34d399!important}" +
  ".email-card-header{border-bottom-color:#2a2f38!important}" +
  ".email-brand{color:#34d399!important}" +
  ".email-eyebrow{background-color:#0b2a21!important;color:#34d399!important}" +
  ".email-heading,.email-text,.email-summary-val{color:#f2f4f7!important}" +
  ".email-muted,.email-footer-text,.email-footer-link{color:#a3aab8!important}" +
  ".email-summary{background-color:#0b2a21!important;border-left-color:#34d399!important}" +
  ".email-summary-label{color:#6ee7b7!important}" +
  ".email-primary-btn{background-color:#047857!important;border-color:#047857!important;color:#ffffff!important}" +
  ".email-divider{border-top-color:#2a2f38!important}" +
  "}" +
  "</style>"

interface RateBucket {
  count: number
  resetAt: number
}

const EPHEMERAL_RATE_KEY = randomBytes(32)
const rateBuckets = new Map<string, RateBucket>()

function headerSafe(value: string): string {
  return value.replace(CONTROL_OR_NEWLINE, " ").trim()
}

function sanitizeCode(code: unknown): string | undefined {
  return typeof code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : undefined
}

function extractNetworkErrorCode(error: unknown): string | undefined {
  let current: unknown = error
  for (let depth = 0; depth < 3 && current && typeof current === "object"; depth++) {
    const code = sanitizeCode((current as { code?: unknown }).code)
    if (code) return code
    if (Array.isArray((current as { errors?: unknown }).errors)) {
      const subErrors = (current as { errors: unknown[] }).errors
      if (subErrors.length > 0) {
        const subCodes = subErrors.map((sub) =>
          sub && typeof sub === "object" ? sanitizeCode((sub as { code?: unknown }).code) : undefined
        )
        if (subCodes.every((subCode) => subCode !== undefined && PRE_DELIVERY_CONNECT_ERROR_CODES.has(subCode))) {
          return subCodes[0]
        }
        const firstNonRetryable = subCodes.find(
          (subCode) => subCode !== undefined && !PRE_DELIVERY_CONNECT_ERROR_CODES.has(subCode)
        )
        return firstNonRetryable
      }
    }
    current = (current as { cause?: unknown }).cause
  }
  return undefined
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function withSendTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("send_timeout")), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function hmacBucketKey(parts: readonly string[]): string {
  return createHmac("sha256", EPHEMERAL_RATE_KEY).update(parts.join("\0")).digest("base64url")
}

function pruneExpiredBuckets(now: number): void {
  for (const [key, bucket] of rateBuckets) {
    if (bucket.resetAt <= now) rateBuckets.delete(key)
  }
}

function consumeRateBucket(key: string, limit: number, now: number): { allowed: boolean; retryAfterSeconds: number } {
  const existing = rateBuckets.get(key)
  if (!existing || existing.resetAt <= now) {
    if (existing) rateBuckets.delete(key)
    if (rateBuckets.size >= MAX_RATE_BUCKETS) {
      pruneExpiredBuckets(now)
      if (rateBuckets.size >= MAX_RATE_BUCKETS) {
        const excess = rateBuckets.size - MAX_RATE_BUCKETS + 1
        let removed = 0
        for (const oldestKey of rateBuckets.keys()) {
          rateBuckets.delete(oldestKey)
          removed += 1
          if (removed >= excess) break
        }
      }
    }
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
    return { allowed: true, retryAfterSeconds: 0 }
  }

  if (existing.count >= limit) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) }
  }

  existing.count += 1
  return { allowed: true, retryAfterSeconds: 0 }
}

/** Derives an ephemeral, privacy-preserving client key from request headers. */
export function deriveCampaignAlertClientKey(headers: Pick<Headers, "get">): string {
  const vercelFirst = headers.get("x-vercel-forwarded-for")?.split(",")[0] ?? null
  const normalized =
    (vercelFirst ? clientAddress({ get: (name) => (name === "x-real-ip" ? vercelFirst : null) }) : null) ??
    clientAddress(headers)
  return hmacBucketKey(["campaign-alert-client", normalized ?? "unknown"])
}

/** Enforces per-(client, campaign) and global per-client limits in process RAM. */
export function checkCampaignAlertRateLimit(
  clientKey: string,
  campaignId: string,
  now = Date.now()
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const globalKey = hmacBucketKey(["global", clientKey])
  const existingGlobal = rateBuckets.get(globalKey)
  if (existingGlobal && existingGlobal.resetAt > now && existingGlobal.count >= GLOBAL_CLIENT_LIMIT) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((existingGlobal.resetAt - now) / 1000)) }
  }

  const scopedKey = hmacBucketKey(["scoped", clientKey, campaignId])
  const scoped = consumeRateBucket(scopedKey, PER_CAMPAIGN_LIMIT, now)
  if (!scoped.allowed) return { allowed: false, retryAfterSeconds: scoped.retryAfterSeconds }

  const globalResult = consumeRateBucket(globalKey, GLOBAL_CLIENT_LIMIT, now)
  if (!globalResult.allowed) return { allowed: false, retryAfterSeconds: globalResult.retryAfterSeconds }

  return { allowed: true }
}

/** Clears in-memory rate-limit buckets (for unit tests). */
export function resetCampaignAlertRateLimit(): void {
  rateBuckets.clear()
}

/** Matches `pg_catalog.encode(give.email_hash(v_email), 'hex')` on DOS.Me. */
export function computeSubscriberEmailHash(emailNormalized: string): string {
  return createHash("sha256").update(emailNormalized, "utf8").digest("hex")
}

/** Generates a cryptographically random 32-byte URL-safe token (43 base64url chars). */
export function generateConfirmToken(): string {
  return randomBytes(32).toString("base64url")
}

/** Computes the 64-char lowercase hex SHA-256 hash stored in `give.campaign_email_subscribers`. */
export function hashAlertToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex")
}

/** Signing secrets for deterministic, zero-storage-of-raw-token unsubscribe links. */
export function campaignAlertSecrets(env: Env = process.env): string[] {
  const production = env.VERCEL_ENV === "production"
  const min = production ? 32 : 16
  const usable = (value: string | undefined) => (value && value.length >= min ? value : null)
  const current = usable(env.GIVE_RATE_LIMIT_SECRET) ?? (production ? null : usable(env.SUPABASE_SERVICE_ROLE_KEY))
  if (!current) return []
  const previous = usable(env.GIVE_RATE_LIMIT_SECRET_PREVIOUS)
  return previous && previous !== current ? [current, previous] : [current]
}

export function deriveCampaignUnsubscribeToken(campaignId: string, emailHash: string, secret: string): string {
  return createHmac("sha256", secret).update(`${UNSUBSCRIBE_HMAC_LABEL}${campaignId}:${emailHash}`).digest("base64url")
}

/**
 * Re-derives the raw unsubscribe token for a confirmed subscriber during fan-out
 * and verifies its SHA-256 hash matches `expectedHash` in constant time.
 */
export function resolveCampaignUnsubscribeToken(
  campaignId: string,
  emailHash: string,
  expectedHash: string,
  secrets: readonly string[] = campaignAlertSecrets()
): string | null {
  if (!/^[a-f0-9]{64}$/.test(expectedHash) || secrets.length === 0) return null
  const expectedBuf = Buffer.from(expectedHash, "hex")
  for (const secret of secrets) {
    const candidate = deriveCampaignUnsubscribeToken(campaignId, emailHash, secret)
    const candidateBuf = Buffer.from(hashAlertToken(candidate), "hex")
    if (candidateBuf.length === expectedBuf.length && timingSafeEqual(candidateBuf, expectedBuf)) {
      return candidate
    }
  }
  return null
}

function absolute(origin: string, path: string): string {
  return new URL(path, origin).toString()
}

function senderDomain(from: string): string {
  const match = /@([A-Za-z0-9.-]+)>?\s*$/.exec(from)
  return match?.[1]?.toLowerCase() ?? "give.vn"
}

interface BrandedAlertFrame {
  subject: string
  preheader: string
  eyebrow: string
  heading: string
  summary: ReadonlyArray<{ label: string; value: string }>
  paragraphs: readonly string[]
  cta: { href: string; label: string }
  note?: string
  footer: string
  unsubscribeUrl: string
  unsubscribePrompt: string
}

function renderBrandedAlertEmail(frame: BrandedAlertFrame): { subject: string; text: string; html: string } {
  const subject = headerSafe(frame.subject).slice(0, 200)
  const preheader = headerSafe(frame.preheader).slice(0, 160)
  const footerLinkStyle = "color:#5b6270;text-decoration:underline;text-underline-offset:0.2em"

  const summaryRows = frame.summary
    .map((fact, idx) => {
      const pad = idx === frame.summary.length - 1 ? "padding:4px 0 0" : "padding:4px 0 8px"
      return (
        `<tr>` +
        `<td class="email-summary-label" style="${pad};padding-right:12px;font-size:13px;line-height:22px;font-weight:500;color:#065f46;vertical-align:top;white-space:nowrap">${escapeHtml(fact.label)}</td>` +
        `<td class="email-summary-val" style="${pad};font-size:14px;line-height:22px;font-weight:600;color:#111318;text-align:right;vertical-align:top;word-break:break-word">${escapeHtml(fact.value)}</td>` +
        `</tr>`
      )
    })
    .join("")

  const summaryHtml =
    frame.summary.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-summary" style="width:100%;margin:0 0 20px;background-color:#ecfdf5;border-left:3px solid #047857;border-radius:0 6px 6px 0;border-collapse:separate;border-spacing:0">` +
        `<tr><td style="padding:14px 16px">` +
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse">${summaryRows}</table>` +
        `</td></tr></table>`
      : ""

  const paragraphsHtml = frame.paragraphs
    .map(
      (body) =>
        `<p class="email-text" style="margin:0 0 16px;font-family:${SANS_FONT};font-size:15px;line-height:24px;color:#111318">${escapeHtml(body)}</p>`
    )
    .join("")

  const ctaHtml =
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" class="email-cta-table" style="border-collapse:collapse;margin:8px 0 0">` +
    `<tr><td>` +
    `<a href="${escapeHtml(frame.cta.href)}" class="email-primary-btn" style="display:inline-block;background-color:#047857;border-top:13px solid #047857;border-bottom:13px solid #047857;border-left:22px solid #047857;border-right:22px solid #047857;border-radius:6px;color:#ffffff;font-family:${SANS_FONT};font-size:15px;line-height:20px;font-weight:700;text-decoration:none">${escapeHtml(frame.cta.label)}</a>` +
    `</td></tr></table>`

  const noteHtml = frame.note
    ? `<p class="email-muted" style="margin:16px 0 0;font-family:${SANS_FONT};font-size:13px;line-height:20px;color:#5b6270">${escapeHtml(frame.note)}</p>`
    : ""

  const html = [
    "<!DOCTYPE html>",
    '<html lang="vi"><head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="x-apple-disable-message-reformatting">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="supported-color-schemes" content="light dark">',
    `<title>${escapeHtml(subject)}</title>`,
    ALERT_EMAIL_HEAD_STYLE,
    "</head>",
    `<body class="email-body" style="margin:0;padding:0;background-color:#f7f8fa;color:#111318;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">`,
    `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#f7f8fa;mso-hide:all">${escapeHtml(preheader)}${PREHEADER_FILLER}</div>`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-body" style="width:100%;border-collapse:collapse;background-color:#f7f8fa;margin:0;padding:0">`,
    `<tr><td align="center" class="email-outer" style="padding:32px 16px;font-family:${SANS_FONT}">`,
    `<!--[if mso]><table role="presentation" width="560" cellspacing="0" cellpadding="0" border="0" align="center"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-shell" style="max-width:560px;width:100%;margin:0 auto;border-collapse:collapse;text-align:left">`,
    `<tr><td>`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-card" style="width:100%;border-collapse:separate;border-spacing:0;background-color:#ffffff;border:1px solid #e6e8ec;border-top:3px solid #047857;border-radius:6px;overflow:hidden">`,
    `<tr><td class="email-header-cell email-card-header" style="padding:18px 28px;border-bottom:1px solid #e6e8ec">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse"><tr>`,
    `<td style="vertical-align:middle;font-family:${SANS_FONT}"><span class="email-brand" style="font-size:20px;line-height:24px;font-weight:700;letter-spacing:-0.02em;color:#047857">Give.vn</span></td>`,
    `<td align="right" style="vertical-align:middle;font-family:${SANS_FONT}"><span class="email-eyebrow" style="display:inline-block;padding:4px 10px;border-radius:4px;background-color:#ecfdf5;color:#047857;font-size:12px;line-height:16px;font-weight:600;white-space:nowrap">${escapeHtml(frame.eyebrow)}</span></td>`,
    `</tr></table>`,
    `</td></tr>`,
    `<tr><td class="email-card-cell" style="padding:32px 28px;font-family:${SANS_FONT}">`,
    `<h1 class="email-heading" style="margin:0 0 16px;font-family:${SANS_FONT};font-size:22px;line-height:30px;font-weight:700;letter-spacing:-0.015em;color:#111318">${escapeHtml(frame.heading)}</h1>`,
    summaryHtml,
    paragraphsHtml,
    ctaHtml,
    noteHtml,
    `</td></tr></table>`,
    `</td></tr>`,
    `<tr><td style="padding:20px 4px 0;font-family:${SANS_FONT}">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse">`,
    `<tr><td class="email-divider" style="border-top:1px solid #e6e8ec;padding-top:16px">`,
    `<p class="email-footer-text" style="margin:0;font-family:${SANS_FONT};font-size:13px;line-height:20px;color:#5b6270">${escapeHtml(frame.footer)} Cần hỗ trợ: <a href="mailto:${escapeHtml(GIVE_CONTACT_EMAIL)}" class="email-footer-link" style="${footerLinkStyle}">${escapeHtml(GIVE_CONTACT_EMAIL)}</a>.</p>`,
    `<p class="email-footer-text" style="margin:8px 0 0;font-family:${SANS_FONT};font-size:13px;line-height:20px;color:#5b6270">${escapeHtml(frame.unsubscribePrompt)} <a href="${escapeHtml(frame.unsubscribeUrl)}" class="email-footer-link" style="${footerLinkStyle}">Hủy đăng ký</a>.</p>`,
    `</td></tr></table>`,
    `</td></tr></table>`,
    `<!--[if mso]></td></tr></table><![endif]-->`,
    `</td></tr></table></body></html>`,
  ].join("")

  const textParts = [
    frame.heading,
    "",
    ...frame.summary.map((f) => `${f.label}: ${f.value}`),
    ...(frame.summary.length > 0 ? [""] : []),
    ...frame.paragraphs.flatMap((p) => [p, ""]),
    `${frame.cta.label}: ${frame.cta.href}`,
    "",
    ...(frame.note ? [frame.note, ""] : []),
    "--",
    `${frame.footer} Cần hỗ trợ: ${GIVE_CONTACT_EMAIL}.`,
    `${frame.unsubscribePrompt} Hủy đăng ký: ${frame.unsubscribeUrl}`,
  ]

  return { subject, text: textParts.join("\n"), html }
}

export interface ConfirmEmailInput {
  to: string
  from: string
  origin: string
  campaignId: string
  campaignTitle: string
  campaignSlug: string
  prelaunch: boolean
  confirmToken: string
  unsubscribeToken: string
  subscriberId: string
}

export function buildCampaignAlertConfirmEmail(input: ConfirmEmailInput): OutgoingEmail {
  const safeTitle = headerSafe(input.campaignTitle)
  const confirmUrl = absolute(input.origin, campaignConfirmPath(input.confirmToken, input.campaignSlug))
  const unsubscribeUrl = absolute(input.origin, campaignUnsubscribePath(input.unsubscribeToken))
  const oneClickUrl = absolute(input.origin, campaignOneClickUnsubscribePath(input.unsubscribeToken))
  // Non-secret per-token discriminator so 15m pending resends and 24h re-opt-ins
  // produce distinct Message-IDs and idempotency keys without ever exposing raw tokens.
  const tokenDiscriminator = hashAlertToken(input.confirmToken).slice(0, 16)

  const rendered = renderBrandedAlertEmail({
    subject: `Xác nhận nhận thông báo chiến dịch “${safeTitle}” trên Give.vn`,
    preheader: input.prelaunch
      ? `Xác nhận email để nhận thông báo ngay khi “${safeTitle}” mở gây quỹ.`
      : `Xác nhận email để nhận cập nhật mới nhất từ chiến dịch “${safeTitle}”.`,
    eyebrow: input.prelaunch ? "Sắp ra mắt" : "Xác nhận đăng ký",
    heading: "Xác nhận nhận email thông báo chiến dịch",
    summary: [
      { label: "Chiến dịch", value: safeTitle },
      {
        label: "Thông báo gồm",
        value: input.prelaunch
          ? "Ngày mở gây quỹ, cập nhật giải ngân & báo cáo tổng kết"
          : "Cập nhật tiến độ giải ngân & báo cáo tổng kết",
      },
      { label: "Hiệu lực liên kết", value: `${CONFIRM_TTL_HOURS} giờ` },
    ],
    paragraphs: [
      `Bạn (hoặc ai đó dùng địa chỉ email này) vừa đăng ký nhận thông báo qua email cho chiến dịch “${safeTitle}” trên Give.vn mà không cần tạo tài khoản.`,
      "Hãy bấm nút bên dưới để xác nhận. Give chỉ gửi thông báo về đúng chiến dịch này và bạn có thể hủy nhận email bất cứ lúc nào qua liên kết hủy đăng ký trong mỗi thư.",
    ],
    cta: { href: confirmUrl, label: "Xác nhận nhận thông báo" },
    note: `Nếu bạn không đăng ký, hãy bỏ qua email này. Địa chỉ của bạn sẽ không nhận thêm thông báo nào và dữ liệu chưa xác nhận sẽ tự xóa sau 7 ngày kể từ khi liên kết xác nhận (hiệu lực ${CONFIRM_TTL_HOURS} giờ) hết hạn.`,
    footer: "Email xác nhận đăng ký thông báo chiến dịch từ Give.vn.",
    unsubscribeUrl,
    unsubscribePrompt: "Không muốn nhận email về chiến dịch này?",
  })

  const idempotencyKey = `campaign-alert-confirm:${input.campaignId}:${input.subscriberId}:${tokenDiscriminator}`
  return {
    from: input.from,
    to: input.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    headers: {
      "Message-ID": `<campaign-alert-confirm-${input.subscriberId}-${tokenDiscriminator}@${senderDomain(input.from)}>`,
      "Auto-Submitted": "auto-generated",
      "List-Unsubscribe": `<${oneClickUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    idempotencyKey,
  }
}

export type CampaignAlertBroadcastKind = "campaign_update" | "campaign_launched" | "campaign_impact_report"

export function isCampaignAlertBroadcastKind(value: unknown): value is CampaignAlertBroadcastKind {
  return value === "campaign_update" || value === "campaign_launched" || value === "campaign_impact_report"
}

export interface UpdateAlertEmailInput {
  to: string
  from: string
  origin: string
  campaignId: string
  campaignTitle: string
  campaignSlug: string
  kind: CampaignAlertBroadcastKind
  updateTitle?: string | null
  /** Already plain text: see `campaignAlertExcerpt`. */
  updateExcerpt?: string | null
  eventKey: string
  subscriberId: string
  unsubscribeToken: string
}

const ALERT_EXCERPT_MAX_CHARS = 280

/**
 * Reduces an organizer-written Markdown body to the plain-text email excerpt.
 * Call it exactly once, where the body enters the alert flow (schedulers and
 * the continuation route's row lookup). Fan-out, email building and
 * continuation payloads carry the plain result (DOS/Give#1474).
 */
export function campaignAlertExcerpt(markdown: string | null | undefined): string | null {
  return plainTextExcerpt(markdown, ALERT_EXCERPT_MAX_CHARS) || null
}

/** Bounds an already plain excerpt; unchanged when run again on a later hop. */
function normalizePlainExcerpt(plain: string | null | undefined): string | null {
  if (!plain) return null
  return truncatePlainText(plain.replace(/\s+/g, " ").trim(), ALERT_EXCERPT_MAX_CHARS) || null
}

export function buildCampaignAlertUpdateEmail(input: UpdateAlertEmailInput): OutgoingEmail {
  const safeTitle = headerSafe(input.campaignTitle)
  const safeUpdateTitle = input.updateTitle ? headerSafe(input.updateTitle) : null
  const excerpt = normalizePlainExcerpt(input.updateExcerpt)
  const campaignHref = isSafeCampaignSlug(input.campaignSlug) ? `/chien-dich/${input.campaignSlug}` : "/chien-dich"
  const ctaHref =
    input.kind === "campaign_update" && isSafeCampaignSlug(input.campaignSlug)
      ? absolute(input.origin, `${campaignHref}/cap-nhat`)
      : input.kind === "campaign_impact_report" && isSafeCampaignSlug(input.campaignSlug)
        ? absolute(input.origin, `${campaignHref}#bao-cao-tong-ket`)
        : absolute(input.origin, campaignHref)
  const unsubscribeUrl = absolute(input.origin, campaignUnsubscribePath(input.unsubscribeToken))
  const oneClickUrl = absolute(input.origin, campaignOneClickUnsubscribePath(input.unsubscribeToken))

  const isLaunched = input.kind === "campaign_launched"
  const isImpactReport = input.kind === "campaign_impact_report"

  const subject = isLaunched
    ? `Chiến dịch “${safeTitle}” đã chính thức mở gây quỹ trên Give.vn`
    : isImpactReport
      ? `Báo cáo tổng kết chiến dịch “${safeTitle}” đã được công bố`
      : `Cập nhật mới từ chiến dịch “${safeTitle}”`

  const preheader = isLaunched
    ? `Chiến dịch “${safeTitle}” bạn theo dõi đã mở nhận ủng hộ công khai.`
    : isImpactReport
      ? `Người tổ chức vừa công bố báo cáo tổng kết tác động cho chiến dịch “${safeTitle}”.`
      : (safeUpdateTitle ?? `Người tổ chức vừa đăng cập nhật mới cho chiến dịch “${safeTitle}”.`)

  const eyebrow = isLaunched ? "Đã mở gây quỹ" : isImpactReport ? "Báo cáo tổng kết" : "Cập nhật chiến dịch"

  const heading = isLaunched
    ? "Chiến dịch bạn quan tâm đã mở gây quỹ"
    : isImpactReport
      ? "Báo cáo tổng kết chiến dịch đã được công bố"
      : (safeUpdateTitle ?? "Chiến dịch vừa có cập nhật mới")

  const paragraphs = isLaunched
    ? [
        `Chiến dịch “${safeTitle}” đã chính thức mở công khai trên Give.vn. Mọi khoản ủng hộ đi thẳng vào tài khoản nhận của chiến dịch và công khai sao kê minh bạch.`,
      ]
    : isImpactReport
      ? [
          `Người tổ chức chiến dịch “${safeTitle}” vừa công bố báo cáo tổng kết tác động công khai trên Give.vn.`,
          ...(excerpt ? [excerpt] : []),
        ]
      : [
          `Người tổ chức chiến dịch “${safeTitle}” vừa đăng một cập nhật công khai mới trên Give.vn.`,
          ...(excerpt ? [excerpt] : []),
        ]

  const ctaLabel = isLaunched ? "Xem chiến dịch ngay" : isImpactReport ? "Xem báo cáo tổng kết" : "Xem cập nhật đầy đủ"

  const rendered = renderBrandedAlertEmail({
    subject,
    preheader,
    eyebrow,
    heading,
    summary: [
      { label: "Chiến dịch", value: safeTitle },
      ...(safeUpdateTitle && input.kind === "campaign_update" ? [{ label: "Cập nhật", value: safeUpdateTitle }] : []),
    ],
    paragraphs,
    cta: { href: ctaHref, label: ctaLabel },
    footer: "Bạn nhận email này vì đã đăng ký và xác nhận nhận thông báo cho chiến dịch này trên Give.vn.",
    unsubscribeUrl,
    unsubscribePrompt: "Không muốn nhận thông báo về chiến dịch này nữa?",
  })

  const idempotencyKey = `campaign-alert:${input.kind}:${input.campaignId}:${input.eventKey}:${input.subscriberId}`
  return {
    from: input.from,
    to: input.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    headers: {
      "Message-ID": `<campaign-alert-${input.subscriberId}-${headerSafe(input.eventKey).replace(/[^A-Za-z0-9_-]/g, "")}@${senderDomain(input.from)}>`,
      "Auto-Submitted": "auto-generated",
      "List-Unsubscribe": `<${oneClickUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    idempotencyKey,
  }
}

/**
 * Resolves email transport & origin for campaign alert delivery while preserving
 * `usesProductionDatabase()` fail-closed protection on DB-backed operations
 * (never strips Supabase env keys). Outside Production, only falls back to a
 * localhost link origin when unset.
 */
export function resolveCampaignAlertEmailSettings(env: Env = process.env): EmailSettings {
  if (env.VERCEL_ENV === "production") {
    return emailSettingsFromEnv(env)
  }
  const nonProdEnv: Env = {
    ...env,
    EMAIL_LINK_ORIGIN: env.EMAIL_LINK_ORIGIN?.trim() || env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000",
  }
  return emailSettingsFromEnv(nonProdEnv)
}

function firstRpcRow<T extends Record<string, unknown>>(data: unknown): T | null {
  if (Array.isArray(data)) {
    const first = data[0]
    return first && typeof first === "object" ? (first as T) : null
  }
  return data && typeof data === "object" ? (data as T) : null
}

async function sendWithTimeoutAndRetry(
  transport: EmailTransport,
  email: OutgoingEmail,
  options: {
    sendTimeoutMs?: number
    retryDelayMs?: number
    throttleBackoffMs?: number
    canFitMs?: (neededMs: number) => boolean
  } = {}
): Promise<
  | { ok: true; messageId: string | null }
  | {
      ok: false
      permanent: boolean
      outcomeUnknown?: boolean
      hold?: boolean
      stop?: boolean
      timedOut?: boolean
      retryable?: boolean
      preEnvelopeFailure?: boolean
    }
> {
  const sendTimeoutMs = options.sendTimeoutMs ?? ALERT_SEND_TIMEOUT_MS
  const retryDelayMs = options.retryDelayMs ?? TRANSIENT_SEND_RETRY_MS
  const throttleBackoffMs = options.throttleBackoffMs ?? THROTTLE_STOP_BACKOFF_MS

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await withSendTimeout(transport.send(email), sendTimeoutMs)
      if (res.ok) return res
      // Never resend when outcomeUnknown is true (provider may have accepted after MAIL FROM),
      // on permanent refusal, or on account-wide daily quota hold.
      if (res.permanent || res.outcomeUnknown || res.hold || attempt === 2) {
        const preEnvelopeFailure =
          !res.permanent && !res.outcomeUnknown && !res.hold && !res.stop && transport.reachedEnvelope?.() === false
        return {
          ok: false,
          permanent: res.permanent,
          outcomeUnknown: res.outcomeUnknown,
          hold: res.hold,
          stop: res.stop,
          preEnvelopeFailure,
        }
      }
      const waitMs = res.stop ? throttleBackoffMs : retryDelayMs
      if (options.canFitMs && !options.canFitMs(waitMs + sendTimeoutMs)) {
        return { ok: false, permanent: false, retryable: true, stop: res.stop }
      }
      if (waitMs > 0) await pause(waitMs)
    } catch (error) {
      const timedOut = error instanceof Error && error.message === "send_timeout"
      if (timedOut) {
        transport.abort?.()
        return {
          ok: false,
          permanent: false,
          timedOut: true,
          outcomeUnknown: transport.reachedEnvelope?.() ?? true,
        }
      }
      if (attempt === 2) {
        return {
          ok: false,
          permanent: false,
          preEnvelopeFailure: transport.reachedEnvelope?.() === false,
        }
      }
      if (options.canFitMs && !options.canFitMs(retryDelayMs + sendTimeoutMs)) {
        return { ok: false, permanent: false, retryable: true }
      }
      if (retryDelayMs > 0) await pause(retryDelayMs)
    }
  }
  return { ok: false, permanent: false }
}

export interface SubscribeCampaignAlertInput {
  campaignId: string
  email: string
  clientKey: string
  db?: Db
  transport?: EmailTransport
  from?: string
  origin?: string
  env?: Env
  now?: number
  retryDelayMs?: number
  sendTimeoutMs?: number
  /** When true, dispatches confirmation SMTP inside Next.js `after()` so subscribe response timing never leaks status. */
  asyncDelivery?: boolean
}

export type SubscribeCampaignAlertResult =
  { ok: true; message: string; sentConfirmation: boolean } | { ok: false; message: string; rateLimited?: boolean }

export async function subscribeToCampaignEmailAlerts(
  input: SubscribeCampaignAlertInput
): Promise<SubscribeCampaignAlertResult> {
  const rate = checkCampaignAlertRateLimit(input.clientKey, input.campaignId, input.now)
  if (!rate.allowed) {
    return { ok: false, rateLimited: true, message: RATE_LIMITED_MESSAGE }
  }

  if (!isUuid(input.campaignId)) {
    return { ok: false, message: NOT_SUBSCRIBABLE_MESSAGE }
  }

  if (!isValidSubscriberEmail(input.email)) {
    return { ok: false, message: INVALID_EMAIL_MESSAGE }
  }

  const env = input.env ?? process.env
  const secrets = campaignAlertSecrets(env)
  if (secrets.length === 0) {
    // Fail closed BEFORE mutating the database: rows created without a signing
    // secret could never derive verifiable 1-click unsubscribe links on fan-out.
    console.error("campaign_alerts.secret_not_configured", { campaignId: input.campaignId })
    return { ok: false, message: SUBSCRIBE_TEMP_ERROR_MESSAGE }
  }

  // Resolve email transport/settings BEFORE calling subscribe_campaign_email so
  // a misconfigured environment never commits a pending row + 15m cooldown.
  let transport: EmailTransport
  let from: string
  let origin: string
  let ownsTransport = false

  if (input.transport) {
    transport = input.transport
    from = input.from ?? env.EMAIL_FROM?.trim() ?? DEFAULT_EMAIL_FROM
    origin = input.origin ?? env.EMAIL_LINK_ORIGIN?.trim() ?? DEFAULT_ORIGIN
  } else {
    const settings = resolveCampaignAlertEmailSettings(env)
    if (!settings.ok) {
      console.error("campaign_alerts.email_not_configured", {
        campaignId: input.campaignId,
        missingCount: settings.missing.length,
      })
      return { ok: false, message: SUBSCRIBE_TEMP_ERROR_MESSAGE }
    }
    transport = settings.transport
    from = input.from ?? settings.options.from
    origin = input.origin ?? settings.options.origin
    ownsTransport = true
  }

  const db = input.db ?? dbService()
  let handedTransportToAfter = false

  try {
    const { data: campaignRow, error: campaignError } = await db
      .from("campaigns")
      .select("id, slug, title, status, prelaunch_public, starts_at")
      .eq("id", input.campaignId)
      .maybeSingle()

    if (campaignError) {
      console.warn("campaign_alerts.campaign_lookup_failed", {
        campaignId: input.campaignId,
        code: sanitizeCode(campaignError.code),
      })
      return { ok: false, message: SUBSCRIBE_TEMP_ERROR_MESSAGE }
    }

    const campaign = campaignRow as {
      id: string
      slug: string
      title: string
      status: CampaignStatus
      prelaunch_public?: boolean | null
      starts_at?: string | null
    } | null

    if (!campaign || !canSubscribeCampaignEmail(campaign, false, new Date(input.now ?? Date.now()))) {
      return { ok: false, message: NOT_SUBSCRIBABLE_MESSAGE }
    }

    const emailNormalized = normalizeSubscriberEmail(input.email)
    const emailHash = computeSubscriberEmailHash(emailNormalized)
    const unsubscribeToken = deriveCampaignUnsubscribeToken(campaign.id, emailHash, secrets[0])
    const unsubscribeTokenHash = hashAlertToken(unsubscribeToken)

    let confirmToken = generateConfirmToken()
    let confirmTokenHash = hashAlertToken(confirmToken)
    if (confirmTokenHash === unsubscribeTokenHash) {
      confirmToken = generateConfirmToken()
      confirmTokenHash = hashAlertToken(confirmToken)
    }

    const { data, error } = await db.rpc("subscribe_campaign_email", {
      p_campaign_id: campaign.id,
      p_email_normalized: emailNormalized,
      p_email_hash: emailHash,
      p_confirm_token_hash: confirmTokenHash,
      p_unsubscribe_token_hash: unsubscribeTokenHash,
      p_confirm_ttl_hours: CONFIRM_TTL_HOURS,
    })

    if (error) {
      const giveCode = giveErrorCode(error)
      if (giveCode === "GIVE_CAMPAIGN_NOT_SUBSCRIBABLE") {
        return { ok: false, message: NOT_SUBSCRIBABLE_MESSAGE }
      }
      if (giveCode === "GIVE_INVALID_EMAIL") {
        return { ok: false, message: INVALID_EMAIL_MESSAGE }
      }
      console.warn("campaign_alerts.subscribe_rpc_failed", {
        campaignId: campaign.id,
        code: sanitizeCode(giveCode ?? error.code),
      })
      return { ok: false, message: SUBSCRIBE_TEMP_ERROR_MESSAGE }
    }

    const row = firstRpcRow<{
      subscriber_id?: unknown
      status?: unknown
      needs_confirmation?: unknown
    }>(data)

    const needsConfirmation = row?.needs_confirmation === true
    const subscriberId = typeof row?.subscriber_id === "string" ? row.subscriber_id : ""

    if (!needsConfirmation || !subscriberId) {
      // Anti-enumeration: already confirmed, or within 15m/24h cooldown — return
      // the exact same neutral Vietnamese confirmation message without emailing.
      return { ok: true, message: NEUTRAL_SUBSCRIBE_MESSAGE, sentConfirmation: false }
    }

    const outgoing = buildCampaignAlertConfirmEmail({
      to: emailNormalized,
      from,
      origin,
      campaignId: campaign.id,
      campaignTitle: campaign.title,
      campaignSlug: campaign.slug,
      prelaunch: campaign.status !== "live",
      confirmToken,
      unsubscribeToken,
      subscriberId,
    })

    if (input.asyncDelivery) {
      try {
        after(async () => {
          try {
            const asyncRes = await sendWithTimeoutAndRetry(transport, outgoing, {
              sendTimeoutMs: input.sendTimeoutMs,
              retryDelayMs: input.retryDelayMs,
              throttleBackoffMs: input.retryDelayMs,
            })
            if (!asyncRes.ok) {
              console.error("campaign_alerts.confirm_send_failed", {
                campaignId: campaign.id,
                permanent: asyncRes.permanent,
                outcomeUnknown: asyncRes.outcomeUnknown === true,
              })
            }
          } finally {
            if (ownsTransport) transport.close?.()
          }
        })
        handedTransportToAfter = true
        return { ok: true, message: NEUTRAL_SUBSCRIBE_MESSAGE, sentConfirmation: true }
      } catch {
        // Outside Next.js request scope (e.g. unit tests): fall back to synchronous send below.
      }
    }

    const sendResult = await sendWithTimeoutAndRetry(transport, outgoing, {
      sendTimeoutMs: input.sendTimeoutMs,
      retryDelayMs: input.retryDelayMs,
      throttleBackoffMs: input.retryDelayMs,
    })
    if (!sendResult.ok) {
      console.warn("campaign_alerts.confirm_send_failed", {
        campaignId: campaign.id,
        permanent: sendResult.permanent,
        outcomeUnknown: sendResult.outcomeUnknown === true,
      })
      return { ok: false, message: CONFIRM_SEND_FAILED_MESSAGE }
    }
    return { ok: true, message: NEUTRAL_SUBSCRIBE_MESSAGE, sentConfirmation: true }
  } finally {
    if (ownsTransport && !handedTransportToAfter) transport.close?.()
  }
}

export type ConfirmCampaignAlertResult =
  | { status: "confirmed"; campaignSlug: string | null }
  | { status: "expired" | "not_found" | "invalid" | "error"; campaignSlug: string | null }

export async function confirmCampaignEmailSubscription(
  rawToken: string,
  options: { db?: Db; fallbackSlug?: string | null } = {}
): Promise<ConfirmCampaignAlertResult> {
  const safeFallbackSlug = isSafeCampaignSlug(options.fallbackSlug) ? options.fallbackSlug : null
  if (!isCampaignAlertToken(rawToken)) {
    return { status: "invalid", campaignSlug: safeFallbackSlug }
  }

  const db = options.db ?? dbService()
  const tokenHash = hashAlertToken(rawToken)
  const { data, error } = await db.rpc("confirm_campaign_email_subscription", {
    p_confirm_token_hash: tokenHash,
  })

  if (error) {
    console.warn("campaign_alerts.confirm_rpc_failed", { code: sanitizeCode(error.code) })
    return { status: "error", campaignSlug: safeFallbackSlug }
  }

  const row = firstRpcRow<{ confirmed?: unknown; campaign_id?: unknown; status?: unknown }>(data)
  if (row?.confirmed === true) {
    // Always resolve the authoritative slug from row.campaign_id first so a
    // tampered ?slug= query param never overrides the confirmed campaign link.
    let resolvedSlug: string | null = null
    if (typeof row.campaign_id === "string" && isUuid(row.campaign_id)) {
      try {
        const { data: camp } = await db.from("campaigns").select("slug").eq("id", row.campaign_id).maybeSingle()
        const slug = (camp as { slug?: unknown } | null)?.slug
        if (isSafeCampaignSlug(slug)) resolvedSlug = slug
      } catch {
        // Non-fatal: confirmation already succeeded; fall back to validated slug.
      }
    }
    return { status: "confirmed", campaignSlug: resolvedSlug ?? safeFallbackSlug }
  }

  if (row?.status === "expired") {
    return { status: "expired", campaignSlug: safeFallbackSlug }
  }
  return { status: row?.status === "invalid" ? "invalid" : "not_found", campaignSlug: safeFallbackSlug }
}

export type UnsubscribeCampaignAlertResult = { status: "done" | "invalid" | "error" }

export async function unsubscribeCampaignEmailAlert(
  rawToken: string,
  options: { db?: Db } = {}
): Promise<UnsubscribeCampaignAlertResult> {
  if (!isCampaignAlertToken(rawToken)) {
    return { status: "invalid" }
  }

  const db = options.db ?? dbService()
  const tokenHash = hashAlertToken(rawToken)
  const { data, error } = await db.rpc("unsubscribe_campaign_email", {
    p_unsubscribe_token_hash: tokenHash,
  })

  if (error) {
    console.warn("campaign_alerts.unsubscribe_rpc_failed", { code: sanitizeCode(error.code) })
    return { status: "error" }
  }

  const row = firstRpcRow<{ unsubscribed?: unknown }>(data)
  return { status: row?.unsubscribed === true ? "done" : "invalid" }
}

export interface FanOutCampaignAlertInput {
  campaignId: string
  campaignSlug: string
  campaignTitle: string
  kind: CampaignAlertBroadcastKind
  eventKey: string
  updateTitle?: string | null
  /** Already plain text: see `campaignAlertExcerpt`. */
  updateExcerpt?: string | null
  db?: Db
  transport?: EmailTransport
  from?: string
  origin?: string
  env?: Env
  batchSize?: number
  maxPages?: number
  budgetMs?: number
  sendTimeoutMs?: number
  /** Keyset resume cursor (`give.list_confirmed_campaign_subscribers.p_after_id`). */
  startAfterId?: string | null
  now?: () => number
  retryDelayMs?: number
}

export type FanOutStopReason = "completed" | "throttled" | "held" | "budget_exhausted" | "transient_error" | "error"

export function isContinuableStopReason(reason: FanOutStopReason): boolean {
  return reason === "budget_exhausted" || reason === "throttled" || reason === "transient_error"
}

export interface FanOutCampaignAlertResult {
  sent: number
  failed: number
  skipped: number
  pages: number
  stoppedReason: FanOutStopReason
  /**
   * Keyset cursor of the last subscriber actually settled (sent, skipped, or
   * permanently failed). Never advances past a subscriber stopped by budget or
   * throttling, so a continuation hop resumes right at that subscriber with
   * zero drops and zero duplicates.
   */
  nextCursor: string | null
}

/**
 * Deadline-bounded, keyset-paginated fan-out to confirmed zero-login subscribers
 * via `give.list_confirmed_campaign_subscribers`. Enforces per-send timeout +
 * `transport.abort()`, verifies every subscriber's unsubscribe token hash in
 * constant time, and returns `nextCursor` + `stoppedReason` so continuation hops
 * (`/api/cron/campaign-alerts`) deliver remaining recipients seamlessly.
 */
export async function fanOutCampaignEmailAlert(input: FanOutCampaignAlertInput): Promise<FanOutCampaignAlertResult> {
  const initialCursor = input.startAfterId && isUuid(input.startAfterId) ? input.startAfterId : null
  const result: FanOutCampaignAlertResult = {
    sent: 0,
    failed: 0,
    skipped: 0,
    pages: 0,
    stoppedReason: "completed",
    nextCursor: initialCursor,
  }
  if (!isUuid(input.campaignId)) return result

  const env = input.env ?? process.env
  const secrets = campaignAlertSecrets(env)
  if (secrets.length === 0) {
    console.warn("campaign_alerts.fanout_no_secret", { campaignId: input.campaignId, kind: input.kind })
    result.stoppedReason = "error"
    return result
  }

  let transport: EmailTransport
  let from: string
  let origin: string
  let ownsTransport = false

  if (input.transport) {
    transport = input.transport
    from = input.from ?? env.EMAIL_FROM?.trim() ?? DEFAULT_EMAIL_FROM
    origin = input.origin ?? env.EMAIL_LINK_ORIGIN?.trim() ?? DEFAULT_ORIGIN
  } else {
    const settings = resolveCampaignAlertEmailSettings(env)
    if (!settings.ok) {
      console.warn("campaign_alerts.fanout_email_not_configured", {
        campaignId: input.campaignId,
        kind: input.kind,
        missingCount: settings.missing.length,
      })
      result.stoppedReason = "error"
      return result
    }
    transport = settings.transport
    from = input.from ?? settings.options.from
    origin = input.origin ?? settings.options.origin
    ownsTransport = true
  }

  const db = input.db ?? dbService()
  const batchSize = Math.min(Math.max(1, input.batchSize ?? FANOUT_BATCH_SIZE), 1000)
  const maxPages = Math.min(Math.max(1, input.maxPages ?? FANOUT_MAX_PAGES), 100)
  const budgetMs = Math.max(1, input.budgetMs ?? FANOUT_DEFAULT_BUDGET_MS)
  const sendTimeoutMs = Math.min(input.sendTimeoutMs ?? ALERT_SEND_TIMEOUT_MS, budgetMs)
  const now = input.now ?? Date.now
  const startedAt = now()
  const canFitMs = (neededMs: number) => now() - startedAt + neededMs <= budgetMs

  let afterId: string | null = initialCursor
  try {
    for (let page = 0; page < maxPages; page++) {
      if (!canFitMs(Math.min(RPC_TIMEOUT_MS, budgetMs))) {
        result.stoppedReason = "budget_exhausted"
        break
      }

      const rpcRes: { data: unknown; error: { code?: string } | null } = await db
        .rpc("list_confirmed_campaign_subscribers", {
          p_campaign_id: input.campaignId,
          p_after_id: afterId,
          p_limit: batchSize,
        })
        .abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS))
      const { data, error } = rpcRes

      if (error) {
        console.warn("campaign_alerts.fanout_list_failed", {
          campaignId: input.campaignId,
          kind: input.kind,
          code: sanitizeCode(error.code),
          page,
        })
        result.stoppedReason = "transient_error"
        break
      }

      const rows = Array.isArray(data)
        ? (data as Array<{
            id?: unknown
            email_normalized?: unknown
            email_hash?: unknown
            unsubscribe_token_hash?: unknown
          }>)
        : []

      if (rows.length === 0) break
      result.pages += 1

      let stopped = false
      for (const row of rows) {
        if (!canFitMs(sendTimeoutMs)) {
          result.stoppedReason = "budget_exhausted"
          stopped = true
          break
        }

        const subscriberId = typeof row.id === "string" ? row.id : ""
        const emailNormalized = typeof row.email_normalized === "string" ? row.email_normalized : ""
        const emailHash = typeof row.email_hash === "string" ? row.email_hash : ""
        const unsubHash = typeof row.unsubscribe_token_hash === "string" ? row.unsubscribe_token_hash : ""

        if (!isUuid(subscriberId) || !isValidSubscriberEmail(emailNormalized)) {
          result.skipped += 1
          if (isUuid(subscriberId)) result.nextCursor = subscriberId
          continue
        }

        const unsubscribeToken = resolveCampaignUnsubscribeToken(input.campaignId, emailHash, unsubHash, secrets)
        if (!unsubscribeToken) {
          result.skipped += 1
          result.nextCursor = subscriberId
          continue
        }

        const outgoing = buildCampaignAlertUpdateEmail({
          to: emailNormalized,
          from,
          origin,
          campaignId: input.campaignId,
          campaignTitle: input.campaignTitle,
          campaignSlug: input.campaignSlug,
          kind: input.kind,
          updateTitle: input.updateTitle,
          updateExcerpt: input.updateExcerpt,
          eventKey: input.eventKey,
          subscriberId,
          unsubscribeToken,
        })

        const sendRes = await sendWithTimeoutAndRetry(transport, outgoing, {
          sendTimeoutMs,
          retryDelayMs: input.retryDelayMs,
          throttleBackoffMs: input.retryDelayMs ?? THROTTLE_STOP_BACKOFF_MS,
          canFitMs,
        })
        if (sendRes.ok) {
          result.sent += 1
          result.nextCursor = subscriberId
        } else if (sendRes.timedOut) {
          // transport.abort() closed the pooled transporter; stop this invocation
          // so the next continuation hop resumes with a fresh transport. Only
          // advance nextCursor if the SMTP envelope (MAIL FROM) was reached.
          result.failed += 1
          if (sendRes.outcomeUnknown) {
            result.nextCursor = subscriberId
          }
          result.stoppedReason = "transient_error"
          stopped = true
          break
        } else if (sendRes.hold) {
          // Account-wide daily SES quota exhausted: stop without advancing cursor
          // and do not burn rapid 2s continuation hops.
          result.failed += 1
          result.stoppedReason = "held"
          stopped = true
          break
        } else if (sendRes.stop) {
          // Per-second rate limit: stop without advancing cursor so next hop
          // retries this recipient first after backoff.
          result.failed += 1
          result.stoppedReason = "throttled"
          stopped = true
          break
        } else if (sendRes.retryable) {
          // Transient failure whose retry did not fit remaining budget: stop
          // without advancing cursor so next hop retries this recipient cleanly.
          result.failed += 1
          result.stoppedReason = "budget_exhausted"
          stopped = true
          break
        } else if (sendRes.preEnvelopeFailure) {
          // Connection / greeting failed before MAIL FROM on both attempts
          // (e.g., short SES outage): stop without advancing cursor so a
          // continuation hop retries with backoff instead of skipping the list.
          result.failed += 1
          result.stoppedReason = "transient_error"
          stopped = true
          break
        } else {
          // Permanent refusal, unknown outcome after send, or exhausted second attempt.
          result.failed += 1
          result.nextCursor = subscriberId
        }
      }

      if (stopped || rows.length < batchSize) break
      const lastId = rows[rows.length - 1]?.id
      if (typeof lastId !== "string" || !isUuid(lastId)) break
      afterId = lastId
      if (page === maxPages - 1) {
        result.stoppedReason = "budget_exhausted"
        break
      }
    }
  } finally {
    if (ownsTransport) transport.close?.()
  }

  const summary = {
    campaignId: input.campaignId,
    kind: input.kind,
    sent: result.sent,
    failed: result.failed,
    skipped: result.skipped,
    pages: result.pages,
    stoppedReason: result.stoppedReason,
    nextCursor: result.nextCursor,
  }
  if (result.failed > 0 || result.skipped > 0 || result.stoppedReason !== "completed") {
    console.warn("campaign_alerts.fanout_summary", summary)
  } else if (result.sent > 0) {
    console.info("campaign_alerts.fanout_summary", summary)
  }

  return result
}

export interface CampaignAlertContinuationPayload {
  campaignId: string
  kind: CampaignAlertBroadcastKind
  eventKey: string
  startAfterId: string | null
  hop: number
  updateTitle?: string | null
  /** Already plain text: see `campaignAlertExcerpt`. */
  updateExcerpt?: string | null
  updateId?: string | null
  remainingCampaignIds?: string[]
  backoffMs?: number
}

export function resolveAlertContinuationOrigin(env: Env = process.env, requestOrigin?: string): string | null {
  const configured = siteOrigin(env.NEXT_PUBLIC_SITE_URL)
  if (!configured) return null
  if (env.VERCEL_ENV === "production") {
    return configured.startsWith("https://") ? configured : null
  }
  if (requestOrigin && configured !== requestOrigin) return null
  return configured
}

/**
 * Dispatches a `CRON_SECRET`-authenticated continuation hop to
 * `/api/cron/campaign-alerts` so large or throttled fan-outs resume from
 * `startAfterId` (and process any remaining campaigns) without schema changes.
 *
 * Performs bounded retries with short linear backoff ONLY on pre-delivery
 * connection/DNS errors (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`,
 * `UND_ERR_CONNECT_TIMEOUT`) or pre-handler gateway/overload rejections (`408`,
 * `429`, `502`, `503`, `504` without `X-Give-Continuation-Handled: 1`). Never
 * retries post-send socket drops (`ECONNRESET`, `UND_ERR_SOCKET`, generic
 * `TypeError`), HTTP `500`, or handler-processed responses (which may have
 * already sent emails or scheduled their own next hop), and treats JSON
 * `continuationScheduled: true` responses as an accepted handoff.
 */
export async function dispatchCampaignAlertContinuation(
  payload: CampaignAlertContinuationPayload,
  options: {
    env?: Env
    requestOrigin?: string
    fetchImpl?: typeof fetch
    dispatcher?: unknown
    retryDelayMs?: number
    maxAttempts?: number
  } = {}
): Promise<boolean> {
  const env = options.env ?? process.env
  if (payload.hop < 1 || payload.hop > MAX_ALERT_CONTINUATION_HOPS) return false
  const cronSecret = env.CRON_SECRET?.trim() ?? ""
  const origin = resolveAlertContinuationOrigin(env, options.requestOrigin)
  if (!cronSecret || !origin) {
    console.error("campaign_alerts.continuation_dispatch_unconfigured", {
      campaignId: payload.campaignId,
      kind: payload.kind,
      hop: payload.hop,
      hasCronSecret: Boolean(cronSecret),
      hasOrigin: Boolean(origin),
    })
    return false
  }

  const url = new URL("/api/cron/campaign-alerts", origin).toString()
  const fetchFn = options.fetchImpl ?? (undiciFetch as unknown as typeof fetch)
  const maxAttempts = Math.min(Math.max(1, Math.trunc(options.maxAttempts ?? CONTINUATION_DISPATCH_MAX_ATTEMPTS)), 5)
  const retryDelayMs = Math.max(0, Math.trunc(options.retryDelayMs ?? CONTINUATION_DISPATCH_RETRY_BASE_MS))
  // Short-lived per-dispatch Agent (closed in `finally`) so serverless isolates
  // and unit tests never leak keep-alive sockets or depend on import order.
  // Pair the v8 Agent with undici's own `fetch` (Node 24's global `fetch` bundles
  // undici v7 and rejects v8 Dispatchers with UND_ERR_INVALID_ARG) and disable H2
  // because undici v8 enables `allowH2: true` by default.
  const ownedDispatcher =
    options.dispatcher !== undefined
      ? null
      : new Agent({
          connect: { timeout: CONTINUATION_CONNECT_TIMEOUT_MS },
          connections: 1,
          pipelining: 1,
          keepAliveTimeout: CONTINUATION_KEEP_ALIVE_TIMEOUT_MS,
          allowH2: false,
        })
  const dispatcher = options.dispatcher ?? ownedDispatcher

  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await fetchFn(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cronSecret}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(CONTINUATION_DISPATCH_TIMEOUT_MS),
          // undici's fetch accepts a v8 Dispatcher; the DOM `RequestInit` type does not list it.
          dispatcher,
        } as RequestInit)
        if (response.ok) {
          void response.body?.cancel().catch(() => {})
          return true
        }

        const handledByRoute = response.headers.get("x-give-continuation-handled") === "1"
        // Never retry HTTP 500 or handler-tagged responses: the continuation route
        // returns deliberate 500s after executing fan-out or scheduling hop+1.
        const retryableStatus =
          !handledByRoute &&
          (response.status === 408 ||
            response.status === 429 ||
            response.status === 502 ||
            response.status === 503 ||
            response.status === 504)

        if (!retryableStatus || attempt === maxAttempts) {
          // If the route itself returned a 500 JSON payload indicating it already
          // scheduled the next continuation hop, treat the handoff as accepted.
          let continuationScheduled = false
          try {
            const parsedBody: unknown = await response.json()
            if (
              parsedBody &&
              typeof parsedBody === "object" &&
              (parsedBody as { continuationScheduled?: unknown }).continuationScheduled === true
            ) {
              continuationScheduled = true
            }
          } catch {
            // Non-JSON or unreadable body — handled as rejected below.
          }
          if (continuationScheduled) {
            return true
          }
          console.error("campaign_alerts.continuation_dispatch_rejected", {
            campaignId: payload.campaignId,
            kind: payload.kind,
            hop: payload.hop,
            status: response.status,
            attempts: attempt,
          })
          return false
        }
        void response.body?.cancel().catch(() => {})
      } catch (error) {
        const isTimeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
        if (isTimeout) {
          // Remote route runs synchronously for up to 40 s; do not duplicate-dispatch on client timeout.
          return true
        }
        const errorCode = extractNetworkErrorCode(error)
        const isPreDeliveryConnectError = errorCode !== undefined && PRE_DELIVERY_CONNECT_ERROR_CODES.has(errorCode)
        if (!isPreDeliveryConnectError || attempt === maxAttempts) {
          console.error("campaign_alerts.continuation_dispatch_failed", {
            campaignId: payload.campaignId,
            kind: payload.kind,
            hop: payload.hop,
            error: error instanceof Error ? error.name : "UnknownError",
            ...(errorCode ? { code: errorCode } : {}),
            retryable: isPreDeliveryConnectError,
            attempts: attempt,
          })
          return false
        }
      }

      const delayMs = retryDelayMs * attempt
      if (delayMs > 0) await pause(delayMs)
    }

    return false
  } finally {
    if (ownedDispatcher) {
      void ownedDispatcher.close().catch(() => {})
    }
  }
}

async function dispatchContinuationChecked(
  payload: CampaignAlertContinuationPayload,
  source: string
): Promise<boolean> {
  const dispatched = await dispatchCampaignAlertContinuation(payload)
  if (!dispatched) {
    console.error("campaign_alerts.continuation_handoff_failed", {
      source,
      campaignId: payload.campaignId,
      kind: payload.kind,
      hop: payload.hop,
      nextCursor: payload.startAfterId,
      remainingCount: payload.remainingCampaignIds?.length ?? 0,
    })
  }
  return dispatched
}

export interface ScheduleCampaignUpdateAlertInput {
  campaignId: string
  campaignSlug: string
  eventKey: string
  updateTitle?: string | null
  /** Organizer-written Markdown. */
  updateExcerpt?: string | null
  updateId?: string | null
}

/**
 * Non-blocking, fail-open Next.js `after()` hook that notifies confirmed
 * zero-login subscribers when an organizer publishes a public campaign update
 * on a publicly visible campaign. Automatically schedules a continuation hop
 * if the 40 s budget or SES throttle is reached mid-list.
 */
export function scheduleCampaignUpdateEmailAlert(input: ScheduleCampaignUpdateAlertInput): void {
  if (!isUuid(input.campaignId)) return
  try {
    after(async () => {
      try {
        const db = dbService()
        let updateExcerpt = campaignAlertExcerpt(input.updateExcerpt)
        const { data: campData, error: campErr } = await db
          .from("campaigns")
          .select("id, slug, title, status, prelaunch_public, starts_at")
          .eq("id", input.campaignId)
          .abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS))
          .maybeSingle()

        if (campErr) {
          console.warn("campaign_alerts.schedule_update_campaign_lookup_failed", {
            campaignId: input.campaignId,
            code: sanitizeCode(campErr.code),
          })
          await dispatchContinuationChecked(
            {
              campaignId: input.campaignId,
              kind: "campaign_update",
              eventKey: input.eventKey,
              startAfterId: null,
              hop: 1,
              updateTitle: input.updateTitle ?? null,
              updateExcerpt,
              updateId: input.updateId && isUuid(input.updateId) ? input.updateId : null,
              backoffMs: CONTINUATION_THROTTLE_BACKOFF_MS,
            },
            "schedule_update_campaign_lookup"
          )
          return
        }
        if (!campData) return
        const campaign = campData as {
          id: string
          slug: string
          title: string
          status: CampaignStatus
          prelaunch_public?: boolean | null
          starts_at?: string | null
        }
        if (!isPublicCampaignVisible(campaign)) return

        let updateTitle = input.updateTitle ?? null

        if (!updateTitle && input.updateId && isUuid(input.updateId)) {
          let updData: unknown = null
          let updErr: { code?: string } | null = null
          for (let attempt = 1; attempt <= 2; attempt++) {
            const res = await db
              .from("campaign_updates")
              .select("title, body, visibility")
              .eq("id", input.updateId)
              .eq("campaign_id", input.campaignId)
              .abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS))
              .maybeSingle()
            updData = res.data
            updErr = res.error
            if (!updErr) break
            if (attempt === 1) await pause(TRANSIENT_SEND_RETRY_MS)
          }
          if (updErr) {
            console.warn("campaign_alerts.schedule_update_row_lookup_failed", {
              campaignId: input.campaignId,
              code: sanitizeCode(updErr.code),
            })
            await dispatchContinuationChecked(
              {
                campaignId: campaign.id,
                kind: "campaign_update",
                eventKey: input.eventKey,
                startAfterId: null,
                hop: 1,
                updateId: input.updateId,
                backoffMs: CONTINUATION_THROTTLE_BACKOFF_MS,
              },
              "schedule_update_row_lookup"
            )
            return
          }
          const upd = updData as { title?: string; body?: string; visibility?: string } | null
          if (!upd || upd.visibility !== "public") return
          updateTitle = upd.title ?? null
          updateExcerpt = campaignAlertExcerpt(upd.body)
        }

        const fanout = await fanOutCampaignEmailAlert({
          campaignId: campaign.id,
          campaignSlug: campaign.slug || input.campaignSlug,
          campaignTitle: campaign.title,
          kind: "campaign_update",
          eventKey: input.eventKey,
          updateTitle,
          updateExcerpt,
          db,
        })
        if (isContinuableStopReason(fanout.stoppedReason)) {
          await dispatchContinuationChecked(
            {
              campaignId: campaign.id,
              kind: "campaign_update",
              eventKey: input.eventKey,
              startAfterId: fanout.nextCursor,
              hop: 1,
              updateTitle,
              updateExcerpt,
              backoffMs:
                fanout.stoppedReason === "throttled" || fanout.stoppedReason === "transient_error"
                  ? CONTINUATION_THROTTLE_BACKOFF_MS
                  : 0,
            },
            "schedule_update_fanout"
          )
        }
      } catch (error) {
        console.warn("campaign_alerts.schedule_update_failed", {
          campaignId: input.campaignId,
          error: error instanceof Error ? error.name : "UnknownError",
        })
      }
    })
  } catch (error) {
    console.warn("campaign_alerts.after_unavailable", {
      campaignId: input.campaignId,
      error: error instanceof Error ? error.name : "UnknownError",
    })
  }
}

/**
 * Non-blocking, fail-open Next.js `after()` hook that notifies confirmed
 * zero-login subscribers when a campaign opens (`live`).
 */
export function scheduleCampaignLaunchedEmailAlert(input: { campaignId: string; campaignSlug: string }): void {
  if (!isUuid(input.campaignId)) return
  try {
    after(async () => {
      try {
        const db = dbService()
        const { data: campData, error: campErr } = await db
          .from("campaigns")
          .select("id, slug, title, status")
          .eq("id", input.campaignId)
          .abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS))
          .maybeSingle()

        if (campErr) {
          console.warn("campaign_alerts.schedule_launch_campaign_lookup_failed", {
            campaignId: input.campaignId,
            code: sanitizeCode(campErr.code),
          })
          await dispatchContinuationChecked(
            {
              campaignId: input.campaignId,
              kind: "campaign_launched",
              eventKey: `launch-${input.campaignId}`,
              startAfterId: null,
              hop: 1,
              backoffMs: CONTINUATION_THROTTLE_BACKOFF_MS,
            },
            "schedule_launch_campaign_lookup"
          )
          return
        }
        if (!campData) return
        const campaign = campData as { id: string; slug: string; title: string; status?: string }
        if (campaign.status !== "live") return

        const eventKey = `launch-${campaign.id}`
        const fanout = await fanOutCampaignEmailAlert({
          campaignId: campaign.id,
          campaignSlug: campaign.slug || input.campaignSlug,
          campaignTitle: campaign.title,
          kind: "campaign_launched",
          eventKey,
          db,
        })
        if (isContinuableStopReason(fanout.stoppedReason)) {
          await dispatchContinuationChecked(
            {
              campaignId: campaign.id,
              kind: "campaign_launched",
              eventKey,
              startAfterId: fanout.nextCursor,
              hop: 1,
              backoffMs:
                fanout.stoppedReason === "throttled" || fanout.stoppedReason === "transient_error"
                  ? CONTINUATION_THROTTLE_BACKOFF_MS
                  : 0,
            },
            "schedule_launch_fanout"
          )
        }
      } catch (error) {
        console.warn("campaign_alerts.schedule_launch_failed", {
          campaignId: input.campaignId,
          error: error instanceof Error ? error.name : "UnknownError",
        })
      }
    })
  } catch (error) {
    console.warn("campaign_alerts.after_unavailable", {
      campaignId: input.campaignId,
      error: error instanceof Error ? error.name : "UnknownError",
    })
  }
}

/**
 * Non-blocking `after()` sweep called by `/api/cron/activate` with the exact
 * pre-activation due `approved` candidate IDs: verifies which of those
 * candidates actually transitioned to `live` in this cron run, shares one 40 s
 * deadline across the sweep, and hands off any unfinished subscriber cursor +
 * remaining campaigns to `/api/cron/campaign-alerts`.
 */
export function scheduleActivatedPrelaunchAlerts(candidateIds: readonly string[]): void {
  const validIds = candidateIds.filter((id) => isUuid(id))
  if (validIds.length === 0) return
  try {
    after(async () => {
      try {
        const db = dbService()
        const { data, error } = await db
          .from("campaigns")
          .select("id, slug, title")
          .in("id", validIds)
          .eq("status", "live")
          .abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS))

        if (error) {
          console.warn("campaign_alerts.schedule_activated_lookup_failed", {
            code: sanitizeCode(error.code),
            candidateCount: validIds.length,
          })
          await dispatchContinuationChecked(
            {
              campaignId: validIds[0],
              kind: "campaign_launched",
              eventKey: `launch-${validIds[0]}`,
              startAfterId: null,
              hop: 1,
              remainingCampaignIds: validIds.slice(1),
              backoffMs: CONTINUATION_THROTTLE_BACKOFF_MS,
            },
            "schedule_activated_lookup"
          )
          return
        }
        if (!Array.isArray(data)) return
        const liveRows = (data as Array<{ id?: unknown; slug?: unknown; title?: unknown }>).filter(
          (row): row is { id: string; slug: string; title: string } =>
            typeof row.id === "string" && isUuid(row.id) && typeof row.title === "string"
        )
        const sweepStartedAt = Date.now()
        for (let i = 0; i < liveRows.length; i++) {
          const row = liveRows[i]
          const remainingIds = liveRows.slice(i + 1).map((item) => item.id)
          const remainingMs = FANOUT_DEFAULT_BUDGET_MS - (Date.now() - sweepStartedAt)
          if (remainingMs < ALERT_SEND_TIMEOUT_MS) {
            await dispatchContinuationChecked(
              {
                campaignId: row.id,
                kind: "campaign_launched",
                eventKey: `launch-${row.id}`,
                startAfterId: null,
                hop: 1,
                remainingCampaignIds: remainingIds,
              },
              "schedule_activated_budget"
            )
            break
          }
          const slug = typeof row.slug === "string" ? row.slug : ""
          const fanout = await fanOutCampaignEmailAlert({
            campaignId: row.id,
            campaignSlug: slug,
            campaignTitle: row.title,
            kind: "campaign_launched",
            eventKey: `launch-${row.id}`,
            budgetMs: remainingMs,
            db,
          })
          if (isContinuableStopReason(fanout.stoppedReason)) {
            await dispatchContinuationChecked(
              {
                campaignId: row.id,
                kind: "campaign_launched",
                eventKey: `launch-${row.id}`,
                startAfterId: fanout.nextCursor,
                hop: 1,
                remainingCampaignIds: remainingIds,
                backoffMs:
                  fanout.stoppedReason === "throttled" || fanout.stoppedReason === "transient_error"
                    ? CONTINUATION_THROTTLE_BACKOFF_MS
                    : 0,
              },
              "schedule_activated_fanout"
            )
            break
          }
          if (fanout.stoppedReason === "held") {
            break
          }
        }
      } catch (error) {
        console.warn("campaign_alerts.schedule_activated_sweep_failed", {
          error: error instanceof Error ? error.name : "UnknownError",
        })
      }
    })
  } catch (error) {
    console.warn("campaign_alerts.after_unavailable", {
      error: error instanceof Error ? error.name : "UnknownError",
    })
  }
}

/**
 * Non-blocking, fail-open Next.js `after()` hook that notifies confirmed
 * zero-login subscribers when an organizer publishes the Closing Impact Report
 * for the first time.
 */
export function scheduleCampaignImpactReportEmailAlert(input: {
  campaignId: string
  campaignSlug: string
  summary?: string | null
}): void {
  if (!isUuid(input.campaignId)) return
  try {
    after(async () => {
      try {
        const db = dbService()
        const updateExcerpt = campaignAlertExcerpt(input.summary)
        const { data: campData, error: campErr } = await db
          .from("campaigns")
          .select("id, slug, title")
          .eq("id", input.campaignId)
          .abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS))
          .maybeSingle()

        if (campErr) {
          console.warn("campaign_alerts.schedule_impact_report_lookup_failed", {
            campaignId: input.campaignId,
            code: sanitizeCode(campErr.code),
          })
          await dispatchContinuationChecked(
            {
              campaignId: input.campaignId,
              kind: "campaign_impact_report",
              eventKey: `impact-report-${input.campaignId}`,
              startAfterId: null,
              hop: 1,
              updateExcerpt,
              backoffMs: CONTINUATION_THROTTLE_BACKOFF_MS,
            },
            "schedule_impact_report_lookup"
          )
          return
        }
        if (!campData) return
        const campaign = campData as { id: string; slug: string; title: string }
        const eventKey = `impact-report-${campaign.id}`

        const fanout = await fanOutCampaignEmailAlert({
          campaignId: campaign.id,
          campaignSlug: campaign.slug || input.campaignSlug,
          campaignTitle: campaign.title,
          kind: "campaign_impact_report",
          eventKey,
          updateExcerpt,
          db,
        })
        if (isContinuableStopReason(fanout.stoppedReason)) {
          await dispatchContinuationChecked(
            {
              campaignId: campaign.id,
              kind: "campaign_impact_report",
              eventKey,
              startAfterId: fanout.nextCursor,
              hop: 1,
              updateExcerpt,
              backoffMs:
                fanout.stoppedReason === "throttled" || fanout.stoppedReason === "transient_error"
                  ? CONTINUATION_THROTTLE_BACKOFF_MS
                  : 0,
            },
            "schedule_impact_report_fanout"
          )
        }
      } catch (error) {
        console.warn("campaign_alerts.schedule_impact_report_failed", {
          campaignId: input.campaignId,
          error: error instanceof Error ? error.name : "UnknownError",
        })
      }
    })
  } catch (error) {
    console.warn("campaign_alerts.after_unavailable", {
      campaignId: input.campaignId,
      error: error instanceof Error ? error.name : "UnknownError",
    })
  }
}
