import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Result } from "@/test/fake-db"

const SECRET = "0123456789abcdef0123"

const state = vi.hoisted(() => ({
  calls: [] as unknown[],
  answer: {} as unknown,
  subscriberAnswer: { data: [{ purged_unconfirmed: 2, purged_unsubscribed: 1 }] } as unknown,
}))

vi.mock("@/lib/supabase", () => ({
  dbService: () =>
    fakeDb(
      (call) =>
        call.target === "rpc:purge_expired_campaign_email_subscribers"
          ? (state.subscriberAnswer as Result)
          : (state.answer as Result),
      state.calls as Call[]
    ),
}))

const { GET } = await import("./route")
const { purgeUntilDone } = await import("@/server/email/purge")

function request(authorization?: string) {
  const headers: Record<string, string> = {}
  if (authorization !== undefined) headers.authorization = authorization
  return new NextRequest("http://localhost/api/cron/purge-outbox", { headers })
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET)
  state.calls = []
  state.subscriberAnswer = { data: [{ purged_unconfirmed: 2, purged_unsubscribed: 1 }] }
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("GET /api/cron/purge-outbox", () => {
  it("refuses a request without the cron secret", async () => {
    expect((await GET(request())).status).toBe(401)
    expect(state.calls).toHaveLength(0)
  })

  it("runs outbox and expired campaign email subscriber purges and returns their counts", async () => {
    state.answer = { data: { deleted_accounts: 1, cleared: 20, expired_tokens: 3, more: false } }
    const response = await GET(request(`Bearer ${SECRET}`))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      deleted_accounts: 1,
      cleared: 20,
      expired_tokens: 3,
      calls: 1,
      more: false,
      purged_unconfirmed: 2,
      purged_unsubscribed: 1,
    })
    expect((state.calls as Call[]).map((c) => c.target)).toEqual([
      "rpc:purge_outbox",
      "rpc:purge_expired_campaign_email_subscribers",
    ])
    expect(op(state.calls[0] as Call, "args")).toEqual([undefined])
  })

  it("calls again while there is more, and stops at its time budget", async () => {
    state.answer = { data: { deleted_accounts: 0, cleared: 1000, expired_tokens: 0, more: true } }
    let t = 0
    const response = await purgeUntilDone(() => {
      t += 10_000
      return t
    })
    const body = await response.json()
    expect(body).toMatchObject({ cleared: 4000, calls: 4, more: true })
    expect(state.calls).toHaveLength(4)
  })

  it("answers 500 when the purge fails or answers unexpectedly", async () => {
    state.answer = { error: { code: "57014", message: "timeout" } }
    expect((await GET(request(`Bearer ${SECRET}`))).status).toBe(500)
    state.answer = { data: [] }
    expect((await GET(request(`Bearer ${SECRET}`))).status).toBe(500)

    // Subscriber retention purge failure must also surface as 500 (never silently 200)
    state.answer = { data: { deleted_accounts: 0, cleared: 0, expired_tokens: 0, more: false } }
    state.subscriberAnswer = { error: { code: "57014", message: "timeout" } }
    const subErr = await GET(request(`Bearer ${SECRET}`))
    expect(subErr.status).toBe(500)
    expect(await subErr.json()).toMatchObject({ error: "subscriber_purge_failed" })
  })
})
