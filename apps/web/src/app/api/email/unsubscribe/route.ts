import { NextResponse, type NextRequest } from "next/server"

import { isCampaignAlertToken } from "@/lib/campaign-email-alerts"
import { isUuid } from "@/lib/ids"
import { dbService } from "@/lib/supabase"
import { unsubscribeCampaignEmailAlert } from "@/server/email/campaign-alerts"

export const dynamic = "force-dynamic"

/**
 * Unsubscribe from Give's notification emails (DOS/Give#254) and zero-login
 * campaign email alerts (DOS/Give#1178). Mail clients POST here for one-click
 * unsubscribe (RFC 8058, the List-Unsubscribe header); the page
 * `/email/unsubscribe` posts its form here too. A GET (a link scanner, or a
 * person opening the header link) only shows that page, so prefetching an
 * email never unsubscribes anyone.
 *
 * - UUID tokens target `give.unsubscribe_email` (outbox notification emails).
 * - 32-byte base64url tokens (`isCampaignAlertToken`) target
 *   `give.unsubscribe_campaign_email` via their SHA-256 hash.
 */

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" }

function pageUrl(request: NextRequest, query: Record<string, string>) {
  const url = new URL("/email/unsubscribe", request.nextUrl.origin)
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
  return url
}

export function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("t")
  const valid = isUuid(token ?? "") || isCampaignAlertToken(token)
  return NextResponse.redirect(pageUrl(request, valid ? { t: token as string } : {}), {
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
  const fromForm = form?.get("t")
  const token = typeof fromForm === "string" && fromForm !== "" ? fromForm : request.nextUrl.searchParams.get("t")
  const oneClick = form?.get("List-Unsubscribe") === "One-Click"

  if (token && isCampaignAlertToken(token)) {
    const outcome = await unsubscribeCampaignEmailAlert(token)
    if (outcome.status === "error") {
      return oneClick
        ? new NextResponse("error", { status: 503, headers: HEADERS })
        : NextResponse.redirect(pageUrl(request, { t: token, result: "error" }), { status: 303, headers: HEADERS })
    }
    if (outcome.status === "done") {
      return oneClick
        ? new NextResponse("done", { status: 200, headers: HEADERS })
        : NextResponse.redirect(pageUrl(request, { result: "done", scope: "campaign" }), {
            status: 303,
            headers: HEADERS,
          })
    }
    return oneClick
      ? new NextResponse("invalid", { status: 404, headers: HEADERS })
      : NextResponse.redirect(pageUrl(request, { result: "invalid", scope: "campaign" }), {
          status: 303,
          headers: HEADERS,
        })
  }

  if (!token || !isUuid(token)) {
    return oneClick
      ? new NextResponse("invalid", { status: 400, headers: HEADERS })
      : NextResponse.redirect(pageUrl(request, { result: "invalid" }), { status: 303, headers: HEADERS })
  }

  const { data, error } = await dbService().rpc("unsubscribe_email", { p_token: token })
  if (error) {
    console.error("unsubscribe_email failed", error.code, error.message)
    return oneClick
      ? new NextResponse("error", { status: 503, headers: HEADERS })
      : NextResponse.redirect(pageUrl(request, { t: token, result: "error" }), { status: 303, headers: HEADERS })
  }
  const result = data === true ? "done" : "invalid"
  return oneClick
    ? new NextResponse(result, { status: data === true ? 200 : 404, headers: HEADERS })
    : NextResponse.redirect(pageUrl(request, { result }), { status: 303, headers: HEADERS })
}
