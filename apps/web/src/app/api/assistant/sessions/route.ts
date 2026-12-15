import type { NextRequest } from "next/server"

import { isChatMode } from "@/lib/dosclaw-chat/types"
import { isUuid } from "@/lib/ids"
import { deriveScreeningRateLimitKey } from "@/server/ai-screening/rate-limit"
import {
  assistantErrorResponse,
  assistantJsonResponse,
  checkAssistantPublicSessionRateLimit,
  createAssistantSession,
  isSameOriginRequest,
  readBoundedJsonBody,
} from "@/server/dosclaw-chat"

export const dynamic = "force-dynamic"

const MAX_BODY_BYTES = 4 * 1024 // 4 KiB

/**
 * POST /api/assistant/sessions (DOS/Give#573)
 *
 * Mints a stateless HMAC-SHA256 bound session token for `public`, `organizer`,
 * or `admin` assistant chat, backed by DOS Claw `/v1/apps` or the Guided
 * Vietnamese Fallback Engine when DOS Claw is unconfigured/unavailable.
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    const actorHash = deriveScreeningRateLimitKey("public", { headers: request.headers })
    const originCheckLimit = await checkAssistantPublicSessionRateLimit(actorHash, { includeGlobalCap: false })
    if (!originCheckLimit.allowed && originCheckLimit.scope === "client") {
      return assistantErrorResponse("rate_limited", 429, {
        retryAfterSeconds: originCheckLimit.retryAfterSeconds,
        messageVi:
          "Bạn đã tạo quá nhiều phiên trợ lý trong thời gian ngắn (tối đa 10 phiên mỗi 15 phút). Vui lòng thử lại sau ít phút.",
      })
    }
    return assistantErrorResponse("forbidden", 403, {
      messageVi: "Yêu cầu không hợp lệ do khác nguồn gốc (origin).",
    })
  }

  const bodyResult = await readBoundedJsonBody(request, MAX_BODY_BYTES)
  if (!bodyResult.ok) {
    return assistantErrorResponse(bodyResult.error, bodyResult.status)
  }

  const { mode, campaignId } = bodyResult.data
  if (!isChatMode(mode)) {
    return assistantErrorResponse("invalid_mode", 400, {
      messageVi: "Chế độ trợ lý không hợp lệ.",
    })
  }

  let validatedCampaignId: string | undefined
  if (campaignId !== undefined && campaignId !== null && campaignId !== "") {
    if (!isUuid(campaignId)) {
      return assistantErrorResponse("invalid_campaign_id", 400, {
        messageVi: "Mã chiến dịch không hợp lệ.",
      })
    }
    validatedCampaignId = campaignId
  }

  const result = await createAssistantSession({
    mode,
    campaignId: validatedCampaignId,
    headers: request.headers,
  })

  if (!result.ok) {
    return assistantErrorResponse(result.error, result.status, {
      messageVi: result.messageVi,
      retryAfterSeconds: result.retryAfterSeconds,
    })
  }

  return assistantJsonResponse(result.response, 200)
}
