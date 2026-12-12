import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

vi.mock("@/lib/auth/session", () => ({
  getSession: async () => null,
}))

vi.mock("@/lib/admin-queues", () => ({
  getCachedAdminRoles: async () => ({ moderates: false, finance: false, admin: false }),
}))

const { ASSISTANT_SESSION_HEADER } = await import("@/lib/dosclaw-chat/types")
const { resetAssistantChatStateForTest } = await import("@/server/dosclaw-chat")
const { POST: createSessionPOST } = await import("../sessions/route")
const { GET: eventsGET } = await import("./route")

beforeEach(() => {
  resetAssistantChatStateForTest()
})

describe("GET /api/assistant/events", () => {
  it("rejects missing header (even if token is passed in query string) with 401", async () => {
    const created = await createSessionPOST(
      new NextRequest("https://beta.give.vn/api/assistant/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://beta.give.vn",
          "sec-fetch-site": "same-origin",
          "x-real-ip": "203.0.113.60",
        },
        body: JSON.stringify({ mode: "public" }),
      })
    )
    const { sessionToken } = (await created.json()) as { sessionToken: string }

    // Token in query string MUST NOT be accepted
    const queryRes = await eventsGET(
      new NextRequest(`https://beta.give.vn/api/assistant/events?sessionToken=${encodeURIComponent(sessionToken)}`, {
        method: "GET",
        headers: { "x-real-ip": "203.0.113.60" },
      })
    )
    expect(queryRes.status).toBe(401)
    expect(queryRes.headers.get("cache-control")).toBe("no-store")
  })

  it("validates X-Give-Assistant-Session header and actor binding, returning guided empty messages", async () => {
    const created = await createSessionPOST(
      new NextRequest("https://beta.give.vn/api/assistant/sessions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://beta.give.vn",
          "sec-fetch-site": "same-origin",
          "x-real-ip": "203.0.113.61",
        },
        body: JSON.stringify({ mode: "public" }),
      })
    )
    const { sessionToken } = (await created.json()) as { sessionToken: string }

    // Actor mismatch -> 403
    const wrongActor = await eventsGET(
      new NextRequest("https://beta.give.vn/api/assistant/events", {
        method: "GET",
        headers: {
          [ASSISTANT_SESSION_HEADER]: sessionToken,
          "x-real-ip": "198.51.100.2",
        },
      })
    )
    expect(wrongActor.status).toBe(403)

    // Matching actor -> 200 { provider: "guided", messages: [] }
    const okRes = await eventsGET(
      new NextRequest("https://beta.give.vn/api/assistant/events", {
        method: "GET",
        headers: {
          [ASSISTANT_SESSION_HEADER]: sessionToken,
          "x-real-ip": "203.0.113.61",
        },
      })
    )
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get("cache-control")).toBe("no-store")
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(await okRes.json()).toEqual({ provider: "guided", messages: [] })
  })
})
