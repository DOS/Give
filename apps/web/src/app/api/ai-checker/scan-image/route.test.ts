import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const scannerMock = vi.hoisted(() => ({
  scanProofImageAndScreen: vi.fn(),
}))

vi.mock("@/server/ai-screening/image-scanner", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/ai-screening/image-scanner")>()
  return {
    ...actual,
    scanProofImageAndScreen: scannerMock.scanProofImageAndScreen,
  }
})

import {
  IMAGE_SCAN_MAX_BYTES,
  type ImageScanErrorResponse,
  type ImageScanResponse,
} from "@/lib/ai-screening/image-scanner-types"
import { SCREENING_DISCLAIMER_VI, type ScreeningReport } from "@/lib/ai-screening/types"

const { resetImageScanRateLimitForTest } = await import("@/server/ai-screening/image-scanner")
const { AI_DAILY_CAP_ENV_KEYS, createInMemoryAiRateLimitStore, setAiRateLimitStoreForTests } =
  await import("@/server/rate-limit/ai-rate-limit")
const { POST } = await import("./route")

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const VALID_JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
])

const SAMPLE_REPORT: ScreeningReport = {
  overallScore: 18,
  riskLevel: "low",
  trustLabelVi: "Tín hiệu minh bạch ổn định",
  summaryVi: "Các lớp kiểm tra chính cho thấy tín hiệu minh bạch ổn định (điểm rủi ro 18/100).",
  pillars: {
    phone: { pillar: "phone", labelVi: "Số điện thoại", score: 0, level: "low", checked: true, signals: [] },
    bank_account: {
      pillar: "bank_account",
      labelVi: "Tài khoản nhận tiền",
      score: 0,
      level: "low",
      checked: true,
      signals: [],
    },
    organizer: { pillar: "organizer", labelVi: "Người tổ chức", score: 0, level: "low", checked: false, signals: [] },
    campaign_content: {
      pillar: "campaign_content",
      labelVi: "Nội dung & Nghị định 93",
      score: 18,
      level: "low",
      checked: true,
      signals: [],
    },
  },
  signals: [],
  dosafe: { status: "ok", verdicts: [] },
  ai: { status: "skipped_no_key", decree93Gaps: [], recommendedChecksVi: [] },
  disclaimerVi: SCREENING_DISCLAIMER_VI,
  checkedAt: "2026-12-12T18:00:00.000Z",
}

const VALID_SCAN_RESPONSE: ImageScanResponse = {
  ok: true,
  extraction: {
    sourceKind: "fundraising_post",
    phones: [{ phone: "0912345678", phoneMasked: "****5678" }],
    bankAccounts: [
      {
        accountNumber: "19034567890123",
        accountMasked: "****0123",
        bankName: "HDBank",
        bankBin: "970437",
        accountHolderName: "NGUYEN VAN A",
      },
    ],
    organizerName: "Nhóm Thiện Nguyện Minh Họa",
    campaignTitle: "Hỗ trợ học bổng vùng cao",
    storyExcerpt: "Chuyển khoản ủng hộ học bổng vùng cao qua HDBank.",
    amountMentionedVnd: "50000000",
    visualRedFlags: [],
    confidence: "high",
    containsNoFundraisingData: false,
  },
  report: SAMPLE_REPORT,
  message: "Đã trích xuất thông tin từ ảnh và hoàn tất đối chiếu tự động qua Give & DOSafe.",
}

function buildMultipartRequest(
  bytes: Uint8Array,
  options: {
    fileName?: string
    fileMime?: string
    fieldName?: string
    headers?: Record<string, string>
  } = {}
): NextRequest {
  const boundary = "----GiveTestBoundary987654"
  const fieldName = options.fieldName ?? "image"
  const fileName = options.fileName ?? "proof.png"
  const fileMime = options.fileMime ?? "image/png"

  const encoder = new TextEncoder()
  const preamble = encoder.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${fileMime}\r\n\r\n`
  )
  const epilogue = encoder.encode(`\r\n--${boundary}--\r\n`)

  const body = new Uint8Array(preamble.byteLength + bytes.byteLength + epilogue.byteLength)
  body.set(preamble, 0)
  body.set(bytes, preamble.byteLength)
  body.set(epilogue, preamble.byteLength + bytes.byteLength)

  return new NextRequest("https://beta.give.vn/api/ai-checker/scan-image", {
    method: "POST",
    headers: {
      "content-type": `multipart/form-data; boundary=${boundary}`,
      origin: "https://beta.give.vn",
      "sec-fetch-site": "same-origin",
      "x-real-ip": "203.0.113.42",
      ...options.headers,
    },
    body,
  })
}

beforeEach(() => {
  setAiRateLimitStoreForTests(null)
  resetImageScanRateLimitForTest()
  scannerMock.scanProofImageAndScreen.mockReset()
  scannerMock.scanProofImageAndScreen.mockResolvedValue(VALID_SCAN_RESPONSE)
})

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("POST /api/ai-checker/scan-image (DOS/Give#615)", () => {
  it("accepts valid PNG, JPEG, and WebP images with 200, Cache-Control: no-store, and nosniff", async () => {
    const cases = [
      { bytes: VALID_PNG_BYTES, fileName: "receipt.png", fileMime: "image/png", expectedMime: "image/png" },
      { bytes: VALID_JPEG_BYTES, fileName: "post.jpg", fileMime: "image/jpeg", expectedMime: "image/jpeg" },
      { bytes: VALID_WEBP_BYTES, fileName: "statement.webp", fileMime: "image/webp", expectedMime: "image/webp" },
    ] as const

    for (const c of cases) {
      scannerMock.scanProofImageAndScreen.mockClear()
      const res = await POST(
        buildMultipartRequest(c.bytes, {
          fileName: c.fileName,
          fileMime: c.fileMime,
          headers: { "x-real-ip": "203.0.113.10" },
        })
      )
      expect(res.status).toBe(200)
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(res.headers.get("x-content-type-options")).toBe("nosniff")

      const json = (await res.json()) as ImageScanResponse
      expect(json.ok).toBe(true)
      expect(json.extraction.bankAccounts[0].bankBin).toBe("970437")
      expect(json.report?.riskLevel).toBe("low")

      expect(scannerMock.scanProofImageAndScreen).toHaveBeenCalledTimes(1)
      const arg = scannerMock.scanProofImageAndScreen.mock.calls[0][0] as { bytes: Uint8Array; mimeType: string }
      expect(arg.mimeType).toBe(c.expectedMime)
      expect(arg.bytes.byteLength).toBe(c.bytes.byteLength)
    }
  })

  it("rejects cross-origin requests with 403 FORBIDDEN_ORIGIN and security headers", async () => {
    const res = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, {
        headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      })
    )
    expect(res.status).toBe(403)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    const json = (await res.json()) as ImageScanErrorResponse
    expect(json.ok).toBe(false)
    expect(json.code).toBe("FORBIDDEN_ORIGIN")
    expect(scannerMock.scanProofImageAndScreen).not.toHaveBeenCalled()
  })

  it("rejects non-multipart Content-Type with 415 UNSUPPORTED_MEDIA_TYPE", async () => {
    const req = new NextRequest("https://beta.give.vn/api/ai-checker/scan-image", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://beta.give.vn",
        "sec-fetch-site": "same-origin",
        "x-real-ip": "203.0.113.11",
      },
      body: JSON.stringify({ image: "not-multipart" }),
    })

    const res = await POST(req)
    expect(res.status).toBe(415)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const json = (await res.json()) as ImageScanErrorResponse
    expect(json.code).toBe("UNSUPPORTED_MEDIA_TYPE")
    expect(scannerMock.scanProofImageAndScreen).not.toHaveBeenCalled()
  })

  it("rejects oversized Content-Length with 413 PAYLOAD_TOO_LARGE", async () => {
    const res = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, {
        headers: {
          "content-length": String(IMAGE_SCAN_MAX_BYTES + 100_000),
          "x-real-ip": "203.0.113.12",
        },
      })
    )
    expect(res.status).toBe(413)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const json = (await res.json()) as ImageScanErrorResponse
    expect(json.code).toBe("PAYLOAD_TOO_LARGE")
    expect(scannerMock.scanProofImageAndScreen).not.toHaveBeenCalled()
  })

  it("rejects oversized chunked stream without Content-Length with 413 PAYLOAD_TOO_LARGE", async () => {
    const chunk = new Uint8Array(1_000_000)
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 5; i += 1) {
          controller.enqueue(chunk)
        }
        controller.close()
      },
    })

    const chunkedReq = new NextRequest("https://beta.give.vn/api/ai-checker/scan-image", {
      method: "POST",
      headers: {
        "content-type": "multipart/form-data; boundary=----GiveChunkedBoundary",
        origin: "https://beta.give.vn",
        "sec-fetch-site": "same-origin",
        "x-real-ip": "203.0.113.13",
      },
      body: stream,
      duplex: "half",
    })
    expect(chunkedReq.headers.get("content-length")).toBeNull()

    const res = await POST(chunkedReq)
    expect(res.status).toBe(413)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const json = (await res.json()) as ImageScanErrorResponse
    expect(json.code).toBe("PAYLOAD_TOO_LARGE")
    expect(scannerMock.scanProofImageAndScreen).not.toHaveBeenCalled()
  })

  it("rejects spoofed SVG, HTML, and PDF files renamed to .png/.jpg with 415 via magic-bytes sniffing", async () => {
    const encoder = new TextEncoder()
    const spoofedFiles = [
      {
        bytes: encoder.encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
        ip: "203.0.113.21",
      },
      { bytes: encoder.encode("<!DOCTYPE html><html><body>fake</body></html>"), ip: "203.0.113.22" },
      { bytes: encoder.encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj"), ip: "203.0.113.23" },
    ]

    for (const spoof of spoofedFiles) {
      const res = await POST(
        buildMultipartRequest(spoof.bytes, {
          fileName: "renamed-proof.png",
          fileMime: "image/png",
          headers: { "x-real-ip": spoof.ip },
        })
      )
      expect(res.status).toBe(415)
      expect(res.headers.get("cache-control")).toBe("no-store")
      const json = (await res.json()) as ImageScanErrorResponse
      expect(json.code).toBe("UNSUPPORTED_MEDIA_TYPE")
    }
    expect(scannerMock.scanProofImageAndScreen).not.toHaveBeenCalled()
  })

  it("rejects empty file or missing image field with 400 INVALID_IMAGE", async () => {
    const emptyRes = await POST(
      buildMultipartRequest(new Uint8Array(0), {
        headers: { "x-real-ip": "203.0.113.31" },
      })
    )
    expect(emptyRes.status).toBe(400)
    expect(((await emptyRes.json()) as ImageScanErrorResponse).code).toBe("INVALID_IMAGE")

    const wrongFieldRes = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, {
        fieldName: "file",
        headers: { "x-real-ip": "203.0.113.32" },
      })
    )
    expect(wrongFieldRes.status).toBe(400)
    expect(((await wrongFieldRes.json()) as ImageScanErrorResponse).code).toBe("INVALID_IMAGE")
    expect(scannerMock.scanProofImageAndScreen).not.toHaveBeenCalled()
  })

  it("rate limits the 6th request per IP within 15 minutes with 429 RATE_LIMITED and Retry-After", async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "203.0.113.99" } }))
      expect(res.status).toBe(200)
    }

    const sixth = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "203.0.113.99" } }))
    expect(sixth.status).toBe(429)
    expect(sixth.headers.get("cache-control")).toBe("no-store")
    expect(sixth.headers.get("x-content-type-options")).toBe("nosniff")

    const retryAfter = Number(sixth.headers.get("retry-after"))
    expect(Number.isFinite(retryAfter) && retryAfter > 0).toBe(true)

    const body = (await sixth.json()) as ImageScanErrorResponse
    expect(body.ok).toBe(false)
    expect(body.code).toBe("RATE_LIMITED")
    expect(body.retryAfterSeconds).toBe(retryAfter)
    expect(scannerMock.scanProofImageAndScreen).toHaveBeenCalledTimes(5)
  })

  it("returns 503 with friendly Vietnamese manual-tab fallback when AI is unavailable", async () => {
    scannerMock.scanProofImageAndScreen.mockResolvedValueOnce({
      ok: false,
      code: "AI_UNAVAILABLE",
      error: "Dịch vụ quét ảnh AI tạm thời chưa sẵn sàng. Bạn vẫn có thể chuyển sang tab Kiểm tra thủ công.",
    } satisfies ImageScanErrorResponse)

    const res = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "203.0.113.77" } }))
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")

    const body = (await res.json()) as ImageScanErrorResponse
    expect(body.ok).toBe(false)
    expect(body.code).toBe("AI_UNAVAILABLE")
    expect(body.error).toContain("Kiểm tra thủ công")
  })

  it("rejects an extracted image file > 4.5 MB inside a bounded multipart body with 413", async () => {
    const oversizedImage = new Uint8Array(IMAGE_SCAN_MAX_BYTES + 1)
    oversizedImage.set(VALID_PNG_BYTES, 0)

    const res = await POST(
      buildMultipartRequest(oversizedImage, {
        headers: { "x-real-ip": "203.0.113.88" },
      })
    )
    expect(res.status).toBe(413)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(((await res.json()) as ImageScanErrorResponse).code).toBe("PAYLOAD_TOO_LARGE")
    expect(scannerMock.scanProofImageAndScreen).not.toHaveBeenCalled()
  })

  it("returns 502 SCAN_FAILED when vision scanning fails transiently", async () => {
    scannerMock.scanProofImageAndScreen.mockResolvedValueOnce({
      ok: false,
      code: "SCAN_FAILED",
      error: "Không thể phân tích ảnh chụp lúc này.",
    } satisfies ImageScanErrorResponse)

    const res = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "203.0.113.78" } }))
    expect(res.status).toBe(502)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(((await res.json()) as ImageScanErrorResponse).code).toBe("SCAN_FAILED")
  })

  it("returns 504 SCAN_TIMEOUT with degradedReason when DOSafe times out", async () => {
    scannerMock.scanProofImageAndScreen.mockResolvedValueOnce({
      ok: false,
      code: "SCAN_TIMEOUT",
      degradedReason: "timeout",
      error: "Hệ thống kiểm tra ảnh chứng từ phản hồi quá thời gian chờ.",
    } satisfies ImageScanErrorResponse)

    const res = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "203.0.113.79" } }))
    expect(res.status).toBe(504)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    const body = (await res.json()) as ImageScanErrorResponse
    expect(body.ok).toBe(false)
    expect(body.code).toBe("SCAN_TIMEOUT")
    expect(body.degradedReason).toBe("timeout")
  })

  it("enforces global daily cap across distinct IPs with 429, Retry-After, Vietnamese copy, and zero LLM calls", async () => {
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.imageScan, "2")

    const r1 = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "203.0.113.101" } }))
    const r2 = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "203.0.113.102" } }))
    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)

    const r3 = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "203.0.113.103" } }))
    expect(r3.status).toBe(429)
    expect(r3.headers.get("cache-control")).toBe("no-store")
    expect(Number(r3.headers.get("retry-after"))).toBeGreaterThan(0)
    const body = (await r3.json()) as ImageScanErrorResponse
    expect(body.code).toBe("RATE_LIMITED")
    expect(body.error).toContain("hạn mức quét ảnh AI trong ngày")
    expect(scannerMock.scanProofImageAndScreen).toHaveBeenCalledTimes(2)
  })

  it("shares durable counters across simulated instances via shared AiRateLimitStore", async () => {
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    setAiRateLimitStoreForTests(sharedStore)

    // 3 hits from "instance A" + 2 hits from "instance B" sharing the same durable store
    for (let i = 0; i < 5; i += 1) {
      const res = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "198.51.100.44" } }))
      expect(res.status).toBe(200)
    }

    const sixth = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "198.51.100.44" } }))
    expect(sixth.status).toBe(429)
    expect(scannerMock.scanProofImageAndScreen).toHaveBeenCalledTimes(5)
  })

  it("fails closed with 503 AI_UNAVAILABLE in VERCEL_ENV=production when durable store fails and never calls LLM", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "prod-hmac-secret")
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "")

    const res = await POST(buildMultipartRequest(VALID_PNG_BYTES, { headers: { "x-real-ip": "203.0.113.150" } }))
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(Number(res.headers.get("retry-after"))).toBe(60)
    const body = (await res.json()) as ImageScanErrorResponse
    expect(body.code).toBe("AI_UNAVAILABLE")
    expect(scannerMock.scanProofImageAndScreen).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalled()
  })

  it("durably rate-limits missing-Origin non-browser probes without burning the global daily cap and caps spoofed Origin", async () => {
    vi.stubEnv(AI_DAILY_CAP_ENV_KEYS.imageScan, "2")

    // 1. Non-browser requests with NO Origin / Referer: never reach AI, durably rate-limited on 6th hit
    for (let i = 0; i < 5; i += 1) {
      const noOriginReq = new NextRequest("https://beta.give.vn/api/ai-checker/scan-image", {
        method: "POST",
        headers: {
          "content-type": "multipart/form-data; boundary=----NoOrigin",
          "x-real-ip": "198.51.100.200",
        },
        body: new Uint8Array([1, 2, 3]),
      })
      const res = await POST(noOriginReq)
      expect(res.status).toBe(403)
    }

    const sixthNoOrigin = await POST(
      new NextRequest("https://beta.give.vn/api/ai-checker/scan-image", {
        method: "POST",
        headers: {
          "content-type": "multipart/form-data; boundary=----NoOrigin",
          "x-real-ip": "198.51.100.200",
        },
        body: new Uint8Array([1, 2, 3]),
      })
    )
    expect(sixthNoOrigin.status).toBe(429)
    expect(Number(sixthNoOrigin.headers.get("retry-after"))).toBeGreaterThan(0)
    expect(scannerMock.scanProofImageAndScreen).not.toHaveBeenCalled()

    // 2. Spoofed same-Origin non-browser requests (no Sec-Fetch-Site) still hit the global daily cap of 2
    const spoof1 = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, {
        headers: { origin: "https://beta.give.vn", "sec-fetch-site": "", "x-real-ip": "198.51.100.201" },
      })
    )
    const spoof2 = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, {
        headers: { origin: "https://beta.give.vn", "sec-fetch-site": "", "x-real-ip": "198.51.100.202" },
      })
    )
    const spoof3 = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, {
        headers: { origin: "https://beta.give.vn", "sec-fetch-site": "", "x-real-ip": "198.51.100.203" },
      })
    )
    expect(spoof1.status).toBe(200)
    expect(spoof2.status).toBe(200)
    expect(spoof3.status).toBe(429)
    expect(scannerMock.scanProofImageAndScreen).toHaveBeenCalledTimes(2)
  })
})
