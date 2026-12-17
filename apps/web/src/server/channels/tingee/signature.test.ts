import { describe, expect, it } from "vitest"

import {
  computeTingeeSignature,
  formatTingeeDateTimeUtc7,
  formatTingeeTimestamp,
  parseTingeeTimestamp,
  signTingeeRequest,
  verifyTingeeWebhookSignature,
} from "./signature"

const SECRET = "tingee-test-secret-token-0123456789abcdef"
const CLIENT_ID = "tingee-master-client-01"
const FIXED_NOW = new Date("2026-12-17T03:00:00.456Z") // 2026-12-17 10:00:00.456 UTC+7
const FIXED_TS = "20261217100000456"

describe("Tingee timestamp helpers", () => {
  it("formats instants in Asia/Ho_Chi_Minh (UTC+7) as 17-digit and 14-digit strings", () => {
    expect(formatTingeeTimestamp(FIXED_NOW)).toBe(FIXED_TS)
    expect(formatTingeeDateTimeUtc7(FIXED_NOW)).toBe("20261217100000")
  })

  it("parses valid UTC+7 17-digit, 14-digit, ISO-8601, and epoch timestamps", () => {
    expect(parseTingeeTimestamp(FIXED_TS)?.toISOString()).toBe("2026-12-17T03:00:00.456Z")
    expect(parseTingeeTimestamp("20261217100000")?.toISOString()).toBe("2026-12-17T03:00:00.000Z")
    expect(parseTingeeTimestamp("2026-12-17T10:00:00+07:00")?.toISOString()).toBe("2026-12-17T03:00:00.000Z")
    expect(parseTingeeTimestamp(String(FIXED_NOW.getTime()))?.toISOString()).toBe(FIXED_NOW.toISOString())
  })

  it("rejects impossible calendar dates and malformed timestamps", () => {
    expect(parseTingeeTimestamp("20260230100000000")).toBeNull()
    expect(parseTingeeTimestamp("20261301100000000")).toBeNull()
    expect(parseTingeeTimestamp("20261217250000000")).toBeNull()
    expect(parseTingeeTimestamp("not-a-timestamp")).toBeNull()
    expect(parseTingeeTimestamp("")).toBeNull()
  })
})

describe("signTingeeRequest & verifyTingeeWebhookSignature", () => {
  const payload = {
    clientId: CLIENT_ID,
    transactionCode: "FT26296081245731",
    amount: 500000,
    content: "UNG HO GV2468AC",
    bank: "ACB",
    accountNumber: "16888899",
    transactionDate: "20261217100000",
    type: "credit",
  }

  it("signs outbound JSON byte-for-byte and verifies exact rawBody signatures", () => {
    const signed = signTingeeRequest({
      secretToken: SECRET,
      clientId: CLIENT_ID,
      body: payload,
      now: () => FIXED_NOW,
    })

    expect(signed.timestamp).toBe(FIXED_TS)
    expect(signed.headers["x-client-id"]).toBe(CLIENT_ID)
    expect(signed.headers["x-request-timestamp"]).toBe(FIXED_TS)
    expect(signed.headers["x-signature"]).toMatch(/^[0-9a-f]{128}$/)

    const verified = verifyTingeeWebhookSignature({
      rawBody: signed.bodyString,
      signatureHeader: signed.signature,
      timestampHeader: signed.timestamp,
      clientIdHeader: CLIENT_ID,
      payloadClientId: payload.clientId,
      expectedClientId: CLIENT_ID,
      webhookSecret: SECRET,
      now: () => FIXED_NOW,
    })

    expect(verified).toEqual({
      valid: true,
      matchedCanonicalFallback: false,
    })
  })

  it("accepts Tingee SDK canonical JSON re-serialization fallback when whitespace differs", () => {
    const canonical = JSON.stringify(payload)
    const prettyRawBody = JSON.stringify(payload, null, 2)
    const signatureOverCanonical = computeTingeeSignature(SECRET, FIXED_TS, canonical)

    const verified = verifyTingeeWebhookSignature({
      rawBody: prettyRawBody,
      signatureHeader: signatureOverCanonical,
      timestampHeader: FIXED_TS,
      clientIdHeader: CLIENT_ID,
      payloadClientId: payload.clientId,
      expectedClientId: CLIENT_ID,
      webhookSecret: SECRET,
      now: () => FIXED_NOW,
    })

    expect(verified).toEqual({
      valid: true,
      matchedCanonicalFallback: true,
    })
  })

  it("rejects forged signatures, malformed hex digests, and tampered amounts", () => {
    const rawBody = JSON.stringify(payload)
    const validSignature = computeTingeeSignature(SECRET, FIXED_TS, rawBody)
    const tamperedBody = JSON.stringify({ ...payload, amount: 50000000 })

    expect(
      verifyTingeeWebhookSignature({
        rawBody: tamperedBody,
        signatureHeader: validSignature,
        timestampHeader: FIXED_TS,
        clientIdHeader: CLIENT_ID,
        payloadClientId: payload.clientId,
        expectedClientId: CLIENT_ID,
        webhookSecret: SECRET,
        now: () => FIXED_NOW,
      })
    ).toEqual({ valid: false, reason: "signature_mismatch" })

    const flippedBit = `${validSignature.slice(0, -1)}${validSignature.endsWith("0") ? "1" : "0"}`
    expect(
      verifyTingeeWebhookSignature({
        rawBody,
        signatureHeader: flippedBit,
        timestampHeader: FIXED_TS,
        clientIdHeader: CLIENT_ID,
        expectedClientId: CLIENT_ID,
        webhookSecret: SECRET,
        now: () => FIXED_NOW,
      })
    ).toEqual({ valid: false, reason: "signature_mismatch" })

    expect(
      verifyTingeeWebhookSignature({
        rawBody,
        signatureHeader: "deadbeef",
        timestampHeader: FIXED_TS,
        clientIdHeader: CLIENT_ID,
        expectedClientId: CLIENT_ID,
        webhookSecret: SECRET,
        now: () => FIXED_NOW,
      })
    ).toEqual({ valid: false, reason: "invalid_signature_format" })
  })

  it("rejects expired and far-future timestamps outside the ±10 minute replay window", () => {
    const rawBody = JSON.stringify(payload)
    const oldDate = new Date(FIXED_NOW.getTime() - 10 * 60 * 1000 - 1)
    const oldTs = formatTingeeTimestamp(oldDate)
    const oldSig = computeTingeeSignature(SECRET, oldTs, rawBody)

    expect(
      verifyTingeeWebhookSignature({
        rawBody,
        signatureHeader: oldSig,
        timestampHeader: oldTs,
        clientIdHeader: CLIENT_ID,
        expectedClientId: CLIENT_ID,
        webhookSecret: SECRET,
        now: () => FIXED_NOW,
      })
    ).toEqual({ valid: false, reason: "timestamp_out_of_range" })

    const futureDate = new Date(FIXED_NOW.getTime() + 10 * 60 * 1000 + 1)
    const futureTs = formatTingeeTimestamp(futureDate)
    const futureSig = computeTingeeSignature(SECRET, futureTs, rawBody)

    expect(
      verifyTingeeWebhookSignature({
        rawBody,
        signatureHeader: futureSig,
        timestampHeader: futureTs,
        clientIdHeader: CLIENT_ID,
        expectedClientId: CLIENT_ID,
        webhookSecret: SECRET,
        now: () => FIXED_NOW,
      })
    ).toEqual({ valid: false, reason: "timestamp_out_of_range" })
  })

  it("rejects wrong or missing x-client-id headers and mismatched payload clientId", () => {
    const rawBody = JSON.stringify(payload)
    const sig = computeTingeeSignature(SECRET, FIXED_TS, rawBody)

    expect(
      verifyTingeeWebhookSignature({
        rawBody,
        signatureHeader: sig,
        timestampHeader: FIXED_TS,
        clientIdHeader: "other-client",
        expectedClientId: CLIENT_ID,
        webhookSecret: SECRET,
        now: () => FIXED_NOW,
      })
    ).toEqual({ valid: false, reason: "client_id_mismatch" })

    expect(
      verifyTingeeWebhookSignature({
        rawBody,
        signatureHeader: sig,
        timestampHeader: FIXED_TS,
        clientIdHeader: "",
        expectedClientId: CLIENT_ID,
        webhookSecret: SECRET,
        now: () => FIXED_NOW,
      })
    ).toEqual({ valid: false, reason: "client_id_mismatch" })

    expect(
      verifyTingeeWebhookSignature({
        rawBody,
        signatureHeader: sig,
        timestampHeader: FIXED_TS,
        clientIdHeader: CLIENT_ID,
        payloadClientId: "spoofed-body-client",
        expectedClientId: CLIENT_ID,
        webhookSecret: SECRET,
        now: () => FIXED_NOW,
      })
    ).toEqual({ valid: false, reason: "payload_client_id_mismatch" })
  })
})
