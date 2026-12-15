import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

vi.mock("@/lib/auth/session", () => ({
  getSession: async () => null,
}))

vi.mock("@/lib/admin-queues", () => ({
  getCachedAdminRoles: async () => ({ moderates: false, finance: false, admin: false }),
}))

const { ASSISTANT_RATE_LIMIT_POLICIES, resetAssistantChatStateForTest } = await import("@/server/dosclaw-chat")
const { AI_DAILY_CAP_ENV_KEYS, createInMemoryAiRateLimitStore, setAiRateLimitStoreForTests } =
  await import("@/server/rate-limit/ai-rate-limit")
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
  setAiRateLimitStoreForTests(null)
  resetAssistantChatStateForTest()
})

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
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

  it("enforces global daily message cap across distinct IPs & shared cross-instance store with 429 and Vietnamese copy", async () => {
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.publicChatMessages, "2")
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    setAiRateLimitStoreForTests(sharedStore)

    const token1 = await mintPublicToken("203.0.113.101")
    const token2 = await mintPublicToken("203.0.113.102")
    const token3 = await mintPublicToken("203.0.113.103")

    const r1 = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders({ "x-real-ip": "203.0.113.101" }),
        body: JSON.stringify({ sessionToken: token1, text: "Câu hỏi 1" }),
      })
    )
    expect(r1.status).toBe(200)
    await r1.text()

    const r2 = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders({ "x-real-ip": "203.0.113.102" }),
        body: JSON.stringify({ sessionToken: token2, text: "Câu hỏi 2" }),
      })
    )
    expect(r2.status).toBe(200)
    await r2.text()

    const r3 = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders({ "x-real-ip": "203.0.113.103" }),
        body: JSON.stringify({ sessionToken: token3, text: "Câu hỏi 3" }),
      })
    )
    expect(r3.status).toBe(429)
    expect(Number(r3.headers.get("retry-after"))).toBeGreaterThan(0)
    const body = (await r3.json()) as { error: string; messageVi: string }
    expect(body.error).toBe("rate_limited")
    expect(body.messageVi).toContain("hạn mức câu hỏi trong ngày")
  })

  it("fails closed with 503 in VERCEL_ENV=production when durable store is unavailable", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const sessionToken = await mintPublicToken("203.0.113.190")

    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "prod-hmac-secret")
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "")

    const res = await sendMessagePOST(
      new NextRequest("https://beta.give.vn/api/assistant/messages", {
        method: "POST",
        headers: makeHeaders({ "x-real-ip": "203.0.113.190" }),
        body: JSON.stringify({ sessionToken, text: "Câu hỏi khi store lỗi" }),
      })
    )
    expect(res.status).toBe(503)
    expect(Number(res.headers.get("retry-after"))).toBe(60)
    expect(errorSpy).toHaveBeenCalled()
  })
})
