import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { FLOW_NONCE, FLOW_RETURN, FLOW_STATE, FLOW_VERIFIER, SESSION_ACCESS, SESSION_REFRESH } from "@/lib/auth/cookies"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const afterTasks = vi.hoisted(() => [] as Array<() => Promise<unknown> | unknown>)
const afterMock = vi.hoisted(() =>
  vi.fn((task: () => Promise<unknown> | unknown) => {
    afterTasks.push(task)
  })
)

const oidcMocks = vi.hoisted(() => ({
  loadOidcConfig: vi.fn(),
  exchangeCode: vi.fn(),
  verifyIdToken: vi.fn(),
  tokenFailureLog: vi.fn((error: unknown) => ({ error: error instanceof Error ? error.name : undefined })),
}))

const dbState = vi.hoisted(() => ({
  handler: (() => ({ data: true })) as Handler,
  calls: [] as Call[],
  dbAsTokens: [] as Array<string | undefined>,
  dbServiceMock: vi.fn(),
}))

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>()
  return {
    ...actual,
    after: afterMock,
  }
})

vi.mock("@/lib/auth/oidc", () => oidcMocks)

vi.mock("@/lib/supabase", () => ({
  dbAs: vi.fn((token?: string) => {
    dbState.dbAsTokens.push(token)
    return fakeDb((call) => dbState.handler(call), dbState.calls)
  }),
  dbService: dbState.dbServiceMock,
}))

const { GET } = await import("./route")

function callbackRequest(
  query = "?code=auth-code&state=expected-state",
  cookies: Record<string, string> = {
    [`__Host-${FLOW_STATE}`]: "expected-state",
    [`__Host-${FLOW_NONCE}`]: "expected-nonce",
    [`__Host-${FLOW_VERIFIER}`]: "expected-verifier",
    [`__Host-${FLOW_RETURN}`]: "/quan-ly/chien-dich",
  }
) {
  const cookieHeader = Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ")
  return new NextRequest(`https://give.vn/auth/callback${query}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  })
}

beforeEach(() => {
  afterTasks.length = 0
  afterMock.mockClear()
  afterMock.mockImplementation((task: () => Promise<unknown> | unknown) => {
    afterTasks.push(task)
  })
  dbState.calls.length = 0
  dbState.dbAsTokens.length = 0
  dbState.handler = () => ({ data: true })
  dbState.dbServiceMock.mockClear()

  oidcMocks.loadOidcConfig.mockReset().mockReturnValue({
    issuer: "https://auth.dos.me/auth/v1",
    clientId: "give-client",
    clientSecret: "give-secret",
    redirectUri: "https://give.vn/auth/callback",
  })
  oidcMocks.exchangeCode.mockReset().mockResolvedValue({
    access_token: "access-token-secret-123",
    refresh_token: "refresh-token-secret-456",
    id_token: "id-token-789",
    expires_in: 3600,
    token_type: "bearer",
  })
  oidcMocks.verifyIdToken.mockReset().mockResolvedValue(undefined)
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("GET /auth/callback (DOS/Give#962)", () => {
  it("sets session cookies, redirects, and schedules non-blocking enqueue_give_welcome_email via after() and dbAs()", async () => {
    const response = await GET(callbackRequest())

    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe("https://give.vn/quan-ly/chien-dich")
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.cookies.get(`__Host-${SESSION_ACCESS}`)?.value).toBe("access-token-secret-123")
    expect(response.cookies.get(`__Host-${SESSION_REFRESH}`)?.value).toBe("refresh-token-secret-456")
    expect(response.cookies.get(`__Host-${FLOW_STATE}`)?.maxAge).toBe(0)

    // Non-blocking: DB RPC has not run yet before after() executes.
    expect(dbState.calls).toHaveLength(0)
    expect(afterTasks).toHaveLength(1)

    await afterTasks[0]()
    expect(dbState.dbAsTokens).toEqual(["access-token-secret-123"])
    expect(dbState.dbServiceMock).not.toHaveBeenCalled()
    expect(dbState.calls).toHaveLength(1)
    expect(dbState.calls[0].target).toBe("rpc:enqueue_give_welcome_email")
    expect(op(dbState.calls[0], "abortSignal")?.[0]).toBeInstanceOf(AbortSignal)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it("silently tolerates PGRST202 before DOS.Me migration is live and never breaks login redirect on unexpected errors", async () => {
    dbState.handler = () => ({ error: { code: "PGRST202", message: "function not found" } })
    const resPreMig = await GET(callbackRequest())
    expect(resPreMig.status).toBe(307)
    expect(resPreMig.headers.get("location")).toBe("https://give.vn/quan-ly/chien-dich")
    await afterTasks[0]()
    expect(console.warn).not.toHaveBeenCalled()

    // Unexpected DB error logs sanitized warning without leaking access_token.
    afterTasks.length = 0
    dbState.handler = () => ({ error: { code: "57014", message: "timeout for access-token-secret-123" } })
    const resDbErr = await GET(callbackRequest())
    expect(resDbErr.status).toBe(307)
    await afterTasks[0]()
    expect(console.warn).toHaveBeenCalledWith("email.onboarding.enqueue_failed", {
      rpc: "enqueue_give_welcome_email",
      code: "57014",
    })
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("access-token-secret-123")

    // Even if after() throws synchronously outside request scope, login redirect and cookies stay intact.
    vi.mocked(console.warn).mockClear()
    afterMock.mockImplementationOnce(() => {
      throw new Error("outside request scope")
    })
    const resAfterThrow = await GET(callbackRequest())
    expect(resAfterThrow.status).toBe(307)
    expect(resAfterThrow.headers.get("location")).toBe("https://give.vn/quan-ly/chien-dich")
    expect(resAfterThrow.cookies.get(`__Host-${SESSION_ACCESS}`)?.value).toBe("access-token-secret-123")
  })

  it("never schedules give_welcome when OAuth fails, state mismatches, tokens are missing, or verifyIdToken rejects", async () => {
    const denied = await GET(callbackRequest("?error=access_denied"))
    expect(denied.headers.get("location")).toBe("https://give.vn/?login_error=denied")
    expect(afterTasks).toHaveLength(0)

    const badState = await GET(callbackRequest("?code=auth-code&state=wrong-state"))
    expect(badState.headers.get("location")).toBe("https://give.vn/?login_error=state")
    expect(afterTasks).toHaveLength(0)

    oidcMocks.exchangeCode.mockResolvedValueOnce({
      access_token: "access-token-secret-123",
      expires_in: 3600,
      token_type: "bearer",
    })
    const missingTokens = await GET(callbackRequest())
    expect(missingTokens.headers.get("location")).toBe("https://give.vn/?login_error=tokens")
    expect(afterTasks).toHaveLength(0)

    oidcMocks.verifyIdToken.mockRejectedValueOnce(new Error("oidc_nonce_mismatch"))
    const badIdToken = await GET(callbackRequest())
    expect(badIdToken.headers.get("location")).toBe("https://give.vn/?login_error=exchange")
    expect(afterTasks).toHaveLength(0)
  })

  it("canonicalizes legacy /me/* return_path cookies directly to /quan-ly/* on login callback (DOS/Give#1006)", async () => {
    const legacyReturnRes = await GET(
      callbackRequest("?code=auth-code&state=expected-state", {
        [`__Host-${FLOW_STATE}`]: "expected-state",
        [`__Host-${FLOW_NONCE}`]: "expected-nonce",
        [`__Host-${FLOW_VERIFIER}`]: "expected-verifier",
        [`__Host-${FLOW_RETURN}`]: "/me/campaigns?status=live",
      })
    )
    expect(legacyReturnRes.status).toBe(307)
    expect(legacyReturnRes.headers.get("location")).toBe("https://give.vn/quan-ly/chien-dich?status=live")
  })
})
