import { NextResponse, type NextRequest } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { getSession } from "@/lib/auth/session"
import {
  buildMonthlyPlansLedgerCsv,
  filterAndOrderPlans,
  listMonthlyPlans,
  monthlyPlansExportFilename,
  parseMonthlyPlansStatusFilter,
  scanPlanContributionsBounded,
  type MonthlyPlanRow,
} from "@/lib/monthly-plans-hub"
import { dbAs } from "@/lib/supabase"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
} as const

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: PRIVATE_NO_STORE_HEADERS })
}

/**
 * Authenticated personal Zero-PII Monthly Recurring Giving Plan Ledger CSV
 * export (`GET /quan-ly/dinh-ky/export`, DOS/Give#444).
 *
 * Security, privacy, and money invariants:
 * - Unauthenticated requests receive `401` with all private headers without
 *   touching the database.
 * - Reads strictly via caller-authenticated `dbAs(session.accessToken)` under
 *   RLS with explicit `.eq("contributor_user_id", session.user.id)` and
 *   explicit zero-PII column lists (ZERO `dbService()`).
 * - Handles expired/invalid JWTs (`isSessionRejected`) with `401`.
 * - Fails closed with `503` on database errors (never fabricating an empty CSV).
 * - Bounded `(created_at DESC, id DESC)` keyset scan up to 5,000 plan
 *   contribution rows (`PGRST103`-safe, exact tie-breaker) with
 *   `X-Give-Truncated: true|false`.
 * - Emits UTF-8 BOM + RFC-4180 DDE-safe CSV via `buildCsv` and attaches all
 *   private no-store headers + `X-Robots-Tag: noindex, nofollow` on every
 *   response (200/401/503).
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const statusFilter = parseMonthlyPlansStatusFilter({
    status: request.nextUrl.searchParams.get("status") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const { plans, isTruncated: isPlansTruncated } = await listMonthlyPlans(db, session.user.id)
    const planById = new Map<string, MonthlyPlanRow>(plans.map((plan) => [plan.id, plan]))
    const matchingPlans = filterAndOrderPlans(plans, statusFilter)
    const matchingPlanIds = matchingPlans.map((plan) => plan.id)

    const { rows, isTruncated: isHistoryTruncated } =
      statusFilter === "all"
        ? await scanPlanContributionsBounded(db, session.user.id)
        : matchingPlanIds.length > 0
          ? await scanPlanContributionsBounded(db, session.user.id, { planIds: matchingPlanIds })
          : { rows: [], isTruncated: false }

    const truncated = isHistoryTruncated || isPlansTruncated
    const csv = buildMonthlyPlansLedgerCsv(rows, planById, { origin: siteOrigin() })
    const filename = monthlyPlansExportFilename(statusFilter)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Give-Truncated": truncated ? "true" : "false",
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("monthly plans ledger export failed", code)
    return emptyStatus(503)
  }
}
