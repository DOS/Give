import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  dbAs: vi.fn(),
  getAccount: vi.fn(),
  isStaff: vi.fn(),
  detectDosafeDocForgery: vi.fn(),
  probeError: null as unknown,
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: mocks.dbAs,
}))

vi.mock("@/lib/receiving-accounts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/receiving-accounts")>()
  return {
    ...actual,
    getAccount: mocks.getAccount,
  }
})

vi.mock("@/lib/campaigns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/campaigns")>()
  return {
    ...actual,
    isStaff: mocks.isStaff,
  }
})

vi.mock("@/server/ai-screening/dosafe-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/ai-screening/dosafe-client")>()
  return {
    ...actual,
    detectDosafeDocForgery: mocks.detectDosafeDocForgery,
  }
})

import {
  DOSAFE_DOC_FORGERY_DISCLAIMER_VI,
  VERIFY_RECEIPT_MAX_UPLOAD_BYTES,
  VerifyReceiptResponseSchema,
  parseDosafeDocForgeryResponse,
  type VerifyReceiptErrorResponse,
  type VerifyReceiptResponse,
} from "@/lib/dosafe-doc-forgery"
import type { ReceivingAccount } from "@/lib/receiving-accounts"

const {
  createInMemoryAiRateLimitStore,
  getDefaultInMemoryAiRateLimitStoreBucketCountForTests,
  resetDefaultInMemoryAiRateLimitStoreForTests,
  setAiRateLimitStoreForTests,
} = await import("@/server/rate-limit/ai-rate-limit")
const { POST } = await import("./route")

const OWNER_ID = "11111111-1111-4111-8111-111111111111"
const OTHER_ID = "22222222-2222-4222-8222-222222222222"
const ACCOUNT_ID = "33333333-3333-4333-8333-333333333333"

const TEST_SESSION = {
  user: { id: OWNER_ID, email: "owner@example.com", name: "Owner" },
  accessToken: "valid-jwt-token",
}

const SAMPLE_ACCOUNT: ReceivingAccount = {
  id: ACCOUNT_ID,
  owner_user_id: OWNER_ID,
  channel: "statement_import",
  bank_bin: "970405", // Agribank (non-Tingee)
  account_number: "1500205123456",
  account_name: "NGUYEN VAN A",
  account_kind: "standard",
  public_statement_url: null,
  verification_status: "verified",
  verification_code: "XM123456",
  review_note: null,
  verified_at: "2026-11-01T00:00:00Z",
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
  bindings: [],
}

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const VALID_JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
])

const PASS_RESULT = parseDosafeDocForgeryResponse({
  verdict: "PASS",
  final_score: 0.05,
  reasoning_vi: "Biên lai nguyên vẹn, không thấy dấu hiệu chỉnh sửa.",
  extracted_fields: {
    amount: "2.000.000 VNĐ",
    date: "2026-12-20",
    receiving_bank: "Agribank",
    receiving_account: "1500205123456",
    transfer_content: "GV2026TEST ung ho",
  },
  reasons: ["Ảnh đồng nhất, phông chữ chuẩn."],
})!

function buildMultipartRequest(
  bytes: Uint8Array,
  options: {
    fileName?: string
    fileMime?: string
    fieldName?: string
    fields?: Record<string, string>
    headers?: Record<string, string>
  } = {}
): NextRequest {
  const boundary = "----GiveVerifyReceiptBoundary985"
  const fieldName = options.fieldName ?? "file"
  const fileName = options.fileName ?? "receipt.jpg"
  const fileMime = options.fileMime ?? "image/jpeg"

  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []

  for (const [k, v] of Object.entries(options.fields ?? {})) {
    parts.push(encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`))
  }

  parts.push(
    encoder.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${fileMime}\r\n\r\n`
    )
  )
  parts.push(bytes)
  parts.push(encoder.encode(`\r\n--${boundary}--\r\n`))

  const totalLength = parts.reduce((sum, p) => sum + p.byteLength, 0)
  const body = new Uint8Array(totalLength)
  let offset = 0
  for (const part of parts) {
    body.set(part, offset)
    offset += part.byteLength
  }

  return new NextRequest("https://beta.give.vn/api/me/statements/verify-receipt", {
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
  resetDefaultInMemoryAiRateLimitStoreForTests()
  mocks.probeError = null
  mocks.getSession.mockReset()
  mocks.dbAs.mockReset()
  mocks.getAccount.mockReset()
  mocks.isStaff.mockReset()
  mocks.detectDosafeDocForgery.mockReset()

  mocks.getSession.mockResolvedValue(TEST_SESSION)
  mocks.dbAs.mockReturnValue({
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        limit: vi.fn(async () => ({ data: [], error: mocks.probeError })),
      })),
    })),
  })
  mocks.getAccount.mockResolvedValue(SAMPLE_ACCOUNT)
  mocks.isStaff.mockResolvedValue(false)
  mocks.detectDosafeDocForgery.mockResolvedValue({ status: "ok", result: PASS_RESULT })
})

describe("POST /api/me/statements/verify-receipt (DOS/Give#985)", () => {
  it("never uses dbService or logs secrets/bytes", () => {
    const filePath = resolve(dirname(fileURLToPath(import.meta.url)), "route.ts")
    const rawSource = readFileSync(filePath, "utf8")
    const codeOnly = rawSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(codeOnly).not.toMatch(/dbService/)
    expect(codeOnly).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/)
    expect(codeOnly).not.toMatch(/console\.(log|info|warn|error|debug)/)
  })

  it("verifies JPEG/PNG/WebP receipts with account RLS + amount/GV code cross-check and masks full account numbers", async () => {
    for (const sample of [
      { bytes: VALID_JPEG_BYTES, name: "r.jpg", mime: "image/jpeg" },
      { bytes: VALID_PNG_BYTES, name: "r.png", mime: "image/png" },
      { bytes: VALID_WEBP_BYTES, name: "r.webp", mime: "image/webp" },
    ]) {
      const res = await POST(
        buildMultipartRequest(sample.bytes, {
          fileName: sample.name,
          fileMime: sample.mime,
          fields: {
            accountId: ACCOUNT_ID,
            expectedAmountVnd: "2.000.000",
            expectedReferenceCode: "gv2026test",
          },
        })
      )
      expect(res.status).toBe(200)
      expectSecurityHeaders(res)
      const body = (await res.json()) as VerifyReceiptResponse
      expect(body.ok).toBe(true)
      expect(body.validity.overallStatus).toBe("verified")
      expect(body.validity.tone).toBe("brand")
      expect(body.accountLabel).toContain("Agribank")
      expect(body.accountLabel).toContain("****3456")
      expect(JSON.stringify(body)).not.toContain("1500205123456")
      expect(mocks.detectDosafeDocForgery).toHaveBeenLastCalledWith(
        expect.objectContaining({ mimeType: sample.mime }),
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      )
    }
  })

  it("rejects cross-origin CSRF with 403 and unauthenticated with 401 before touching DB or DOSafe", async () => {
    const csrf = await POST(
      buildMultipartRequest(VALID_JPEG_BYTES, {
        headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      })
    )
    expect(csrf.status).toBe(403)
    expectSecurityHeaders(csrf)
    expect(((await csrf.json()) as VerifyReceiptErrorResponse).code).toBe("FORBIDDEN_ORIGIN")
    expect(mocks.getSession).not.toHaveBeenCalled()

    mocks.getSession.mockResolvedValueOnce(null)
    const unauth = await POST(buildMultipartRequest(VALID_JPEG_BYTES))
    expect(unauth.status).toBe(401)
    expectSecurityHeaders(unauth)
    expect(((await unauth.json()) as VerifyReceiptErrorResponse).code).toBe("UNAUTHORIZED")
    expect(mocks.detectDosafeDocForgery).not.toHaveBeenCalled()
  })

  it("fails closed on expired JWT and unauthorized/unknown/rejected accountId without consuming rate limit", async () => {
    // Expired JWT without accountId -> 401 + zero buckets
    mocks.probeError = { code: "PGRST301", message: "JWT expired" }
    const expiredNoAccount = await POST(buildMultipartRequest(VALID_JPEG_BYTES))
    expect(expiredNoAccount.status).toBe(401)
    expectSecurityHeaders(expiredNoAccount)
    expect(getDefaultInMemoryAiRateLimitStoreBucketCountForTests()).toBe(0)
    expect(mocks.detectDosafeDocForgery).not.toHaveBeenCalled()
    mocks.probeError = null

    // Unknown accountId -> 403 + zero buckets
    mocks.getAccount.mockResolvedValueOnce(null)
    const unknownAccount = await POST(buildMultipartRequest(VALID_JPEG_BYTES, { fields: { accountId: ACCOUNT_ID } }))
    expect(unknownAccount.status).toBe(403)
    expectSecurityHeaders(unknownAccount)
    expect(((await unknownAccount.json()) as VerifyReceiptErrorResponse).code).toBe("FORBIDDEN")
    expect(getDefaultInMemoryAiRateLimitStoreBucketCountForTests()).toBe(0)

    // Another user's account as non-staff -> 403 + zero buckets
    mocks.getAccount.mockResolvedValueOnce({ ...SAMPLE_ACCOUNT, owner_user_id: OTHER_ID })
    mocks.isStaff.mockResolvedValueOnce(false)
    const otherAccount = await POST(buildMultipartRequest(VALID_JPEG_BYTES, { fields: { accountId: ACCOUNT_ID } }))
    expect(otherAccount.status).toBe(403)
    expect(getDefaultInMemoryAiRateLimitStoreBucketCountForTests()).toBe(0)

    // Rejected account -> 403 + zero buckets
    mocks.getAccount.mockResolvedValueOnce({ ...SAMPLE_ACCOUNT, verification_status: "rejected" })
    const rejectedAccount = await POST(buildMultipartRequest(VALID_JPEG_BYTES, { fields: { accountId: ACCOUNT_ID } }))
    expect(rejectedAccount.status).toBe(403)
    expect(getDefaultInMemoryAiRateLimitStoreBucketCountForTests()).toBe(0)
    expect(mocks.detectDosafeDocForgery).not.toHaveBeenCalled()

    // Finance staff CAN verify another organizer's verified account
    mocks.getAccount.mockResolvedValueOnce({ ...SAMPLE_ACCOUNT, owner_user_id: OTHER_ID })
    mocks.isStaff.mockResolvedValueOnce(true)
    const staffOk = await POST(buildMultipartRequest(VALID_JPEG_BYTES, { fields: { accountId: ACCOUNT_ID } }))
    expect(staffOk.status).toBe(200)
  })

  it("rejects non-multipart, oversized (>4 MB Vercel cap), spoofed magic bytes, and invalid optional fields", async () => {
    const jsonReq = new NextRequest("https://beta.give.vn/api/me/statements/verify-receipt", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://beta.give.vn",
        "sec-fetch-site": "same-origin",
      },
      body: "{}",
    })
    expect((await POST(jsonReq)).status).toBe(415)

    const headerLarge = await POST(
      buildMultipartRequest(VALID_JPEG_BYTES, {
        headers: { "content-length": String(VERIFY_RECEIPT_MAX_UPLOAD_BYTES + 100_000) },
      })
    )
    expect(headerLarge.status).toBe(413)
    expect(((await headerLarge.json()) as VerifyReceiptErrorResponse).code).toBe("PAYLOAD_TOO_LARGE")

    // Actual 5 MB JPEG upload (> 4 MB Vercel cap, < 10 MB upstream DOSafe cap) -> 413 PAYLOAD_TOO_LARGE
    const fiveMbJpeg = new Uint8Array(5 * 1024 * 1024)
    fiveMbJpeg.set(VALID_JPEG_BYTES, 0)
    const bodyLarge = await POST(buildMultipartRequest(fiveMbJpeg))
    expect(bodyLarge.status).toBe(413)
    expectSecurityHeaders(bodyLarge)
    expect(((await bodyLarge.json()) as VerifyReceiptErrorResponse).code).toBe("PAYLOAD_TOO_LARGE")

    const svgSpoof = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>")
    const spoofRes = await POST(buildMultipartRequest(svgSpoof, { fileName: "fake.jpg", fileMime: "image/jpeg" }))
    expect(spoofRes.status).toBe(415)

    const badAccount = await POST(buildMultipartRequest(VALID_JPEG_BYTES, { fields: { accountId: "not-a-uuid" } }))
    expect(badAccount.status).toBe(400)

    const badAmount = await POST(buildMultipartRequest(VALID_JPEG_BYTES, { fields: { expectedAmountVnd: "-500" } }))
    expect(badAmount.status).toBe(400)

    const badRef = await POST(
      buildMultipartRequest(VALID_JPEG_BYTES, { fields: { expectedReferenceCode: "<script>" } })
    )
    expect(badRef.status).toBe(400)

    expect(mocks.detectDosafeDocForgery).not.toHaveBeenCalled()
  })

  it("enforces durable per-user HMAC rate limiting (10 req / 15 min) with Retry-After and degrades cleanly on DOSafe outages", async () => {
    // Graceful degradation when DOSafe returns unavailable
    mocks.detectDosafeDocForgery.mockResolvedValueOnce({ status: "unavailable" })
    const degraded = await POST(buildMultipartRequest(VALID_JPEG_BYTES))
    expect(degraded.status).toBe(200)
    const degradedBody = (await degraded.json()) as VerifyReceiptResponse
    expect(degradedBody.validity.overallStatus).toBe("unavailable")
    expect(degradedBody.validity.serviceStatus).toBe("unavailable")

    // Consume remaining 9 requests of the 10-request window (rotating IPs)
    for (let i = 0; i < 9; i += 1) {
      const res = await POST(
        buildMultipartRequest(VALID_JPEG_BYTES, {
          headers: { "x-real-ip": `198.51.100.${i + 1}` },
        })
      )
      expect(res.status).toBe(200)
    }

    // 11th request hits 429 + Retry-After before calling DOSafe
    mocks.detectDosafeDocForgery.mockClear()
    const limited = await POST(buildMultipartRequest(VALID_JPEG_BYTES))
    expect(limited.status).toBe(429)
    expectSecurityHeaders(limited)
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThanOrEqual(1)
    expect(((await limited.json()) as VerifyReceiptErrorResponse).code).toBe("RATE_LIMITED")
    expect(mocks.detectDosafeDocForgery).not.toHaveBeenCalled()

    // Production fail-closed store outage -> 503 SERVICE_UNAVAILABLE
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    setAiRateLimitStoreForTests({ consume: vi.fn().mockRejectedValue(new Error("rpc down")) })
    vi.stubEnv("VERCEL_ENV", "production")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "prod-secret")
    const outage = await POST(buildMultipartRequest(VALID_JPEG_BYTES))
    expect(outage.status).toBe(503)
    expect(outage.headers.get("retry-after")).toBe("60")
    expect(consoleErrorSpy).toHaveBeenCalled()

    // Reset with fresh store
    setAiRateLimitStoreForTests(createInMemoryAiRateLimitStore())
  })

  it("handles degraded DOSafe statuses (unavailable, timeout, rate_limited) with HTTP 200, no-store, clean Vietnamese guidance, zero PII/internal leakage, and pre-upstream rate-limit consumption", async () => {
    const cases = [
      {
        status: "unavailable" as const,
        expectedBadge: "DOSafe tạm gián đoạn",
        expectedGuidanceSubstr: "tạm thời chưa sẵn sàng",
      },
      {
        status: "timeout" as const,
        expectedBadge: "DOSafe phản hồi quá thời gian",
        expectedGuidanceSubstr: "quá thời gian chờ",
      },
      {
        status: "rate_limited" as const,
        expectedBadge: "DOSafe tạm quá tải",
        expectedGuidanceSubstr: "đang tạm quá tải",
      },
    ]

    for (const item of cases) {
      mocks.detectDosafeDocForgery.mockResolvedValueOnce({ status: item.status })
      const res = await POST(
        buildMultipartRequest(VALID_JPEG_BYTES, {
          fields: {
            accountId: ACCOUNT_ID,
            expectedAmountVnd: "2000000",
            expectedReferenceCode: "GV2026TEST",
          },
        })
      )

      expect(res.status).toBe(200)
      expectSecurityHeaders(res)

      const body = (await res.json()) as VerifyReceiptResponse
      expect(VerifyReceiptResponseSchema.safeParse(body).success).toBe(true)
      expect(body.ok).toBe(true)
      expect(body.validity.serviceStatus).toBe(item.status)
      expect(body.validity.overallStatus).toBe("unavailable")
      expect(body.validity.tone).toBe("neutral")
      expect(body.validity.dosafe).toBeNull()
      expect(body.validity.badgeLabelVi).toBe(item.expectedBadge)
      expect(body.validity.headlineVi).toBe("Chưa thể xác thực tự động bằng DOSafe lúc này")
      expect(body.validity.summaryVi).toContain(item.expectedGuidanceSubstr)
      expect(body.validity.disclaimerVi).toBe(DOSAFE_DOC_FORGERY_DISCLAIMER_VI)
      expect(body.validity.checks).toHaveLength(1)
      expect(body.validity.checks[0]).toMatchObject({
        key: "authenticity",
        status: "unknown",
      })
      expect(body.accountLabel).toContain("Agribank")
      expect(body.accountLabel).toContain("****3456")

      const serialized = JSON.stringify(body)
      expect(serialized).not.toContain("1500205123456")
      expect(serialized).not.toContain("XM123456")
      expect(serialized).not.toContain("valid-jwt-token")
      expect(serialized).not.toContain("owner@example.com")
      expect(serialized).not.toContain("api.dos.ai")
      expect(serialized).not.toContain("Bearer")
      expect(serialized).not.toContain("TimeoutError")
      expect(JSON.stringify(body.validity)).not.toContain("NGUYEN VAN A")
    }

    // Durable rate-limit consumption happened BEFORE calling DOSafe for all 3 degraded calls:
    // 7 more degraded calls exhaust the 10-req/15-min budget, so the 11th returns 429 before DOSafe.
    expect(getDefaultInMemoryAiRateLimitStoreBucketCountForTests()).toBeGreaterThan(0)
    for (let i = 0; i < 7; i += 1) {
      mocks.detectDosafeDocForgery.mockResolvedValueOnce({ status: "timeout" })
      const res = await POST(buildMultipartRequest(VALID_JPEG_BYTES))
      expect(res.status).toBe(200)
    }

    mocks.detectDosafeDocForgery.mockClear()
    const blockedAfterOutageLoop = await POST(buildMultipartRequest(VALID_JPEG_BYTES))
    expect(blockedAfterOutageLoop.status).toBe(429)
    expectSecurityHeaders(blockedAfterOutageLoop)
    expect(((await blockedAfterOutageLoop.json()) as VerifyReceiptErrorResponse).code).toBe("RATE_LIMITED")
    expect(mocks.detectDosafeDocForgery).not.toHaveBeenCalled()
  })
})
