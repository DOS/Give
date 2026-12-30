import { after, NextResponse, type NextRequest } from "next/server"

import { isPublicCampaignVisible, type CampaignStatus } from "@/lib/campaigns"
import { isAuthorizedCron } from "@/lib/cron"
import { isUuid } from "@/lib/ids"
import { dbService } from "@/lib/supabase"
import {
  ALERT_SEND_TIMEOUT_MS,
  campaignAlertExcerpt,
  dispatchCampaignAlertContinuation,
  FANOUT_DEFAULT_BUDGET_MS,
  fanOutCampaignEmailAlert,
  isCampaignAlertBroadcastKind,
  isContinuableStopReason,
  MAX_ALERT_CONTINUATION_HOPS,
  type CampaignAlertBroadcastKind,
  type CampaignAlertContinuationPayload,
  type FanOutStopReason,
} from "@/server/email/campaign-alerts"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Give-Continuation-Handled": "1",
}
const RPC_TIMEOUT_MS = 5_000
const MAX_BACKOFF_MS = 5_000
const CONTINUATION_THROTTLE_BACKOFF_MS = 2_000

async function dispatchContinuationChecked(
  payload: CampaignAlertContinuationPayload,
  requestOrigin: string,
  source: string
): Promise<void> {
  const dispatched = await dispatchCampaignAlertContinuation(payload, { requestOrigin })
  if (!dispatched) {
    console.error("campaign_alerts.continuation_handoff_failed", {
      source,
      campaignId: payload.campaignId,
      kind: payload.kind,
      hop: payload.hop,
      nextCursor: payload.startAfterId,
      remainingCount: payload.remainingCampaignIds?.length ?? 0,
    })
  }
}

interface ParsedContinuationBody {
  campaignId: string
  kind: CampaignAlertBroadcastKind
  eventKey: string
  startAfterId: string | null
  hop: number
  updateTitle: string | null
  updateExcerpt: string | null
  updateId: string | null
  remainingCampaignIds: string[]
  backoffMs: number
}

/** Keeps at most `max` code points without splitting an emoji and guarantees well-formed UTF-16 output; the UTF-16 pre-cap bounds work on oversized input. */
function sliceCodePoints(value: string, max: number): string {
  return Array.from(value.slice(0, max * 2))
    .slice(0, max)
    .join("")
    .toWellFormed()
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
    typeof body.updateTitle === "string" && body.updateTitle.trim() !== ""
      ? sliceCodePoints(body.updateTitle, 200)
      : null
  const updateExcerpt =
    typeof body.updateExcerpt === "string" && body.updateExcerpt.trim() !== ""
      ? sliceCodePoints(body.updateExcerpt, 500)
      : null

  let updateId: string | null = null
  if (body.updateId !== undefined && body.updateId !== null && body.updateId !== "") {
    if (typeof body.updateId !== "string" || !isUuid(body.updateId)) return null
    updateId = body.updateId
  }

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
    updateId,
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

  const stalledNextHop = parsed.hop + 1
  if (campErr) {
    console.error("campaign_alerts.continuation_campaign_lookup_failed", {
      campaignId: parsed.campaignId,
      hop: parsed.hop,
      code: campErr.code,
    })
    const retryScheduled = stalledNextHop <= MAX_ALERT_CONTINUATION_HOPS
    if (retryScheduled) {
      after(async () => {
        await dispatchContinuationChecked(
          {
            campaignId: parsed.campaignId,
            kind: parsed.kind,
            eventKey: parsed.eventKey,
            startAfterId: parsed.startAfterId,
            hop: stalledNextHop,
            updateTitle: parsed.updateTitle,
            updateExcerpt: parsed.updateExcerpt,
            updateId: parsed.updateId,
            remainingCampaignIds: parsed.remainingCampaignIds,
            backoffMs: CONTINUATION_THROTTLE_BACKOFF_MS,
          },
          request.nextUrl.origin,
          "continuation_campaign_lookup"
        )
      })
    } else {
      console.error("campaign_alerts.continuation_hop_cap_reached", {
        campaignId: parsed.campaignId,
        hop: parsed.hop,
        nextCursor: parsed.startAfterId,
        remainingCount: parsed.remainingCampaignIds.length,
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

  let resolvedUpdateTitle = parsed.updateTitle
  let resolvedUpdateExcerpt = parsed.updateExcerpt
  let updateRowEligible = true
  if (campaign && parsed.kind === "campaign_update" && !resolvedUpdateTitle && parsed.updateId) {
    const { data: updData, error: updErr } = await db
      .from("campaign_updates")
      .select("title, body, visibility")
      .eq("id", parsed.updateId)
      .eq("campaign_id", parsed.campaignId)
      .abortSignal(AbortSignal.timeout(RPC_TIMEOUT_MS))
      .maybeSingle()
    if (updErr) {
      console.error("campaign_alerts.continuation_update_lookup_failed", {
        campaignId: parsed.campaignId,
        hop: parsed.hop,
        code: updErr.code,
      })
      const retryScheduled = stalledNextHop <= MAX_ALERT_CONTINUATION_HOPS
      if (retryScheduled) {
        after(async () => {
          await dispatchContinuationChecked(
            {
              campaignId: parsed.campaignId,
              kind: parsed.kind,
              eventKey: parsed.eventKey,
              startAfterId: parsed.startAfterId,
              hop: stalledNextHop,
              updateId: parsed.updateId,
              remainingCampaignIds: parsed.remainingCampaignIds,
              backoffMs: CONTINUATION_THROTTLE_BACKOFF_MS,
            },
            request.nextUrl.origin,
            "continuation_update_lookup"
          )
        })
      } else {
        console.error("campaign_alerts.continuation_hop_cap_reached", {
          campaignId: parsed.campaignId,
          hop: parsed.hop,
          nextCursor: parsed.startAfterId,
          remainingCount: parsed.remainingCampaignIds.length,
        })
      }
      return NextResponse.json(
        { error: "update_lookup_failed", hop: parsed.hop, continuationScheduled: retryScheduled },
        { status: 500, headers: NO_STORE_HEADERS }
      )
    }
    const upd = updData as { title?: string; body?: string; visibility?: string } | null
    if (!upd || upd.visibility !== "public") {
      updateRowEligible = false
    } else {
      resolvedUpdateTitle = upd.title ?? null
      resolvedUpdateExcerpt = campaignAlertExcerpt(upd.body)
    }
  }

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
    updateRowEligible &&
    campaign !== null &&
    (parsed.kind === "campaign_launched" ? campaign.status === "live" : isPublicCampaignVisible(campaign))

  if (campaignEligible && campaign) {
    fanout = await fanOutCampaignEmailAlert({
      campaignId: campaign.id,
      campaignSlug: campaign.slug,
      campaignTitle: campaign.title,
      kind: parsed.kind,
      eventKey: parsed.eventKey,
      updateTitle: resolvedUpdateTitle,
      updateExcerpt: resolvedUpdateExcerpt,
      startAfterId: parsed.startAfterId,
      budgetMs: remainingBudgetMs,
      db,
    })
  }

  // Count only consecutive hops that made zero cursor progress, and reset the
  // counter to 1 whenever forward progress is made or handing off to the next campaign.
  const madeCursorProgress = fanout.nextCursor !== null && fanout.nextCursor !== parsed.startAfterId
  const nextSameCampaignHop = madeCursorProgress ? 1 : parsed.hop + 1

  let continuationScheduled = false
  if (isContinuableStopReason(fanout.stoppedReason)) {
    if (nextSameCampaignHop <= MAX_ALERT_CONTINUATION_HOPS) {
      continuationScheduled = true
      after(async () => {
        await dispatchContinuationChecked(
          {
            campaignId: parsed.campaignId,
            kind: parsed.kind,
            eventKey: parsed.eventKey,
            startAfterId: fanout.nextCursor,
            hop: nextSameCampaignHop,
            updateTitle: resolvedUpdateTitle,
            updateExcerpt: resolvedUpdateExcerpt,
            updateId: parsed.updateId,
            remainingCampaignIds: parsed.remainingCampaignIds,
            backoffMs:
              fanout.stoppedReason === "throttled" || fanout.stoppedReason === "transient_error"
                ? CONTINUATION_THROTTLE_BACKOFF_MS
                : 0,
          },
          request.nextUrl.origin,
          "continuation_fanout_resume"
        )
      })
    } else {
      console.error("campaign_alerts.continuation_hop_cap_reached", {
        campaignId: parsed.campaignId,
        hop: parsed.hop,
        nextCursor: fanout.nextCursor,
        remainingCount: parsed.remainingCampaignIds.length,
      })
    }
  } else if (
    (fanout.stoppedReason === "completed" || fanout.stoppedReason === "error") &&
    parsed.remainingCampaignIds.length > 0
  ) {
    // Hand off remaining campaigns with a fresh hop counter (hop: 1) even if the
    // current campaign hit a non-retryable error (never on `held`, where daily quota is exhausted).
    const [nextCampaignId, ...restIds] = parsed.remainingCampaignIds
    continuationScheduled = true
    after(async () => {
      await dispatchContinuationChecked(
        {
          campaignId: nextCampaignId,
          kind: "campaign_launched",
          eventKey: `launch-${nextCampaignId}`,
          startAfterId: null,
          hop: 1,
          remainingCampaignIds: restIds,
        },
        request.nextUrl.origin,
        "continuation_next_campaign"
      )
    })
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
