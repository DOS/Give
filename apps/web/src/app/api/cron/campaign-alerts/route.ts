import { after, NextResponse, type NextRequest } from "next/server"

import { isPublicCampaignVisible, type CampaignStatus } from "@/lib/campaigns"
import { isAuthorizedCron } from "@/lib/cron"
import { isUuid } from "@/lib/ids"
import { dbService } from "@/lib/supabase"
import {
  ALERT_SEND_TIMEOUT_MS,
  dispatchCampaignAlertContinuation,
  FANOUT_DEFAULT_BUDGET_MS,
  fanOutCampaignEmailAlert,
  isCampaignAlertBroadcastKind,
  isContinuableStopReason,
  MAX_ALERT_CONTINUATION_HOPS,
  type CampaignAlertBroadcastKind,
  type FanOutStopReason,
} from "@/server/email/campaign-alerts"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const NO_STORE_HEADERS = { "Cache-Control": "no-store" }
const RPC_TIMEOUT_MS = 5_000
const MAX_BACKOFF_MS = 5_000
const CONTINUATION_THROTTLE_BACKOFF_MS = 2_000

interface ParsedContinuationBody {
  campaignId: string
  kind: CampaignAlertBroadcastKind
  eventKey: string
  startAfterId: string | null
  hop: number
  updateTitle: string | null
  updateExcerpt: string | null
  remainingCampaignIds: string[]
  backoffMs: number
}

function parseBody(raw: unknown): ParsedContinuationBody | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const body = raw as Record<string, unknown>

  if (typeof body.campaignId !== "string" || !isUuid(body.campaignId)) return null
  if (!isCampaignAlertBroadcastKind(body.kind)) return null
  if (typeof body.eventKey !== "string" || body.eventKey.trim().length === 0 || body.eventKey.length > 120) {
    return null
  }

  let startAfterId: string | null = null
  if (body.startAfterId !== undefined && body.startAfterId !== null && body.startAfterId !== "") {
    if (typeof body.startAfterId !== "string" || !isUuid(body.startAfterId)) return null
    startAfterId = body.startAfterId
  }

  if (
    typeof body.hop !== "number" ||
    !Number.isInteger(body.hop) ||
    body.hop < 1 ||
    body.hop > MAX_ALERT_CONTINUATION_HOPS
  ) {
    return null
  }

  const updateTitle =
    typeof body.updateTitle === "string" && body.updateTitle.trim() !== "" ? body.updateTitle.slice(0, 200) : null
  const updateExcerpt =
    typeof body.updateExcerpt === "string" && body.updateExcerpt.trim() !== "" ? body.updateExcerpt.slice(0, 500) : null

  const remainingCampaignIds: string[] = []
  if (body.remainingCampaignIds !== undefined) {
    if (!Array.isArray(body.remainingCampaignIds) || body.remainingCampaignIds.length > 100) return null
    for (const id of body.remainingCampaignIds) {
      if (typeof id !== "string" || !isUuid(id)) return null
      remainingCampaignIds.push(id)
    }
  }

  let backoffMs = 0
  if (body.backoffMs !== undefined) {
    if (
      typeof body.backoffMs !== "number" ||
      !Number.isInteger(body.backoffMs) ||
      body.backoffMs < 0 ||
      body.backoffMs > MAX_BACKOFF_MS
    ) {
      return null
    }
    backoffMs = body.backoffMs
  }

  return {
    campaignId: body.campaignId,
    kind: body.kind,
    eventKey: body.eventKey.trim(),
    startAfterId,
    hop: body.hop,
    updateTitle,
    updateExcerpt,
    remainingCampaignIds,
    backoffMs,
  }
}

/**
 * `CRON_SECRET`-protected continuation endpoint for zero-login campaign email
 * alert fan-outs (DOS/Give#1178), mirroring `/api/cron/reconcile-accounts`'s
 * bounded continuation-hop pattern so large or rate-limited subscriber lists
 * resume from their exact keyset cursor (`startAfterId`) and finish any queued
 * multi-campaign launches without schema changes.
 */
export async function POST(request: NextRequest) {
  if (!isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE_HEADERS })
  }

  let rawBody: unknown
  try {
    rawBody = await request.json()
  } catch {
    return NextResponse.json({ error: "invalid_params" }, { status: 400, headers: NO_STORE_HEADERS })
  }

  const parsed = parseBody(rawBody)
  if (!parsed) {
    return NextResponse.json({ error: "invalid_params" }, { status: 400, headers: NO_STORE_HEADERS })
  }

  const startedAt = Date.now()
  if (parsed.backoffMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, parsed.backoffMs))
  }

  const db = dbService()
  const { data: campData, error: campErr } = await db
    .from("campaigns")
    .select("id, slug, title, status, prelaunch_public, starts_at")
    .eq("id", parsed.campaignId)
    .abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS))
    .maybeSingle()

  const nextHop = parsed.hop + 1
  if (campErr) {
    console.error("campaign_alerts.continuation_campaign_lookup_failed", {
      campaignId: parsed.campaignId,
      hop: parsed.hop,
      code: campErr.code,
    })
    const retryScheduled = nextHop <= MAX_ALERT_CONTINUATION_HOPS
    if (retryScheduled) {
      after(async () => {
        await dispatchCampaignAlertContinuation(
          {
            campaignId: parsed.campaignId,
            kind: parsed.kind,
            eventKey: parsed.eventKey,
            startAfterId: parsed.startAfterId,
            hop: nextHop,
            updateTitle: parsed.updateTitle,
            updateExcerpt: parsed.updateExcerpt,
            remainingCampaignIds: parsed.remainingCampaignIds,
            backoffMs: CONTINUATION_THROTTLE_BACKOFF_MS,
          },
          { requestOrigin: request.nextUrl.origin }
        )
      })
    }
    return NextResponse.json(
      { error: "campaign_lookup_failed", hop: parsed.hop, continuationScheduled: retryScheduled },
      { status: 500, headers: NO_STORE_HEADERS }
    )
  }

  const campaign = campData as {
    id: string
    slug: string
    title: string
    status: CampaignStatus
    prelaunch_public?: boolean | null
    starts_at?: string | null
  } | null

  const remainingBudgetMs = Math.max(ALERT_SEND_TIMEOUT_MS, FANOUT_DEFAULT_BUDGET_MS - (Date.now() - startedAt))
  let fanout = {
    sent: 0,
    failed: 0,
    skipped: 0,
    pages: 0,
    stoppedReason: "completed" as FanOutStopReason,
    nextCursor: parsed.startAfterId,
  }

  const campaignEligible =
    campaign !== null &&
    (parsed.kind === "campaign_launched" ? campaign.status === "live" : isPublicCampaignVisible(campaign))

  if (campaignEligible && campaign) {
    fanout = await fanOutCampaignEmailAlert({
      campaignId: campaign.id,
      campaignSlug: campaign.slug,
      campaignTitle: campaign.title,
      kind: parsed.kind,
      eventKey: parsed.eventKey,
      updateTitle: parsed.updateTitle,
      updateExcerpt: parsed.updateExcerpt,
      startAfterId: parsed.startAfterId,
      budgetMs: remainingBudgetMs,
      db,
    })
  }

  let continuationScheduled = false
  if (nextHop <= MAX_ALERT_CONTINUATION_HOPS) {
    if (isContinuableStopReason(fanout.stoppedReason)) {
      continuationScheduled = true
      after(async () => {
        await dispatchCampaignAlertContinuation(
          {
            campaignId: parsed.campaignId,
            kind: parsed.kind,
            eventKey: parsed.eventKey,
            startAfterId: fanout.nextCursor,
            hop: nextHop,
            updateTitle: parsed.updateTitle,
            updateExcerpt: parsed.updateExcerpt,
            remainingCampaignIds: parsed.remainingCampaignIds,
            backoffMs:
              fanout.stoppedReason === "throttled" || fanout.stoppedReason === "transient_error"
                ? CONTINUATION_THROTTLE_BACKOFF_MS
                : 0,
          },
          { requestOrigin: request.nextUrl.origin }
        )
      })
    } else if (
      (fanout.stoppedReason === "completed" || fanout.stoppedReason === "error") &&
      parsed.remainingCampaignIds.length > 0
    ) {
      // Hand off remaining campaigns even if the current campaign hit a non-retryable error
      // (never on `held`, where account-wide daily SES quota is exhausted).
      const [nextCampaignId, ...restIds] = parsed.remainingCampaignIds
      continuationScheduled = true
      after(async () => {
        await dispatchCampaignAlertContinuation(
          {
            campaignId: nextCampaignId,
            kind: "campaign_launched",
            eventKey: `launch-${nextCampaignId}`,
            startAfterId: null,
            hop: nextHop,
            remainingCampaignIds: restIds,
          },
          { requestOrigin: request.nextUrl.origin }
        )
      })
    }
  }

  const failedTerminal = fanout.stoppedReason === "error" || fanout.stoppedReason === "held"
  return NextResponse.json(
    {
      ok: fanout.stoppedReason === "completed" || (continuationScheduled && !failedTerminal),
      hop: parsed.hop,
      continuationScheduled,
      ...fanout,
    },
    { status: failedTerminal ? 500 : 200, headers: NO_STORE_HEADERS }
  )
}
