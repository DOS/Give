import { generateKeyPairSync } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SCREENING_DEMO_PRESETS, SCREENING_DISCLAIMER_VI } from "@/lib/ai-screening/types"

import type { DosClawTurnResult } from "./dosclaw-client"
import {
  DOSAFE_MAX_CALLS_PER_SCREENING,
  isExplicitOrganizationEntityName,
  isScreenableFreeTextOrgName,
  runTrustScreening,
} from "./screening-engine"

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

  it("filters out short or single-token acronym free-text org names via isScreenableFreeTextOrgName (DOS/Give#1009)", () => {
    expect(isScreenableFreeTextOrgName(undefined)).toBe(false)
    expect(isScreenableFreeTextOrgName("")).toBe(false)
    expect(isScreenableFreeTextOrgName("   ")).toBe(false)
    expect(isScreenableFreeTextOrgName("DOS")).toBe(false)
    expect(isScreenableFreeTextOrgName("ABC")).toBe(false)
    expect(isScreenableFreeTextOrgName("D.O.S.")).toBe(false)
    expect(isScreenableFreeTextOrgName("A B C")).toBe(false)
    expect(isScreenableFreeTextOrgName("Quỹ A")).toBe(false)
    expect(isScreenableFreeTextOrgName("UNICEF")).toBe(false)
    expect(isScreenableFreeTextOrgName("GiveVN")).toBe(false)
    expect(isScreenableFreeTextOrgName("123456")).toBe(false)
    expect(isScreenableFreeTextOrgName("123 456")).toBe(false)

    expect(isScreenableFreeTextOrgName("Công ty TNHH DOS")).toBe(true)
    expect(isScreenableFreeTextOrgName("Quỹ Từ thiện XYZ")).toBe(true)
    expect(isScreenableFreeTextOrgName("Quỹ Ánh Sáng")).toBe(true)
    expect(isScreenableFreeTextOrgName("Vietcombank")).toBe(true)
  })

  it("skips noisy short organization lookups like 'DOS' while still screening specific org names (DOS/Give#1009)", async () => {
    const calledEntities: Array<{ entityType?: string; entityId?: string }> = []
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as { entityType?: string; entityId?: string }
      calledEntities.push(payload)
      return new Response(
        JSON.stringify({
          entityType: payload.entityType ?? "organization",
          entityId: payload.entityId ?? "",
          riskScore: 15,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    })

    // 1. Short acronym "DOS" alone -> zero DOSafe organization calls
    const shortReport = await runTrustScreening(
      {
        surface: "admin",
        organizerName: "DOS",
        organizerKind: "organization",
        organizerVerificationStatus: "unverified",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toHaveLength(0)
    expect(shortReport.dosafe.status).toBe("skipped")
    expect(shortReport.dosafe.verdicts).toHaveLength(0)

    // 2. Short legal name "DOS" + specific display name "Công ty TNHH DOS" -> screens specific name
    const fallbackReport = await runTrustScreening(
      {
        surface: "admin",
        organizerLegalName: "DOS",
        organizerName: "Công ty TNHH DOS",
        organizerKind: "organization",
        organizerVerificationStatus: "unverified",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toEqual([{ entityType: "organization", entityId: "Công ty TNHH DOS", skipWebSearch: false }])
    expect(fallbackReport.dosafe.status).toBe("ok")
    expect(fallbackReport.dosafe.verdicts).toHaveLength(1)

    // 3. Specific legal name "Quỹ Từ thiện XYZ" -> screened normally when verified organization
    calledEntities.length = 0
    await runTrustScreening(
      {
        surface: "admin",
        organizerLegalName: "Quỹ Từ thiện XYZ",
        organizerKind: "organization",
        organizerVerificationStatus: "verified",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toEqual([{ entityType: "organization", entityId: "Quỹ Từ thiện XYZ", skipWebSearch: false }])
  })

  it("never sends individual or unknown-kind organizer names to DOSafe organization endpoint and preserves URL slots (Decree 13, DOS/Give#1022)", async () => {
    const requests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      requests.push({ endpoint, body })
      return new Response(
        JSON.stringify({
          entityType: typeof body.entityType === "string" ? body.entityType : "url",
          entityId: typeof body.entityId === "string" ? body.entityId : String(body.url ?? ""),
          riskScore: 10,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    })

    // 1. Individual organizer with personal legal name + display name only -> zero DOSafe calls
    const individualOnlyReport = await runTrustScreening(
      {
        surface: "organizer",
        organizerKind: "individual",
        organizerVerificationStatus: "verified",
        organizerLegalName: "Trần Thị Minh Hoa",
        organizerName: "Nhóm Thiện Nguyện Minh Hoa",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(requests).toHaveLength(0)
    expect(individualOnlyReport.dosafe.status).toBe("skipped")
    expect(individualOnlyReport.dosafe.verdicts).toHaveLength(0)

    // 2. Individual organizer with phone + bank + social + 2 external URLs ->
    //    zero "organization" calls and the freed 5th slot goes to the 2nd external URL
    const individualWithUrlsReport = await runTrustScreening(
      {
        surface: "admin",
        phone: "0903814275",
        bankBin: "970436",
        accountNumber: "0011012345678",
        socialUrl: "https://facebook.com/minhhoa.charity",
        organizerKind: "individual",
        organizerVerificationStatus: "verified",
        organizerLegalName: "Trần Thị Minh Hoa",
        organizerName: "Nhóm Thiện Nguyện Minh Hoa",
        campaignStory: "Xem sao kê tại https://one.example.org/saoke và https://two.example.org/hoadon",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(requests).toHaveLength(DOSAFE_MAX_CALLS_PER_SCREENING)
    expect(requests.some((req) => req.body.entityType === "organization")).toBe(false)
    expect(JSON.stringify(requests)).not.toContain("Trần Thị Minh Hoa")
    expect(requests.filter((req) => req.endpoint.endsWith("/url-check")).map((req) => req.body.url)).toEqual([
      "https://one.example.org/saoke",
      "https://two.example.org/hoadon",
    ])
    expect(individualWithUrlsReport.dosafe.status).toBe("ok")

    // 3. Unknown / undefined organizerKind (even if verified) -> zero "organization" calls
    requests.length = 0
    const unknownKindReport = await runTrustScreening(
      {
        surface: "admin",
        organizerKind: undefined,
        organizerVerificationStatus: "verified",
        organizerLegalName: "Trần Thị Minh Hoa",
        organizerName: "Quỹ Ánh Sáng",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(requests).toHaveLength(0)
    expect(unknownKindReport.dosafe.status).toBe("skipped")
  })

  it("gates organization DOSafe legal-name fallback on verified status and prefers public display name (Decree 13, DOS/Give#1022)", async () => {
    const calledEntities: Array<{ entityType?: string; entityId?: string; skipWebSearch?: boolean }> = []
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        entityType?: string
        entityId?: string
        skipWebSearch?: boolean
      }
      calledEntities.push(payload)
      return new Response(
        JSON.stringify({
          entityType: payload.entityType ?? "organization",
          entityId: payload.entityId ?? "",
          riskScore: 12,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    })

    // 1. Unverified organization with screenable public display name -> screens organizerName
    await runTrustScreening(
      {
        surface: "admin",
        organizerKind: "organization",
        organizerVerificationStatus: "unverified",
        organizerName: "Công ty TNHH DOS",
        organizerLegalName: "Tên Pháp Lý Chưa Xác Minh",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toEqual([{ entityType: "organization", entityId: "Công ty TNHH DOS", skipWebSearch: false }])

    // 2. Unverified organization with ONLY screenable legal name (no screenable public name) -> zero calls
    calledEntities.length = 0
    const unverifiedLegalOnly = await runTrustScreening(
      {
        surface: "admin",
        organizerKind: "organization",
        organizerVerificationStatus: "unverified",
        organizerName: "DOS",
        organizerLegalName: "Tên Pháp Lý Chưa Xác Minh",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toHaveLength(0)
    expect(unverifiedLegalOnly.dosafe.status).toBe("skipped")

    // 3. Verified organization with legal name only -> falls back to organizerLegalName
    calledEntities.length = 0
    await runTrustScreening(
      {
        surface: "admin",
        organizerKind: "organization",
        organizerVerificationStatus: "verified",
        organizerLegalName: "Quỹ Từ thiện XYZ",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toEqual([{ entityType: "organization", entityId: "Quỹ Từ thiện XYZ", skipWebSearch: false }])

    // 4. Verified organization with BOTH screenable public name and legal name -> prefers public organizerName
    calledEntities.length = 0
    await runTrustScreening(
      {
        surface: "admin",
        organizerKind: "organization",
        organizerVerificationStatus: "verified",
        organizerName: "Quỹ Ánh Sáng",
        organizerLegalName: "Quỹ Từ thiện XYZ",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toEqual([{ entityType: "organization", entityId: "Quỹ Ánh Sáng", skipWebSearch: false }])
  })

  it("matches explicit Vietnamese and English legal-organization names while rejecting personal names via isExplicitOrganizationEntityName (DOS/Give#1043)", () => {
    // Explicit Vietnamese & English legal-organization names -> true
    expect(isExplicitOrganizationEntityName("Quỹ Từ thiện XYZ")).toBe(true)
    expect(isExplicitOrganizationEntityName("Quy Tu Thien XYZ")).toBe(true)
    expect(isExplicitOrganizationEntityName("Công ty TNHH DOS")).toBe(true)
    expect(isExplicitOrganizationEntityName("Cty CP Ánh Sáng")).toBe(true)
    expect(isExplicitOrganizationEntityName("Tổ chức Từ thiện Hoa Sen")).toBe(true)
    expect(isExplicitOrganizationEntityName("Hội Chữ thập đỏ Việt Nam")).toBe(true)
    expect(isExplicitOrganizationEntityName("Hiệp hội Doanh nghiệp TP.HCM")).toBe(true)
    expect(isExplicitOrganizationEntityName("Trung tâm Bảo trợ xã hội")).toBe(true)
    expect(isExplicitOrganizationEntityName("Tập đoàn Ánh Dương")).toBe(true)
    expect(isExplicitOrganizationEntityName("Doanh nghiệp xã hội Minh Bạch")).toBe(true)
    expect(isExplicitOrganizationEntityName("Bệnh viện Nhi Trung ương")).toBe(true)
    expect(isExplicitOrganizationEntityName("Trường Tiểu học Mường Tè")).toBe(true)
    expect(isExplicitOrganizationEntityName("Truong Tieu hoc Muong Te")).toBe(true)
    expect(isExplicitOrganizationEntityName("Hợp tác xã Nông nghiệp Xanh")).toBe(true)
    expect(isExplicitOrganizationEntityName("HTX Nông nghiệp Xanh")).toBe(true)
    expect(isExplicitOrganizationEntityName("Bright Future Foundation")).toBe(true)
    expect(isExplicitOrganizationEntityName("Vietnam Charity Association")).toBe(true)
    expect(isExplicitOrganizationEntityName("Hope Charity Vietnam")).toBe(true)
    expect(isExplicitOrganizationEntityName("Care NGO Vietnam")).toBe(true)
    expect(isExplicitOrganizationEntityName("Give Org Vietnam")).toBe(true)

    // Personal names (including ALL-CAPS bank/CCCD formats and Vietnamese surname/given-name lookalikes),
    // emails, domain literals, and informal/ambiguous strings -> false
    expect(isExplicitOrganizationEntityName("Trần Thị Minh Hoa")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Văn An")).toBe(false)
    expect(isExplicitOrganizationEntityName("Ngô Văn Minh")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGÔ THỊ LAN")).toBe(false)
    expect(isExplicitOrganizationEntityName("Ngo Van Minh")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGO VAN MINH")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGO THI LAN")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGUYEN NGO MINH TUAN")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyen Ngo Minh Tuan")).toBe(false)
    expect(isExplicitOrganizationEntityName("Tran Van Ngo")).toBe(false)
    expect(isExplicitOrganizationEntityName("ngo minh tuan")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Trung Tâm")).toBe(false)
    expect(isExplicitOrganizationEntityName("Trần Trung Tâm")).toBe(false)
    expect(isExplicitOrganizationEntityName("Cô Phan Thị Hoa")).toBe(false)
    expect(isExplicitOrganizationEntityName("Cô Phấn Nguyễn")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Công Tý")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Chí Hội")).toBe(false)
    expect(isExplicitOrganizationEntityName("Tô Chúc Linh")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Tô Chúc")).toBe(false)
    expect(isExplicitOrganizationEntityName("Tống Hội")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Văn Hội")).toBe(false)
    expect(isExplicitOrganizationEntityName("Trần Thị Hội")).toBe(false)
    expect(isExplicitOrganizationEntityName("Hội Nguyễn")).toBe(false)
    expect(isExplicitOrganizationEntityName("Hoi Nguyen")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Văn Trường")).toBe(false)
    expect(isExplicitOrganizationEntityName("Trường Giang")).toBe(false)
    expect(isExplicitOrganizationEntityName("Trường Sơn")).toBe(false)
    expect(isExplicitOrganizationEntityName("Trương Thị Minh Hoa")).toBe(false)
    expect(isExplicitOrganizationEntityName("Truong Thi Minh Hoa")).toBe(false)
    expect(isExplicitOrganizationEntityName("Truong Quoc Bao")).toBe(false)
    expect(isExplicitOrganizationEntityName("Truong Trung Hieu")).toBe(false)
    expect(isExplicitOrganizationEntityName("Truong Cao Minh")).toBe(false)
    expect(isExplicitOrganizationEntityName("Truong Dai Nghia")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Văn Quý")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyen Van Quy")).toBe(false)
    expect(isExplicitOrganizationEntityName("Quy Nguyen")).toBe(false)
    expect(isExplicitOrganizationEntityName("QUY TRAN")).toBe(false)
    expect(isExplicitOrganizationEntityName("Quy Minh Anh")).toBe(false)
    expect(isExplicitOrganizationEntityName("nguyenvanan@example.org")).toBe(false)
    expect(isExplicitOrganizationEntityName("nguyenvanan.org")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nhóm Thiện Nguyện Minh Hoa")).toBe(false)
    expect(isExplicitOrganizationEntityName("DOS")).toBe(false)
    expect(isExplicitOrganizationEntityName("")).toBe(false)
    expect(isExplicitOrganizationEntityName(undefined)).toBe(false)
  })

  it("guards standalone uppercase NGO and unaccented Tong Hoi against Vietnamese personal names (DOS/Give#1048)", () => {
    // Legitimate organization names must still match
    expect(isExplicitOrganizationEntityName("NGO Save the Children")).toBe(true)
    expect(isExplicitOrganizationEntityName("Tổ chức NGO Ánh Sáng")).toBe(true)
    expect(isExplicitOrganizationEntityName("Care NGO Vietnam")).toBe(true)
    expect(isExplicitOrganizationEntityName("NGO Vận động Chính sách")).toBe(true)
    expect(isExplicitOrganizationEntityName("Tong Hoi Y Hoc Viet Nam")).toBe(true)
    expect(isExplicitOrganizationEntityName("Tổng hội Y học Việt Nam")).toBe(true)

    // Vietnamese personal names with uppercase NGO (middle-name markers, trailing given-name,
    // or 3-token surname-first passport style) -> false
    expect(isExplicitOrganizationEntityName("Trần Văn NGO")).toBe(false)
    expect(isExplicitOrganizationEntityName("Trần Văn NGO".normalize("NFD"))).toBe(false)
    expect(isExplicitOrganizationEntityName("Tran Van NGO")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Thị NGO")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyen Thi NGO")).toBe(false)
    expect(isExplicitOrganizationEntityName("Trần Minh NGO")).toBe(false)
    expect(isExplicitOrganizationEntityName("Nguyễn Anh Tuấn NGO")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGO Văn Minh")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGO Thị Lan")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGO Van Minh")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGO Thi Lan")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGO Minh Anh")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGO Quang Huy")).toBe(false)
    expect(isExplicitOrganizationEntityName("NGO Minh")).toBe(false)
    expect(isExplicitOrganizationEntityName("Trần NGO")).toBe(false)

    // Unaccented 3-token personal names starting with "Tong Hoi" -> false
    expect(isExplicitOrganizationEntityName("Tong Hoi Anh")).toBe(false)
    expect(isExplicitOrganizationEntityName("Tong Hoi")).toBe(false)
    expect(isExplicitOrganizationEntityName("Tống Hội Anh")).toBe(false)
  })

  it("restores ad-hoc DOSafe organization lookups ONLY for explicit user-input org names while blocking personal names and DB individuals (Decree 13, DOS/Give#1043)", async () => {
    const calledEntities: Array<{ entityType?: string; entityId?: string }> = []
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as { entityType?: string; entityId?: string }
      calledEntities.push(payload)
      return new Response(
        JSON.stringify({
          entityType: payload.entityType ?? "organization",
          entityId: payload.entityId ?? "",
          riskScore: 10,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    })

    // 1. Manual public check with explicit org name "Quỹ Từ thiện XYZ" -> screened on DOSafe
    await runTrustScreening(
      {
        surface: "public",
        organizerName: "Quỹ Từ thiện XYZ",
        organizerNameSource: "user_input",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toEqual([{ entityType: "organization", entityId: "Quỹ Từ thiện XYZ", skipWebSearch: false }])

    // 2. Ad-hoc admin lookup with explicit org name "Công ty TNHH DOS" -> screened on DOSafe
    calledEntities.length = 0
    await runTrustScreening(
      {
        surface: "admin",
        organizerName: "Công ty TNHH DOS",
        organizerLegalName: "Công ty TNHH DOS",
        organizerNameSource: "user_input",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toEqual([{ entityType: "organization", entityId: "Công ty TNHH DOS", skipWebSearch: false }])

    // 3. Manual/ad-hoc personal full name "Trần Thị Minh Hoa" -> NEVER sent to DOSafe
    calledEntities.length = 0
    const personalReport = await runTrustScreening(
      {
        surface: "public",
        organizerName: "Trần Thị Minh Hoa",
        organizerNameSource: "user_input",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toHaveLength(0)
    expect(personalReport.dosafe.status).toBe("skipped")

    // 4. Short org keyword "Quỹ A" (fails isScreenableFreeTextOrgName) -> NEVER sent to DOSafe
    calledEntities.length = 0
    await runTrustScreening(
      {
        surface: "public",
        organizerName: "Quỹ A",
        organizerNameSource: "user_input",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toHaveLength(0)

    // 5. DB-backed individual organizer (even if name contains org keyword or source is overridden) -> NEVER sent
    calledEntities.length = 0
    await runTrustScreening(
      {
        surface: "admin",
        organizerKind: "individual",
        organizerNameSource: "database",
        organizerName: "Quỹ Từ thiện XYZ",
        organizerLegalName: "Trần Thị Minh Hoa",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toHaveLength(0)

    // 6. DB-backed unknown organizerKind with explicit org name -> NEVER sent (only user_input allowed without organizerKind)
    calledEntities.length = 0
    await runTrustScreening(
      {
        surface: "admin",
        organizerNameSource: "database",
        organizerName: "Quỹ Từ thiện XYZ",
        organizerLegalName: "Trần Thị Minh Hoa",
      },
      { dosafeOptions: { fetchImpl: mockFetch }, skipAiAudit: true }
    )
    expect(calledEntities).toHaveLength(0)
  })
})
