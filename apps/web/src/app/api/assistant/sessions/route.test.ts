import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  session: null as { user: { id: string; email: string }; accessToken: string } | null,
  adminRoles: { moderates: false, finance: false, admin: false },
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: async () => mocks.session,
}))

vi.mock("@/lib/admin-queues", () => ({
  getCachedAdminRoles: async () => mocks.adminRoles,
}))

const { ASSISTANT_PUBLIC_SESSION_RATE_LIMIT_POLICY, resetAssistantChatStateForTest } =
  await import("@/server/dosclaw-chat")
const { AI_DAILY_CAP_ENV_KEYS, setAiRateLimitStoreForTests } = await import("@/server/rate-limit/ai-rate-limit")
const { POST } = await import("./route")

function makePost(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("https://beta.give.vn/api/assistant/sessions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://beta.give.vn",
      "sec-fetch-site": "same-origin",
      "x-real-ip": "203.0.113.10",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

beforeEach(() => {
  mocks.session = null
  mocks.adminRoles = { moderates: false, finance: false, admin: false }
  setAiRateLimitStoreForTests(null)
  resetAssistantChatStateForTest()
})

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("POST /api/assistant/sessions", () => {
  it("rejects cross-origin requests with 403 and Cache-Control: no-store", async () => {
    const res = await POST(
      makePost({ mode: "public" }, { origin: "https://evil.example", "sec-fetch-site": "cross-site" })
    )
    expect(res.status).toBe(403)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  })

  it("rejects oversized body (> 4 KiB) with 413 and invalid mode with 400", async () => {
    const bigRes = await POST(makePost({ mode: "public", padding: "a".repeat(5_000) }))
    expect(bigRes.status).toBe(413)

    const badMode = await POST(makePost({ mode: "superadmin" }))
    expect(badMode.status).toBe(400)
    expect(await badMode.json()).toMatchObject({ error: "invalid_mode" })
  })

  it("creates a public guided session cleanly with no-store & nosniff headers", async () => {
    const res = await POST(makePost({ mode: "public" }))
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    const json = (await res.json()) as Record<string, unknown>
    expect(json.provider).toBe("guided")
    expect(json.mode).toBe("public")
    expect(typeof json.sessionToken).toBe("string")
    expect(String(json.sessionToken).startsWith("give_dc_")).toBe(true)
  })

  it("enforces 401 on unauthenticated organizer/admin and 403 on non-staff admin", async () => {
    const unauthOrg = await POST(makePost({ mode: "organizer" }))
    expect(unauthOrg.status).toBe(401)

    mocks.session = { user: { id: "user_1", email: "u@example.com" }, accessToken: "tok_1" }
    const nonStaffAdmin = await POST(makePost({ mode: "admin" }))
    expect(nonStaffAdmin.status).toBe(403)

    mocks.adminRoles = { moderates: true, finance: false, admin: false }
    const staffAdmin = await POST(makePost({ mode: "admin" }))
    expect(staffAdmin.status).toBe(200)
    expect(await staffAdmin.json()).toMatchObject({ mode: "admin", provider: "guided" })
  })

  it("rate limits public session creation (10 / 15 min per IP) with 429 and Retry-After", async () => {
    for (let i = 0; i < ASSISTANT_PUBLIC_SESSION_RATE_LIMIT_POLICY.limit; i += 1) {
      const res = await POST(makePost({ mode: "public" }, { "x-real-ip": "203.0.113.88" }))
      expect(res.status).toBe(200)
    }

    const blocked = await POST(makePost({ mode: "public" }, { "x-real-ip": "203.0.113.88" }))
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get("cache-control")).toBe("no-store")
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0)
    const body = (await blocked.json()) as { error: string; messageVi: string }
    expect(body.error).toBe("rate_limited")
    expect(body.messageVi).toContain("10 phiên")
  })

  it("enforces global daily cap on public session creation across distinct IPs with 429 and Vietnamese copy", async () => {
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.publicChatSessions, "2")

    expect((await POST(makePost({ mode: "public" }, { "x-real-ip": "203.0.113.101" }))).status).toBe(200)
    expect((await POST(makePost({ mode: "public" }, { "x-real-ip": "203.0.113.102" }))).status).toBe(200)

    const capped = await POST(makePost({ mode: "public" }, { "x-real-ip": "203.0.113.103" }))
    expect(capped.status).toBe(429)
    expect(Number(capped.headers.get("retry-after"))).toBeGreaterThan(0)
    const body = (await capped.json()) as { error: string; messageVi: string }
    expect(body.error).toBe("rate_limited")
    expect(body.messageVi).toContain("hạn mức tạo phiên trong ngày")
  })

  it("fails closed with 503 in VERCEL_ENV=production when durable store is unavailable", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "prod-hmac-secret")
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "")

    const res = await POST(makePost({ mode: "public" }, { "x-real-ip": "203.0.113.199" }))
    expect(res.status).toBe(503)
    expect(Number(res.headers.get("retry-after"))).toBe(60)
    expect(errorSpy).toHaveBeenCalled()
  })

  it("durably rate-limits missing-Origin probes without burning global daily cap", async () => {
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.publicChatSessions, "1")

    for (let i = 0; i < ASSISTANT_PUBLIC_SESSION_RATE_LIMIT_POLICY.limit; i += 1) {
      const noOrigin = new NextRequest("https://beta.give.vn/api/assistant/sessions", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "198.51.100.220" },
        body: JSON.stringify({ mode: "public" }),
      })
      expect((await POST(noOrigin)).status).toBe(403)
    }

    const blocked = await POST(
      new NextRequest("https://beta.give.vn/api/assistant/sessions", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "198.51.100.220" },
        body: JSON.stringify({ mode: "public" }),
      })
    )
    expect(blocked.status).toBe(429)

    // Legitimate same-origin visitor still gets the 1 global daily slot
    expect((await POST(makePost({ mode: "public" }, { "x-real-ip": "198.51.100.221" }))).status).toBe(200)
  })
})
