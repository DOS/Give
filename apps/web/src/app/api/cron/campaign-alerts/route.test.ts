import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const SECRET = "0123456789abcdef0123"
const CAMPAIGN_1 = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_2 = "22222222-2222-4222-8222-222222222222"
const SUB_1 = "33333333-3333-4333-8333-333333333333"
const SUB_2 = "44444444-4444-4444-8444-444444444444"

const afterTasks = vi.hoisted(() => [] as Array<() => Promise<unknown> | unknown>)
const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  fanOutResult: {
    sent: 1,
    failed: 0,
    skipped: 0,
    pages: 1,
    stoppedReason: "completed" as "completed" | "throttled" | "budget_exhausted" | "error",
    nextCursor: null as string | null,
  },
  fanOutMock: vi.fn(),
  dispatchMock: vi.fn(async (..._args: unknown[]) => true),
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

vi.mock("@/server/email/campaign-alerts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/email/campaign-alerts")>()
  return {
    ...actual,
    fanOutCampaignEmailAlert: (...args: unknown[]) => {
      state.fanOutMock(...args)
      return Promise.resolve(state.fanOutResult)
    },
    dispatchCampaignAlertContinuation: (...args: unknown[]) => state.dispatchMock(...args),
  }
})

const { POST } = await import("./route")

function req(body: unknown, auth?: string) {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (auth !== undefined) headers.authorization = auth
  return new NextRequest("https://give.vn/api/cron/campaign-alerts", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET)
  afterTasks.length = 0
  state.calls.length = 0
  state.fanOutMock.mockClear()
  state.dispatchMock.mockClear()
  state.fanOutResult = {
    sent: 1,
    failed: 0,
    skipped: 0,
    pages: 1,
    stoppedReason: "completed",
    nextCursor: SUB_2,
  }
  state.handler = (call) => {
    if (call.target === "campaigns") {
      return {
        data: {
          id: CAMPAIGN_1,
          slug: "xay-truong-ban-may",
          title: "Xây trường Bản Mây",
          status: "live",
          prelaunch_public: true,
          starts_at: "2026-01-01T00:00:00Z",
        },
      }
    }
    return undefined
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("POST /api/cron/campaign-alerts (DOS/Give#1178)", () => {
  it("refuses unauthorized requests and malformed payloads", async () => {
    expect((await POST(req({}))).status).toBe(401)
    expect((await POST(req({ campaignId: "bad" }, `Bearer ${SECRET}`))).status).toBe(400)
    expect(
      (
        await POST(
          req(
            {
              campaignId: CAMPAIGN_1,
              kind: "campaign_update",
              eventKey: "upd-1",
              startAfterId: SUB_1,
              hop: 99,
            },
            `Bearer ${SECRET}`
          )
        )
      ).status
    ).toBe(400)
    expect(state.fanOutMock).not.toHaveBeenCalled()
  })

  it("resumes fan-out from startAfterId and schedules the next hop with backoff when throttled", async () => {
    state.fanOutResult = {
      sent: 2,
      failed: 1,
      skipped: 0,
      pages: 1,
      stoppedReason: "throttled",
      nextCursor: SUB_2,
    }

    const res = await POST(
      req(
        {
          campaignId: CAMPAIGN_1,
          kind: "campaign_launched",
          eventKey: `launch-${CAMPAIGN_1}`,
          startAfterId: SUB_1,
          hop: 1,
          remainingCampaignIds: [CAMPAIGN_2],
          backoffMs: 0,
        },
        `Bearer ${SECRET}`
      )
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      ok: true,
      hop: 1,
      continuationScheduled: true,
      stoppedReason: "throttled",
      nextCursor: SUB_2,
    })
    expect(state.fanOutMock).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: CAMPAIGN_1,
        startAfterId: SUB_1,
      })
    )
    expect(afterTasks).toHaveLength(1)
    await afterTasks[0]()
    expect(state.dispatchMock).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: CAMPAIGN_1,
        startAfterId: SUB_2,
        hop: 2,
        remainingCampaignIds: [CAMPAIGN_2],
        backoffMs: 2_000,
      }),
      expect.objectContaining({ requestOrigin: "https://give.vn" })
    )
  })

  it("hands off remainingCampaignIds to the next hop after finishing the current campaign", async () => {
    const res = await POST(
      req(
        {
          campaignId: CAMPAIGN_1,
          kind: "campaign_launched",
          eventKey: `launch-${CAMPAIGN_1}`,
          startAfterId: null,
          hop: 1,
          remainingCampaignIds: [CAMPAIGN_2],
        },
        `Bearer ${SECRET}`
      )
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, continuationScheduled: true, stoppedReason: "completed" })
    expect(afterTasks).toHaveLength(1)
    await afterTasks[0]()
    expect(state.dispatchMock).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: CAMPAIGN_2,
        kind: "campaign_launched",
        startAfterId: null,
        hop: 2,
        remainingCampaignIds: [],
      }),
      expect.anything()
    )
  })
})
