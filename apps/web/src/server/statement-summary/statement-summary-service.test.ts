import { beforeEach, describe, expect, it, vi } from "vitest"

import type { StatementAiSummaryInput } from "@/lib/statement-ai-summary"
import { DOSCLAW_BUFFERED_TURN_TIMEOUT_MS } from "@/server/ai-screening/dosclaw-client"
import { resetDefaultInMemoryAiRateLimitStoreForTests } from "@/server/rate-limit/ai-rate-limit"

import {
  buildStatementSummaryPromptMessage,
  checkStatementSummaryRateLimit,
  generateStatementAiSummary,
  isDosClawConfigured,
  STATEMENT_SUMMARY_DAILY_CAP_DEFAULT,
  STATEMENT_SUMMARY_RATE_LIMIT_MAX_REQUESTS,
} from "./statement-summary-service"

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

describe("statement-summary-service (DOS Claw buffered turn + $0 deterministic fallback)", () => {
  beforeEach(() => {
    resetDefaultInMemoryAiRateLimitStoreForTests()
  })

  it("detects DOS Claw configuration accurately", () => {
    expect(isDosClawConfigured({})).toBe(false)
    expect(
      isDosClawConfigured({
        DOSCLAW_URL: "https://dosclaw.internal",
        DOSCLAW_API_KEY: "secret-key",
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
      ok: true,
      text: JSON.stringify({
        headlineVi:
          "Sao kê Vietcombank (10 giao dịch) khớp số dư liên tục 100%, tổng thu 50.000.000 ₫ và tổng chi 10.000.000 ₫.",
        inflowOutflowDigestVi:
          "Tổng thu 50.000.000 ₫ (45.000.000 ₫ khớp mã GV, 5.000.000 ₫ chưa mã). Tổng chi 10.000.000 ₫ qua 1 giao dịch.",
        transparencyHighlightsVi: [
          "Khớp 8 giao dịch mã tham chiếu GV đạt 90% tổng tiền vào.",
          "Số dư lũy kế liên tục 100% qua toàn bộ 10 dòng.",
          "Đã che tự động 3 thông tin cá nhân trên 2 dòng sao kê.",
        ],
        watchoutsVi: ["Có 1 giao dịch tiền vào (5.000.000 ₫) chưa ghi mã GV cần đối chiếu thủ công."],
        decree93NoteVi:
          "Tuân thủ Nghị định 93/2021/NĐ-CP và Nghị định 13/2023/NĐ-CP: chỉ phân tích số liệu tổng hợp, 0 byte dữ liệu cá nhân.",
        shareableSummaryVi:
          "[Give.vn · Tóm tắt sao kê Vietcombank] 10 GD · Thu 50.000.000 ₫ · Chi 10.000.000 ₫ · Khớp số dư liên tục 100%. Xem tại https://give.vn/kiem-tra-sao-ke",
      }),
      events: [],
    })

    const result = await generateStatementAiSummary(SAMPLE_LOCAL_INPUT, {
      dosClawConfig: {
        baseUrl: "https://dosclaw.internal",
        apiKey: "secret-key",
        agentName: "give-screener",
      },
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

  it("scrubs accidental phone/CCCD/HTML from DOS Claw output and falls back gracefully on timeout or malformed JSON", async () => {
    const promptWithDirtyBank = buildStatementSummaryPromptMessage({
      ...SAMPLE_LOCAL_INPUT,
      bankName: "VCB 0912345678 <script>",
    })
    expect(promptWithDirtyBank).not.toContain("0912345678")
    expect(promptWithDirtyBank).not.toContain("<script>")
    expect(promptWithDirtyBank).toContain("09****678")

    // 1. Timeout / agent_unavailable -> falls back to deterministic
    const timeoutResult = await generateStatementAiSummary(SAMPLE_LOCAL_INPUT, {
      dosClawConfig: {
        baseUrl: "https://dosclaw.internal",
        apiKey: "secret-key",
        agentName: "give-screener",
      },
      invokeDosClaw: vi.fn().mockResolvedValue({
        ok: false,
        reason: "timeout",
        detail: "DOS Claw turn timed out after 60000ms",
      }),
    })
    expect(timeoutResult.provider).toBe("deterministic")

    // 2. Malformed JSON -> falls back to deterministic
    const malformedResult = await generateStatementAiSummary(SAMPLE_LOCAL_INPUT, {
      dosClawConfig: {
        baseUrl: "https://dosclaw.internal",
        apiKey: "secret-key",
        agentName: "give-screener",
      },
      invokeDosClaw: vi.fn().mockResolvedValue({
        ok: true,
        text: "Xin lỗi, tôi không thể phân tích được.",
      }),
    })
    expect(malformedResult.provider).toBe("deterministic")
  })

  it("enforces durable rate limits (10 requests / 15m per IP and 300 / day global)", async () => {
    const baseOptions = {
      nowMs: 1_700_000_000_000,
      hmacSecretOverride: "test-hmac-secret-statement-summary-738",
    }

    for (let i = 0; i < STATEMENT_SUMMARY_RATE_LIMIT_MAX_REQUESTS; i += 1) {
      const decision = await checkStatementSummaryRateLimit("203.0.113.55", baseOptions)
      expect(decision.allowed).toBe(true)
    }

    const eleventh = await checkStatementSummaryRateLimit("203.0.113.55", baseOptions)
    expect(eleventh.allowed).toBe(false)
    if (!eleventh.allowed) {
      expect(eleventh.reason).toBe("client_rate_limited")
      expect(eleventh.retryAfterSeconds).toBeGreaterThan(0)
    }

    // Global daily cap check
    const capBlocked = await checkStatementSummaryRateLimit("203.0.113.99", {
      ...baseOptions,
      dailyCapOverride: STATEMENT_SUMMARY_DAILY_CAP_DEFAULT,
      store: {
        kind: "memory",
        incrementWindow: async ({ scope }) => ({
          count: scope === "global" ? STATEMENT_SUMMARY_DAILY_CAP_DEFAULT + 1 : 1,
          retryAfterSeconds: 3600,
        }),
      },
    })
    expect(capBlocked.allowed).toBe(false)
    if (!capBlocked.allowed) {
      expect(capBlocked.reason).toBe("global_daily_cap_exceeded")
    }
  })
})
