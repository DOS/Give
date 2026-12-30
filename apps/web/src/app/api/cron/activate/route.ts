import { revalidatePath } from "next/cache"
import { NextResponse, type NextRequest } from "next/server"

import { isAuthorizedCron } from "@/lib/cron"
import { isUuid } from "@/lib/ids"
import { dbService } from "@/lib/supabase"
import { scheduleActivatedPrelaunchAlerts } from "@/server/email/campaign-alerts"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Vercel Cron (every 5 minutes, see vercel.json): approved campaigns whose
 * start time has come go live. The RPC is idempotent and skips rows another
 * run has locked. Pre-activation due `prelaunch_public` IDs are snapshotted
 * right before activation so only campaigns actually transitioned to `live` by
 * this run trigger launch emails (zero consecutive-run duplicates, zero late
 * activation misses).
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const db = dbService()
  let prelaunchCandidateIds: string[] = []
  try {
    // Snapshot all due `approved` campaigns (+60 s clock-skew buffer; the after()
    // sweep re-checks `status = 'live'` so campaigns not activated by this run are skipped).
    const { data: candidates, error: candidateError } = await db
      .from("campaigns")
      .select("id")
      .eq("status", "approved")
      .lte("starts_at", new Date(Date.now() + 60_000).toISOString())
      .limit(100)
    if (candidateError) {
      console.warn("activate_scheduled_campaigns: prelaunch candidate snapshot failed", {
        code: candidateError.code,
      })
    } else if (Array.isArray(candidates)) {
      prelaunchCandidateIds = (candidates as Array<{ id?: unknown }>)
        .map((row) => row.id)
        .filter((id): id is string => typeof id === "string" && isUuid(id))
    }
  } catch {
    console.warn("activate_scheduled_campaigns: prelaunch candidate snapshot threw")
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
