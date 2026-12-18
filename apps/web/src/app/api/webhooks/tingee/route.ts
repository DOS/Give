import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { metric } from "@vercel/functions"
import { after, NextResponse } from "next/server"

import { dbService } from "@/lib/supabase"
import { resolveTingeeBankBin } from "@/server/channels/tingee/banks"
import { isTingeeConfigured, loadTingeeConfig } from "@/server/channels/tingee/config"
import { parseTingeeLinkMetadata } from "@/server/channels/tingee/links"
import {
  isTingeeBankLinkWebhook,
  isTingeeUrlValidation,
  normalizeAccountToken,
  scrubTingeeWebhookPayload,
} from "@/server/channels/tingee/normalize"
import { tingeeProcessor } from "@/server/channels/tingee/processor"
import {
  findActiveTingeeLinkForWebhook,
  findPendingTingeeLinkByNonce,
  hasActiveOrPendingTingeeLinkForDeleteWebhook,
  hasPendingTingeeLinkForWebhook,
  hasTingeeLinkByMerchantAccountNumberId,
  recordTingeeInboundEvent,
} from "@/server/channels/tingee/rpc"
import {
  consumeInvalidSignatureAuditQuota,
  verifyTingeeWebhookSignature,
  type VerifyTingeeWebhookResult,
} from "@/server/channels/tingee/signature"
import { failureCode, processInboundEvent } from "@/server/inbound"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 30

const SAFE_TX_ID_RE = /^[A-Za-z0-9._:-]{1,160}$/
const SAFE_TX_CODE_RE = /^[A-Za-z0-9._:-]{1,120}$/
const SAFE_ACCT_RE = /^[0-9A-Z]{1,34}$/
const SAFE_LINK_TOKEN_RE = /^[A-Za-z0-9._:-]{1,64}$/
const SAFE_PLAIN_TOKEN_RE = /^[A-Za-z0-9+/=._-]{1,256}$/

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a, "utf8").digest()
  const digestB = createHash("sha256").update(b, "utf8").digest()
  return timingSafeEqual(digestA, digestB)
}

function extractClientIp(request: Request): string {
  const raw = request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? ""
  const firstHop = raw.split(",")[0]?.trim() ?? ""
  return firstHop !== "" ? firstHop.slice(0, 64) : "unknown"
}

function shouldAuditInvalidSignature(
  verification: VerifyTingeeWebhookResult,
  payloadObj: Record<string, unknown> | null,
  request: Request
): boolean {
  if (!payloadObj) return false
  const isHmacFailure =
    verification.reason === "signature_mismatch" || verification.reason === "invalid_signature_format"
  if (!isHmacFailure) return false
  return consumeInvalidSignatureAuditQuota(extractClientIp(request))
}
function jsonNoStore(body: Record<string, unknown>, status: number): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  })
}

type TingeeWebhookEventType = "payment" | "bank_link" | "bank_delete_va" | "url_validation" | "unknown"

type TingeeWebhookOutcome =
  | "accepted"
  | "duplicate"
  | "ignored_foreign"
  | "url_validation"
  | "invalid_signature"
  | "invalid_payload"
  | "payload_too_large"
  | "invalid_length"
  | "unconfigured"
  | "record_error"

function emitWebhookMetrics(startedAt: number, outcome: TingeeWebhookOutcome, eventType: TingeeWebhookEventType): void {
  const rawElapsed = performance.now() - startedAt
  const durationMs = Number.isFinite(rawElapsed) ? Math.max(0, Math.round(rawElapsed * 100) / 100) : 0
  try {
    metric("tingee.webhook.processed", 1, { outcome, event_type: eventType })
    metric("tingee.webhook.duration_ms", durationMs, { outcome })
  } catch {
    // Metrics must never disrupt webhook responses or HTTP status codes.
  }
}

function classifyVerifiedWebhookEventType(payloadObj: Record<string, unknown> | null): TingeeWebhookEventType {
  if (!payloadObj) return "unknown"
  if (isTingeeBankLinkWebhook(payloadObj)) {
    const rawType = String(payloadObj.type ?? "bank-link")
      .trim()
      .toLowerCase()
    return rawType === "bank-delete-va" ? "bank_delete_va" : "bank_link"
  }
  return "payment"
}

interface BoundedBodyOk {
  kind: "ok"
  rawBody: string
  byteLength: number
}

type BoundedBodyRead = BoundedBodyOk | { kind: "too_large" } | { kind: "invalid_length" }

async function readBoundedRawBody(request: Request, maxBytes: number): Promise<BoundedBodyRead> {
  const rawLength = request.headers.get("content-length")
  if (rawLength !== null && rawLength.trim() !== "") {
    const trimmed = rawLength.trim()
    if (!/^\d+$/.test(trimmed)) {
      await request.body?.cancel().catch(() => {})
      return { kind: "invalid_length" }
    }
    const declared = Number(trimmed)
    if (!Number.isSafeInteger(declared) || declared > maxBytes) {
      await request.body?.cancel().catch(() => {})
      return { kind: "too_large" }
    }
  }

  if (!request.body) {
    return { kind: "ok", rawBody: "", byteLength: 0 }
  }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {})
        return { kind: "too_large" }
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  return {
    kind: "ok",
    rawBody: Buffer.concat(chunks, totalBytes).toString("utf8"),
    byteLength: totalBytes,
  }
}

interface DedupeKeyInput {
  signatureValid: boolean
  rawBody: string
  rawBodySha256: string
  timestampHeader: string
  signatureHeader: string
  requestIdHeader: string
  payloadObj: Record<string, unknown> | null
}

function computeDedupeKey(input: DedupeKeyInput): string {
  if (!input.signatureValid) {
    const invalidDigest = sha256Hex(`${input.timestampHeader}:${input.signatureHeader}:${input.rawBody}`)
    return `tingee:invalid:${invalidDigest}`
  }

  const payload = input.payloadObj
  if (isTingeeBankLinkWebhook(payload)) {
    const eventType = String(payload?.type ?? "bank-link")
      .trim()
      .toLowerCase()
    const rawLinkAcctId =
      typeof payload?.merchantAccountNumberId === "number" || typeof payload?.merchantAccountNumberId === "string"
        ? String(payload.merchantAccountNumberId).trim()
        : ""
    const rawStatus =
      typeof payload?.status === "string" && payload.status.trim() !== ""
        ? payload.status.trim().toLowerCase()
        : "unknown"
    if (rawLinkAcctId !== "" && SAFE_LINK_TOKEN_RE.test(rawLinkAcctId) && SAFE_LINK_TOKEN_RE.test(rawStatus)) {
      const discriminator =
        eventType === "bank-delete-va"
          ? input.requestIdHeader.trim() !== ""
            ? input.requestIdHeader.trim()
            : `${input.timestampHeader}:${input.rawBodySha256}`
          : typeof payload?.metadata === "string" && payload.metadata.trim() !== ""
            ? payload.metadata.trim()
            : typeof payload?.vaAccountNumber === "string" && payload.vaAccountNumber.trim() !== ""
              ? payload.vaAccountNumber.trim()
              : input.rawBodySha256
      return `tingee:bank-link:${eventType}:${rawLinkAcctId}:${rawStatus}:${sha256Hex(discriminator).slice(0, 16)}`
    }
    return `tingee:bank-link:sha256:${input.rawBodySha256}`
  }

  const rawTxId = typeof payload?.transactionId === "string" ? payload.transactionId.trim() : ""
  if (rawTxId !== "" && SAFE_TX_ID_RE.test(rawTxId)) {
    return `tingee:tx:${rawTxId}`
  }

  let rawBank: string | null = null
  if (typeof payload?.bankBin === "string" && payload.bankBin.trim() !== "") {
    rawBank = payload.bankBin
  } else if (typeof payload?.bank === "string" && payload.bank.trim() !== "") {
    rawBank = payload.bank
  }

  let rawAcct: string | null = null
  if (typeof payload?.vaAccountNumber === "string" && payload.vaAccountNumber.trim() !== "") {
    rawAcct = payload.vaAccountNumber
  } else if (typeof payload?.accountNumber === "string" && payload.accountNumber.trim() !== "") {
    rawAcct = payload.accountNumber
  }

  const bankBin = resolveTingeeBankBin(rawBank)
  const acct = normalizeAccountToken(rawAcct)
  const txCode = typeof payload?.transactionCode === "string" ? payload.transactionCode.trim() : ""
  if (bankBin && acct && SAFE_ACCT_RE.test(acct) && txCode !== "" && SAFE_TX_CODE_RE.test(txCode)) {
    return `tingee:pay:${bankBin}:${acct}:${txCode}`
  }

  return `tingee:sha256:${input.rawBodySha256}`
}

function buildStoredPayload(
  signatureValid: boolean,
  payloadObj: Record<string, unknown> | null,
  rawBodySha256: string,
  byteLength: number
): Record<string, unknown> {
  if (!signatureValid) {
    return { invalidSignature: true, sha256: rawBodySha256, byteLength }
  }
  if (!payloadObj) {
    return { invalidJson: true, sha256: rawBodySha256, byteLength }
  }
  return scrubTingeeWebhookPayload(payloadObj, { keepClientId: true })
}

function handleUrlValidationChallenge(
  payloadObj: Record<string, unknown>,
  config: ReturnType<typeof loadTingeeConfig>,
  verificationValid: boolean
): { response: NextResponse; outcome: TingeeWebhookOutcome } {
  if (!verificationValid) {
    // Unsigned Tingee Portal 2-key url-validation challenges require BOTH a
    // dedicated TINGEE_WEBHOOK_VERIFY_SECRET (isolated from secretToken and
    // webhookSecret) AND an explicit TINGEE_WEBHOOK_VERIFY_CLIENT_ID.
    if (
      !config.webhookVerifyClientId ||
      config.webhookVerifySecret === config.webhookSecret ||
      config.webhookVerifySecret === config.secretToken
    ) {
      return { response: jsonNoStore({ code: "401", message: "Invalid signature" }, 401), outcome: "unconfigured" }
    }

    const rawPayloadClientId = typeof payloadObj.clientId === "string" ? payloadObj.clientId.trim() : ""
    if (rawPayloadClientId === "" || !timingSafeEqualStrings(rawPayloadClientId, config.webhookVerifyClientId)) {
      return { response: jsonNoStore({ code: "401", message: "Invalid signature" }, 401), outcome: "invalid_signature" }
    }
  }

  if (
    "event" in payloadObj &&
    payloadObj.event !== undefined &&
    payloadObj.event !== null &&
    (typeof payloadObj.event !== "string" || payloadObj.event.trim().toLowerCase() !== "url-validation")
  ) {
    return { response: jsonNoStore({ code: "400", message: "Invalid event" }, 400), outcome: "invalid_payload" }
  }

  if (typeof payloadObj.plainToken !== "string" || !SAFE_PLAIN_TOKEN_RE.test(payloadObj.plainToken)) {
    return { response: jsonNoStore({ code: "400", message: "Invalid plainToken" }, 400), outcome: "invalid_payload" }
  }

  const plainToken = payloadObj.plainToken
  const encryptedToken = createHmac("sha256", config.webhookVerifySecret).update(plainToken, "utf8").digest("hex")
  return { response: jsonNoStore({ plainToken, encryptedToken }, 200), outcome: "url_validation" }
}

export async function POST(request: Request): Promise<NextResponse> {
  const startedAt = performance.now()
  let metricsEmitted = false
  const emitOnce = (outcome: TingeeWebhookOutcome, eventType: TingeeWebhookEventType): void => {
    if (metricsEmitted) return
    metricsEmitted = true
    emitWebhookMetrics(startedAt, outcome, eventType)
  }
  const respond = (
    body: Record<string, unknown>,
    status: number,
    outcome: TingeeWebhookOutcome,
    eventType: TingeeWebhookEventType
  ): NextResponse => {
    emitOnce(outcome, eventType)
    return jsonNoStore(body, status)
  }

  let currentEventType: TingeeWebhookEventType = "unknown"
  try {
    if (!isTingeeConfigured()) {
      return respond({ code: "503", message: "Service Unavailable" }, 503, "unconfigured", "unknown")
    }

    const config = loadTingeeConfig()
    const bodyRead = await readBoundedRawBody(request, config.webhookMaxBodyBytes)
    if (bodyRead.kind === "too_large") {
      return respond({ code: "413", message: "Payload Too Large" }, 413, "payload_too_large", "unknown")
    }
    if (bodyRead.kind === "invalid_length") {
      return respond({ code: "400", message: "Invalid Content-Length" }, 400, "invalid_length", "unknown")
    }

    const { rawBody, byteLength } = bodyRead
    let payloadObj: Record<string, unknown> | null = null
    if (rawBody.trim() !== "") {
      try {
        const parsed: unknown = JSON.parse(rawBody)
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          payloadObj = parsed as Record<string, unknown>
        }
      } catch {
        payloadObj = null
      }
    }

    const signatureHeader = request.headers.get("x-signature")
    const timestampHeader = request.headers.get("x-request-timestamp")
    const verification = verifyTingeeWebhookSignature({
      rawBody,
      signatureHeader,
      timestampHeader,
      clientIdHeader: request.headers.get("x-client-id"),
      payloadClientId: payloadObj?.clientId,
      expectedClientId: config.clientId,
      webhookSecret: config.webhookSecret,
    })

    const webhookTypeHeader = request.headers.get("webhook-type")?.trim().toLowerCase() ?? ""
    const hasSignatureHeader = (signatureHeader ?? "").trim() !== ""
    const isUrlValidation = isTingeeUrlValidation(request.headers, payloadObj ?? undefined)
    if (
      payloadObj &&
      "plainToken" in payloadObj &&
      ((isUrlValidation && verification.valid) || (webhookTypeHeader === "url-validation" && !hasSignatureHeader))
    ) {
      const challenge = handleUrlValidationChallenge(payloadObj, config, verification.valid)
      emitOnce(challenge.outcome, "url_validation")
      return challenge.response
    }

    if (isUrlValidation && verification.valid) {
      return respond({ code: "00", message: "Success" }, 200, "url_validation", "url_validation")
    }

    if (!verification.valid && !shouldAuditInvalidSignature(verification, payloadObj, request)) {
      return respond({ code: "401", message: "Invalid signature" }, 401, "invalid_signature", "unknown")
    }

    const metricEventType: TingeeWebhookEventType = verification.valid
      ? classifyVerifiedWebhookEventType(payloadObj)
      : "unknown"
    currentEventType = metricEventType

    const rawBodySha256 = sha256Hex(rawBody)
    const requestIdHeader = request.headers.get("x-request-id") ?? ""
    const dedupeKey = computeDedupeKey({
      signatureValid: verification.valid,
      rawBody,
      rawBodySha256,
      timestampHeader: timestampHeader ?? "",
      signatureHeader: signatureHeader ?? "",
      requestIdHeader,
      payloadObj,
    })
    const storedPayload = buildStoredPayload(verification.valid, payloadObj, rawBodySha256, byteLength)

    const service = dbService()

    // Multi-tenant pre-insert allowlist (DOS/Give#862): a shared Tingee Master
    // Merchant forwards signed webhooks for every sub-merchant under the same
    // clientId/secret. Drop events that do not belong to any Give `tingee_links`
    // row BEFORE touching `give.inbound_events` so foreign-product traffic and
    // unlinked organizer bank activity never leak into Give or spam /admin/inbound.
    // Transient DB lookup errors fail open to durable recording so live donations
    // are never lost.
    if (verification.valid && payloadObj) {
      const rawBank =
        typeof payloadObj.bankBin === "string" && payloadObj.bankBin.trim() !== ""
          ? payloadObj.bankBin
          : typeof payloadObj.bank === "string" && payloadObj.bank.trim() !== ""
            ? payloadObj.bank
            : null
      const resolvedBankBin = resolveTingeeBankBin(rawBank)
      const vaAccountNumber = typeof payloadObj.vaAccountNumber === "string" ? payloadObj.vaAccountNumber : null
      const accountNumber = typeof payloadObj.accountNumber === "string" ? payloadObj.accountNumber : null

      if (isTingeeBankLinkWebhook(payloadObj)) {
        const eventType = String(payloadObj.type ?? "bank-link")
          .trim()
          .toLowerCase()
        const merchantAccountNumberId =
          typeof payloadObj.merchantAccountNumberId === "number" && Number.isFinite(payloadObj.merchantAccountNumberId)
            ? String(payloadObj.merchantAccountNumberId)
            : typeof payloadObj.merchantAccountNumberId === "string"
              ? payloadObj.merchantAccountNumberId.trim()
              : ""

        if (eventType === "bank-delete-va") {
          try {
            const matchesLiveLink = await hasActiveOrPendingTingeeLinkForDeleteWebhook(service, {
              merchantAccountNumberId,
              bankBin: resolvedBankBin,
              vaAccountNumber,
              accountNumber,
            })
            if (!matchesLiveLink) {
              return respond({ code: "00", message: "Success" }, 200, "ignored_foreign", metricEventType)
            }
          } catch {
            // Fail open to durable recording on transient lookup error.
          }
        } else {
          const rawMetadata = typeof payloadObj.metadata === "string" ? payloadObj.metadata.trim() : ""
          if (!rawMetadata.startsWith("give:v1:")) {
            const { sessionNonce } = parseTingeeLinkMetadata(rawMetadata)
            if (!sessionNonce && merchantAccountNumberId === "") {
              return respond({ code: "00", message: "Success" }, 200, "ignored_foreign", metricEventType)
            }
            try {
              let knownLink = false
              if (sessionNonce) {
                knownLink = (await findPendingTingeeLinkByNonce(service, sessionNonce)) !== null
              }
              if (!knownLink && merchantAccountNumberId !== "") {
                knownLink = await hasTingeeLinkByMerchantAccountNumberId(service, merchantAccountNumberId)
              }
              if (!knownLink) {
                return respond({ code: "00", message: "Success" }, 200, "ignored_foreign", metricEventType)
              }
            } catch {
              // Fail open to durable recording on transient lookup error.
            }
          }
        }
      } else if (vaAccountNumber || accountNumber) {
        try {
          const lookupQuery = {
            bankBin: resolvedBankBin,
            vaAccountNumber,
            accountNumber,
          }
          const activeLookup = await findActiveTingeeLinkForWebhook(service, lookupQuery)
          if (activeLookup.kind === "none") {
            const hasPending = await hasPendingTingeeLinkForWebhook(service, lookupQuery)
            if (!hasPending) {
              return respond({ code: "00", message: "Success" }, 200, "ignored_foreign", metricEventType)
            }
          }
        } catch {
          // Fail open to durable recording on transient lookup error so active donations are never lost.
        }
      }
    }

    let recorded
    try {
      recorded = await recordTingeeInboundEvent(service, {
        dedupeKey,
        signatureValid: verification.valid,
        payload: storedPayload,
      })
    } catch (error) {
      console.error("tingee webhook record_inbound_event failed", failureCode(error))
      return respond({ code: "500", message: "Internal Server Error" }, 500, "record_error", metricEventType)
    }

    if (!verification.valid) {
      return respond({ code: "401", message: "Invalid signature" }, 401, "invalid_signature", "unknown")
    }

    if (recorded.processedAt === null) {
      const receivedAt = new Date().toISOString()
      after(async () => {
        try {
          await processInboundEvent(
            service,
            {
              id: recorded.inboundEventId,
              channel: "tingee",
              dedupe_key: dedupeKey,
              received_at: receivedAt,
              payload: storedPayload,
            },
            tingeeProcessor
          )
        } catch (error) {
          console.error("tingee webhook inline processing failed", recorded.inboundEventId, failureCode(error))
        }
      })
    }

    return respond(
      { code: "00", message: "Success" },
      200,
      recorded.processedAt === null ? "accepted" : "duplicate",
      metricEventType
    )
  } catch (error) {
    emitOnce("record_error", currentEventType)
    throw error
  }
}
