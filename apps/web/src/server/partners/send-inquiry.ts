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
  const scaleLabel = getPartnerScaleLabel(inquiry.track, inquiry.scale)
  const scaleHeading = inquiry.track === "sponsor" ? "Ngân sách đối ứng dự kiến" : "Quy mô gây quỹ dự kiến"
  const safeContactName = sanitizeHeaderText(inquiry.contactName)
  const safeOrganization = sanitizeHeaderText(inquiry.organization)
  const safeEmail = sanitizeHeaderText(inquiry.email)
  const safePhone = inquiry.phone ? sanitizeHeaderText(inquiry.phone) : "Không cung cấp"
  const safeReplyTo = SIMPLE_EMAIL.test(safeEmail) ? safeEmail : undefined
  const timestamp = formatVietnamTimestamp(now)
  const subject = buildPartnerInquirySubject(inquiry)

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
    .map(
      ([label, value]) =>
        `<tr><th align="left" valign="top" style="padding:8px 12px;border-bottom:1px solid #e6e8ec;color:#5b6270;font-weight:600;white-space:nowrap;">${escapeHtml(label)}</th><td style="padding:8px 12px;border-bottom:1px solid #e6e8ec;color:#111318;">${escapeHtml(value)}</td></tr>`
    )
    .join("")

  const htmlNotes = escapeHtml(inquiry.notes).replaceAll("\n", "<br>")

  const html = [
    "<!doctype html>",
    '<html lang="vi">',
    '<body style="margin:0;padding:24px;background:#f7f8fa;color:#111318;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.6;">',
    '<div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e6e8ec;border-radius:6px;padding:24px;">',
    `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.4;color:#111318;">${escapeHtml(subject)}</h1>`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-bottom:20px;">${htmlRows}</table>`,
    '<h2 style="margin:0 0 8px;font-size:16px;line-height:1.4;color:#111318;">Nội dung trao đổi</h2>',
    `<div style="padding:12px 16px;background:#f7f8fa;border:1px solid #e6e8ec;border-radius:4px;color:#111318;">${htmlNotes}</div>`,
    "</div>",
    "</body>",
    "</html>",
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
