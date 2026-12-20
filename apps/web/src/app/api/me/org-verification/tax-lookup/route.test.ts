import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  dbAs: vi.fn(),
  lookupVietnameseTaxCode: vi.fn(),
  metric: vi.fn(),
  probeError: null as unknown,
  probeThrows: null as unknown,
}))

vi.mock("@vercel/functions", () => ({
  metric: mocks.metric,
}))

vi.mock("@/lib/auth/session", () => ({
  getSession: mocks.getSession,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: mocks.dbAs,
}))

vi.mock("@/server/org-verification", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/org-verification")>()
  return {
    ...actual,
    lookupVietnameseTaxCode: mocks.lookupVietnameseTaxCode,
  }
})

import type { TaxLookupSnapshot } from "@/lib/org-verification"

const {
  createInMemoryAiRateLimitStore,
  getDefaultInMemoryAiRateLimitStoreBucketCountForTests,
  resetDefaultInMemoryAiRateLimitStoreForTests,
  setAiRateLimitStoreForTests,
} = await import("@/server/rate-limit/ai-rate-limit")
const { POST } = await import("./route")

const USER_ID = "11111111-1111-4111-8111-111111111111"
const TEST_SESSION = {
  user: { id: USER_ID, email: "organizer@example.com", name: "Organizer" },
  accessToken: "valid-jwt-token",
}

const SAMPLE_SNAPSHOT: TaxLookupSnapshot = {
  taxCode: "0101245486",
  officialName: "CÔNG TY CỔ PHẦN CÔNG NGHỆ GIVE VIỆT NAM",
  internationalName: "GIVE VIETNAM TECHNOLOGY JOINT STOCK COMPANY",
  shortName: "GIVE VIETNAM JSC",
  address: "Số 12 Phố Huế, Phường Hàng Bài, Quận Hoàn Kiếm, Thành phố Hà Nội",
  taxStatus: "NNT đang hoạt động (đã được cấp GCN ĐKT)",
  provider: "vietqr_business",
  fetchedAtIso: "2026-12-20T10:00:00.000Z",
}

function buildJsonRequest(
  body: string | Record<string, unknown>,
  options: {
    headers?: Record<string, string>
  } = {}
): NextRequest {
  const rawBody = typeof body === "string" ? body : JSON.stringify(body)
  return new NextRequest("https://beta.give.vn/api/me/org-verification/tax-lookup", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://beta.give.vn",
      "sec-fetch-site": "same-origin",
      ...options.headers,
    },
    body: rawBody,
  })
}

function setupMockDb() {
  mocks.dbAs.mockImplementation(() => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (mocks.probeThrows) throw mocks.probeThrows
            return { data: null, error: mocks.probeError }
          },
        }),
      }),
    }),
  }))
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.probeError = null
  mocks.probeThrows = null
  setAiRateLimitStoreForTests(null)
  resetDefaultInMemoryAiRateLimitStoreForTests()
  mocks.getSession.mockResolvedValue(TEST_SESSION)
  setupMockDb()
  mocks.lookupVietnameseTaxCode.mockResolvedValue({
    status: "found",
    snapshot: SAMPLE_SNAPSHOT,
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  setAiRateLimitStoreForTests(null)
  resetDefaultInMemoryAiRateLimitStoreForTests()
})

describe("POST /api/me/org-verification/tax-lookup (DOS/Give#1020)", () => {
  it("rejects cross-origin and missing-origin requests with 403 and no-store headers without touching auth or VietQR", async () => {
    const crossOriginReq = buildJsonRequest(
      { taxId: "0101245486" },
      { headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } }
    )
    const crossOriginRes = await POST(crossOriginReq)

    expect(crossOriginRes.status).toBe(403)
    expect(crossOriginRes.headers.get("cache-control")).toBe("no-store")
    expect(crossOriginRes.headers.get("x-content-type-options")).toBe("nosniff")
    const body = await crossOriginRes.json()
    expect(body.ok).toBe(false)
    expect(body.status).toBe("forbidden")

    const noOriginReq = new NextRequest("https://beta.give.vn/api/me/org-verification/tax-lookup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ taxId: "0101245486" }),
    })
    const noOriginRes = await POST(noOriginReq)
    expect(noOriginRes.status).toBe(403)
    expect(noOriginRes.headers.get("cache-control")).toBe("no-store")
    expect(mocks.getSession).not.toHaveBeenCalled()
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("returns 401 with Cache-Control: no-store when unauthenticated", async () => {
    mocks.getSession.mockResolvedValueOnce(null)
    const res = await POST(buildJsonRequest({ taxId: "0101245486" }))

    expect(res.status).toBe(401)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.status).toBe("unauthorized")
    expect(mocks.dbAs).not.toHaveBeenCalled()
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("verifies JWT via PostgREST strictly BEFORE rate-limit store so a forged JWT on an exhausted bucket gets 401 (never 429)", async () => {
    const consumeSpy = vi.fn().mockResolvedValue({
      allowed: false,
      scope: "client",
      remaining: 0,
      retryAfterSeconds: 600,
    })
    setAiRateLimitStoreForTests({ consume: consumeSpy })

    mocks.probeError = { code: "PGRST301", message: "JWT expired" }
    const res = await POST(buildJsonRequest({ taxId: "0101245486" }))

    expect(res.status).toBe(401)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(consumeSpy).not.toHaveBeenCalled()
    expect(getDefaultInMemoryAiRateLimitStoreBucketCountForTests()).toBe(0)
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("returns 503 with Retry-After on non-session PostgREST probe error without burning rate-limit quota or calling VietQR", async () => {
    const consumeSpy = vi.fn()
    setAiRateLimitStoreForTests({ consume: consumeSpy })

    mocks.probeError = { code: "57014", message: "statement timeout" }
    const res = await POST(buildJsonRequest({ taxId: "0101245486" }))

    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("retry-after")).toBe("30")
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.status).toBe("unavailable")
    expect(body.messageVi).toContain("Không chặn việc tạo hồ sơ")
    expect(consumeSpy).not.toHaveBeenCalled()
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("rejects non-JSON Content-Type with 415 and oversized payload with 413", async () => {
    const wrongTypeRes = await POST(
      buildJsonRequest({ taxId: "0101245486" }, { headers: { "content-type": "text/plain" } })
    )
    expect(wrongTypeRes.status).toBe(415)
    expect(wrongTypeRes.headers.get("cache-control")).toBe("no-store")

    const hugeRes = await POST(buildJsonRequest({ taxId: "0101245486", declaredLegalName: "A".repeat(5_000) }))
    expect(hugeRes.status).toBe(413)
    expect(hugeRes.headers.get("cache-control")).toBe("no-store")
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("returns 400 on malformed JSON, unknown fields, overlong declaredLegalName, or invalid MST without calling VietQR", async () => {
    const malformed = await POST(buildJsonRequest("{invalid-json"))
    expect(malformed.status).toBe(400)
    expect(malformed.headers.get("cache-control")).toBe("no-store")
    expect((await malformed.json()).status).toBe("invalid_input")

    const extraKey = await POST(buildJsonRequest({ taxId: "0101245486", extra: true }))
    expect(extraKey.status).toBe(400)
    expect(extraKey.headers.get("cache-control")).toBe("no-store")

    const overlongName = await POST(buildJsonRequest({ taxId: "0101245486", declaredLegalName: "X".repeat(301) }))
    expect(overlongName.status).toBe(400)
    expect(overlongName.headers.get("cache-control")).toBe("no-store")

    const badMst = await POST(buildJsonRequest({ taxId: "12345" }))
    expect(badMst.status).toBe(400)
    expect(badMst.headers.get("cache-control")).toBe("no-store")
    const badMstBody = await badMst.json()
    expect(badMstBody.ok).toBe(false)
    expect(badMstBody.status).toBe("invalid_tax_id")
    expect(badMstBody.messageVi).toContain("10 chữ số")
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("returns 200 with normalized MST snapshot and optional nameComparison when authenticated", async () => {
    const res = await POST(
      buildJsonRequest({
        taxId: "0101245486",
        declaredLegalName: "CTY CP Công nghệ Give Việt Nam",
      })
    )

    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    expect(mocks.lookupVietnameseTaxCode).toHaveBeenCalledWith("0101245486", {
      declaredOrgName: "CTY CP Công nghệ Give Việt Nam",
      signal: expect.any(AbortSignal),
    })

    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.status).toBe("found")
    expect(body.taxId).toBe("0101245486")
    expect(body.snapshot.officialName).toBe(SAMPLE_SNAPSHOT.officialName)
    expect(body.nameComparison).toEqual(
      expect.objectContaining({
        matchLevel: "strong_match",
      })
    )
  })

  it("normalizes 13-digit branch MST and returns nameComparison: null when declaredLegalName is omitted", async () => {
    mocks.lookupVietnameseTaxCode.mockResolvedValueOnce({
      status: "found",
      snapshot: { ...SAMPLE_SNAPSHOT, taxCode: "0101245486-001" },
    })

    const res = await POST(buildJsonRequest({ taxId: "0101245486 001" }))
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(mocks.lookupVietnameseTaxCode).toHaveBeenCalledWith("0101245486-001", {
      declaredOrgName: null,
      signal: expect.any(AbortSignal),
    })
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.taxId).toBe("0101245486-001")
    expect(body.nameComparison).toBeNull()
  })

  it.each([
    ["not_found", "Không tìm thấy doanh nghiệp"],
    ["timeout", "quá thời gian chờ"],
    ["rate_limited", "tạm giới hạn lượt gọi"],
    ["unavailable", "tạm thời chưa sẵn sàng"],
  ] as const)("returns structured fail-open 200 payload for upstream %s", async (upstreamStatus, expectedText) => {
    mocks.lookupVietnameseTaxCode.mockResolvedValueOnce({ status: upstreamStatus })
    const res = await POST(buildJsonRequest({ taxId: "0101245486" }))

    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.status).toBe(upstreamStatus)
    expect(body.snapshot).toBeNull()
    expect(body.nameComparison).toBeNull()
    expect(body.messageVi).toContain(expectedText)
    expect(body.messageVi).toContain("Không chặn việc tạo hồ sơ")
  })

  it("maps upstream invalid_tax_code to HTTP 400 invalid_tax_id", async () => {
    mocks.lookupVietnameseTaxCode.mockResolvedValueOnce({ status: "invalid_tax_code" })
    const res = await POST(buildJsonRequest({ taxId: "0101245486" }))

    expect(res.status).toBe(400)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.status).toBe("invalid_tax_id")
  })

  it("returns 500 with safe fail-open message if lookupVietnameseTaxCode throws unexpectedly", async () => {
    mocks.lookupVietnameseTaxCode.mockRejectedValueOnce(new Error("secret internal stack"))
    const res = await POST(buildJsonRequest({ taxId: "0101245486" }))

    expect(res.status).toBe(500)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.status).toBe("internal_error")
    expect(body.messageVi).toContain("Không chặn việc tạo hồ sơ")
    expect(JSON.stringify(body)).not.toContain("secret internal stack")
  })

  it("enforces per-user rate limiting with 429 + Retry-After + no-store", async () => {
    const store = createInMemoryAiRateLimitStore(() => 1_700_000_000_000)
    setAiRateLimitStoreForTests(store)

    for (let i = 0; i < 15; i += 1) {
      const okRes = await POST(buildJsonRequest({ taxId: "0101245486" }))
      expect(okRes.status).toBe(200)
    }

    const blockedRes = await POST(buildJsonRequest({ taxId: "0101245486" }))
    expect(blockedRes.status).toBe(429)
    expect(blockedRes.headers.get("cache-control")).toBe("no-store")
    expect(Number(blockedRes.headers.get("retry-after"))).toBeGreaterThan(0)
    const body = await blockedRes.json()
    expect(body.ok).toBe(false)
    expect(body.status).toBe("rate_limited")
    expect(body.messageVi).toContain("Không chặn việc tạo hồ sơ")
    expect(mocks.lookupVietnameseTaxCode).toHaveBeenCalledTimes(15)
  })

  it("returns 429 with global daily cap copy when global budget is exhausted", async () => {
    setAiRateLimitStoreForTests({
      consume: async () => ({
        allowed: false,
        scope: "global",
        remaining: 0,
        retryAfterSeconds: 3600,
      }),
    })

    const res = await POST(buildJsonRequest({ taxId: "0101245486" }))
    expect(res.status).toBe(429)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("retry-after")).toBe("3600")
    const body = await res.json()
    expect(body.status).toBe("rate_limited")
    expect(body.messageVi).toContain("hạn mức tra cứu mã số thuế trong ngày")
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("fails closed with 503 + Retry-After when the durable rate-limit store is unavailable", async () => {
    setAiRateLimitStoreForTests({
      consume: async () => ({
        allowed: false,
        scope: "store_unavailable",
        remaining: 0,
        retryAfterSeconds: 60,
      }),
    })

    const res = await POST(buildJsonRequest({ taxId: "0101245486" }))
    expect(res.status).toBe(503)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("retry-after")).toBe("60")
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("emits bounded Custom Metrics without PII and never logs raw user input", async () => {
    const res = await POST(
      buildJsonRequest({
        taxId: "0101245486",
        declaredLegalName: "Công ty Cổ phần Công nghệ Give Việt Nam",
      })
    )
    expect(res.status).toBe(200)

    expect(mocks.metric).toHaveBeenCalledWith("org_verification.tax_lookup.requests", 1, { outcome: "found" })
    expect(mocks.metric).toHaveBeenCalledWith("org_verification.tax_lookup.duration_ms", expect.any(Number), {
      outcome: "found",
    })
    for (const call of mocks.metric.mock.calls) {
      const serialized = JSON.stringify(call)
      expect(serialized).not.toContain("0101245486")
      expect(serialized).not.toContain(USER_ID)
      expect(serialized).not.toContain("Give")
    }

    const routeSource = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "route.ts"), "utf8")
    expect(routeSource).not.toContain("console.log")
    expect(routeSource).not.toContain("dbService")
  })
})
