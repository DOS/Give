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
  verifyOrgLicenseImage: vi.fn(),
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
    verifyOrgLicenseImage: mocks.verifyOrgLicenseImage,
  }
})

import { buildOrgLicenseVerificationReport, ORG_LICENSE_MAX_UPLOAD_BYTES } from "@/lib/org-verification"

const { createInMemoryAiRateLimitStore, resetDefaultInMemoryAiRateLimitStoreForTests, setAiRateLimitStoreForTests } =
  await import("@/server/rate-limit/ai-rate-limit")
const { POST } = await import("./route")

const STAFF_ID = "11111111-1111-4111-8111-111111111111"

const STAFF_SESSION = {
  user: { id: STAFF_ID, email: "mod@dos.me", name: "Kiểm duyệt viên" },
  accessToken: "staff-jwt-token",
}

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const VALID_JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
])

const PASSED_REPORT = buildOrgLicenseVerificationReport({
  serviceStatus: "ok",
  dosafe: {
    verdict: "PASS",
    finalScore: 0.06,
    layerScores: { classical: 0.04, vlmSemantic: 0.08 },
    tamperRegions: [],
    reasoningVi: "Ảnh giấy phép nguyên vẹn, không thấy dấu hiệu cắt ghép.",
    extractedHints: {
      amountVnd: null,
      dateVn: null,
      bankHint: null,
      accountLast4: null,
      referenceCodes: [],
    },
    fieldChecks: {},
    reasons: ["Độ nén đồng nhất trên toàn ảnh."],
  },
  checkedAtIso: "2026-12-20T11:05:00.000Z",
})

function buildMultipartRequest(
  bytes: Uint8Array<ArrayBuffer> | null,
  options: {
    fileName?: string
    fileMime?: string
    origin?: string | null
    contentLength?: string
    fields?: Record<string, string>
  } = {}
): NextRequest {
  const form = new FormData()
  if (bytes !== null) {
    const file = new File([bytes], options.fileName ?? "gpkd-secret-name.png", {
      type: options.fileMime ?? "image/png",
    })
    form.append("file", file)
  }
  for (const [key, val] of Object.entries(options.fields ?? {})) {
    form.append(key, val)
  }

  const headers = new Headers()
  headers.set("host", "beta.give.vn")
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? "https://beta.give.vn")
  }
  if (options.contentLength !== undefined) {
    headers.set("content-length", options.contentLength)
  }

  return new NextRequest("https://beta.give.vn/api/admin/org-verification/verify-license", {
    method: "POST",
    headers,
    body: form,
  })
}

describe("POST /api/admin/org-verification/verify-license (DOS/Give#1021)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetDefaultInMemoryAiRateLimitStoreForTests()
    setAiRateLimitStoreForTests(createInMemoryAiRateLimitStore())

    mocks.getSession.mockResolvedValue(STAFF_SESSION)
    mocks.rpc.mockResolvedValue({ data: true, error: null })
    mocks.dbAs.mockReturnValue({ rpc: mocks.rpc })
    mocks.verifyOrgLicenseImage.mockResolvedValue(PASSED_REPORT)
  })

  afterEach(() => {
    setAiRateLimitStoreForTests(null)
    resetDefaultInMemoryAiRateLimitStoreForTests()
  })

  it("rejects cross-origin and missing-origin requests with 403 and no-store", async () => {
    const resCross = await POST(buildMultipartRequest(VALID_PNG_BYTES, { origin: "https://attacker.example" }))
    expect(resCross.status).toBe(403)
    expect(resCross.headers.get("cache-control")).toBe("no-store")
    expect(resCross.headers.get("x-content-type-options")).toBe("nosniff")

    const resMissing = await POST(buildMultipartRequest(VALID_PNG_BYTES, { origin: null }))
    expect(resMissing.status).toBe(403)
    expect(mocks.getSession).not.toHaveBeenCalled()
  })

  it("rejects unauthenticated callers with 401 and no-store", async () => {
    mocks.getSession.mockResolvedValue(null)
    const res = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(res.status).toBe(401)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(mocks.verifyOrgLicenseImage).not.toHaveBeenCalled()
  })

  it("rejects non-staff callers with 403 and no-store before touching DOSafe", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: false, error: null })
    const res = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(res.status).toBe(403)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(mocks.rpc).toHaveBeenCalledWith("is_admin", { p_roles: ["moderator", "finance", "admin"] })
    expect(mocks.verifyOrgLicenseImage).not.toHaveBeenCalled()
  })

  it("maps expired PostgREST JWT errors to 401 and DB failures to 500 fail-closed", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { status: 401, code: "PGRST301", message: "JWT expired" },
    })
    const res401 = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(res401.status).toBe(401)

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "08006", message: "db timeout" },
    })
    const res500 = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(res500.status).toBe(500)
    expect(mocks.verifyOrgLicenseImage).not.toHaveBeenCalled()
  })

  it("rejects non-multipart Content-Type with 415", async () => {
    const req = new NextRequest("https://beta.give.vn/api/admin/org-verification/verify-license", {
      method: "POST",
      headers: {
        host: "beta.give.vn",
        origin: "https://beta.give.vn",
        "content-type": "application/json",
      },
      body: JSON.stringify({ file: "nope" }),
    })
    const res = await POST(req)
    expect(res.status).toBe(415)
    expect(res.headers.get("cache-control")).toBe("no-store")
  })

  it("rejects oversized/empty/spoofed files and invalid optional fields without consuming rate-limit quota", async () => {
    const consumeSpy = vi.fn(async (_req: { dryRun?: boolean }) => ({
      allowed: true as const,
      scope: "ok" as const,
      remaining: 29,
      retryAfterSeconds: 0 as const,
    }))
    setAiRateLimitStoreForTests({ consume: consumeSpy })

    const resHeader413 = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, { contentLength: String(ORG_LICENSE_MAX_UPLOAD_BYTES + 100_000) })
    )
    expect(resHeader413.status).toBe(413)

    const oversizedBytes = new Uint8Array(ORG_LICENSE_MAX_UPLOAD_BYTES + 1024)
    oversizedBytes.set(VALID_PNG_BYTES)
    const resOversizedFile = await POST(buildMultipartRequest(oversizedBytes))
    expect(resOversizedFile.status).toBe(413)

    const resMissing = await POST(buildMultipartRequest(null))
    expect(resMissing.status).toBe(400)

    const resEmpty = await POST(buildMultipartRequest(new Uint8Array(0)))
    expect(resEmpty.status).toBe(400)

    const svgBytes = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")
    const resSpoofed = await POST(buildMultipartRequest(svgBytes, { fileName: "license.png", fileMime: "image/png" }))
    expect(resSpoofed.status).toBe(415)

    const resBadTax = await POST(buildMultipartRequest(VALID_PNG_BYTES, { fields: { taxId: "invalid-mst" } }))
    expect(resBadTax.status).toBe(400)

    const resLongName = await POST(
      buildMultipartRequest(VALID_PNG_BYTES, { fields: { declaredLegalName: "A".repeat(301) } })
    )
    expect(resLongName.status).toBe(400)

    // Every rejected upload only ran dryRun pre-checks; zero non-dry-run consumptions occurred.
    const realConsumptions = consumeSpy.mock.calls.filter(
      (call) => !(call[0] as { dryRun?: boolean } | undefined)?.dryRun
    )
    expect(realConsumptions).toHaveLength(0)
    expect(mocks.verifyOrgLicenseImage).not.toHaveBeenCalled()
  })

  it("enforces fail-closed rate limiting on both pre-check and post-validation consume (429 and 503)", async () => {
    setAiRateLimitStoreForTests({
      consume: vi.fn(async () => ({
        allowed: false as const,
        scope: "client" as const,
        remaining: 0 as const,
        retryAfterSeconds: 90,
      })),
    })

    const res429 = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(res429.status).toBe(429)
    expect(res429.headers.get("retry-after")).toBe("90")
    expect(res429.headers.get("cache-control")).toBe("no-store")
    expect(mocks.verifyOrgLicenseImage).not.toHaveBeenCalled()

    // Dry-run passes, then real consume hits global daily cap -> 429
    setAiRateLimitStoreForTests({
      consume: vi.fn(async (req) =>
        req.dryRun
          ? { allowed: true as const, scope: "ok" as const, remaining: 1, retryAfterSeconds: 0 as const }
          : { allowed: false as const, scope: "global" as const, remaining: 0 as const, retryAfterSeconds: 300 }
      ),
    })
    const resGlobal429 = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(resGlobal429.status).toBe(429)
    expect((await resGlobal429.json()).error).toContain("trong ngày")
    expect(mocks.verifyOrgLicenseImage).not.toHaveBeenCalled()

    setAiRateLimitStoreForTests({
      consume: vi.fn(async () => ({
        allowed: false as const,
        scope: "store_unavailable" as const,
        remaining: 0 as const,
        retryAfterSeconds: 60,
      })),
    })

    const res503 = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(res503.status).toBe(503)
    expect(res503.headers.get("retry-after")).toBe("60")
    expect(mocks.verifyOrgLicenseImage).not.toHaveBeenCalled()
  })

  it.each([
    ["PNG", VALID_PNG_BYTES, "image/png"],
    ["JPEG", VALID_JPEG_BYTES, "image/jpeg"],
    ["WebP", VALID_WEBP_BYTES, "image/webp"],
  ])(
    "verifies valid %s GPKD image via verifyOrgLicenseImage without forwarding raw filename",
    async (_label, bytes, mime) => {
      const res = await POST(
        buildMultipartRequest(bytes, {
          fileName: "sensitive-cccd-filename.jpg",
          fileMime: mime,
          fields: { taxId: "0101234567", declaredLegalName: "Công ty TNHH Xã hội Ánh Sáng" },
        })
      )

      expect(res.status).toBe(200)
      expect(res.headers.get("cache-control")).toBe("no-store")
      const json = await res.json()
      expect(json).toMatchObject({
        ok: true,
        report: {
          overallStatus: "passed",
          tone: "brand",
        },
        limit: 30,
      })

      expect(mocks.verifyOrgLicenseImage).toHaveBeenCalledTimes(1)
      const [callInput, callOptions] = mocks.verifyOrgLicenseImage.mock.calls[0]!
      expect(callInput.bytes).toBeInstanceOf(Uint8Array)
      expect(callInput.bytes.byteLength).toBe(bytes.byteLength)
      expect(callInput.filename).toBeUndefined()
      expect(callOptions).toMatchObject({ clientIdSeed: STAFF_ID })
    }
  )

  it("returns 500 with no-store if verifyOrgLicenseImage throws unexpectedly", async () => {
    mocks.verifyOrgLicenseImage.mockRejectedValueOnce(new Error("boom"))
    const res = await POST(buildMultipartRequest(VALID_PNG_BYTES))
    expect(res.status).toBe(500)
    expect(res.headers.get("cache-control")).toBe("no-store")
  })

  it("never imports dbService or logs raw image bytes/PII", () => {
    const routePath = resolve(dirname(fileURLToPath(import.meta.url)), "route.ts")
    const src = readFileSync(routePath, "utf8")
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(codeOnly).not.toMatch(/\bdbService\b/)
    expect(codeOnly).not.toMatch(/\bconsole\.(?:log|info|warn|error|debug)\b/)
  })
})
