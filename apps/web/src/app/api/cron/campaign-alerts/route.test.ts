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
    stoppedReason: "completed" as "completed" | "throttled" | "held" | "budget_exhausted" | "transient_error" | "error",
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
        // Cursor advanced (SUB_1 -> SUB_2), so consecutive stalled hop resets to 1
        hop: 1,
        remainingCampaignIds: [CAMPAIGN_2],
        backoffMs: 2_000,
      }),
      expect.objectContaining({ requestOrigin: "https://give.vn" })
    )
  })

  it("strips Markdown from a re-read update body once and forwards the plain excerpt to the next hop (DOS/Give#1474)", async () => {
    const campaignHandler = state.handler
    state.handler = (call) =>
      call.target === "campaign_updates"
        ? {
            data: {
              title: "Đợt 1",
              body: "## Đợt 1\n\n**Đã trao** 50 phần quà, xem [sao kê](https://sheet.example/s)",
              visibility: "public",
            },
          }
        : campaignHandler(call)
    state.fanOutResult = { ...state.fanOutResult, stoppedReason: "throttled" }

    const payload = {
      campaignId: CAMPAIGN_1,
      kind: "campaign_update",
      eventKey: "upd-1",
      startAfterId: SUB_1,
      hop: 1,
    }
    const res = await POST(req({ ...payload, updateId: CAMPAIGN_2 }, `Bearer ${SECRET}`))
    expect(res.status).toBe(200)
    for (const task of afterTasks) await task()

    const plain = "Đợt 1 Đã trao 50 phần quà, xem sao kê"
    expect(state.fanOutMock).toHaveBeenCalledWith(expect.objectContaining({ updateExcerpt: plain }))
    expect(state.dispatchMock.mock.calls[0]?.[0]).toMatchObject({ updateTitle: "Đợt 1", updateExcerpt: plain })
  })

  it("caps updateTitle and updateExcerpt by code points without splitting an emoji (DOS/Give#1491)", async () => {
    const parse = async (updateTitle: string, updateExcerpt: string) => {
      state.fanOutMock.mockClear()
      const res = await POST(
        req(
          { campaignId: CAMPAIGN_1, kind: "campaign_update", eventKey: "upd-1", hop: 1, updateTitle, updateExcerpt },
          `Bearer ${SECRET}`
        )
      )
      expect(res.status).toBe(200)
      return state.fanOutMock.mock.calls[0]?.[0] as { updateTitle: string; updateExcerpt: string }
    }

    // The emoji's surrogate pair straddles UTF-16 index 200 / 500.
    const straddling = await parse(`${"a".repeat(199)}🌱tail`, `${"b".repeat(499)}🌱tail`)
    expect(straddling.updateTitle).toBe(`${"a".repeat(199)}🌱`)
    expect(straddling.updateExcerpt).toBe(`${"b".repeat(499)}🌱`)

    // The odd offset makes the UTF-16 pre-cap itself cut a pair in half.
    const oversized = await parse(`a${"🌱".repeat(5_000)}`, `b${"🌱".repeat(5_000)}`)
    expect(oversized.updateTitle).toBe(`a${"🌱".repeat(199)}`)
    expect(oversized.updateExcerpt).toBe(`b${"🌱".repeat(499)}`)

    // Crafted unpaired lone surrogates are sanitized to U+FFFD for well-formed UTF-16 output (DOS/Give#1502).
    const loneSurrogates = await parse("Đợt 1 \uD83D báo cáo 🌱", "\uDC00nội dung \uD800 cuối 🌱")
    expect(loneSurrogates.updateTitle).toBe("Đợt 1 \uFFFD báo cáo 🌱")
    expect(loneSurrogates.updateExcerpt).toBe("\uFFFDnội dung \uFFFD cuối 🌱")
    expect(loneSurrogates.updateTitle.isWellFormed()).toBe(true)
    expect(loneSurrogates.updateExcerpt.isWellFormed()).toBe(true)
  })

  it("hands off remainingCampaignIds with a fresh hop=1 counter after finishing the current campaign", async () => {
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
        hop: 1,
        remainingCampaignIds: [],
      }),
      expect.anything()
    )
  })

  it("retries transient_error and lookup errors while preserving remainingCampaignIds, hands off remainingCampaignIds on fatal error, and stops burning hops on daily quota held", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})

    // 1. transient_error with no cursor progress increments stalled hop (1 -> 2)
    state.fanOutResult = {
      sent: 0,
      failed: 1,
      skipped: 0,
      pages: 1,
      stoppedReason: "transient_error",
      nextCursor: SUB_1,
    }
    const transientRes = await POST(
      req(
        {
          campaignId: CAMPAIGN_1,
          kind: "campaign_launched",
          eventKey: `launch-${CAMPAIGN_1}`,
          startAfterId: SUB_1,
          hop: 1,
          remainingCampaignIds: [CAMPAIGN_2],
        },
        `Bearer ${SECRET}`
      )
    )
    expect(transientRes.status).toBe(200)
    expect(await transientRes.json()).toMatchObject({ ok: true, continuationScheduled: true })
    await afterTasks[0]()
    expect(state.dispatchMock).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: CAMPAIGN_1,
        startAfterId: SUB_1,
        hop: 2,
        remainingCampaignIds: [CAMPAIGN_2],
        backoffMs: 2_000,
      }),
      expect.anything()
    )

    // 2. fatal error on current campaign still hands off remainingCampaignIds with hop=1
    afterTasks.length = 0
    state.dispatchMock.mockClear()
    state.fanOutResult = {
      sent: 0,
      failed: 0,
      skipped: 0,
      pages: 0,
      stoppedReason: "error",
      nextCursor: null,
    }
    const errRes = await POST(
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
    expect(errRes.status).toBe(500)
    expect(await errRes.json()).toMatchObject({ ok: false, continuationScheduled: true })
    await afterTasks[0]()
    expect(state.dispatchMock).toHaveBeenCalledWith(
      expect.objectContaining({ campaignId: CAMPAIGN_2, hop: 1, remainingCampaignIds: [] }),
      expect.anything()
    )

    // 3. daily quota held does NOT burn rapid continuation hops
    afterTasks.length = 0
    state.dispatchMock.mockClear()
    state.fanOutResult = {
      sent: 0,
      failed: 1,
      skipped: 0,
      pages: 1,
      stoppedReason: "held",
      nextCursor: SUB_1,
    }
    const heldRes = await POST(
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
    expect(heldRes.status).toBe(500)
    expect(await heldRes.json()).toMatchObject({ ok: false, continuationScheduled: false, stoppedReason: "held" })
    expect(afterTasks).toHaveLength(0)

    // 4. transient campaign lookup failure schedules retry hop preserving cursor & remainingCampaignIds
    afterTasks.length = 0
    state.dispatchMock.mockClear()
    state.handler = () => ({ error: { code: "57014", message: "timeout" } })
    const lookupErrRes = await POST(
      req(
        {
          campaignId: CAMPAIGN_1,
          kind: "campaign_launched",
          eventKey: `launch-${CAMPAIGN_1}`,
          startAfterId: SUB_1,
          hop: 1,
          remainingCampaignIds: [CAMPAIGN_2],
        },
        `Bearer ${SECRET}`
      )
    )
    expect(lookupErrRes.status).toBe(500)
    expect(await lookupErrRes.json()).toMatchObject({ error: "campaign_lookup_failed", continuationScheduled: true })
    await afterTasks[0]()
    expect(state.dispatchMock).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: CAMPAIGN_1,
        startAfterId: SUB_1,
        hop: 2,
        remainingCampaignIds: [CAMPAIGN_2],
        backoffMs: 2_000,
      }),
      expect.anything()
    )
  })

  it("checks dispatchCampaignAlertContinuation boolean return value and logs structured PII-free diagnostics on failure (DOS/Give#1424)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      state.dispatchMock.mockResolvedValueOnce(false)
      state.fanOutResult = {
        sent: 3,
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
            kind: "campaign_update",
            eventKey: "upd-handoff-fail",
            startAfterId: SUB_1,
            hop: 1,
            updateTitle: "Báo cáo 0901234567",
            updateExcerpt: "Liên hệ test@example.com",
            remainingCampaignIds: [CAMPAIGN_2],
          },
          `Bearer ${SECRET}`
        )
      )
      expect(res.status).toBe(200)
      expect(res.headers.get("x-give-continuation-handled")).toBe("1")
      expect(afterTasks).toHaveLength(1)
      await afterTasks[0]()

      expect(errorSpy).toHaveBeenCalledWith(
        "campaign_alerts.continuation_handoff_failed",
        expect.objectContaining({
          source: "continuation_fanout_resume",
          campaignId: CAMPAIGN_1,
          kind: "campaign_update",
          hop: 1,
          nextCursor: SUB_2,
          remainingCount: 1,
        })
      )
      const serialized = JSON.stringify(errorSpy.mock.calls)
      expect(serialized).not.toContain("0901234567")
      expect(serialized).not.toContain("test@example.com")
    } finally {
      errorSpy.mockRestore()
    }
  })
})
