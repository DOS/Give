import { describe, expect, it, vi } from "vitest"

import type { Db } from "./campaigns"
import {
  callReadonlyRpc,
  DEFAULT_MAX_RETRY_ELAPSED_MS,
  isTransientRpcSocketError,
  RETRYABLE_READONLY_RPCS,
} from "./rpc-retry"

function makeSocketError(code = "UND_ERR_SOCKET"): TypeError {
  const err = new TypeError("fetch failed")
  ;(err as { cause?: unknown }).cause = Object.assign(new Error("other side closed"), {
    name: "SocketError",
    code,
  })
  return err
}

function makePostgrestSocketError(code = "UND_ERR_SOCKET") {
  return {
    code: "",
    message: "TypeError: fetch failed",
    details: `TypeError: fetch failed\n\nCaused by: SocketError: other side closed (${code})\n    at Socket.onSocketEnd`,
    hint: "",
  }
}

describe("isTransientRpcSocketError (DOS/Give#1562)", () => {
  it("matches thrown fetch/socket failures and PostgREST-wrapped socket errors", () => {
    expect(isTransientRpcSocketError(makeSocketError("UND_ERR_SOCKET"))).toBe(true)
    expect(isTransientRpcSocketError(makeSocketError("UND_ERR_CONNECT_TIMEOUT"))).toBe(true)
    expect(isTransientRpcSocketError(makeSocketError("UND_ERR_BODY_TIMEOUT"))).toBe(true)
    expect(isTransientRpcSocketError(makeSocketError("ECONNRESET"))).toBe(true)
    expect(isTransientRpcSocketError(makeSocketError("ETIMEDOUT"))).toBe(true)
    expect(isTransientRpcSocketError(new TypeError("fetch failed"))).toBe(true)
    expect(isTransientRpcSocketError(makePostgrestSocketError("UND_ERR_SOCKET"))).toBe(true)
    expect(isTransientRpcSocketError(makePostgrestSocketError("ECONNRESET"))).toBe(true)
    expect(isTransientRpcSocketError({ code: "", message: "socket hang up" })).toBe(true)
    expect(isTransientRpcSocketError({ code: "", message: "other side closed" })).toBe(true)
    expect(isTransientRpcSocketError("SocketError: other side closed (UND_ERR_SOCKET)")).toBe(true)
  })

  it("matches transient codes in nested cause chains and handles cycles safely", () => {
    const deep = new TypeError("fetch failed")
    ;(deep as { cause?: unknown }).cause = {
      message: "connect failed",
      cause: { code: "EPIPE", message: "broken pipe" },
    }
    expect(isTransientRpcSocketError(deep)).toBe(true)

    const cyclic: Record<string, unknown> = { message: "something went wrong" }
    cyclic.cause = cyclic
    expect(isTransientRpcSocketError(cyclic)).toBe(false)
  })

  it("rejects Postgres/PostgREST/RLS errors, HTTP 4xx/5xx, aborts, headers overflow, and URL/TLS errors", () => {
    expect(isTransientRpcSocketError({ code: "42501", message: "permission denied" })).toBe(false)
    expect(isTransientRpcSocketError({ code: "42501", message: "fetch failed" })).toBe(false)
    expect(isTransientRpcSocketError({ code: "23505", message: "duplicate key" })).toBe(false)
    expect(isTransientRpcSocketError({ code: "57014", message: "statement timeout" })).toBe(false)
    expect(isTransientRpcSocketError({ code: "P0001", message: "GIVE_RATE_LIMITED" })).toBe(false)
    expect(isTransientRpcSocketError({ code: "PGRST202", message: "function not found" })).toBe(false)
    expect(isTransientRpcSocketError({ code: "PGRST301", message: "JWT expired" })).toBe(false)
    expect(isTransientRpcSocketError({ code: "", status: 400, message: "TypeError: fetch failed" })).toBe(false)
    expect(isTransientRpcSocketError({ code: "", status: 500, message: "TypeError: fetch failed" })).toBe(false)
    expect(isTransientRpcSocketError({ code: "", status: 503, message: "TypeError: fetch failed" })).toBe(false)

    const abortError = Object.assign(new Error("aborted"), { name: "AbortError" })
    expect(isTransientRpcSocketError(abortError)).toBe(false)
    expect(isTransientRpcSocketError({ code: "ABORT_ERR", message: "aborted" })).toBe(false)
    expect(isTransientRpcSocketError(Object.assign(new Error("timeout"), { name: "TimeoutError" }))).toBe(false)
    expect(
      isTransientRpcSocketError({
        code: "",
        message: "AbortError: The operation was aborted",
        hint: "Request was aborted (timeout or manual cancellation)",
      })
    ).toBe(false)

    const headersOverflow = new TypeError("fetch failed")
    ;(headersOverflow as { cause?: unknown }).cause = Object.assign(new Error("headers overflow"), {
      name: "HeadersOverflowError",
      code: "UND_ERR_HEADERS_OVERFLOW",
    })
    expect(isTransientRpcSocketError(headersOverflow)).toBe(false)

    const invalidUrl = new TypeError("fetch failed")
    ;(invalidUrl as { cause?: unknown }).cause = Object.assign(new Error("Invalid URL"), { code: "ERR_INVALID_URL" })
    expect(isTransientRpcSocketError(invalidUrl)).toBe(false)

    expect(
      isTransientRpcSocketError({
        code: "",
        message: "TypeError: fetch failed",
        details: "Caused by: Error: Invalid URL (ERR_INVALID_URL)",
      })
    ).toBe(false)

    expect(
      isTransientRpcSocketError({
        code: "",
        message: "TypeError: fetch failed",
        details: "Caused by: Error: certificate has expired (CERT_HAS_EXPIRED)",
      })
    ).toBe(false)

    // Strict allowlist parity on PostgREST-wrapped Caused by: codes (DOS/Give#1562 review).
    for (const nonRetryable of [
      "TypeError: fetch failed\n\nCaused by: HeadersTimeoutError: Headers Timeout Error (UND_ERR_HEADERS_TIMEOUT)",
      "TypeError: fetch failed\n\nCaused by: Error: getaddrinfo ENOTFOUND example.invalid (ENOTFOUND)",
      "TypeError: fetch failed\n\nCaused by: RequestAbortedError: request aborted (UND_ERR_ABORTED)",
      "TypeError: fetch failed\n\nCaused by: Error: wrong version number (ERR_SSL_WRONG_VERSION_NUMBER)",
      "TypeError: fetch failed\n\nCaused by: Error: unable to get local issuer certificate (UNABLE_TO_GET_ISSUER_CERT_LOCALLY)",
      "TypeError: fetch failed\n\nCaused by: TimeoutError: The operation was aborted (23)",
      "TypeError: fetch failed\n\nCaused by: Error: some unknown permanent failure (EPERM)",
    ]) {
      expect(isTransientRpcSocketError({ code: "", message: "TypeError: fetch failed", details: nonRetryable })).toBe(
        false
      )
    }

    // P3 fail-closed: Caused by: lines lacking a trailing (CODE) token must NOT fall through
    // to retrying outer "TypeError: fetch failed" unless the line itself names a transient error.
    for (const noCodeNonTransient of [
      "TypeError: fetch failed\n\nCaused by: Error: unexpected permanent failure",
      "TypeError: fetch failed\n\nCaused by: SyntaxError: bad response",
      "TypeError: fetch failed\n\nCaused by: Error: fetch failed",
      "TypeError: fetch failed\n\nCaused by: Error: certificate verify failed",
      "TypeError: fetch failed\n\nCaused by: Error: invalid header value\n    at makeRequest",
      "TypeError: fetch failed\n\nCaused by: abortError: request cancelled",
    ]) {
      expect(
        isTransientRpcSocketError({ code: "", message: "TypeError: fetch failed", details: noCodeNonTransient })
      ).toBe(false)
    }

    for (const noCodeTransient of [
      "TypeError: fetch failed\n\nCaused by: SocketError: other side closed",
      "TypeError: fetch failed\n\nCaused by: Error: read ECONNRESET",
      "TypeError: fetch failed\n\nCaused by: Error: socket hang up",
      "TypeError: fetch failed\n\nCaused by: Error: connect ECONNREFUSED 127.0.0.1:5432",
    ]) {
      expect(
        isTransientRpcSocketError({ code: "", message: "TypeError: fetch failed", details: noCodeTransient })
      ).toBe(true)
    }

    // Fail closed when cause chain exceeds MAX_CAUSE_DEPTH.
    let deepUnknown: Record<string, unknown> = { code: "ERR_INVALID_URL", message: "bad url" }
    for (let i = 0; i < 8; i += 1) deepUnknown = { message: "wrap", cause: deepUnknown }
    const deepFetch = new TypeError("fetch failed")
    ;(deepFetch as { cause?: unknown }).cause = deepUnknown
    expect(isTransientRpcSocketError(deepFetch)).toBe(false)

    expect(isTransientRpcSocketError(null)).toBe(false)
    expect(isTransientRpcSocketError(undefined)).toBe(false)
    expect(isTransientRpcSocketError(42)).toBe(false)
  })
})

describe("callReadonlyRpc (DOS/Give#1562)", () => {
  it("lists exactly the 7 confirmed STABLE read-only public RPCs", () => {
    expect(RETRYABLE_READONLY_RPCS).toEqual([
      "discover_campaigns",
      "public_campaign_organizers",
      "public_campaign_statement_freshness",
      "list_campaign_updates_for_viewer",
      "public_organizer",
      "public_organizer_profile",
      "campaign_transparency_summary",
    ])
  })

  it("retries thrown socket errors and succeeds with jittered backoff", async () => {
    const rpc = vi
      .fn()
      .mockRejectedValueOnce(makeSocketError("UND_ERR_SOCKET"))
      .mockResolvedValueOnce({ data: [{ campaign_id: "c1", total_count: 1 }], error: null })
    const delays: number[] = []
    const sleep = vi.fn(async (ms: number) => {
      delays.push(ms)
    })

    const result = await callReadonlyRpc(
      { rpc } as unknown as Db,
      "discover_campaigns",
      { p_status: "live", p_type: null, p_category_id: null, p_search: null, p_sort: "featured", p_limit: 24 },
      { sleep, random: () => 0.5, baseDelayMs: 100, jitterMs: 40 }
    )

    expect(result).toEqual({ data: [{ campaign_id: "c1", total_count: 1 }], error: null })
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(delays).toEqual([120])
  })

  it("retries PostgREST-wrapped { error } socket drops and succeeds", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: makePostgrestSocketError("UND_ERR_SOCKET") })
      .mockResolvedValueOnce({ data: null, error: makePostgrestSocketError("ECONNRESET") })
      .mockResolvedValueOnce({ data: [{ handle: "quy-ban-may" }], error: null })
    const delays: number[] = []
    const sleep = vi.fn(async (ms: number) => {
      delays.push(ms)
    })

    const result = await callReadonlyRpc(
      { rpc } as unknown as Db,
      "public_organizer_profile",
      { p_handle: "quy-ban-may" },
      { sleep, random: () => 0.25, baseDelayMs: 100, jitterMs: 40 }
    )

    expect(result).toEqual({ data: [{ handle: "quy-ban-may" }], error: null })
    expect(rpc).toHaveBeenCalledTimes(3)
    expect(delays).toEqual([110, 210])
  })

  it("clamps retries to at most 2 and propagates the final error on persistent failure", async () => {
    const persistent = makeSocketError("UND_ERR_SOCKET")
    const rpcThrown = vi.fn().mockRejectedValue(persistent)
    const sleep = vi.fn(async () => {})

    await expect(
      callReadonlyRpc(
        { rpc: rpcThrown } as unknown as Db,
        "public_organizer",
        { p_campaign_id: "c1" },
        {
          maxRetries: 99,
          sleep,
        }
      )
    ).rejects.toBe(persistent)
    expect(rpcThrown).toHaveBeenCalledTimes(3)
    expect(sleep).toHaveBeenCalledTimes(2)

    const wrapped = makePostgrestSocketError("UND_ERR_SOCKET")
    const rpcWrapped = vi.fn().mockResolvedValue({ data: null, error: wrapped })
    const result = await callReadonlyRpc(
      { rpc: rpcWrapped } as unknown as Db,
      "campaign_transparency_summary",
      { p_campaign_id: "c1" },
      { sleep }
    )
    expect(result).toEqual({ data: null, error: wrapped })
    expect(rpcWrapped).toHaveBeenCalledTimes(3)
  })

  it("never retries Postgres 4xx/5xx/RLS errors on read-only RPCs", async () => {
    const rlsError = { code: "42501", message: "permission denied" }
    const rpc = vi.fn().mockResolvedValue({ data: null, error: rlsError })
    const sleep = vi.fn(async () => {})

    const result = await callReadonlyRpc(
      { rpc } as unknown as Db,
      "discover_campaigns",
      { p_status: "live" },
      { sleep }
    )
    expect(result).toEqual({ data: null, error: rlsError })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it("never retries outer HTTP 4xx/5xx responses even when body text mentions socket errors, and retries status 0 network drops", async () => {
    const sleep = vi.fn(async () => {})
    for (const status of [400, 500, 502, 503]) {
      const rpc = vi.fn().mockResolvedValue({
        data: null,
        status,
        error: { message: "upstream gateway: socket hang up (ECONNRESET)" },
      })
      const result = await callReadonlyRpc(
        { rpc } as unknown as Db,
        "discover_campaigns",
        { p_status: "live" },
        { sleep }
      )
      expect(result.status).toBe(status)
      expect(rpc).toHaveBeenCalledTimes(1)
    }
    expect(sleep).not.toHaveBeenCalled()

    // PostgREST uses status: 0 for caught network errors.
    const networkRpc = vi
      .fn()
      .mockResolvedValueOnce({ data: null, status: 0, error: makePostgrestSocketError("UND_ERR_SOCKET") })
      .mockResolvedValueOnce({ data: [{ campaign_id: "c1", total_count: 1 }], status: 200, error: null })
    const retried = await callReadonlyRpc(
      { rpc: networkRpc } as unknown as Db,
      "discover_campaigns",
      { p_status: "live" },
      { sleep, random: () => Number.NaN, baseDelayMs: 100, jitterMs: 40 }
    )
    expect(retried.status).toBe(200)
    expect(networkRpc).toHaveBeenCalledTimes(2)
    expect(sleep).toHaveBeenCalledWith(100)
  })

  it("sends a non-allowlisted write RPC exactly once even on UND_ERR_SOCKET", async () => {
    const socketErr = makeSocketError("UND_ERR_SOCKET")
    const rpcThrown = vi.fn().mockRejectedValue(socketErr)
    const sleep = vi.fn(async () => {})

    await expect(
      callReadonlyRpc(
        { rpc: rpcThrown } as unknown as Db,
        "create_contribution" as never,
        { p_amount: 100000 },
        { sleep }
      )
    ).rejects.toBe(socketErr)
    expect(rpcThrown).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()

    const wrappedErr = makePostgrestSocketError("UND_ERR_SOCKET")
    const rpcWrapped = vi.fn().mockResolvedValue({ data: null, error: wrappedErr })
    const res = await callReadonlyRpc(
      { rpc: rpcWrapped } as unknown as Db,
      "upsert_campaign_impact_report" as never,
      { p_summary: "hello" },
      { sleep }
    )
    expect(res).toEqual({ data: null, error: wrappedErr })
    expect(rpcWrapped).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it("enforces elapsed-time retry budget on UND_ERR_CONNECT_TIMEOUT and UND_ERR_BODY_TIMEOUT (DOS/Give#1589)", async () => {
    expect(DEFAULT_MAX_RETRY_ELAPSED_MS).toBe(2_500)

    // Thrown UND_ERR_CONNECT_TIMEOUT that already exceeded the default 2.5s budget must NOT retry.
    let clock = 1_000
    const connectTimeoutErr = makeSocketError("UND_ERR_CONNECT_TIMEOUT")
    const rpcConnect = vi.fn(async () => {
      clock += 3_000
      throw connectTimeoutErr
    })
    const sleep = vi.fn(async (ms: number) => {
      clock += ms
    })
    await expect(
      callReadonlyRpc(
        { rpc: rpcConnect } as unknown as Db,
        "discover_campaigns",
        { p_status: "live" },
        {
          sleep,
          now: () => clock,
          random: () => 0,
        }
      )
    ).rejects.toBe(connectTimeoutErr)
    expect(rpcConnect).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()

    // Wrapped UND_ERR_BODY_TIMEOUT that exceeds the budget must NOT retry.
    clock = 0
    const bodyTimeoutWrapped = makePostgrestSocketError("UND_ERR_BODY_TIMEOUT")
    const rpcBody = vi.fn(async () => {
      clock += 2_400
      return { data: null, status: 0, error: bodyTimeoutWrapped }
    })
    const bodyResult = await callReadonlyRpc(
      { rpc: rpcBody } as unknown as Db,
      "public_campaign_organizers",
      { p_campaign_ids: ["c1"] },
      { sleep, now: () => clock, baseDelayMs: 150, jitterMs: 0 }
    )
    expect(bodyResult).toEqual({ data: null, status: 0, error: bodyTimeoutWrapped })
    expect(rpcBody).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()

    // Partial budget: first retry fits inside maxElapsedMs, second retry's backoff would exceed it.
    clock = 0
    const rpcPartial = vi.fn(async () => {
      clock += 100
      throw makeSocketError("UND_ERR_CONNECT_TIMEOUT")
    })
    const delays: number[] = []
    const sleepPartial = vi.fn(async (ms: number) => {
      delays.push(ms)
      clock += ms
    })
    await expect(
      callReadonlyRpc(
        { rpc: rpcPartial } as unknown as Db,
        "public_campaign_statement_freshness",
        { p_campaign_ids: ["c1"] },
        { maxElapsedMs: 1_200, baseDelayMs: 500, jitterMs: 0, sleep: sleepPartial, now: () => clock }
      )
    ).rejects.toThrow("fetch failed")
    expect(rpcPartial).toHaveBeenCalledTimes(2)
    expect(delays).toEqual([500])

    // maxElapsedMs: 0 disables retries completely; NaN falls back to DEFAULT_MAX_RETRY_ELAPSED_MS.
    const rpcZero = vi.fn().mockRejectedValue(makeSocketError("UND_ERR_SOCKET"))
    await expect(
      callReadonlyRpc(
        { rpc: rpcZero } as unknown as Db,
        "public_organizer",
        { p_campaign_id: "c1" },
        { maxElapsedMs: 0, baseDelayMs: 0, jitterMs: 0, sleep, now: () => 0 }
      )
    ).rejects.toThrow("fetch failed")
    expect(rpcZero).toHaveBeenCalledTimes(1)

    let nanClock = 0
    const rpcNan = vi.fn(async () => {
      nanClock += 3_000
      throw makeSocketError("UND_ERR_CONNECT_TIMEOUT")
    })
    await expect(
      callReadonlyRpc(
        { rpc: rpcNan } as unknown as Db,
        "public_organizer",
        { p_campaign_id: "c1" },
        { maxElapsedMs: Number.NaN, baseDelayMs: 0, jitterMs: 0, sleep, now: () => nanClock }
      )
    ).rejects.toThrow("fetch failed")
    expect(rpcNan).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()

    // Non-finite clock delta fails closed without scheduling a retry.
    const rpcBadClock = vi.fn().mockRejectedValue(makeSocketError("UND_ERR_SOCKET"))
    await expect(
      callReadonlyRpc(
        { rpc: rpcBadClock } as unknown as Db,
        "public_organizer",
        { p_campaign_id: "c1" },
        { baseDelayMs: 0, jitterMs: 0, sleep, now: () => Number.NaN }
      )
    ).rejects.toThrow("fetch failed")
    expect(rpcBadClock).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()

    // Non-finite maxRetries fails closed (0 retries) instead of bypassing the retry cap.
    const rpcNanRetries = vi.fn().mockRejectedValue(makeSocketError("UND_ERR_SOCKET"))
    await expect(
      callReadonlyRpc(
        { rpc: rpcNanRetries } as unknown as Db,
        "public_organizer",
        { p_campaign_id: "c1" },
        { maxRetries: Number.NaN, baseDelayMs: 0, jitterMs: 0, sleep, now: () => 0 }
      )
    ).rejects.toThrow("fetch failed")
    expect(rpcNanRetries).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })
})
