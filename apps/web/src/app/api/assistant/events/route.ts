import type { NextRequest } from "next/server"

import { ASSISTANT_SESSION_HEADER } from "@/lib/dosclaw-chat/types"
import { assistantErrorResponse, assistantJsonResponse, listAssistantSessionEvents } from "@/server/dosclaw-chat"

export const dynamic = "force-dynamic"

/**
 * GET /api/assistant/events (DOS/Give#573)
 *
 * Reads the HMAC-bound session token strictly from the
 * `X-Give-Assistant-Session` request header (NEVER query parameters, preventing
 * token leaks in URL logs or referrers) and returns sanitized conversation history.
 */
export async function GET(request: NextRequest) {
  const sessionToken = request.headers.get(ASSISTANT_SESSION_HEADER)
  if (!sessionToken) {
    return assistantErrorResponse("invalid_session_token", 401, {
      messageVi: "Thiếu mã phiên trò chuyện trong tiêu đề X-Give-Assistant-Session.",
    })
  }

  const result = await listAssistantSessionEvents({
    sessionToken,
    headers: request.headers,
  })

  if (!result.ok) {
    return assistantErrorResponse(result.error, result.status, {
      messageVi: result.messageVi,
      retryAfterSeconds: result.retryAfterSeconds,
    })
  }

  return assistantJsonResponse({
    provider: result.provider,
    messages: result.messages,
  })
}
