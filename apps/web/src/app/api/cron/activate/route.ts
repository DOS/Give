import { revalidatePath } from "next/cache"
import { NextResponse, type NextRequest } from "next/server"

import { isAuthorizedCron } from "@/lib/cron"
import { isUuid } from "@/lib/ids"
import { dbService } from "@/lib/supabase"
import { scheduleActivatedPrelaunchAlerts } from "@/server/email/campaign-alerts"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const SNAPSHOT_MAX_ATTEMPTS = 2
const SNAPSHOT_RETRY_DELAY_MS = 100

/**
 * Vercel Cron (every 5 minutes, see vercel.json): approved campaigns whose
 * start time has come go live. The RPC is idempotent and skips rows another
 * run has locked. Pre-activation due `approved` IDs are snapshotted right
 * before activation so only campaigns actually transitioned to `live` by this
 * run trigger launch emails (zero consecutive-run duplicates, zero late
 * activation misses). If the snapshot fails after retry, stop before
 * activation so campaigns never transition to `live` with silently dropped
 * launch alerts — the next 5-minute cron tick will activate and notify them.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const db = dbService()
  let prelaunchCandidateIds: string[] = []
  let snapshotSucceeded = false
  let lastSnapshotCode: string | undefined
  let lastSnapshotThrownName: string | undefined

  for (let attempt = 1; attempt <= SNAPSHOT_MAX_ATTEMPTS; attempt++) {
    try {
      // Snapshot all due `approved` campaigns (+60 s clock-skew buffer; the after()
      // sweep re-checks `status = 'live'` so campaigns not activated by this run are skipped).
      const { data: candidates, error: candidateError } = await db
        .from("campaigns")
        .select("id")
        .eq("status", "approved")
        .lte("starts_at", new Date(Date.now() + 60_000).toISOString())
        .limit(100)
      if (!candidateError) {
        snapshotSucceeded = true
        if (Array.isArray(candidates)) {
          prelaunchCandidateIds = (candidates as Array<{ id?: unknown }>)
            .map((row) => row.id)
            .filter((id): id is string => typeof id === "string" && isUuid(id))
        }
        break
      }
      lastSnapshotCode =
        typeof candidateError.code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(candidateError.code)
          ? candidateError.code
          : undefined
      lastSnapshotThrownName = undefined
    } catch (thrown) {
      lastSnapshotCode = undefined
      lastSnapshotThrownName = thrown instanceof Error ? thrown.name : "UnknownError"
    }

    if (attempt < SNAPSHOT_MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, SNAPSHOT_RETRY_DELAY_MS))
    }
  }

  if (!snapshotSucceeded) {
    console.error("activate_scheduled_campaigns: prelaunch candidate snapshot failed", {
      attempts: SNAPSHOT_MAX_ATTEMPTS,
      ...(lastSnapshotCode ? { code: lastSnapshotCode } : {}),
      ...(lastSnapshotThrownName ? { error: lastSnapshotThrownName } : {}),
    })
    return NextResponse.json({ error: "activation_failed" }, { status: 500 })
  }

  let data: unknown
  let error: { code?: string; message?: string } | null
  try {
    ;({ data, error } = await db.rpc("activate_scheduled_campaigns"))
  } catch (thrown) {
    console.error("activate_scheduled_campaigns threw", thrown)
    return NextResponse.json({ error: "activation_failed" }, { status: 500 })
  }
  if (error) {
    console.error("activate_scheduled_campaigns failed", error.code, error.message)
    return NextResponse.json({ error: "activation_failed" }, { status: 500 })
  }
  if (typeof data !== "number" || !Number.isInteger(data) || data < 0) {
    console.error("activate_scheduled_campaigns answered unexpectedly")
    return NextResponse.json({ error: "activation_failed" }, { status: 500 })
  }
  if (data > 0) {
    revalidatePath("/")
    revalidatePath("/chien-dich")
    revalidatePath("/chien-dich/[slug]", "page")
    revalidatePath("/quan-ly/chien-dich")
    revalidatePath("/quan-ly/chien-dich/[id]", "page")
    revalidatePath("/admin")
    if (prelaunchCandidateIds.length > 0) {
      scheduleActivatedPrelaunchAlerts(prelaunchCandidateIds)
    }
  }
  return NextResponse.json({ activated: data })
}
