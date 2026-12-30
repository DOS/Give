import { NextResponse, type NextRequest } from "next/server"

import { isCampaignAlertToken, isSafeCampaignSlug } from "@/lib/campaign-email-alerts"
import { confirmCampaignEmailSubscription } from "@/server/email/campaign-alerts"

export const dynamic = "force-dynamic"

/**
 * Scanner-safe double opt-in confirmation endpoint for zero-login campaign
 * email alerts (DOS/Give#1178). GET redirects to `/email/confirm` without
 * mutating state so link scanners never consume single-use tokens; POST
 * validates & hashes the token and executes `give.confirm_campaign_email_subscription`.
 */

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" }

function pageUrl(request: NextRequest, query: Record<string, string>) {
  const url = new URL("/email/confirm", request.nextUrl.origin)
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
  return url
}

export function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token")
  const slug = request.nextUrl.searchParams.get("slug")
  const query: Record<string, string> = {}
  if (isCampaignAlertToken(token)) query.token = token
  if (isSafeCampaignSlug(slug)) query.slug = slug
  return NextResponse.redirect(pageUrl(request, query), {
    status: 303,
    headers: HEADERS,
  })
}

export async function POST(request: NextRequest) {
  let form: FormData | null = null
  try {
    form = await request.formData()
  } catch {
    form = null
  }

  const fromForm = form?.get("token")
  const token = typeof fromForm === "string" ? fromForm.trim() : ""
  const rawSlug = form?.get("slug")
  const fallbackSlug = typeof rawSlug === "string" && isSafeCampaignSlug(rawSlug) ? rawSlug : null

  if (!isCampaignAlertToken(token)) {
    const query: Record<string, string> = { result: "invalid" }
    if (fallbackSlug) query.slug = fallbackSlug
    return NextResponse.redirect(pageUrl(request, query), { status: 303, headers: HEADERS })
  }

  const outcome = await confirmCampaignEmailSubscription(token, { fallbackSlug })
  const query: Record<string, string> = { result: outcome.status }
  if (outcome.status === "error") query.token = token
  if (outcome.campaignSlug) query.slug = outcome.campaignSlug

  return NextResponse.redirect(pageUrl(request, query), { status: 303, headers: HEADERS })
}
