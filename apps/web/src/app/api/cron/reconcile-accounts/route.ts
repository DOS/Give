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

/**
 * Daily Vercel Cron (`0 19 * * *` = 02:00 UTC+7, see apps/web/vercel.json):
 * reconciles every active `give.tingee_links` account against Tingee Open API v1
 * with a 2-day overlap window, enforces zero-custody refusals (`card`/non-VND),
 * detects inactive links / lapsed plans, and records transactions atomically via
 * `give.record_tingee_transaction(..., p_via = 'reconcile')` (DOS/Give#29).
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE_HEADERS })
  }

  if (!isTingeeConfigured()) {
    return NextResponse.json({ ok: true, skipped: "tingee_not_configured" }, { headers: NO_STORE_HEADERS })
  }

  try {
    const client = createTingeeClient(loadTingeeConfig())
    const result = await reconcileTingeeAccounts(dbService(), {
      client,
      signal: AbortSignal.timeout(RECONCILE_TIMEOUT_MS),
    })

    const logSummary = {
      accountsScanned: result.accountsScanned,
      accountsFailed: result.accountsFailed,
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

    return NextResponse.json(result, { headers: NO_STORE_HEADERS })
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
