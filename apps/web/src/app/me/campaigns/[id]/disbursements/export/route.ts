import { NextResponse, type NextRequest } from "next/server"

import { getSession } from "@/lib/auth/session"
import { getCampaignById, listMilestones } from "@/lib/campaigns"
import {
  buildDisbursementAuditCsv,
  DISBURSEMENT_WORKBENCH_MAX_ROWS,
  disbursementExportFilename,
  filterExplainedDisbursements,
  hasActiveDisbursementFilters,
  listExplainedOutgoingPaginated,
  listReferenceCodesChunked,
  listUnexplainedOutgoingPaginated,
  parseDisbursementWorkbenchFilters,
} from "@/lib/disbursement-workbench"
import { listHiddenEvidence } from "@/lib/evidence-moderation"
import { isUuid } from "@/lib/ids"
import { dbAs } from "@/lib/supabase"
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
 * Authenticated, strictly owner-only Disbursement Audit CSV export
 * (DOS/Give#407).
 *
 * Security, privacy, and money invariants:
 * - Requires an authenticated session (`getSession()`), returning `401` with
 *   strict private no-store headers without touching the database.
 * - Validates `isUuid(id)` before touching the database, returning `404`.
 * - Enforces DOS/Give#264 owner-only isolation (`campaign.organizer_id ===
 *   session.user.id`) exclusively via caller-scoped `dbAs(session.accessToken)`
 *   (ZERO `dbService()`). Co-organizer editors and other users receive `404`.
 * - Never selects or exports raw bank account numbers, bank account-holder
 *   names, raw transfer memos, or donor names/emails/phones (refund rows
 *   contain only the opaque `GV...` contribution reference code).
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

  const filters = parseDisbursementWorkbenchFilters({
    category: request.nextUrl.searchParams.get("category") ?? undefined,
    milestone: request.nextUrl.searchParams.get("milestone") ?? undefined,
    missing: request.nextUrl.searchParams.get("missing") ?? undefined,
    kind: request.nextUrl.searchParams.get("kind") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    const campaign = await getCampaignById(db, id)
    if (!campaign || campaign.organizer_id !== session.user.id) {
      return emptyStatus(404)
    }

    const hasFilters = hasActiveDisbursementFilters(filters)
    // Unfiltered audit exports include every outgoing category (pending unexplained,
    // bank-returned unexplained, and explained rows). Filtered requests scope strictly
    // to matching explained rows — surfaced via `X-Export-Filtered: true` and the
    // filter-suffixed filename so auditors never confuse a subset with a full export.
    const [unexplained, explained, milestones, hiddenEvidence] = await Promise.all([
      hasFilters
        ? Promise.resolve({ pending: [], returned: [], isTruncated: false })
        : listUnexplainedOutgoingPaginated(db, campaign.id, {
            maxRows: DISBURSEMENT_WORKBENCH_MAX_ROWS,
            exportMinimal: true,
          }),
      listExplainedOutgoingPaginated(db, campaign.id, {
        maxRows: DISBURSEMENT_WORKBENCH_MAX_ROWS,
        exportMinimal: true,
      }),
      listMilestones(db, campaign.id),
      listHiddenEvidence(db),
    ])

    const hiddenEvidenceIds = new Set(hiddenEvidence.keys())
    const exportedExplained = filterExplainedDisbursements(explained.rows, filters, hiddenEvidenceIds)

    const refundIds = exportedExplained
      .slice(0, DISBURSEMENT_WORKBENCH_MAX_ROWS)
      .flatMap((tx) => (tx.disbursement.refund_contribution_id ? [tx.disbursement.refund_contribution_id] : []))
    const refundCodes = await listReferenceCodesChunked(db, campaign.id, refundIds)

    const built = buildDisbursementAuditCsv({
      pending: unexplained.pending,
      returnedUnexplained: unexplained.returned,
      explained: exportedExplained,
      milestones,
      refundCodes,
      hiddenEvidenceIds,
      maxRows: DISBURSEMENT_WORKBENCH_MAX_ROWS,
    })

    const truncated = unexplained.isTruncated || explained.isTruncated || built.truncated
    const filename = disbursementExportFilename(campaign, filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    }
    if (hasFilters) {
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
    console.error("disbursements export failed", code)
    return emptyStatus(503)
  }
}
