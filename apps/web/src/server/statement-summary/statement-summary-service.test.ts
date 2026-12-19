import { generateKeyPairSync } from "node:crypto"

import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import type { StatementAiSummaryInput } from "@/lib/statement-ai-summary"
import { DOSCLAW_BUFFERED_TURN_TIMEOUT_MS, type DosClawConfig } from "@/server/ai-screening/dosclaw-client"
import {
  createInMemoryAiRateLimitStore,
  resetDefaultInMemoryAiRateLimitStoreForTests,
} from "@/server/rate-limit/ai-rate-limit"

import {
  buildStatementSummaryPromptMessage,
  checkStatementSummaryRateLimit,
  DOSCLAW_MAX_SUMMARY_OUTPUT_CHARS,
  generateStatementAiSummary,
  isDosClawConfigured,
  STATEMENT_SUMMARY_DAILY_CAP_DEFAULT,
  STATEMENT_SUMMARY_RATE_LIMIT_MAX_REQUESTS,
} from "./statement-summary-service"

const { privateKey: TEST_P256_KEY } = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
const TEST_P256_PEM = TEST_P256_KEY.export({ type: "pkcs8", format: "pem" }).toString()

const SAMPLE_DOSCLAW_CONFIG: DosClawConfig = {
  authMode: "app_oauth",
  baseUrl: "https://api.dos.ai",
  appId: "app_give_test",
  keyId: "key_give_test",
  privateKey: TEST_P256_KEY,
  grantId: "grt_give_test",
  agentId: "agt_give_screener",
}

const SAMPLE_LOCAL_INPUT: StatementAiSummaryInput = {
  mode: "local_checker",
  bankName: "Vietcombank",
  totalRows: 10,
  totalInboundVnd: 50_000_000,
  matchedGvCount: 8,
  matchedGvVnd: 45_000_000,
  unmatchedInboundCount: 1,
  unmatchedInboundVnd: 5_000_000,
  outboundCount: 1,
  totalOutboundVnd: 10_000_000,
  balanceStatus: "continuous",
  discrepancyCount: 0,
  piiRedactedItemsCount: 3,
  piiRedactedRowsCount: 2,
}

const SAMPLE_HEADLINE_VI =
  "Sao kê Vietcombank (10 giao dịch) khớp số dư liên tục 100%, tổng thu 50.000.000 ₫ và tổng chi 10.000.000 ₫."
const SAMPLE_DIGEST_VI =
  "Tổng thu 50.000.000 ₫ (45.000.000 ₫ khớp mã GV, 5.000.000 ₫ chưa mã). Tổng chi 10.000.000 ₫ qua 1 giao dịch."
const SAMPLE_DECREE_NOTE_VI =
  "Tuân thủ Nghị định 93/2021/NĐ-CP và Nghị định 13/2023/NĐ-CP: chỉ phân tích số liệu tổng hợp, 0 byte dữ liệu cá nhân."
const SAMPLE_SHARE_VI =
  "[Give.vn · Tóm tắt sao kê Vietcombank] 10 GD · Thu 50.000.000 ₫ · Chi 10.000.000 ₫ · Khớp số dư liên tục 100%. Xem tại https://give.vn/kiem-tra-sao-ke"

describe("statement-summary-service (DOS Claw buffered turn + $0 deterministic fallback)", () => {
  beforeEach(() => {
    resetDefaultInMemoryAiRateLimitStoreForTests()
  })

  it("detects DOS Claw configuration accurately", () => {
    expect(isDosClawConfigured({})).toBe(false)
    expect(
      isDosClawConfigured({
        DOSCLAW_API_BASE_URL: "https://api.dos.ai",
        DOSCLAW_APP_ID: "app_give_test",
        DOSCLAW_KEY_ID: "key_give_test",
        DOSCLAW_PRIVATE_KEY_PEM: TEST_P256_PEM,
        DOSCLAW_GRANT_ID: "grt_give_test",
        DOSCLAW_AGENT_ID: "agt_give_screener",
      })
    ).toBe(true)
    expect(
      isDosClawConfigured({
        DOSCLAW_AGENT_API_KEY: `dos_ag_0123456789abcdef_${"a".repeat(48)}`,
        DOSCLAW_AGENT_ID: "11111111-2222-4333-8444-555555555555",
      })
    ).toBe(true)
  })

  it("returns $0 deterministic summary without calling DOS Claw when DOSCLAW_* is unconfigured", async () => {
    const invokeSpy = vi.fn()
    const result = await generateStatementAiSummary(SAMPLE_LOCAL_INPUT, {
      dosClawConfig: null,
      invokeDosClaw: invokeSpy,
    })

    expect(invokeSpy).not.toHaveBeenCalled()
    expect(result.provider).toBe("deterministic")
    expect(result.headlineVi).toContain("Vietcombank")
    expect(result.headlineVi).toContain("50.000.000")
    expect(result.decree93NoteVi).toContain("Nghị định 93/2021/NĐ-CP")
  })

  it("invokes DOS Claw buffered turn with 60s timeout and zero-PII aggregate JSON when configured", async () => {
    const invokeSpy = vi.fn().mockResolvedValue({
      status: "ok",
      sessionId: "ses_test_738",
      text: JSON.stringify({
        headlineVi: SAMPLE_HEADLINE_VI,
        inflowOutflowDigestVi: SAMPLE_DIGEST_VI,
        transparencyHighlightsVi: [
          "Khớp 8 giao dịch mã tham chiếu GV đạt 90% tổng tiền vào.",
          "Số dư lũy kế liên tục 100% qua toàn bộ 10 dòng.",
          "Đã che tự động 3 thông tin cá nhân trên 2 dòng sao kê.",
        ],
        watchoutsVi: ["Có 1 giao dịch tiền vào (5.000.000 ₫) chưa ghi mã GV cần đối chiếu thủ công."],
        decree93NoteVi: SAMPLE_DECREE_NOTE_VI,
        shareableSummaryVi: SAMPLE_SHARE_VI,
      }),
    })

    const result = await generateStatementAiSummary(SAMPLE_LOCAL_INPUT, {
      dosClawConfig: SAMPLE_DOSCLAW_CONFIG,
      invokeDosClaw: invokeSpy,
    })

    expect(invokeSpy).toHaveBeenCalledTimes(1)
    const [, promptSent, optionsSent] = invokeSpy.mock.calls[0]!
    expect(optionsSent).toEqual({ timeoutMs: DOSCLAW_BUFFERED_TURN_TIMEOUT_MS })
    expect(promptSent).toContain("<statement_aggregate_metrics>")
    expect(promptSent).toContain('"bankName":"Vietcombank"')
    expect(result.provider).toBe("dosclaw")
    expect(result.headlineVi).toContain("50.000.000")
    expect(result.transparencyHighlightsVi).toHaveLength(3)
  })

  it("scrubs accidental phone/CCCD/HTML from DOS Claw output and falls back gracefully on timeout, >16KB output, or malformed JSON", async () => {
    const promptWithDirtyBank = buildStatementSummaryPromptMessage({
      ...SAMPLE_LOCAL_INPUT,
      bankName: "VCB 0912345678 <script>",
    })
    expect(promptWithDirtyBank).not.toContain("0912345678")
    expect(promptWithDirtyBank).not.toContain("<script>")
    expect(promptWithDirtyBank).toContain("09****678")

    // 1. Timeout / agent_unavailable -> falls back to deterministic
    const timeoutResult = await generateStatementAiSummary(SAMPLE_LOCAL_INPUT, {
      dosClawConfig: SAMPLE_DOSCLAW_CONFIG,
      invokeDosClaw: vi.fn().mockResolvedValue({
        status: "timeout",
        errorCode: "turn_timeout",
      }),
    })
    expect(timeoutResult.provider).toBe("deterministic")

    // 2. Malformed JSON -> falls back to deterministic
    const malformedResult = await generateStatementAiSummary(SAMPLE_LOCAL_INPUT, {
      dosClawConfig: SAMPLE_DOSCLAW_CONFIG,
      invokeDosClaw: vi.fn().mockResolvedValue({
        status: "ok",
        sessionId: "ses_test_malformed",
        text: "Xin lỗi, tôi không thể phân tích được.",
      }),
    })
    expect(malformedResult.provider).toBe("deterministic")

    // 3. Output > 16 KB -> falls back to deterministic without regex/JSON parse
    const oversizedResult = await generateStatementAiSummary(SAMPLE_LOCAL_INPUT, {
      dosClawConfig: SAMPLE_DOSCLAW_CONFIG,
      invokeDosClaw: vi.fn().mockResolvedValue({
        status: "ok",
        sessionId: "ses_test_oversized",
        text: "x".repeat(DOSCLAW_MAX_SUMMARY_OUTPUT_CHARS + 100),
      }),
    })
    expect(oversizedResult.provider).toBe("deterministic")
  })

  it("returns $0 deterministic summary without calling DOS Claw when forceDeterministic is true", async () => {
    const invokeSpy = vi.fn()
    const result = await generateStatementAiSummary(SAMPLE_LOCAL_INPUT, {
      dosClawConfig: SAMPLE_DOSCLAW_CONFIG,
      invokeDosClaw: invokeSpy,
      forceDeterministic: true,
    })

    expect(invokeSpy).not.toHaveBeenCalled()
    expect(result.provider).toBe("deterministic")
    expect(result.headlineVi).toContain("Vietcombank")
  })

  it("skips global daily cap consumption when includeGlobalCap is false", async () => {
    const store = createInMemoryAiRateLimitStore()
    const nowMs = 1_700_000_000_000

    for (const ip of ["203.0.113.1", "203.0.113.2", "203.0.113.3"]) {
      const freeDecision = await checkStatementSummaryRateLimit(ip, {
        nowMs,
        store,
        dailyCapOverride: 1,
        includeGlobalCap: false,
      })
      expect(freeDecision.allowed).toBe(true)
    }

    const firstAiDecision = await checkStatementSummaryRateLimit("203.0.113.4", {
      nowMs,
      store,
      dailyCapOverride: 1,
      includeGlobalCap: true,
    })
    expect(firstAiDecision.allowed).toBe(true)

    const secondAiDecision = await checkStatementSummaryRateLimit("203.0.113.5", {
      nowMs,
      store,
      dailyCapOverride: 1,
      includeGlobalCap: true,
    })
    expect(secondAiDecision.allowed).toBe(false)
    if (!secondAiDecision.allowed) {
      expect(secondAiDecision.scope).toBe("global")
    }
  })

  it("enforces durable rate limits (10 requests / 15m per IP and 300 / day global)", async () => {
    const baseOptions = {
      nowMs: 1_700_000_000_000,
    }

    for (let i = 0; i < STATEMENT_SUMMARY_RATE_LIMIT_MAX_REQUESTS; i += 1) {
      const decision = await checkStatementSummaryRateLimit("203.0.113.55", baseOptions)
      expect(decision.allowed).toBe(true)
    }

    const eleventh = await checkStatementSummaryRateLimit("203.0.113.55", baseOptions)
    expect(eleventh.allowed).toBe(false)
    if (!eleventh.allowed) {
      expect(eleventh.scope).toBe("client")
      expect(eleventh.retryAfterSeconds).toBeGreaterThan(0)
    }

    // Global daily cap check
    const capBlocked = await checkStatementSummaryRateLimit("203.0.113.99", {
      ...baseOptions,
      dailyCapOverride: STATEMENT_SUMMARY_DAILY_CAP_DEFAULT,
      store: {
        consume: async () => ({
          allowed: false,
          scope: "global",
          remaining: 0,
          retryAfterSeconds: 3600,
        }),
      },
    })
    expect(capBlocked.allowed).toBe(false)
    if (!capBlocked.allowed) {
      expect(capBlocked.scope).toBe("global")
    }
  })
})
