import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const afterTasks = vi.hoisted(() => [] as Array<() => Promise<unknown> | unknown>)
const afterMock = vi.hoisted(() =>
  vi.fn((task: () => Promise<unknown> | unknown) => {
    afterTasks.push(task)
  })
)

const state = vi.hoisted(() => ({
  handler: (() => ({ data: true })) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as Array<string | undefined>,
  dbServiceMock: vi.fn(),
}))

vi.mock("next/server", () => ({
  after: afterMock,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: vi.fn((token?: string) => {
    state.dbAsTokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  }),
  dbService: state.dbServiceMock,
}))

const { ONBOARDING_RPC_TIMEOUT_MS, scheduleGiveWelcomeEmail, scheduleOrganizerWelcomeEmail } =
  await import("./onboarding")

beforeEach(() => {
  afterTasks.length = 0
  afterMock.mockClear()
  afterMock.mockImplementation((task: () => Promise<unknown> | unknown) => {
    afterTasks.push(task)
  })
  state.calls.length = 0
  state.dbAsTokens.length = 0
  state.handler = () => ({ data: true })
  state.dbServiceMock.mockClear()
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("onboarding email scheduling (DOS/Give#962)", () => {
  it("schedules give_welcome and organizer_welcome via after() using dbAs(token) with a 3s AbortSignal and zero dbService()", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout")
    scheduleGiveWelcomeEmail("jwt-secret-give")
    scheduleOrganizerWelcomeEmail("jwt-secret-org")

    expect(afterTasks).toHaveLength(2)
    expect(state.calls).toHaveLength(0)

    await afterTasks[0]()
    await afterTasks[1]()

    expect(state.dbAsTokens).toEqual(["jwt-secret-give", "jwt-secret-org"])
    expect(state.dbServiceMock).not.toHaveBeenCalled()
    expect(timeoutSpy).toHaveBeenCalledWith(ONBOARDING_RPC_TIMEOUT_MS)
    expect(ONBOARDING_RPC_TIMEOUT_MS).toBe(3_000)
    expect(state.calls.map((c) => c.target)).toEqual([
      "rpc:enqueue_give_welcome_email",
      "rpc:enqueue_organizer_welcome_email",
    ])
    expect(op(state.calls[0], "abortSignal")?.[0]).toBeInstanceOf(AbortSignal)
    expect(op(state.calls[1], "abortSignal")?.[0]).toBeInstanceOf(AbortSignal)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it("ignores blank access tokens without calling after()", () => {
    scheduleGiveWelcomeEmail("   ")
    scheduleOrganizerWelcomeEmail("")
    expect(afterTasks).toHaveLength(0)
    expect(afterMock).not.toHaveBeenCalled()
  })

  it.each(["PGRST202", "42883"])(
    "silently tolerates missing-function code %s before DOS.Me migration is live",
    async (code) => {
      state.handler = () => ({ error: { code, message: "Could not find the function" } })
      scheduleGiveWelcomeEmail("jwt-secret-token")
      await afterTasks[0]()
      expect(console.warn).not.toHaveBeenCalled()
    }
  )

  it("logs a sanitized non-secret warning on unexpected RPC errors or thrown exceptions without rejecting", async () => {
    state.handler = () => ({ error: { code: "57014", message: "jwt-secret-token leaked in message" } })
    scheduleGiveWelcomeEmail("jwt-secret-token")
    await afterTasks[0]()

    expect(console.warn).toHaveBeenCalledWith("email.onboarding.enqueue_failed", {
      rpc: "enqueue_give_welcome_email",
      code: "57014",
    })
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("jwt-secret-token")

    vi.mocked(console.warn).mockClear()
    afterTasks.length = 0
    state.handler = () => {
      throw new DOMException("Timed out with jwt-secret-token", "TimeoutError")
    }
    scheduleOrganizerWelcomeEmail("jwt-secret-token")
    await expect(afterTasks[0]()).resolves.toBeUndefined()
    expect(console.warn).toHaveBeenCalledWith("email.onboarding.enqueue_failed", {
      rpc: "enqueue_organizer_welcome_email",
      error: "TimeoutError",
    })
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("jwt-secret-token")
  })

  it("fails open without throwing when after() throws outside request scope", () => {
    afterMock.mockImplementationOnce(() => {
      throw new Error("`after` was called outside a request scope")
    })
    expect(() => scheduleGiveWelcomeEmail("jwt-secret-token")).not.toThrow()
    expect(console.warn).toHaveBeenCalledWith("email.onboarding.schedule_failed", {
      rpc: "enqueue_give_welcome_email",
      error: "Error",
    })
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("jwt-secret-token")
  })
})
