import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  runCampaignPreflight: vi.fn(),
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/server/campaign-preflight/preflight-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/campaign-preflight/preflight-service")>()
  return {
    ...actual,
    runCampaignPreflight: mocks.runCampaignPreflight,
  }
})

const { AI_DAILY_CAP_ENV_KEYS, createInMemoryAiRateLimitStore, setAiRateLimitStoreForTests } =
  await import("@/server/rate-limit/ai-rate-limit")
const {
  checkCampaignPreflightRateLimit,
  deriveCampaignPreflightRateLimitKey,
  getCampaignPreflightRateLimitBucketCountForTest,
  resetCampaignPreflightRateLimitForTest,
} = await import("@/server/campaign-preflight/preflight-service")
const { POST } = await import("./route")

const TEST_SESSION = {
  user: { id: "22222222-2222-4222-8222-222222222222", email: "owner@example.com", name: "Owner" },
  accessToken: "jwt-access-token",
}

const VALID_PAYLOAD = {
  surface: "create",
  campaignType: "give",
  title: "Hỗ trợ học bổng cho 30 học sinh vùng cao",
  summary: "Trao 30 suất học bổng có phối hợp UBND xã và công khai sao kê tài khoản riêng.",
  story: "Chi tiết kế hoạch tiếp nhận, phối hợp nhà trường và công khai sao kê ngân hàng theo Nghị định 93.",
  goalAmountVnd: "50.000.000",
  bankBin: "970436",
}

const SAMPLE_SUCCESS_DATA = {
  scope: "full_owner" as const,
  local: {
    score: 82,
    tier: "ready" as const,
    checks: [],
    riskHighlightsVi: [],
    parsedGoalVnd: "50000000",
  },
  screening: {
    riskScore: 10,
    riskLevel: "low" as const,
    dosafeStatus: "ok" as const,
    dosafeSummaryVi: "Chưa ghi nhận cảnh báo gian lận.",
    signals: [],
  },
  coach: {
    provider: "dosclaw" as const,
    model: "dosclaw:give_coach_v1",
    coachSummaryVi: "Bản nháp tốt.",
    improvedTitle: null,
    improvedSummary: null,
    polishedStoryOutline: null,
    suggestedMilestones: [],
    suggestedFaqs: [
      {
        question: "Tiền ủng hộ được tiếp nhận qua tài khoản nào?",
        answer: "Tiếp nhận duy nhất qua tài khoản chuyên biệt đã xác minh trên Give.",
      },
    ],
    decree93DisclosureSnippetVi:
      "## Cam kết minh bạch & sao kê theo Nghị định 93/2021/NĐ-CP\n- Công khai sao kê đầu vào – đầu ra và chứng từ giải ngân.",
    topFixesVi: [],
  },
  disclaimerVi: "Lưu ý tham khảo.",
  checkedAt: "2026-11-01T00:00:00.000Z",
}

function makePost(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("https://beta.give.vn/api/campaigns/ai-preflight", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://beta.give.vn",
      "sec-fetch-site": "same-origin",
      "x-real-ip": "203.0.113.55",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

beforeEach(() => {
  resetCampaignPreflightRateLimitForTest()
  mocks.getSession.mockReset()
  mocks.runCampaignPreflight.mockReset()
  mocks.getSession.mockResolvedValue(TEST_SESSION)
  mocks.runCampaignPreflight.mockResolvedValue({ ok: true, data: SAMPLE_SUCCESS_DATA })
})

describe("POST /api/campaigns/ai-preflight (Give v30 Phase 1, DOS/Give#631)", () => {
  it("returns 200 with Cache-Control: no-store and X-Content-Type-Options: nosniff on happy path", async () => {
    const res = await POST(makePost(VALID_PAYLOAD))
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(await res.json()).toEqual(SAMPLE_SUCCESS_DATA)
    expect(mocks.runCampaignPreflight).toHaveBeenCalledTimes(1)
  })

  it("rejects cross-origin requests with 403 before session check", async () => {
    const res = await POST(makePost(VALID_PAYLOAD, { origin: "https://evil.example", "sec-fetch-site": "cross-site" }))
    expect(res.status).toBe(403)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(mocks.getSession).not.toHaveBeenCalled()
    expect(mocks.runCampaignPreflight).not.toHaveBeenCalled()
  })

  it("rejects unauthenticated requests with 401", async () => {
    mocks.getSession.mockResolvedValue(null)
    const res = await POST(makePost(VALID_PAYLOAD))
    expect(res.status).toBe(401)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(mocks.runCampaignPreflight).not.toHaveBeenCalled()
  })

  it("rejects non-JSON Content-Type with 415", async () => {
    const res = await POST(makePost("plain text", { "content-type": "text/plain" }))
    expect(res.status).toBe(415)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(mocks.runCampaignPreflight).not.toHaveBeenCalled()
  })

  it("rejects bodies > 24 KB with 413 via both Content-Length and chunked stream without Content-Length", async () => {
    const withHeader = await POST(makePost(VALID_PAYLOAD, { "content-length": "30000" }))
    expect(withHeader.status).toBe(413)
    expect(withHeader.headers.get("cache-control")).toBe("no-store")

    const oversized = JSON.stringify({
      ...VALID_PAYLOAD,
      story: "A".repeat(25 * 1024),
    })
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = encoder.encode(oversized)
        controller.enqueue(bytes.slice(0, 12_000))
        controller.enqueue(bytes.slice(12_000))
        controller.close()
      },
    })
    const chunkedReq = new NextRequest("https://beta.give.vn/api/campaigns/ai-preflight", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://beta.give.vn",
        "sec-fetch-site": "same-origin",
        "x-real-ip": "203.0.113.56",
      },
      body: stream,
      duplex: "half",
    })
    expect(chunkedReq.headers.get("content-length")).toBeNull()

    const chunkedRes = await POST(chunkedReq)
    expect(chunkedRes.status).toBe(413)
    expect(chunkedRes.headers.get("cache-control")).toBe("no-store")
    expect(mocks.runCampaignPreflight).not.toHaveBeenCalled()
  })

  it("rejects malformed JSON and invalid Zod payloads (unknown NAPAS BIN, invalid UUID) with 400", async () => {
    const malformed = await POST(makePost("{not-json"))
    expect(malformed.status).toBe(400)

    const badBin = await POST(makePost({ ...VALID_PAYLOAD, bankBin: "999999" }))
    expect(badBin.status).toBe(400)
    expect(((await badBin.json()) as { messageVi: string }).messageVi).toContain("NAPAS")

    const badUuid = await POST(makePost({ ...VALID_PAYLOAD, surface: "editor", campaignId: "invalid-id" }))
    expect(badUuid.status).toBe(400)

    const badFaqCountNegative = await POST(makePost({ ...VALID_PAYLOAD, surface: "editor", faqCount: -1 }))
    expect(badFaqCountNegative.status).toBe(400)

    const badFaqCountFloat = await POST(makePost({ ...VALID_PAYLOAD, surface: "editor", faqCount: 1.5 }))
    expect(badFaqCountFloat.status).toBe(400)
    expect(mocks.runCampaignPreflight).not.toHaveBeenCalled()

    const clampedFaqRes = await POST(makePost({ ...VALID_PAYLOAD, surface: "editor", faqCount: 250 }))
    expect(clampedFaqRes.status).toBe(200)
    expect(mocks.runCampaignPreflight).toHaveBeenCalledWith(expect.objectContaining({ faqCount: 100 }), TEST_SESSION)
  })

  it("rate limits the 9th request within 15 minutes with 429 and Retry-After even when rotating IP headers, without burning quota on 401/403", async () => {
    // Forged / unauthorized calls returning 401 or 403 must NOT consume any quota
    mocks.runCampaignPreflight.mockResolvedValueOnce({
      ok: false,
      status: 401,
      error: "unauthorized",
      messageVi: "Phiên đăng nhập không hợp lệ.",
    })
    const forgedRes = await POST(makePost(VALID_PAYLOAD))
    expect(forgedRes.status).toBe(401)
    expect(forgedRes.headers.get("cache-control")).toBe("no-store")
    expect(getCampaignPreflightRateLimitBucketCountForTest()).toBe(0)

    mocks.runCampaignPreflight.mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: "forbidden",
      messageVi: "Bạn không có quyền.",
    })
    const forbiddenRes = await POST(makePost(VALID_PAYLOAD))
    expect(forbiddenRes.status).toBe(403)
    expect(getCampaignPreflightRateLimitBucketCountForTest()).toBe(0)

    mocks.runCampaignPreflight.mockReset()
    mocks.runCampaignPreflight.mockImplementation(async (_input, session) => {
      const key = deriveCampaignPreflightRateLimitKey({ userId: session.user.id })
      const rl = await checkCampaignPreflightRateLimit(key)
      if (!rl.allowed) {
        return {
          ok: false,
          status: 429,
          error: "rate_limited",
          messageVi: "Đã vượt giới hạn.",
          retryAfterSeconds: rl.retryAfterSeconds,
        }
      }
      return { ok: true, data: SAMPLE_SUCCESS_DATA }
    })

    for (let i = 0; i < 8; i += 1) {
      const rotatedIp = `203.0.113.${10 + i}`
      const res = await POST(
        makePost(VALID_PAYLOAD, {
          "x-real-ip": rotatedIp,
          "x-vercel-forwarded-for": rotatedIp,
          "x-forwarded-for": rotatedIp,
        })
      )
      expect(res.status).toBe(200)
    }

    const ninth = await POST(
      makePost(VALID_PAYLOAD, {
        "x-real-ip": "198.51.100.99",
        "x-vercel-forwarded-for": "198.51.100.99",
        "x-forwarded-for": "198.51.100.99",
      })
    )
    expect(ninth.status).toBe(429)
    expect(ninth.headers.get("cache-control")).toBe("no-store")
    expect(ninth.headers.get("x-content-type-options")).toBe("nosniff")
    const retryAfter = Number(ninth.headers.get("retry-after"))
    expect(Number.isFinite(retryAfter) && retryAfter > 0).toBe(true)

    const body = (await ninth.json()) as { error: string; messageVi: string }
    expect(body.error).toBe("rate_limited")
    expect(body.messageVi).toContain("8 lần")
    expect(mocks.runCampaignPreflight).toHaveBeenCalledTimes(8)
  })

  it("returns 403 when runCampaignPreflight denies access to an unowned campaignId", async () => {
    mocks.runCampaignPreflight.mockResolvedValue({
      ok: false,
      status: 403,
      error: "forbidden",
      messageVi: "Bạn không có quyền chạy kiểm tra tiền kiểm AI cho chiến dịch này.",
    })

    const res = await POST(
      makePost({
        ...VALID_PAYLOAD,
        surface: "editor",
        campaignId: "11111111-1111-4111-8111-111111111111",
      })
    )
    expect(res.status).toBe(403)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  })

  it("returns 500 with safe Vietnamese message without leaking internal errors", async () => {
    mocks.runCampaignPreflight.mockRejectedValue(new Error("Upstream secret 0912345678 failed"))
    const res = await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "203.0.113.91" }))
    expect(res.status).toBe(500)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const text = await res.text()
    expect(text).not.toContain("0912345678")
    expect(text).not.toContain("Upstream secret")
  })

  it("propagates Retry-After, retryAfterSeconds, and Cache-Control: no-store on service-side 429 and 503", async () => {
    mocks.runCampaignPreflight.mockResolvedValueOnce({
      ok: false,
      status: 429,
      error: "rate_limited",
      messageVi: "Hệ thống đã đạt hạn mức kiểm tra tiền kiểm AI trong ngày.",
      retryAfterSeconds: 42,
    })
    const service429 = await POST(makePost(VALID_PAYLOAD))
    expect(service429.status).toBe(429)
    expect(service429.headers.get("cache-control")).toBe("no-store")
    expect(service429.headers.get("retry-after")).toBe("42")
    expect(await service429.json()).toEqual({
      error: "rate_limited",
      messageVi: "Hệ thống đã đạt hạn mức kiểm tra tiền kiểm AI trong ngày.",
      retryAfterSeconds: 42,
    })

    mocks.runCampaignPreflight.mockResolvedValueOnce({
      ok: false,
      status: 503,
      error: "ai_unavailable",
      messageVi: "Hệ thống kiểm soát lưu lượng tạm gián đoạn.",
      retryAfterSeconds: 60,
    })
    const service503 = await POST(makePost(VALID_PAYLOAD))
    expect(service503.status).toBe(503)
    expect(service503.headers.get("cache-control")).toBe("no-store")
    expect(service503.headers.get("retry-after")).toBe("60")
    expect(await service503.json()).toEqual({
      error: "ai_unavailable",
      messageVi: "Hệ thống kiểm soát lưu lượng tạm gián đoạn.",
      retryAfterSeconds: 60,
    })
  })

  it("enforces shared cross-instance global daily cap on dry-run pre-check with 429, Retry-After, and no-store", async () => {
    const sharedStore = createInMemoryAiRateLimitStore()
    setAiRateLimitStoreForTests(sharedStore)
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "shared-secret")
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.campaignPreflight, "2")

    const keyA = deriveCampaignPreflightRateLimitKey({ userId: TEST_SESSION.user.id })
    const keyB = deriveCampaignPreflightRateLimitKey({ userId: "99999999-9999-4999-8999-999999999999" })
    expect((await checkCampaignPreflightRateLimit(keyA)).allowed).toBe(true)
    expect((await checkCampaignPreflightRateLimit(keyB)).allowed).toBe(true)

    const capped = await POST(makePost(VALID_PAYLOAD))
    expect(capped.status).toBe(429)
    expect(capped.headers.get("cache-control")).toBe("no-store")
    expect(capped.headers.get("x-content-type-options")).toBe("nosniff")
    const retryAfter = Number(capped.headers.get("retry-after"))
    expect(Number.isInteger(retryAfter) && retryAfter >= 1).toBe(true)
    const body = (await capped.json()) as { error: string; messageVi: string; retryAfterSeconds: number }
    expect(body.error).toBe("rate_limited")
    expect(body.messageVi).toContain("hạn mức")
    expect(body.retryAfterSeconds).toBe(retryAfter)
    expect(mocks.runCampaignPreflight).not.toHaveBeenCalled()
  })

  it("fails closed with 503 + Retry-After + no-store in production when durable store fails", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const failingStore = { consume: vi.fn().mockRejectedValue(new Error("rpc failed")) }
    setAiRateLimitStoreForTests(failingStore)
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "prod-secret")

    const res = await POST(makePost(VALID_PAYLOAD))
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(res.headers.get("retry-after")).toBe("60")
    const body = (await res.json()) as { error: string; messageVi: string; retryAfterSeconds: number }
    expect(body.error).toBe("ai_unavailable")
    expect(body.retryAfterSeconds).toBe(60)
    expect(failingStore.consume).toHaveBeenCalledTimes(1)
    expect(mocks.runCampaignPreflight).not.toHaveBeenCalled()
    expect(consoleErrorSpy).toHaveBeenCalled()
  })
})
