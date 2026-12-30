import { afterEach, describe, expect, it, vi } from "vitest"

const agentOptions = vi.hoisted((): unknown[] => [])

vi.mock("server-only", () => ({}))
vi.mock("undici", () => ({
  Agent: class {
    constructor(options: unknown) {
      agentOptions.push(options)
    }
  },
}))

import { dispatchCampaignAlertContinuation } from "./campaign-alerts"

describe("continuation connect timeout (#1446)", () => {
  afterEach(() => vi.restoreAllMocks())

  it("dispatches through an agent whose 3 s connect timeout fires before the 8 s abort", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }))

    await dispatchCampaignAlertContinuation(
      { campaignId: "11111111-1111-4111-8111-111111111111", kind: "campaign_update", eventKey: "e", hop: 1 } as never,
      {
        env: { CRON_SECRET: "s", NEXT_PUBLIC_SITE_URL: "https://give.vn" } as never,
        fetchImpl: fetchImpl as typeof fetch,
      }
    )

    expect(agentOptions).toEqual([{ connect: { timeout: 3_000 } }])
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ dispatcher: expect.anything() })
    )
  })
})
