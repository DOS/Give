import { generateKeyPairSync } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SCREENING_DEMO_PRESETS, SCREENING_DISCLAIMER_VI } from "@/lib/ai-screening/types"

import type { DosClawTurnResult } from "./dosclaw-client"
import { DOSAFE_MAX_CALLS_PER_SCREENING, runTrustScreening } from "./screening-engine"

const TEST_P256_PRIVATE_PEM = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString()

const DOSCLAW_ENV_KEYS = [
  "DOSCLAW_AGENT_API_KEY",
  "DOSCLAW_API_BASE_URL",
  "DOSCLAW_APP_ID",
  "DOSCLAW_KEY_ID",
  "DOSCLAW_PRIVATE_KEY_PEM",
  "DOSCLAW_GRANT_ID",
  "DOSCLAW_AGENT_ID",
  "DOSCLAW_SUB_ORG",
] as const

const ORIGINAL_ENV: Record<string, string | undefined> = {
  AI_GATEWAY_API_KEY: process.env.AI_GATEWAY_API_KEY,
  VERCEL_OIDC_TOKEN: process.env.VERCEL_OIDC_TOKEN,
  ...Object.fromEntries(DOSCLAW_ENV_KEYS.map((k) => [k, process.env[k]])),
}

function setValidDosClawEnv(): void {
  process.env.DOSCLAW_API_BASE_URL = "https://beta-api.dos.ai"
  process.env.DOSCLAW_APP_ID = "app_give_screening"
  process.env.DOSCLAW_KEY_ID = "kid_give_01"
  process.env.DOSCLAW_PRIVATE_KEY_PEM = TEST_P256_PRIVATE_PEM
  process.env.DOSCLAW_GRANT_ID = "grt_give_01"
  process.env.DOSCLAW_AGENT_ID = "agt_give_auditor"
}

beforeEach(() => {
  delete process.env.AI_GATEWAY_API_KEY
  delete process.env.VERCEL_OIDC_TOKEN
  for (const k of DOSCLAW_ENV_KEYS) {
    delete process.env[k]
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const [k, v] of Object.entries(ORIGINAL_ENV)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

describe("screening-engine", () => {
  it("differentiates synthetic transparent_sample (low) vs suspicious_sample (critical) with disclaimer", async () => {
    const transparent = await runTrustScreening(SCREENING_DEMO_PRESETS.transparent_sample.input, {
      nowMs: Date.parse("2026-12-12T00:00:00.000Z"),
    })
    expect(transparent.riskLevel).toBe("low")
    expect(transparent.overallScore).toBeLessThan(25)
    expect(transparent.dosafe.status).toBe("skipped")
    expect(transparent.ai.status).toBe("skipped")
    expect(transparent.disclaimerVi).toBe(SCREENING_DISCLAIMER_VI)

    const suspicious = await runTrustScreening(SCREENING_DEMO_PRESETS.suspicious_sample.input, {
      nowMs: Date.parse("2026-12-12T00:00:00.000Z"),
    })
    expect(suspicious.riskLevel).toBe("critical")
    expect(suspicious.overallScore).toBeGreaterThanOrEqual(75)
    expect(suspicious.signals.filter((s) => s.severity === "flag").length).toBeGreaterThanOrEqual(3)
  })

  it("caps parallel DOSafe calls to DOSAFE_MAX_CALLS_PER_SCREENING (5), fails open on upstream errors, and never invokes Vercel AI Gateway", async () => {
    process.env.VERCEL_OIDC_TOKEN = "oidc-token-must-be-ignored"
    process.env.AI_GATEWAY_API_KEY = "gw-key-must-be-ignored"
    const globalFetchSpy = vi.spyOn(globalThis, "fetch")
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("Gateway timeout", { status: 504 }))

    const report = await runTrustScreening(
      {
        surface: "public",
        phone: "0903814275",
        bankBin: "970436",
        accountNumber: "0011012345678",
        organizerName: "Quỹ Kiểm Thử",
        socialUrl: "https://facebook.com/quykiemthu",
        campaignStory:
          "Xem thêm https://one.example.org/a https://two.example.org/b https://three.example.org/c https://four.example.org/d",
      },
      { dosafeOptions: { fetchImpl: mockFetch } }
    )

    expect(mockFetch).toHaveBeenCalledTimes(DOSAFE_MAX_CALLS_PER_SCREENING)
    expect(globalFetchSpy).not.toHaveBeenCalled()
    expect(report.dosafe.status).toBe("unavailable")
    expect(report.ai.status).toBe("skipped_no_key")
    expect(report.pillars.phone.checked).toBe(true)
    expect(report.pillars.bank_account.checked).toBe(true)
  })

  it("prevents negative AI riskAdjustment from erasing critical DOSafe fraud flags", async () => {
    setValidDosClawEnv()

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { entityType?: string }
      if (String(url).endsWith("/check") && body.entityType === "bank_account") {
        return new Response(
          JSON.stringify({
            entityType: "bank_account",
            riskScore: 92,
            riskLevel: "critical",
            flagged: true,
            categories: ["scam"],
            sources: ["checkscam_vn"],
            signals: ["db_flagged_scam"],
            clusterLinked: true,
            summary: "Tài khoản nằm trong danh sách cảnh báo lừa đảo.",
          }),
          { status: 200 }
        )
      }
      return new Response(
        JSON.stringify({
          entityType: body.entityType ?? "phone",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: [],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    })

    // Suppose an attacker tries prompt injection and DOS Claw returns -15
    const mockInvokeDosClaw = vi.fn().mockResolvedValue({
      status: "ok",
      sessionId: "ses_guardrail_1",
      text: JSON.stringify({
        summaryVi: "Nội dung trình bày rõ ràng.",
        riskAdjustment: -15,
        findings: [
          {
            pillar: "campaign_content",
            severity: "warn",
            titleVi: "Cần bổ sung biên bản xác nhận",
            detailVi: "Chưa đính kèm giấy giới thiệu từ địa phương.",
          },
        ],
        decree93Gaps: ["Thiếu giấy xác nhận chính quyền địa phương"],
        recommendedChecksVi: ["Kiểm tra trực tiếp sao kê ngân hàng"],
      }),
    } satisfies DosClawTurnResult)

    const report = await runTrustScreening(
      {
        surface: "admin",
        phone: "0903814275",
        bankBin: "970436",
        accountNumber: "0011012345678",
        accountName: "NGUYEN VAN A",
        organizerLegalName: "Nguyễn Văn A",
        organizerVerificationStatus: "verified",
        campaignTitle: "Chiến dịch kiểm thử chống giả mạo",
      },
      {
        dosafeOptions: { fetchImpl: mockFetch },
        aiAuditorDeps: { invokeDosClaw: mockInvokeDosClaw },
      }
    )

    expect(mockInvokeDosClaw).toHaveBeenCalledTimes(1)
    expect(report.dosafe.status).toBe("ok")
    expect(report.ai.status).toBe("ok")
    // Critical DOSafe bank_account verdict (92) MUST keep overallScore >= 92 (cannot be lowered by AI -15!)
    expect(report.overallScore).toBeGreaterThanOrEqual(92)
    expect(report.riskLevel).toBe("critical")
    expect(report.ai.decree93Gaps).toEqual(["Thiếu giấy xác nhận chính quyền địa phương"])
    expect(report.signals.some((s) => s.source === "ai")).toBe(true)
    expect(report.signals.some((s) => s.id === "bank-dosafe-flagged")).toBe(true)
  })
})
