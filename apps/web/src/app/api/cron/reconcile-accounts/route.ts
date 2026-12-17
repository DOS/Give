import { NextResponse, type NextRequest } from "next/server"

import { isAuthorizedCron } from "@/lib/cron"
import { dbService } from "@/lib/supabase"
import { createTingeeClient, TingeeApiError } from "@/server/channels/tingee/client"
import { isTingeeConfigured, loadTingeeConfig, TingeeConfigError } from "@/server/channels/tingee/config"
import { reconcileTingeeAccounts } from "@/server/channels/tingee/reconcile"
import { TingeeRpcError } from "@/server/channels/tingee/rpc"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const RECONCILE_TIMEOUT_MS = 50_000
const NO_STORE_HEADERS = { "Cache-Control": "no-store" }
const CURSOR_RE = /^(?:(\d{4})-(\d{2})-(\d{2}):)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

function parseLookbackDays(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined
  if (!/^\d{1,2}$/.test(raw)) return null
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 1 || value > 30) return null
  return value
}

function parseCursor(raw: string | null): string | undefined | null {
  if (raw === null || raw === "") return undefined
  const trimmed = raw.trim()
  const match = CURSOR_RE.exec(trimmed)
  if (!match) return null
  if (match[1] !== undefined) {
    const y = Number(match[1])
    const m = Number(match[2])
    const d = Number(match[3])
    const check = new Date(Date.UTC(y, m - 1, d))
    if (check.getUTCFullYear() !== y || check.getUTCMonth() + 1 !== m || check.getUTCDate() !== d) {
      return null
    }
  }
  return trimmed
}

/**
 * Daily Vercel Cron (`0 19 * * *` = 02:00 UTC+7, see apps/web/vercel.json):
 * reconciles every active `give.tingee_links` account against Tingee Open API v1
 * with a 2-day overlap window, enforces zero-custody refusals (`card`/non-VND),
 * detects inactive links / lapsed plans, and records transactions atomically via
 * `give.record_tingee_transaction(..., p_via = 'reconcile')` (DOS/Give#29).
 *
 * Supports optional `?lookbackDays=1..30` (multi-day backfill) and `?cursor=<linkId>`
 * (resume an unfinished sweep after a deadline abort). Returns HTTP 200 only when
 * `result.ok === true`; returns HTTP 503 with the full diagnostic summary when any
 * account failed, was skipped, or had incomplete/truncated paging.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE_HEADERS })
  }

  const lookbackDays = parseLookbackDays(request.nextUrl.searchParams.get("lookbackDays"))
  const startFromLinkId = parseCursor(request.nextUrl.searchParams.get("cursor"))
  if (lookbackDays === null || startFromLinkId === null) {
    return NextResponse.json({ error: "invalid_params" }, { status: 400, headers: NO_STORE_HEADERS })
  }

  if (!isTingeeConfigured()) {
    return NextResponse.json({ ok: true, skipped: "tingee_not_configured" }, { headers: NO_STORE_HEADERS })
  }

  try {
    const client = createTingeeClient(loadTingeeConfig())
    const result = await reconcileTingeeAccounts(dbService(), {
      client,
      lookbackDays,
      startFromLinkId,
      signal: AbortSignal.timeout(RECONCILE_TIMEOUT_MS),
    })

    const logSummary = {
      ok: result.ok,
      accountsScanned: result.accountsScanned,
      accountsFailed: result.accountsFailed,
      accountsSkipped: result.accountsSkipped,
      nextCursor: result.nextCursor,
      fetchedCount: result.fetchedCount,
      recordedCount: result.recordedCount,
      duplicateCount: result.duplicateCount,
      pairedExistingCount: result.pairedExistingCount,
      conflictCount: result.conflictCount,
      ambiguousCount: result.ambiguousCount,
      cardRefusedCount: result.cardRefusedCount,
      nonVndRefusedCount: result.nonVndRefusedCount,
      inactiveLinksDetected: result.inactiveLinksDetected,
      lapsedPlanErrors: result.lapsedPlanErrors,
      missingInGiveBeforeRun: result.missingInGiveBeforeRun,
      missingInTingee: result.missingInTingee,
      autoMatchedCount: result.autoMatchedCount,
      manualMatchedCount: result.manualMatchedCount,
      autoMatchRate: result.autoMatchRate,
    }
    console.info("reconcile-accounts completed", JSON.stringify(logSummary))

    const errorAlerts = result.alerts.filter((a) => a.severity === "error")
    const warningAlerts = result.alerts.filter((a) => a.severity === "warning")
    if (errorAlerts.length > 0) {
      console.error("reconcile-accounts staff alerts", JSON.stringify(errorAlerts))
    }
    if (warningAlerts.length > 0) {
      console.warn("reconcile-accounts staff warnings", JSON.stringify(warningAlerts))
    }

    return NextResponse.json(result, {
      status: result.ok ? 200 : 503,
      headers: NO_STORE_HEADERS,
    })
  } catch (err) {
    const safeCode =
      err instanceof TingeeConfigError || err instanceof TingeeApiError || err instanceof TingeeRpcError
        ? err.code
        : err instanceof Error
          ? err.name
          : "UnknownError"
    console.error("reconcile-accounts failed", safeCode)
    return NextResponse.json({ error: "reconcile_failed" }, { status: 500, headers: NO_STORE_HEADERS })
  }
}
