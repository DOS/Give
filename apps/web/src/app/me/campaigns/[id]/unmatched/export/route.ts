import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { getCampaignById } from "@/lib/campaigns"
import { isUuid } from "@/lib/ids"
import { listMatchCandidates } from "@/lib/reconciliation"
import { dbAs } from "@/lib/supabase"
import {
  anonymizeCandidatesForExport,
  buildUnmatchedAuditCsv,
  buildUnmatchedWorkbenchItems,
  filterAndSortUnmatchedItems,
  listUnmatchedPaginated,
  parseUnmatchedWorkbenchFilters,
  UNMATCHED_WORKBENCH_MAX_ROWS,
  unmatchedExportFilename,
} from "@/lib/unmatched-workbench"
import { isSessionRejected } from "@/server/contributions"

export const dynamic = "force-dynamic"

const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
} as const

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: PRIVATE_NO_STORE_HEADERS })
}

/**
 * Authenticated, strictly owner-only Unmatched Reconciliation Audit CSV export
 * (DOS/Give#419).
 *
 * Security, privacy, and money invariants:
 * - Requires an authenticated session (`getSession()`), returning `401` with
 *   strict private no-store headers without touching the database.
 * - Validates `isUuid(id)` before touching the database, returning `404`.
 * - Enforces DOS/Give#264 owner-only isolation (`campaign.organizer_id ===
 *   session.user.id`) exclusively via caller-scoped `dbAs(session.accessToken)`
 *   (ZERO `dbService()`). Co-organizer editors and other users receive `404`.
 * - Strict zero-PII export: `exportMinimal: true` never selects raw bank
 *   account numbers, `counterparty_name`, `counterparty_account_masked`,
 *   transfer `description`, or private admin return reasons; candidates are
 *   anonymized before ranking so only opaque `GV...` reference codes can
 *   appear in suggestion columns.
 * - Paginates deterministically (`PGRST103`-safe, deduped by `id`) up to a
 *   hard cap of 5,000 rows, setting `X-Export-Truncated: true` when truncated.
 * - Uses `buildCsv` (UTF-8 BOM + RFC-4180 DDE formula neutralization) and
 *   sanitized ASCII `Content-Disposition` filename.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const { id } = await params
  if (!isUuid(id)) return emptyStatus(404)

  const parsed = parseUnmatchedWorkbenchFilters({
    filter: request.nextUrl.searchParams.get("filter") ?? undefined,
    sort: request.nextUrl.searchParams.get("sort") ?? undefined,
  })
  const filters = { filter: parsed.filter, q: "", sort: parsed.sort }

  try {
    const db = dbAs(session.accessToken)
    const campaign = await getCampaignById(db, id)
    if (!campaign || campaign.organizer_id !== session.user.id) {
      return emptyStatus(404)
    }

    const [unmatched, rawCandidates] = await Promise.all([
      listUnmatchedPaginated(db, campaign.id, {
        maxRows: UNMATCHED_WORKBENCH_MAX_ROWS,
        exportMinimal: true,
      }),
      listMatchCandidates(db, campaign.id, session.user),
    ])

    const anonymousCandidates = anonymizeCandidatesForExport(rawCandidates)
    const items = buildUnmatchedWorkbenchItems({
      transactions: unmatched.transactions,
      candidates: anonymousCandidates,
      organizerId: campaign.organizer_id,
      viewerId: session.user.id,
    })

    const filtered = filterAndSortUnmatchedItems(items, filters)
    const built = buildUnmatchedAuditCsv({
      items: filtered,
      maxRows: UNMATCHED_WORKBENCH_MAX_ROWS,
    })

    const isFiltered = filters.filter !== "all"
    const truncated = unmatched.isTruncated || built.truncated
    const filename = unmatchedExportFilename(campaign, filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    }
    if (isFiltered) {
      headers["X-Export-Filtered"] = "true"
    }
    if (truncated) {
      headers["X-Export-Truncated"] = "true"
    }

    return new NextResponse(built.csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.error("unmatched export failed", code)
    return emptyStatus(503)
  }
}
