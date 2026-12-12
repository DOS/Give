import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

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

const { resetAssistantChatStateForTest } = await import("@/server/dosclaw-chat")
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
  resetAssistantChatStateForTest()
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
})
