import { NextResponse, type NextRequest } from "next/server"

import {
  ADMIN_AUDIT_EXPORT_BATCH_SIZE,
  ADMIN_AUDIT_EXPORT_MAX_ROWS,
  adminAuditExportFilename,
  buildAdminAuditCsv,
  buildStaffLabelMap,
  listAdminAuditExport,
  parseAdminAuditFilters,
} from "@/lib/admin-audit"
import { getSession } from "@/lib/auth/session"
import { isStaff } from "@/lib/campaigns"
import { listStaff } from "@/lib/staff"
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
 * Authenticated, strictly admin-only Compliance Audit Log CSV export
 * (DOS/Give#421).
 *
 * Security & privacy invariants:
 * - Signed-out callers receive `401` with all 5 strict private headers without
 *   touching the database.
 * - Non-admin callers (moderators, finance-only staff, regular users) receive
 *   `404` via `isStaff(db, ["admin"])` under caller-authenticated `dbAs`
 *   (ZERO `dbService()`).
 * - Malformed `entity_id` (non-empty, non-UUID) returns `400` after admin check
 *   so an admin never receives an unintended unfiltered dump on a typo.
 * - Reads `give.audit_log` via bounded `id DESC` keyset pagination up to 5,000
 *   rows with `limit + 1` lookahead, setting `X-Export-Truncated: true` when
 *   additional matching rows exist.
 * - Recursively sanitizes/redacts sensitive keys and inline PII before
 *   serializing via UTF-8 BOM + RFC-4180 DDE-safe `buildCsv`.
 */
export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return emptyStatus(401)

  const filters = parseAdminAuditFilters({
    domain: request.nextUrl.searchParams.get("domain") ?? undefined,
    entity: request.nextUrl.searchParams.get("entity") ?? undefined,
    entity_id: request.nextUrl.searchParams.get("entity_id") ?? undefined,
    actor: request.nextUrl.searchParams.get("actor") ?? undefined,
    from: request.nextUrl.searchParams.get("from") ?? undefined,
    to: request.nextUrl.searchParams.get("to") ?? undefined,
  })

  try {
    const db = dbAs(session.accessToken)
    if (!(await isStaff(db, ["admin"]))) return emptyStatus(404)

    if (filters.invalidEntityId) return emptyStatus(400)

    const [exported, staff] = await Promise.all([
      listAdminAuditExport(db, filters, {
        maxRows: ADMIN_AUDIT_EXPORT_MAX_ROWS,
        batchSize: ADMIN_AUDIT_EXPORT_BATCH_SIZE,
      }),
      listStaff(db),
    ])

    const staffLabels = buildStaffLabelMap(staff)
    const csv = buildAdminAuditCsv(exported.rows, staffLabels)
    const filename = adminAuditExportFilename(filters)

    const headers: Record<string, string> = {
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    }
    if (exported.truncated) {
      headers["X-Export-Truncated"] = "true"
    }

    return new NextResponse(csv, { status: 200, headers })
  } catch (error) {
    if (isSessionRejected(error)) return emptyStatus(401)
    const rawCode = (error as { code?: unknown } | null)?.code
    const code = typeof rawCode === "string" && rawCode.length > 0 ? rawCode : "unknown"
    console.warn("admin audit export failed", { code })
    return emptyStatus(503)
  }
}
