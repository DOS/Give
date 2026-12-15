import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  runDisbursementReceiptAiCheck: vi.fn(),
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/server/disbursement-ai/receipt-reader", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/disbursement-ai/receipt-reader")>()
  return {
    ...actual,
    runDisbursementReceiptAiCheck: mocks.runDisbursementReceiptAiCheck,
  }
})

import {
  DISBURSEMENT_AI_MAX_BYTES,
  type DisbursementAiCheckErrorResponse,
  type DisbursementAiCheckResponse,
} from "@/lib/disbursement-receipt"

const { AI_DAILY_CAP_ENV_KEYS, createInMemoryAiRateLimitStore, setAiRateLimitStoreForTests } =
  await import("@/server/rate-limit/ai-rate-limit")
const {
  consumeDisbursementAiRateLimit,
  deriveDisbursementAiRateLimitKey,
  getDisbursementAiRateLimitBucketCountForTest,
  resetDisbursementAiRateLimitForTest,
} = await import("@/server/disbursement-ai/receipt-reader")
const { POST } = await import("./route")

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"
const TX_ID = "22222222-2222-4222-8222-222222222222"

const TEST_SESSION = {
  user: { id: "33333333-3333-4333-8333-333333333333", email: "owner@example.com", name: "Owner" },
  accessToken: "jwt-access-token",
}

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const VALID_JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
])

const SAMPLE_SUCCESS: DisbursementAiCheckResponse = {
  ok: true,
  reconciliation: {
    status: "exact_match",
    txAmountVnd: "15000000",
    receiptAmountVnd: "15000000",
    diffVnd: "0",
    absDiffVnd: "0",
    summaryVi: "Số tiền trên chứng từ (15.000.000 ₫) khớp chính xác 100% với giao dịch ngân hàng.",
  },
  dateReconciliation: {
    status: "same_day",
    txDateVn: "2026-12-10",
    receiptDateVn: "2026-12-10",
    diffDays: 0,
    summaryVi: "Ngày trên chứng từ (10/12/2026) trùng khớp cùng ngày giao dịch ngân hàng (giờ Việt Nam).",
  },
  piiRisks: [
    {
      id: "pii-1",
      kind: "phone",
      severity: "medium",
      labelVi: "Phát hiện số điện thoại cá nhân",
      adviceVi: "Nên che số điện thoại trước khi đăng công khai.",
      approxBox: { x: 0.1, y: 0.2, width: 0.25, height: 0.05 },
    },
  ],
  suggestedCategory: "beneficiary",
  suggestedEvidenceKind: "invoice",
  suggestedMilestoneId: "44444444-4444-4444-8444-444444444444",
  suggestedPurposeVi: "Thanh toán viện phí đợt 1",
  suggestedRecipientVi: "Bệnh viện Nhi Đồng 1",
  summaryVi: "Hóa đơn rõ nét, khớp số tiền giao dịch.",
  confidence: "high",
  disclaimerVi: "Lưu ý tham khảo.",
  checkedAt: "2026-12-10T06:00:00.000Z",
}

function buildMultipartRequest(
  bytes: Uint8Array,
  options: {
    campaignId?: string | null
    transactionId?: string | null
    fileName?: string
    fileMime?: string
    fieldName?: string
    headers?: Record<string, string>
  } = {}
): NextRequest {
  const boundary = "----GiveDisbursementTestBoundary777"
  const fieldName = options.fieldName ?? "image"
  const fileName = options.fileName ?? "receipt.png"
  const fileMime = options.fileMime ?? "image/png"
  const campaignId = options.campaignId === undefined ? CAMPAIGN_ID : options.campaignId
  const transactionId = options.transactionId === undefined ? TX_ID : options.transactionId

  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []

  if (campaignId !== null) {
    parts.push(
      encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="campaignId"\r\n\r\n${campaignId}\r\n`)
    )
  }
  if (transactionId !== null) {
    parts.push(
      encoder.encode(
        `--${boundary}\r\nContent-Disposition: form-data; name="transactionId"\r\n\r\n${transactionId}\r\n`
      )
    )
  }

  parts.push(
    encoder.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${fileMime}\r\n\r\n`
    )
  )
  parts.push(bytes)
  parts.push(encoder.encode(`\r\n--${boundary}--\r\n`))

  const totalLength = parts.reduce((sum, part) => sum + part.byteLength, 0)
  const body = new Uint8Array(totalLength)
  let offset = 0
  for (const part of parts) {
    body.set(part, offset)
    offset += part.byteLength
  }

  return new NextRequest("https://beta.give.vn/api/campaigns/disbursement-ai-check", {
    method: "POST",
    headers: {
      "content-type": `multipart/form-data; boundary=${boundary}`,
      origin: "https://beta.give.vn",
      "sec-fetch-site": "same-origin",
      "x-real-ip": "203.0.113.10",
      ...options.headers,
    },
    body,
  })
}

function expectSecurityHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("no-store")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
}

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

beforeEach(() => {
  resetDisbursementAiRateLimitForTest()
  mocks.getSession.mockReset()
  mocks.runDisbursementReceiptAiCheck.mockReset()
  mocks.getSession.mockResolvedValue(TEST_SESSION)
  mocks.runDisbursementReceiptAiCheck.mockResolvedValue({ ok: true, data: SAMPLE_SUCCESS })
})

describe("POST /api/campaigns/disbursement-ai-check (Give v31A Phase 1, DOS/Give#639)", () => {
  it("accepts valid PNG, JPEG, and WebP uploads with 200 and Cache-Control: no-store + nosniff", async () => {
    const cases = [
      { bytes: VALID_PNG_BYTES, fileName: "r.png", fileMime: "image/png", expectedMime: "image/png" },
      { bytes: VALID_JPEG_BYTES, fileName: "r.jpg", fileMime: "image/jpeg", expectedMime: "image/jpeg" },
      { bytes: VALID_WEBP_BYTES, fileName: "r.webp", fileMime: "image/webp", expectedMime: "image/webp" },
    ] as const

    for (const c of cases) {
      mocks.runDisbursementReceiptAiCheck.mockClear()
      const res = await POST(buildMultipartRequest(c.bytes, { fileName: c.fileName, fileMime: c.fileMime }))
      expect(res.status).toBe(200)
      expectSecurityHeaders(res)
      expect(await res.json()).toEqual(SAMPLE_SUCCESS)
      expect(mocks.runDisbursementReceiptAiCheck).toHaveBeenCalledTimes(1)
      const [inputArg, sessionArg] = mocks.runDisbursementReceiptAiCheck.mock.calls[0]
      expect(inputArg.campaignId).toBe(CAMPAIGN_ID)
      expect(inputArg.transactionId).toBe(TX_ID)
      expect(inputArg.mimeType).toBe(c.expectedMime)
      expect(sessionArg).toEqual(TEST_SESSION)
    }
  })

  it("rejects cross-origin CSRF requests with 403 before session check", async () => {
    const res = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, {
        headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      })
    )
    expect(res.status).toBe(403)
    expectSecurityHeaders(res)
    expect(((await res.json()) as DisbursementAiCheckErrorResponse).code).toBe("FORBIDDEN_ORIGIN")
    expect(mocks.getSession).not.toHaveBeenCalled()
  })

  it("rejects unauthenticated requests with 401 UNAUTHORIZED", async () => {
    mocks.getSession.mockResolvedValueOnce(null)
    const res = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(res.status).toBe(401)
    expectSecurityHeaders(res)
    expect(((await res.json()) as DisbursementAiCheckErrorResponse).code).toBe("UNAUTHORIZED")
    expect(mocks.runDisbursementReceiptAiCheck).not.toHaveBeenCalled()
  })

  it("rejects non-multipart Content-Type with 415 UNSUPPORTED_MEDIA_TYPE", async () => {
    const req = new NextRequest("https://beta.give.vn/api/campaigns/disbursement-ai-check", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://beta.give.vn",
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({ campaignId: CAMPAIGN_ID }),
    })
    const res = await POST(req)
    expect(res.status).toBe(415)
    expectSecurityHeaders(res)
    expect(((await res.json()) as DisbursementAiCheckErrorResponse).code).toBe("UNSUPPORTED_MEDIA_TYPE")
  })

  it("rejects oversized Content-Length and chunked stream without Content-Length with 413 PAYLOAD_TOO_LARGE", async () => {
    const headerOversize = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, {
        headers: { "content-length": String(DISBURSEMENT_AI_MAX_BYTES + 100_000) },
      })
    )
    expect(headerOversize.status).toBe(413)
    expectSecurityHeaders(headerOversize)
    expect(((await headerOversize.json()) as DisbursementAiCheckErrorResponse).code).toBe("PAYLOAD_TOO_LARGE")

    // Chunked stream > 4 MB + 64 KiB without Content-Length
    const chunk = new Uint8Array(1_100_000)
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 4; i += 1) controller.enqueue(chunk)
        controller.close()
      },
    })
    const chunkedReq = new NextRequest("https://beta.give.vn/api/campaigns/disbursement-ai-check", {
      method: "POST",
      headers: {
        "content-type": "multipart/form-data; boundary=----GiveChunkedBoundary",
        origin: "https://beta.give.vn",
        "sec-fetch-site": "same-origin",
      },
      body: stream,
      duplex: "half",
    })
    expect(chunkedReq.headers.get("content-length")).toBeNull()

    const chunkedRes = await POST(chunkedReq)
    expect(chunkedRes.status).toBe(413)
    expectSecurityHeaders(chunkedRes)
    expect(((await chunkedRes.json()) as DisbursementAiCheckErrorResponse).code).toBe("PAYLOAD_TOO_LARGE")
    expect(mocks.runDisbursementReceiptAiCheck).not.toHaveBeenCalled()
  })

  it("rejects invalid UUIDs, empty image, and >4 MB image inside bounded multipart", async () => {
    const badCampaign = await POST(buildMultipartRequest(VALID_PNG_BYTES, { campaignId: "not-a-uuid" }))
    expect(badCampaign.status).toBe(400)
    expectSecurityHeaders(badCampaign)
    expect(((await badCampaign.json()) as DisbursementAiCheckErrorResponse).code).toBe("INVALID_INPUT")

    const badTx = await POST(buildMultipartRequest(VALID_PNG_BYTES, { transactionId: "not-a-uuid" }))
    expect(badTx.status).toBe(400)
    expectSecurityHeaders(badTx)

    const emptyImg = await POST(buildMultipartRequest(new Uint8Array(0)))
    expect(emptyImg.status).toBe(400)
    expectSecurityHeaders(emptyImg)

    const oversizedImg = new Uint8Array(DISBURSEMENT_AI_MAX_BYTES + 1)
    oversizedImg.set(VALID_PNG_BYTES, 0)
    const tooLarge = await POST(buildMultipartRequest(oversizedImg))
    expect(tooLarge.status).toBe(413)
    expectSecurityHeaders(tooLarge)
    expect(((await tooLarge.json()) as DisbursementAiCheckErrorResponse).code).toBe("PAYLOAD_TOO_LARGE")
  })

  it("rejects spoofed SVG, HTML, and PDF files renamed to .png via magic-bytes sniffing with 415", async () => {
    const encoder = new TextEncoder()
    const spoofs = [
      encoder.encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      encoder.encode("<!DOCTYPE html><html><body>fake</body></html>"),
      encoder.encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj"),
    ]
    for (const bytes of spoofs) {
      const res = await POST(buildMultipartRequest(bytes, { fileName: "receipt.png", fileMime: "image/png" }))
      expect(res.status).toBe(415)
      expectSecurityHeaders(res)
      expect(((await res.json()) as DisbursementAiCheckErrorResponse).code).toBe("UNSUPPORTED_MEDIA_TYPE")
    }
    expect(mocks.runDisbursementReceiptAiCheck).not.toHaveBeenCalled()
  })

  it("rate limits the 11th request per user within 15 min with 429 + Retry-After even when rotating IP headers, and never creates buckets on unauthorized/forged calls", async () => {
    // Forged / unauthorized calls returning 401 or 403 must NOT create or consume any rate-limit bucket
    mocks.runDisbursementReceiptAiCheck.mockResolvedValueOnce({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Phiên đăng nhập đã hết hạn.",
    })
    const forgedRes = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(forgedRes.status).toBe(401)
    expect(getDisbursementAiRateLimitBucketCountForTest()).toBe(0)

    mocks.runDisbursementReceiptAiCheck.mockResolvedValueOnce({
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Chỉ chủ chiến dịch mới có quyền.",
    })
    const forbiddenRes = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(forbiddenRes.status).toBe(403)
    expect(getDisbursementAiRateLimitBucketCountForTest()).toBe(0)

    mocks.runDisbursementReceiptAiCheck.mockReset()
    // Simulate verified owner quota consumption inside `runDisbursementReceiptAiCheck`
    mocks.runDisbursementReceiptAiCheck.mockImplementation(async (_input, session) => {
      const key = deriveDisbursementAiRateLimitKey({ userId: session.user.id })
      const rl = await consumeDisbursementAiRateLimit(key)
      if (!rl.allowed) {
        return {
          ok: false,
          status: 429,
          code: "RATE_LIMITED",
          error: "Đã vượt giới hạn.",
          retryAfterSeconds: rl.retryAfterSeconds,
        }
      }
      return { ok: true, data: SAMPLE_SUCCESS }
    })

    for (let i = 0; i < 10; i += 1) {
      const rotatedIp = `203.0.113.${20 + i}`
      const res = await POST(
        buildMultipartRequest(VALID_PNG_BYTES, {
          headers: {
            "x-real-ip": rotatedIp,
            "x-vercel-forwarded-for": rotatedIp,
            "x-forwarded-for": rotatedIp,
          },
        })
      )
      expect(res.status).toBe(200)
    }

    // 11th request is rejected by the read-only pre-check BEFORE streaming / calling the service
    const eleventh = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, {
        headers: {
          "x-real-ip": "198.51.100.250",
          "x-vercel-forwarded-for": "198.51.100.250",
          "x-forwarded-for": "198.51.100.250",
        },
      })
    )
    expect(eleventh.status).toBe(429)
    expectSecurityHeaders(eleventh)
    const retryAfter = Number(eleventh.headers.get("retry-after"))
    expect(Number.isInteger(retryAfter) && retryAfter >= 1).toBe(true)
    const body = (await eleventh.json()) as DisbursementAiCheckErrorResponse
    expect(body.code).toBe("RATE_LIMITED")
    expect(body.retryAfterSeconds).toBe(retryAfter)
    expect(mocks.runDisbursementReceiptAiCheck).toHaveBeenCalledTimes(10)
  })

  it("maps service errors (403, 404, 400 returned tx, 429 with Retry-After, 503, 502, 500) and arrayBuffer read failures cleanly", async () => {
    const errorCases = [
      { status: 403 as const, code: "FORBIDDEN" as const, error: "Chỉ chủ chiến dịch mới có quyền." },
      { status: 404 as const, code: "NOT_FOUND" as const, error: "Không tìm thấy giao dịch." },
      { status: 400 as const, code: "RETURNED_TRANSACTION" as const, error: "Ngân hàng đã trả lại khoản chuyển." },
      {
        status: 503 as const,
        code: "AI_UNAVAILABLE" as const,
        error: "AI chưa sẵn sàng; dùng che ảnh trên trình duyệt.",
      },
      { status: 502 as const, code: "SCAN_FAILED" as const, error: "Lỗi phân tích ảnh." },
    ]

    for (const c of errorCases) {
      mocks.runDisbursementReceiptAiCheck.mockResolvedValueOnce({ ok: false, ...c })
      const res = await POST(buildMultipartRequest(VALID_PNG_BYTES))
      expect(res.status).toBe(c.status)
      expectSecurityHeaders(res)
      const body = (await res.json()) as DisbursementAiCheckErrorResponse
      expect(body.ok).toBe(false)
      expect(body.code).toBe(c.code)
    }

    // Service-side 429 propagates Retry-After header + retryAfterSeconds
    mocks.runDisbursementReceiptAiCheck.mockResolvedValueOnce({
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      error: "Bạn đã dùng hết 10 lượt kiểm tra.",
      retryAfterSeconds: 42,
    })
    const service429 = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(service429.status).toBe(429)
    expectSecurityHeaders(service429)
    expect(service429.headers.get("retry-after")).toBe("42")
    const body429 = (await service429.json()) as DisbursementAiCheckErrorResponse
    expect(body429.code).toBe("RATE_LIMITED")
    expect(body429.retryAfterSeconds).toBe(42)

    // Failing imageEntry.arrayBuffer() returns 400 INVALID_INPUT with security headers
    const arrayBufferSpy = vi.spyOn(Blob.prototype, "arrayBuffer").mockRejectedValueOnce(new Error("stream read fail"))
    try {
      const readErrRes = await POST(buildMultipartRequest(VALID_PNG_BYTES))
      expect(readErrRes.status).toBe(400)
      expectSecurityHeaders(readErrRes)
      expect(((await readErrRes.json()) as DisbursementAiCheckErrorResponse).code).toBe("INVALID_INPUT")
    } finally {
      arrayBufferSpy.mockRestore()
    }

    // Service-side 503 with retryAfterSeconds propagates Retry-After header + retryAfterSeconds
    mocks.runDisbursementReceiptAiCheck.mockResolvedValueOnce({
      ok: false,
      status: 503,
      code: "AI_UNAVAILABLE",
      error: "Hệ thống kiểm soát lưu lượng tạm gián đoạn.",
      retryAfterSeconds: 60,
    })
    const service503 = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(service503.status).toBe(503)
    expectSecurityHeaders(service503)
    expect(service503.headers.get("retry-after")).toBe("60")
    const body503 = (await service503.json()) as DisbursementAiCheckErrorResponse
    expect(body503.code).toBe("AI_UNAVAILABLE")
    expect(body503.retryAfterSeconds).toBe(60)

    // Unexpected throw -> 500 without leaking raw exception details
    mocks.runDisbursementReceiptAiCheck.mockRejectedValueOnce(new Error("Secret 0912345678 stack"))
    const crashed = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(crashed.status).toBe(500)
    expectSecurityHeaders(crashed)
    const text = await crashed.text()
    expect(text).not.toContain("0912345678")
    expect(text).not.toContain("Secret")
  })

  it("enforces shared cross-instance global daily cap on dry-run pre-check with 429 and Retry-After", async () => {
    const sharedStore = createInMemoryAiRateLimitStore()
    setAiRateLimitStoreForTests(sharedStore)
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "shared-secret")
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.receiptReader, "2")

    const keyA = deriveDisbursementAiRateLimitKey({ userId: TEST_SESSION.user.id })
    const keyB = deriveDisbursementAiRateLimitKey({ userId: "99999999-9999-4999-8999-999999999999" })
    expect((await consumeDisbursementAiRateLimit(keyA)).allowed).toBe(true)
    expect((await consumeDisbursementAiRateLimit(keyB)).allowed).toBe(true)

    const capped = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(capped.status).toBe(429)
    expectSecurityHeaders(capped)
    const retryAfter = Number(capped.headers.get("retry-after"))
    expect(Number.isInteger(retryAfter) && retryAfter >= 1).toBe(true)
    const body = (await capped.json()) as DisbursementAiCheckErrorResponse
    expect(body.code).toBe("RATE_LIMITED")
    expect(body.error).toContain("hạn mức")
    expect(body.retryAfterSeconds).toBe(retryAfter)
    expect(mocks.runDisbursementReceiptAiCheck).not.toHaveBeenCalled()
  })

  it("fails closed with 503 AI_UNAVAILABLE and Retry-After in production when durable store fails", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const failingStore = { consume: vi.fn().mockRejectedValue(new Error("store outage")) }
    setAiRateLimitStoreForTests(failingStore)
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "prod-secret")

    const res = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(res.status).toBe(503)
    expectSecurityHeaders(res)
    expect(res.headers.get("retry-after")).toBe("60")
    const body = (await res.json()) as DisbursementAiCheckErrorResponse
    expect(body.code).toBe("AI_UNAVAILABLE")
    expect(body.retryAfterSeconds).toBe(60)
    expect(failingStore.consume).toHaveBeenCalledTimes(1)
    expect(mocks.runDisbursementReceiptAiCheck).not.toHaveBeenCalled()
    expect(consoleErrorSpy).toHaveBeenCalled()
  })
})
