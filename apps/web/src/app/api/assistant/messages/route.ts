import type { NextRequest } from "next/server"

import { isChatMode, type ChatMode, type ChatStreamEvent } from "@/lib/dosclaw-chat/types"
import { deriveScreeningRateLimitKey } from "@/server/ai-screening/rate-limit"
import {
  ASSISTANT_SSE_HEADERS,
  assistantErrorResponse,
  checkAssistantRateLimit,
  executeAssistantTurnStream,
  isSameOriginRequest,
  prepareAssistantTurn,
  readBoundedJsonBody,
} from "@/server/dosclaw-chat"

export const dynamic = "force-dynamic"
export const maxDuration = 90

const MAX_BODY_BYTES = 16 * 1024 // 16 KiB

function encodeSseFrame(event: ChatStreamEvent): Uint8Array {
  return new TextEncoder().encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
}

/**
 * POST /api/assistant/messages (DOS/Give#573)
 *
 * Validates same-origin, bounded JSON body (<= 16 KiB), HMAC session binding
 * (actorHash + mode), and per-mode sliding-window rate limits, then streams
 * real SSE (`text/event-stream`) frames from DOS Claw or the Guided Vietnamese
 * Fallback Engine.
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    const actorHash = deriveScreeningRateLimitKey("public", { headers: request.headers })
    const originCheckLimit = await checkAssistantRateLimit("public", actorHash, { includeGlobalCap: false })
    if (!originCheckLimit.allowed && originCheckLimit.scope === "client") {
      return assistantErrorResponse("rate_limited", 429, {
        retryAfterSeconds: originCheckLimit.retryAfterSeconds,
        messageVi: "Bạn đã gửi quá nhiều câu hỏi trong thời gian ngắn. Vui lòng thử lại sau ít phút.",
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

  const { sessionToken, text, mode, idempotencyKey } = bodyResult.data

  let validatedMode: ChatMode | undefined
  if (mode !== undefined && mode !== null) {
    if (!isChatMode(mode)) {
      return assistantErrorResponse("invalid_mode", 400, {
        messageVi: "Chế độ trợ lý không hợp lệ.",
      })
    }
    validatedMode = mode
  }

  const headerIdempotencyKey = request.headers.get("idempotency-key")?.trim()
  let resolvedIdempotencyKey: string | undefined
  if (headerIdempotencyKey) {
    resolvedIdempotencyKey = headerIdempotencyKey
  } else if (idempotencyKey !== undefined && idempotencyKey !== null) {
    if (typeof idempotencyKey !== "string") {
      return assistantErrorResponse("invalid_idempotency_key", 400, {
        messageVi: "Khóa chống trùng lặp (Idempotency-Key) không hợp lệ.",
      })
    }
    resolvedIdempotencyKey = idempotencyKey
  }

  const prepared = await prepareAssistantTurn({
    sessionToken,
    text,
    mode: validatedMode,
    idempotencyKey: resolvedIdempotencyKey,
    headers: request.headers,
  })

  if (!prepared.ok) {
    return assistantErrorResponse(prepared.error, prepared.status, {
      messageVi: prepared.messageVi,
      retryAfterSeconds: prepared.retryAfterSeconds,
    })
  }

  const abortController = new AbortController()
  const onRequestAbort = () => {
    abortController.abort(request.signal.reason)
  }
  if (request.signal.aborted) {
    abortController.abort(request.signal.reason)
  } else {
    request.signal.addEventListener("abort", onRequestAbort, { once: true })
  }

  let closed = false
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enqueueEvent = (event: ChatStreamEvent) => {
        if (closed || abortController.signal.aborted) return
        try {
          controller.enqueue(encodeSseFrame(event))
        } catch {
          closed = true
          abortController.abort()
        }
      }

      try {
        await executeAssistantTurnStream(prepared.turn, {
          signal: abortController.signal,
          onEvent: enqueueEvent,
        })
      } catch {
        enqueueEvent({
          type: "session.error",
          code: "stream_error",
          messageVi: "Không thể hoàn tất phản hồi lúc này. Vui lòng thử lại sau giây lát.",
        })
      } finally {
        request.signal.removeEventListener("abort", onRequestAbort)
        if (!closed) {
          closed = true
          try {
            controller.close()
          } catch {
            // Stream already closed or errored by consumer disconnect.
          }
        }
      }
    },
    cancel() {
      closed = true
      request.signal.removeEventListener("abort", onRequestAbort)
      abortController.abort()
    },
  })

  return new Response(stream, {
    status: 200,
    headers: ASSISTANT_SSE_HEADERS,
  })
}
