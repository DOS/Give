import "server-only"

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"

import { isChatMode, type ChatMode, type ChatProvider, type OrganizerChatScope } from "@/lib/dosclaw-chat/types"
import { isUuid } from "@/lib/ids"

export const ASSISTANT_SESSION_TOKEN_PREFIX = "give_dc_"
export const ASSISTANT_SESSION_TTL_SECONDS = 12 * 60 * 60 // 12 hours
export const ASSISTANT_SESSION_MAX_TOKEN_LENGTH = 4_096

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/
const SID_RE = /^[A-Za-z0-9._:-]{4,160}$/
const CLOCK_SKEW_SECONDS = 60

// Process-scoped CSPRNG fallback when no session secret env var is set.
// Rotates on cold start and is never persisted or logged.
const EPHEMERAL_SESSION_SECRET = randomBytes(32)

export interface AssistantSessionClaims {
  sid: string
  mode: ChatMode
  actorHash: string
  provider: ChatProvider
  campaignId?: string
  scope?: OrganizerChatScope
  iat: number
  exp: number
}

export interface SignAssistantSessionInput {
  sid: string
  mode: ChatMode
  actorHash: string
  provider: ChatProvider
  campaignId?: string
  scope?: OrganizerChatScope
}

export interface AssistantSessionTokenOptions {
  secretOverride?: string
  env?: Readonly<Record<string, string | undefined>>
  nowMs?: number
  ttlSeconds?: number
}

export interface VerifyAssistantSessionExpectation {
  actorHash: string
  mode?: ChatMode
}

function resolveSessionSecret(options: AssistantSessionTokenOptions = {}): string | Buffer {
  const env = options.env ?? process.env
  const configured =
    options.secretOverride?.trim() ||
    env.GIVE_ASSISTANT_SESSION_SECRET?.trim() ||
    env.DOSCLAW_SESSION_SECRET?.trim() ||
    env.SESSION_SECRET?.trim()
  return configured ? configured : EPHEMERAL_SESSION_SECRET
}

function computeSignature(payloadB64: string, secret: string | Buffer): Buffer {
  return createHmac("sha256", secret).update(`give_dc_v1:${payloadB64}`).digest()
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8")
  const bufB = Buffer.from(b, "utf8")
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isChatProvider(value: unknown): value is ChatProvider {
  return value === "dosclaw" || value === "guided"
}

function isOrganizerScope(value: unknown): value is OrganizerChatScope {
  return value === "owner" || value === "content_only"
}

/**
 * Signs an opaque stateless HMAC-SHA256 assistant session token of the form:
 * `give_dc_<base64url(payload)>.<base64url(hmac)>` with a default 12-hour TTL.
 */
export function signAssistantSessionToken(
  input: SignAssistantSessionInput,
  options: AssistantSessionTokenOptions = {}
): string {
  const sid = input.sid.trim()
  const actorHash = input.actorHash.trim()
  if (!SID_RE.test(sid)) {
    throw new Error("Invalid assistant session sid")
  }
  if (!actorHash || actorHash.length > 256) {
    throw new Error("Invalid assistant session actorHash")
  }
  if (!isChatMode(input.mode)) {
    throw new Error("Invalid assistant session mode")
  }
  if (!isChatProvider(input.provider)) {
    throw new Error("Invalid assistant session provider")
  }
  if (input.campaignId !== undefined && !isUuid(input.campaignId)) {
    throw new Error("Invalid assistant session campaignId")
  }
  if (input.scope !== undefined && !isOrganizerScope(input.scope)) {
    throw new Error("Invalid assistant session scope")
  }

  const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000)
  const ttlSeconds = Math.max(1, Math.trunc(options.ttlSeconds ?? ASSISTANT_SESSION_TTL_SECONDS))
  const claims: AssistantSessionClaims = {
    sid,
    mode: input.mode,
    actorHash,
    provider: input.provider,
    ...(input.campaignId ? { campaignId: input.campaignId } : {}),
    ...(input.scope ? { scope: input.scope } : {}),
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  }

  const payloadB64 = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url")
  const secret = resolveSessionSecret(options)
  const sigB64 = computeSignature(payloadB64, secret).toString("base64url")
  return `${ASSISTANT_SESSION_TOKEN_PREFIX}${payloadB64}.${sigB64}`
}

/**
 * Cryptographically verifies the token's HMAC-SHA256 signature (constant-time)
 * and expiry window, returning the validated claims or `null` (fail-closed).
 * Callers MUST still verify actor binding via `verifyAssistantSessionToken` or
 * `matchesAssistantActorHash`.
 */
export function verifyAssistantSessionTokenSignature(
  token: unknown,
  options: AssistantSessionTokenOptions = {}
): AssistantSessionClaims | null {
  if (typeof token !== "string") return null
  const trimmed = token.trim()
  if (
    !trimmed ||
    trimmed.length > ASSISTANT_SESSION_MAX_TOKEN_LENGTH ||
    !trimmed.startsWith(ASSISTANT_SESSION_TOKEN_PREFIX)
  ) {
    return null
  }

  const body = trimmed.slice(ASSISTANT_SESSION_TOKEN_PREFIX.length)
  const dotIdx = body.indexOf(".")
  if (dotIdx <= 0 || dotIdx !== body.lastIndexOf(".")) {
    return null
  }

  const payloadB64 = body.slice(0, dotIdx)
  const sigB64 = body.slice(dotIdx + 1)
  if (!payloadB64 || !sigB64 || !BASE64URL_RE.test(payloadB64) || !BASE64URL_RE.test(sigB64)) {
    return null
  }

  const secret = resolveSessionSecret(options)
  const expectedSig = computeSignature(payloadB64, secret)
  let providedSig: Buffer
  try {
    providedSig = Buffer.from(sigB64, "base64url")
  } catch {
    return null
  }

  if (providedSig.length !== expectedSig.length || !timingSafeEqual(providedSig, expectedSig)) {
    return null
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"))
  } catch {
    return null
  }

  if (!isRecord(parsed)) return null

  const { sid, mode, actorHash, provider, campaignId, scope, iat, exp } = parsed
  if (typeof sid !== "string" || !SID_RE.test(sid)) return null
  if (!isChatMode(mode)) return null
  if (typeof actorHash !== "string" || !actorHash || actorHash.length > 256) return null
  if (!isChatProvider(provider)) return null
  if (campaignId !== undefined && !isUuid(campaignId)) return null
  if (scope !== undefined && !isOrganizerScope(scope)) return null
  if (typeof iat !== "number" || !Number.isInteger(iat) || iat <= 0) return null
  if (typeof exp !== "number" || !Number.isInteger(exp) || exp <= iat) return null

  const nowSeconds = Math.floor((options.nowMs ?? Date.now()) / 1000)
  if (nowSeconds >= exp) return null
  if (iat > nowSeconds + CLOCK_SKEW_SECONDS) return null

  return {
    sid,
    mode,
    actorHash,
    provider,
    ...(typeof campaignId === "string" ? { campaignId } : {}),
    ...(scope ? { scope } : {}),
    iat,
    exp,
  }
}

/**
 * Constant-time actorHash comparison helper.
 */
export function matchesAssistantActorHash(claimsActorHash: string, callerActorHash: string): boolean {
  if (!claimsActorHash || !callerActorHash) return false
  return safeEqualStrings(claimsActorHash, callerActorHash)
}

/**
 * Verifies the token's HMAC-SHA256 signature, expiry, `actorHash` binding
 * (constant-time), and optional `mode` binding. Fails closed with `null` on
 * any mismatch or tampering.
 */
export function verifyAssistantSessionToken(
  token: unknown,
  expected: VerifyAssistantSessionExpectation,
  options: AssistantSessionTokenOptions = {}
): AssistantSessionClaims | null {
  const claims = verifyAssistantSessionTokenSignature(token, options)
  if (!claims) return null
  if (!matchesAssistantActorHash(claims.actorHash, expected.actorHash)) return null
  if (expected.mode !== undefined && claims.mode !== expected.mode) return null
  return claims
}
