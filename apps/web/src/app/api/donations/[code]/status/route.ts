import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { STATUS_TOKEN_HEADER } from "@/lib/contributions"
import { dbAs, dbService } from "@/lib/supabase"
import {
  donationCookieToken,
  firstContributionConfirmedAt,
  guestDonationLiveStatus,
  hostnameFrom,
  isSessionRejected,
  ownDonationLiveStatus,
  type DonationLiveStatus,
} from "@/server/contributions"
import { isDonationCode } from "@/server/vietqr"

export const dynamic = "force-dynamic"

const SECURITY_HEADERS = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
}

function notFound() {
  return NextResponse.json({ error: "not_found" }, { status: 404, headers: SECURITY_HEADERS })
}

/**
 * Read-only live status endpoint for `/donations/[code]` (DOS/Give#29).
 *
 * Returns only minimal non-PII status fields (`status`, `received_amount`,
 * `confirmed_at`) after authenticating the caller:
 * - API callers holding a guest status token pass it via the
 *   `x-give-status-token` header (never in a URL query parameter, so secrets
 *   never leak to access logs, Referer, or browser history), verified strictly
 *   against this `[code]`.
 * - The payment page authenticates automatically via the signed-in donor's
 *   `httpOnly` session cookie (RLS-scoped to `contributor_user_id`) or the
 *   guest's `httpOnly` donation cookie (`__Host-give_dn_<code>`).
 *
 * `anon` never reads `give.contributions`. Unknown codes, missing/invalid/expired
 * tokens, or another user's donation return 404 without leaking existence.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  if (!isDonationCode(code)) return notFound()

  const headerToken = request.headers.get(STATUS_TOKEN_HEADER)
  let result: DonationLiveStatus | null = null
  try {
    if (headerToken !== null) {
      result = await guestDonationLiveStatus(dbService(), code, headerToken)
    } else {
      const session = await getSession()
      let sessionRejected = false
      if (session) {
        try {
          result = await ownDonationLiveStatus(dbAs(session.accessToken), session.user.id, code)
        } catch (error) {
          if (!isSessionRejected(error)) throw error
          sessionRejected = true
        }
      }
      if (!result) {
        const cookieToken = donationCookieToken(request.cookies, code, hostnameFrom(request.headers.get("host")))
        result = cookieToken ? await guestDonationLiveStatus(dbService(), code, cookieToken) : null
      }
      if (!result && sessionRejected) {
        return NextResponse.json({ error: "signed_out" }, { status: 401, headers: SECURITY_HEADERS })
      }
    }
  } catch (error) {
    const { code: errCode, message } = (error ?? {}) as { code?: string; message?: string }
    const redactedMessage =
      typeof message === "string" && headerToken ? message.replaceAll(headerToken, "[redacted]") : message
    console.error("donation live status failed", errCode, redactedMessage)
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: SECURITY_HEADERS })
  }

  if (!result) return notFound()

  let confirmedAt: string | null = null
  if (result.status === "received") {
    try {
      confirmedAt = await firstContributionConfirmedAt(dbService(), result.id)
    } catch (error) {
      const { code: errCode, message } = (error ?? {}) as { code?: string; message?: string }
      console.error("donation confirmed_at lookup failed", errCode, message)
      confirmedAt = null
    }
  }

  return NextResponse.json(
    {
      status: result.status,
      received_amount: result.received_amount,
      confirmed_at: confirmedAt,
    },
    { headers: SECURITY_HEADERS }
  )
}
