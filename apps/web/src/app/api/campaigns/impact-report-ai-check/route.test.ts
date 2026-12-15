import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  runClosingImpactAiCoach: vi.fn(),
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/server/closing-impact-ai/impact-coach", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/closing-impact-ai/impact-coach")>()
  return {
    ...actual,
    runClosingImpactAiCoach: mocks.runClosingImpactAiCoach,
  }
})

import {
  CLOSING_IMPACT_AI_DISCLAIMER_VI,
  ClosingImpactAiErrorResponseSchema,
  ClosingImpactAiResponseSchema,
  evaluateClosingImpactLocal,
  type ClosingImpactAiResponse,
} from "@/lib/closing-impact-assistant"

const { AI_DAILY_CAP_ENV_KEYS, createInMemoryAiRateLimitStore, setAiRateLimitStoreForTests } =
  await import("@/server/rate-limit/ai-rate-limit")
const {
  _resetClosingImpactAiRateLimitForTests,
  CLOSING_IMPACT_AI_MAX_BODY_BYTES,
  CLOSING_IMPACT_AI_RATE_LIMIT_MAX_REQUESTS,
  consumeClosingImpactAiRateLimit,
  getClosingImpactAiRateLimitBucketCountForTest,
} = await import("@/server/closing-impact-ai/impact-coach")
const { POST } = await import("./route")

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"
const USER_ID = "22222222-2222-4222-8222-222222222222"

const TEST_SESSION = {
  user: { id: USER_ID, email: "owner@example.com", name: "Owner" },
  accessToken: "jwt-access-token",
}

const VALID_PAYLOAD = {
  campaignId: CAMPAIGN_ID,
  summary:
    "## Tổng kết chiến dịch\n- Đã tiếp nhận 150.000.000 đ và giải ngân 145.000.000 đ trao 120 suất học bổng kèm hóa đơn, biên bản bàn giao. Xin chân thành cảm ơn cộng đồng đã đồng hành.",
  highlights: [
    { label: "Học sinh thụ hưởng", value: "120 em" },
    { label: "Phòng học hoàn thành", value: "3 phòng" },
  ],
  tone: "grateful" as const,
}

function makeSampleSuccess(scope: "owner" | "content_only" = "owner"): ClosingImpactAiResponse {
  const local = evaluateClosingImpactLocal({
    summary: VALID_PAYLOAD.summary,
    highlights: VALID_PAYLOAD.highlights,
    campaignType: "give",
    scope,
    ledgerSnapshot:
      scope === "owner"
        ? {
            asset: "VND",
            paidVnd: "150000000",
            otherInVnd: "0",
            disbursedVnd: "145000000",
            unexplainedOutVnd: "0",
            unexplainedOutCount: 0,
            refundedVnd: "5000000",
          }
        : null,
  })
  return {
    ok: true,
    scope,
    local,
    coach: {
      provider: "dosclaw",
      model: "dosclaw:give_impact_coach_v1",
      coachSummaryVi: "Báo cáo tổng kết rõ ràng, khớp số liệu công khai và an toàn dữ liệu cá nhân.",
      suggestedOutlineVi: null,
      suggestedHighlights: [{ label: "Học sinh thụ hưởng", value: "120 em" }],
      topTipsVi: ["Kiểm tra lại ảnh biên bản bàn giao đã che CCCD/SĐT trước khi công bố."],
      shareableThankYouVi:
        "Lời tri ân & Báo cáo tổng kết chiến dịch. Xem báo cáo công khai tại https://give.vn/chien-dich/hoc-bong/bao-cao",
    },
    disclaimerVi: CLOSING_IMPACT_AI_DISCLAIMER_VI,
    checkedAt: "2026-12-14T04:00:00.000Z",
  }
}

function makeJsonRequest(
  body: string | ReadableStream<Uint8Array>,
  options: {
    origin?: string | null
    contentType?: string | null
    secFetchSite?: string
    contentLength?: string
  } = {}
): NextRequest {
  const headers = new Headers()
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? "https://give.vn")
  }
  if (options.contentType !== null) {
    headers.set("content-type", options.contentType ?? "application/json")
  }
  if (options.secFetchSite) {
    headers.set("sec-fetch-site", options.secFetchSite)
  }
  if (options.contentLength) {
    headers.set("content-length", options.contentLength)
  }

  return new NextRequest("https://give.vn/api/campaigns/impact-report-ai-check", {
    method: "POST",
    headers,
    body,
    ...(typeof body !== "string" ? { duplex: "half" } : {}),
  })
}

function expectSecurityHeaders(response: Response): void {
  expect(response.headers.get("cache-control")).toBe("no-store")
  expect(response.headers.get("x-content-type-options")).toBe("nosniff")
}

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

beforeEach(() => {
  _resetClosingImpactAiRateLimitForTests()
  vi.clearAllMocks()
  mocks.getSession.mockResolvedValue(TEST_SESSION)
  mocks.runClosingImpactAiCoach.mockResolvedValue({
    ok: true,
    data: makeSampleSuccess("owner"),
  })
})

describe("POST /api/campaigns/impact-report-ai-check HTTP matrix & security headers", () => {
  it("returns 403 FORBIDDEN_ORIGIN on cross-origin or missing origin requests", async () => {
    const crossOrigin = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD), { origin: "https://evil.example" }))
    expect(crossOrigin.status).toBe(403)
    expectSecurityHeaders(crossOrigin)
    expect(ClosingImpactAiErrorResponseSchema.parse(await crossOrigin.json()).code).toBe("FORBIDDEN_ORIGIN")

    const missingOrigin = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD), { origin: null }))
    expect(missingOrigin.status).toBe(403)
    expectSecurityHeaders(missingOrigin)
    expect(mocks.getSession).not.toHaveBeenCalled()
  })

  it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
    mocks.getSession.mockResolvedValue(null)
    const res = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(res.status).toBe(401)
    expectSecurityHeaders(res)
    expect(ClosingImpactAiErrorResponseSchema.parse(await res.json()).code).toBe("UNAUTHORIZED")
    expect(mocks.runClosingImpactAiCoach).not.toHaveBeenCalled()
  })

  it("returns 415 UNSUPPORTED_MEDIA_TYPE for non-JSON Content-Type", async () => {
    const res = await POST(makeJsonRequest("hello", { contentType: "text/plain" }))
    expect(res.status).toBe(415)
    expectSecurityHeaders(res)
    expect(ClosingImpactAiErrorResponseSchema.parse(await res.json()).code).toBe("UNSUPPORTED_MEDIA_TYPE")
  })

  it("returns 413 PAYLOAD_TOO_LARGE for bodies exceeding 16 KiB (both Content-Length and chunked stream)", async () => {
    const oversized = JSON.stringify({
      ...VALID_PAYLOAD,
      summary: "a".repeat(CLOSING_IMPACT_AI_MAX_BODY_BYTES + 100),
    })

    const declaredRes = await POST(makeJsonRequest(oversized, { contentLength: String(oversized.length) }))
    expect(declaredRes.status).toBe(413)
    expectSecurityHeaders(declaredRes)
    expect(ClosingImpactAiErrorResponseSchema.parse(await declaredRes.json()).code).toBe("PAYLOAD_TOO_LARGE")

    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = encoder.encode(oversized)
        controller.enqueue(bytes.subarray(0, 8192))
        controller.enqueue(bytes.subarray(8192))
        controller.close()
      },
    })
    const chunkedRes = await POST(makeJsonRequest(stream))
    expect(chunkedRes.status).toBe(413)
    expectSecurityHeaders(chunkedRes)
    expect(ClosingImpactAiErrorResponseSchema.parse(await chunkedRes.json()).code).toBe("PAYLOAD_TOO_LARGE")
  })

  it("returns 400 INVALID_INPUT on malformed JSON or Zod schema violations", async () => {
    const badJsonRes = await POST(makeJsonRequest("{invalid json"))
    expect(badJsonRes.status).toBe(400)
    expectSecurityHeaders(badJsonRes)
    expect(ClosingImpactAiErrorResponseSchema.parse(await badJsonRes.json()).code).toBe("INVALID_INPUT")

    const badUuidRes = await POST(makeJsonRequest(JSON.stringify({ ...VALID_PAYLOAD, campaignId: "not-a-uuid" })))
    expect(badUuidRes.status).toBe(400)
    expectSecurityHeaders(badUuidRes)

    const tooManyHighlightsRes = await POST(
      makeJsonRequest(
        JSON.stringify({
          ...VALID_PAYLOAD,
          highlights: Array.from({ length: 11 }, (_, i) => ({ label: `L${i}`, value: `V${i}` })),
        })
      )
    )
    expect(tooManyHighlightsRes.status).toBe(400)
    expectSecurityHeaders(tooManyHighlightsRes)

    const longSummaryRes = await POST(
      makeJsonRequest(JSON.stringify({ ...VALID_PAYLOAD, summary: "x".repeat(10_001) }))
    )
    expect(longSummaryRes.status).toBe(400)
    expectSecurityHeaders(longSummaryRes)

    const badToneRes = await POST(makeJsonRequest(JSON.stringify({ ...VALID_PAYLOAD, tone: "aggressive" })))
    expect(badToneRes.status).toBe(400)
    expectSecurityHeaders(badToneRes)
    expect(mocks.runClosingImpactAiCoach).not.toHaveBeenCalled()
  })

  it("returns 429 RATE_LIMITED with Retry-After on read-only pre-check without calling coach service", async () => {
    const now = Date.now()
    for (let i = 0; i < CLOSING_IMPACT_AI_RATE_LIMIT_MAX_REQUESTS; i += 1) {
      await consumeClosingImpactAiRateLimit(USER_ID, now)
    }

    const res = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(res.status).toBe(429)
    expectSecurityHeaders(res)
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0)
    const body = ClosingImpactAiErrorResponseSchema.parse(await res.json())
    expect(body.code).toBe("RATE_LIMITED")
    expect(body.retryAfterSeconds).toBeGreaterThan(0)
    expect(mocks.runClosingImpactAiCoach).not.toHaveBeenCalled()
  })

  it("does NOT allocate any rate-limit bucket during route pre-check when service rejects with 403", async () => {
    mocks.runClosingImpactAiCoach.mockResolvedValue({
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Không có quyền.",
    })

    const res = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(res.status).toBe(403)
    expectSecurityHeaders(res)
    expect(getClosingImpactAiRateLimitBucketCountForTest()).toBe(0)
  })

  it("forwards service errors (400 CAMPAIGN_LOCKED, 429 + Retry-After, 500 on throw) with security headers", async () => {
    mocks.runClosingImpactAiCoach.mockResolvedValueOnce({
      ok: false,
      status: 400,
      code: "CAMPAIGN_LOCKED",
      error: "Chiến dịch chưa kết thúc.",
    })
    const lockedRes = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(lockedRes.status).toBe(400)
    expectSecurityHeaders(lockedRes)
    expect(ClosingImpactAiErrorResponseSchema.parse(await lockedRes.json()).code).toBe("CAMPAIGN_LOCKED")

    mocks.runClosingImpactAiCoach.mockResolvedValueOnce({
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      error: "Vượt giới hạn.",
      retryAfterSeconds: 42,
    })
    const limitedRes = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(limitedRes.status).toBe(429)
    expectSecurityHeaders(limitedRes)
    expect(limitedRes.headers.get("retry-after")).toBe("42")

    mocks.runClosingImpactAiCoach.mockResolvedValueOnce({
      ok: false,
      status: 503,
      code: "AI_UNAVAILABLE",
      error: "Hệ thống kiểm soát lưu lượng tạm gián đoạn.",
      retryAfterSeconds: 60,
    })
    const unavailableRes = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(unavailableRes.status).toBe(503)
    expectSecurityHeaders(unavailableRes)
    expect(unavailableRes.headers.get("retry-after")).toBe("60")
    const unavailableBody = ClosingImpactAiErrorResponseSchema.parse(await unavailableRes.json())
    expect(unavailableBody.code).toBe("AI_UNAVAILABLE")
    expect(unavailableBody.retryAfterSeconds).toBe(60)

    mocks.runClosingImpactAiCoach.mockRejectedValueOnce(new Error("boom"))
    const errRes = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(errRes.status).toBe(500)
    expectSecurityHeaders(errRes)
    expect(ClosingImpactAiErrorResponseSchema.parse(await errRes.json()).code).toBe("INTERNAL_ERROR")
  })

  it("enforces shared cross-instance global daily cap on dry-run pre-check with 429 and Retry-After", async () => {
    const sharedStore = createInMemoryAiRateLimitStore()
    setAiRateLimitStoreForTests(sharedStore)
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "shared-secret")
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.impactCoach, "2")

    expect((await consumeClosingImpactAiRateLimit(USER_ID)).allowed).toBe(true)
    expect((await consumeClosingImpactAiRateLimit("99999999-9999-4999-8999-999999999999")).allowed).toBe(true)

    const capped = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(capped.status).toBe(429)
    expectSecurityHeaders(capped)
    const retryAfter = Number(capped.headers.get("retry-after"))
    expect(Number.isInteger(retryAfter) && retryAfter >= 1).toBe(true)
    const body = ClosingImpactAiErrorResponseSchema.parse(await capped.json())
    expect(body.code).toBe("RATE_LIMITED")
    expect(body.error).toContain("hạn mức")
    expect(body.retryAfterSeconds).toBe(retryAfter)
    expect(mocks.runClosingImpactAiCoach).not.toHaveBeenCalled()
  })

  it("fails closed with 503 AI_UNAVAILABLE and Retry-After in production when durable store fails", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const failingStore = { consume: vi.fn().mockRejectedValue(new Error("store outage")) }
    setAiRateLimitStoreForTests(failingStore)
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "prod-secret")

    const res = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(res.status).toBe(503)
    expectSecurityHeaders(res)
    expect(res.headers.get("retry-after")).toBe("60")
    const body = ClosingImpactAiErrorResponseSchema.parse(await res.json())
    expect(body.code).toBe("AI_UNAVAILABLE")
    expect(body.retryAfterSeconds).toBe(60)
    expect(failingStore.consume).toHaveBeenCalledTimes(1)
    expect(mocks.runClosingImpactAiCoach).not.toHaveBeenCalled()
    expect(consoleErrorSpy).toHaveBeenCalled()
  })

  it("returns 200 with validated ClosingImpactAiResponse and security headers on happy path (owner & editor)", async () => {
    const ownerRes = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(ownerRes.status).toBe(200)
    expectSecurityHeaders(ownerRes)
    const parsedOwner = ClosingImpactAiResponseSchema.safeParse(await ownerRes.json())
    expect(parsedOwner.success).toBe(true)
    expect(mocks.runClosingImpactAiCoach).toHaveBeenCalledWith(VALID_PAYLOAD, TEST_SESSION)

    mocks.runClosingImpactAiCoach.mockResolvedValueOnce({
      ok: true,
      data: makeSampleSuccess("content_only"),
    })
    const editorRes = await POST(makeJsonRequest(JSON.stringify(VALID_PAYLOAD)))
    expect(editorRes.status).toBe(200)
    expectSecurityHeaders(editorRes)
    const parsedEditor = ClosingImpactAiResponseSchema.safeParse(await editorRes.json())
    expect(parsedEditor.success).toBe(true)
    if (parsedEditor.success) {
      expect(parsedEditor.data.scope).toBe("content_only")
      expect(parsedEditor.data.local.reconciliation).toBeNull()
    }
  })
})
