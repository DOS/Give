import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { dbAs } from "@/lib/supabase"
import { canBackerSubmitSurvey, isSurveyFulfillmentLocked } from "@/lib/surveys"
import { isSessionRejected } from "@/server/contributions"
import { isDonationCode } from "@/server/vietqr"

export const dynamic = "force-dynamic"

const SECURITY_HEADERS = {
  "Cache-Control": "no-store, private",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
}

/**
 * Explicit minimal non-PII columns read for the caller's own pledge under RLS.
 * Deliberately excludes shipping_address, public_name, message, guest_name,
 * guest_email, status_token_hash, and fulfillment_note.
 */
const PLEDGE_STATUS_COLUMNS =
  "id, campaign_id, contributor_user_id, reference_code, status, intended_amount, received_amount, fulfillment_status, updated_at"

export interface PledgeLiveStatusPayload {
  status: string
  referenceCode: string
  paidAmountVnd: number
  pledgedAmountVnd: number
  paidAt: string | null
  surveyEligible: boolean
}

interface PledgeStatusRow {
  id: string
  campaign_id: string
  contributor_user_id: string | null
  reference_code: string
  status: string
  intended_amount: number | string
  received_amount: number | string
  fulfillment_status: string | null
  updated_at: string | null
}

function toNonNegativeInt(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value ?? 0)
  return Number.isSafeInteger(n) && n >= 0 ? n : 0
}

function unauthorized(error: "unauthorized" | "signed_out" = "unauthorized") {
  return NextResponse.json({ error }, { status: 401, headers: SECURITY_HEADERS })
}

function notFound() {
  return NextResponse.json({ error: "not_found" }, { status: 404, headers: SECURITY_HEADERS })
}

/**
 * Authenticated, owner-only live status endpoint for `/me/pledges/[code]` (DOS/Give#894).
 *
 * Security invariants:
 * - Strictly requires a signed-in DOS.Me session (`401` when unauthenticated or rejected).
 * - Validates `[code]` format strictly before touching the database (`404` on invalid format).
 * - Reads exclusively through caller-authenticated `dbAs(session.accessToken)` under RLS
 *   (ZERO `dbService()` calls).
 * - Enforces explicit owner-only filtering (`.eq("contributor_user_id", session.user.id)`)
 *   plus runtime ownership verification so organizers/admins or other users never read
 *   another backer's pledge (`404` without leaking existence).
 * - Returns minimal non-PII status fields with `Cache-Control: no-store, private`.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const session = await getSession()
  if (!session) return unauthorized("unauthorized")

  const { code } = await params
  if (!isDonationCode(code)) return notFound()

  const userDb = dbAs(session.accessToken)
  let row: PledgeStatusRow | null = null

  try {
    const { data, error } = await userDb
      .from("contributions")
      .select(PLEDGE_STATUS_COLUMNS)
      .eq("reference_code", code)
      .eq("kind", "pledge")
      .eq("contributor_user_id", session.user.id)
      .maybeSingle()

    if (error) {
      if (isSessionRejected(error)) return unauthorized("signed_out")
      throw error
    }
    row = data as PledgeStatusRow | null
  } catch (error) {
    if (isSessionRejected(error)) return unauthorized("signed_out")
    const { code: errCode, message } = (error ?? {}) as { code?: string; message?: string }
    const redactedMessage =
      typeof message === "string" && session.accessToken
        ? message.replaceAll(session.accessToken, "[redacted]")
        : message
    console.error("pledge live status failed", errCode, redactedMessage)
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: SECURITY_HEADERS })
  }

  if (
    !row ||
    row.contributor_user_id !== session.user.id ||
    row.reference_code !== code ||
    typeof row.status !== "string"
  ) {
    return notFound()
  }

  const paidAmountVnd = toNonNegativeInt(row.received_amount)
  const pledgedAmountVnd = toNonNegativeInt(row.intended_amount)
  // Best-effort confirmation timestamp under the caller-RLS-only invariant:
  // `give.transaction_matches` is not readable by backers (organizer/finance RLS),
  // so `contributions.updated_at` is returned only when paid (note: later fulfillment updates also bump updated_at).
  const paidAt =
    row.status === "paid" && typeof row.updated_at === "string" && row.updated_at.trim() !== "" ? row.updated_at : null

  let surveyEligible = false
  if (
    row.status === "paid" &&
    typeof row.campaign_id === "string" &&
    row.campaign_id !== "" &&
    !isSurveyFulfillmentLocked(row.fulfillment_status)
  ) {
    try {
      const [campaignResult, surveyResult] = await Promise.all([
        userDb.from("campaigns").select("type, status").eq("id", row.campaign_id).maybeSingle(),
        userDb
          .from("campaign_surveys")
          .select("published_at, closed_at")
          .eq("campaign_id", row.campaign_id)
          .maybeSingle(),
      ])

      if (campaignResult.error) throw campaignResult.error
      if (surveyResult.error) throw surveyResult.error

      const campaign = campaignResult.data as { type?: unknown; status?: unknown } | null
      const survey = surveyResult.data as { published_at?: unknown; closed_at?: unknown } | null

      surveyEligible =
        typeof campaign?.type === "string" &&
        typeof campaign?.status === "string" &&
        canBackerSubmitSurvey({
          pledgeStatus: row.status,
          fulfillmentStatus: typeof row.fulfillment_status === "string" ? row.fulfillment_status : null,
          campaignType: campaign.type,
          campaignStatus: campaign.status,
          survey: survey
            ? {
                published_at: typeof survey.published_at === "string" ? survey.published_at : null,
                closed_at: typeof survey.closed_at === "string" ? survey.closed_at : null,
              }
            : null,
        })
    } catch (error) {
      if (isSessionRejected(error)) return unauthorized("signed_out")
      const errCode = (error as { code?: unknown } | null)?.code
      console.error("pledge live status survey lookup failed", errCode)
      surveyEligible = false
    }
  }

  const payload: PledgeLiveStatusPayload = {
    status: row.status,
    referenceCode: row.reference_code,
    paidAmountVnd,
    pledgedAmountVnd,
    paidAt,
    surveyEligible,
  }

  return NextResponse.json(payload, { headers: SECURITY_HEADERS })
}
