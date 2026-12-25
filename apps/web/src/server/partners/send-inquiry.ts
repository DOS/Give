import "server-only"

import { randomUUID } from "node:crypto"

import { GIVE_CONTACT_EMAIL } from "@/lib/contact"
import {
  getPartnerScaleLabel,
  getPartnerTrackLabel,
  sanitizeHeaderText,
  type PartnerInquiryInput,
} from "@/lib/partner-inquiry"
import {
  DEFAULT_EMAIL_FROM,
  emailSettingsFromEnv,
  type EmailDelivery,
  type EmailSettings,
} from "@/server/email/provider"
import type { EmailTransport, OutgoingEmail } from "@/server/email/transport"

type Env = Record<string, string | undefined>

const CONTROL_OR_NEWLINE = /[\u0000-\u001f\u007f-\u009f]/
const SIMPLE_EMAIL = /^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/
const MAILTO_DISALLOWED = /[?&#"\\,;\s<>]/

const SANS_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif"
/** Zero-width padding after hidden preheader text so inbox previews do not pull body text in. */
const PREHEADER_FILLER = "&zwnj;&nbsp;".repeat(24)

/**
 * Responsive + restrained dark-mode styles aligned with Give v96/v97 transactional emails
 * (`apps/web/src/server/email/templates.ts`). Inline styles carry full light-mode fallback
 * using explicit `background-color` (never `background:` shorthand). Zero remote assets.
 */
const PARTNER_EMAIL_HEAD_STYLE =
  "<style>" +
  "@media only screen and (max-width:600px){" +
  ".email-outer{padding:20px 12px!important}" +
  ".email-header-cell{padding:16px 20px!important}" +
  ".email-card-cell{padding:24px 20px!important}" +
  ".email-heading{font-size:20px!important;line-height:28px!important}" +
  "}" +
  "@media only screen and (max-width:520px){" +
  ".email-summary-label,.email-summary-val{display:block!important;width:100%!important;padding-right:0!important;box-sizing:border-box!important}" +
  ".email-summary-label{padding-bottom:2px!important;border-bottom:none!important}" +
  ".email-summary-val{padding-top:0!important}" +
  ".email-cta-table{width:100%!important}" +
  ".email-primary-btn{display:block!important;text-align:center!important;box-sizing:border-box!important}" +
  "}" +
  "</style>" +
  "<style>" +
  ":root{color-scheme:light dark;supported-color-schemes:light dark}" +
  "@media (prefers-color-scheme: dark){" +
  ".email-body{background-color:#0f1115!important;color:#f2f4f7!important}" +
  ".email-card{background-color:#1e222a!important;border-color:#2a2f38!important;border-top-color:#34d399!important}" +
  ".email-card-header{border-bottom-color:#2a2f38!important}" +
  ".email-brand{color:#34d399!important}" +
  ".email-eyebrow{background-color:#0b2a21!important;color:#34d399!important}" +
  ".email-heading,.email-subheading,.email-text,.email-summary-val{color:#f2f4f7!important}" +
  ".email-footer-text{color:#a3aab8!important}" +
  ".email-surface{background-color:#171a20!important;border-color:#2a2f38!important}" +
  ".email-summary{background-color:#0b2a21!important;border-left-color:#34d399!important}" +
  ".email-summary-label{color:#6ee7b7!important;border-bottom-color:#134e4a!important}" +
  ".email-summary-val{border-bottom-color:#134e4a!important}" +
  ".email-primary-btn{background-color:#047857!important;border-color:#047857!important;color:#ffffff!important}" +
  ".email-divider{border-top-color:#2a2f38!important}" +
  "}" +
  "</style>"

function buildSafeMailtoHref(address: string | undefined, subject: string): string | null {
  if (!address || MAILTO_DISALLOWED.test(address)) return null
  const at = address.indexOf("@")
  if (at <= 0 || at !== address.lastIndexOf("@")) return null
  const local = address.slice(0, at)
  const domain = address.slice(at + 1)
  if (!local || !domain || !domain.includes(".")) return null
  return `mailto:${encodeURIComponent(local).replaceAll("'", "%27")}@${encodeURIComponent(domain).replaceAll("'", "%27")}?subject=${encodeURIComponent(`Re: ${subject}`)}`
}

/**
 * Resolves the destination inbox for partner inquiries from `GIVE_CONTACT_EMAIL`,
 * falling back to Give's canonical contact address (`hi@give.vn`) if unset or invalid.
 */
export function resolvePartnerContactEmail(env: Env = process.env): string {
  const raw = env.GIVE_CONTACT_EMAIL
  if (typeof raw !== "string") return GIVE_CONTACT_EMAIL
  if (CONTROL_OR_NEWLINE.test(raw)) return GIVE_CONTACT_EMAIL
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > 254) return GIVE_CONTACT_EMAIL
  return SIMPLE_EMAIL.test(trimmed) ? trimmed : GIVE_CONTACT_EMAIL
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function formatVietnamTimestamp(date: Date): string {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(date)
  } catch {
    return date.toISOString()
  }
}

export function buildPartnerInquirySubject(inquiry: Pick<PartnerInquiryInput, "track" | "organization">): string {
  const safeOrg = sanitizeHeaderText(inquiry.organization)
  const prefix =
    inquiry.track === "sponsor"
      ? "[Give.vn] Đăng ký thí điểm Tài trợ đối ứng CSR"
      : "[Give.vn] Đăng ký thí điểm Nhà tổ chức"
  return sanitizeHeaderText(`${prefix} — ${safeOrg}`)
}

export function buildPartnerInquiryEmail(
  inquiry: PartnerInquiryInput,
  options: { from: string; to: string; now?: Date; idempotencyKey?: string }
): OutgoingEmail {
  const now = options.now ?? new Date()
  const trackLabel = getPartnerTrackLabel(inquiry.track)
  const eyebrow = inquiry.track === "sponsor" ? "Tài trợ đối ứng CSR" : "Nhà tổ chức"
  const scaleLabel = getPartnerScaleLabel(inquiry.track, inquiry.scale)
  const scaleHeading = inquiry.track === "sponsor" ? "Ngân sách đối ứng dự kiến" : "Quy mô gây quỹ dự kiến"
  const safeContactName = sanitizeHeaderText(inquiry.contactName)
  const safeOrganization = sanitizeHeaderText(inquiry.organization)
  const safeEmail = sanitizeHeaderText(inquiry.email)
  const safePhone = inquiry.phone ? sanitizeHeaderText(inquiry.phone) : "Không cung cấp"
  const safeReplyTo = SIMPLE_EMAIL.test(safeEmail) && !MAILTO_DISALLOWED.test(safeEmail) ? safeEmail : undefined
  const timestamp = formatVietnamTimestamp(now)
  const subject = buildPartnerInquirySubject(inquiry)
  const preheader = sanitizeHeaderText(`${safeOrganization} (${safeContactName}) — ${scaleLabel}.`).slice(0, 160)
  const replyMailtoHref = buildSafeMailtoHref(safeReplyTo, subject)

  const textLines = [
    `Đăng ký thí điểm đối tác mới trên Give.vn (${trackLabel})`,
    "",
    `- Nhóm đối tác: ${trackLabel}`,
    `- Người liên hệ: ${safeContactName}`,
    `- Tổ chức / Doanh nghiệp: ${safeOrganization}`,
    `- Email phản hồi: ${safeEmail}`,
    `- Số điện thoại: ${safePhone}`,
    `- ${scaleHeading}: ${scaleLabel}`,
    `- Thời gian gửi (ICT): ${timestamp}`,
    "",
    "Nội dung trao đổi:",
    inquiry.notes,
  ]

  const rows: ReadonlyArray<readonly [string, string]> = [
    ["Nhóm đối tác", trackLabel],
    ["Người liên hệ", safeContactName],
    ["Tổ chức / Doanh nghiệp", safeOrganization],
    ["Email phản hồi", safeEmail],
    ["Số điện thoại", safePhone],
    [scaleHeading, scaleLabel],
    ["Thời gian gửi (ICT)", timestamp],
  ]

  const htmlRows = rows
    .map(([label, value], idx) => {
      const isLast = idx === rows.length - 1
      const borderStyle = isLast ? "" : "border-bottom:1px solid #d1fae5;"
      const pad = isLast ? "padding:6px 0 0;" : "padding:6px 0 8px;"
      return (
        `<tr>` +
        `<th scope="row" align="left" valign="top" class="email-summary-label" style="${pad}padding-right:14px;${borderStyle}font-family:${SANS_FONT};font-size:13px;line-height:20px;font-weight:600;color:#065f46;vertical-align:top;white-space:nowrap">${escapeHtml(label)}</th>` +
        `<td align="left" valign="top" class="email-summary-val" style="${pad}${borderStyle}font-family:${SANS_FONT};font-size:14px;line-height:20px;font-weight:600;color:#111318;vertical-align:top;word-break:break-word">${escapeHtml(value)}</td>` +
        `</tr>`
      )
    })
    .join("")

  const htmlNotes = escapeHtml(inquiry.notes).replaceAll("\n", "<br>")

  const replyCtaHtml = replyMailtoHref
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" class="email-cta-table" style="border-collapse:collapse;margin:20px 0 0">` +
      `<tr><td>` +
      `<a href="${escapeHtml(replyMailtoHref)}" class="email-primary-btn" style="display:inline-block;background-color:#047857;border-top:13px solid #047857;border-bottom:13px solid #047857;border-left:22px solid #047857;border-right:22px solid #047857;border-radius:6px;color:#ffffff;font-family:${SANS_FONT};font-size:15px;line-height:20px;font-weight:700;text-decoration:none">Phản hồi ${escapeHtml(safeContactName)}</a>` +
      `</td></tr></table>`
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
    PARTNER_EMAIL_HEAD_STYLE,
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
    `<td align="right" style="vertical-align:middle;font-family:${SANS_FONT}"><span class="email-eyebrow" style="display:inline-block;padding:4px 10px;border-radius:4px;background-color:#ecfdf5;color:#047857;font-size:12px;line-height:16px;font-weight:600;white-space:nowrap">${escapeHtml(eyebrow)}</span></td>`,
    `</tr></table>`,
    `</td></tr>`,
    `<tr><td class="email-card-cell" style="padding:32px 28px;font-family:${SANS_FONT}">`,
    `<h1 class="email-heading" style="margin:0 0 16px;font-family:${SANS_FONT};font-size:22px;line-height:30px;font-weight:700;letter-spacing:-0.015em;color:#111318">Đăng ký thí điểm — ${escapeHtml(safeOrganization)}</h1>`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-summary" style="width:100%;margin:0 0 20px;background-color:#ecfdf5;border-left:3px solid #047857;border-radius:0 6px 6px 0;border-collapse:separate;border-spacing:0">`,
    `<tr><td style="padding:14px 16px">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse">${htmlRows}</table>`,
    `</td></tr></table>`,
    `<h2 class="email-subheading" style="margin:0 0 8px;font-family:${SANS_FONT};font-size:15px;line-height:22px;font-weight:700;color:#111318">Nội dung trao đổi</h2>`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-surface" style="width:100%;margin:0;background-color:#f7f8fa;border:1px solid #e6e8ec;border-radius:6px;overflow:hidden;border-collapse:separate;border-spacing:0">`,
    `<tr><td class="email-text" style="padding:14px 16px;font-family:${SANS_FONT};font-size:15px;line-height:24px;color:#111318;word-break:break-word">${htmlNotes}</td></tr></table>`,
    replyCtaHtml,
    `</td></tr></table>`,
    `</td></tr>`,
    `<tr><td style="padding:20px 4px 0;font-family:${SANS_FONT}">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse">`,
    `<tr><td class="email-divider" style="border-top:1px solid #e6e8ec;padding-top:16px">`,
    `<p class="email-footer-text" style="margin:0;font-family:${SANS_FONT};font-size:13px;line-height:20px;color:#5b6270">Thông báo nội bộ tự động từ biểu mẫu đăng ký đối tác Give.vn. Trả lời trực tiếp email này để phản hồi người gửi.</p>`,
    `</td></tr></table>`,
    `</td></tr></table>`,
    `<!--[if mso]></td></tr></table><![endif]-->`,
    `</td></tr></table></body></html>`,
  ].join("")

  return {
    from: options.from,
    ...(safeReplyTo ? { replyTo: safeReplyTo } : {}),
    to: options.to,
    subject,
    text: textLines.join("\n"),
    html,
    headers: {
      "X-Give-Inquiry-Track": inquiry.track,
    },
    idempotencyKey: options.idempotencyKey ?? `partner-inquiry:${inquiry.track}:${randomUUID()}`,
  }
}

/**
 * Adapts env for Give's zero-DB inquiry dispatch before calling
 * `emailSettingsFromEnv`. Partner inquiries never touch the database outbox, so
 * outside Production we omit Supabase database keys (preventing the outbox's
 * prod-DB lock from blocking local/preview log-mode testing) and provide a
 * localhost link origin fallback while preserving every Production SMTP guard.
 */
function resolveInquiryEmailSettings(env: Env): EmailSettings {
  if (env.VERCEL_ENV === "production") {
    return emailSettingsFromEnv(env)
  }
  const nonProdEnv: Env = {
    ...env,
    NEXT_PUBLIC_SUPABASE_URL: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined,
    EMAIL_LINK_ORIGIN: env.EMAIL_LINK_ORIGIN?.trim() || env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000",
  }
  return emailSettingsFromEnv(nonProdEnv)
}

export type SendPartnerInquiryResult =
  | { ok: true; delivery: EmailDelivery; messageId: string | null }
  | { ok: false; code: "not_configured" | "send_failed" }

export interface SendPartnerInquiryOptions {
  env?: Env
  transport?: EmailTransport
  from?: string
  now?: Date
}

export async function sendPartnerInquiry(
  inquiry: PartnerInquiryInput,
  options: SendPartnerInquiryOptions = {}
): Promise<SendPartnerInquiryResult> {
  const env = options.env ?? process.env
  const to = resolvePartnerContactEmail(env)

  let transport: EmailTransport
  let from: string
  let delivery: EmailDelivery
  let ownsTransport = false

  if (options.transport) {
    transport = options.transport
    from = options.from ?? env.EMAIL_FROM?.trim() ?? DEFAULT_EMAIL_FROM
    delivery = "log"
  } else {
    const settings = resolveInquiryEmailSettings(env)
    if (!settings.ok) {
      console.error("partner inquiry: email settings unavailable", {
        track: inquiry.track,
        missingCount: settings.missing.length,
      })
      return { ok: false, code: "not_configured" }
    }
    transport = settings.transport
    from = options.from ?? settings.options.from
    delivery = settings.delivery
    ownsTransport = true
  }

  const email = buildPartnerInquiryEmail(inquiry, {
    from,
    to,
    now: options.now,
  })

  try {
    const result = await transport.send(email)
    if (!result.ok) {
      console.error("partner inquiry: email transport rejected delivery", {
        track: inquiry.track,
        permanent: result.permanent,
      })
      return { ok: false, code: "send_failed" }
    }
    return { ok: true, delivery, messageId: result.messageId }
  } catch {
    console.error("partner inquiry: email transport threw unexpectedly", {
      track: inquiry.track,
    })
    return { ok: false, code: "send_failed" }
  } finally {
    if (ownsTransport) {
      transport.close?.()
    }
  }
}
