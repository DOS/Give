import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

vi.mock("@/lib/auth/session", () => ({
  getSession: async () => null,
}))

vi.mock("@/lib/admin-queues", () => ({
  getCachedAdminRoles: async () => ({ moderates: false, finance: false, admin: false }),
}))

const { resetAssistantChatStateForTest } = await import("@/server/dosclaw-chat")
const { POST: createSessionPOST } = await import("../sessions/route")
const { POST: interruptPOST } = await import("./route")

function makeHeaders(overrides: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "https://beta.give.vn",
    "sec-fetch-site": "same-origin",
    "x-real-ip": "203.0.113.70",
    ...overrides,
  }
}

beforeEach(() => {
  resetAssistantChatStateForTest()
})

describe("POST /api/assistant/interrupt", () => {
  it("enforces same-origin, body cap (<= 2 KiB), runId validation, actor binding, and returns { ok: true } for guided", async () => {
    const created = await createSessionPOST(
      new NextRequest("https://beta.give.vn/api/assistant/sessions", {
        method: "POST",
        headers: makeHeaders(),
        body: JSON.stringify({ mode: "public" }),
      })
    )
    const { sessionToken } = (await created.json()) as { sessionToken: string }

    // Cross-origin -> 403
    const crossOrigin = await interruptPOST(
      new NextRequest("https://beta.give.vn/api/assistant/interrupt", {
        method: "POST",
        headers: makeHeaders({ origin: "https://evil.example", "sec-fetch-site": "cross-site" }),
        body: JSON.stringify({ sessionToken, runId: "run_1" }),
      })
    )
    expect(crossOrigin.status).toBe(403)

    // Oversized body > 2 KiB -> 413
    const oversized = await interruptPOST(
      new NextRequest("https://beta.give.vn/api/assistant/interrupt", {
        method: "POST",
        headers: makeHeaders(),
        body: JSON.stringify({ sessionToken, runId: "run_1", pad: "x".repeat(2_500) }),
      })
    )
    expect(oversized.status).toBe(413)

    // Missing runId -> 400
    const badRun = await interruptPOST(
      new NextRequest("https://beta.give.vn/api/assistant/interrupt", {
        method: "POST",
        headers: makeHeaders(),
        body: JSON.stringify({ sessionToken, runId: "   " }),
      })
    )
    expect(badRun.status).toBe(400)

    // Actor mismatch -> 403
    const wrongIp = await interruptPOST(
      new NextRequest("https://beta.give.vn/api/assistant/interrupt", {
        method: "POST",
        headers: makeHeaders({ "x-real-ip": "198.51.100.88" }),
        body: JSON.stringify({ sessionToken, runId: "run_1" }),
      })
    )
    expect(wrongIp.status).toBe(403)

    // Valid interrupt on guided session -> 200 { ok: true }
    const okRes = await interruptPOST(
      new NextRequest("https://beta.give.vn/api/assistant/interrupt", {
        method: "POST",
        headers: makeHeaders(),
        body: JSON.stringify({ sessionToken, runId: "guided_run_1" }),
      })
    )
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get("cache-control")).toBe("no-store")
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(await okRes.json()).toEqual({ ok: true })
  })
})
