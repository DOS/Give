import { z } from "zod"

import { parseVnd } from "./format"

/**
 * Donations (docs/Give-Technical-Design.md sections 2.3 and 4.1). The DDL and
 * the money functions live in DOS-Me
 * `supabase/migrations/20261101100000_give_money_core_accounts.sql`; this file
 * holds what both the server and the browser need.
 */

export type DonationStatus = "awaiting_transfer" | "received" | "expired"

export const DONATION_STATUS_LABELS: Record<DonationStatus, string> = {
  awaiting_transfer: "Chờ chuyển khoản",
  received: "Đã nhận",
  expired: "Mã QR đã hết hạn",
}

export function donationStatusLabel(status: string): string {
  return DONATION_STATUS_LABELS[status as DonationStatus] ?? status
}

/** What GET /api/contributions/status and GET /api/donations/[code]/status return. */
export interface ContributionStatus {
  status: string
  received_amount: number
  /** ISO timestamp when status became `received`, or null while awaiting transfer. */
  confirmed_at?: string | null
}

/** The VietQR code is shown for 24 hours (section 2.3); money that arrives later still matches. */
export const QR_DISPLAY_MS = 24 * 60 * 60 * 1000
/**
 * Live status watcher schedule (section 4.1 step 9, DOS/Give#29):
 * polls every 5s during the first 3 minutes (active transfer window, < 60s),
 * then backs off to 15s for the remainder of the 30-minute watch window.
 */
export const POLL_INTERVAL_MS = 5_000
export const POLL_FAST_WINDOW_MS = 3 * 60 * 1000
export const POLL_SLOW_INTERVAL_MS = 15_000
export const POLL_WINDOW_MS = 30 * 60 * 1000

/** Returns the next polling delay based on elapsed watching time. */
export function nextDonationPollDelayMs(elapsedMs: number): number {
  return elapsedMs < POLL_FAST_WINDOW_MS ? POLL_INTERVAL_MS : POLL_SLOW_INTERVAL_MS
}

/** Header that carries a guest's status token to the status route, so it never sits in a URL. */
export const STATUS_TOKEN_HEADER = "x-give-status-token"

/** Query parameter on the guest tracking exchange route (DOS/Give#50). */
export const TRACKING_TOKEN_PARAM = "t"

/** create_donation returns the guest status token as 64 lowercase hex characters (32 random bytes). */
export function isStatusToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value)
}

/**
 * Relative path of the cross-device tracking link for a guest donation
 * (DOS/Give#50). Opening it exchanges the token for an httpOnly cookie and
 * redirects to the clean `/donations/[code]` URL.
 */
export function donationTrackingPath(code: string, token: string): string {
  return `/donations/${encodeURIComponent(code)}/track?${TRACKING_TOKEN_PARAM}=${encodeURIComponent(token)}`
}

export function qrExpiresAt(createdAt: string): Date {
  return new Date(new Date(createdAt).getTime() + QR_DISPLAY_MS)
}

/** contributions.intended_amount allows at most 13 digits, as does the VietQR amount field. */
export const MAX_DONATION = 9_999_999_999_999

export const donationSchema = z
  .object({
    amount: z.string().transform((value, ctx) => {
      const parsed = parseVnd(value)
      if (parsed === null || parsed > MAX_DONATION) {
        ctx.addIssue({ code: "custom", message: "Số tiền không hợp lệ" })
        return z.NEVER
      }
      return parsed
    }),
    anonymous: z.string().transform((v) => v === "on"),
    public_name: z.string().trim().max(80, "Tên hiển thị tối đa 80 ký tự"),
    message: z
      .string()
      .trim()
      .max(500, "Lời nhắn tối đa 500 ký tự")
      .transform((v) => (v === "" ? null : v)),
  })
  // An anonymous donor's name is not needed, so none is stored.
  .transform((v) => ({ ...v, public_name: v.anonymous || v.public_name === "" ? null : v.public_name }))
  .refine((v) => v.anonymous || v.public_name !== null, {
    message: "Nhập tên hiển thị, hoặc chọn ủng hộ ẩn danh",
    path: ["public_name"],
  })

export type DonationInput = z.infer<typeof donationSchema>
