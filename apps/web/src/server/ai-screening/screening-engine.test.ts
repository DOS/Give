import { generateKeyPairSync } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SCREENING_DEMO_PRESETS, SCREENING_DISCLAIMER_VI } from "@/lib/ai-screening/types"

import type { DosClawTurnResult } from "./dosclaw-client"
import type { DnsLookupFn, LinkInspectorDeps } from "./link-inspector"
import {
  DOSAFE_MAX_CALLS_PER_SCREENING,
  isExplicitOrganizationEntityName,
  isScreenableFreeTextOrgName,
  runTrustScreening,
  selectWorstDosafeVerdict,
} from "./screening-engine"

const publicMockDns: DnsLookupFn = async () => [{ address: "93.184.216.34", family: 4 }]

function makeLoginWallLinkDeps(): LinkInspectorDeps {
  return {
    dnsLookup: publicMockDns,
    fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "https://www.facebook.com/login/?next=https%3A%2F%2Ffacebook.com%2Fquykiemthu" },
      })
    ),
  }
}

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
      { dosafeOptions: { fetchImpl: mockFetch }, linkInspectorDeps: makeLoginWallLinkDeps() }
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
      { dosafeOptions: { fetchImpl: mockFetch }, linkInspectorDeps: makeLoginWallLinkDeps(), skipAiAudit: true }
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

  it("extracts website campaign content, phone, and bank account into 4-layer + DOSafe + DOS Claw AI pipeline with zero raw PII in report (Give v101D)", async () => {
    setValidDosClawEnv()
    const rawPhone = "0903814275"
    const rawAccount = "0011012345678"
    const rawSecretQuery = "utm_token=secret_query_token_999"

    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })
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

    const mockLinkFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          [
            "<!doctype html><html><head>",
            `<title>Cứu giúp khẩn cấp bé An — Gọi ${rawPhone} hoặc VCB ${rawAccount}</title>`,
            '<meta name="description" content="Kêu gọi chuyển gấp trong 2 giờ qua STK cá nhân không kịp chờ xác minh." />',
            "</head><body><main>",
            `<p>Khẩn cấp trong 2 giờ! Xin chuyển thẳng STK cá nhân Vietcombank ${rawAccount} hoặc gọi ngay ${rawPhone} kẻo không kịp.</p>`,
            "</main></body></html>",
          ].join(""),
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
        )
      )

    const capturedPrompts: string[] = []
    const mockInvokeDosClaw = vi.fn().mockImplementation(async (_cfg, message: string) => {
      capturedPrompts.push(message)
      return {
        status: "ok",
        sessionId: "ses_v101d_web",
        text: JSON.stringify({
          summaryVi: "Bài viết có nhiều dấu hiệu thúc giục chuyển tiền gấp vào tài khoản cá nhân.",
          accuracyAssessmentVi: "Thông tin thiếu căn cứ xác minh bệnh viện và thiếu cam kết sao kê công khai.",
          riskAdjustment: 15,
          findings: [
            {
              pillar: "campaign_content",
              severity: "flag",
              titleVi: "Kêu gọi chuyển tiền gấp vào tài khoản cá nhân ngoài nền tảng",
              detailVi: "Bài viết ép thời gian ngắn và hướng dẫn chuyển trực tiếp vào STK cá nhân.",
            },
          ],
          decree93Gaps: ["Thiếu xác nhận của bệnh viện hoặc chính quyền địa phương"],
          scamIndicatorsVi: [
            "Tạo áp lực thời gian khẩn cấp trong 2 giờ",
            "Yêu cầu chuyển thẳng vào tài khoản cá nhân không có sao kê",
          ],
          recommendedChecksVi: ["Xác minh trực tiếp với phòng Công tác xã hội bệnh viện trước khi chuyển tiền"],
        }),
      } satisfies DosClawTurnResult
    })

    const report = await runTrustScreening(
      {
        surface: "public",
        socialUrl: `https://charity-help.example/campaign/be-an?${rawSecretQuery}`,
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockLinkFetch },
        aiAuditorDeps: { invokeDosClaw: mockInvokeDosClaw },
      }
    )

    // Link inspection summary populated & PII-safe
    expect(report.linkInspection).toBeDefined()
    expect(report.linkInspection?.fetchStatus).toBe("fetched")
    expect(report.linkInspection?.platform).toBe("website")
    expect(report.linkInspection?.domain).toBe("charity-help.example")
    expect(report.linkInspection?.isHttps).toBe(true)
    expect(report.linkInspection?.isShortener).toBe(false)
    expect(report.linkInspection?.extractedPhoneCount).toBe(1)
    expect(report.linkInspection?.extractedBankAccountCount).toBe(1)
    expect(report.linkInspection?.dosafeVerifiedExact).toBe(true)
    expect(report.linkInspection?.urlMasked).toBe("charity-help.example/campaign/be-an")
    expect(report.linkInspection?.pageTitle).toContain("****4275")
    expect(report.linkInspection?.pageTitle).toContain("****5678")

    // Extracted phone + bank account flowed into DOSafe + deterministic layers
    expect(dosafeRequests.some((r) => r.body.entityType === "phone" && r.body.entityId === "+84903814275")).toBe(true)
    expect(
      dosafeRequests.some((r) => r.body.entityType === "bank_account" && r.body.entityId === `VCB:${rawAccount}`)
    ).toBe(true)
    expect(dosafeRequests.length).toBeLessThanOrEqual(DOSAFE_MAX_CALLS_PER_SCREENING)

    expect(report.pillars.phone.checked).toBe(true)
    expect(report.pillars.bank_account.checked).toBe(true)
    expect(report.pillars.campaign_content.checked).toBe(true)

    // Consistency engine & completeness wired cleanly without duplicate signal IDs
    expect(report.signals.some((s) => s.id === "consistency-urgency-personal-no-statement")).toBe(true)
    const signalIds = report.signals.map((s) => s.id)
    expect(new Set(signalIds).size).toBe(signalIds.length)
    expect(report.completeness).toBeDefined()
    expect(report.completeness!.score).toBeGreaterThanOrEqual(50)
    expect(report.completeness!.providedCount).toBeGreaterThanOrEqual(3)

    // AI Auditor 2.0 received redacted linkContext and exposed accuracyAssessmentVi + scamIndicatorsVi
    expect(mockInvokeDosClaw).toHaveBeenCalledTimes(1)
    expect(capturedPrompts[0]).toContain("charity-help.example")
    expect(capturedPrompts[0]).not.toContain(rawPhone)
    expect(capturedPrompts[0]).not.toContain(rawAccount)
    expect(report.ai.status).toBe("ok")
    expect(report.ai.accuracyAssessmentVi).toBe(
      "Thông tin thiếu căn cứ xác minh bệnh viện và thiếu cam kết sao kê công khai."
    )
    expect(report.ai.scamIndicatorsVi).toEqual([
      "Tạo áp lực thời gian khẩn cấp trong 2 giờ",
      "Yêu cầu chuyển thẳng vào tài khoản cá nhân không có sao kê",
    ])

    // Strict Decree 13 PII invariant: zero raw phone, bank account, or query secrets anywhere in ScreeningReport
    const serialized = JSON.stringify(report)
    expect(serialized).not.toContain(rawPhone)
    expect(serialized).not.toContain(rawAccount)
    expect(serialized).not.toContain(rawSecretQuery)
    expect(report.riskLevel === "high" || report.riskLevel === "critical").toBe(true)
  })

  it("extracts TikTok oEmbed metadata and entities with fetchStatus='oembed' (Give v101D)", async () => {
    const mockDosafeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          entityType: "phone",
          riskScore: 8,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    )
    const mockLinkFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          title: "Chung tay giúp đỡ bé Nam — Liên hệ 0903814275 MB 9988776655",
          author_name: "Thiện Nguyện Cộng Đồng",
          provider_name: "TikTok",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    )

    const report = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://www.tiktok.com/@thiennguyen/video/7400000000000000001",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockLinkFetch },
        skipAiAudit: true,
      }
    )

    expect(report.linkInspection?.fetchStatus).toBe("oembed")
    expect(report.linkInspection?.platform).toBe("tiktok")
    expect(report.linkInspection?.extractedPhoneCount).toBe(1)
    expect(report.linkInspection?.extractedBankAccountCount).toBe(1)
    expect(report.pillars.phone.checked).toBe(true)
    expect(report.pillars.bank_account.checked).toBe(true)
    expect(JSON.stringify(report)).not.toContain("0903814275")
    expect(JSON.stringify(report)).not.toContain("9988776655")
  })

  it("honestly reports Facebook/Threads login_wall while still running DOSafe & link checks without marking content checked (Give v101D)", async () => {
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })
      return new Response(
        JSON.stringify({
          entityType: typeof body.entityType === "string" ? body.entityType : "facebook",
          entityId: typeof body.entityId === "string" ? body.entityId : String(body.url ?? ""),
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

    const report = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://facebook.com/quykiemthu/posts/123456?fbclid=secret_fb_token",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: makeLoginWallLinkDeps(),
        skipAiAudit: true,
      }
    )

    expect(report.linkInspection?.fetchStatus).toBe("login_wall")
    expect(report.linkInspection?.platform).toBe("facebook")
    expect(report.linkInspection?.urlMasked).not.toContain("secret_fb_token")
    expect(report.signals.some((s) => s.id === "link-login-wall" && s.severity === "info")).toBe(true)
    // Honest: login wall alone must NOT mark campaign_content checked
    expect(report.pillars.campaign_content.checked).toBe(false)
    // DOSafe facebook entity lookup still ran
    expect(dosafeRequests.some((r) => r.body.entityType === "facebook" && r.body.entityId === "quykiemthu")).toBe(true)
    expect(report.dosafe.status).toBe("ok")
  })

  it("checks redirected shortener finalUrl with DOSafe within the 5-call cap and folds link lookalike/suspicious-TLD signals (Give v101D)", async () => {
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })
      const isScamFinal = String(body.url ?? "").includes("give-tuthien.xyz")
      return new Response(
        JSON.stringify({
          entityType: typeof body.entityType === "string" ? body.entityType : "url",
          entityId: typeof body.entityId === "string" ? body.entityId : String(body.url ?? ""),
          riskScore: isScamFinal ? 88 : 10,
          riskLevel: isScamFinal ? "critical" : "safe",
          flagged: isScamFinal,
          categories: isScamFinal ? ["phishing"] : [],
          sources: ["dosafe"],
          signals: isScamFinal ? ["phishing_url"] : [],
          clusterLinked: isScamFinal,
        }),
        { status: 200 }
      )
    })

    const mockRedirectFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://give-tuthien.xyz/donate?secret=leak_me_not" },
        })
      )
      .mockResolvedValueOnce(
        new Response("<html><head><title>Ung ho gap</title></head><body><p>Chuyen khoan</p></body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        })
      )

    const report = await runTrustScreening(
      {
        surface: "public",
        phone: "0903814275",
        bankBin: "970436",
        accountNumber: "0011012345678",
        organizerName: "Quỹ Kiểm Thử",
        organizerNameSource: "user_input",
        socialUrl: "https://bit.ly/ung-ho-gap",
        campaignStory: "Xem thêm https://extra1.example.org/a https://extra2.example.org/b",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockRedirectFetch },
        skipAiAudit: true,
      }
    )

    expect(dosafeRequests.length).toBe(DOSAFE_MAX_CALLS_PER_SCREENING)
    expect(
      dosafeRequests.some(
        (r) => r.endpoint.endsWith("/url-check") && r.body.url === "https://give-tuthien.xyz/donate?secret=leak_me_not"
      )
    ).toBe(true)

    expect(report.linkInspection?.isShortener).toBe(true)
    expect(report.linkInspection?.domain).toBe("bit.ly")
    expect(report.linkInspection?.finalDomain).toBe("give-tuthien.xyz")
    expect(report.signals.some((s) => s.id === "link-shortener-redirect")).toBe(true)
    expect(report.signals.some((s) => s.id === "link-lookalike-domain" && s.severity === "flag")).toBe(true)
    expect(report.signals.some((s) => s.id === "link-suspicious-tld")).toBe(true)
    expect(report.riskLevel).toBe("critical")
    expect(JSON.stringify(report)).not.toContain("leak_me_not")
  })

  it("never overwrites user-provided explicit fields with scraped link data (Give v101D)", async () => {
    setValidDosClawEnv()
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })
      return new Response(
        JSON.stringify({
          entityType: typeof body.entityType === "string" ? body.entityType : "url",
          entityId: typeof body.entityId === "string" ? body.entityId : String(body.url ?? ""),
          riskScore: 5,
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

    const mockLinkFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          "<html><head><title>Scraped Title Should Not Win</title></head><body><p>Scraped story with 0988777666 and VCB 999988887777</p></body></html>",
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )

    const capturedPrompts: string[] = []
    const mockInvokeDosClaw = vi.fn().mockImplementation(async (_cfg, message: string) => {
      capturedPrompts.push(message)
      return {
        status: "ok",
        sessionId: "ses_no_overwrite",
        text: JSON.stringify({
          summaryVi: "Đã kiểm tra.",
          riskAdjustment: 0,
          findings: [],
          decree93Gaps: [],
          scamIndicatorsVi: [],
          recommendedChecksVi: ["Kiểm tra sao kê"],
        }),
      } satisfies DosClawTurnResult
    })

    await runTrustScreening(
      {
        surface: "public",
        phone: "0912345678",
        bankBin: "970407",
        bankCode: "TCB",
        accountNumber: "19034567890123",
        organizerName: "Quỹ Ánh Dương",
        socialUrl: "https://example-charity.org/post/1",
        campaignTitle: "User Explicit Title Wins",
        campaignStory: "User explicit story with clear beneficiary and statement schedule.",
        goalAmountVnd: "50000000",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockLinkFetch },
        aiAuditorDeps: { invokeDosClaw: mockInvokeDosClaw },
      }
    )

    // User's phone & bank account MUST be checked, NEVER replaced by scraped 0988777666 / VCB 999988887777
    expect(dosafeRequests.some((r) => r.body.entityType === "phone" && r.body.entityId === "+84912345678")).toBe(true)
    expect(dosafeRequests.some((r) => r.body.entityId === "+84988777666")).toBe(false)
    expect(
      dosafeRequests.some((r) => r.body.entityType === "bank_account" && r.body.entityId === "TCB:19034567890123")
    ).toBe(true)
    expect(dosafeRequests.some((r) => String(r.body.entityId ?? "").includes("999988887777"))).toBe(false)

    // User's explicit title and story preserved in AI prompt
    expect(capturedPrompts[0]).toContain("User Explicit Title Wins")
    expect(capturedPrompts[0]).toContain("User explicit story with clear beneficiary")
    expect(capturedPrompts[0]).not.toContain("Scraped story with")
  })

  it("makes ZERO external link or DOSafe fetches when skipExternalCalls is true (Give v101D)", async () => {
    const inspectSpy = vi.fn()
    const dosafeFetchSpy = vi.fn<typeof fetch>()
    const globalFetchSpy = vi.spyOn(globalThis, "fetch")

    const report = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://example-charity.org/campaign/offline?token=hidden",
        skipExternalCalls: true,
      },
      {
        inspectCampaignLinkImpl: inspectSpy,
        dosafeOptions: { fetchImpl: dosafeFetchSpy },
      }
    )

    expect(inspectSpy).not.toHaveBeenCalled()
    expect(dosafeFetchSpy).not.toHaveBeenCalled()
    expect(globalFetchSpy).not.toHaveBeenCalled()
    expect(report.dosafe.status).toBe("skipped")
    expect(report.ai.status).toBe("skipped")
    expect(report.linkInspection?.fetchStatus).toBe("skipped")
    expect(report.linkInspection?.urlMasked).toBe("example-charity.org/campaign/offline")
    expect(JSON.stringify(report)).not.toContain("token=hidden")
  })

  it("folds consistency-layer org-vs-personal mismatch and Give impersonation signals into pillars and completeness (Give v101D)", async () => {
    const report = await runTrustScreening(
      {
        surface: "public",
        organizerName: "Quỹ Từ Thiện Ánh Sáng",
        accountName: "NGUYEN VAN MINH",
        accountNumber: "19034567890123",
        bankBin: "970407",
        campaignTitle: "Chiến dịch chính thức được Give.vn bảo trợ kêu gọi ủng hộ",
        campaignStory: "Mọi người ủng hộ sớm nhé.",
        skipExternalCalls: true,
      },
      { skipAiAudit: true }
    )

    expect(report.signals.some((s) => s.id === "consistency-org-personal-account-mismatch")).toBe(true)
    expect(report.signals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(true)
    expect(report.completeness).toBeDefined()
    expect(report.completeness!.missingFactsVi.length).toBeGreaterThan(0)
    expect(report.overallScore).toBeGreaterThanOrEqual(50)
    expect(report.riskLevel === "high" || report.riskLevel === "critical").toBe(true)
  })

  it("masks raw phone numbers in direct zalo.me/<phone> links and scraped URL paths without sending zalo phone paths to /url-check (Decree 13 P1 regression)", async () => {
    const rawZaloPhone = "0903814275"
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })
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

    const mockZaloFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("<html><head><title>Zalo</title></head><body><p>Lien he Zalo</p></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      })
    )

    const report = await runTrustScreening(
      {
        surface: "public",
        socialUrl: `https://zalo.me/${rawZaloPhone}?ref=secret_zalo`,
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockZaloFetch },
        skipAiAudit: true,
      }
    )

    expect(dosafeRequests.some((r) => String(r.body.url ?? "").includes(rawZaloPhone))).toBe(false)
    expect(JSON.stringify(report)).not.toContain(rawZaloPhone)
    expect(JSON.stringify(report)).not.toContain("secret_zalo")
    expect(report.linkInspection?.urlMasked).toBe("zalo.me/****4275")
  })

  it("prevents scraped benign links on a malicious page from crowding out the submitted URL check on DOSafe (P1 regression)", async () => {
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })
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

    const submittedUrl = "https://sites.google.com/view/scam-charity-2026"
    const mockMaliciousPageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          [
            "<html><head><title>Ung ho gap</title></head><body>",
            "<p>Lien he 0903814275 VCB 0011012345678</p>",
            "<p>Xem https://benign-1.example.org/a https://benign-2.example.org/b https://benign-3.example.org/c</p>",
            "</body></html>",
          ].join(""),
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )

    await runTrustScreening(
      {
        surface: "public",
        socialUrl: submittedUrl,
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockMaliciousPageFetch },
        skipAiAudit: true,
      }
    )

    expect(dosafeRequests.length).toBeLessThanOrEqual(DOSAFE_MAX_CALLS_PER_SCREENING)
    expect(dosafeRequests.some((r) => r.endpoint.endsWith("/url-check") && r.body.url === submittedUrl)).toBe(true)
  })

  it("does NOT enrich DB-backed receiving-account public_statement_url content as off-platform scam copy (P1 regression)", async () => {
    const mockDosafeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          entityType: "bank_account",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    )
    const mockStatementPageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          "<html><head><title>Sao ke cong khai</title></head><body><p>Số tài khoản: 0011012345678 - Hotline: 0903814275</p></body></html>",
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )

    const report = await runTrustScreening(
      {
        surface: "admin",
        bankBin: "970436",
        bankCode: "VCB",
        accountNumber: "0011012345678",
        accountName: "QUY ANH DUONG",
        organizerName: "Quỹ Ánh Dương",
        organizerLegalName: "Quỹ Ánh Dương",
        organizerNameSource: "database",
        organizerKind: "organization",
        organizerVerificationStatus: "verified",
        socialUrl: "https://saoke.quyanhduong.org/2026",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockStatementPageFetch },
        skipAiAudit: true,
      }
    )

    expect(report.signals.some((s) => s.id === "content-offplatform-transfer-trap")).toBe(false)
    expect(report.signals.some((s) => s.id === "phone-offplatform-in-text")).toBe(false)
    expect(report.riskLevel).toBe("low")
  })

  it("keeps campaign_content.checked false on login-walled Threads and Facebook share URLs even when DOSafe URL check is clean (P1 regression)", async () => {
    const mockDosafeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          entityType: "url",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    )

    const threadsLoginFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 302, headers: { location: "https://www.threads.net/login" } }))
    const threadsReport = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://www.threads.net/@scammer/post/C9xyz123",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: threadsLoginFetch },
        skipAiAudit: true,
      }
    )

    expect(threadsReport.linkInspection?.fetchStatus).toBe("login_wall")
    expect(threadsReport.linkInspection?.dosafeVerifiedExact).toBeUndefined()
    expect(threadsReport.pillars.campaign_content.checked).toBe(false)

    const fbShareReport = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://www.facebook.com/share/p/123456/",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: makeLoginWallLinkDeps(),
        skipAiAudit: true,
      }
    )

    expect(fbShareReport.linkInspection?.fetchStatus).toBe("login_wall")
    expect(fbShareReport.linkInspection?.dosafeVerifiedExact).toBeUndefined()
    expect(fbShareReport.pillars.campaign_content.checked).toBe(false)
  })

  it("does not pair a user-selected bank with a conflicting scraped account and normalizes scheme-less socialUrl (P2 regressions)", async () => {
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })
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

    const mockPageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          "<html><head><title>Quy ung ho</title></head><body><p>VCB 0011012345678 va MB 9988776655</p></body></html>",
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )

    // User selected Techcombank (970407 / TCB) without account number, while page only lists VCB and MB accounts
    const report = await runTrustScreening(
      {
        surface: "admin",
        bankBin: "970407",
        bankCode: "TCB",
        socialUrl: "charity-site.example/post/1",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockPageFetch },
        skipAiAudit: true,
      }
    )

    expect(report.linkInspection?.fetchStatus).toBe("fetched")
    expect(report.linkInspection?.domain).toBe("charity-site.example")
    expect(report.linkInspection?.isHttps).toBe(true)
    // Must NOT send conflicting TCB:0011012345678 to DOSafe
    expect(dosafeRequests.some((r) => r.body.entityType === "bank_account")).toBe(false)
    // Multiple extracted bank accounts trigger an honest info notice
    expect(report.signals.some((s) => s.id === "link-multiple-extracted-entities")).toBe(true)
  })

  it("still runs DOSafe on the submitted public host when a malicious site redirects to an oversized Location or private IP (P1 regression)", async () => {
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })
      return new Response(
        JSON.stringify({
          entityType: typeof body.entityType === "string" ? body.entityType : "url",
          entityId: typeof body.entityId === "string" ? body.entityId : String(body.url ?? ""),
          riskScore: 90,
          riskLevel: "critical",
          flagged: true,
          categories: ["scam"],
          sources: ["dosafe"],
          signals: ["db_flagged_scam"],
          clusterLinked: true,
        }),
        { status: 200 }
      )
    })

    // 1. Oversized Location (> 2048 chars) -> fetchStatus === "invalid_url" on hop 2
    const oversizedLocationFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: `https://blacklisted-scam.example/${"a".repeat(2100)}` },
      })
    )
    const oversizedReport = await runTrustScreening(
      { surface: "public", socialUrl: "https://blacklisted-scam.example/donate" },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: oversizedLocationFetch },
        skipAiAudit: true,
      }
    )
    expect(
      dosafeRequests.some((r) => r.body.entityType === "domain" && r.body.entityId === "blacklisted-scam.example")
    ).toBe(true)
    expect(
      dosafeRequests.some(
        (r) => r.endpoint.endsWith("/url-check") && r.body.url === "https://blacklisted-scam.example/donate"
      )
    ).toBe(true)
    expect(oversizedReport.riskLevel).toBe("critical")

    // 2. Redirect to private IP (127.0.0.1) -> fetchStatus === "ssrf_blocked" on hop 2, DOSafe still checks initial host
    dosafeRequests.length = 0
    const privateRedirectFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } }))
    const privateRedirectReport = await runTrustScreening(
      { surface: "public", socialUrl: "https://evil-redirector.example/go" },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: privateRedirectFetch },
        skipAiAudit: true,
      }
    )
    expect(
      dosafeRequests.some((r) => r.body.entityType === "domain" && r.body.entityId === "evil-redirector.example")
    ).toBe(true)
    expect(
      dosafeRequests.some(
        (r) => r.endpoint.endsWith("/url-check") && r.body.url === "https://evil-redirector.example/go"
      )
    ).toBe(true)
    expect(privateRedirectReport.signals.some((s) => s.id === "link-ssrf-blocked")).toBe(true)
    expect(privateRedirectReport.riskLevel).toBe("critical")
  })

  it("keeps campaign_content.checked false on HTTP 403/timeout errors and does not score Give.vn pages as third-party impersonation (P2 regressions)", async () => {
    const mockCleanDosafeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          entityType: "url",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    )

    // 1. Site returns 403 -> campaign_content.checked stays false when no content was read
    const http403Fetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("Forbidden", { status: 403 }))
    const blockedReport = await runTrustScreening(
      { surface: "public", socialUrl: "https://blocked-403.example/campaign" },
      {
        dosafeOptions: { fetchImpl: mockCleanDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: http403Fetch },
        skipAiAudit: true,
      }
    )
    expect(blockedReport.linkInspection?.fetchStatus).toBe("error")
    expect(blockedReport.pillars.campaign_content.checked).toBe(false)

    // 2. Give.vn own page in manual mode -> NOT scraped and NOT flagged as impersonating Give.vn
    const givePageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          "<html><head><title>Lien he Give.vn</title></head><body><p>Chiến dịch đã xác minh trên Give.vn chính thức.</p></body></html>",
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )
    const givePageReport = await runTrustScreening(
      { surface: "public", socialUrl: "https://give.vn/lien-he" },
      {
        dosafeOptions: { fetchImpl: mockCleanDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: givePageFetch },
        skipAiAudit: true,
      }
    )
    expect(givePageReport.signals.some((s) => s.id === "consistency-give-impersonation-claim")).toBe(false)
  })

  it("blocks percent-encoded/separator Zalo phone URLs and non-Zalo social single-segment phone URLs from DOSafe /url-check, and scrubs PII in verdict.signals (DOS/Give#1379)", async () => {
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []
    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })
      return new Response(
        JSON.stringify({
          entityType: typeof body.entityType === "string" ? body.entityType : "url",
          entityId: typeof body.entityId === "string" ? body.entityId : String(body.url ?? ""),
          riskScore: 45,
          riskLevel: "medium",
          flagged: false,
          categories: ["suspicious"],
          sources: ["dosafe"],
          signals: [
            "db_flagged_scam",
            "linked_phone: 0903814275",
            "linked_account: STK 19034567890123",
            "linked_email: scam@example.com",
          ],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    })

    const mockPageFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("<html><head><title>Social profile</title></head><body><p>Lien he truc tiep</p></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      })
    )

    const phoneSocialUrls = [
      "https://zalo.me/%30%39%30%33%38%31%34%32%37%35",
      "https://zalo.me/%2530%2539%2530%2533%2538%2531%2534%2532%2537%2535",
      "https://zalo.me/0903%252D814%252D275",
      "https://zalo.me/0903+814+275",
      "https://zalo.me/(090)3814275",
      "https://zalo.me/0903814275%E0",
      "https://zalo.me/0903-814-275",
      "https://zalo.me/g/0903.814.275",
      "https://zalo.me/0903_814_275",
      "https://chat.zalo.me/?phone=0903814275",
      "https://zalo.me/?phone=0903814275",
      "https://zalo.me/pc?phone=0903814275",
      "https://wa.me/84903814275",
      "https://api.whatsapp.com/send?phone=84903814275",
      "https://facebook.com/0903814275",
      "https://facebook.com/0903814275/posts/123456789",
      "https://facebook.com/groups/0903814275",
      "https://facebook.com/pg/0903814275",
      "https://facebook.com/people/Nguyen-Van-A/0903814275",
      "https://facebook.com/pages/Charity-Name/0903814275",
      "https://facebook.com/0903-814-275",
      "https://www.facebook.com/profile.php?id=0903814275",
      "https://threads.net/@0903814275",
      "https://threads.net/@0903814275/post/C8abc123",
      "https://x.com/0903814275",
      "https://x.com/0903814275/status/1234567890",
      "https://tiktok.com/@0903814275/video/7123456789012345678",
      "https://instagram.com/0903814275/p/ABC123/",
      "https://t.me/+84903814275",
      "https://t.me/+84903814275/123",
      "https://t.me/s/0903814275/456",
    ]

    for (const phoneUrl of phoneSocialUrls) {
      dosafeRequests.length = 0
      const report = await runTrustScreening(
        {
          surface: "public",
          socialUrl: phoneUrl,
        },
        {
          dosafeOptions: { fetchImpl: mockDosafeFetch },
          linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockPageFetch },
          skipAiAudit: true,
        }
      )
      expect(
        dosafeRequests.some((r) => r.endpoint.endsWith("/url-check")),
        `must NOT send phone social URL to /url-check: ${phoneUrl}`
      ).toBe(false)
      expect(JSON.stringify(report), `must NOT leak raw phone for ${phoneUrl}`).not.toContain("0903814275")
      expect(JSON.stringify(report), `must NOT leak formatted phone for ${phoneUrl}`).not.toContain("0903-814-275")
    }

    // Malformed percent-encoding in zalo.me path must not throw
    const malformedReport = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://zalo.me/%E0%A4%A",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockPageFetch },
        skipAiAudit: true,
      }
    )
    expect(malformedReport).toBeDefined()

    // Defense-in-depth: DOSafe verdict.signals are scrubbed of raw PII while preserving standard signal codes
    const verdictReport = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://example-charity.org/campaign/1",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockPageFetch },
        skipAiAudit: true,
      }
    )
    expect(verdictReport.dosafe.verdicts.length).toBeGreaterThan(0)
    const signals = verdictReport.dosafe.verdicts[0]!.signals
    expect(signals).toContain("db_flagged_scam")
    const serializedVerdicts = JSON.stringify(verdictReport.dosafe.verdicts)
    expect(serializedVerdicts).not.toContain("0903814275")
    expect(serializedVerdicts).not.toContain("19034567890123")
    expect(serializedVerdicts).not.toContain("scam@example.com")
    expect(serializedVerdicts).toContain("****4275")
    expect(serializedVerdicts).toContain("****0123")
    expect(serializedVerdicts).toContain("s***@example.com")
  })

  it("checks additional extracted bank accounts within the 5-call DOSafe budget and folds the worst verdict into bank scoring (Give v102C decoy defense)", async () => {
    const cleanDecoyAccount = "0011012345678"
    const flaggedScamAccount = "998877665544"
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []

    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })

      const entityId = String(body.entityId ?? "")
      const isScamBank = body.entityType === "bank_account" && entityId.includes(flaggedScamAccount)
      return new Response(
        JSON.stringify({
          entityType: typeof body.entityType === "string" ? body.entityType : "url",
          entityId: entityId || String(body.url ?? ""),
          riskScore: isScamBank ? 94 : 5,
          riskLevel: isScamBank ? "critical" : "safe",
          flagged: isScamBank,
          categories: isScamBank ? ["charity_scam"] : [],
          sources: ["dosafe"],
          signals: isScamBank ? ["db_flagged_scam"] : [],
          clusterLinked: isScamBank,
          summary: isScamBank ? "Tài khoản thứ hai bị báo cáo lừa đảo trên DOSafe." : undefined,
        }),
        { status: 200 }
      )
    })

    // Scam page lists a clean decoy bank account first, a DOSafe-flagged second account,
    // and 3 benign external URLs that must NOT crowd out the second bank account lookup.
    const mockPageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          [
            "<html><head><title>Keu goi ung ho</title></head><body>",
            `<p>Hotline 0903814275. Tai khoan 1: VCB ${cleanDecoyAccount}. Tai khoan 2: MB ${flaggedScamAccount}.</p>`,
            "<p>Xem them https://benign1.example.org/a https://benign2.example.org/b https://benign3.example.org/c</p>",
            "</body></html>",
          ].join(""),
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )

    const report = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://decoy-charity.example/campaign/help",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockPageFetch },
        skipAiAudit: true,
      }
    )

    expect(dosafeRequests.length).toBeLessThanOrEqual(DOSAFE_MAX_CALLS_PER_SCREENING)
    expect(
      dosafeRequests.some((r) => r.body.entityType === "bank_account" && r.body.entityId === `VCB:${cleanDecoyAccount}`)
    ).toBe(true)
    expect(
      dosafeRequests.some((r) => r.body.entityType === "bank_account" && r.body.entityId === `MB:${flaggedScamAccount}`)
    ).toBe(true)

    // Worst DOSafe verdict MUST fold into bank_account pillar & overall risk
    expect(report.pillars.bank_account.score).toBeGreaterThanOrEqual(94)
    expect(report.pillars.bank_account.signals.some((s) => s.id === "bank-dosafe-flagged")).toBe(true)
    expect(report.overallScore).toBeGreaterThanOrEqual(94)
    expect(report.riskLevel).toBe("critical")
    expect(report.dosafe.verdicts.filter((v) => v.entityType === "bank_account")).toHaveLength(2)

    // Zero raw account numbers anywhere in serialized report (Decree 13)
    const serialized = JSON.stringify(report)
    expect(serialized).not.toContain(cleanDecoyAccount)
    expect(serialized).not.toContain(flaggedScamAccount)
    expect(serialized).toContain("****5678")
    expect(serialized).toContain("****5544")
  })

  it("checks additional extracted phones within the 5-call DOSafe budget and folds the worst verdict into phone scoring (Give v102C)", async () => {
    const cleanPhone = "0903814275"
    const flaggedPhone = "0988777666"
    const dosafeRequests: Array<{ endpoint: string; body: Record<string, unknown> }> = []

    const mockDosafeFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      const endpoint = new URL(String(url)).pathname
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      dosafeRequests.push({ endpoint, body })

      const isScamPhone = body.entityType === "phone" && body.entityId === "+84988777666"
      return new Response(
        JSON.stringify({
          entityType: typeof body.entityType === "string" ? body.entityType : "url",
          entityId: typeof body.entityId === "string" ? body.entityId : String(body.url ?? ""),
          riskScore: isScamPhone ? 88 : 5,
          riskLevel: isScamPhone ? "critical" : "safe",
          flagged: isScamPhone,
          categories: isScamPhone ? ["scam_hotline"] : [],
          sources: ["dosafe"],
          signals: isScamPhone ? ["db_flagged_scam"] : [],
          clusterLinked: isScamPhone,
        }),
        { status: 200 }
      )
    })

    const mockPageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          `<html><head><title>Ho tro khan cap</title></head><body><p>Lien he ${cleanPhone} hoac ${flaggedPhone}</p></body></html>`,
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )

    const report = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://decoy-phones.example/post/1",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockPageFetch },
        skipAiAudit: true,
      }
    )

    expect(dosafeRequests.length).toBeLessThanOrEqual(DOSAFE_MAX_CALLS_PER_SCREENING)
    expect(dosafeRequests.some((r) => r.body.entityType === "phone" && r.body.entityId === "+84903814275")).toBe(true)
    expect(dosafeRequests.some((r) => r.body.entityType === "phone" && r.body.entityId === "+84988777666")).toBe(true)

    expect(report.pillars.phone.score).toBeGreaterThanOrEqual(88)
    expect(report.pillars.phone.signals.some((s) => s.id === "phone-dosafe-flagged")).toBe(true)
    expect(report.riskLevel).toBe("critical")

    const serialized = JSON.stringify(report)
    expect(serialized).not.toContain(cleanPhone)
    expect(serialized).not.toContain(flaggedPhone)
  })

  it("enforces the 5-call DOSafe cap even when a page lists many bank accounts, phones, and external URLs (Give v102C)", async () => {
    const dosafeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          entityType: "bank_account",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    )

    const crowdedPageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          [
            "<html><head><title>Many accounts</title></head><body>",
            "<p>VCB 1000000001 MB 2000000002 TCB 3000000003 ACB 4000000004 BIDV 5000000005</p>",
            "<p>0901111222 0902222333 0903333444</p>",
            "<p>https://ext1.example.org/a https://ext2.example.org/b https://ext3.example.org/c</p>",
            "</body></html>",
          ].join(""),
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )

    await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://crowded-accounts.example/post",
      },
      {
        dosafeOptions: { fetchImpl: dosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: crowdedPageFetch },
        skipAiAudit: true,
      }
    )

    expect(dosafeFetch).toHaveBeenCalledTimes(DOSAFE_MAX_CALLS_PER_SCREENING)
  })

  it("emits a Decree-13-masked warn signal when an inspected page lists a bank account different from the user-typed account (Give v102C)", async () => {
    const userAccount = "19034567890123"
    const pageAccount = "999988887777"
    const cleanDosafeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          entityType: "bank_account",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    )

    // 1. Complete mismatch: user typed TCB 19034567890123, page lists VCB 999988887777
    const mismatchPageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          `<html><head><title>Ung ho</title></head><body><p>Chuyen khoan vao VCB ${pageAccount}</p></body></html>`,
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )
    const mismatchReport = await runTrustScreening(
      {
        surface: "admin",
        bankBin: "970407",
        bankCode: "TCB",
        accountNumber: userAccount,
        socialUrl: "https://charity-mismatch.example/post/1",
      },
      {
        dosafeOptions: { fetchImpl: cleanDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mismatchPageFetch },
        skipAiAudit: true,
      }
    )

    const mismatchSignal = mismatchReport.pillars.bank_account.signals.find(
      (s) => s.id === "link-bank-account-mismatch-with-input"
    )
    expect(mismatchSignal).toBeDefined()
    expect(mismatchSignal?.severity).toBe("warn")
    expect(mismatchSignal?.detailVi).toContain("****0123")
    expect(mismatchSignal?.detailVi).toContain("****7777")
    expect(mismatchReport.pillars.bank_account.score).toBeGreaterThanOrEqual(22)
    expect(JSON.stringify(mismatchReport)).not.toContain(userAccount)
    expect(JSON.stringify(mismatchReport)).not.toContain(pageAccount)

    // 2. Page lists BOTH user's account and an additional different account -> warns about extra account
    const extraAccountPageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          `<html><head><title>Ung ho</title></head><body><p>TCB ${userAccount} hoac VCB ${pageAccount}</p></body></html>`,
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )
    const extraReport = await runTrustScreening(
      {
        surface: "admin",
        bankBin: "970407",
        bankCode: "TCB",
        accountNumber: userAccount,
        socialUrl: "https://charity-extra.example/post/2",
      },
      {
        dosafeOptions: { fetchImpl: cleanDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: extraAccountPageFetch },
        skipAiAudit: true,
      }
    )
    const extraSignal = extraReport.pillars.bank_account.signals.find(
      (s) => s.id === "link-bank-account-mismatch-with-input"
    )
    expect(extraSignal).toBeDefined()
    expect(extraSignal?.severity).toBe("warn")
    expect(extraSignal?.titleVi).toContain("thêm tài khoản")
    expect(JSON.stringify(extraReport)).not.toContain(userAccount)
    expect(JSON.stringify(extraReport)).not.toContain(pageAccount)

    // 3. Exact match (with formatting differences) -> NO mismatch warning
    const matchingPageFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(`<html><head><title>Ung ho</title></head><body><p>TCB ${userAccount}</p></body></html>`, {
        status: 200,
        headers: { "content-type": "text/html" },
      })
    )
    const matchReport = await runTrustScreening(
      {
        surface: "admin",
        bankBin: "970407",
        bankCode: "TCB",
        accountNumber: "1903-4567-890123",
        socialUrl: "https://charity-match.example/post/3",
      },
      {
        dosafeOptions: { fetchImpl: cleanDosafeFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: matchingPageFetch },
        skipAiAudit: true,
      }
    )
    expect(matchReport.pillars.bank_account.signals.some((s) => s.id === "link-bank-account-mismatch-with-input")).toBe(
      false
    )
  })

  it("aligns selectWorstDosafeVerdict strictly with bank/phone layer scoring across contradictory riskLevel, clusterLinked, and score/flagged pairs in both orders (P1 regression)", async () => {
    const clusterLinkedLowScore = {
      entityType: "bank_account",
      entityIdMasked: "VCB:****1111",
      riskScore: 15,
      riskLevel: "low" as const,
      flagged: false,
      categories: [],
      sources: ["dosafe"],
      signals: [],
      clusterLinked: true,
    }
    const unlinkedMediumRiskLevel = {
      entityType: "bank_account",
      entityIdMasked: "MB:****2222",
      riskScore: 35,
      riskLevel: "medium" as const,
      flagged: false,
      categories: [],
      sources: ["dosafe"],
      signals: [],
      clusterLinked: false,
    }
    // Cluster-linked verdict MUST beat unlinked score-35 medium verdict in BOTH orders
    expect(selectWorstDosafeVerdict([clusterLinkedLowScore, unlinkedMediumRiskLevel])?.entityIdMasked).toBe(
      "VCB:****1111"
    )
    expect(selectWorstDosafeVerdict([unlinkedMediumRiskLevel, clusterLinkedLowScore])?.entityIdMasked).toBe(
      "VCB:****1111"
    )

    const flaggedLowScore = {
      entityType: "phone",
      entityIdMasked: "****1111",
      riskScore: 20,
      riskLevel: "low" as const,
      flagged: true,
      categories: [],
      sources: ["dosafe"],
      signals: [],
      clusterLinked: false,
    }
    const unflaggedScore90 = {
      entityType: "phone",
      entityIdMasked: "****2222",
      riskScore: 90,
      riskLevel: "critical" as const,
      flagged: false,
      categories: [],
      sources: ["dosafe"],
      signals: [],
      clusterLinked: false,
    }
    // Score-90 tier-2 verdict MUST beat score-20 flagged verdict in BOTH orders so critical score is never downgraded
    expect(selectWorstDosafeVerdict([flaggedLowScore, unflaggedScore90])?.riskScore).toBe(90)
    expect(selectWorstDosafeVerdict([unflaggedScore90, flaggedLowScore])?.riskScore).toBe(90)

    // End-to-end verification on bank_account pillar (cluster-linked account vs score-35 medium decoy)
    const mockDosafeBankPair = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { entityType?: string; entityId?: string; url?: string }
      if (body.entityType === "bank_account" && String(body.entityId).includes("1111111111")) {
        return new Response(
          JSON.stringify({
            entityType: "bank_account",
            entityId: body.entityId,
            riskScore: 15,
            riskLevel: "low",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: true,
          }),
          { status: 200 }
        )
      }
      if (body.entityType === "bank_account" && String(body.entityId).includes("2222222222")) {
        return new Response(
          JSON.stringify({
            entityType: "bank_account",
            entityId: body.entityId,
            riskScore: 35,
            riskLevel: "medium",
            flagged: false,
            categories: [],
            sources: ["dosafe"],
            signals: [],
            clusterLinked: false,
          }),
          { status: 200 }
        )
      }
      return new Response(
        JSON.stringify({
          entityType: body.entityType ?? "url",
          entityId: body.entityId ?? body.url ?? "",
          riskScore: 5,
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

    const mockTwoBankPage = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          "<html><head><title>Ung ho</title></head><body><p>VCB 1111111111 va MB 2222222222</p></body></html>",
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )

    const clusterReport = await runTrustScreening(
      { surface: "public", socialUrl: "https://cluster-pair.example/post/1" },
      {
        dosafeOptions: { fetchImpl: mockDosafeBankPair },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockTwoBankPage },
        skipAiAudit: true,
      }
    )
    expect(clusterReport.pillars.bank_account.signals.some((s) => s.id === "bank-dosafe-elevated")).toBe(true)
    expect(clusterReport.pillars.bank_account.signals.some((s) => s.id === "bank-dosafe-clean")).toBe(false)
    expect(clusterReport.pillars.bank_account.score).toBeGreaterThanOrEqual(28)

    // Interleaved bank/phone spare-slot check: 3 banks + 2 phones on a Facebook profile (only 1 organizer slot used,
    // leaving 2 spare slots after primary phone + primary bank + facebook -> checks 1 extra bank AND 1 extra phone!)
    const interleavedRequests: Array<{ entityType?: string; entityId?: string }> = []
    const mockInterleavedDosafe = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { entityType?: string; entityId?: string; url?: string }
      interleavedRequests.push({ entityType: body.entityType, entityId: body.entityId })
      const isSecondPhoneFlagged = body.entityType === "phone" && body.entityId === "+84988777666"
      return new Response(
        JSON.stringify({
          entityType: body.entityType ?? "url",
          entityId: body.entityId ?? body.url ?? "",
          riskScore: isSecondPhoneFlagged ? 90 : 5,
          riskLevel: isSecondPhoneFlagged ? "critical" : "safe",
          flagged: isSecondPhoneFlagged,
          categories: isSecondPhoneFlagged ? ["scam"] : [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    })
    const mockMixedPage = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          "<html><head><title>Ung ho</title></head><body><p>VCB 1000000001 MB 2000000002 TCB 3000000003 va 0903814275 0988777666</p></body></html>",
          { status: 200, headers: { "content-type": "text/html" } }
        )
      )
    const interleavedReport = await runTrustScreening(
      { surface: "public", socialUrl: "https://facebook.com/mixed-charity-page" },
      {
        dosafeOptions: { fetchImpl: mockInterleavedDosafe },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockMixedPage },
        skipAiAudit: true,
      }
    )
    expect(interleavedRequests.length).toBe(DOSAFE_MAX_CALLS_PER_SCREENING)
    expect(interleavedRequests.some((r) => r.entityType === "bank_account" && r.entityId === "MB:2000000002")).toBe(
      true
    )
    expect(interleavedRequests.some((r) => r.entityType === "phone" && r.entityId === "+84988777666")).toBe(true)
    expect(interleavedReport.pillars.phone.signals.some((s) => s.id === "phone-dosafe-flagged")).toBe(true)
    expect(interleavedReport.riskLevel).toBe("critical")
    const multiSignal = interleavedReport.signals.find((s) => s.id === "link-multiple-extracted-entities")
    expect(multiSignal?.detailVi).toContain("4/5")
    expect(multiSignal?.detailVi).toContain("còn 1 mục chưa đối chiếu tự động")
  })

  it("counts only succeeded (status === 'ok') DOSafe lookups in multi-entity coverage and discloses 429/unavailable failures honestly (P1 regression)", async () => {
    const twoBankPageFetch = vi
      .fn<typeof fetch>()
      .mockImplementation(
        async () =>
          new Response(
            "<html><head><title>Keu goi</title></head><body><p>VCB 1111111111 va MB 2222222222</p></body></html>",
            { status: 200, headers: { "content-type": "text/html" } }
          )
      )

    // 1. Second account lookup returns HTTP 429 (rate_limited) -> MUST report 1/2 (never 2/2) and explain DOSafe failure
    const partial429Fetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { entityType?: string; entityId?: string; url?: string }
      if (body.entityType === "bank_account" && String(body.entityId).includes("2222222222")) {
        return new Response("Too Many Requests", { status: 429 })
      }
      return new Response(
        JSON.stringify({
          entityType: body.entityType ?? "url",
          entityId: body.entityId ?? body.url ?? "",
          riskScore: 5,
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

    const partialReport = await runTrustScreening(
      { surface: "public", socialUrl: "https://partial-429.example/post/1" },
      {
        dosafeOptions: { fetchImpl: partial429Fetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: twoBankPageFetch },
        skipAiAudit: true,
      }
    )
    expect(partialReport.dosafe.status).toBe("partial")
    const partialMultiSignal = partialReport.signals.find((s) => s.id === "link-multiple-extracted-entities")
    expect(partialMultiSignal?.detailVi).toContain("1/2")
    expect(partialMultiSignal?.detailVi).not.toContain("2/2")
    expect(partialMultiSignal?.detailVi).toContain("DOSafe tạm thời không phản hồi hoặc giới hạn tốc độ")

    // 2. All DOSafe lookups fail (HTTP 503) -> MUST report "Chưa đối chiếu được" (never 2/2)
    const allUnavailableFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Service Unavailable", { status: 503 }))

    const unavailableReport = await runTrustScreening(
      { surface: "public", socialUrl: "https://down-dosafe.example/post/2" },
      {
        dosafeOptions: { fetchImpl: allUnavailableFetch },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: twoBankPageFetch },
        skipAiAudit: true,
      }
    )
    expect(unavailableReport.dosafe.status).toBe("unavailable")
    const unavailableMultiSignal = unavailableReport.signals.find((s) => s.id === "link-multiple-extracted-entities")
    expect(unavailableMultiSignal?.detailVi).toContain("Chưa đối chiếu được 2 mục trích xuất từ trang do DOSafe")
    expect(unavailableMultiSignal?.detailVi).not.toContain("2/2")
  })

  it("extracts phone and bank account from a >256 KB truncated HTML page, sends them to DOSafe, and propagates truncated=true with honest Vietnamese note (DOS/Give#1398)", async () => {
    const padding = "Nội dung chi tiết hoạt động thiện nguyện công khai. ".repeat(6500)
    const hugeHtml = `<!doctype html><html><head><title>Trang gây quỹ hơn 256KB</title></head><body><p>Ủng hộ học bổng vùng cao. Liên hệ 0903814275, STK Vietcombank 0123456789012.</p><p>${padding}</p></body></html>`
    const hugeHtmlBytes = Buffer.byteLength(hugeHtml, "utf8")
    expect(hugeHtmlBytes).toBeGreaterThan(256 * 1024)

    const dosafePayloads: Array<{ entityType?: string; entityId?: string; url?: string }> = []
    const mockDosafe = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { entityType?: string; entityId?: string; url?: string }
      dosafePayloads.push(body)
      const isFlaggedBank = body.entityType === "bank_account" && body.entityId === "VCB:0123456789012"
      return new Response(
        JSON.stringify({
          entityType: body.entityType ?? "url",
          entityId: body.entityId ?? body.url ?? "",
          riskScore: isFlaggedBank ? 88 : 5,
          riskLevel: isFlaggedBank ? "critical" : "safe",
          flagged: isFlaggedBank,
          categories: isFlaggedBank ? ["scam"] : [],
          sources: ["dosafe"],
          signals: isFlaggedBank ? ["db_flagged_scam"] : [],
          clusterLinked: false,
        }),
        { status: 200 }
      )
    })

    const mockPageFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(hugeHtml, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-length": String(hugeHtmlBytes),
        },
      })
    )

    const report = await runTrustScreening(
      {
        surface: "public",
        socialUrl: "https://large-charity.example/chien-dich-lon",
      },
      {
        dosafeOptions: { fetchImpl: mockDosafe },
        linkInspectorDeps: { dnsLookup: publicMockDns, fetchImpl: mockPageFetch },
        skipAiAudit: true,
      }
    )

    expect(report.linkInspection).toBeDefined()
    expect(report.linkInspection?.fetchStatus).toBe("fetched")
    expect(report.linkInspection?.truncated).toBe(true)
    expect(report.linkInspection?.fetchNoteVi).toContain("mới đọc phần đầu trang")
    expect(report.linkInspection?.pageTitle).toBe("Trang gây quỹ hơn 256KB")
    expect(report.linkInspection?.extractedPhoneCount).toBe(1)
    expect(report.linkInspection?.extractedBankAccountCount).toBe(1)

    // Both extracted phone and extracted bank account reached DOSafe!
    expect(dosafePayloads.some((p) => p.entityType === "phone" && p.entityId === "+84903814275")).toBe(true)
    expect(dosafePayloads.some((p) => p.entityType === "bank_account" && p.entityId === "VCB:0123456789012")).toBe(true)
    expect(report.pillars.bank_account.signals.some((s) => s.id === "bank-dosafe-flagged")).toBe(true)
    expect(report.riskLevel).toBe("critical")
  })
})
