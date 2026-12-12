import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

vi.mock("@/lib/auth/session", () => ({
  getSession: async () => null,
}))

vi.mock("@/lib/admin-queues", () => ({
  getCachedAdminRoles: async () => ({ moderates: false, finance: false, admin: false }),
}))

const { ASSISTANT_RATE_LIMIT_POLICIES, resetAssistantChatStateForTest } = await import("@/server/dosclaw-chat")
const { POST: createSessionPOST } = await import("../sessions/route")
const { POST: sendMessagePOST } = await import("./route")

function makeHeaders(overrides: Record<string, string> = {}) {
  return {
    "content-type": "application/json",
    origin: "https://beta.give.vn",
    "sec-fetch-site": "same-origin",
    "x-real-ip": "203.0.113.42",
    ...overrides,
  }
}

async function mintPublicToken(ip = "203.0.113.42"): Promise<string> {
  const res = await createSessionPOST(
    new NextRequest("https://beta.give.vn/api/assistant/sessions", {
      method: "POST",
      headers: makeHeaders({ "x-real-ip": ip }),
      body: JSON.stringify({ mode: "public" }),
    })
  )
  const json = (await res.json()) as { sessionToken: string }
  return json.sessionToken
}

beforeEach(() => {
  resetAssistantChatStateForTest()
})

describe("POST /api/assistant/messages", () => {
  it("streams real SSE frames for a valid public session with required security headers", async () => {
    const sessionToken = await mintPublicToken()
    const res = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders(),
        body: JSON.stringify({
          sessionToken,
          mode: "public",
          text: "Nghị định 93 quy định gì về tài khoản chuyên biệt?",
        }),
      })
    )

    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("text/event-stream; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("x-accel-buffering")).toBe("no")

    const sseText = await res.text()
    expect(sseText).toContain("event: session.status_running\n")
    expect(sseText).toContain("event: agent.message_delta\n")
    expect(sseText).toContain("event: agent.message\n")
    expect(sseText).toContain("/nghi-dinh-93")
    expect(sseText).toContain("event: session.status_idle\n")
  })

  it("rejects cross-origin, oversized body (> 16 KiB), actor mismatch, and mode mismatch", async () => {
    const sessionToken = await mintPublicToken("203.0.113.42")

    // Cross-origin -> 403
    const crossOrigin = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders({ origin: "https://attacker.example", "sec-fetch-site": "cross-site" }),
        body: JSON.stringify({ sessionToken, text: "hello" }),
      })
    )
    expect(crossOrigin.status).toBe(403)

    // Oversized body > 16 KiB -> 413
    const tooLarge = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders(),
        body: JSON.stringify({ sessionToken, text: "a".repeat(17_000) }),
      })
    )
    expect(tooLarge.status).toBe(413)

    // Different IP actor mismatch -> 403
    const wrongIp = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders({ "x-real-ip": "198.51.100.99" }),
        body: JSON.stringify({ sessionToken, text: "hello" }),
      })
    )
    expect(wrongIp.status).toBe(403)

    // Mode mismatch -> 403
    const wrongMode = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders(),
        body: JSON.stringify({ sessionToken, mode: "admin", text: "hello" }),
      })
    )
    expect(wrongMode.status).toBe(403)
  })

  it("enforces public mode rate limit (15 / 15 min) returning 429 with Retry-After", async () => {
    const sessionToken = await mintPublicToken("203.0.113.55")
    for (let i = 0; i < ASSISTANT_RATE_LIMIT_POLICIES.public.limit; i += 1) {
      const okRes = await sendMessagePOST(
        new NextRequest("https://beta.give.vn/api/assistant/messages", {
          method: "POST",
          headers: makeHeaders({ "x-real-ip": "203.0.113.55" }),
          body: JSON.stringify({ sessionToken, text: `Câu hỏi ${i + 1}` }),
        })
      )
      expect(okRes.status).toBe(200)
      await okRes.text()
    }

    const limitedRes = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders({ "x-real-ip": "203.0.113.55" }),
        body: JSON.stringify({ sessionToken, text: "Câu hỏi vượt hạn mức" }),
      })
    )
    expect(limitedRes.status).toBe(429)
    expect(Number(limitedRes.headers.get("retry-after"))).toBeGreaterThan(0)
    expect(limitedRes.headers.get("cache-control")).toBe("no-store")
  })
})
