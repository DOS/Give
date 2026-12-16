import { generateKeyPairSync } from "node:crypto"

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { StatementAiSummaryInput } from "@/lib/statement-ai-summary"
import type { DosClawConfig } from "@/server/ai-screening/dosclaw-client"
import type { StatementSummaryServiceDeps } from "@/server/statement-summary/statement-summary-service"

vi.mock("server-only", () => ({}))

const hoisted = vi.hoisted(() => ({
  actualGenerateStatementAiSummary: null as
    | ((input: StatementAiSummaryInput, deps?: StatementSummaryServiceDeps) => Promise<unknown>)
    | null,
}))

const mockDbAs = vi.fn()
const mockGetCampaignBySlug = vi.fn()
const mockGetMoneyTotals = vi.fn()
const mockFetchStatementBreakdown = vi.fn()
const mockGenerateStatementAiSummary = vi.fn()
const mockCheckStatementSummaryRateLimit = vi.fn()
const mockDeriveStatementSummaryClientKey = vi.fn()
const mockIsDosClawConfigured = vi.fn()
const mockParseDosClawConfig = vi.fn()
const mockInvokeDosClawBufferedTurn = vi.fn()

vi.mock("@/lib/supabase", () => ({
  dbAs: (...args: unknown[]) => mockDbAs(...args),
}))

vi.mock("@/lib/campaigns", async () => {
  const actual = await vi.importActual<typeof import("@/lib/campaigns")>("@/lib/campaigns")
  return {
    ...actual,
    getCampaignBySlug: (...args: unknown[]) => mockGetCampaignBySlug(...args),
  }
})

vi.mock("@/lib/statement", async () => {
  const actual = await vi.importActual<typeof import("@/lib/statement")>("@/lib/statement")
  return {
    ...actual,
    getMoneyTotals: (...args: unknown[]) => mockGetMoneyTotals(...args),
  }
})

vi.mock("@/lib/statement-breakdown", async () => {
  const actual = await vi.importActual<typeof import("@/lib/statement-breakdown")>("@/lib/statement-breakdown")
  return {
    ...actual,
    fetchStatementBreakdown: (...args: unknown[]) => mockFetchStatementBreakdown(...args),
  }
})

vi.mock("@/server/ai-screening/dosclaw-client", async () => {
  const actual = await vi.importActual<typeof import("@/server/ai-screening/dosclaw-client")>(
    "@/server/ai-screening/dosclaw-client"
  )
  return {
    ...actual,
    parseDosClawConfig: (...args: unknown[]) => mockParseDosClawConfig(...args),
    invokeDosClawBufferedTurn: (...args: unknown[]) => mockInvokeDosClawBufferedTurn(...args),
  }
})

vi.mock("@/server/statement-summary/statement-summary-service", async () => {
  const actual = await vi.importActual<typeof import("@/server/statement-summary/statement-summary-service")>(
    "@/server/statement-summary/statement-summary-service"
  )
  hoisted.actualGenerateStatementAiSummary = actual.generateStatementAiSummary
  return {
    ...actual,
    isDosClawConfigured: (...args: unknown[]) => mockIsDosClawConfigured(...args),
    deriveStatementSummaryClientKey: (...args: unknown[]) => mockDeriveStatementSummaryClientKey(...args),
    checkStatementSummaryRateLimit: (...args: unknown[]) => mockCheckStatementSummaryRateLimit(...args),
    generateStatementAiSummary: (...args: unknown[]) => mockGenerateStatementAiSummary(...args),
  }
})

import { maxDuration, POST } from "./route"

const { privateKey: TEST_P256_KEY } = generateKeyPairSync("ec", { namedCurve: "prime256v1" })

const SAMPLE_DOSCLAW_CONFIG: DosClawConfig = {
  baseUrl: "https://api.dos.ai",
  appId: "app_give_test",
  keyId: "key_give_test",
  privateKey: TEST_P256_KEY,
  grantId: "grt_give_test",
  agentId: "agt_give_screener",
}

const SAMPLE_LOCAL_REQUEST = {
  mode: "local_checker" as const,
  bankName: "MB Bank",
  totalRows: 5,
  totalInboundVnd: 15_000_000,
  matchedGvCount: 4,
  matchedGvVnd: 15_000_000,
  unmatchedInboundCount: 0,
  unmatchedInboundVnd: 0,
  outboundCount: 1,
  totalOutboundVnd: 3_000_000,
  balanceStatus: "continuous" as const,
  discrepancyCount: 0,
  piiRedactedItemsCount: 1,
  piiRedactedRowsCount: 1,
}

const SAMPLE_PUBLIC_CAMPAIGN = {
  id: "camp-live",
  slug: "bep-an-vung-cao",
  title: "Bếp ăn vùng cao",
  type: "give" as const,
  status: "live" as const,
  goal_amount: 100_000_000,
}

const SAMPLE_PUBLIC_TOTALS = {
  campaign_id: "camp-live",
  type: "give" as const,
  asset: "VND",
  goal_amount: 100_000_000,
  paid_amount: 80_000_000,
  pledged_amount: 0,
  disbursable_amount: 80_000_000,
  disbursed_amount: 30_000_000,
  refunded_amount: 0,
  unexplained_out_amount: 0,
  unexplained_out_count: 0,
  supporters_count: 95,
  other_in_amount: 0,
  refund_owed_amount: 0,
  backers_count: 0,
  payments_stopped_at: null,
  payments_stopped_note: null,
  own_transfer_amount: 0,
}

function createSameOriginRequest(body: unknown, extraHeaders?: Record<string, string>): NextRequest {
  const raw = typeof body === "string" ? body : JSON.stringify(body)
  return new NextRequest("https://give.vn/api/statement-checker/ai-summary", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://give.vn",
      host: "give.vn",
      "sec-fetch-site": "same-origin",
      ...extraHeaders,
    },
    body: raw,
  })
}

describe("POST /api/statement-checker/ai-summary", () => {
  beforeEach(() => {
    mockDbAs.mockReset()
    mockGetCampaignBySlug.mockReset()
    mockGetMoneyTotals.mockReset()
    mockFetchStatementBreakdown.mockReset()
    mockGenerateStatementAiSummary.mockReset()
    mockCheckStatementSummaryRateLimit.mockReset()
    mockDeriveStatementSummaryClientKey.mockReset()
    mockIsDosClawConfigured.mockReset()
    mockParseDosClawConfig.mockReset()
    mockInvokeDosClawBufferedTurn.mockReset()
    mockDeriveStatementSummaryClientKey.mockReturnValue("203.0.113.10")
    mockIsDosClawConfigured.mockReturnValue(true)
    mockParseDosClawConfig.mockReturnValue(SAMPLE_DOSCLAW_CONFIG)
    mockGenerateStatementAiSummary.mockImplementation(
      (input: StatementAiSummaryInput, deps?: StatementSummaryServiceDeps) =>
        hoisted.actualGenerateStatementAiSummary!(input, deps)
    )
    mockCheckStatementSummaryRateLimit.mockResolvedValue({
      allowed: true,
      scope: "ok",
      remaining: 9,
      retryAfterSeconds: 0,
    })
    mockDbAs.mockReturnValue({ fakeDb: true })
  })

  it("exports maxDuration = 90 for DOS Claw cold-start resilience", () => {
    expect(maxDuration).toBe(90)
  })

  it("rejects cross-origin or missing-origin requests with 403 and charges per-IP rate limit without global cap", async () => {
    const req = new NextRequest("https://give.vn/api/statement-checker/ai-summary", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
        host: "give.vn",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ mode: "public_campaign", slug: "xay-truong" }),
    })

    const res = await POST(req)
    expect(res.status).toBe(403)
    expect(mockCheckStatementSummaryRateLimit).toHaveBeenCalledWith("203.0.113.10", {
      includeGlobalCap: false,
    })
  })

  it("rejects non-JSON Content-Type with 415, oversize (> 4 KB) payloads with 413, and forbidden PII keys with 400", async () => {
    const textReq = createSameOriginRequest("plain text", { "content-type": "text/plain" })
    const textRes = await POST(textReq)
    expect(textRes.status).toBe(415)

    const largeReq = createSameOriginRequest("x".repeat(5000))
    const largeRes = await POST(largeReq)
    expect(largeRes.status).toBe(413)

    const piiReq = createSameOriginRequest({
      mode: "local_checker",
      bankName: "VCB",
      rows: [["01/11/2026", "500000", "NGUYEN VAN A 0912345678"]],
    })
    const piiRes = await POST(piiReq)
    expect(piiRes.status).toBe(400)
    const piiJson = (await piiRes.json()) as { error: string; field: string }
    expect(piiJson.error).toBe("forbidden_pii_field")
    expect(piiJson.field).toBe("rows")
    expect(mockGenerateStatementAiSummary).not.toHaveBeenCalled()
  })

  it("returns 429 with Retry-After when rate limit is exceeded", async () => {
    mockCheckStatementSummaryRateLimit.mockResolvedValueOnce({
      allowed: false,
      scope: "client",
      remaining: 0,
      retryAfterSeconds: 180,
    })

    const res = await POST(
      createSameOriginRequest({
        mode: "public_campaign",
        slug: "xay-truong-ban-xa",
      })
    )
    expect(res.status).toBe(429)
    expect(res.headers.get("Retry-After")).toBe("180")
    expect(mockGenerateStatementAiSummary).not.toHaveBeenCalled()
  })

  it("fetches campaign, money totals, and breakdown directly on the server for mode=public_campaign, returns 404 for non-public, and 503 on DB error", async () => {
    // 1. Draft / non-public campaign -> 404
    mockGetCampaignBySlug.mockResolvedValueOnce({
      id: "camp-draft",
      slug: "chien-dich-nhap",
      title: "Chiến dịch nháp",
      type: "give",
      status: "draft",
      goal_amount: 50_000_000,
    })

    const notFoundRes = await POST(
      createSameOriginRequest({
        mode: "public_campaign",
        slug: "chien-dich-nhap",
      })
    )
    expect(notFoundRes.status).toBe(404)

    // 2. Transient Supabase/PostgREST error -> 503
    mockGetCampaignBySlug.mockRejectedValueOnce(new Error("PostgREST timeout"))
    const dbErrRes = await POST(
      createSameOriginRequest({
        mode: "public_campaign",
        slug: "bep-an-vung-cao",
      })
    )
    expect(dbErrRes.status).toBe(503)

    // 3. Live public campaign -> fetches server totals & breakdown and summarizes
    mockGetCampaignBySlug.mockResolvedValueOnce({
      id: "camp-live",
      slug: "bep-an-vung-cao",
      title: "Bếp ăn vùng cao",
      type: "give",
      status: "live",
      goal_amount: 100_000_000,
    })
    mockGetMoneyTotals.mockResolvedValueOnce({
      campaign_id: "camp-live",
      type: "give",
      asset: "VND",
      goal_amount: 100_000_000,
      paid_amount: 80_000_000,
      pledged_amount: 0,
      disbursable_amount: 80_000_000,
      disbursed_amount: 30_000_000,
      refunded_amount: 0,
      unexplained_out_amount: 0,
      unexplained_out_count: 0,
      supporters_count: 95,
      other_in_amount: 0,
      refund_owed_amount: 0,
      backers_count: 0,
      payments_stopped_at: null,
      payments_stopped_note: null,
      own_transfer_amount: 0,
    })
    mockFetchStatementBreakdown.mockResolvedValueOnce(null)
    mockGenerateStatementAiSummary.mockResolvedValueOnce({
      headlineVi: "Chiến dịch Bếp ăn vùng cao đã tiếp nhận 80.000.000 ₫.",
      inflowOutflowDigestVi: "Tổng thu 80.000.000 ₫, tổng chi 30.000.000 ₫, còn dư 50.000.000 ₫.",
      transparencyHighlightsVi: ["100% khoản chi có chứng từ đối soát."],
      watchoutsVi: [],
      decree93NoteVi: "Tuân thủ Nghị định 93/2021/NĐ-CP và Nghị định 13/2023/NĐ-CP.",
      shareableSummaryVi: "[Give.vn] Bếp ăn vùng cao: Thu 80tr, Chi 30tr, Dư 50tr.",
      provider: "deterministic",
    })

    const okRes = await POST(
      createSameOriginRequest({
        mode: "public_campaign",
        slug: "bep-an-vung-cao",
      })
    )
    expect(okRes.status).toBe(200)
    expect(mockGenerateStatementAiSummary).toHaveBeenCalledTimes(1)
    expect(mockGenerateStatementAiSummary.mock.calls[0]?.[0]).toMatchObject({
      mode: "public_campaign",
      slug: "bep-an-vung-cao",
      paidAmountVnd: 80_000_000,
      disbursedAmountVnd: 30_000_000,
      remainingAmountVnd: 50_000_000,
    })
  })

  it("summarizes valid zero-PII local_checker aggregate metrics", async () => {
    mockGenerateStatementAiSummary.mockResolvedValueOnce({
      headlineVi: "Sao kê MB Bank (5 giao dịch) khớp số dư liên tục 100%.",
      inflowOutflowDigestVi: "Tổng thu 15.000.000 ₫, tổng chi 3.000.000 ₫.",
      transparencyHighlightsVi: ["Khớp 4 giao dịch mã GV."],
      watchoutsVi: [],
      decree93NoteVi: "Tuân thủ Nghị định 93/2021/NĐ-CP và Nghị định 13/2023/NĐ-CP.",
      shareableSummaryVi: "[Give.vn] Sao kê MB Bank: 5 giao dịch, khớp số dư liên tục.",
      provider: "dosclaw",
    })

    const res = await POST(
      createSameOriginRequest({
        mode: "local_checker",
        bankName: "MB Bank",
        totalRows: 5,
        totalInboundVnd: 15_000_000,
        matchedGvCount: 4,
        matchedGvVnd: 15_000_000,
        unmatchedInboundCount: 0,
        unmatchedInboundVnd: 0,
        outboundCount: 1,
        totalOutboundVnd: 3_000_000,
        balanceStatus: "continuous",
        discrepancyCount: 0,
        piiRedactedItemsCount: 1,
        piiRedactedRowsCount: 1,
      })
    )

    expect(res.status).toBe(200)
    const json = (await res.json()) as { summary: { provider: string; headlineVi: string } }
    expect(json.summary.provider).toBe("dosclaw")
    expect(json.summary.headlineVi).toContain("MB Bank")
  })

  it("skips global cap when DOS Claw is unset and returns 200 deterministic without calling DOS Claw", async () => {
    mockIsDosClawConfigured.mockReturnValue(false)
    mockParseDosClawConfig.mockReturnValue(null)

    const res = await POST(createSameOriginRequest(SAMPLE_LOCAL_REQUEST))
    expect(res.status).toBe(200)

    const json = (await res.json()) as { summary: { provider: string; headlineVi: string } }
    expect(json.summary.provider).toBe("deterministic")
    expect(json.summary.headlineVi).toContain("MB Bank")
    expect(mockCheckStatementSummaryRateLimit).toHaveBeenCalledTimes(1)
    expect(mockCheckStatementSummaryRateLimit).toHaveBeenCalledWith("203.0.113.10", {
      includeGlobalCap: false,
    })
    expect(mockGenerateStatementAiSummary).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "local_checker", bankName: "MB Bank" }),
      { forceDeterministic: true }
    )
    expect(mockInvokeDosClawBufferedTurn).not.toHaveBeenCalled()
  })

  it("returns 200 deterministic without invoking DOS Claw when global cap is reached (and keeps per-client 429)", async () => {
    // 1. local_checker mode with global cap reached -> 200 deterministic, 0 DOS Claw calls
    mockCheckStatementSummaryRateLimit.mockResolvedValueOnce({
      allowed: false,
      scope: "global",
      remaining: 0,
      retryAfterSeconds: 3600,
    })

    const localRes = await POST(createSameOriginRequest(SAMPLE_LOCAL_REQUEST))
    expect(localRes.status).toBe(200)
    const localJson = (await localRes.json()) as { summary: { provider: string; headlineVi: string } }
    expect(localJson.summary.provider).toBe("deterministic")
    expect(localJson.summary.headlineVi).toContain("MB Bank")
    expect(mockCheckStatementSummaryRateLimit).toHaveBeenNthCalledWith(1, "203.0.113.10", {
      includeGlobalCap: true,
    })
    expect(mockCheckStatementSummaryRateLimit).toHaveBeenNthCalledWith(2, "203.0.113.10", {
      includeGlobalCap: false,
    })
    expect(mockInvokeDosClawBufferedTurn).not.toHaveBeenCalled()

    // 2. public_campaign mode with global cap reached -> 200 deterministic, 0 DOS Claw calls
    mockCheckStatementSummaryRateLimit.mockClear()
    mockCheckStatementSummaryRateLimit.mockResolvedValueOnce({
      allowed: false,
      scope: "global",
      remaining: 0,
      retryAfterSeconds: 3600,
    })
    mockGetCampaignBySlug.mockResolvedValueOnce(SAMPLE_PUBLIC_CAMPAIGN)
    mockGetMoneyTotals.mockResolvedValueOnce(SAMPLE_PUBLIC_TOTALS)
    mockFetchStatementBreakdown.mockResolvedValueOnce(null)

    const campaignRes = await POST(
      createSameOriginRequest({
        mode: "public_campaign",
        slug: "bep-an-vung-cao",
      })
    )
    expect(campaignRes.status).toBe(200)
    const campaignJson = (await campaignRes.json()) as { summary: { provider: string; headlineVi: string } }
    expect(campaignJson.summary.provider).toBe("deterministic")
    expect(campaignJson.summary.headlineVi).toContain("Bếp ăn vùng cao")
    expect(mockInvokeDosClawBufferedTurn).not.toHaveBeenCalled()

    // 3. Per-client limit exceeded while global cap is reached -> still returns 429 with Retry-After
    mockCheckStatementSummaryRateLimit
      .mockResolvedValueOnce({
        allowed: false,
        scope: "global",
        remaining: 0,
        retryAfterSeconds: 3600,
      })
      .mockResolvedValueOnce({
        allowed: false,
        scope: "client",
        remaining: 0,
        retryAfterSeconds: 120,
      })

    const clientLimitedRes = await POST(
      createSameOriginRequest({
        mode: "public_campaign",
        slug: "bep-an-vung-cao",
      })
    )
    expect(clientLimitedRes.status).toBe(429)
    expect(clientLimitedRes.headers.get("Retry-After")).toBe("120")
    expect(mockInvokeDosClawBufferedTurn).not.toHaveBeenCalled()
  })

  it("returns 200 deterministic without invoking DOS Claw when the rate-limit store is unavailable", async () => {
    // 1. local_checker mode with store_unavailable -> 200 deterministic, 0 DOS Claw calls
    mockCheckStatementSummaryRateLimit.mockResolvedValueOnce({
      allowed: false,
      scope: "store_unavailable",
      remaining: 0,
      retryAfterSeconds: 60,
    })

    const localRes = await POST(createSameOriginRequest(SAMPLE_LOCAL_REQUEST))
    expect(localRes.status).toBe(200)
    const localJson = (await localRes.json()) as { summary: { provider: string; headlineVi: string } }
    expect(localJson.summary.provider).toBe("deterministic")
    expect(localJson.summary.headlineVi).toContain("MB Bank")
    expect(mockInvokeDosClawBufferedTurn).not.toHaveBeenCalled()

    // 2. public_campaign mode with store_unavailable -> 200 deterministic, 0 DOS Claw calls
    mockCheckStatementSummaryRateLimit.mockResolvedValueOnce({
      allowed: false,
      scope: "store_unavailable",
      remaining: 0,
      retryAfterSeconds: 60,
    })
    mockGetCampaignBySlug.mockResolvedValueOnce(SAMPLE_PUBLIC_CAMPAIGN)
    mockGetMoneyTotals.mockResolvedValueOnce(SAMPLE_PUBLIC_TOTALS)
    mockFetchStatementBreakdown.mockResolvedValueOnce(null)

    const campaignRes = await POST(
      createSameOriginRequest({
        mode: "public_campaign",
        slug: "bep-an-vung-cao",
      })
    )
    expect(campaignRes.status).toBe(200)
    const campaignJson = (await campaignRes.json()) as { summary: { provider: string; headlineVi: string } }
    expect(campaignJson.summary.provider).toBe("deterministic")
    expect(campaignJson.summary.headlineVi).toContain("Bếp ăn vùng cao")
    expect(mockInvokeDosClawBufferedTurn).not.toHaveBeenCalled()
  })
})
