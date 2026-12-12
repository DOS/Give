import "server-only"

import { NextResponse, type NextRequest } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"

export const ASSISTANT_JSON_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
}

export const ASSISTANT_SSE_HEADERS: Readonly<Record<string, string>> = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Accel-Buffering": "no",
}

function allowedOrigins(request: NextRequest): Set<string> {
  const origins = new Set<string>()
  if (request.nextUrl.origin && request.nextUrl.origin !== "null") {
    origins.add(request.nextUrl.origin)
  }
  const configured = siteOrigin()
  if (configured) origins.add(configured)
  return origins
}

/**
 * Verifies that a mutating browser request originates from the same origin,
 * matching Give's existing `/api/analytics/event` CSRF defense.
 */
export function isSameOriginRequest(request: NextRequest): boolean {
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase()
  if (fetchSite && fetchSite !== "same-origin") return false

  const allowed = allowedOrigins(request)
  if (allowed.size === 0) return false

  const originHeader = request.headers.get("origin")?.trim()
  if (originHeader) {
    if (originHeader === "null") return false
    try {
      return allowed.has(new URL(originHeader).origin)
    } catch {
      return false
    }
  }

  const refererHeader = request.headers.get("referer")?.trim()
  if (!refererHeader) return false
  try {
    return allowed.has(new URL(refererHeader).origin)
  } catch {
    return false
  }
}

export type BoundedJsonBodyResult =
  { ok: true; data: Record<string, unknown> } | { ok: false; status: 400 | 413 | 415; error: string }

/**
 * Reads and parses a JSON object body with strict `application/json` content
 * type checking and a hard streaming byte cap to prevent memory exhaustion.
 */
export async function readBoundedJsonBody(request: NextRequest, maxBytes: number): Promise<BoundedJsonBodyResult> {
  const mediaType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? ""
  if (mediaType !== "application/json") {
    return { ok: false, status: 415, error: "unsupported_media_type" }
  }

  const contentLengthHeader = request.headers.get("content-length")?.trim()
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader)
    if (!Number.isFinite(declared) || declared < 0) {
      return { ok: false, status: 400, error: "invalid_body" }
    }
    if (declared > maxBytes) {
      return { ok: false, status: 413, error: "payload_too_large" }
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: "invalid_body" }
  }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {})
        return { ok: false, status: 413, error: "payload_too_large" }
      }
      chunks.push(value)
    }
  } catch {
    return { ok: false, status: 400, error: "invalid_body" }
  } finally {
    reader.releaseLock()
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, error: "invalid_body" }
  }

  const combined = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder("utf-8").decode(combined))
  } catch {
    return { ok: false, status: 400, error: "invalid_json" }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: "invalid_payload" }
  }

  return { ok: true, data: parsed as Record<string, unknown> }
}

export function assistantJsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...ASSISTANT_JSON_HEADERS, ...extraHeaders },
  })
}

export function assistantErrorResponse(
  error: string,
  status: number,
  options?: { messageVi?: string; retryAfterSeconds?: number }
): NextResponse {
  const extraHeaders: Record<string, string> = {}
  if (options?.retryAfterSeconds !== undefined) {
    extraHeaders["Retry-After"] = String(Math.max(1, Math.ceil(options.retryAfterSeconds)))
  }
  return assistantJsonResponse(
    {
      error,
      ...(options?.messageVi ? { messageVi: options.messageVi } : {}),
      ...(options?.retryAfterSeconds !== undefined ? { retryAfterSeconds: options.retryAfterSeconds } : {}),
    },
    status,
    extraHeaders
  )
}
