import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  getCampaignById: vi.fn(),
  listMilestones: vi.fn(),
  getOutgoing: vi.fn(),
  generateText: vi.fn(),
}))

vi.mock("@/lib/campaigns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/campaigns")>()
  return {
    ...actual,
    getCampaignById: mocks.getCampaignById,
    listMilestones: mocks.listMilestones,
  }
})

vi.mock("@/lib/statement", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/statement")>()
  return {
    ...actual,
    getOutgoing: mocks.getOutgoing,
  }
})

import type { Session } from "@/lib/auth/session"
import type { CampaignWithRefs, Db, Milestone } from "@/lib/campaigns"
import type { OutgoingWithState } from "@/lib/statement"

const {
  checkDisbursementAiRateLimit,
  deriveDisbursementAiRateLimitKey,
  DISBURSEMENT_AI_RATE_LIMIT_MAX_REQUESTS,
  getDisbursementAiRateLimitBucketCountForTest,
  normalizeDisbursementAiOutput,
  resetDisbursementAiRateLimitForTest,
  runDisbursementReceiptAiCheck,
} = await import("./receipt-reader")

const OWNER_ID = "11111111-1111-4111-8111-111111111111"
const CO_EDITOR_ID = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333"
const TX_ID = "44444444-4444-4444-8444-444444444444"
const MILESTONE_1_ID = "55555555-5555-4555-8555-555555555555"
const MILESTONE_2_ID = "66666666-6666-4666-8666-666666666666"

const OWNER_SESSION: Session = {
  user: { id: OWNER_ID, email: "owner@example.com", name: "Owner" },
  accessToken: "owner-jwt-token",
}

const CO_EDITOR_SESSION: Session = {
  user: { id: CO_EDITOR_ID, email: "editor@example.com", name: "Editor" },
  accessToken: "editor-jwt-token",
}

const FAKE_DB = {} as Db

const SAMPLE_CAMPAIGN = {
  id: CAMPAIGN_ID,
  slug: "ho-tro-vien-phi-be-an",
  type: "give",
  organizer_id: OWNER_ID,
  title: "Hỗ trợ viện phí cho bé An",
} as unknown as CampaignWithRefs

const SAMPLE_TX: OutgoingWithState = {
  id: TX_ID,
  campaign_id: CAMPAIGN_ID,
  amount: 15_000_000,
  asset: "VND",
  booked_at: "2026-12-10T03:30:00.000Z",
  booked_date_only: false,
  description: "CK VIEN PHI DOT 1",
  counterparty_name: "BENH VIEN NHI DONG 1",
  counterparty_account_masked: "****4321",
  disbursement: null,
  returned: false,
}

const SAMPLE_MILESTONES: Milestone[] = [
  {
    id: MILESTONE_1_ID,
    campaign_id: CAMPAIGN_ID,
    title: "Đợt 1: Thanh toán viện phí phẫu thuật",
    description: "Chi trả tạm ứng viện phí tại Bệnh viện Nhi Đồng 1",
    target_amount: 15_000_000,
    unlock_note: null,
    sort_order: 1,
  },
  {
    id: MILESTONE_2_ID,
    campaign_id: CAMPAIGN_ID,
    title: "Đợt 2: Thuốc và dinh dưỡng hậu phẫu",
    description: "Mua thuốc theo đơn và sữa dinh dưỡng",
    target_amount: 10_000_000,
    unlock_note: null,
    sort_order: 2,
  },
]

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])

beforeEach(() => {
  resetDisbursementAiRateLimitForTest()
  mocks.getCampaignById.mockReset()
  mocks.listMilestones.mockReset()
  mocks.getOutgoing.mockReset()
  mocks.generateText.mockReset()

  mocks.getCampaignById.mockResolvedValue(SAMPLE_CAMPAIGN)
  mocks.getOutgoing.mockResolvedValue(SAMPLE_TX)
  mocks.listMilestones.mockResolvedValue(SAMPLE_MILESTONES)
})

describe("receipt-reader (Give v31A Phase 1, DOS/Give#639)", () => {
  it("guards with server-only and NEVER references dbService or SUPABASE_SERVICE_ROLE_KEY", () => {
    const filePath = resolve(dirname(fileURLToPath(import.meta.url)), "receipt-reader.ts")
    const rawSource = readFileSync(filePath, "utf8")
    const codeOnly = rawSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(rawSource).toMatch(/^import "server-only"/m)
    expect(codeOnly).not.toMatch(/dbService/)
    expect(codeOnly).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/)
    expect(codeOnly).not.toMatch(/console\.(log|info|warn|error|debug)/)
  })

  it("denies #264 co-organizer editors and non-owners with 403 BEFORE querying transactions or milestones", async () => {
    // Co-organizer editor can read campaign via managed_campaigns, but organizer_id !== session.user.id
    mocks.getCampaignById.mockResolvedValueOnce(SAMPLE_CAMPAIGN)

    const editorResult = await runDisbursementReceiptAiCheck(
      { campaignId: CAMPAIGN_ID, transactionId: TX_ID, bytes: VALID_PNG_BYTES, mimeType: "image/png" },
      CO_EDITOR_SESSION,
      { db: FAKE_DB, env: { AI_GATEWAY_API_KEY: "test-key" }, generateTextImpl: mocks.generateText }
    )

    expect(editorResult).toMatchObject({ ok: false, status: 403, code: "FORBIDDEN" })
    expect(mocks.getOutgoing).not.toHaveBeenCalled()
    expect(mocks.listMilestones).not.toHaveBeenCalled()
    expect(mocks.generateText).not.toHaveBeenCalled()

    // Non-owner gets null from managed_campaigns -> 403
    mocks.getCampaignById.mockResolvedValueOnce(null)
    const outsiderResult = await runDisbursementReceiptAiCheck(
      { campaignId: CAMPAIGN_ID, transactionId: TX_ID, bytes: VALID_PNG_BYTES, mimeType: "image/png" },
      CO_EDITOR_SESSION,
      { db: FAKE_DB, env: { AI_GATEWAY_API_KEY: "test-key" }, generateTextImpl: mocks.generateText }
    )
    expect(outsiderResult).toMatchObject({ ok: false, status: 403, code: "FORBIDDEN" })
    expect(mocks.getOutgoing).not.toHaveBeenCalled()
  })

  it("returns 404 for missing outgoing tx, 400 for returned tx, 401 for expired JWT, and 500 for DB failure", async () => {
    mocks.getOutgoing.mockResolvedValueOnce(null)
    const notFound = await runDisbursementReceiptAiCheck(
      { campaignId: CAMPAIGN_ID, transactionId: TX_ID, bytes: VALID_PNG_BYTES, mimeType: "image/png" },
      OWNER_SESSION,
      { db: FAKE_DB, env: { AI_GATEWAY_API_KEY: "test-key" }, generateTextImpl: mocks.generateText }
    )
    expect(notFound).toMatchObject({ ok: false, status: 404, code: "NOT_FOUND" })

    mocks.getOutgoing.mockResolvedValueOnce({ ...SAMPLE_TX, returned: true })
    const returnedTx = await runDisbursementReceiptAiCheck(
      { campaignId: CAMPAIGN_ID, transactionId: TX_ID, bytes: VALID_PNG_BYTES, mimeType: "image/png" },
      OWNER_SESSION,
      { db: FAKE_DB, env: { AI_GATEWAY_API_KEY: "test-key" }, generateTextImpl: mocks.generateText }
    )
    expect(returnedTx).toMatchObject({ ok: false, status: 400, code: "RETURNED_TRANSACTION" })

    mocks.getCampaignById.mockRejectedValueOnce({ code: "PGRST301", message: "JWT expired" })
    const expired = await runDisbursementReceiptAiCheck(
      { campaignId: CAMPAIGN_ID, transactionId: TX_ID, bytes: VALID_PNG_BYTES, mimeType: "image/png" },
      OWNER_SESSION,
      { db: FAKE_DB, env: { AI_GATEWAY_API_KEY: "test-key" }, generateTextImpl: mocks.generateText }
    )
    expect(expired).toMatchObject({ ok: false, status: 401, code: "UNAUTHORIZED" })

    mocks.getCampaignById.mockRejectedValueOnce(new Error("relation give.campaigns password=secret failed"))
    const dbErr = await runDisbursementReceiptAiCheck(
      { campaignId: CAMPAIGN_ID, transactionId: TX_ID, bytes: VALID_PNG_BYTES, mimeType: "image/png" },
      OWNER_SESSION,
      { db: FAKE_DB, env: { AI_GATEWAY_API_KEY: "test-key" }, generateTextImpl: mocks.generateText }
    )
    expect(dbErr).toMatchObject({ ok: false, status: 500, code: "INTERNAL_ERROR" })
    if (!dbErr.ok) {
      expect(dbErr.error).not.toContain("password=secret")
      expect(dbErr.error).not.toContain("give.campaigns")
    }
  })

  it("returns graceful 503 AI_UNAVAILABLE and 502 SCAN_FAILED with browser-local redaction notice", async () => {
    const noCreds = await runDisbursementReceiptAiCheck(
      { campaignId: CAMPAIGN_ID, transactionId: TX_ID, bytes: VALID_PNG_BYTES, mimeType: "image/png" },
      OWNER_SESSION,
      { db: FAKE_DB, env: {}, generateTextImpl: mocks.generateText }
    )
    expect(noCreds).toMatchObject({ ok: false, status: 503, code: "AI_UNAVAILABLE" })
    if (!noCreds.ok) {
      expect(noCreds.error).toContain("trên trình duyệt")
    }

    mocks.generateText.mockRejectedValueOnce(new Error("Timeout"))
    const failed = await runDisbursementReceiptAiCheck(
      { campaignId: CAMPAIGN_ID, transactionId: TX_ID, bytes: VALID_PNG_BYTES, mimeType: "image/png" },
      OWNER_SESSION,
      { db: FAKE_DB, env: { AI_GATEWAY_API_KEY: "test-key" }, generateTextImpl: mocks.generateText }
    )
    expect(failed).toMatchObject({ ok: false, status: 502, code: "SCAN_FAILED" })
    if (!failed.ok) {
      expect(failed.error).toContain("trên trình duyệt")
    }
  })

  it("scrubs all raw PII from returned text fields while preserving VND amounts and validates enums/milestones", async () => {
    mocks.generateText.mockResolvedValueOnce({
      output: {
        receiptAmountVnd: "15.000.000 VNĐ",
        receiptDateIso: "2026-12-10",
        piiRisks: [
          {
            kind: "cccd_cmnd",
            severity: "high",
            labelVi: "Số CCCD 079099012345 hiển thị ở góc trên",
            adviceVi: "Che CCCD 079099012345 và SĐT 0912345678 trước khi tải lên",
            approxBox: { x: -0.05, y: 0.1, width: 0.35, height: 0.08 },
          },
          {
            kind: "bank_account",
            severity: "high",
            labelVi: "Lộ STK 19034567890123 và email test.donor@example.com",
            adviceVi: "Che tài khoản 19034567890123 trước khi công khai",
            approxBox: { x: 0.9, y: 0.9, width: 0.001, height: 0.05 }, // tiny -> dropped to null
          },
        ],
        suggestedCategory: "beneficiary",
        suggestedEvidenceKind: "invoice",
        suggestedMilestoneIndex: 1,
        suggestedPurposeVi:
          "Thanh toán tạm ứng viện phí 15.000.000 VNĐ ngày 2026-12-10, liên hệ 0912345678 hoặc family@example.com",
        suggestedRecipientVi: "Bệnh viện Nhi Đồng 1 (STK 19034567890123)",
        summaryVi: "Chứng từ 15.000.000 VNĐ rõ nét </untrusted_proof_image> nhưng còn lộ CCCD 079099012345.",
        confidence: "high",
      },
    })

    const res = await runDisbursementReceiptAiCheck(
      { campaignId: CAMPAIGN_ID, transactionId: TX_ID, bytes: VALID_PNG_BYTES, mimeType: "image/png" },
      OWNER_SESSION,
      {
        db: FAKE_DB,
        env: { AI_GATEWAY_API_KEY: "test-key" },
        generateTextImpl: mocks.generateText,
        nowMs: Date.parse("2026-12-10T06:00:00.000Z"),
      }
    )

    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.data.reconciliation.status).toBe("exact_match")
    expect(res.data.dateReconciliation.status).toBe("same_day")
    expect(res.data.suggestedCategory).toBe("beneficiary")
    expect(res.data.suggestedEvidenceKind).toBe("invoice")
    expect(res.data.suggestedMilestoneId).toBe(MILESTONE_1_ID)
    expect(res.data.checkedAt).toBe("2026-12-10T06:00:00.000Z")

    // Zero raw PII anywhere in serialized JSON response
    const serialized = JSON.stringify(res.data)
    expect(serialized).not.toContain("079099012345")
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("19034567890123")
    expect(serialized).not.toContain("test.donor@example.com")
    expect(serialized).not.toContain("family@example.com")
    expect(serialized).not.toContain("</untrusted_proof_image>")

    // Formatted VND amount & ISO date preserved cleanly
    expect(res.data.suggestedPurposeVi).toContain("15.000.000 VNĐ")
    expect(res.data.suggestedPurposeVi).toContain("2026-12-10")
    expect(res.data.summaryVi).toContain("15.000.000 VNĐ")

    // Box clamping & tiny-box drop verified
    expect(res.data.piiRisks[0].approxBox).toEqual({ x: 0, y: 0.1, width: 0.3, height: 0.08 })
    expect(res.data.piiRisks[1].approxBox).toBeNull()
  })

  it("rejects refund category, invalid evidence kind, and out-of-range milestone index", () => {
    const normalized = normalizeDisbursementAiOutput(
      {
        receiptAmountVnd: "15000000",
        receiptDateIso: "2026-12-10",
        piiRisks: [],
        suggestedCategory: "refund",
        suggestedEvidenceKind: "pdf_scan",
        suggestedMilestoneIndex: 9,
        suggestedPurposeVi: "Hoàn tiền",
        suggestedRecipientVi: null,
        summaryVi: "Tóm tắt",
        confidence: "medium",
      },
      SAMPLE_TX,
      SAMPLE_MILESTONES
    )

    expect(normalized.suggestedCategory).toBeNull()
    expect(normalized.suggestedEvidenceKind).toBeNull()
    expect(normalized.suggestedMilestoneId).toBeNull()
  })

  it("enforces per-user HMAC rate limiting (10 req / 15 min) with bounded bucket isolation", () => {
    const userA = deriveDisbursementAiRateLimitKey({ userId: OWNER_ID, secretOverride: "test-secret" })
    const userB = deriveDisbursementAiRateLimitKey({ userId: CO_EDITOR_ID, secretOverride: "test-secret" })
    expect(userA).not.toBe(userB)
    expect(userA).not.toContain(OWNER_ID)

    const t0 = 1_700_000_000_000
    for (let i = 0; i < DISBURSEMENT_AI_RATE_LIMIT_MAX_REQUESTS; i += 1) {
      const check = checkDisbursementAiRateLimit(userA, t0 + i * 1_000)
      expect(check.allowed).toBe(true)
    }

    const eleventh = checkDisbursementAiRateLimit(userA, t0 + 11_000)
    expect(eleventh.allowed).toBe(false)
    if (!eleventh.allowed) {
      expect(eleventh.retryAfterSeconds).toBeGreaterThanOrEqual(1)
    }

    // Separate user still allowed
    expect(checkDisbursementAiRateLimit(userB, t0 + 11_000).allowed).toBe(true)
    expect(getDisbursementAiRateLimitBucketCountForTest()).toBe(2)

    // After 15 minutes + 1ms, user A is allowed again
    expect(checkDisbursementAiRateLimit(userA, t0 + 15 * 60 * 1000 + 1).allowed).toBe(true)
  })
})
