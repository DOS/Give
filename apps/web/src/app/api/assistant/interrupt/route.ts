import type { NextRequest } from "next/server"

import { ASSISTANT_SESSION_HEADER } from "@/lib/dosclaw-chat/types"
import {
  assistantErrorResponse,
  assistantJsonResponse,
  interruptAssistantSessionRun,
  isSameOriginRequest,
  readBoundedJsonBody,
} from "@/server/dosclaw-chat"

export const dynamic = "force-dynamic"

const MAX_BODY_BYTES = 2 * 1024 // 2 KiB

/**
 * POST /api/assistant/interrupt (DOS/Give#573)
 *
 * Interrupts an active DOS Claw run (or acknowledges no-op for guided sessions)
 * after verifying same-origin, bounded JSON body (<= 2 KiB), and HMAC session
 * actor binding.
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return assistantErrorResponse("forbidden", 403, {
      messageVi: "Yêu cầu không hợp lệ do khác nguồn gốc (origin).",
    })
  }

  const bodyResult = await readBoundedJsonBody(request, MAX_BODY_BYTES)
  if (!bodyResult.ok) {
    return assistantErrorResponse(bodyResult.error, bodyResult.status)
  }

  const sessionToken = bodyResult.data.sessionToken ?? request.headers.get(ASSISTANT_SESSION_HEADER)
  const { runId } = bodyResult.data

  const result = await interruptAssistantSessionRun({
    sessionToken,
    runId,
    headers: request.headers,
  })

  if (!result.ok) {
    return assistantErrorResponse(result.error, result.status, {
      messageVi: result.messageVi,
      retryAfterSeconds: result.retryAfterSeconds,
    })
  }

  return assistantJsonResponse({ ok: true }, 200)
}
