import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const agentOptions = vi.hoisted((): unknown[] => [])
const closeSpy = vi.hoisted(() => vi.fn(async () => {}))

vi.mock("server-only", () => ({}))
vi.mock("undici", () => ({
  Agent: class {
    constructor(options: unknown) {
      agentOptions.push(options)
    }
    close() {
      return closeSpy()
    }
  },
}))

import { dispatchCampaignAlertContinuation } from "./campaign-alerts"

describe("continuation connect timeout (#1446)", () => {
  beforeEach(() => {
    agentOptions.length = 0
    closeSpy.mockClear()
  })

  afterEach(() => vi.restoreAllMocks())

  it("creates a short-lived 3 s connect-timeout agent per dispatch (never at import) and closes it in finally", async () => {
    expect(agentOptions).toEqual([])
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }))

    const ok = await dispatchCampaignAlertContinuation(
      { campaignId: "11111111-1111-4111-8111-111111111111", kind: "campaign_update", eventKey: "e", hop: 1 } as never,
      {
        env: { CRON_SECRET: "s", NEXT_PUBLIC_SITE_URL: "https://give.vn" } as never,
        fetchImpl: fetchImpl as typeof fetch,
      }
    )

    expect(ok).toBe(true)
    expect(agentOptions).toEqual([
      {
        connect: { timeout: 3_000 },
        connections: 1,
        pipelining: 1,
        keepAliveTimeout: 1_000,
      },
    ])
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ dispatcher: expect.anything() })
    )
    expect(closeSpy).toHaveBeenCalledTimes(1)
  })

  it("closes the owned agent even when dispatch fails, and supports an injected custom dispatcher without creating one", async () => {
    const failingFetch = vi.fn(async () => {
      throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })
    })

    const failed = await dispatchCampaignAlertContinuation(
      { campaignId: "11111111-1111-4111-8111-111111111111", kind: "campaign_update", eventKey: "e2", hop: 1 } as never,
      {
        env: { CRON_SECRET: "s", NEXT_PUBLIC_SITE_URL: "https://give.vn" } as never,
        fetchImpl: failingFetch as typeof fetch,
        maxAttempts: 1,
        retryDelayMs: 0,
      }
    )

    expect(failed).toBe(false)
    expect(agentOptions).toHaveLength(1)
    expect(closeSpy).toHaveBeenCalledTimes(1)

    const customDispatcher = { custom: true }
    const okFetch = vi.fn(async () => new Response(null, { status: 200 }))
    const injectedOk = await dispatchCampaignAlertContinuation(
      { campaignId: "11111111-1111-4111-8111-111111111111", kind: "campaign_update", eventKey: "e3", hop: 1 } as never,
      {
        env: { CRON_SECRET: "s", NEXT_PUBLIC_SITE_URL: "https://give.vn" } as never,
        fetchImpl: okFetch as typeof fetch,
        dispatcher: customDispatcher,
      }
    )

    expect(injectedOk).toBe(true)
    expect(agentOptions).toHaveLength(1)
    expect(closeSpy).toHaveBeenCalledTimes(1)
    expect(okFetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ dispatcher: customDispatcher }))
  })
})
