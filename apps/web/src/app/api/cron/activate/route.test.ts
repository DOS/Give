import { revalidatePath } from "next/cache"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const SECRET = "0123456789abcdef0123"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  scheduleActivatedMock: vi.fn(),
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/supabase", () => ({
  dbService: () => fakeDb((call) => state.handler(call), state.calls),
}))
vi.mock("@/server/email/campaign-alerts", () => ({
  scheduleActivatedPrelaunchAlerts: (...args: unknown[]) => state.scheduleActivatedMock(...args),
}))

const { GET } = await import("./route")

function request(authorization?: string) {
  const headers: Record<string, string> = {}
  if (authorization !== undefined) headers.authorization = authorization
  return new NextRequest("http://localhost/api/cron/activate", { headers })
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET)
  state.handler = () => undefined
  state.calls.length = 0
  state.scheduleActivatedMock.mockClear()
  vi.mocked(revalidatePath).mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("GET /api/cron/activate", () => {
  it.each([
    ["no header", undefined],
    ["a wrong secret", `Bearer ${SECRET}x`],
    ["the secret without Bearer", SECRET],
  ])("refuses %s without touching the database or revalidating", async (_name, authorization) => {
    const response = await GET(request(authorization))
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: "unauthorized" })
    expect(state.calls).toHaveLength(0)
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("refuses every request when CRON_SECRET is missing or too short", async () => {
    vi.stubEnv("CRON_SECRET", "")
    expect((await GET(request("Bearer "))).status).toBe(401)

    vi.stubEnv("CRON_SECRET", "short")
    expect((await GET(request("Bearer short"))).status).toBe(401)
    expect(state.calls).toHaveLength(0)
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("activates due campaigns, schedules prelaunch launch alerts ONLY for newly activated candidates (no consecutive-run duplicates, supports late activation), and skips revalidation on 0", async () => {
    const ID_A = "11111111-1111-4111-8111-111111111111"
    const ID_B = "22222222-2222-4222-8222-222222222222"
    const ID_C = "33333333-3333-4333-8333-333333333333"
    const campaigns = [
      { id: ID_A, status: "approved", prelaunch_public: true, due: true },
      { id: ID_B, status: "approved", prelaunch_public: false, due: true },
      { id: ID_C, status: "approved", prelaunch_public: true, due: false },
    ]
    state.handler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: campaigns
            .filter((c) => c.status === "approved" && c.prelaunch_public && c.due)
            .map((c) => ({ id: c.id })),
        }
      }
      if (call.target !== "rpc:activate_scheduled_campaigns") return undefined
      const due = campaigns.filter((c) => c.status === "approved" && c.due)
      for (const c of due) c.status = "live"
      return { data: due.length }
    }

    const first = await GET(request(`Bearer ${SECRET}`))
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ activated: 2 })
    expect(state.scheduleActivatedMock).toHaveBeenCalledTimes(1)
    expect(state.scheduleActivatedMock).toHaveBeenCalledWith([ID_A])
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([
      ["/"],
      ["/chien-dich"],
      ["/chien-dich/[slug]", "page"],
      ["/quan-ly/chien-dich"],
      ["/quan-ly/chien-dich/[id]", "page"],
      ["/admin"],
    ])

    // Second consecutive run: A is already live -> zero activations, zero duplicate alerts
    vi.mocked(revalidatePath).mockClear()
    state.scheduleActivatedMock.mockClear()
    const second = await GET(request(`Bearer ${SECRET}`))
    expect(second.status).toBe(200)
    expect(await second.json()).toEqual({ activated: 0 })
    expect(revalidatePath).not.toHaveBeenCalled()
    expect(state.scheduleActivatedMock).not.toHaveBeenCalled()

    // Third run: C becomes due late (even after outage) -> only C is scheduled, never A again
    campaigns[2].due = true
    const third = await GET(request(`Bearer ${SECRET}`))
    expect(third.status).toBe(200)
    expect(await third.json()).toEqual({ activated: 1 })
    expect(state.scheduleActivatedMock).toHaveBeenCalledTimes(1)
    expect(state.scheduleActivatedMock).toHaveBeenCalledWith([ID_C])
    expect(state.calls.filter((c) => c.target === "rpc:activate_scheduled_campaigns")).toHaveLength(3)
    expect(
      op(
        state.calls.find((c) => c.target === "rpc:activate_scheduled_campaigns"),
        "args"
      )
    ).toEqual([undefined])
  })

  it.each([[null], [undefined], ["2"], [-1], [1.5], [Number.NaN], [{}], [[]]])(
    "answers 500 without revalidating on an unexpected RPC result %j",
    async (data) => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {})
      state.handler = () => ({ data })
      try {
        const response = await GET(request(`Bearer ${SECRET}`))
        expect(response.status).toBe(500)
        expect(await response.json()).toEqual({ error: "activation_failed" })
        expect(revalidatePath).not.toHaveBeenCalled()
      } finally {
        spy.mockRestore()
      }
    }
  )

  it("answers 500 without details when the RPC returns an error or throws", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })
      const erred = await GET(request(`Bearer ${SECRET}`))
      expect(erred.status).toBe(500)
      expect(await erred.json()).toEqual({ error: "activation_failed" })
      expect(revalidatePath).not.toHaveBeenCalled()

      state.handler = () => {
        throw new Error("connection reset")
      }
      const thrown = await GET(request(`Bearer ${SECRET}`))
      expect(thrown.status).toBe(500)
      expect(await thrown.json()).toEqual({ error: "activation_failed" })
      expect(revalidatePath).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })
})
