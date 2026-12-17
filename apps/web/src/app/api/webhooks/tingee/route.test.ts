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

const state = vi.hoisted(() => ({
  handler: (() => ({ data: null })) as Handler,
  calls: [] as Call[],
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

beforeEach(() => {
  resetInvalidSignatureAuditQuota()
  vi.stubEnv("TINGEE_CLIENT_ID", CLIENT_ID)
  vi.stubEnv("TINGEE_SECRET_TOKEN", SECRET)
  vi.stubEnv("TINGEE_WEBHOOK_SECRET", SECRET)
  vi.stubEnv("TINGEE_WEBHOOK_MAX_BODY_BYTES", "4096")
  afterTasks.length = 0
  state.calls.length = 0
  state.handler = (call) => {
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

  it("answers 200 Success with encryptedToken on valid url-validation without inserting an inbound event", async () => {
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
    const expectedEncrypted = createHmac("sha256", SECRET).update("token-123", "utf8").digest("hex")
    expect(await res.json()).toEqual({
      code: "00",
      message: "Success",
      plainToken: "token-123",
      encryptedToken: expectedEncrypted,
    })
    expect(state.calls).toHaveLength(0)
    expect(afterTasks).toHaveLength(0)

    // Header-only url-validation ping without plainToken still answers 200 { code: "00", message: "Success" }.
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
    state.handler = () => ({
      data: {
        inbound_event_id: EVENT_ID,
        created: false,
        processed_at: "2026-12-17T07:30:20.000Z",
      },
    })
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
    state.handler = (call) => {
      if (call.target === "tingee_links") {
        return { data: [{ id: "33333333-3333-4333-8333-333333333333", status: "unlinked" }] }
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
  })
})
