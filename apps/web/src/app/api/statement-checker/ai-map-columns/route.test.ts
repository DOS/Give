import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mapperMock = vi.hoisted(() => ({
  mapStatementColumnsWithAi: vi.fn(),
}))

vi.mock("@/server/statement-checker/ai-column-mapper", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/statement-checker/ai-column-mapper")>()
  return {
    ...actual,
    mapStatementColumnsWithAi: mapperMock.mapStatementColumnsWithAi,
  }
})

const { resetAiColumnMapperRateLimitForTest } = await import("@/server/statement-checker/ai-column-mapper")
const { AI_DAILY_CAP_ENV_KEYS, createInMemoryAiRateLimitStore, setAiRateLimitStoreForTests } =
  await import("@/server/rate-limit/ai-rate-limit")
const { POST } = await import("./route")

const VALID_PAYLOAD = {
  filename: "exotic-bank.csv",
  rows: [
    ["C1", "C2", "C3", "C4"],
    ["01/11/2026", "+2.000.000", "12.000.000", "GV-DEMO-901 NGUYEN A 09****123"],
    ["02/11/2026", "-500.000", "11.500.000", "CHI VAT TU"],
  ],
}

const VALID_AI_RESULT = {
  ok: true as const,
  provider: "dosclaw" as const,
  confidence: "high" as const,
  layout: {
    bankId: "agribank",
    bankName: "Agribank",
    bankBin: "970405",
    detectionMethod: "ai-override" as const,
    confidence: "high" as const,
    headerRowIndex: 0,
    columns: {
      date: 0,
      debit: null,
      credit: null,
      amount: 1,
      balance: 2,
      ref: null,
      description: 3,
      counterpartyName: null,
      counterpartyAccount: null,
    },
    headers: ["C1", "C2", "C3", "C4"],
  },
}

function makePost(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("https://beta.give.vn/api/statement-checker/ai-map-columns", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://beta.give.vn",
      "sec-fetch-site": "same-origin",
      "x-real-ip": "203.0.113.42",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

beforeEach(() => {
  setAiRateLimitStoreForTests(null)
  resetAiColumnMapperRateLimitForTest()
  mapperMock.mapStatementColumnsWithAi.mockReset()
  mapperMock.mapStatementColumnsWithAi.mockResolvedValue(VALID_AI_RESULT)
})

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("POST /api/statement-checker/ai-map-columns (DOS/Give#608)", () => {
  it("returns 200 with layout, provider, confidence, Cache-Control: no-store, and nosniff on happy path", async () => {
    const res = await POST(makePost(VALID_PAYLOAD))
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")

    const json = (await res.json()) as Record<string, unknown>
    expect(json).toEqual({
      layout: VALID_AI_RESULT.layout,
      provider: "dosclaw",
      confidence: "high",
    })
    expect(mapperMock.mapStatementColumnsWithAi).toHaveBeenCalledTimes(1)
  })

  it("rejects cross-origin requests with 403 and no-store", async () => {
    const res = await POST(makePost(VALID_PAYLOAD, { origin: "https://evil.example", "sec-fetch-site": "cross-site" }))
    expect(res.status).toBe(403)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(mapperMock.mapStatementColumnsWithAi).not.toHaveBeenCalled()
  })

  it("rejects non-JSON Content-Type with 415", async () => {
    const res = await POST(makePost("plain text", { "content-type": "text/plain" }))
    expect(res.status).toBe(415)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const json = (await res.json()) as { messageVi: string }
    expect(json.messageVi).toContain("application/json")
  })

  it("rejects bodies > 8,192 bytes with 413 both with Content-Length and via chunked stream without Content-Length", async () => {
    // 1. Declared Content-Length > 8,192
    const withHeader = await POST(makePost(VALID_PAYLOAD, { "content-length": "9000" }))
    expect(withHeader.status).toBe(413)
    expect(withHeader.headers.get("cache-control")).toBe("no-store")
    expect(((await withHeader.json()) as { messageVi: string }).messageVi).toContain("8 KB")

    // 2. Chunked stream > 8,192 bytes with NO Content-Length header
    const oversizedPayload = JSON.stringify({
      filename: "big.csv",
      rows: [
        ["H1", "H2"],
        ["01/11/2026", "X".repeat(8_500)],
      ],
    })
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = encoder.encode(oversizedPayload)
        controller.enqueue(bytes.slice(0, 4_000))
        controller.enqueue(bytes.slice(4_000))
        controller.close()
      },
    })
    const chunkedReq = new NextRequest("https://beta.give.vn/api/statement-checker/ai-map-columns", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://beta.give.vn",
        "sec-fetch-site": "same-origin",
        "x-real-ip": "203.0.113.43",
      },
      body: stream,
      duplex: "half",
    })
    expect(chunkedReq.headers.get("content-length")).toBeNull()

    const chunkedRes = await POST(chunkedReq)
    expect(chunkedRes.status).toBe(413)
    expect(chunkedRes.headers.get("cache-control")).toBe("no-store")
    expect(mapperMock.mapStatementColumnsWithAi).not.toHaveBeenCalled()
  })

  it("rejects malformed JSON and invalid row/col counts (> 15 rows, > 16 cols, < 2 rows) with 400", async () => {
    const malformed = await POST(makePost("{not-json"))
    expect(malformed.status).toBe(400)
    expect(malformed.headers.get("cache-control")).toBe("no-store")

    const tooFewRows = await POST(makePost({ rows: [["H1", "H2"]] }))
    expect(tooFewRows.status).toBe(400)

    const tooManyRows = await POST(
      makePost({
        rows: Array.from({ length: 16 }, (_, i) => [`0${(i % 9) + 1}/11/2026`, "100000"]),
      })
    )
    expect(tooManyRows.status).toBe(400)

    const tooManyCols = await POST(
      makePost({
        rows: [Array.from({ length: 17 }, (_, i) => `C${i}`), Array.from({ length: 17 }, (_, i) => `V${i}`)],
      })
    )
    expect(tooManyCols.status).toBe(400)
    expect(((await tooManyCols.json()) as { messageVi: string }).messageVi).toContain("16 cột")
    expect(mapperMock.mapStatementColumnsWithAi).not.toHaveBeenCalled()
  })

  it("rate limits the 6th request per client IP within 15 minutes with 429 and Retry-After", async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "203.0.113.99" }))
      expect(res.status).toBe(200)
    }

    const sixth = await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "203.0.113.99" }))
    expect(sixth.status).toBe(429)
    expect(sixth.headers.get("cache-control")).toBe("no-store")
    expect(sixth.headers.get("x-content-type-options")).toBe("nosniff")
    const retryAfter = Number(sixth.headers.get("retry-after"))
    expect(Number.isFinite(retryAfter) && retryAfter > 0).toBe(true)

    const body = (await sixth.json()) as { error: string; messageVi: string }
    expect(body.error).toBe("rate_limited")
    expect(body.messageVi).toContain("5 lần")
    expect(mapperMock.mapStatementColumnsWithAi).toHaveBeenCalledTimes(5)
  })

  it("returns 503 with friendly Vietnamese message when AI providers are unavailable", async () => {
    mapperMock.mapStatementColumnsWithAi.mockResolvedValue({
      ok: false,
      code: "AI_UNAVAILABLE",
      messageVi: "Dịch vụ AI hỗ trợ nhận diện cột hiện chưa sẵn sàng.",
    })

    const res = await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "203.0.113.77" }))
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(await res.json()).toEqual({
      error: "ai_unavailable",
      messageVi: "Dịch vụ AI hỗ trợ nhận diện cột hiện chưa sẵn sàng.",
    })
  })

  it("enforces global daily cap across distinct IPs with 429, Retry-After, Vietnamese manual fallback, and zero LLM calls", async () => {
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.columnMap, "2")

    expect((await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "203.0.113.101" }))).status).toBe(200)
    expect((await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "203.0.113.102" }))).status).toBe(200)

    const capped = await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "203.0.113.103" }))
    expect(capped.status).toBe(429)
    expect(capped.headers.get("cache-control")).toBe("no-store")
    expect(Number(capped.headers.get("retry-after"))).toBeGreaterThan(0)
    const body = (await capped.json()) as { error: string; messageVi: string }
    expect(body.error).toBe("rate_limited")
    expect(body.messageVi).toContain("hạn mức nhận diện cột bằng AI trong ngày")
    expect(body.messageVi).toContain("chọn cột thủ công")
    expect(mapperMock.mapStatementColumnsWithAi).toHaveBeenCalledTimes(2)
  })

  it("shares durable counters across simulated instances via shared AiRateLimitStore", async () => {
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    setAiRateLimitStoreForTests(sharedStore)

    for (let i = 0; i < 5; i += 1) {
      expect((await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "198.51.100.50" }))).status).toBe(200)
    }
    const sixth = await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "198.51.100.50" }))
    expect(sixth.status).toBe(429)
    expect(mapperMock.mapStatementColumnsWithAi).toHaveBeenCalledTimes(5)
  })

  it("fails closed with 503 in VERCEL_ENV=production when durable store is unavailable and never calls LLM", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "prod-hmac-secret")
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "")

    const res = await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "203.0.113.151" }))
    expect(res.status).toBe(503)
    expect(Number(res.headers.get("retry-after"))).toBe(60)
    expect(mapperMock.mapStatementColumnsWithAi).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalled()
  })

  it("durably rate-limits missing-Origin non-browser probes without burning the global daily cap", async () => {
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.columnMap, "1")

    for (let i = 0; i < 5; i += 1) {
      const noOrigin = new NextRequest("https://beta.give.vn/api/statement-checker/ai-map-columns", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "198.51.100.210" },
        body: JSON.stringify(VALID_PAYLOAD),
      })
      expect((await POST(noOrigin)).status).toBe(403)
    }

    const sixth = await POST(
      new NextRequest("https://beta.give.vn/api/statement-checker/ai-map-columns", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "198.51.100.210" },
        body: JSON.stringify(VALID_PAYLOAD),
      })
    )
    expect(sixth.status).toBe(429)
    expect(mapperMock.mapStatementColumnsWithAi).not.toHaveBeenCalled()

    // Global daily budget of 1 was preserved for legitimate same-origin request
    const valid = await POST(makePost(VALID_PAYLOAD, { "x-real-ip": "198.51.100.211" }))
    expect(valid.status).toBe(200)
  })
})
