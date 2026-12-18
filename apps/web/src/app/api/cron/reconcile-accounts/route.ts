import { metric } from "@vercel/functions"
import { after, NextResponse, type NextRequest } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import { isAuthorizedCron } from "@/lib/cron"
import { dbService } from "@/lib/supabase"
import { createTingeeClient, TingeeApiError } from "@/server/channels/tingee/client"
import { isTingeeConfigured, loadTingeeConfig, TingeeConfigError } from "@/server/channels/tingee/config"
import { reconcileTingeeAccounts } from "@/server/channels/tingee/reconcile"
import { TingeeRpcError } from "@/server/channels/tingee/rpc"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const RECONCILE_TIMEOUT_MS = 43_000
const CONTINUATION_DISPATCH_TIMEOUT_MS = 8_000
export const MAX_CONTINUATION_HOPS = 10
const NO_STORE_HEADERS = { "Cache-Control": "no-store" }
const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
const CURSOR_RE = new RegExp(`^(?:${UUID_PATTERN}:)?${UUID_PATTERN}$`, "i")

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
  return CURSOR_RE.test(trimmed) ? trimmed : null
}

function parseHop(raw: string | null): number | null {
  if (raw === null || raw === "") return 0
  if (!/^\d{1,2}$/.test(raw)) return null
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_CONTINUATION_HOPS) return null
  return value
}

function resolveContinuationOrigin(requestOrigin: string): string | null {
  const configured = siteOrigin()
  if (!configured) return null
  if (process.env.VERCEL_ENV === "production") {
    return configured.startsWith("https://") ? configured : null
  }
  // Outside Production (e.g. Preview deployments), only self-continue when the configured
  // origin matches the current request origin so a Preview secret is never sent to Production.
  return configured === requestOrigin ? configured : null
}

/**
 * Daily Vercel Cron (`0 19 * * *` = 02:00 UTC+7, see apps/web/vercel.json):
 * reconciles every active `give.tingee_links` account against Tingee Open API v1
 * with a 2-day overlap window (automatically expanding up to 30 days after multi-day
 * outages), enforces zero-custody refusals (`card`/non-VND), detects inactive links /
 * lapsed plans, and records transactions atomically via
 * `give.record_tingee_transaction(..., p_via = 'reconcile')` (DOS/Give#29).
 *
 * When a large fleet hits the 43s sweep deadline after making forward progress,
 * leaves bounded headroom for the 7s alert flush and schedules an 8s Next.js `after()`
 * continuation hop to the trusted `siteOrigin()` within `maxDuration = 60`s
 * (`?cursor=<nextCursor>&hop=<hop+1>`, up to `MAX_CONTINUATION_HOPS`) so every
 * remaining link finishes cleanly without manual intervention.
 *
 * Returns HTTP 200 only when `result.ok === true`; returns HTTP 503 with the full
 * diagnostic summary when any account failed, was skipped, or had incomplete paging.
 */
type TingeeReconcileOutcome =
  "ok" | "partial_continued" | "partial_error" | "skipped_unconfigured" | "unauthorized" | "invalid_params" | "error"

function safeMetricCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0
}

function emitReconcileMetrics(
  startedAt: number,
  outcome: TingeeReconcileOutcome,
  counts?: { autoMatchedCount: number; alertsCreated: number }
): void {
  const rawElapsed = performance.now() - startedAt
  const durationMs = Number.isFinite(rawElapsed) ? Math.max(0, Math.round(rawElapsed * 100) / 100) : 0
  try {
    metric("tingee.reconcile.run", 1, { outcome })
    metric("tingee.reconcile.duration_ms", durationMs, { outcome })
    if (counts) {
      metric("tingee.reconcile.matched", safeMetricCount(counts.autoMatchedCount), { mode: "auto" })
      metric("tingee.reconcile.alerts", safeMetricCount(counts.alertsCreated), { outcome })
    }
  } catch {
    // Metrics must never disrupt cron responses or continuation hops.
  }
}

export async function GET(request: NextRequest) {
  const startedAt = performance.now()
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    emitReconcileMetrics(startedAt, "unauthorized")
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE_HEADERS })
  }

  const lookbackDays = parseLookbackDays(request.nextUrl.searchParams.get("lookbackDays"))
  const startFromLinkId = parseCursor(request.nextUrl.searchParams.get("cursor"))
  const hop = parseHop(request.nextUrl.searchParams.get("hop"))
  if (lookbackDays === null || startFromLinkId === null || hop === null) {
    emitReconcileMetrics(startedAt, "invalid_params")
    return NextResponse.json({ error: "invalid_params" }, { status: 400, headers: NO_STORE_HEADERS })
  }

  if (!isTingeeConfigured()) {
    emitReconcileMetrics(startedAt, "skipped_unconfigured")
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

    const madeProgress =
      result.nextCursor !== null &&
      result.nextCursor !== startFromLinkId &&
      result.accounts.some((account) => !account.incomplete)
    const trustedOrigin = resolveContinuationOrigin(request.nextUrl.origin)
    const cronSecret = process.env.CRON_SECRET?.trim() ?? ""
    const continuationScheduled =
      madeProgress && hop < MAX_CONTINUATION_HOPS && trustedOrigin !== null && cronSecret !== ""

    if (continuationScheduled && result.nextCursor && trustedOrigin) {
      const nextUrl = new URL("/api/cron/reconcile-accounts", trustedOrigin)
      nextUrl.searchParams.set("cursor", result.nextCursor)
      nextUrl.searchParams.set("hop", String(hop + 1))
      if (lookbackDays !== undefined) {
        nextUrl.searchParams.set("lookbackDays", String(lookbackDays))
      }
      after(async () => {
        try {
          await fetch(nextUrl.toString(), {
            method: "GET",
            headers: { Authorization: `Bearer ${cronSecret}` },
            signal: AbortSignal.timeout(CONTINUATION_DISPATCH_TIMEOUT_MS),
          })
        } catch (err) {
          const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")
          if (!isTimeout) {
            console.error(
              "reconcile-accounts continuation dispatch failed",
              err instanceof Error ? err.name : "UnknownError"
            )
          }
        }
      })
    }

    const logSummary = {
      ok: result.ok,
      hop,
      continuationScheduled,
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
      alertsPersisted: result.alertsPersisted,
      alertsAlreadyDismissed: result.alertsAlreadyDismissed,
      alertsSuppressedByWebhook: result.alertsSuppressedByWebhook,
      alertsPersistenceFailed: result.alertsPersistenceFailed,
      alertsDroppedByCap: result.alertsDroppedByCap,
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

    const outcome: TingeeReconcileOutcome = result.ok
      ? "ok"
      : continuationScheduled
        ? "partial_continued"
        : "partial_error"
    emitReconcileMetrics(startedAt, outcome, {
      autoMatchedCount: result.autoMatchedCount,
      alertsCreated: result.alertsPersisted,
    })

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
    emitReconcileMetrics(startedAt, "error")
    return NextResponse.json({ error: "reconcile_failed" }, { status: 500, headers: NO_STORE_HEADERS })
  }
}
