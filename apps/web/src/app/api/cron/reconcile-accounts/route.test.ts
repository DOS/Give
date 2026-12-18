import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { TingeeReconcileSummary } from "@/server/channels/tingee/reconcile"

const CRON_SECRET = "0123456789abcdef0123"
const afterTasks = vi.hoisted(() => [] as Array<() => Promise<unknown> | unknown>)
const metricMock = vi.hoisted(() => vi.fn<(name: string, value: number, tags?: Record<string, string>) => void>())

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

const state = vi.hoisted(() => ({
  reconcileMock: vi.fn<(...args: unknown[]) => Promise<TingeeReconcileSummary>>(),
  createClientMock: vi.fn((..._args: unknown[]) => ({
    getTransactionsPaging: vi.fn(),
    getVaPaging: vi.fn(),
    createDebit: vi.fn(),
  })),
  dbServiceMock: vi.fn(() => ({ from: vi.fn(), rpc: vi.fn() })),
}))

vi.mock("@/lib/supabase", () => ({
  dbService: () => state.dbServiceMock(),
}))

vi.mock("@/server/channels/tingee/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/channels/tingee/client")>()
  return {
    ...actual,
    createTingeeClient: (...args: unknown[]) => state.createClientMock(...args),
  }
})

vi.mock("@/server/channels/tingee/reconcile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/channels/tingee/reconcile")>()
  return {
    ...actual,
    reconcileTingeeAccounts: (...args: unknown[]) => state.reconcileMock(...args),
  }
})

const { GET, MAX_CONTINUATION_HOPS, dynamic, maxDuration } = await import("./route")

function request(authorization?: string, query = "") {
  const headers: Record<string, string> = {}
  if (authorization !== undefined) headers.authorization = authorization
  return new NextRequest(`http://localhost/api/cron/reconcile-accounts${query}`, { headers })
}

function makeSummary(overrides: Partial<TingeeReconcileSummary> = {}): TingeeReconcileSummary {
  return {
    ok: true,
    ranAt: "2026-12-17T19:00:00.000Z",
    accountsScanned: 1,
    accountsFailed: 0,
    accountsSkipped: 0,
    nextCursor: null,
    fetchedCount: 2,
    recordedCount: 1,
    duplicateCount: 1,
    pairedExistingCount: 0,
    conflictCount: 0,
    ambiguousCount: 0,
    cardRefusedCount: 0,
    nonVndRefusedCount: 0,
    rejectedCount: 0,
    inactiveLinksDetected: 0,
    lapsedPlanErrors: 0,
    missingInGiveBeforeRun: 1,
    missingInTingee: 0,
    autoMatchedCount: 2,
    manualMatchedCount: 0,
    matchedCount: 2,
    unmatchedCount: 0,
    autoMatchRate: 1,
    alertsPersisted: 0,
    alertsAlreadyDismissed: 0,
    alertsSuppressedByWebhook: 0,
    alertsPersistenceFailed: 0,
    alertsDroppedByCap: 0,
    accounts: [],
    alerts: [],
    ...overrides,
  }
}

beforeEach(() => {
  afterTasks.length = 0
  vi.stubEnv("CRON_SECRET", CRON_SECRET)
  vi.stubEnv("TINGEE_CLIENT_ID", "give-client-id")
  vi.stubEnv("TINGEE_SECRET_TOKEN", "tingee-super-secret-token-value")
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
  vi.stubEnv("VERCEL_ENV", "production")
  state.reconcileMock.mockReset()
  state.createClientMock.mockClear()
  state.dbServiceMock.mockClear()
  metricMock.mockReset()
  vi.spyOn(console, "info").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("GET /api/cron/reconcile-accounts (DOS/Give#29)", () => {
  it("exports dynamic=force-dynamic and maxDuration=60", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(maxDuration).toBe(60)
  })

  it.each([
    ["no authorization header", undefined],
    ["a wrong bearer secret", `Bearer ${CRON_SECRET}x`],
    ["raw secret without Bearer prefix", CRON_SECRET],
  ])("rejects %s with 401 without touching Tingee or the database", async (_label, authorization) => {
    const response = await GET(request(authorization))
    expect(response.status).toBe(401)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ error: "unauthorized" })
    expect(state.createClientMock).not.toHaveBeenCalled()
    expect(state.reconcileMock).not.toHaveBeenCalled()
  })

  it("rejects requests when CRON_SECRET is unset or too short", async () => {
    vi.stubEnv("CRON_SECRET", "")
    expect((await GET(request("Bearer "))).status).toBe(401)

    vi.stubEnv("CRON_SECRET", "short")
    expect((await GET(request("Bearer short"))).status).toBe(401)
    expect(state.reconcileMock).not.toHaveBeenCalled()
  })

  it("gracefully no-ops with 200 skipped when Tingee is not configured", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")

    const response = await GET(request(`Bearer ${CRON_SECRET}`))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, skipped: "tingee_not_configured" })
    expect(state.createClientMock).not.toHaveBeenCalled()
    expect(state.reconcileMock).not.toHaveBeenCalled()
  })

  it("runs reconcileTingeeAccounts and returns the structured summary", async () => {
    const summary = makeSummary({
      alerts: [
        {
          code: "inactive_link",
          severity: "warning",
          linkId: "link-1",
          receivingAccountId: "acct-1",
          bankBin: "970416",
          tingeeStatus: "inactive",
        },
        {
          code: "card_payment_refused",
          severity: "error",
          linkId: "link-1",
          receivingAccountId: "acct-1",
          bankBin: "970416",
          transactionId: "tx-card-1",
          cashFlowSource: "card",
        },
      ],
      inactiveLinksDetected: 1,
      cardRefusedCount: 1,
      alertsPersisted: 2,
      alertsAlreadyDismissed: 3,
      alertsSuppressedByWebhook: 1,
      alertsPersistenceFailed: 0,
    })
    state.reconcileMock.mockResolvedValue(summary)

    const response = await GET(request(`Bearer ${CRON_SECRET}`))
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const body = await response.json()
    expect(body).toEqual(summary)
    expect(JSON.stringify(body)).not.toContain("tingee-super-secret-token-value")
    expect(state.createClientMock).toHaveBeenCalledTimes(1)
    expect(state.reconcileMock).toHaveBeenCalledTimes(1)
    expect(console.info).toHaveBeenCalledWith(
      "reconcile-accounts completed",
      expect.stringContaining('"alertsPersisted":2')
    )
    expect(console.info).toHaveBeenCalledWith(
      "reconcile-accounts completed",
      expect.stringContaining('"alertsAlreadyDismissed":3')
    )
    expect(console.info).toHaveBeenCalledWith(
      "reconcile-accounts completed",
      expect.stringContaining('"alertsSuppressedByWebhook":1')
    )
    expect(console.info).toHaveBeenCalledWith(
      "reconcile-accounts completed",
      expect.stringContaining('"alertsPersistenceFailed":0')
    )
    expect(console.error).toHaveBeenCalledWith(
      "reconcile-accounts staff alerts",
      expect.stringContaining("card_payment_refused")
    )
    expect(console.warn).toHaveBeenCalledWith(
      "reconcile-accounts staff warnings",
      expect.stringContaining("inactive_link")
    )
  })

  it("returns 503 and schedules a bounded after() continuation hop when forward progress was made", async () => {
    const pivotedCursor = "33333333-3333-4333-8333-333333333333:11111111-1111-4111-8111-111111111111"
    const failedSummary = makeSummary({
      ok: false,
      accountsScanned: 2,
      accountsFailed: 1,
      accountsSkipped: 2,
      nextCursor: pivotedCursor,
      accounts: [
        {
          linkId: "33333333-3333-4333-8333-333333333333",
          receivingAccountId: "acct-1",
          bankBin: "970416",
          linkHealth: "active",
          windowStart: "2026-12-14T19:00:00.000Z",
          windowEnd: "2026-12-17T19:00:00.000Z",
          windowsFetched: 1,
          truncated: false,
          incomplete: false,
          fetchedCount: 0,
          recordedCount: 0,
          duplicateCount: 0,
          pairedExistingCount: 0,
          conflictCount: 0,
          ambiguousCount: 0,
          cardRefusedCount: 0,
          nonVndRefusedCount: 0,
          rejectedCount: 0,
          autoMatchedCount: 0,
          manualMatchedCount: 0,
          matchedCount: 0,
          unmatchedCount: 0,
          autoMatchRate: null,
          missingInGiveBeforeRun: 0,
          missingInTingee: 0,
          dailyDiscrepancies: [],
        },
      ],
    })
    state.reconcileMock.mockResolvedValue(failedSummary)
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, status: 200 } as Response)

    const response = await GET(request(`Bearer ${CRON_SECRET}`, "?lookbackDays=14"))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual(failedSummary)
    expect(state.reconcileMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        lookbackDays: 14,
      })
    )

    expect(afterTasks).toHaveLength(1)
    await afterTasks[0]()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSpy.mock.calls[0]
    expect(String(url)).toBe(
      `https://give.vn/api/cron/reconcile-accounts?cursor=${encodeURIComponent(pivotedCursor)}&hop=1&lookbackDays=14`
    )
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${CRON_SECRET}`)
  })

  it("does not chain continuation when zero forward progress was made or MAX_CONTINUATION_HOPS is reached", async () => {
    const pivotedCursor = "33333333-3333-4333-8333-333333333333:11111111-1111-4111-8111-111111111111"
    state.reconcileMock.mockResolvedValue(
      makeSummary({
        ok: false,
        accountsFailed: 1,
        accountsSkipped: 1,
        nextCursor: pivotedCursor,
        accounts: [],
      })
    )

    const resNoProgress = await GET(request(`Bearer ${CRON_SECRET}`))
    expect(resNoProgress.status).toBe(503)
    expect(afterTasks).toHaveLength(0)

    const resMaxHop = await GET(
      request(`Bearer ${CRON_SECRET}`, `?cursor=${pivotedCursor}&hop=${MAX_CONTINUATION_HOPS}`)
    )
    expect(resMaxHop.status).toBe(503)
    expect(afterTasks).toHaveLength(0)

    // On a Preview deployment whose NEXT_PUBLIC_SITE_URL points at Production, never dispatch CRON_SECRET cross-origin.
    vi.stubEnv("VERCEL_ENV", "preview")
    state.reconcileMock.mockResolvedValue(
      makeSummary({
        ok: false,
        accountsScanned: 2,
        accountsFailed: 1,
        accountsSkipped: 1,
        nextCursor: pivotedCursor,
        accounts: [
          {
            linkId: "33333333-3333-4333-8333-333333333333",
            receivingAccountId: "acct-1",
            bankBin: "970416",
            linkHealth: "active",
            windowStart: "2026-12-14T19:00:00.000Z",
            windowEnd: "2026-12-17T19:00:00.000Z",
            windowsFetched: 1,
            truncated: false,
            incomplete: false,
            fetchedCount: 0,
            recordedCount: 0,
            duplicateCount: 0,
            pairedExistingCount: 0,
            conflictCount: 0,
            ambiguousCount: 0,
            cardRefusedCount: 0,
            nonVndRefusedCount: 0,
            rejectedCount: 0,
            autoMatchedCount: 0,
            manualMatchedCount: 0,
            matchedCount: 0,
            unmatchedCount: 0,
            autoMatchRate: null,
            missingInGiveBeforeRun: 0,
            missingInTingee: 0,
            dailyDiscrepancies: [],
          },
        ],
      })
    )
    const resPreview = await GET(request(`Bearer ${CRON_SECRET}`))
    expect(resPreview.status).toBe(503)
    expect(afterTasks).toHaveLength(0)
  })

  it("rejects invalid lookbackDays, cursor, or hop query parameters with 400", async () => {
    expect((await GET(request(`Bearer ${CRON_SECRET}`, "?lookbackDays=99"))).status).toBe(400)
    expect((await GET(request(`Bearer ${CRON_SECRET}`, "?cursor=not-a-uuid"))).status).toBe(400)
    expect(
      (await GET(request(`Bearer ${CRON_SECRET}`, "?cursor=not-a-uuid:11111111-1111-4111-8111-111111111111"))).status
    ).toBe(400)
    expect((await GET(request(`Bearer ${CRON_SECRET}`, `?hop=${MAX_CONTINUATION_HOPS + 1}`))).status).toBe(400)
    expect(state.reconcileMock).not.toHaveBeenCalled()
  })

  it("returns 500 without leaking raw secrets or internal error text on failure", async () => {
    state.reconcileMock.mockRejectedValue(new Error("internal secret tingee-super-secret-token-value"))

    const response = await GET(request(`Bearer ${CRON_SECRET}`))
    expect(response.status).toBe(500)
    const body = await response.json()
    expect(body).toEqual({ error: "reconcile_failed" })
    expect(JSON.stringify(body)).not.toContain("tingee-super-secret-token-value")
    expect(console.error).toHaveBeenCalledWith("reconcile-accounts failed", "Error")
  })

  it("emits bounded zero-PII Vercel Custom Metrics once per reconcile run without altering HTTP responses (DOS/Give#893)", async () => {
    const allowedTagKeys = new Set(["outcome", "mode"])
    const assertTagsClean = () => {
      for (const [, , tags] of metricMock.mock.calls) {
        for (const [k, v] of Object.entries(tags ?? {})) {
          expect(allowedTagKeys.has(k)).toBe(true)
          expect(v).not.toContain("tingee-super-secret-token-value")
          expect(v).not.toContain(CRON_SECRET)
          expect(v).not.toContain("link-1")
          expect(v).not.toContain("acct-1")
        }
      }
    }

    // 1. Successful run -> 4 metrics total (run, duration_ms, matched, alerts)
    state.reconcileMock.mockResolvedValue(
      makeSummary({
        ok: true,
        autoMatchedCount: 14,
        alertsPersisted: 3,
      })
    )
    const okRes = await GET(request(`Bearer ${CRON_SECRET}`))
    expect(okRes.status).toBe(200)
    expect(metricMock).toHaveBeenCalledTimes(4)
    expect(metricMock).toHaveBeenNthCalledWith(1, "tingee.reconcile.run", 1, { outcome: "ok" })
    expect(metricMock.mock.calls[1][0]).toBe("tingee.reconcile.duration_ms")
    expect(metricMock.mock.calls[1][1]).toBeGreaterThanOrEqual(0)
    expect(metricMock.mock.calls[1][2]).toEqual({ outcome: "ok" })
    expect(metricMock).toHaveBeenNthCalledWith(3, "tingee.reconcile.matched", 14, { mode: "auto" })
    expect(metricMock).toHaveBeenNthCalledWith(4, "tingee.reconcile.alerts", 3, { outcome: "ok" })
    assertTagsClean()

    // 2. Partial error without continuation -> outcome = partial_error
    metricMock.mockClear()
    state.reconcileMock.mockResolvedValue(
      makeSummary({
        ok: false,
        accountsFailed: 1,
        autoMatchedCount: 5,
        alertsPersisted: 2,
      })
    )
    const partialRes = await GET(request(`Bearer ${CRON_SECRET}`))
    expect(partialRes.status).toBe(503)
    expect(metricMock).toHaveBeenCalledTimes(4)
    expect(metricMock).toHaveBeenNthCalledWith(1, "tingee.reconcile.run", 1, { outcome: "partial_error" })
    expect(metricMock).toHaveBeenNthCalledWith(3, "tingee.reconcile.matched", 5, { mode: "auto" })
    expect(metricMock).toHaveBeenNthCalledWith(4, "tingee.reconcile.alerts", 2, { outcome: "partial_error" })
    assertTagsClean()

    // 3. Unauthorized -> 2 metrics (run + duration_ms)
    metricMock.mockClear()
    const unauthRes = await GET(request(undefined))
    expect(unauthRes.status).toBe(401)
    expect(metricMock).toHaveBeenCalledTimes(2)
    expect(metricMock).toHaveBeenNthCalledWith(1, "tingee.reconcile.run", 1, { outcome: "unauthorized" })
    assertTagsClean()

    // 4. Skipped (Tingee unconfigured) -> 2 metrics
    metricMock.mockClear()
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    const skipRes = await GET(request(`Bearer ${CRON_SECRET}`))
    expect(skipRes.status).toBe(200)
    expect(metricMock).toHaveBeenCalledTimes(2)
    expect(metricMock).toHaveBeenNthCalledWith(1, "tingee.reconcile.run", 1, { outcome: "skipped_unconfigured" })
    assertTagsClean()

    // 5. Metric transport throwing never breaks HTTP 200 or summary payload
    vi.stubEnv("TINGEE_CLIENT_ID", "give-client-id")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "tingee-super-secret-token-value")
    metricMock.mockReset()
    metricMock.mockImplementation(() => {
      throw new Error("metrics transport unavailable")
    })
    state.reconcileMock.mockResolvedValue(makeSummary({ ok: true, autoMatchedCount: 1, alertsPersisted: 0 }))
    const resilientRes = await GET(request(`Bearer ${CRON_SECRET}`))
    expect(resilientRes.status).toBe(200)
    expect((await resilientRes.json()).ok).toBe(true)
  })
})
