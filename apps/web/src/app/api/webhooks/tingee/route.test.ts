import { createHmac } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  computeTingeeSignature,
  formatTingeeTimestamp,
  MAX_INVALID_SIG_AUDITS_PER_IP,
  resetInvalidSignatureAuditQuota,
} from "@/server/channels/tingee/signature"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const afterTasks = vi.hoisted(() => [] as Array<() => Promise<unknown> | unknown>)
const metricMock = vi.hoisted(() => vi.fn<(name: string, value: number, tags?: Record<string, string>) => void>())

const state = vi.hoisted(() => ({
  handler: (() => ({ data: null })) as Handler,
  calls: [] as Call[],
}))

vi.mock("@vercel/functions", () => ({
  metric: (...args: [string, number, Record<string, string>?]) => metricMock(...args),
}))

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>()
  return {
    ...actual,
    after: vi.fn((task: () => Promise<unknown> | unknown) => {
      afterTasks.push(task)
    }),
  }
})

vi.mock("@/lib/supabase", () => ({
  dbService: () => fakeDb((call) => state.handler(call), state.calls),
}))

const { maxDuration, POST } = await import("./route")

const CLIENT_ID = "tingee-master-client-01"
const SECRET = "tingee-webhook-secret-0123456789abcdef"
const EVENT_ID = "11111111-1111-4111-8111-111111111111"

function signedHeaders(rawBody: string, extraHeaders: Record<string, string> = {}): Record<string, string> {
  const timestamp = formatTingeeTimestamp(new Date())
  const signature = computeTingeeSignature(SECRET, timestamp, rawBody)
  return {
    "content-type": "application/json",
    "x-client-id": CLIENT_ID,
    "x-request-timestamp": timestamp,
    "x-signature": signature,
    ...extraHeaders,
  }
}

const DEFAULT_ACTIVE_LINK_ROW: Record<string, unknown> = {
  id: "33333333-3333-4333-8333-333333333301",
  receiving_account_id: "44444444-4444-4444-8444-444444444401",
  tingee_merchant_id: "1042",
  tingee_shop_id: "88",
  merchant_account_number_id: "501",
  bank_bin: "970416",
  account_number: "16888899",
  va_account_number: "16888899",
  link_mode: "real_account",
  notifies_debit: true,
  status: "active",
}

beforeEach(() => {
  resetInvalidSignatureAuditQuota()
  vi.stubEnv("TINGEE_CLIENT_ID", CLIENT_ID)
  vi.stubEnv("TINGEE_SECRET_TOKEN", SECRET)
  vi.stubEnv("TINGEE_WEBHOOK_SECRET", SECRET)
  vi.stubEnv("TINGEE_WEBHOOK_MAX_BODY_BYTES", "4096")
  afterTasks.length = 0
  state.calls.length = 0
  metricMock.mockReset()
  state.handler = (call) => {
    if (call.target === "tingee_links") {
      return { data: queryLinkRows([DEFAULT_ACTIVE_LINK_ROW], call) }
    }
    if (call.target === "rpc:record_inbound_event") {
      return {
        data: {
          inbound_event_id: EVENT_ID,
          created: true,
          processed_at: null,
        },
      }
    }
    return { data: null }
  }
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function queryLinkRows(
  rows: Array<Record<string, unknown>>,
  call: Call
): Array<Record<string, unknown>> | Record<string, unknown> | null {
  let filtered = rows
  for (const [name, col, val] of call.ops) {
    if (name === "eq" && typeof col === "string") {
      filtered = filtered.filter((row) => row[col] === val)
    } else if (name === "in" && typeof col === "string" && Array.isArray(val)) {
      filtered = filtered.filter((row) => val.includes(row[col]))
    } else if (name === "limit" && typeof col === "number") {
      filtered = filtered.slice(0, col)
    }
  }
  if (call.ops.some(([name]) => name === "maybeSingle")) {
    return filtered[0] ?? null
  }
  return filtered
}

describe("POST /api/webhooks/tingee", () => {
  it("exports maxDuration = 30 so Next.js after() confirmation has sufficient execution budget", () => {
    expect(maxDuration).toBe(30)
  })

  it("fails closed with 503 when TINGEE_* credentials are not configured", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    const body = JSON.stringify({ transactionCode: "FT1", amount: 100000 })
    const res = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      })
    )
    expect(res.status).toBe(503)
    expect(state.calls).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)
  })

  it("answers 200 with exact plainToken/encryptedToken on valid url-validation without DB writes", async () => {
    const body = JSON.stringify({
      event: "url-validation",
      plainToken: "token-123",
      clientId: CLIENT_ID,
    })
    const res = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(body, { "webhook-type": "url-validation" }),
        body,
      })
    )
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const expectedEncrypted = createHmac("sha256", SECRET).update("token-123", "utf8").digest("hex")
    expect(await res.json()).toEqual({
      plainToken: "token-123",
      encryptedToken: expectedEncrypted,
    })
    expect(state.calls).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)

    // Signed body-only url-validation challenge (without webhook-type header) still returns encryptedToken.
    const bodyOnlySignedRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(body),
        body,
      })
    )
    expect(bodyOnlySignedRes.status).toBe(200)
    expect(await bodyOnlySignedRes.json()).toEqual({
      plainToken: "token-123",
      encryptedToken: expectedEncrypted,
    })
    expect(state.calls).toHaveLength(0)

    // Header-only signed url-validation ping without plainToken still answers 200 { code: "00", message: "Success" }.
    const pingBody = JSON.stringify({ event: "url-validation" })
    const pingRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(pingBody, { "webhook-type": "url-validation" }),
        body: pingBody,
      })
    )
    expect(pingRes.status).toBe(200)
    expect(await pingRes.json()).toEqual({ code: "00", message: "Success" })
    expect(state.calls).toHaveLength(0)
  })

  it("handles unsigned Tingee Portal url-validation under 2-key separation and rejects abuse", async () => {
    const verifyClientId = "5683469466d7e0bbacf5f614b8317b44"
    const verifySecret = "tingee-verify-only-secret-abcdef0123456789"
    vi.stubEnv("TINGEE_WEBHOOK_VERIFY_CLIENT_ID", verifyClientId)
    vi.stubEnv("TINGEE_WEBHOOK_VERIFY_SECRET", verifySecret)

    const uatHeaders = {
      "content-type": "application/json",
      "webhook-type": "url-validation",
      "x-request-id": "22222222-2222-4222-8222-222222222222",
      "x-request-timestamp": "20261120103000123",
    }
    const plainToken = "uatToken_123.+/=-"
    const uatBody = JSON.stringify({
      event: "url-validation",
      plainToken,
      timestamp: 1763609400123,
      clientId: verifyClientId,
    })
    const okRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: uatHeaders,
        body: uatBody,
      })
    )
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get("cache-control")).toBe("no-store")
    expect(await okRes.json()).toEqual({
      plainToken,
      encryptedToken: createHmac("sha256", verifySecret).update(plainToken, "utf8").digest("hex"),
    })
    expect(state.calls).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)

    // Wrong or missing clientId when TINGEE_WEBHOOK_VERIFY_CLIENT_ID is set -> 401 with zero DB writes.
    for (const badBody of [
      JSON.stringify({ event: "url-validation", plainToken, clientId: CLIENT_ID }),
      JSON.stringify({ event: "url-validation", plainToken }),
    ]) {
      const badClientRes = await POST(
        new Request("https://give.vn/api/webhooks/tingee", {
          method: "POST",
          headers: uatHeaders,
          body: badBody,
        })
      )
      expect(badClientRes.status).toBe(401)
      expect(state.calls).toHaveLength(0)
    }

    // Malformed / oracle-like plainToken (contains ':', '{', empty, or > 256 chars) -> 400.
    for (const badToken of ['20261120103000123:{"amount":1}', "{evil}", "", "a".repeat(257)]) {
      const badTokenRes = await POST(
        new Request("https://give.vn/api/webhooks/tingee", {
          method: "POST",
          headers: uatHeaders,
          body: JSON.stringify({ event: "url-validation", plainToken: badToken, clientId: verifyClientId }),
        })
      )
      expect(badTokenRes.status).toBe(400)
      expect(state.calls).toHaveLength(0)
    }

    // Non-matching event value -> 400.
    const badEventRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: uatHeaders,
        body: JSON.stringify({ event: "bank-link", plainToken, clientId: verifyClientId }),
      })
    )
    expect(badEventRes.status).toBe(400)

    // Body-only url-validation WITHOUT webhook-type: url-validation header -> 401.
    const noHeaderRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: uatBody,
      })
    )
    expect(noHeaderRes.status).toBe(401)
    expect(state.calls).toHaveLength(0)

    // Unsigned payment & bank-link webhooks remain strictly 401.
    for (const unsignedPayload of [
      { transactionCode: "FT1", amount: 100000, clientId: CLIENT_ID },
      { type: "bank-link", merchantAccountNumberId: 501, status: "success", clientId: CLIENT_ID },
    ]) {
      const unsignedRes = await POST(
        new Request("https://give.vn/api/webhooks/tingee", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(unsignedPayload),
        })
      )
      expect(unsignedRes.status).toBe(401)
      expect(state.calls).toHaveLength(0)
      expect(afterTasks).toHaveLength(0)
    }

    // Isolated verify secret WITHOUT TINGEE_WEBHOOK_VERIFY_CLIENT_ID -> fail closed 401 (no unauthenticated oracle).
    vi.stubEnv("TINGEE_WEBHOOK_VERIFY_CLIENT_ID", "")
    const unsetVerifyClientRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: uatHeaders,
        body: uatBody,
      })
    )
    expect(unsetVerifyClientRes.status).toBe(401)
    expect(state.calls).toHaveLength(0)

    // Single-key mode (no distinct TINGEE_WEBHOOK_VERIFY_SECRET): NEVER allow unsigned url-validation
    // so TINGEE_SECRET_TOKEN / TINGEE_WEBHOOK_SECRET cannot be used as an unauthenticated HMAC oracle.
    vi.stubEnv("TINGEE_WEBHOOK_VERIFY_SECRET", "")
    for (const singleKeyBody of [
      JSON.stringify({ event: "url-validation", plainToken }),
      JSON.stringify({ event: "url-validation", plainToken, clientId: CLIENT_ID }),
    ]) {
      const singleKeyRes = await POST(
        new Request("https://give.vn/api/webhooks/tingee", {
          method: "POST",
          headers: uatHeaders,
          body: singleKeyBody,
        })
      )
      expect(singleKeyRes.status).toBe(401)
      expect(state.calls).toHaveLength(0)
    }
  })

  it("rejects url-validation with 401 and records signature_valid = false when signature is invalid", async () => {
    const body = JSON.stringify({
      event: "url-validation",
      plainToken: "token-123",
      clientId: CLIENT_ID,
    })
    const headers = signedHeaders(body, { "webhook-type": "url-validation" })
    headers["x-signature"] = "0".repeat(128)

    const res = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers,
        body,
      })
    )
    expect(res.status).toBe(401)
    expect(afterTasks).toHaveLength(0)
    expect(state.calls).toHaveLength(1)
    expect(state.calls[0].target).toBe("rpc:record_inbound_event")
    expect(op(state.calls[0], "args")?.[0]).toMatchObject({
      p_channel: "tingee",
      p_signature_valid: false,
    })
  })

  it("isolates forged webhooks under tingee:invalid:* so they cannot squat genuine keys (test 12)", async () => {
    const payload = {
      clientId: CLIENT_ID,
      transactionId: "tx-shared-001",
      transactionCode: "FT26296081245731",
      amount: 9999999,
      content: "FORGED GV2468AC",
      bank: "ACB",
      accountNumber: "16888899",
      counterpartyAccountNumber: "012345678901",
      transactionDate: "20261217143015",
      type: "credit",
    }
    const body = JSON.stringify(payload)
    const forgedHeaders = signedHeaders(body)
    forgedHeaders["x-signature"] = "f".repeat(128)

    const res = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: forgedHeaders,
        body,
      })
    )
    expect(res.status).toBe(401)
    expect(afterTasks).toHaveLength(0)
    expect(state.calls).toHaveLength(1)
    const forgedRecordArgs = op(state.calls[0], "args")?.[0] as {
      p_channel: string
      p_dedupe_key: string
      p_signature_valid: boolean
      p_payload: Record<string, unknown>
    }
    expect(forgedRecordArgs.p_channel).toBe("tingee")
    expect(forgedRecordArgs.p_dedupe_key).toMatch(/^tingee:invalid:[0-9a-f]{64}$/)
    expect(forgedRecordArgs.p_signature_valid).toBe(false)
    expect(forgedRecordArgs.p_payload).toMatchObject({ invalidSignature: true })
    expect(JSON.stringify(forgedRecordArgs.p_payload)).not.toContain("012345678901")

    // Subsequent genuine webhook for the same transactionId gets its own tingee:tx:* key and runs after().
    const genuineRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(body),
        body,
      })
    )
    expect(genuineRes.status).toBe(200)
    const recordCalls = state.calls.filter((c) => c.target === "rpc:record_inbound_event")
    expect(recordCalls).toHaveLength(2)
    expect(op(recordCalls[1], "args")?.[0]).toMatchObject({
      p_channel: "tingee",
      p_dedupe_key: "tingee:tx:tx-shared-001",
      p_signature_valid: true,
    })
    expect(afterTasks).toHaveLength(1)
  })

  it("rejects bad client-id, stale timestamps, and invalid-HMAC floods with zero DB writes", async () => {
    const body = JSON.stringify({ transactionCode: "FT1", amount: 100000 })

    // Missing or mismatched x-client-id returns 401 before touching DB.
    const badClientHeaders = signedHeaders(body, { "x-client-id": "wrong-client" })
    const badClientRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: badClientHeaders,
        body,
      })
    )
    expect(badClientRes.status).toBe(401)
    expect(state.calls).toHaveLength(0)

    // Expired timestamp returns 401 before touching DB.
    const staleHeaders = signedHeaders(body, { "x-request-timestamp": "20200101000000000" })
    const staleRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: staleHeaders,
        body,
      })
    )
    expect(staleRes.status).toBe(401)
    expect(state.calls).toHaveLength(0)

    // Rate-limits signature_valid = false DB writes per IP while keeping valid webhooks unaffected.
    for (let i = 0; i < MAX_INVALID_SIG_AUDITS_PER_IP + 3; i += 1) {
      const attemptBody = JSON.stringify({ transactionCode: `FT-FLOOD-${i}`, amount: 100000 })
      const forged = signedHeaders(attemptBody, { "x-forwarded-for": "203.0.113.42" })
      forged["x-signature"] = "e".repeat(128)
      const res = await POST(
        new Request("https://give.vn/api/webhooks/tingee", {
          method: "POST",
          headers: forged,
          body: attemptBody,
        })
      )
      expect(res.status).toBe(401)
    }
    expect(state.calls).toHaveLength(MAX_INVALID_SIG_AUDITS_PER_IP)
  })

  it("scrubs stored payloads, supports tingee:pay:* dedupe without transactionId, and runs after()", async () => {
    const payload = {
      clientId: CLIENT_ID,
      transactionId: "tx-valid-001",
      transactionCode: "FT26296081245731",
      amount: 500000,
      content: "UNG HO GV2468AC",
      bank: "ACB",
      accountNumber: "16888899",
      counterpartyAccountNumber: "012345678901",
      secretToken: "must-never-store",
      transactionDate: "20261217143015",
      type: "credit",
    }
    const rawBody = JSON.stringify(payload)

    const res = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(rawBody),
        body: rawBody,
      })
    )

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ code: "00", message: "Success" })
    const validRecordCalls = state.calls.filter((c) => c.target === "rpc:record_inbound_event")
    expect(validRecordCalls).toHaveLength(1)
    expect(op(validRecordCalls[0], "args")?.[0]).toEqual({
      p_channel: "tingee",
      p_dedupe_key: "tingee:tx:tx-valid-001",
      p_signature_valid: true,
      p_payload: {
        clientId: CLIENT_ID,
        transactionId: "tx-valid-001",
        transactionCode: "FT26296081245731",
        amount: 500000,
        content: "UNG HO GV2468AC",
        bank: "ACB",
        accountNumber: "16888899",
        counterpartyAccountNumber: "****8901",
        transactionDate: "20261217143015",
        type: "credit",
      },
    })
    expect(afterTasks).toHaveLength(1)

    // Real Tingee payment callback without transactionId derives deterministic tingee:pay:<bin>:<acct>:<code> key.
    state.calls.length = 0
    afterTasks.length = 0
    const callbackNoTxId = JSON.stringify({
      clientId: CLIENT_ID,
      transactionCode: "FT26296081245799",
      amount: 300000,
      content: "UNG HO GV2468AC",
      bank: "ACB",
      accountNumber: "1688-8899",
      transactionDate: "20261217143500",
    })
    const noIdRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(callbackNoTxId),
        body: callbackNoTxId,
      })
    )
    expect(noIdRes.status).toBe(200)
    const noIdRecordCall = state.calls.find((c) => c.target === "rpc:record_inbound_event")
    expect(op(noIdRecordCall, "args")?.[0]).toMatchObject({
      p_dedupe_key: "tingee:pay:970416:16888899:FT26296081245799",
      p_signature_valid: true,
    })
    expect(afterTasks).toHaveLength(1)

    // Already-processed duplicate replay skips redundant after() scheduling.
    afterTasks.length = 0
    state.handler = (call) => {
      if (call.target === "tingee_links") {
        return { data: queryLinkRows([DEFAULT_ACTIVE_LINK_ROW], call) }
      }
      return {
        data: {
          inbound_event_id: EVENT_ID,
          created: false,
          processed_at: "2026-12-17T07:30:20.000Z",
        },
      }
    }
    const dupRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(rawBody),
        body: rawBody,
      })
    )
    expect(dupRes.status).toBe(200)
    expect(await dupRes.json()).toEqual({ code: "00", message: "Success" })
    expect(afterTasks).toHaveLength(0)
  })

  it("enforces TINGEE_WEBHOOK_MAX_BODY_BYTES (413) on Content-Length and chunked streams", async () => {
    const declaredOversize = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": "5000",
        },
        body: "{}",
      })
    )
    expect(declaredOversize.status).toBe(413)
    expect(state.calls).toHaveLength(0)

    const chunk = new TextEncoder().encode("a".repeat(2500))
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk)
        controller.enqueue(chunk)
        controller.close()
      },
    })
    const streamInit: RequestInit & { duplex: "half" } = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    }
    const streamedOversize = await POST(new Request("https://give.vn/api/webhooks/tingee", streamInit))
    expect(streamedOversize.status).toBe(413)
    expect(state.calls).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)
  })

  it("accepts signed bank-link webhooks with a dedicated dedupe key and isolates forged bank-link events", async () => {
    const bankLinkBody = JSON.stringify({
      clientId: CLIENT_ID,
      type: "bank-link",
      merchantId: 1042,
      merchantAccountNumberId: 501,
      accountType: "personal-account",
      vaAccountNumber: "16888899",
      bankName: "ACB",
      bankBin: "970416",
      status: "success",
      metadata: "give:v1:33333333-3333-4333-8333-333333333333:abcdef0123456789abcdef0123456789",
    })

    const res = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(bankLinkBody),
        body: bankLinkBody,
      })
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ code: "00", message: "Success" })
    expect(state.calls).toHaveLength(1)
    const args = op(state.calls[0], "args")?.[0] as {
      p_dedupe_key: string
      p_signature_valid: boolean
      p_payload: Record<string, unknown>
    }
    expect(args.p_dedupe_key).toMatch(/^tingee:bank-link:bank-link:501:success:[0-9a-f]{16}$/)
    expect(args.p_signature_valid).toBe(true)
    expect(args.p_payload.metadata).toBe(
      "give:v1:33333333-3333-4333-8333-333333333333:abcdef0123456789abcdef0123456789"
    )
    expect(afterTasks).toHaveLength(1)

    // Forged bank-link webhook returns 401, stays isolated under tingee:invalid:*, and never runs after().
    state.calls.length = 0
    afterTasks.length = 0
    const forgedHeaders = signedHeaders(bankLinkBody)
    forgedHeaders["x-signature"] = "0".repeat(128)
    const forgedRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: forgedHeaders,
        body: bankLinkBody,
      })
    )
    expect(forgedRes.status).toBe(401)
    expect(afterTasks).toHaveLength(0)
    expect(op(state.calls[0], "args")?.[0]).toMatchObject({
      p_signature_valid: false,
      p_dedupe_key: expect.stringMatching(/^tingee:invalid:[0-9a-f]{64}$/),
    })

    // Repeated bank-delete-va events for the same merchantAccountNumberId with different request IDs get distinct keys.
    state.calls.length = 0
    afterTasks.length = 0
    const deleteBody = JSON.stringify({
      clientId: CLIENT_ID,
      type: "bank-delete-va",
      merchantAccountNumberId: 501,
      bankBin: "970416",
      vaAccountNumber: "16888899",
    })
    const del1 = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(deleteBody, { "x-request-id": "req-del-1" }),
        body: deleteBody,
      })
    )
    const del2 = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(deleteBody, { "x-request-id": "req-del-2" }),
        body: deleteBody,
      })
    )
    expect(del1.status).toBe(200)
    expect(del2.status).toBe(200)
    const delKeys = state.calls
      .filter((c) => c.target === "rpc:record_inbound_event")
      .map((c) => (op(c, "args")?.[0] as { p_dedupe_key: string }).p_dedupe_key)
    expect(delKeys).toHaveLength(2)
    expect(delKeys[0]).not.toBe(delKeys[1])
  })

  it("drops post-unlink payment webhooks without storing private bank activity in inbound_events", async () => {
    const linkRows: Array<Record<string, unknown>> = [
      {
        id: "33333333-3333-4333-8333-333333333333",
        receiving_account_id: "44444444-4444-4444-8444-444444444444",
        bank_bin: "970416",
        account_number: "16888899",
        va_account_number: "16888899",
        link_mode: "real_account",
        notifies_debit: true,
        status: "unlinked",
      },
      {
        id: "33333333-3333-4333-8333-333333333334",
        receiving_account_id: "44444444-4444-4444-8444-444444444445",
        bank_bin: "970422",
        account_number: "99001122",
        va_account_number: "VA889900",
        link_mode: "va",
        notifies_debit: false,
        status: "unlinked",
      },
    ]

    state.handler = (call) => {
      if (call.target === "tingee_links") {
        return { data: queryLinkRows(linkRows, call) }
      }
      if (call.target === "rpc:record_inbound_event") {
        return { data: { inbound_event_id: EVENT_ID, created: true, processed_at: null } }
      }
      return { data: null }
    }

    const debitBody = JSON.stringify({
      clientId: CLIENT_ID,
      transactionCode: "FT26296081249999",
      amount: 1200000,
      content: "CHI TIEU CA NHAN",
      bank: "ACB",
      accountNumber: "16888899",
      transactionDate: "20261217160000",
      type: "debit",
    })

    const res = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(debitBody),
        body: debitBody,
      })
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ code: "00", message: "Success" })
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)

    const linkQueries = state.calls.filter((c) => c.target === "tingee_links")
    expect(linkQueries.length).toBeGreaterThan(0)
    expect(linkQueries.some((c) => c.ops.some(([name]) => name === "in"))).toBe(false)
    const queriedActiveOrPendingOnly = linkQueries.every((c) =>
      c.ops.some(([n, col, val]) => n === "eq" && col === "status" && (val === "active" || val === "pending"))
    )
    expect(queriedActiveOrPendingOnly).toBe(true)

    // Cross-column match (accountNumber carries unlinked va_account_number) is also dropped cleanly.
    state.calls.length = 0
    afterTasks.length = 0
    const vaBody = JSON.stringify({
      clientId: CLIENT_ID,
      transactionCode: "FT26296081249998",
      amount: 50000,
      content: "POST UNLINK VA",
      bankBin: "970422",
      accountNumber: "VA889900",
      transactionDate: "20261217160100",
      type: "credit",
    })
    const vaRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(vaBody),
        body: vaBody,
      })
    )
    expect(vaRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)
  })

  it("keeps active donations after >= 10 unlinked rows and never drops when bankBin is null", async () => {
    const historicalUnlinked: Array<Record<string, unknown>> = Array.from({ length: 12 }, (_, idx) => ({
      id: `33333333-3333-4333-8333-3333333333${String(idx + 10)}`,
      receiving_account_id: "44444444-4444-4444-8444-444444444444",
      bank_bin: "970416",
      account_number: "16888899",
      va_account_number: "16888899",
      link_mode: "real_account",
      notifies_debit: true,
      status: "unlinked",
    }))
    const activeLinkRow: Record<string, unknown> = {
      id: "33333333-3333-4333-8333-333333333399",
      receiving_account_id: "44444444-4444-4444-8444-444444444444",
      tingee_merchant_id: "1042",
      tingee_shop_id: "88",
      merchant_account_number_id: "501",
      bank_bin: "970416",
      account_number: "16888899",
      va_account_number: "16888899",
      link_mode: "real_account",
      notifies_debit: true,
      status: "active",
    }

    // Active row appears AFTER 12 unlinked rows; isolated status='active' lookup must find it without truncation.
    let tableRows = [...historicalUnlinked, activeLinkRow]
    state.handler = (call) => {
      if (call.target === "tingee_links") {
        return { data: queryLinkRows(tableRows, call) }
      }
      if (call.target === "rpc:record_inbound_event") {
        return { data: { inbound_event_id: EVENT_ID, created: true, processed_at: null } }
      }
      return { data: null }
    }

    const donationBody = JSON.stringify({
      clientId: CLIENT_ID,
      transactionCode: "FT26296081250001",
      amount: 500000,
      content: "UNG HO GIVE-ABCD12",
      bank: "ACB",
      accountNumber: "16888899",
      transactionDate: "20261217160500",
      type: "credit",
    })
    const activeRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(donationBody),
        body: donationBody,
      })
    )
    expect(activeRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(1)
    expect(afterTasks).toHaveLength(1)
    const activeLinkQueries = state.calls.filter((c) => c.target === "tingee_links")
    expect(activeLinkQueries.length).toBeGreaterThan(0)
    const allActiveOnly = activeLinkQueries.every((c) =>
      c.ops.some(([n, col, val]) => n === "eq" && col === "status" && val === "active")
    )
    expect(allActiveOnly).toBe(true)
    expect(activeLinkQueries.some((c) => c.ops.some(([name]) => name === "in"))).toBe(false)

    // Unknown bank label STILL records when an active Give link matches the account number.
    state.calls.length = 0
    afterTasks.length = 0
    const nullBankActiveBody = JSON.stringify({
      clientId: CLIENT_ID,
      transactionCode: "FT26296081250002",
      amount: 250000,
      content: "UNG HO GIVE-WXYZ99",
      bank: "Unknown Partner Label",
      accountNumber: "16888899",
      transactionDate: "20261217160600",
      type: "credit",
    })
    const nullBankActiveRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(nullBankActiveBody),
        body: nullBankActiveBody,
      })
    )
    expect(nullBankActiveRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(1)
    expect(afterTasks).toHaveLength(1)

    // Unknown bank label with NO active Give link drops cleanly without inserting into inbound_events.
    tableRows = [...historicalUnlinked]
    state.calls.length = 0
    afterTasks.length = 0
    const nullBankUnlinkedRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(nullBankActiveBody),
        body: nullBankActiveBody,
      })
    )
    expect(nullBankUnlinkedRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)
  })

  it("drops foreign Master Merchant payment, bank-link, and bank-delete-va webhooks before inbound_events (DOS/Give#862)", async () => {
    let tableRows: Array<Record<string, unknown>> = []
    state.handler = (call) => {
      if (call.target === "tingee_links") {
        return { data: queryLinkRows(tableRows, call) }
      }
      if (call.target === "rpc:record_inbound_event") {
        return { data: { inbound_event_id: EVENT_ID, created: true, processed_at: null } }
      }
      return { data: null }
    }

    // 1. Foreign sub-merchant payment webhook -> 200 Success, zero inbound_events writes.
    const foreignPayment = JSON.stringify({
      clientId: CLIENT_ID,
      transactionId: "tx-foreign-001",
      transactionCode: "FT-FOREIGN-1",
      amount: 990000,
      content: "POS ORDER 1234",
      bank: "ACB",
      accountNumber: "7777666655",
      transactionDate: "20261218090000",
      type: "credit",
    })
    const payRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(foreignPayment),
        body: foreignPayment,
      })
    )
    expect(payRes.status).toBe(200)
    expect(await payRes.json()).toEqual({ code: "00", message: "Success" })
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)

    // 1b. Payment arriving while a Give link is still `pending` (bank-link activation in flight) IS durably recorded.
    tableRows = [
      { ...DEFAULT_ACTIVE_LINK_ROW, status: "pending", account_number: "7777666655", va_account_number: "7777666655" },
    ]
    state.calls.length = 0
    afterTasks.length = 0
    const pendingPayRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(foreignPayment),
        body: foreignPayment,
      })
    )
    expect(pendingPayRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(1)
    expect(afterTasks).toHaveLength(1)

    // 2. Foreign bank-link webhook (no give:v1: metadata AND unknown merchantAccountNumberId) -> dropped cleanly.
    tableRows = []
    state.calls.length = 0
    afterTasks.length = 0
    const foreignBankLink = JSON.stringify({
      clientId: CLIENT_ID,
      type: "bank-link",
      merchantId: 9999,
      merchantAccountNumberId: 8888,
      bankBin: "970416",
      vaAccountNumber: "7777666655",
      status: "success",
      metadata: "other-app:session-123",
    })
    const blRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(foreignBankLink),
        body: foreignBankLink,
      })
    )
    expect(blRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)

    // 3. bank-link without give:v1: metadata DOES record when merchantAccountNumberId exists in give.tingee_links.
    tableRows = [{ ...DEFAULT_ACTIVE_LINK_ROW, merchant_account_number_id: "8888" }]
    state.calls.length = 0
    const matchedBlRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(foreignBankLink),
        body: foreignBankLink,
      })
    )
    expect(matchedBlRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(1)
    expect(afterTasks).toHaveLength(1)

    // 4. Foreign or already-unlinked bank-delete-va webhook -> dropped cleanly.
    tableRows = [{ ...DEFAULT_ACTIVE_LINK_ROW, status: "unlinked", merchant_account_number_id: "777" }]
    state.calls.length = 0
    afterTasks.length = 0
    const foreignDelete = JSON.stringify({
      clientId: CLIENT_ID,
      type: "bank-delete-va",
      merchantAccountNumberId: 777,
      bankBin: "970416",
      vaAccountNumber: "16888899",
    })
    const delRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(foreignDelete),
        body: foreignDelete,
      })
    )
    expect(delRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)

    // 5. bank-delete-va matching a pending row by (bankBin, accountNumber) IS recorded.
    tableRows = [
      { ...DEFAULT_ACTIVE_LINK_ROW, status: "pending", merchant_account_number_id: null, account_number: "16888899" },
    ]
    state.calls.length = 0
    const pendingDelete = JSON.stringify({
      clientId: CLIENT_ID,
      type: "bank-delete-va",
      bankBin: "970416",
      accountNumber: "16888899",
    })
    const pendingDelRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(pendingDelete),
        body: pendingDelete,
      })
    )
    expect(pendingDelRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(1)
    expect(afterTasks).toHaveLength(1)
  })

  it("allows bare-nonce bank-link webhooks matching an active pending row while dropping unmatched bare nonces and foreign metadata (DOS/Give#869)", async () => {
    const bareNonce = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718"
    const unmatchedNonce = "ffffffffffffffffffffffffffffffffffffffffffffffff"
    const pendingRow: Record<string, unknown> = {
      ...DEFAULT_ACTIVE_LINK_ROW,
      status: "pending",
      merchant_account_number_id: null,
      session_nonce: bareNonce,
    }
    let tableRows: Array<Record<string, unknown>> = [pendingRow]
    state.handler = (call) => {
      if (call.target === "tingee_links") {
        return { data: queryLinkRows(tableRows, call) }
      }
      if (call.target === "rpc:record_inbound_event") {
        return { data: { inbound_event_id: EVENT_ID, created: true, processed_at: null } }
      }
      return { data: null }
    }

    // (a) Bare-nonce bank-link matching an active pending row (no merchant_account_number_id stored yet) -> allowed & recorded.
    const matchedBareBody = JSON.stringify({
      clientId: CLIENT_ID,
      type: "bank-link",
      merchantId: 1042,
      merchantAccountNumberId: 9090,
      bankBin: "970416",
      vaAccountNumber: "16888899",
      status: "success",
      metadata: bareNonce,
    })
    const matchedRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(matchedBareBody),
        body: matchedBareBody,
      })
    )
    expect(matchedRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(1)
    expect(afterTasks).toHaveLength(1)

    // (b) Bare-nonce bank-link NOT matching any pending row (and unknown merchantAccountNumberId) -> dropped with zero DB writes.
    state.calls.length = 0
    afterTasks.length = 0
    const unmatchedBareBody = JSON.stringify({
      clientId: CLIENT_ID,
      type: "bank-link",
      merchantId: 9999,
      merchantAccountNumberId: 9091,
      bankBin: "970416",
      vaAccountNumber: "7777666655",
      status: "success",
      metadata: unmatchedNonce,
    })
    const unmatchedRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(unmatchedBareBody),
        body: unmatchedBareBody,
      })
    )
    expect(unmatchedRes.status).toBe(200)
    expect(await unmatchedRes.json()).toEqual({ code: "00", message: "Success" })
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)

    // (c) Non-Give metadata (not give:v1: and not a valid bare hex nonce, unknown merchantAccountNumberId) -> dropped with zero DB writes.
    tableRows = [pendingRow]
    state.calls.length = 0
    afterTasks.length = 0
    const foreignMetaBody = JSON.stringify({
      clientId: CLIENT_ID,
      type: "bank-link",
      merchantId: 9999,
      bankBin: "970416",
      vaAccountNumber: "7777666655",
      status: "success",
      metadata: "other-product:session-456",
    })
    const foreignRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(foreignMetaBody),
        body: foreignMetaBody,
      })
    )
    expect(foreignRes.status).toBe(200)
    expect(await foreignRes.json()).toEqual({ code: "00", message: "Success" })
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(0)
    expect(state.calls.filter((c) => c.target === "tingee_links")).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)
  })

  it("fails open to durable recording when pre-insert allowlist DB lookup hits a transient error", async () => {
    state.handler = (call) => {
      if (call.target === "tingee_links") {
        return { data: null, error: { code: "57014", message: "statement timeout" } }
      }
      if (call.target === "rpc:record_inbound_event") {
        return { data: { inbound_event_id: EVENT_ID, created: true, processed_at: null } }
      }
      return { data: null }
    }

    for (const rawBody of [
      JSON.stringify({
        clientId: CLIENT_ID,
        transactionId: "tx-transient-001",
        amount: 200000,
        bank: "ACB",
        accountNumber: "16888899",
      }),
      JSON.stringify({
        clientId: CLIENT_ID,
        type: "bank-link",
        merchantAccountNumberId: 501,
        status: "success",
      }),
      JSON.stringify({
        clientId: CLIENT_ID,
        type: "bank-link",
        metadata: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718",
        status: "success",
      }),
      JSON.stringify({
        clientId: CLIENT_ID,
        type: "bank-delete-va",
        merchantAccountNumberId: 501,
        bankBin: "970416",
        vaAccountNumber: "16888899",
      }),
    ]) {
      state.calls.length = 0
      afterTasks.length = 0
      const res = await POST(
        new Request("https://give.vn/api/webhooks/tingee", {
          method: "POST",
          headers: signedHeaders(rawBody),
          body: rawBody,
        })
      )
      expect(res.status).toBe(200)
      expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(1)
      expect(afterTasks).toHaveLength(1)
    }
  })

  it("emits bounded zero-PII Vercel Custom Metrics on every webhook outcome without altering HTTP behavior (DOS/Give#893)", async () => {
    const allowedTagKeys = new Set(["outcome", "event_type"])
    const forbiddenValues = [CLIENT_ID, SECRET, "16888899", "9999888877", "tx-metric-001", "10.20.30.40"]

    const assertMetricHygiene = (expectedOutcome: string, expectedEventType: string) => {
      expect(metricMock).toHaveBeenCalledTimes(2)
      expect(metricMock).toHaveBeenNthCalledWith(1, "tingee.webhook.processed", 1, {
        outcome: expectedOutcome,
        event_type: expectedEventType,
      })
      const [durName, durVal, durTags] = metricMock.mock.calls[1]
      expect(durName).toBe("tingee.webhook.duration_ms")
      expect(typeof durVal).toBe("number")
      expect(Number.isFinite(durVal) && durVal >= 0).toBe(true)
      expect(durTags).toEqual({ outcome: expectedOutcome })

      for (const [, , tags] of metricMock.mock.calls) {
        for (const [k, v] of Object.entries(tags ?? {})) {
          expect(allowedTagKeys.has(k)).toBe(true)
          for (const secret of forbiddenValues) {
            expect(v).not.toContain(secret)
          }
        }
      }
    }

    // 1. Accepted payment
    metricMock.mockClear()
    const payBody = JSON.stringify({
      clientId: CLIENT_ID,
      transactionId: "tx-metric-001",
      amount: 100000,
      bank: "ACB",
      accountNumber: "16888899",
    })
    const payRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(payBody, { "x-forwarded-for": "10.20.30.40" }),
        body: payBody,
      })
    )
    expect(payRes.status).toBe(200)
    assertMetricHygiene("accepted", "payment")

    // 2. Duplicate payment (processedAt already set)
    metricMock.mockClear()
    state.handler = (call) => {
      if (call.target === "tingee_links") return { data: queryLinkRows([DEFAULT_ACTIVE_LINK_ROW], call) }
      if (call.target === "rpc:record_inbound_event") {
        return { data: { inbound_event_id: EVENT_ID, created: false, processed_at: "2026-12-18T00:00:00.000Z" } }
      }
      return { data: null }
    }
    const dupRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(payBody),
        body: payBody,
      })
    )
    expect(dupRes.status).toBe(200)
    assertMetricHygiene("duplicate", "payment")

    // 3. Ignored foreign payment (allowlist drop: 0 record_inbound_event writes)
    metricMock.mockClear()
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "tingee_links") return { data: queryLinkRows([DEFAULT_ACTIVE_LINK_ROW], call) }
      return { data: null }
    }
    const foreignBody = JSON.stringify({
      clientId: CLIENT_ID,
      transactionId: "tx-metric-foreign",
      amount: 50000,
      bank: "ACB",
      accountNumber: "9999888877",
    })
    const foreignRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(foreignBody),
        body: foreignBody,
      })
    )
    expect(foreignRes.status).toBe(200)
    expect(state.calls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(0)
    assertMetricHygiene("ignored_foreign", "payment")

    // 4. Invalid signature (audited via record_inbound_event -> still returns 401)
    metricMock.mockClear()
    state.handler = (call) => {
      if (call.target === "rpc:record_inbound_event") {
        return { data: { inbound_event_id: EVENT_ID, created: true, processed_at: null } }
      }
      return { data: null }
    }
    const badSigRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-client-id": CLIENT_ID,
          "x-request-timestamp": formatTingeeTimestamp(new Date()),
          "x-signature": "0".repeat(128),
          "x-forwarded-for": "10.20.30.40",
        },
        body: payBody,
      })
    )
    expect(badSigRes.status).toBe(401)
    assertMetricHygiene("invalid_signature", "unknown")

    // 5. DB record error -> 500 with outcome = record_error
    metricMock.mockClear()
    state.handler = (call) => {
      if (call.target === "tingee_links") return { data: queryLinkRows([DEFAULT_ACTIVE_LINK_ROW], call) }
      if (call.target === "rpc:record_inbound_event") {
        return { data: null, error: { code: "57014", message: "timeout" } }
      }
      return { data: null }
    }
    const errRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(payBody),
        body: payBody,
      })
    )
    expect(errRes.status).toBe(500)
    assertMetricHygiene("record_error", "payment")

    // 6. Metric error never disrupts HTTP status or response body
    metricMock.mockReset()
    metricMock.mockImplementation(() => {
      throw new Error("metrics transport unavailable")
    })
    state.handler = (call) => {
      if (call.target === "tingee_links") return { data: queryLinkRows([DEFAULT_ACTIVE_LINK_ROW], call) }
      if (call.target === "rpc:record_inbound_event") {
        return { data: { inbound_event_id: EVENT_ID, created: true, processed_at: null } }
      }
      return { data: null }
    }
    const resilientRes = await POST(
      new Request("https://give.vn/api/webhooks/tingee", {
        method: "POST",
        headers: signedHeaders(payBody),
        body: payBody,
      })
    )
    expect(resilientRes.status).toBe(200)
    expect(await resilientRes.json()).toEqual({ code: "00", message: "Success" })
  })
})
