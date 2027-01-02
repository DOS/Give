import { NextResponse, type NextRequest } from "next/server"

import { getCampaignBySlug, isPublicStatus, type DisplayOptions } from "@/lib/campaigns"
import {
  EMBED_BADGE_CACHE_CONTROL,
  EMBED_BADGE_CSP,
  parseEmbedBadgeOptions,
  renderTransparencyBadgeSvg,
} from "@/lib/embed"
import { progressPercent } from "@/lib/format"
import { isValidLiveOverlaySlug, sanitizeOverlayTitle } from "@/lib/live-overlay"
import { getMoneyTotals, raisedAmount } from "@/lib/statement"
import { dbAs } from "@/lib/supabase"

export const dynamic = "force-dynamic"

const NOT_FOUND_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": EMBED_BADGE_CSP,
  "X-Robots-Tag": "noindex, nofollow",
} as const

const UNAVAILABLE_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": EMBED_BADGE_CSP,
} as const

const SVG_HEADERS = {
  "Content-Type": "image/svg+xml; charset=utf-8",
  "Cache-Control": EMBED_BADGE_CACHE_CONTROL,
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": EMBED_BADGE_CSP,
} as const

function isVndAsset(asset: string | null | undefined): boolean {
  return (asset ?? "VND").trim().toUpperCase() === "VND"
}

function errorResponse(status: 404 | 503, message: string, includeBody: boolean) {
  return new NextResponse(includeBody ? message : null, {
    status,
    headers: status === 404 ? NOT_FOUND_HEADERS : UNAVAILABLE_HEADERS,
  })
}

/**
 * Dynamic SVG transparency badge (`GET` / `HEAD /embed/[slug]/badge.svg`,
 * Give v138E, DOS/Give#1807) for READMEs, Notion, Substack, blogs, and NGO sites.
 *
 * Security & privacy invariants:
 * - Strictly anonymous `dbAs()` ONLY (zero `dbService()`, zero `getSession()`,
 *   zero cookie reads, zero `Set-Cookie`).
 * - Isolated directly under `/embed/[slug]/badge.svg` (outside `(widget)/` so
 *   no `loading.tsx` wraps it and `404` stays true HTTP `404`, `#1547`).
 * - Respects `display_options.progress_bar`: when hidden, skips totals lookup
 *   and renders `"Sao kê minh bạch"` with zero `%` anywhere in the SVG.
 * - Strict XML escaping on all dynamic text, strict SVG sandbox CSP,
 *   `nosniff`, and closed allowlists for `style=flat|plastic` and `lang=vi`.
 * - Decree 13 zero-PII: never reads `public_statement`, donor names, emails,
 *   phones, CCCD, bank accounts, or `GV...` reference codes.
 */
async function handleRequest(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
  includeBody: boolean
) {
  const { slug } = await params
  if (!isValidLiveOverlaySlug(slug)) {
    return errorResponse(404, "Not Found", includeBody)
  }

  const search = request.nextUrl?.searchParams ?? new URLSearchParams()
  const options = parseEmbedBadgeOptions({
    style: search.get("style") ?? undefined,
    lang: search.get("lang") ?? undefined,
  })

  try {
    const db = dbAs()
    const campaign = await getCampaignBySlug(db, slug)
    if (!campaign || !isPublicStatus(campaign.status) || !isVndAsset(campaign.asset)) {
      return errorResponse(404, "Not Found", includeBody)
    }

    const displayOptions: Partial<DisplayOptions> = campaign.display_options ?? {}
    const showProgressBar = displayOptions.progress_bar !== false

    let percent = 0
    if (showProgressBar) {
      const totals = await getMoneyTotals(db, campaign.id)
      if (!totals || !isVndAsset(totals.asset)) {
        return errorResponse(404, "Not Found", includeBody)
      }
      percent = progressPercent(raisedAmount(totals, campaign.type), campaign.goal_amount)
    }

    const svg = renderTransparencyBadgeSvg({
      title: sanitizeOverlayTitle(campaign.title),
      progressPercent: percent,
      showProgressBar,
      style: options.style,
      lang: options.lang,
    })

    return new NextResponse(includeBody ? svg : null, {
      status: 200,
      headers: SVG_HEADERS,
    })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("embed badge svg failed", code, message)
    return errorResponse(503, "Service Unavailable", includeBody)
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  return handleRequest(request, context, true)
}

export async function HEAD(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  return handleRequest(request, context, false)
}
