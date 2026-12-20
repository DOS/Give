import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  dbAs: vi.fn(),
  rpc: vi.fn(),
  lookupVietnameseTaxCode: vi.fn(),
  verifyDomainDnsTxt: vi.fn(),
  generateDomainVerificationToken: vi.fn(),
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
    verifyDomainDnsTxt: mocks.verifyDomainDnsTxt,
    generateDomainVerificationToken: mocks.generateDomainVerificationToken,
  }
})

const { createInMemoryAiRateLimitStore, resetDefaultInMemoryAiRateLimitStoreForTests, setAiRateLimitStoreForTests } =
  await import("@/server/rate-limit/ai-rate-limit")
const { POST } = await import("./route")

const STAFF_ID = "11111111-1111-4111-8111-111111111111"
const VALID_TOKEN = "give-verify-0123456789abcdef0123456789abcdef"

const STAFF_SESSION = {
  user: { id: STAFF_ID, email: "mod@dos.me", name: "Kiểm duyệt viên" },
  accessToken: "staff-jwt-token",
}

function buildJsonRequest(
  body: unknown,
  options: {
    origin?: string | null
    contentType?: string
    contentLength?: string
    rawBody?: string
  } = {}
): NextRequest {
  const headers = new Headers()
  headers.set("host", "beta.give.vn")
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? "https://beta.give.vn")
  }
  if (options.contentType !== undefined) {
    headers.set("content-type", options.contentType)
  } else {
    headers.set("content-type", "application/json")
  }
  if (options.contentLength !== undefined) {
    headers.set("content-length", options.contentLength)
  }

  return new NextRequest("https://beta.give.vn/api/admin/org-verification/check", {
    method: "POST",
    headers,
    body: options.rawBody !== undefined ? options.rawBody : JSON.stringify(body),
  })
}

describe("POST /api/admin/org-verification/check (DOS/Give#1021)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetDefaultInMemoryAiRateLimitStoreForTests()
    setAiRateLimitStoreForTests(createInMemoryAiRateLimitStore())

    mocks.getSession.mockResolvedValue(STAFF_SESSION)
    mocks.rpc.mockResolvedValue({ data: true, error: null })
    mocks.dbAs.mockReturnValue({ rpc: mocks.rpc })
    mocks.generateDomainVerificationToken.mockReturnValue(VALID_TOKEN)
    mocks.lookupVietnameseTaxCode.mockResolvedValue({
      status: "found",
      snapshot: {
        taxCode: "0101234567",
        officialName: "CÔNG TY TNHH XÃ HỘI ÁNH SÁNG",
        internationalName: "ANH SANG SOCIAL CO., LTD",
        shortName: "ANH SANG",
        address: "123 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh",
        taxStatus: "NNT đang hoạt động",
        provider: "vietqr_business",
        fetchedAtIso: "2026-12-20T11:00:00.000Z",
        legalNameComparison: {
          matchLevel: "exact",
          detailVi: "Tên khai báo khớp chính xác với tên doanh nghiệp trên hệ thống thuế.",
        },
      },
    })
    mocks.verifyDomainDnsTxt.mockResolvedValue({
      status: "verified",
      domain: "quyanhsang.org.vn",
      txtHost: "_give-verification.quyanhsang.org.vn",
      verifiedAtIso: "2026-12-20T11:00:00.000Z",
    })
  })

  afterEach(() => {
    setAiRateLimitStoreForTests(null)
    resetDefaultInMemoryAiRateLimitStoreForTests()
  })

  it("rejects cross-origin and missing-origin requests with 403 and Cache-Control: no-store", async () => {
    const resCross = await POST(
      buildJsonRequest({ action: "generate_token", domain: "quyanhsang.org.vn" }, { origin: "https://evil.example" })
    )
    expect(resCross.status).toBe(403)
    expect(resCross.headers.get("cache-control")).toBe("no-store")
    expect(resCross.headers.get("x-content-type-options")).toBe("nosniff")
    expect(await resCross.json()).toMatchObject({ ok: false, code: "FORBIDDEN_ORIGIN" })

    const resMissing = await POST(
      buildJsonRequest({ action: "generate_token", domain: "quyanhsang.org.vn" }, { origin: null })
    )
    expect(resMissing.status).toBe(403)
    expect(resMissing.headers.get("cache-control")).toBe("no-store")
    expect(mocks.getSession).not.toHaveBeenCalled()
  })

  it("rejects unauthenticated requests with 401 and no-store", async () => {
    mocks.getSession.mockResolvedValue(null)
    const res = await POST(buildJsonRequest({ action: "check", taxId: "0101234567" }))
    expect(res.status).toBe(401)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(await res.json()).toMatchObject({ ok: false, code: "UNAUTHORIZED" })
    expect(mocks.dbAs).not.toHaveBeenCalled()
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("rejects non-admin/non-moderator/non-finance callers with 403 and no-store", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: false, error: null })
    const res = await POST(buildJsonRequest({ action: "check", taxId: "0101234567" }))
    expect(res.status).toBe(403)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(mocks.rpc).toHaveBeenCalledWith("is_admin", { p_roles: ["moderator", "finance", "admin"] })
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
    expect(mocks.verifyDomainDnsTxt).not.toHaveBeenCalled()
  })

  it("maps expired PostgREST JWT errors to 401 and unexpected DB errors to 500 fail-closed", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { status: 401, code: "PGRST301", message: "JWT expired" },
    })
    const res401 = await POST(buildJsonRequest({ action: "check", taxId: "0101234567" }))
    expect(res401.status).toBe(401)
    expect(res401.headers.get("cache-control")).toBe("no-store")

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "08006", message: "connection reset" },
    })
    const res500 = await POST(buildJsonRequest({ action: "check", taxId: "0101234567" }))
    expect(res500.status).toBe(500)
    expect(res500.headers.get("cache-control")).toBe("no-store")
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
  })

  it("validates Content-Type, body size, JSON syntax, and strict Zod schema with Vietnamese errors", async () => {
    const res415 = await POST(buildJsonRequest({ action: "check", taxId: "0101234567" }, { contentType: "text/plain" }))
    expect(res415.status).toBe(415)
    expect(res415.headers.get("cache-control")).toBe("no-store")

    const res413Header = await POST(
      buildJsonRequest({ action: "check", taxId: "0101234567" }, { contentLength: String(16 * 1024) })
    )
    expect(res413Header.status).toBe(413)

    const res413Stream = await POST(
      buildJsonRequest(null, { rawBody: JSON.stringify({ action: "check", taxId: "0".repeat(9_000) }) })
    )
    expect(res413Stream.status).toBe(413)

    const resBadJson = await POST(buildJsonRequest(null, { rawBody: "{not-json" }))
    expect(resBadJson.status).toBe(400)

    const resExtraKey = await POST(buildJsonRequest({ action: "check", taxId: "0101234567", injected: true }))
    expect(resExtraKey.status).toBe(400)
    const extraJson = await resExtraKey.json()
    expect(extraJson.error).toContain("không đúng định dạng")
  })

  it("validates check and generate_token inputs strictly before calling upstream engines", async () => {
    const resEmpty = await POST(buildJsonRequest({ action: "check" }))
    expect(resEmpty.status).toBe(400)

    const resBadTax = await POST(buildJsonRequest({ action: "check", taxId: "12345" }))
    expect(resBadTax.status).toBe(400)

    const resInternalDomain = await POST(buildJsonRequest({ action: "generate_token", domain: "localhost" }))
    expect(resInternalDomain.status).toBe(400)

    const resMissingToken = await POST(buildJsonRequest({ action: "check", domain: "quyanhsang.org.vn" }))
    expect(resMissingToken.status).toBe(400)

    const resOrphanToken = await POST(buildJsonRequest({ action: "check", expectedDomainToken: VALID_TOKEN }))
    expect(resOrphanToken.status).toBe(400)

    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()
    expect(mocks.verifyDomainDnsTxt).not.toHaveBeenCalled()
    expect(mocks.generateDomainVerificationToken).not.toHaveBeenCalled()
  })

  it("generates CSPRNG DNS TXT token and recordName for a valid public domain", async () => {
    const res = await POST(buildJsonRequest({ action: "generate_token", domain: "QuyAnhSang.ORG.VN." }))
    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const json = await res.json()
    expect(json).toMatchObject({
      ok: true,
      action: "generate_token",
      domain: "quyanhsang.org.vn",
      recordName: "_give-verification.quyanhsang.org.vn",
      recordType: "TXT",
      token: VALID_TOKEN,
      limit: 60,
    })
    expect(typeof json.generatedAt).toBe("string")
    expect(mocks.generateDomainVerificationToken).toHaveBeenCalledTimes(1)
  })

  it("runs Layer 1 MST lookup + legal-name comparison and Layer 2A DNS TXT check in parallel", async () => {
    const res = await POST(
      buildJsonRequest({
        action: "check",
        taxId: "0101234567",
        declaredLegalName: "Công ty TNHH Xã hội Ánh Sáng",
        domain: "quyanhsang.org.vn",
        expectedDomainToken: VALID_TOKEN,
      })
    )

    expect(res.status).toBe(200)
    expect(res.headers.get("cache-control")).toBe("no-store")
    const json = await res.json()
    expect(json).toMatchObject({
      ok: true,
      action: "check",
      taxLookup: {
        status: "found",
        snapshot: {
          taxCode: "0101234567",
          officialName: "CÔNG TY TNHH XÃ HỘI ÁNH SÁNG",
          legalNameComparison: { matchLevel: "exact" },
        },
      },
      domainVerification: {
        status: "verified",
        domain: "quyanhsang.org.vn",
        txtHost: "_give-verification.quyanhsang.org.vn",
      },
    })
    expect(mocks.lookupVietnameseTaxCode).toHaveBeenCalledWith(
      "0101234567",
      expect.objectContaining({ declaredOrgName: "Công ty TNHH Xã hội Ánh Sáng" })
    )
    expect(mocks.verifyDomainDnsTxt).toHaveBeenCalledWith("quyanhsang.org.vn", VALID_TOKEN)
  })

  it("supports MST-only check, domain-only check, and returns 500 on unexpected engine throw", async () => {
    const resTax = await POST(buildJsonRequest({ action: "check", taxId: "0101234567-001" }))
    expect(resTax.status).toBe(200)
    const jsonTax = await resTax.json()
    expect(jsonTax.taxLookup.status).toBe("found")
    expect(jsonTax.domainVerification).toBeNull()
    expect(mocks.verifyDomainDnsTxt).not.toHaveBeenCalled()

    const resDomain = await POST(
      buildJsonRequest({ action: "check", domain: "quyanhsang.org.vn", expectedDomainToken: VALID_TOKEN })
    )
    expect(resDomain.status).toBe(200)
    const jsonDomain = await resDomain.json()
    expect(jsonDomain.taxLookup).toBeNull()
    expect(jsonDomain.domainVerification.status).toBe("verified")

    mocks.lookupVietnameseTaxCode.mockRejectedValueOnce(new Error("unexpected crash"))
    const resErr = await POST(buildJsonRequest({ action: "check", taxId: "0101234567" }))
    expect(resErr.status).toBe(500)
    expect(resErr.headers.get("cache-control")).toBe("no-store")
  })

  it("enforces fail-closed per-admin and global rate limiting across check and generate_token", async () => {
    setAiRateLimitStoreForTests({
      consume: vi.fn(async () => ({
        allowed: false as const,
        scope: "client" as const,
        remaining: 0 as const,
        retryAfterSeconds: 42,
      })),
    })

    const res429Check = await POST(buildJsonRequest({ action: "check", taxId: "0101234567" }))
    expect(res429Check.status).toBe(429)
    expect(res429Check.headers.get("cache-control")).toBe("no-store")
    expect(res429Check.headers.get("retry-after")).toBe("42")
    expect(mocks.lookupVietnameseTaxCode).not.toHaveBeenCalled()

    const res429Gen = await POST(buildJsonRequest({ action: "generate_token", domain: "quyanhsang.org.vn" }))
    expect(res429Gen.status).toBe(429)
    expect(mocks.generateDomainVerificationToken).not.toHaveBeenCalled()

    setAiRateLimitStoreForTests({
      consume: vi.fn(async () => ({
        allowed: false as const,
        scope: "global" as const,
        remaining: 0 as const,
        retryAfterSeconds: 120,
      })),
    })

    const resGlobal429 = await POST(buildJsonRequest({ action: "check", taxId: "0101234567" }))
    expect(resGlobal429.status).toBe(429)
    expect((await resGlobal429.json()).error).toContain("trong ngày")

    setAiRateLimitStoreForTests({
      consume: vi.fn(async () => ({
        allowed: false as const,
        scope: "store_unavailable" as const,
        remaining: 0 as const,
        retryAfterSeconds: 60,
      })),
    })

    const res503 = await POST(buildJsonRequest({ action: "check", taxId: "0101234567" }))
    expect(res503.status).toBe(503)
    expect(res503.headers.get("cache-control")).toBe("no-store")
    expect(res503.headers.get("retry-after")).toBe("60")
  })

  it("never imports dbService or logs request secrets", () => {
    const routePath = resolve(dirname(fileURLToPath(import.meta.url)), "route.ts")
    const src = readFileSync(routePath, "utf8")
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(codeOnly).not.toMatch(/\bdbService\b/)
    expect(codeOnly).not.toMatch(/\bconsole\.(?:log|info|warn|error|debug)\b/)
  })
})
